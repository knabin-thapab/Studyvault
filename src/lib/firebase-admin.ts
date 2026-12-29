import crypto from 'node:crypto';
import firebaseConfig from '../../firebase-applet-config.json';

export interface DecodedFirebaseIdToken {
  uid: string;
  sub: string;
  aud: string;
  iss: string;
  auth_time: number;
  iat: number;
  exp: number;
  email?: string;
  email_verified?: boolean;
  name?: string;
  picture?: string;
  firebase: {
    identities: Record<string, unknown>;
    sign_in_provider: string;
  };
  [key: string]: unknown;
}

const GOOGLE_CERTS_URL =
  'https://www.googleapis.com/robot/v1/metadata/x509/securetoken@system.gserviceaccount.com';

declare global {
  var _studyvaultGoogleCertCache:
    | { certs: Record<string, string>; expiresAtMs: number }
    | undefined;
}

function getProjectId(): string {
  return (
    process.env['FIREBASE_PROJECT_ID'] ||
    process.env['NEXT_PUBLIC_FIREBASE_PROJECT_ID'] ||
    firebaseConfig.projectId
  );
}

function makeAuthError(code: string, message: string): Error & { code: string } {
  const err = new Error(message) as Error & { code: string };
  err.code = code;
  return err;
}

function parseMaxAgeSeconds(cacheControl: string | null): number {
  if (!cacheControl) return 3600;
  const match = cacheControl.match(/max-age=(\d+)/i);
  if (!match) return 3600;
  const sec = Number.parseInt(match[1], 10);
  if (!Number.isFinite(sec) || sec <= 0) return 300;
  return Math.min(sec, 21_600); // cap at 6 hours
}

async function fetchGooglePublicCerts(forceRefresh = false): Promise<Record<string, string>> {
  const now = Date.now();
  const cached = globalThis._studyvaultGoogleCertCache;
  if (!forceRefresh && cached && cached.expiresAtMs > now) {
    return cached.certs;
  }

  const res = await fetch(GOOGLE_CERTS_URL, {
    cache: 'no-store',
  });
  if (!res.ok) {
    throw makeAuthError(
      'auth/certs-fetch-failed',
      `Unable to download Firebase public keys (HTTP ${res.status}).`
    );
  }

  const certs = (await res.json()) as Record<string, string>;
  const maxAgeSec = parseMaxAgeSeconds(res.headers.get('cache-control'));
  globalThis._studyvaultGoogleCertCache = {
    certs,
    expiresAtMs: now + maxAgeSec * 1000,
  };
  return certs;
}

function decodeBase64UrlJson<T>(segment: string): T {
  const raw = Buffer.from(segment, 'base64url').toString('utf8');
  return JSON.parse(raw) as T;
}

/**
 * Verifies a Firebase ID token (RS256 JWT) directly against Google's official
 * Secure Token public X.509 certificates using Node built-in `node:crypto`.
 *
 * Works identically on Cloud Run, Vercel Serverless, and local Node with zero
 * `firebase-admin` / gRPC module-load crashes and no service-account secrets needed.
 */
export async function verifyFirebaseIdToken(idToken: string): Promise<DecodedFirebaseIdToken> {
  if (!idToken || typeof idToken !== 'string') {
    throw makeAuthError('auth/argument-error', 'Missing Firebase ID token.');
  }

  const parts = idToken.split('.');
  if (parts.length !== 3) {
    throw makeAuthError('auth/invalid-id-token', 'Malformed Firebase ID token.');
  }

  const [headerB64, payloadB64, signatureB64] = parts;
  let header: { alg?: string; kid?: string };
  let payload: Record<string, unknown>;
  try {
    header = decodeBase64UrlJson<{ alg?: string; kid?: string }>(headerB64);
    payload = decodeBase64UrlJson<Record<string, unknown>>(payloadB64);
  } catch {
    throw makeAuthError('auth/invalid-id-token', 'Unable to decode Firebase ID token.');
  }

  if (header.alg !== 'RS256') {
    throw makeAuthError('auth/invalid-id-token', 'Unsupported token signing algorithm.');
  }
  if (!header.kid || typeof header.kid !== 'string') {
    throw makeAuthError('auth/invalid-id-token', 'Missing signing key identifier.');
  }

  const projectId = getProjectId();
  const expectedIssuer = `https://securetoken.google.com/${projectId}`;
  const nowSec = Math.floor(Date.now() / 1000);
  const skewSec = 300; // 5-minute clock skew allowance

  const exp = typeof payload.exp === 'number' ? payload.exp : 0;
  const iat = typeof payload.iat === 'number' ? payload.iat : 0;
  const authTime = typeof payload.auth_time === 'number' ? payload.auth_time : 0;
  const aud = typeof payload.aud === 'string' ? payload.aud : '';
  const iss = typeof payload.iss === 'string' ? payload.iss : '';
  const sub = typeof payload.sub === 'string' ? payload.sub : '';

  if (exp <= nowSec - 30) {
    throw makeAuthError('auth/id-token-expired', 'Firebase ID token has expired.');
  }
  if (iat > nowSec + skewSec) {
    throw makeAuthError('auth/invalid-id-token', 'Firebase ID token issued in the future.');
  }
  if (authTime > nowSec + skewSec) {
    throw makeAuthError('auth/invalid-id-token', 'Invalid auth_time claim.');
  }
  if (aud !== projectId) {
    throw makeAuthError('auth/invalid-id-token', 'Firebase ID token audience mismatch.');
  }
  if (iss !== expectedIssuer) {
    throw makeAuthError('auth/invalid-id-token', 'Firebase ID token issuer mismatch.');
  }
  if (!sub || sub.length > 128) {
    throw makeAuthError('auth/invalid-id-token', 'Invalid Firebase user subject.');
  }

  let certs = await fetchGooglePublicCerts(false);
  let certPem = certs[header.kid];
  if (!certPem) {
    // Key may have just rotated; force one fresh cert download
    certs = await fetchGooglePublicCerts(true);
    certPem = certs[header.kid];
  }
  if (!certPem) {
    throw makeAuthError('auth/invalid-id-token', 'Unknown Firebase signing key.');
  }

  const signingInput = `${headerB64}.${payloadB64}`;
  const signatureBuf = Buffer.from(signatureB64, 'base64url');
  const verifier = crypto.createVerify('RSA-SHA256');
  verifier.update(signingInput);
  verifier.end();
  const validSignature = verifier.verify(certPem, signatureBuf);

  if (!validSignature) {
    throw makeAuthError('auth/invalid-id-token', 'Firebase ID token signature verification failed.');
  }

  const firebaseClaim =
    payload.firebase && typeof payload.firebase === 'object'
      ? (payload.firebase as { identities?: Record<string, unknown>; sign_in_provider?: string })
      : {};

  return {
    ...payload,
    uid: sub,
    sub,
    aud,
    iss,
    iat,
    exp,
    auth_time: authTime,
    email: typeof payload.email === 'string' ? payload.email : undefined,
    email_verified: payload.email_verified === true,
    name: typeof payload.name === 'string' ? payload.name : undefined,
    picture: typeof payload.picture === 'string' ? payload.picture : undefined,
    firebase: {
      identities: firebaseClaim.identities ?? {},
      sign_in_provider:
        typeof firebaseClaim.sign_in_provider === 'string'
          ? firebaseClaim.sign_in_provider
          : 'custom',
    },
  };
}

export const adminAuth = {
  verifyIdToken: verifyFirebaseIdToken,
};

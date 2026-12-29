import crypto from 'node:crypto';
import { db } from '../db/index.ts';
import { auditLogs } from '../db/schema.ts';

const PDF_MAGIC = Buffer.from('%PDF-', 'ascii');
export const MAX_PDF_SIZE_BYTES = 15 * 1024 * 1024; // 15 MB

const globalSigningStore = globalThis as unknown as {
  _studyvaultSigningSecret?: string;
};

export function getSigningSecret(): string {
  const envSecret = process.env['DOWNLOAD_TOKEN_SECRET'];
  if (envSecret) return envSecret;
  if (!globalSigningStore._studyvaultSigningSecret) {
    globalSigningStore._studyvaultSigningSecret = crypto.randomBytes(32).toString('hex');
  }
  return globalSigningStore._studyvaultSigningSecret;
}

export function hasPdfMagicBytes(buffer: Buffer): boolean {
  if (buffer.length < 5) return false;
  // Allow optional leading whitespace/BOM before %PDF- (within first 1024 bytes per PDF spec)
  const head = buffer.subarray(0, Math.min(1024, buffer.length));
  return head.indexOf(PDF_MAGIC) !== -1;
}

export function sha256Hex(input: Buffer | string): string {
  return crypto.createHash('sha256').update(input).digest('hex');
}

export function generateSecureToken(bytes = 24): string {
  return crypto.randomBytes(bytes).toString('base64url');
}

export function sanitizeFileName(name: string, defaultExt: '.pdf' | '.html' = '.pdf'): string {
  const base = name.replace(/[/\\?%*:|"<>]/g, '_').replace(/\s+/g, '_').trim();
  const stripped = base.replace(/\.+$/, '');
  const lower = stripped.toLowerCase();
  const hasSupportedExt =
    lower.endsWith('.pdf') || lower.endsWith('.html') || lower.endsWith('.htm');
  const withExt = hasSupportedExt
    ? stripped
    : `${stripped || 'document'}${defaultExt}`;
  return withExt.slice(0, 140);
}

export function contentDispositionAttachment(fileName: string): string {
  const safe = sanitizeFileName(fileName);
  const asciiSafe = safe.replace(/[^\x20-\x7E]/g, '_').replace(/"/g, '');
  const encoded = encodeURIComponent(safe);
  return `attachment; filename="${asciiSafe}"; filename*=UTF-8''${encoded}`;
}

export function hashClientIp(req: Request): string {
  const forwarded = req.headers.get('x-forwarded-for') ?? '';
  const ip = forwarded.split(',')[0]?.trim() || 'unknown';
  return sha256Hex(`studyvault-ip:${ip}`).slice(0, 24);
}

// Short-lived signed URL token for secure file preview/download without leaking storage paths
export function createSignedFileToken(payload: {
  documentId: number;
  userId: number | null;
  shareToken?: string;
  disposition: 'inline' | 'attachment';
  ttlSeconds?: number;
}): string {
  const exp = Math.floor(Date.now() / 1000) + (payload.ttlSeconds ?? 300);
  const data = {
    d: payload.documentId,
    u: payload.userId,
    s: payload.shareToken ?? '',
    m: payload.disposition,
    e: exp,
  };
  const encoded = Buffer.from(JSON.stringify(data)).toString('base64url');
  const sig = crypto
    .createHmac('sha256', getSigningSecret())
    .update(encoded)
    .digest('base64url');
  return `${encoded}.${sig}`;
}

export function verifySignedFileToken(token: string): {
  documentId: number;
  userId: number | null;
  shareToken: string;
  disposition: 'inline' | 'attachment';
} | null {
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [encoded, sig] = parts;
  const expected = crypto
    .createHmac('sha256', getSigningSecret())
    .update(encoded)
    .digest('base64url');
  const sigBuf = Buffer.from(sig);
  const expBuf = Buffer.from(expected);
  if (sigBuf.length !== expBuf.length) return null;
  if (!crypto.timingSafeEqual(sigBuf, expBuf)) return null;

  try {
    const parsed = JSON.parse(
      Buffer.from(encoded, 'base64url').toString('utf8')
    ) as { d?: number; u?: number | null; s?: string; m?: string; e?: number };
    if (!parsed.d || !parsed.e || parsed.e < Math.floor(Date.now() / 1000)) {
      return null;
    }
    return {
      documentId: parsed.d,
      userId: parsed.u ?? null,
      shareToken: parsed.s ?? '',
      disposition: parsed.m === 'attachment' ? 'attachment' : 'inline',
    };
  } catch {
    return null;
  }
}

// In-memory sliding window rate limiter
interface RateBucket {
  timestamps: number[];
}

const globalRateStore = (globalThis as unknown as {
  _studyvaultRateStore?: Map<string, RateBucket>;
});
if (!globalRateStore._studyvaultRateStore) {
  globalRateStore._studyvaultRateStore = new Map();
}

export function checkRateLimit(
  key: string,
  limit: number,
  windowMs: number
): { allowed: boolean; retryAfterSec: number } {
  const store = globalRateStore._studyvaultRateStore!;
  const now = Date.now();
  const bucket = store.get(key) ?? { timestamps: [] };
  const recent = bucket.timestamps.filter((t) => now - t < windowMs);

  if (recent.length >= limit) {
    const oldest = recent[0] ?? now;
    const retryAfterSec = Math.max(1, Math.ceil((windowMs - (now - oldest)) / 1000));
    store.set(key, { timestamps: recent });
    return { allowed: false, retryAfterSec };
  }

  recent.push(now);
  store.set(key, { timestamps: recent });

  // Occasional pruning to avoid unbounded memory growth
  if (store.size > 5000) {
    for (const [k, v] of store.entries()) {
      const kept = v.timestamps.filter((t) => now - t < 60_000);
      if (kept.length === 0) store.delete(k);
    }
  }

  return { allowed: true, retryAfterSec: 0 };
}

// SSRF-safe external PDF URL check
export function validateExternalPdfUrl(raw: string): {
  ok: true;
  url: URL;
} | {
  ok: false;
  error: string;
} {
  let parsed: URL;
  try {
    parsed = new URL(raw.trim());
  } catch {
    return { ok: false, error: 'Please enter a valid URL starting with https:// or http://.' };
  }

  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    return { ok: false, error: 'Only HTTP and HTTPS direct PDF URLs are supported.' };
  }

  const host = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (!host) {
    return { ok: false, error: 'URL hostname is missing.' };
  }

  const blockedHosts = new Set([
    'localhost',
    '127.0.0.1',
    '0.0.0.0',
    '::1',
    'metadata.google.internal',
    '169.254.169.254',
  ]);
  if (blockedHosts.has(host) || host.endsWith('.local') || host.endsWith('.internal')) {
    return { ok: false, error: 'Private or internal network URLs cannot be imported.' };
  }

  // Block private IPv4 ranges
  const ipv4Match = host.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (ipv4Match) {
    const [a, b] = [Number(ipv4Match[1]), Number(ipv4Match[2])];
    if (
      a === 10 ||
      a === 127 ||
      a === 0 ||
      (a === 169 && b === 254) ||
      (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && b === 168) ||
      (a === 100 && b >= 64 && b <= 127)
    ) {
      return { ok: false, error: 'Private IP addresses are not permitted.' };
    }
  }

  // Block IPv6 private/link-local prefixes
  if (host.includes(':') && (host.startsWith('fc') || host.startsWith('fd') || host.startsWith('fe80') || host === '::')) {
    return { ok: false, error: 'Private IPv6 addresses are not permitted.' };
  }

  return { ok: true, url: parsed };
}

export async function recordAuditLog(params: {
  actorUserId: number | null;
  action: string;
  targetType: string;
  targetId?: string | number;
  metadata?: Record<string, unknown>;
}) {
  try {
    await db.insert(auditLogs).values({
      actorUserId: params.actorUserId,
      action: params.action,
      targetType: params.targetType,
      targetId: params.targetId !== undefined ? String(params.targetId) : '',
      metadataJson: JSON.stringify(params.metadata ?? {}),
    });
  } catch (error) {
    console.error('Failed to record audit log:', error);
  }
}

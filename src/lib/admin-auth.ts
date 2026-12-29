import crypto from 'node:crypto';
import { and, desc, eq, gt, isNull, ne, sql } from 'drizzle-orm';
import { db } from '../db/index.ts';
import { adminCredentials, adminSessions, profiles, users } from '../db/schema.ts';
import { recordAuditLog, sha256Hex } from './security.ts';

export const ADMIN_TOKEN_PREFIX = 'sva_';
const ADMIN_SESSION_TTL_MS = 12 * 60 * 60 * 1000; // 12 hours
const MAX_FAILED_ATTEMPTS = 5;
const LOCKOUT_DURATION_MS = 15 * 60 * 1000; // 15 minutes
const SCRYPT_KEYLEN = 64;

export type AdminCredentialSource = 'env' | 'database' | 'unclaimed';

export interface AdminConfigStatus {
  configured: boolean;
  source: AdminCredentialSource;
}

export interface AdminSessionContext {
  sessionId: number;
  email: string;
  displayName: string;
  source: AdminCredentialSource;
  expiresAt: Date;
  lastLoginAt: Date | null;
  user: typeof users.$inferSelect;
  profile: typeof profiles.$inferSelect | null;
}

export interface ActiveAdminSessionItem {
  id: number;
  adminEmail: string;
  userAgent: string;
  createdAt: string;
  expiresAt: string;
  isCurrent: boolean;
}

function getEnvAdminCredentials(): { email: string; password: string } | null {
  const email = (process.env['ADMIN_EMAIL'] ?? '').trim().toLowerCase();
  const password = process.env['ADMIN_PASSWORD'] ?? '';
  if (!email || !password) return null;
  return { email, password };
}

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, SCRYPT_KEYLEN).toString('hex');
  return `scrypt$${salt}$${derived}`;
}

export function verifyPasswordHash(password: string, storedHash: string): boolean {
  const parts = storedHash.split('$');
  if (parts.length !== 3 || parts[0] !== 'scrypt') return false;
  const [, salt, expectedHex] = parts;
  if (!salt || !expectedHex) return false;
  try {
    const derived = crypto.scryptSync(password, salt, SCRYPT_KEYLEN);
    const expected = Buffer.from(expectedHex, 'hex');
    if (derived.length !== expected.length) return false;
    return crypto.timingSafeEqual(derived, expected);
  } catch {
    return false;
  }
}

function timingSafeTextEqual(a: string, b: string): boolean {
  const hashA = crypto.createHash('sha256').update(a).digest();
  const hashB = crypto.createHash('sha256').update(b).digest();
  return crypto.timingSafeEqual(hashA, hashB);
}

export function isValidAdminEmail(email: string): boolean {
  const trimmed = email.trim().toLowerCase();
  return trimmed.length >= 5 && trimmed.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmed);
}

export function validateAdminPassword(password: string): string | null {
  if (password.length < 10) {
    return 'Password must be at least 10 characters long.';
  }
  if (password.length > 128) {
    return 'Password must be 128 characters or fewer.';
  }
  if (!/[A-Za-z]/.test(password) || !/\d/.test(password)) {
    return 'Password must include both letters and numbers.';
  }
  return null;
}

export function isAdminBearerToken(token: string): boolean {
  return token.startsWith(ADMIN_TOKEN_PREFIX) && token.length > ADMIN_TOKEN_PREFIX.length + 20;
}

function generateAdminToken(): string {
  return `${ADMIN_TOKEN_PREFIX}${crypto.randomBytes(32).toString('base64url')}`;
}

export async function getAdminConfigStatus(): Promise<AdminConfigStatus> {
  const envCreds = getEnvAdminCredentials();
  if (envCreds) {
    return { configured: true, source: 'env' };
  }
  const rows = await db
    .select({ count: sql<number>`count(*)::int` })
    .from(adminCredentials);
  const count = rows[0]?.count ?? 0;
  return count > 0
    ? { configured: true, source: 'database' }
    : { configured: false, source: 'unclaimed' };
}

async function ensureAdminUserRecord(email: string, displayName: string): Promise<{
  user: typeof users.$inferSelect;
  profile: typeof profiles.$inferSelect | null;
}> {
  const normalizedEmail = email.trim().toLowerCase();
  const uid = `admin-console:${sha256Hex(normalizedEmail).slice(0, 24)}`;

  const existingByEmail = await db
    .select()
    .from(users)
    .where(eq(users.email, normalizedEmail))
    .limit(1);

  let userRow = existingByEmail[0];
  if (!userRow) {
    const inserted = await db
      .insert(users)
      .values({
        uid,
        email: normalizedEmail,
        role: 'admin',
        isSuspended: false,
      })
      .onConflictDoUpdate({
        target: users.email,
        set: {
          role: 'admin',
          isSuspended: false,
          updatedAt: new Date(),
        },
      })
      .returning();
    userRow = inserted[0];
  } else if (userRow.role !== 'admin' || userRow.isSuspended) {
    const updated = await db
      .update(users)
      .set({ role: 'admin', isSuspended: false, updatedAt: new Date() })
      .where(eq(users.id, userRow.id))
      .returning();
    userRow = updated[0];
  }

  const existingProfile = await db
    .select()
    .from(profiles)
    .where(eq(profiles.userId, userRow.id))
    .limit(1);

  let profileRow = existingProfile[0] ?? null;
  if (!profileRow) {
    const insertedProfile = await db
      .insert(profiles)
      .values({
        userId: userRow.id,
        displayName: displayName || 'Platform Administrator',
      })
      .onConflictDoNothing()
      .returning();
    profileRow = insertedProfile[0] ?? null;
    if (!profileRow) {
      const refetch = await db
        .select()
        .from(profiles)
        .where(eq(profiles.userId, userRow.id))
        .limit(1);
      profileRow = refetch[0] ?? null;
    }
  }

  return { user: userRow, profile: profileRow };
}

async function createAdminSession(params: {
  email: string;
  userId: number;
  ipHash: string;
  userAgent: string;
}): Promise<{ token: string; expiresAt: Date; sessionId: number }> {
  const token = generateAdminToken();
  const tokenHash = sha256Hex(token);
  const expiresAt = new Date(Date.now() + ADMIN_SESSION_TTL_MS);
  const safeAgent = params.userAgent.slice(0, 240);

  const inserted = await db
    .insert(adminSessions)
    .values({
      tokenHash,
      adminEmail: params.email.trim().toLowerCase(),
      userId: params.userId,
      ipHash: params.ipHash,
      userAgent: safeAgent,
      expiresAt,
    })
    .returning();

  return {
    token,
    expiresAt,
    sessionId: inserted[0].id,
  };
}

export async function setupFirstAdmin(params: {
  email: string;
  password: string;
  displayName?: string;
  ipHash: string;
  userAgent: string;
}): Promise<
  | {
      ok: true;
      token: string;
      expiresAt: Date;
      admin: {
        email: string;
        displayName: string;
        source: AdminCredentialSource;
        lastLoginAt: Date;
      };
    }
  | { ok: false; status: number; error: string }
> {
  if (getEnvAdminCredentials()) {
    return {
      ok: false,
      status: 409,
      error: 'Admin credentials are already configured via server environment variables.',
    };
  }

  const email = params.email.trim().toLowerCase();
  if (!isValidAdminEmail(email)) {
    return { ok: false, status: 400, error: 'Enter a valid admin email address.' };
  }

  const passwordError = validateAdminPassword(params.password);
  if (passwordError) {
    return { ok: false, status: 400, error: passwordError };
  }

  const displayName = (params.displayName ?? '').trim().slice(0, 80) || 'Platform Administrator';
  const passwordHash = hashPassword(params.password);
  const now = new Date();

  try {
    const result = await db.transaction(async (tx) => {
      await tx.execute(sql`SELECT pg_advisory_xact_lock(92837461)`);

      const existing = await tx
        .select({ count: sql<number>`count(*)::int` })
        .from(adminCredentials);
      if ((existing[0]?.count ?? 0) > 0) {
        return { conflict: true as const };
      }

      const uid = `admin-console:${sha256Hex(email).slice(0, 24)}`;
      const existingUser = await tx
        .select()
        .from(users)
        .where(eq(users.email, email))
        .limit(1);

      let userRow = existingUser[0];
      if (!userRow) {
        const insertedUsers = await tx
          .insert(users)
          .values({
            uid,
            email,
            role: 'admin',
            isSuspended: false,
          })
          .returning();
        userRow = insertedUsers[0];
      } else {
        const updatedUsers = await tx
          .update(users)
          .set({ role: 'admin', isSuspended: false, updatedAt: now })
          .where(eq(users.id, userRow.id))
          .returning();
        userRow = updatedUsers[0];
      }

      await tx
        .insert(profiles)
        .values({
          userId: userRow.id,
          displayName,
        })
        .onConflictDoUpdate({
          target: profiles.userId,
          set: { displayName, updatedAt: now },
        });

      await tx.insert(adminCredentials).values({
        email,
        passwordHash,
        displayName,
        userId: userRow.id,
        failedAttempts: 0,
        lastLoginAt: now,
        createdAt: now,
        updatedAt: now,
      });

      const token = generateAdminToken();
      const tokenHash = sha256Hex(token);
      const expiresAt = new Date(Date.now() + ADMIN_SESSION_TTL_MS);

      await tx.insert(adminSessions).values({
        tokenHash,
        adminEmail: email,
        userId: userRow.id,
        ipHash: params.ipHash,
        userAgent: params.userAgent.slice(0, 240),
        expiresAt,
      });

      return {
        conflict: false as const,
        token,
        expiresAt,
        userId: userRow.id,
      };
    });

    if (result.conflict) {
      return {
        ok: false,
        status: 409,
        error: 'An admin account has already been configured. Please sign in instead.',
      };
    }

    await recordAuditLog({
      actorUserId: result.userId,
      action: 'admin.setup_complete',
      targetType: 'admin',
      targetId: email,
    });

    return {
      ok: true,
      token: result.token,
      expiresAt: result.expiresAt,
      admin: {
        email,
        displayName,
        source: 'database',
        lastLoginAt: now,
      },
    };
  } catch (error) {
    console.error('Admin setup failed:', error);
    return {
      ok: false,
      status: 500,
      error: 'Unable to initialize admin credentials right now.',
    };
  }
}

export async function loginAdmin(params: {
  email: string;
  password: string;
  ipHash: string;
  userAgent: string;
}): Promise<
  | {
      ok: true;
      token: string;
      expiresAt: Date;
      admin: {
        email: string;
        displayName: string;
        source: AdminCredentialSource;
        lastLoginAt: Date;
      };
    }
  | { ok: false; status: number; error: string }
> {
  const email = params.email.trim().toLowerCase();
  const password = params.password;

  if (!isValidAdminEmail(email) || !password) {
    return { ok: false, status: 400, error: 'Enter both admin email and password.' };
  }

  // Environment variable override always takes precedence when both are configured.
  const envCreds = getEnvAdminCredentials();
  if (envCreds) {
    const emailMatches = timingSafeTextEqual(email, envCreds.email);
    const passwordMatches = timingSafeTextEqual(password, envCreds.password);
    if (!emailMatches || !passwordMatches) {
      await recordAuditLog({
        actorUserId: null,
        action: 'admin.login_failed',
        targetType: 'admin',
        targetId: email,
        metadata: { source: 'env' },
      });
      return { ok: false, status: 401, error: 'Invalid admin email or password.' };
    }

    const displayName = 'Platform Administrator';
    const { user } = await ensureAdminUserRecord(envCreds.email, displayName);
    const now = new Date();
    const session = await createAdminSession({
      email: envCreds.email,
      userId: user.id,
      ipHash: params.ipHash,
      userAgent: params.userAgent,
    });

    await recordAuditLog({
      actorUserId: user.id,
      action: 'admin.login_success',
      targetType: 'admin',
      targetId: envCreds.email,
      metadata: { source: 'env' },
    });

    return {
      ok: true,
      token: session.token,
      expiresAt: session.expiresAt,
      admin: {
        email: envCreds.email,
        displayName,
        source: 'env',
        lastLoginAt: now,
      },
    };
  }

  const allCreds = await db.select().from(adminCredentials).limit(1);
  const cred = allCreds[0];
  if (!cred) {
    return {
      ok: false,
      status: 409,
      error: 'Admin console has not been initialized yet.',
    };
  }

  const now = new Date();
  if (cred.lockedUntil && cred.lockedUntil > now) {
    const remainingMin = Math.max(1, Math.ceil((cred.lockedUntil.getTime() - now.getTime()) / 60000));
    return {
      ok: false,
      status: 429,
      error: `Too many failed attempts. Try again in ${remainingMin} minute${remainingMin === 1 ? '' : 's'}.`,
    };
  }

  const emailMatches = timingSafeTextEqual(email, cred.email.toLowerCase());
  const passwordMatches = verifyPasswordHash(password, cred.passwordHash);

  if (!emailMatches || !passwordMatches) {
    const nextAttempts = (cred.lockedUntil && cred.lockedUntil <= now ? 0 : cred.failedAttempts) + 1;
    const shouldLock = nextAttempts >= MAX_FAILED_ATTEMPTS;
    await db
      .update(adminCredentials)
      .set({
        failedAttempts: shouldLock ? 0 : nextAttempts,
        lockedUntil: shouldLock ? new Date(now.getTime() + LOCKOUT_DURATION_MS) : null,
        updatedAt: now,
      })
      .where(eq(adminCredentials.id, cred.id));

    await recordAuditLog({
      actorUserId: null,
      action: shouldLock ? 'admin.login_locked' : 'admin.login_failed',
      targetType: 'admin',
      targetId: email,
      metadata: { attempts: nextAttempts },
    });

    if (shouldLock) {
      return {
        ok: false,
        status: 429,
        error: 'Too many failed attempts. Admin sign-in is locked for 15 minutes.',
      };
    }

    return { ok: false, status: 401, error: 'Invalid admin email or password.' };
  }

  const { user } = await ensureAdminUserRecord(cred.email, cred.displayName);

  await db
    .update(adminCredentials)
    .set({
      userId: user.id,
      failedAttempts: 0,
      lockedUntil: null,
      lastLoginAt: now,
      updatedAt: now,
    })
    .where(eq(adminCredentials.id, cred.id));

  const session = await createAdminSession({
    email: cred.email,
    userId: user.id,
    ipHash: params.ipHash,
    userAgent: params.userAgent,
  });

  await recordAuditLog({
    actorUserId: user.id,
    action: 'admin.login_success',
    targetType: 'admin',
    targetId: cred.email,
    metadata: { source: 'database' },
  });

  return {
    ok: true,
    token: session.token,
    expiresAt: session.expiresAt,
    admin: {
      email: cred.email,
      displayName: cred.displayName,
      source: 'database',
      lastLoginAt: now,
    },
  };
}

export async function verifyAdminSessionToken(
  token: string
): Promise<AdminSessionContext | null> {
  if (!isAdminBearerToken(token)) return null;
  const tokenHash = sha256Hex(token);
  const now = new Date();

  const rows = await db
    .select()
    .from(adminSessions)
    .where(
      and(
        eq(adminSessions.tokenHash, tokenHash),
        isNull(adminSessions.revokedAt),
        gt(adminSessions.expiresAt, now)
      )
    )
    .limit(1);

  const session = rows[0];
  if (!session) return null;

  const config = await getAdminConfigStatus();
  const envCreds = getEnvAdminCredentials();

  // If env override is enabled, reject sessions issued for any other email.
  if (envCreds && session.adminEmail.toLowerCase() !== envCreds.email) {
    return null;
  }

  let displayName = 'Platform Administrator';
  let lastLoginAt: Date | null = null;
  if (!envCreds) {
    const credRows = await db
      .select()
      .from(adminCredentials)
      .where(eq(adminCredentials.email, session.adminEmail.toLowerCase()))
      .limit(1);
    if (!credRows[0]) {
      return null;
    }
    displayName = credRows[0].displayName;
    lastLoginAt = credRows[0].lastLoginAt;
  }

  const { user, profile } = await ensureAdminUserRecord(session.adminEmail, displayName);

  return {
    sessionId: session.id,
    email: session.adminEmail,
    displayName,
    source: config.source,
    expiresAt: session.expiresAt,
    lastLoginAt,
    user,
    profile,
  };
}

export async function revokeAdminSessionByToken(token: string): Promise<boolean> {
  if (!isAdminBearerToken(token)) return false;
  const tokenHash = sha256Hex(token);
  const updated = await db
    .update(adminSessions)
    .set({ revokedAt: new Date() })
    .where(and(eq(adminSessions.tokenHash, tokenHash), isNull(adminSessions.revokedAt)))
    .returning();
  return updated.length > 0;
}

export async function listActiveAdminSessions(
  currentSessionId: number | null
): Promise<ActiveAdminSessionItem[]> {
  const now = new Date();
  const rows = await db
    .select({
      id: adminSessions.id,
      adminEmail: adminSessions.adminEmail,
      userAgent: adminSessions.userAgent,
      createdAt: adminSessions.createdAt,
      expiresAt: adminSessions.expiresAt,
    })
    .from(adminSessions)
    .where(and(isNull(adminSessions.revokedAt), gt(adminSessions.expiresAt, now)))
    .orderBy(desc(adminSessions.createdAt))
    .limit(20);

  return rows.map((row) => ({
    id: row.id,
    adminEmail: row.adminEmail,
    userAgent: row.userAgent || 'Browser session',
    createdAt: row.createdAt.toISOString(),
    expiresAt: row.expiresAt.toISOString(),
    isCurrent: currentSessionId !== null && row.id === currentSessionId,
  }));
}

export async function revokeAdminSessionById(
  sessionId: number,
  actorUserId: number
): Promise<boolean> {
  const updated = await db
    .update(adminSessions)
    .set({ revokedAt: new Date() })
    .where(and(eq(adminSessions.id, sessionId), isNull(adminSessions.revokedAt)))
    .returning();

  if (updated.length > 0) {
    await recordAuditLog({
      actorUserId,
      action: 'admin.session_revoked',
      targetType: 'admin_session',
      targetId: sessionId,
    });
    return true;
  }
  return false;
}

export async function rotateAdminCredentials(params: {
  currentSessionId: number | null;
  currentPassword: string;
  newEmail?: string;
  newPassword?: string;
  newDisplayName?: string;
}): Promise<
  | { ok: true; email: string; displayName: string; revokedOtherSessions: number }
  | { ok: false; status: number; error: string }
> {
  if (getEnvAdminCredentials()) {
    return {
      ok: false,
      status: 400,
      error:
        'Admin credentials are managed via environment variables (ADMIN_EMAIL / ADMIN_PASSWORD). Update them in Settings -> Secrets.',
    };
  }

  const rows = await db.select().from(adminCredentials).limit(1);
  const cred = rows[0];
  if (!cred) {
    return { ok: false, status: 404, error: 'Admin credential record not found.' };
  }

  if (!verifyPasswordHash(params.currentPassword, cred.passwordHash)) {
    return { ok: false, status: 401, error: 'Current password is incorrect.' };
  }

  const nextEmail = params.newEmail ? params.newEmail.trim().toLowerCase() : cred.email;
  if (!isValidAdminEmail(nextEmail)) {
    return { ok: false, status: 400, error: 'Enter a valid admin email address.' };
  }

  let nextPasswordHash = cred.passwordHash;
  const passwordChanged = Boolean(params.newPassword && params.newPassword.length > 0);
  if (passwordChanged) {
    const pwError = validateAdminPassword(params.newPassword!);
    if (pwError) {
      return { ok: false, status: 400, error: pwError };
    }
    nextPasswordHash = hashPassword(params.newPassword!);
  }

  const nextDisplayName =
    params.newDisplayName !== undefined
      ? params.newDisplayName.trim().slice(0, 80) || 'Platform Administrator'
      : cred.displayName;

  const { user } = await ensureAdminUserRecord(nextEmail, nextDisplayName);
  const now = new Date();

  await db
    .update(adminCredentials)
    .set({
      email: nextEmail,
      passwordHash: nextPasswordHash,
      displayName: nextDisplayName,
      userId: user.id,
      updatedAt: now,
    })
    .where(eq(adminCredentials.id, cred.id));

  await db
    .update(profiles)
    .set({ displayName: nextDisplayName, updatedAt: now })
    .where(eq(profiles.userId, user.id));

  let revokedOtherSessions = 0;
  if (passwordChanged || nextEmail !== cred.email) {
    const revoked = params.currentSessionId
      ? await db
          .update(adminSessions)
          .set({ revokedAt: now })
          .where(
            and(
              isNull(adminSessions.revokedAt),
              ne(adminSessions.id, params.currentSessionId)
            )
          )
          .returning()
      : await db
          .update(adminSessions)
          .set({ revokedAt: now })
          .where(isNull(adminSessions.revokedAt))
          .returning();
    revokedOtherSessions = revoked.length;

    if (params.currentSessionId) {
      await db
        .update(adminSessions)
        .set({ adminEmail: nextEmail, userId: user.id })
        .where(eq(adminSessions.id, params.currentSessionId));
    }
  }

  await recordAuditLog({
    actorUserId: user.id,
    action: 'admin.credentials_updated',
    targetType: 'admin',
    targetId: nextEmail,
    metadata: {
      emailChanged: nextEmail !== cred.email,
      passwordChanged,
      revokedOtherSessions,
    },
  });

  return {
    ok: true,
    email: nextEmail,
    displayName: nextDisplayName,
    revokedOtherSessions,
  };
}

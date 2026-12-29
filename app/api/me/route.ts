import { NextResponse } from 'next/server';
import { eq, sql } from 'drizzle-orm';
import { db } from '../../../src/db/index.ts';
import { documents, favorites, profiles, users } from '../../../src/db/schema.ts';
import { requireAuthContext } from '../../../src/lib/auth-server.ts';
import { profileUpdateSchema } from '../../../src/lib/validation.ts';
import { ensureSeeded } from '../../../src/lib/seed.ts';

export async function GET(req: Request) {
  await ensureSeeded();
  const auth = await requireAuthContext(req);
  if (!auth.ok) {
    return NextResponse.json({ error: auth.error }, { status: auth.status });
  }

  try {
    const userId = auth.ctx.user.id;
    const [uploadAgg, favAgg] = await Promise.all([
      db
        .select({
          total: sql<number>`count(*)::int`,
          privateCount: sql<number>`count(CASE WHEN ${documents.visibility} = 'private' THEN 1 END)::int`,
          publicCount: sql<number>`count(CASE WHEN ${documents.visibility} = 'public' THEN 1 END)::int`,
          unlistedCount: sql<number>`count(CASE WHEN ${documents.visibility} = 'unlisted' THEN 1 END)::int`,
          storageBytes: sql<number>`coalesce(sum(${documents.fileSizeBytes}), 0)::bigint`,
        })
        .from(documents)
        .where(eq(documents.ownerId, userId)),
      db
        .select({ count: sql<number>`count(*)::int` })
        .from(favorites)
        .where(eq(favorites.userId, userId)),
    ]);

    const realUsed = Number(uploadAgg[0]?.storageBytes ?? 0);

    return NextResponse.json({
      user: {
        id: auth.ctx.user.id,
        uid: auth.ctx.user.uid,
        email: auth.ctx.user.email,
        role: auth.ctx.user.role,
        isSuspended: auth.ctx.user.isSuspended,
        storageQuotaBytes: auth.ctx.user.storageQuotaBytes,
        storageUsedBytes: realUsed,
        emailVerified: Boolean(auth.ctx.decoded.email_verified),
        createdAt: auth.ctx.user.createdAt,
      },
      profile: auth.ctx.profile,
      stats: {
        totalUploads: uploadAgg[0]?.total ?? 0,
        privateDocuments: uploadAgg[0]?.privateCount ?? 0,
        publicDocuments: uploadAgg[0]?.publicCount ?? 0,
        unlistedDocuments: uploadAgg[0]?.unlistedCount ?? 0,
        favoritesCount: favAgg[0]?.count ?? 0,
      },
    });
  } catch (error) {
    console.error('Failed to fetch user summary:', error);
    return NextResponse.json({ error: 'Unable to load profile.' }, { status: 500 });
  }
}

export async function PATCH(req: Request) {
  const auth = await requireAuthContext(req);
  if (!auth.ok) {
    return NextResponse.json({ error: auth.error }, { status: auth.status });
  }

  try {
    const body = await req.json();
    const parsed = profileUpdateSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message ?? 'Invalid profile update.' },
        { status: 400 }
      );
    }

    const { displayName, university, department, semester, bio, themePreference } =
      parsed.data;

    const updated = await db
      .insert(profiles)
      .values({
        userId: auth.ctx.user.id,
        displayName,
        university,
        department,
        semester,
        bio,
        themePreference: themePreference ?? auth.ctx.profile?.themePreference ?? 'system',
        updatedAt: new Date(),
      })
      .onConflictDoUpdate({
        target: profiles.userId,
        set: {
          displayName,
          university,
          department,
          semester,
          bio,
          ...(themePreference ? { themePreference } : {}),
          updatedAt: new Date(),
        },
      })
      .returning();

    await db
      .update(users)
      .set({ updatedAt: new Date() })
      .where(eq(users.id, auth.ctx.user.id));

    return NextResponse.json({ profile: updated[0] });
  } catch (error) {
    console.error('Failed to update profile:', error);
    return NextResponse.json({ error: 'Unable to save profile.' }, { status: 500 });
  }
}

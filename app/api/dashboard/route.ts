import { NextResponse } from 'next/server';
import { and, desc, eq, sql } from 'drizzle-orm';
import { db } from '../../../src/db/index.ts';
import {
  documentCategories,
  documents,
  downloads,
  favorites,
  profiles,
  recentViews,
} from '../../../src/db/schema.ts';
import { requireAuthContext } from '../../../src/lib/auth-server.ts';
import { ensureSeeded } from '../../../src/lib/seed.ts';

export async function GET(req: Request) {
  await ensureSeeded();
  const auth = await requireAuthContext(req);
  if (!auth.ok) {
    return NextResponse.json({ error: auth.error }, { status: auth.status });
  }

  try {
    const userId = auth.ctx.user.id;

    const docProjection = {
      id: documents.id,
      title: documents.title,
      subject: documents.subject,
      courseCode: documents.courseCode,
      university: documents.university,
      semester: documents.semester,
      fileName: documents.fileName,
      fileSizeBytes: documents.fileSizeBytes,
      pageCount: documents.pageCount,
      visibility: documents.visibility,
      thumbnailUrl: documents.thumbnailUrl,
      downloadCount: documents.downloadCount,
      viewCount: documents.viewCount,
      createdAt: documents.createdAt,
      categoryName: documentCategories.name,
      uploaderName: profiles.displayName,
    };

    const [
      recentlyViewed,
      recentlyDownloaded,
      myUploads,
      privateVault,
      savedFavorites,
      popularMaterials,
      storageAgg,
    ] = await Promise.all([
      db
        .select({ ...docProjection, viewedAt: recentViews.viewedAt })
        .from(recentViews)
        .innerJoin(documents, eq(recentViews.documentId, documents.id))
        .leftJoin(documentCategories, eq(documents.categoryId, documentCategories.id))
        .leftJoin(profiles, eq(documents.ownerId, profiles.userId))
        .where(eq(recentViews.userId, userId))
        .orderBy(desc(recentViews.viewedAt))
        .limit(6),

      db
        .select({ ...docProjection, downloadedAt: downloads.createdAt })
        .from(downloads)
        .innerJoin(documents, eq(downloads.documentId, documents.id))
        .leftJoin(documentCategories, eq(documents.categoryId, documentCategories.id))
        .leftJoin(profiles, eq(documents.ownerId, profiles.userId))
        .where(eq(downloads.userId, userId))
        .orderBy(desc(downloads.createdAt))
        .limit(6),

      db
        .select(docProjection)
        .from(documents)
        .leftJoin(documentCategories, eq(documents.categoryId, documentCategories.id))
        .leftJoin(profiles, eq(documents.ownerId, profiles.userId))
        .where(eq(documents.ownerId, userId))
        .orderBy(desc(documents.createdAt))
        .limit(6),

      db
        .select(docProjection)
        .from(documents)
        .leftJoin(documentCategories, eq(documents.categoryId, documentCategories.id))
        .leftJoin(profiles, eq(documents.ownerId, profiles.userId))
        .where(and(eq(documents.ownerId, userId), eq(documents.visibility, 'private')))
        .orderBy(desc(documents.createdAt))
        .limit(6),

      db
        .select(docProjection)
        .from(favorites)
        .innerJoin(documents, eq(favorites.documentId, documents.id))
        .leftJoin(documentCategories, eq(documents.categoryId, documentCategories.id))
        .leftJoin(profiles, eq(documents.ownerId, profiles.userId))
        .where(eq(favorites.userId, userId))
        .orderBy(desc(favorites.createdAt))
        .limit(6),

      db
        .select(docProjection)
        .from(documents)
        .leftJoin(documentCategories, eq(documents.categoryId, documentCategories.id))
        .leftJoin(profiles, eq(documents.ownerId, profiles.userId))
        .where(and(eq(documents.visibility, 'public'), eq(documents.moderationStatus, 'approved')))
        .orderBy(desc(documents.downloadCount), desc(documents.viewCount), desc(documents.createdAt))
        .limit(6),

      db
        .select({
          totalUploads: sql<number>`count(*)::int`,
          privateCount: sql<number>`count(CASE WHEN ${documents.visibility} = 'private' THEN 1 END)::int`,
          unlistedCount: sql<number>`count(CASE WHEN ${documents.visibility} = 'unlisted' THEN 1 END)::int`,
          publicCount: sql<number>`count(CASE WHEN ${documents.visibility} = 'public' THEN 1 END)::int`,
          storageBytes: sql<number>`coalesce(sum(${documents.fileSizeBytes}), 0)::bigint`,
          totalDownloadsReceived: sql<number>`coalesce(sum(${documents.downloadCount}), 0)::int`,
        })
        .from(documents)
        .where(eq(documents.ownerId, userId)),
    ]);

    // Recommended documents based on user's university/department or latest public
    const uni = auth.ctx.profile?.university?.trim();
    const recommended = uni
      ? await db
          .select(docProjection)
          .from(documents)
          .leftJoin(documentCategories, eq(documents.categoryId, documentCategories.id))
          .leftJoin(profiles, eq(documents.ownerId, profiles.userId))
          .where(
            and(
              eq(documents.visibility, 'public'),
              eq(documents.moderationStatus, 'approved'),
              sql`lower(${documents.university}) LIKE ${`%${uni.toLowerCase()}%`}`
            )
          )
          .orderBy(desc(documents.createdAt))
          .limit(4)
      : popularMaterials.slice(0, 4);

    return NextResponse.json({
      storage: {
        usedBytes: Number(storageAgg[0]?.storageBytes ?? 0),
        quotaBytes: auth.ctx.user.storageQuotaBytes,
        totalUploads: storageAgg[0]?.totalUploads ?? 0,
        privateCount: storageAgg[0]?.privateCount ?? 0,
        unlistedCount: storageAgg[0]?.unlistedCount ?? 0,
        publicCount: storageAgg[0]?.publicCount ?? 0,
        totalDownloadsReceived: storageAgg[0]?.totalDownloadsReceived ?? 0,
      },
      recentlyViewed,
      recentlyDownloaded,
      myUploads,
      privateVault,
      favorites: savedFavorites,
      popularMaterials,
      recommended: recommended.length > 0 ? recommended : popularMaterials.slice(0, 4),
    });
  } catch (error) {
    console.error('Failed to load dashboard data:', error);
    return NextResponse.json({ error: 'Unable to load dashboard.' }, { status: 500 });
  }
}

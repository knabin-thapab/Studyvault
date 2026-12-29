import { NextResponse } from 'next/server';
import { and, eq, sql } from 'drizzle-orm';
import { db } from '../../../../src/db/index.ts';
import {
  documentCategories,
  documentPermissions,
  documents,
  favorites,
  profiles,
  recentViews,
  sharedLinks,
  users,
} from '../../../../src/db/schema.ts';
import {
  getOptionalAuthContext,
  requireAuthContext,
} from '../../../../src/lib/auth-server.ts';
import { evaluateDocumentAccess } from '../../../../src/lib/access.ts';
import {
  createSignedFileToken,
  recordAuditLog,
} from '../../../../src/lib/security.ts';
import { documentUpdateSchema } from '../../../../src/lib/validation.ts';
import { ensureSeeded } from '../../../../src/lib/seed.ts';

export async function GET(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  await ensureSeeded();
  const { id } = await context.params;
  const docId = Number.parseInt(id, 10);
  if (!Number.isInteger(docId) || docId <= 0) {
    return NextResponse.json({ error: 'Invalid document ID.' }, { status: 400 });
  }

  try {
    const { searchParams } = new URL(req.url);
    const shareToken = searchParams.get('token') ?? '';
    const recordView = searchParams.get('track') !== '0';
    const includeDetails = searchParams.get('details') !== '0';

    const authCtx = await getOptionalAuthContext(req);
    const rows = await db
      .select({
        doc: documents,
        categoryName: documentCategories.name,
        categorySlug: documentCategories.slug,
        uploaderName: profiles.displayName,
        uploaderUniversity: profiles.university,
      })
      .from(documents)
      .leftJoin(documentCategories, eq(documents.categoryId, documentCategories.id))
      .leftJoin(profiles, eq(documents.ownerId, profiles.userId))
      .where(eq(documents.id, docId))
      .limit(1);

    const row = rows[0];
    if (!row) {
      return NextResponse.json({ error: 'Document not found.' }, { status: 404 });
    }

    const access = await evaluateDocumentAccess(row.doc, authCtx, shareToken);
    if (!access.canView) {
      const msg =
        access.reason === 'link_expired'
          ? 'This sharing link has expired or been revoked.'
          : access.reason === 'removed'
          ? 'This document has been removed by an administrator.'
          : authCtx
          ? 'You do not have permission to access this private document.'
          : 'This document is private. Please sign in or use an authorized sharing link.';
      return NextResponse.json({ error: msg, reason: access.reason }, { status: authCtx ? 403 : 401 });
    }

    const trackingTasks: Promise<unknown>[] = [];
    if (recordView) {
      trackingTasks.push(
        db
          .update(documents)
          .set({ viewCount: sql`${documents.viewCount} + 1` })
          .where(eq(documents.id, docId))
      );
      if (access.viaShareLinkId) {
        trackingTasks.push(
          db
            .update(sharedLinks)
            .set({ accessCount: sql`${sharedLinks.accessCount} + 1` })
            .where(eq(sharedLinks.id, access.viaShareLinkId))
        );
      }
      if (authCtx) {
        trackingTasks.push(
          db
            .insert(recentViews)
            .values({
              userId: authCtx.user.id,
              documentId: docId,
              lastPage: 1,
              viewedAt: new Date(),
            })
            .onConflictDoUpdate({
              target: [recentViews.userId, recentViews.documentId],
              set: { viewedAt: new Date() },
            })
        );
      }
    }

    let isFavorited = false;
    let lastPage = 1;
    const metaTasks: Promise<void>[] = [];
    if (authCtx) {
      metaTasks.push(
        db
          .select({ id: favorites.id })
          .from(favorites)
          .where(and(eq(favorites.userId, authCtx.user.id), eq(favorites.documentId, docId)))
          .limit(1)
          .then((fav) => {
            isFavorited = Boolean(fav[0]);
          })
      );
      metaTasks.push(
        db
          .select({ lastPage: recentViews.lastPage })
          .from(recentViews)
          .where(and(eq(recentViews.userId, authCtx.user.id), eq(recentViews.documentId, docId)))
          .limit(1)
          .then((rv) => {
            lastPage = rv[0]?.lastPage ?? 1;
          })
      );
    }

    let permissions: (typeof documentPermissions.$inferSelect)[] = [];
    let links: (typeof sharedLinks.$inferSelect)[] = [];
    if (includeDetails && (access.isOwner || access.isAdmin)) {
      metaTasks.push(
        db
          .select()
          .from(documentPermissions)
          .where(eq(documentPermissions.documentId, docId))
          .then((rows) => {
            permissions = rows;
          })
      );
      metaTasks.push(
        db
          .select()
          .from(sharedLinks)
          .where(eq(sharedLinks.documentId, docId))
          .then((rows) => {
            links = rows;
          })
      );
    }

    await Promise.all([...metaTasks, ...trackingTasks]);

    // Issue short-lived signed URLs for preview and real download
    const previewToken = createSignedFileToken({
      documentId: docId,
      userId: authCtx?.user.id ?? null,
      shareToken: shareToken || undefined,
      disposition: 'inline',
      ttlSeconds: 600,
    });
    const downloadToken = access.canDownload
      ? createSignedFileToken({
          documentId: docId,
          userId: authCtx?.user.id ?? null,
          shareToken: shareToken || undefined,
          disposition: 'attachment',
          ttlSeconds: 600,
        })
      : null;

    return NextResponse.json({
      document: {
        ...row.doc,
        viewCount: row.doc.viewCount + (recordView ? 1 : 0),
        categoryName: row.categoryName,
        categorySlug: row.categorySlug,
        uploaderName: row.uploaderName ?? 'Student',
        uploaderUniversity: row.uploaderUniversity ?? '',
        isFavorited,
        lastPage,
      },
      access: {
        canView: access.canView,
        canDownload: access.canDownload,
        canEdit: access.canEdit,
        isOwner: access.isOwner,
        isAdmin: access.isAdmin,
      },
      urls: {
        previewUrl: `/api/documents/${docId}/file?sig=${encodeURIComponent(previewToken)}`,
        downloadUrl: downloadToken
          ? `/api/documents/${docId}/file?sig=${encodeURIComponent(downloadToken)}&download=1`
          : null,
      },
      ...(includeDetails && (access.isOwner || access.isAdmin) ? { permissions, sharedLinks: links } : {}),
    });
  } catch (error) {
    console.error('Failed to load document details:', error);
    return NextResponse.json({ error: 'Unable to load document.' }, { status: 500 });
  }
}

export async function PATCH(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  const { id } = await context.params;
  const docId = Number.parseInt(id, 10);
  if (!Number.isInteger(docId) || docId <= 0) {
    return NextResponse.json({ error: 'Invalid document ID.' }, { status: 400 });
  }

  const auth = await requireAuthContext(req);
  if (!auth.ok) {
    return NextResponse.json({ error: auth.error }, { status: auth.status });
  }

  try {
    const existingRows = await db
      .select()
      .from(documents)
      .where(eq(documents.id, docId))
      .limit(1);
    const existing = existingRows[0];
    if (!existing) {
      return NextResponse.json({ error: 'Document not found.' }, { status: 404 });
    }

    const access = await evaluateDocumentAccess(existing, auth.ctx);
    if (!access.canEdit) {
      return NextResponse.json({ error: 'You do not have permission to edit this document.' }, { status: 403 });
    }

    const body = await req.json();
    const parsed = documentUpdateSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message ?? 'Invalid update payload.' },
        { status: 400 }
      );
    }

    const updated = await db
      .update(documents)
      .set({
        ...parsed.data,
        updatedAt: new Date(),
      })
      .where(eq(documents.id, docId))
      .returning();

    await recordAuditLog({
      actorUserId: auth.ctx.user.id,
      action: 'document.update',
      targetType: 'document',
      targetId: docId,
      metadata: parsed.data,
    });

    return NextResponse.json({ document: updated[0] });
  } catch (error) {
    console.error('Failed to update document:', error);
    return NextResponse.json({ error: 'Unable to update document.' }, { status: 500 });
  }
}

export async function DELETE(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  const { id } = await context.params;
  const docId = Number.parseInt(id, 10);
  if (!Number.isInteger(docId) || docId <= 0) {
    return NextResponse.json({ error: 'Invalid document ID.' }, { status: 400 });
  }

  const auth = await requireAuthContext(req);
  if (!auth.ok) {
    return NextResponse.json({ error: auth.error }, { status: auth.status });
  }

  try {
    const existingRows = await db
      .select()
      .from(documents)
      .where(eq(documents.id, docId))
      .limit(1);
    const existing = existingRows[0];
    if (!existing) {
      return NextResponse.json({ error: 'Document not found.' }, { status: 404 });
    }

    if (existing.ownerId !== auth.ctx.user.id && auth.ctx.user.role !== 'admin') {
      return NextResponse.json({ error: 'Only the owner or an administrator can delete this document.' }, { status: 403 });
    }

    await db.delete(documents).where(eq(documents.id, docId));

    // Recompute real storage usage for owner
    const sumRows = await db
      .select({ total: sql<number>`coalesce(sum(${documents.fileSizeBytes}), 0)::bigint` })
      .from(documents)
      .where(eq(documents.ownerId, existing.ownerId));
    await db
      .update(users)
      .set({ storageUsedBytes: Number(sumRows[0]?.total ?? 0), updatedAt: new Date() })
      .where(eq(users.id, existing.ownerId));

    await recordAuditLog({
      actorUserId: auth.ctx.user.id,
      action: 'document.delete',
      targetType: 'document',
      targetId: docId,
      metadata: { title: existing.title },
    });

    return NextResponse.json({ deleted: true, id: docId });
  } catch (error) {
    console.error('Failed to delete document:', error);
    return NextResponse.json({ error: 'Unable to delete document.' }, { status: 500 });
  }
}

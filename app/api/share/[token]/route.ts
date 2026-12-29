import { NextResponse } from 'next/server';
import { eq, sql } from 'drizzle-orm';
import { db } from '../../../../src/db/index.ts';
import {
  documentCategories,
  documents,
  profiles,
  sharedLinks,
} from '../../../../src/db/schema.ts';
import { createSignedFileToken } from '../../../../src/lib/security.ts';

export async function GET(
  _req: Request,
  context: { params: Promise<{ token: string }> }
) {
  const { token } = await context.params;
  if (!token || token.length < 10) {
    return NextResponse.json({ error: 'Invalid sharing link.' }, { status: 400 });
  }

  try {
    const linkRows = await db
      .select()
      .from(sharedLinks)
      .where(eq(sharedLinks.token, token))
      .limit(1);
    const link = linkRows[0];
    if (!link) {
      return NextResponse.json({ error: 'This sharing link was not found.' }, { status: 404 });
    }
    if (link.isRevoked) {
      return NextResponse.json(
        { error: 'This sharing link has been revoked by its owner.' },
        { status: 403 }
      );
    }
    if (link.expiresAt && new Date(link.expiresAt).getTime() < Date.now()) {
      return NextResponse.json(
        { error: 'This sharing link has expired.' },
        { status: 403 }
      );
    }

    const docRows = await db
      .select({
        doc: documents,
        categoryName: documentCategories.name,
        uploaderName: profiles.displayName,
      })
      .from(documents)
      .leftJoin(documentCategories, eq(documents.categoryId, documentCategories.id))
      .leftJoin(profiles, eq(documents.ownerId, profiles.userId))
      .where(eq(documents.id, link.documentId))
      .limit(1);

    const row = docRows[0];
    if (!row || row.doc.moderationStatus === 'removed') {
      return NextResponse.json({ error: 'Document is no longer available.' }, { status: 404 });
    }

    await db
      .update(sharedLinks)
      .set({ accessCount: sql`${sharedLinks.accessCount} + 1` })
      .where(eq(sharedLinks.id, link.id));

    const previewToken = createSignedFileToken({
      documentId: row.doc.id,
      userId: null,
      shareToken: token,
      disposition: 'inline',
      ttlSeconds: 600,
    });
    const downloadToken = link.allowDownload
      ? createSignedFileToken({
          documentId: row.doc.id,
          userId: null,
          shareToken: token,
          disposition: 'attachment',
          ttlSeconds: 600,
        })
      : null;

    return NextResponse.json({
      document: {
        id: row.doc.id,
        title: row.doc.title,
        description: row.doc.description,
        subject: row.doc.subject,
        courseCode: row.doc.courseCode,
        university: row.doc.university,
        semester: row.doc.semester,
        fileName: row.doc.fileName,
        mimeType: row.doc.mimeType,
        fileSizeBytes: row.doc.fileSizeBytes,
        pageCount: row.doc.pageCount,
        visibility: row.doc.visibility,
        thumbnailUrl: row.doc.thumbnailUrl,
        downloadCount: row.doc.downloadCount,
        categoryName: row.categoryName,
        uploaderName: row.uploaderName ?? 'Student',
        createdAt: row.doc.createdAt,
      },
      shareLink: {
        label: link.label,
        allowDownload: link.allowDownload,
        expiresAt: link.expiresAt,
      },
      urls: {
        previewUrl: `/api/documents/${row.doc.id}/file?sig=${encodeURIComponent(previewToken)}`,
        downloadUrl: downloadToken
          ? `/api/documents/${row.doc.id}/file?sig=${encodeURIComponent(downloadToken)}&download=1`
          : null,
      },
    });
  } catch (error) {
    console.error('Failed to resolve share link:', error);
    return NextResponse.json({ error: 'Unable to open sharing link.' }, { status: 500 });
  }
}

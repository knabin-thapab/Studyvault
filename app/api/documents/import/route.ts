import { NextResponse } from 'next/server';
import { and, eq, sql } from 'drizzle-orm';
import { db } from '../../../../src/db/index.ts';
import {
  documentCategories,
  documentFiles,
  documents,
  uploadLogs,
  users,
} from '../../../../src/db/schema.ts';
import { requireAuthContext } from '../../../../src/lib/auth-server.ts';
import {
  checkRateLimit,
  hashClientIp,
  recordAuditLog,
  sanitizeFileName,
  sha256Hex,
} from '../../../../src/lib/security.ts';
import { extractPdfMetadata } from '../../../../src/lib/pdf-utils.ts';
import { extractHtmlMetadata } from '../../../../src/lib/html-utils.ts';
import { resolveAndFetchPdf } from '../../../../src/lib/pdf-url-resolver.ts';
import { externalImportSchema } from '../../../../src/lib/validation.ts';
import { getSubjectThumbnail } from '../../../../src/lib/format.ts';

export async function POST(req: Request) {
  const rl = checkRateLimit(`import:${hashClientIp(req)}`, 12, 60_000);
  if (!rl.allowed) {
    return NextResponse.json(
      { error: `Rate limit reached. Try again in ${rl.retryAfterSec}s.` },
      { status: 429 }
    );
  }

  const auth = await requireAuthContext(req);
  if (!auth.ok) {
    return NextResponse.json({ error: auth.error }, { status: auth.status });
  }

  try {
    const body = await req.json();
    const parsed = externalImportSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message ?? 'Invalid import parameters.' },
        { status: 400 }
      );
    }

    let resolved;
    try {
      resolved = await resolveAndFetchPdf(
        parsed.data.sourceUrl,
        !parsed.data.preferHtml,
        Boolean(parsed.data.preferHtml)
      );
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to fetch document from URL.';
      return NextResponse.json({ error: msg }, { status: 400 });
    }

    if (resolved.kind === 'candidates') {
      return NextResponse.json(
        {
          error:
            'This page links to multiple PDFs. Use Link Downloader to pick the exact PDF you want to save.',
          candidates: resolved.candidates,
        },
        { status: 400 }
      );
    }

    const { buffer, finalUrl, fileName: resolvedFileName, kind } = resolved;
    const isHtml = kind === 'html';
    const hash = sha256Hex(buffer);
    const dup = await db
      .select({ id: documents.id, title: documents.title })
      .from(documents)
      .where(and(eq(documents.ownerId, auth.ctx.user.id), eq(documents.fileHashSha256, hash)))
      .limit(1);

    if (dup[0]) {
      return NextResponse.json(
        {
          error: `Already in your vault as "${dup[0].title}".`,
          duplicateDocumentId: dup[0].id,
        },
        { status: 409 }
      );
    }

    const usedRows = await db
      .select({ total: sql<number>`coalesce(sum(${documents.fileSizeBytes}), 0)::bigint` })
      .from(documents)
      .where(eq(documents.ownerId, auth.ctx.user.id));
    const currentUsed = Number(usedRows[0]?.total ?? 0);
    if (currentUsed + buffer.length > auth.ctx.user.storageQuotaBytes) {
      return NextResponse.json(
        { error: 'Importing this file would exceed your storage quota.' },
        { status: 400 }
      );
    }

    let meta: { pageCount: number; title: string; author: string };
    if (isHtml) {
      meta = extractHtmlMetadata(buffer);
    } else {
      try {
        meta = await extractPdfMetadata(buffer);
      } catch {
        return NextResponse.json(
          { error: 'Encrypted, DRM-protected, or malformed PDFs cannot be imported.' },
          { status: 400 }
        );
      }
    }

    let categorySlug: string | null = null;
    if (parsed.data.categoryId) {
      const cat = await db
        .select({ slug: documentCategories.slug })
        .from(documentCategories)
        .where(eq(documentCategories.id, parsed.data.categoryId))
        .limit(1);
      categorySlug = cat[0]?.slug ?? null;
    }

    const defaultExt = isHtml ? '.html' : '.pdf';
    const fileName = sanitizeFileName(resolvedFileName || `${parsed.data.title}${defaultExt}`, defaultExt);
    const finalHost = new URL(finalUrl).hostname;

    const inserted = await db
      .insert(documents)
      .values({
        ownerId: auth.ctx.user.id,
        categoryId: parsed.data.categoryId ?? null,
        folderId: parsed.data.folderId ?? null,
        title: parsed.data.title,
        description: parsed.data.description,
        subject: parsed.data.subject,
        courseCode: parsed.data.courseCode,
        university: parsed.data.university,
        semester: parsed.data.semester,
        fileName,
        mimeType: isHtml ? 'text/html' : 'application/pdf',
        fileSizeBytes: buffer.length,
        fileHashSha256: hash,
        pageCount: meta.pageCount,
        pdfTitleMeta: meta.title,
        pdfAuthorMeta: meta.author,
        visibility: parsed.data.visibility,
        moderationStatus: 'approved',
        thumbnailUrl: getSubjectThumbnail(parsed.data.subject, categorySlug),
        sourceType: 'external_url',
        externalSourceUrl: finalUrl,
      })
      .returning();

    const doc = inserted[0];
    await db.insert(documentFiles).values({
      documentId: doc.id,
      contentBase64: buffer.toString('base64'),
      byteLength: buffer.length,
      sha256: hash,
    });

    await db
      .update(users)
      .set({ storageUsedBytes: currentUsed + buffer.length, updatedAt: new Date() })
      .where(eq(users.id, auth.ctx.user.id));

    await db.insert(uploadLogs).values({
      userId: auth.ctx.user.id,
      documentId: doc.id,
      fileName,
      fileSizeBytes: buffer.length,
      fileHashSha256: hash,
      status: 'success',
      reason: 'External URL import',
    });

    await recordAuditLog({
      actorUserId: auth.ctx.user.id,
      action: 'document.import_url',
      targetType: 'document',
      targetId: doc.id,
      metadata: { host: finalHost, bytes: buffer.length },
    });

    return NextResponse.json({ document: doc }, { status: 201 });
  } catch (error) {
    console.error('External PDF import failed:', error);
    return NextResponse.json({ error: 'Unable to import PDF from URL.' }, { status: 500 });
  }
}

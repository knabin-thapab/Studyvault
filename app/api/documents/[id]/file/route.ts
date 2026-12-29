import { NextResponse } from 'next/server';
import { eq, sql } from 'drizzle-orm';
import { db } from '../../../../../src/db/index.ts';
import { documentFiles, documents, downloads } from '../../../../../src/db/schema.ts';
import { getOptionalAuthContext } from '../../../../../src/lib/auth-server.ts';
import { evaluateDocumentAccess } from '../../../../../src/lib/access.ts';
import {
  checkRateLimit,
  contentDispositionAttachment,
  hashClientIp,
  sanitizeFileName,
  sha256Hex,
  verifySignedFileToken,
} from '../../../../../src/lib/security.ts';
import { HTML_SANDBOX_CSP, isHtmlDocument } from '../../../../../src/lib/html-utils.ts';

export async function GET(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  const ipHash = hashClientIp(req);
  const rl = checkRateLimit(`file:${ipHash}`, 80, 60_000);
  if (!rl.allowed) {
    return NextResponse.json(
      { error: `Rate limit reached. Retry in ${rl.retryAfterSec}s.` },
      { status: 429 }
    );
  }

  const { id } = await context.params;
  const docId = Number.parseInt(id, 10);
  if (!Number.isInteger(docId) || docId <= 0) {
    return NextResponse.json({ error: 'Invalid document ID.' }, { status: 400 });
  }

  try {
    const { searchParams } = new URL(req.url);
    const sigParam = searchParams.get('sig') ?? '';
    const forceDownload = searchParams.get('download') === '1';
    const rawShareToken = searchParams.get('token') ?? '';

    const docRows = await db
      .select()
      .from(documents)
      .where(eq(documents.id, docId))
      .limit(1);
    const doc = docRows[0];
    if (!doc) {
      return NextResponse.json({ error: 'Document not found.' }, { status: 404 });
    }

    let authorized = false;
    let canDownload = false;
    let actorUserId: number | null = null;
    let shareTokenUsed = rawShareToken;
    let disposition: 'inline' | 'attachment' = forceDownload ? 'attachment' : 'inline';

    // Path 1: Verify short-lived HMAC signed URL token issued by /api/documents/[id]
    if (sigParam) {
      const verified = verifySignedFileToken(sigParam);
      if (verified && verified.documentId === docId) {
        if (doc.moderationStatus !== 'removed' || verified.userId !== null) {
          authorized = true;
          actorUserId = verified.userId;
          shareTokenUsed = verified.shareToken;
          canDownload = verified.disposition === 'attachment' || !forceDownload;
          disposition = forceDownload ? 'attachment' : verified.disposition;
          // Ensure revoked share links immediately stop working even if signed URL not yet expired
          if (verified.shareToken) {
            const recheck = await evaluateDocumentAccess(doc, null, verified.shareToken);
            if (!recheck.canView && doc.visibility !== 'public') {
              authorized = false;
              canDownload = false;
            } else if (forceDownload && !recheck.canDownload && doc.visibility !== 'public') {
              canDownload = false;
            }
          }
        }
      }
    }

    // Path 2: Fallback direct Bearer auth / public check
    if (!authorized) {
      const authCtx = await getOptionalAuthContext(req);
      const access = await evaluateDocumentAccess(doc, authCtx, rawShareToken);
      authorized = access.canView;
      canDownload = access.canDownload;
      actorUserId = authCtx?.user.id ?? null;
    }

    if (!authorized || (forceDownload && !canDownload)) {
      return NextResponse.json({ error: 'Access denied.' }, { status: 403 });
    }

    const fileRows = await db
      .select({ contentBase64: documentFiles.contentBase64 })
      .from(documentFiles)
      .where(eq(documentFiles.documentId, docId))
      .limit(1);

    if (!fileRows[0]) {
      return NextResponse.json({ error: 'PDF binary missing from storage.' }, { status: 404 });
    }

    const buffer = Buffer.from(fileRows[0].contentBase64, 'base64');

    // Record real download strictly when attachment download is requested
    if (disposition === 'attachment') {
      await db
        .update(documents)
        .set({ downloadCount: sql`${documents.downloadCount} + 1` })
        .where(eq(documents.id, docId));

      await db.insert(downloads).values({
        documentId: docId,
        userId: actorUserId,
        shareTokenHash: shareTokenUsed ? sha256Hex(shareTokenUsed).slice(0, 24) : '',
        ipHash,
      });
    }

    const isHtml = isHtmlDocument(doc);
    const safeFileName = sanitizeFileName(doc.fileName, isHtml ? '.html' : '.pdf');
    const headers = new Headers();
    headers.set('Content-Type', isHtml ? 'text/html; charset=utf-8' : 'application/pdf');
    headers.set('Content-Length', String(buffer.length));
    headers.set('X-Content-Type-Options', 'nosniff');
    if (isHtml) {
      headers.set('Content-Security-Policy', HTML_SANDBOX_CSP);
    }
    headers.set(
      'Cache-Control',
      disposition === 'attachment' || shareTokenUsed
        ? 'no-store'
        : 'private, max-age=180'
    );
    headers.set(
      'Content-Disposition',
      disposition === 'attachment'
        ? contentDispositionAttachment(safeFileName)
        : `inline; filename="${safeFileName.replace(/"/g, '')}"`
    );

    return new Response(new Uint8Array(buffer), { status: 200, headers });
  } catch (error) {
    console.error('Failed to stream document:', error);
    return NextResponse.json({ error: 'Unable to retrieve document file.' }, { status: 500 });
  }
}

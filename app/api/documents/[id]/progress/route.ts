import { NextResponse } from 'next/server';
import { eq } from 'drizzle-orm';
import { db } from '../../../../../src/db/index.ts';
import { documents, recentViews } from '../../../../../src/db/schema.ts';
import { requireAuthContext } from '../../../../../src/lib/auth-server.ts';
import { evaluateDocumentAccess } from '../../../../../src/lib/access.ts';

export async function POST(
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
    const body = await req.json();
    const rawPage = Number(body?.page);
    const shareToken = typeof body?.shareToken === 'string' ? body.shareToken : '';
    if (!Number.isInteger(rawPage) || rawPage < 1) {
      return NextResponse.json({ error: 'Invalid page number.' }, { status: 400 });
    }

    const docRows = await db
      .select()
      .from(documents)
      .where(eq(documents.id, docId))
      .limit(1);
    const doc = docRows[0];
    if (!doc) {
      return NextResponse.json({ error: 'Document not found.' }, { status: 404 });
    }

    const access = await evaluateDocumentAccess(doc, auth.ctx, shareToken);
    if (!access.canView) {
      return NextResponse.json({ error: 'Access denied.' }, { status: 403 });
    }

    const clampedPage = Math.max(1, Math.min(doc.pageCount || 1, rawPage));

    await db
      .insert(recentViews)
      .values({
        userId: auth.ctx.user.id,
        documentId: docId,
        lastPage: clampedPage,
        viewedAt: new Date(),
      })
      .onConflictDoUpdate({
        target: [recentViews.userId, recentViews.documentId],
        set: { lastPage: clampedPage, viewedAt: new Date() },
      });

    return NextResponse.json({ saved: true, lastPage: clampedPage });
  } catch (error) {
    console.error('Failed to save reading progress:', error);
    return NextResponse.json({ error: 'Unable to save reading progress.' }, { status: 500 });
  }
}

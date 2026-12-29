import { NextResponse } from 'next/server';
import { and, eq } from 'drizzle-orm';
import { db } from '../../../../../src/db/index.ts';
import { documents, favorites } from '../../../../../src/db/schema.ts';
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
    const docRows = await db
      .select()
      .from(documents)
      .where(eq(documents.id, docId))
      .limit(1);
    const doc = docRows[0];
    if (!doc) {
      return NextResponse.json({ error: 'Document not found.' }, { status: 404 });
    }

    const access = await evaluateDocumentAccess(doc, auth.ctx);
    if (!access.canView) {
      return NextResponse.json({ error: 'Cannot favorite a document you cannot access.' }, { status: 403 });
    }

    const existing = await db
      .select()
      .from(favorites)
      .where(
        and(eq(favorites.userId, auth.ctx.user.id), eq(favorites.documentId, docId))
      )
      .limit(1);

    if (existing[0]) {
      await db.delete(favorites).where(eq(favorites.id, existing[0].id));
      return NextResponse.json({ favorited: false });
    }

    await db.insert(favorites).values({
      userId: auth.ctx.user.id,
      documentId: docId,
    });
    return NextResponse.json({ favorited: true });
  } catch (error) {
    console.error('Failed to toggle favorite:', error);
    return NextResponse.json({ error: 'Unable to update favorite.' }, { status: 500 });
  }
}

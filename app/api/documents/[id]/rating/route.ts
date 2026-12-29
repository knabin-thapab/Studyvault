import { NextResponse } from 'next/server';
import { and, eq, sql } from 'drizzle-orm';
import { z } from 'zod';
import { db } from '../../../../../src/db/index.ts';
import { documentRatings, documents } from '../../../../../src/db/schema.ts';
import {
  getOptionalAuthContext,
  requireAuthContext,
} from '../../../../../src/lib/auth-server.ts';
import { evaluateDocumentAccess } from '../../../../../src/lib/access.ts';

const ratingBodySchema = z.object({
  rating: z.number().int().min(1).max(5),
});

async function getRatingStats(docId: number, currentUserId: number | null) {
  const aggRows = await db
    .select({
      avg: sql<number | null>`round(avg(${documentRatings.rating})::numeric, 1)::float`,
      count: sql<number>`count(*)::int`,
    })
    .from(documentRatings)
    .where(eq(documentRatings.documentId, docId));

  const agg = aggRows[0];
  let userRating: number | null = null;
  if (currentUserId !== null) {
    const mine = await db
      .select({ rating: documentRatings.rating })
      .from(documentRatings)
      .where(
        and(
          eq(documentRatings.documentId, docId),
          eq(documentRatings.userId, currentUserId)
        )
      )
      .limit(1);
    if (mine[0]) {
      userRating = mine[0].rating;
    }
  }

  return {
    average: agg && agg.count > 0 && agg.avg !== null ? Number(agg.avg) : null,
    count: agg?.count ?? 0,
    userRating,
  };
}

export async function GET(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  const { id } = await context.params;
  const docId = Number.parseInt(id, 10);
  if (!Number.isInteger(docId) || docId <= 0) {
    return NextResponse.json({ error: 'Invalid document ID.' }, { status: 400 });
  }

  try {
    const authCtx = await getOptionalAuthContext(req);
    const docRows = await db
      .select()
      .from(documents)
      .where(eq(documents.id, docId))
      .limit(1);
    const doc = docRows[0];
    if (!doc) {
      return NextResponse.json({ error: 'Document not found.' }, { status: 404 });
    }

    const access = await evaluateDocumentAccess(doc, authCtx);
    if (!access.canView) {
      return NextResponse.json(
        { error: 'You do not have permission to view ratings for this document.' },
        { status: authCtx ? 403 : 401 }
      );
    }

    const stats = await getRatingStats(docId, authCtx?.user.id ?? null);
    return NextResponse.json(stats);
  } catch (error) {
    console.error('Failed to fetch document rating:', error);
    return NextResponse.json({ error: 'Unable to load rating.' }, { status: 500 });
  }
}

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

  let parsedBody: z.infer<typeof ratingBodySchema>;
  try {
    const raw = await req.json();
    const res = ratingBodySchema.safeParse(raw);
    if (!res.success) {
      return NextResponse.json(
        { error: 'Rating must be a whole number between 1 and 5.' },
        { status: 400 }
      );
    }
    parsedBody = res.data;
  } catch {
    return NextResponse.json({ error: 'Invalid JSON request body.' }, { status: 400 });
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
      return NextResponse.json(
        { error: 'Cannot rate a document you cannot access.' },
        { status: 403 }
      );
    }

    const existing = await db
      .select({ id: documentRatings.id })
      .from(documentRatings)
      .where(
        and(
          eq(documentRatings.userId, auth.ctx.user.id),
          eq(documentRatings.documentId, docId)
        )
      )
      .limit(1);

    if (existing[0]) {
      await db
        .update(documentRatings)
        .set({
          rating: parsedBody.rating,
          updatedAt: new Date(),
        })
        .where(eq(documentRatings.id, existing[0].id));
    } else {
      await db.insert(documentRatings).values({
        documentId: docId,
        userId: auth.ctx.user.id,
        rating: parsedBody.rating,
      });
    }

    const stats = await getRatingStats(docId, auth.ctx.user.id);
    return NextResponse.json(stats);
  } catch (error) {
    console.error('Failed to save document rating:', error);
    return NextResponse.json({ error: 'Unable to save rating.' }, { status: 500 });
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
    await db
      .delete(documentRatings)
      .where(
        and(
          eq(documentRatings.userId, auth.ctx.user.id),
          eq(documentRatings.documentId, docId)
        )
      );

    const stats = await getRatingStats(docId, auth.ctx.user.id);
    return NextResponse.json(stats);
  } catch (error) {
    console.error('Failed to remove document rating:', error);
    return NextResponse.json({ error: 'Unable to remove rating.' }, { status: 500 });
  }
}

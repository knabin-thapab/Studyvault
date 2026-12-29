import { NextResponse } from 'next/server';
import { and, asc, eq } from 'drizzle-orm';
import { z } from 'zod';
import { db } from '../../../../../src/db/index.ts';
import { documentAnnotations, documents } from '../../../../../src/db/schema.ts';
import { requireAuthContext } from '../../../../../src/lib/auth-server.ts';
import { evaluateDocumentAccess } from '../../../../../src/lib/access.ts';

const rectSchema = z.object({
  x: z.number().min(0).max(1),
  y: z.number().min(0).max(1),
  w: z.number().min(0.002).max(1),
  h: z.number().min(0.002).max(1),
});

const createAnnotationSchema = z.object({
  type: z.enum(['highlight', 'note']),
  pageNumber: z.number().int().min(1).max(5000),
  color: z.enum(['yellow', 'blue', 'green', 'rose']).default('yellow'),
  rects: z.array(rectSchema).min(1).max(60),
  selectedText: z.string().max(2000).optional().default(''),
  noteText: z.string().max(4000).optional().default(''),
  shareToken: z.string().max(200).optional().default(''),
});

const updateAnnotationSchema = z.object({
  id: z.number().int().positive(),
  color: z.enum(['yellow', 'blue', 'green', 'rose']).optional(),
  noteText: z.string().max(4000).optional(),
});

function parseRects(raw: string): { x: number; y: number; w: number; h: number }[] {
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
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

  const auth = await requireAuthContext(req);
  if (!auth.ok) {
    return NextResponse.json({ error: auth.error }, { status: auth.status });
  }

  const { searchParams } = new URL(req.url);
  const shareToken = searchParams.get('token') ?? '';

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

    const access = await evaluateDocumentAccess(doc, auth.ctx, shareToken);
    if (!access.canView) {
      return NextResponse.json({ error: 'Access denied.' }, { status: 403 });
    }

    const rows = await db
      .select()
      .from(documentAnnotations)
      .where(
        and(
          eq(documentAnnotations.documentId, docId),
          eq(documentAnnotations.userId, auth.ctx.user.id)
        )
      )
      .orderBy(asc(documentAnnotations.pageNumber), asc(documentAnnotations.createdAt));

    return NextResponse.json({
      annotations: rows.map((row) => ({
        id: row.id,
        type: row.type as 'highlight' | 'note',
        pageNumber: row.pageNumber,
        color: row.color as 'yellow' | 'blue' | 'green' | 'rose',
        rects: parseRects(row.rectsJson),
        selectedText: row.selectedText,
        noteText: row.noteText,
        createdAt: row.createdAt.toISOString(),
        updatedAt: row.updatedAt.toISOString(),
      })),
    });
  } catch (error) {
    console.error('Failed to load annotations:', error);
    return NextResponse.json({ error: 'Unable to load annotations.' }, { status: 500 });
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

  try {
    const body = await req.json();
    const parsed = createAnnotationSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message ?? 'Invalid annotation payload.' },
        { status: 400 }
      );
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

    const access = await evaluateDocumentAccess(doc, auth.ctx, parsed.data.shareToken);
    if (!access.canView) {
      return NextResponse.json({ error: 'Access denied.' }, { status: 403 });
    }

    const clampedPage = Math.max(1, Math.min(doc.pageCount || 5000, parsed.data.pageNumber));
    const inserted = await db
      .insert(documentAnnotations)
      .values({
        documentId: docId,
        userId: auth.ctx.user.id,
        type: parsed.data.type,
        pageNumber: clampedPage,
        color: parsed.data.color,
        rectsJson: JSON.stringify(parsed.data.rects),
        selectedText: parsed.data.selectedText.trim(),
        noteText: parsed.data.noteText.trim(),
      })
      .returning();

    const row = inserted[0];
    return NextResponse.json(
      {
        annotation: {
          id: row.id,
          type: row.type as 'highlight' | 'note',
          pageNumber: row.pageNumber,
          color: row.color as 'yellow' | 'blue' | 'green' | 'rose',
          rects: parseRects(row.rectsJson),
          selectedText: row.selectedText,
          noteText: row.noteText,
          createdAt: row.createdAt.toISOString(),
          updatedAt: row.updatedAt.toISOString(),
        },
      },
      { status: 201 }
    );
  } catch (error) {
    console.error('Failed to save annotation:', error);
    return NextResponse.json({ error: 'Unable to save annotation.' }, { status: 500 });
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
    const body = await req.json();
    const parsed = updateAnnotationSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ error: 'Invalid update payload.' }, { status: 400 });
    }

    const patch: { color?: string; noteText?: string; updatedAt: Date } = {
      updatedAt: new Date(),
    };
    if (parsed.data.color !== undefined) patch.color = parsed.data.color;
    if (parsed.data.noteText !== undefined) patch.noteText = parsed.data.noteText.trim();

    const updated = await db
      .update(documentAnnotations)
      .set(patch)
      .where(
        and(
          eq(documentAnnotations.id, parsed.data.id),
          eq(documentAnnotations.documentId, docId),
          eq(documentAnnotations.userId, auth.ctx.user.id)
        )
      )
      .returning();

    const row = updated[0];
    if (!row) {
      return NextResponse.json({ error: 'Annotation not found.' }, { status: 404 });
    }

    return NextResponse.json({
      annotation: {
        id: row.id,
        type: row.type as 'highlight' | 'note',
        pageNumber: row.pageNumber,
        color: row.color as 'yellow' | 'blue' | 'green' | 'rose',
        rects: parseRects(row.rectsJson),
        selectedText: row.selectedText,
        noteText: row.noteText,
        createdAt: row.createdAt.toISOString(),
        updatedAt: row.updatedAt.toISOString(),
      },
    });
  } catch (error) {
    console.error('Failed to update annotation:', error);
    return NextResponse.json({ error: 'Unable to update annotation.' }, { status: 500 });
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

  const { searchParams } = new URL(req.url);
  const annotationId = Number.parseInt(searchParams.get('annotationId') ?? '', 10);
  if (!Number.isInteger(annotationId) || annotationId <= 0) {
    return NextResponse.json({ error: 'Invalid annotation ID.' }, { status: 400 });
  }

  try {
    const deleted = await db
      .delete(documentAnnotations)
      .where(
        and(
          eq(documentAnnotations.id, annotationId),
          eq(documentAnnotations.documentId, docId),
          eq(documentAnnotations.userId, auth.ctx.user.id)
        )
      )
      .returning({ id: documentAnnotations.id });

    if (!deleted[0]) {
      return NextResponse.json({ error: 'Annotation not found.' }, { status: 404 });
    }
    return NextResponse.json({ deleted: true, id: annotationId });
  } catch (error) {
    console.error('Failed to delete annotation:', error);
    return NextResponse.json({ error: 'Unable to delete annotation.' }, { status: 500 });
  }
}

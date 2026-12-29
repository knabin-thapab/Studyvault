import { NextResponse } from 'next/server';
import { eq } from 'drizzle-orm';
import { db } from '../../../../../src/db/index.ts';
import { documents, reports } from '../../../../../src/db/schema.ts';
import { getOptionalAuthContext } from '../../../../../src/lib/auth-server.ts';
import { reportCreateSchema } from '../../../../../src/lib/validation.ts';
import { checkRateLimit, hashClientIp } from '../../../../../src/lib/security.ts';

export async function POST(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  const rl = checkRateLimit(`report:${hashClientIp(req)}`, 10, 60_000);
  if (!rl.allowed) {
    return NextResponse.json({ error: 'Too many reports submitted. Try again later.' }, { status: 429 });
  }

  const { id } = await context.params;
  const docId = Number.parseInt(id, 10);
  if (!Number.isInteger(docId) || docId <= 0) {
    return NextResponse.json({ error: 'Invalid document ID.' }, { status: 400 });
  }

  try {
    const existing = await db
      .select({ id: documents.id })
      .from(documents)
      .where(eq(documents.id, docId))
      .limit(1);
    if (!existing[0]) {
      return NextResponse.json({ error: 'Document not found.' }, { status: 404 });
    }

    const body = await req.json();
    const parsed = reportCreateSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message ?? 'Invalid report details.' },
        { status: 400 }
      );
    }

    const authCtx = await getOptionalAuthContext(req);
    const inserted = await db
      .insert(reports)
      .values({
        documentId: docId,
        reporterUserId: authCtx?.user.id ?? null,
        reason: parsed.data.reason,
        details: parsed.data.details,
      })
      .returning();

    return NextResponse.json({ report: inserted[0] }, { status: 201 });
  } catch (error) {
    console.error('Failed to submit report:', error);
    return NextResponse.json({ error: 'Unable to submit report.' }, { status: 500 });
  }
}

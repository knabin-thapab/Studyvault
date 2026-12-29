import { NextResponse } from 'next/server';
import { and, eq } from 'drizzle-orm';
import { db } from '../../../../../src/db/index.ts';
import { documents, sharedLinks } from '../../../../../src/db/schema.ts';
import { requireAuthContext } from '../../../../../src/lib/auth-server.ts';
import { shareLinkCreateSchema } from '../../../../../src/lib/validation.ts';
import { generateSecureToken, recordAuditLog } from '../../../../../src/lib/security.ts';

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
    const docRows = await db.select().from(documents).where(eq(documents.id, docId)).limit(1);
    const doc = docRows[0];
    if (!doc) {
      return NextResponse.json({ error: 'Document not found.' }, { status: 404 });
    }
    if (doc.ownerId !== auth.ctx.user.id && auth.ctx.user.role !== 'admin') {
      return NextResponse.json({ error: 'Only the owner can create sharing links.' }, { status: 403 });
    }

    const body = await req.json();
    const parsed = shareLinkCreateSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message ?? 'Invalid link options.' },
        { status: 400 }
      );
    }

    const expiresAt =
      parsed.data.expiresInDays !== null && parsed.data.expiresInDays !== undefined
        ? new Date(Date.now() + parsed.data.expiresInDays * 86400_000)
        : null;

    const token = generateSecureToken(24);
    const inserted = await db
      .insert(sharedLinks)
      .values({
        documentId: docId,
        createdByUserId: auth.ctx.user.id,
        token,
        label: parsed.data.label,
        allowDownload: parsed.data.allowDownload,
        expiresAt,
      })
      .returning();

    await recordAuditLog({
      actorUserId: auth.ctx.user.id,
      action: 'share_link.create',
      targetType: 'document',
      targetId: docId,
      metadata: { linkId: inserted[0].id, expiresAt: expiresAt?.toISOString() ?? null },
    });

    return NextResponse.json({ shareLink: inserted[0] }, { status: 201 });
  } catch (error) {
    console.error('Failed to create share link:', error);
    return NextResponse.json({ error: 'Unable to create sharing link.' }, { status: 500 });
  }
}

export async function DELETE(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  const { id } = await context.params;
  const docId = Number.parseInt(id, 10);
  const { searchParams } = new URL(req.url);
  const linkId = Number.parseInt(searchParams.get('linkId') ?? '', 10);
  if (!Number.isInteger(docId) || !Number.isInteger(linkId)) {
    return NextResponse.json({ error: 'Invalid link identifier.' }, { status: 400 });
  }

  const auth = await requireAuthContext(req);
  if (!auth.ok) {
    return NextResponse.json({ error: auth.error }, { status: auth.status });
  }

  try {
    const docRows = await db.select().from(documents).where(eq(documents.id, docId)).limit(1);
    const doc = docRows[0];
    if (!doc) {
      return NextResponse.json({ error: 'Document not found.' }, { status: 404 });
    }
    if (doc.ownerId !== auth.ctx.user.id && auth.ctx.user.role !== 'admin') {
      return NextResponse.json({ error: 'Forbidden.' }, { status: 403 });
    }

    await db
      .update(sharedLinks)
      .set({ isRevoked: true })
      .where(and(eq(sharedLinks.id, linkId), eq(sharedLinks.documentId, docId)));

    await recordAuditLog({
      actorUserId: auth.ctx.user.id,
      action: 'share_link.revoke',
      targetType: 'document',
      targetId: docId,
      metadata: { linkId },
    });

    return NextResponse.json({ revoked: true, linkId });
  } catch (error) {
    console.error('Failed to revoke share link:', error);
    return NextResponse.json({ error: 'Unable to revoke sharing link.' }, { status: 500 });
  }
}

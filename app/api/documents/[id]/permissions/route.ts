import { NextResponse } from 'next/server';
import { and, eq } from 'drizzle-orm';
import { db } from '../../../../../src/db/index.ts';
import { documentPermissions, documents, users } from '../../../../../src/db/schema.ts';
import { requireAuthContext } from '../../../../../src/lib/auth-server.ts';
import { permissionGrantSchema } from '../../../../../src/lib/validation.ts';
import { recordAuditLog } from '../../../../../src/lib/security.ts';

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
      return NextResponse.json({ error: 'Only the owner can manage permissions.' }, { status: 403 });
    }

    const body = await req.json();
    const parsed = permissionGrantSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message ?? 'Invalid permission data.' },
        { status: 400 }
      );
    }

    const granteeEmail = parsed.data.email.toLowerCase();
    if (granteeEmail === auth.ctx.user.email.toLowerCase()) {
      return NextResponse.json({ error: 'You already own this document.' }, { status: 400 });
    }

    const matchedUsers = await db
      .select({ id: users.id })
      .from(users)
      .where(eq(users.email, granteeEmail))
      .limit(1);

    const inserted = await db
      .insert(documentPermissions)
      .values({
        documentId: docId,
        granteeEmail,
        granteeUserId: matchedUsers[0]?.id ?? null,
        grantedByUserId: auth.ctx.user.id,
        permission: parsed.data.permission,
      })
      .onConflictDoUpdate({
        target: [documentPermissions.documentId, documentPermissions.granteeEmail],
        set: {
          permission: parsed.data.permission,
          granteeUserId: matchedUsers[0]?.id ?? null,
        },
      })
      .returning();

    await recordAuditLog({
      actorUserId: auth.ctx.user.id,
      action: 'permission.grant',
      targetType: 'document',
      targetId: docId,
      metadata: { granteeEmail, permission: parsed.data.permission },
    });

    return NextResponse.json({ permission: inserted[0] }, { status: 201 });
  } catch (error) {
    console.error('Failed to grant permission:', error);
    return NextResponse.json({ error: 'Unable to grant permission.' }, { status: 500 });
  }
}

export async function DELETE(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  const { id } = await context.params;
  const docId = Number.parseInt(id, 10);
  const { searchParams } = new URL(req.url);
  const permissionId = Number.parseInt(searchParams.get('permissionId') ?? '', 10);
  if (!Number.isInteger(docId) || !Number.isInteger(permissionId)) {
    return NextResponse.json({ error: 'Invalid permission ID.' }, { status: 400 });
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
      .delete(documentPermissions)
      .where(
        and(
          eq(documentPermissions.id, permissionId),
          eq(documentPermissions.documentId, docId)
        )
      );

    await recordAuditLog({
      actorUserId: auth.ctx.user.id,
      action: 'permission.revoke',
      targetType: 'document',
      targetId: docId,
      metadata: { permissionId },
    });

    return NextResponse.json({ revoked: true, permissionId });
  } catch (error) {
    console.error('Failed to revoke permission:', error);
    return NextResponse.json({ error: 'Unable to revoke permission.' }, { status: 500 });
  }
}

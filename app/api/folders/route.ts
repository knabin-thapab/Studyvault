import { NextResponse } from 'next/server';
import { and, asc, eq, sql } from 'drizzle-orm';
import { db } from '../../../src/db/index.ts';
import { documentFolders, documents } from '../../../src/db/schema.ts';
import { requireAuthContext } from '../../../src/lib/auth-server.ts';
import { folderCreateSchema } from '../../../src/lib/validation.ts';

export async function GET(req: Request) {
  const auth = await requireAuthContext(req);
  if (!auth.ok) {
    return NextResponse.json({ error: auth.error }, { status: auth.status });
  }

  try {
    const rows = await db
      .select({
        id: documentFolders.id,
        name: documentFolders.name,
        description: documentFolders.description,
        parentId: documentFolders.parentId,
        createdAt: documentFolders.createdAt,
        documentCount: sql<number>`count(${documents.id})::int`,
      })
      .from(documentFolders)
      .leftJoin(
        documents,
        and(
          eq(documents.folderId, documentFolders.id),
          eq(documents.ownerId, auth.ctx.user.id)
        )
      )
      .where(eq(documentFolders.userId, auth.ctx.user.id))
      .groupBy(documentFolders.id)
      .orderBy(asc(documentFolders.name));

    return NextResponse.json({ folders: rows });
  } catch (error) {
    console.error('Failed to list folders:', error);
    return NextResponse.json({ error: 'Unable to load folders.' }, { status: 500 });
  }
}

export async function POST(req: Request) {
  const auth = await requireAuthContext(req);
  if (!auth.ok) {
    return NextResponse.json({ error: auth.error }, { status: auth.status });
  }

  try {
    const body = await req.json();
    const parsed = folderCreateSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message ?? 'Invalid folder name.' },
        { status: 400 }
      );
    }

    const inserted = await db
      .insert(documentFolders)
      .values({
        userId: auth.ctx.user.id,
        name: parsed.data.name,
        description: parsed.data.description,
        parentId: parsed.data.parentId ?? null,
      })
      .returning();

    return NextResponse.json({ folder: inserted[0] }, { status: 201 });
  } catch (error) {
    console.error('Failed to create folder:', error);
    return NextResponse.json({ error: 'Unable to create folder.' }, { status: 500 });
  }
}

export async function PATCH(req: Request) {
  const auth = await requireAuthContext(req);
  if (!auth.ok) {
    return NextResponse.json({ error: auth.error }, { status: auth.status });
  }

  try {
    const body = await req.json();
    const folderId = Number(body?.id);
    const name = typeof body?.name === 'string' ? body.name.trim() : '';
    if (!Number.isInteger(folderId) || !name || name.length > 80) {
      return NextResponse.json({ error: 'Valid folder ID and name are required.' }, { status: 400 });
    }

    const updated = await db
      .update(documentFolders)
      .set({ name, updatedAt: new Date() })
      .where(
        and(
          eq(documentFolders.id, folderId),
          eq(documentFolders.userId, auth.ctx.user.id)
        )
      )
      .returning();

    if (!updated[0]) {
      return NextResponse.json({ error: 'Folder not found.' }, { status: 404 });
    }
    return NextResponse.json({ folder: updated[0] });
  } catch (error) {
    console.error('Failed to rename folder:', error);
    return NextResponse.json({ error: 'Unable to rename folder.' }, { status: 500 });
  }
}

export async function DELETE(req: Request) {
  const auth = await requireAuthContext(req);
  if (!auth.ok) {
    return NextResponse.json({ error: auth.error }, { status: auth.status });
  }

  const { searchParams } = new URL(req.url);
  const folderId = Number.parseInt(searchParams.get('id') ?? '', 10);
  if (!Number.isInteger(folderId)) {
    return NextResponse.json({ error: 'Invalid folder ID.' }, { status: 400 });
  }

  try {
    // Documents are automatically unlinked (folder_id set to null) by FK constraint
    await db
      .delete(documentFolders)
      .where(
        and(
          eq(documentFolders.id, folderId),
          eq(documentFolders.userId, auth.ctx.user.id)
        )
      );
    return NextResponse.json({ deleted: true, id: folderId });
  } catch (error) {
    console.error('Failed to delete folder:', error);
    return NextResponse.json({ error: 'Unable to delete folder.' }, { status: 500 });
  }
}

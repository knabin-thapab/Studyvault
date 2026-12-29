import { NextResponse } from 'next/server';
import { asc, eq, sql } from 'drizzle-orm';
import { db } from '../../../src/db/index.ts';
import { documentCategories, documents } from '../../../src/db/schema.ts';
import { ensureSeeded } from '../../../src/lib/seed.ts';
import { requireAdminContext } from '../../../src/lib/auth-server.ts';
import { categoryCreateSchema } from '../../../src/lib/validation.ts';
import { recordAuditLog } from '../../../src/lib/security.ts';

export async function GET() {
  try {
    await ensureSeeded();
    const rows = await db
      .select({
        id: documentCategories.id,
        slug: documentCategories.slug,
        name: documentCategories.name,
        description: documentCategories.description,
        sortOrder: documentCategories.sortOrder,
        publicCount: sql<number>`count(CASE WHEN ${documents.visibility} = 'public' AND ${documents.moderationStatus} = 'approved' THEN 1 END)::int`,
        totalDownloads: sql<number>`coalesce(sum(CASE WHEN ${documents.visibility} = 'public' AND ${documents.moderationStatus} = 'approved' THEN ${documents.downloadCount} ELSE 0 END), 0)::int`,
      })
      .from(documentCategories)
      .leftJoin(documents, eq(documents.categoryId, documentCategories.id))
      .groupBy(documentCategories.id)
      .orderBy(asc(documentCategories.sortOrder), asc(documentCategories.name));

    return NextResponse.json(
      { categories: rows },
      { headers: { 'Cache-Control': 'public, max-age=30, stale-while-revalidate=120' } }
    );
  } catch (error) {
    console.error('Failed to load categories:', error);
    return NextResponse.json({ error: 'Unable to load categories.' }, { status: 500 });
  }
}

export async function POST(req: Request) {
  const admin = await requireAdminContext(req);
  if (!admin.ok) {
    return NextResponse.json({ error: admin.error }, { status: admin.status });
  }

  try {
    const body = await req.json();
    const parsed = categoryCreateSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message ?? 'Invalid category data.' },
        { status: 400 }
      );
    }

    const inserted = await db
      .insert(documentCategories)
      .values(parsed.data)
      .returning();

    await recordAuditLog({
      actorUserId: admin.ctx.user.id,
      action: 'category.create',
      targetType: 'category',
      targetId: inserted[0].id,
      metadata: { slug: inserted[0].slug, name: inserted[0].name },
    });

    return NextResponse.json({ category: inserted[0] }, { status: 201 });
  } catch (error) {
    console.error('Failed to create category:', error);
    return NextResponse.json(
      { error: 'Unable to create category. Slug may already exist.' },
      { status: 400 }
    );
  }
}

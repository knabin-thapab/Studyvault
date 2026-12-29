import { NextResponse } from 'next/server';
import { asc, eq, sql } from 'drizzle-orm';
import { db } from '../../../src/db/index.ts';
import { documentCategories, documents } from '../../../src/db/schema.ts';
import { ensureSeeded } from '../../../src/lib/seed.ts';
import { getOptionalAuthContext, requireAdminContext } from '../../../src/lib/auth-server.ts';
import { categoryCreateSchema } from '../../../src/lib/validation.ts';
import { recordAuditLog } from '../../../src/lib/security.ts';

export async function GET(req: Request) {
  try {
    await ensureSeeded();
    const { searchParams } = new URL(req.url);
    const requestedScope = searchParams.get('scope') ?? 'public';
    const scope =
      requestedScope === 'all' || requestedScope === 'vault' ? requestedScope : 'public';

    const authCtx = scope === 'public' ? null : await getOptionalAuthContext(req);
    const userId = authCtx?.user.id ?? null;

    const countCondition =
      scope === 'vault' && userId !== null
        ? sql`${documents.ownerId} = ${userId} AND ${documents.moderationStatus} != 'removed'`
        : scope === 'all' && userId !== null
        ? sql`((${documents.visibility} = 'public' AND ${documents.moderationStatus} = 'approved') OR (${documents.ownerId} = ${userId} AND ${documents.moderationStatus} != 'removed'))`
        : sql`${documents.visibility} = 'public' AND ${documents.moderationStatus} = 'approved'`;

    const rows = await db
      .select({
        id: documentCategories.id,
        slug: documentCategories.slug,
        name: documentCategories.name,
        description: documentCategories.description,
        sortOrder: documentCategories.sortOrder,
        publicCount: sql<number>`count(CASE WHEN ${documents.visibility} = 'public' AND ${documents.moderationStatus} = 'approved' THEN 1 END)::int`,
        docCount: sql<number>`count(CASE WHEN ${countCondition} THEN 1 END)::int`,
        totalDownloads: sql<number>`coalesce(sum(CASE WHEN ${countCondition} THEN ${documents.downloadCount} ELSE 0 END), 0)::int`,
      })
      .from(documentCategories)
      .leftJoin(documents, eq(documents.categoryId, documentCategories.id))
      .groupBy(documentCategories.id)
      .orderBy(asc(documentCategories.sortOrder), asc(documentCategories.name));

    const [totalRow] = await db
      .select({
        totalCount: sql<number>`count(*)::int`,
      })
      .from(documents)
      .where(countCondition);

    const isPrivateResponse = scope !== 'public' && userId !== null;
    return NextResponse.json(
      {
        categories: rows,
        totalCount: totalRow?.totalCount ?? rows.reduce((sum, r) => sum + r.docCount, 0),
        scope: userId !== null ? scope : 'public',
      },
      {
        headers: {
          'Cache-Control': isPrivateResponse
            ? 'private, no-store'
            : 'public, max-age=15, stale-while-revalidate=60',
        },
      }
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

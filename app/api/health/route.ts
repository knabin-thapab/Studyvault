import { NextResponse } from 'next/server';
import { sql } from 'drizzle-orm';
import { db, hasDatabaseConfig } from '../../../src/db/index.ts';
import { ensureDatabaseSchema } from '../../../src/db/bootstrap.ts';
import { ensureSeeded } from '../../../src/lib/seed.ts';

export const dynamic = 'force-dynamic';

function extractErrorCode(error: unknown): string {
  const err = error as { code?: string; cause?: { code?: string } };
  const code = err?.code ?? err?.cause?.code;
  return typeof code === 'string' && code ? code : 'DB_ERROR';
}

async function verifyCoreTables(): Promise<void> {
  await db.execute(sql`SELECT 1 FROM users LIMIT 1`);
  await db.execute(sql`SELECT 1 FROM profiles LIMIT 1`);
  await db.execute(sql`SELECT 1 FROM document_categories LIMIT 1`);
  await db.execute(sql`SELECT 1 FROM documents LIMIT 1`);
  await db.execute(sql`SELECT 1 FROM document_ratings LIMIT 1`);
}

export async function GET() {
  const dbConfigured = hasDatabaseConfig();
  if (!dbConfigured) {
    return NextResponse.json(
      {
        ok: false,
        dbConfigured: false,
        dbConnected: false,
        tablesReady: false,
        issue: 'missing_database_url',
      },
      { status: 503 }
    );
  }

  try {
    await db.execute(sql`SELECT 1`);
  } catch (error) {
    return NextResponse.json(
      {
        ok: false,
        dbConfigured: true,
        dbConnected: false,
        tablesReady: false,
        issue: 'connection_failed',
        errorCode: extractErrorCode(error),
      },
      { status: 503 }
    );
  }

  try {
    await verifyCoreTables();
    return NextResponse.json({
      ok: true,
      dbConfigured: true,
      dbConnected: true,
      tablesReady: true,
    });
  } catch (initialError) {
    const code = extractErrorCode(initialError);
    if (code === '42P01') {
      try {
        await ensureDatabaseSchema(true);
        await ensureSeeded();
        await verifyCoreTables();
        return NextResponse.json({
          ok: true,
          dbConfigured: true,
          dbConnected: true,
          tablesReady: true,
          initializedNow: true,
        });
      } catch (bootstrapError) {
        console.error('Health endpoint schema bootstrap failed:', bootstrapError);
        return NextResponse.json(
          {
            ok: false,
            dbConfigured: true,
            dbConnected: true,
            tablesReady: false,
            issue: 'bootstrap_failed',
            errorCode: extractErrorCode(bootstrapError),
          },
          { status: 503 }
        );
      }
    }

    return NextResponse.json(
      {
        ok: false,
        dbConfigured: true,
        dbConnected: true,
        tablesReady: false,
        issue: 'tables_missing',
        errorCode: code,
      },
      { status: 503 }
    );
  }
}

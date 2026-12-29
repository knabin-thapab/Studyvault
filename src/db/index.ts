import { drizzle } from 'drizzle-orm/node-postgres';
import { Pool } from 'pg';
import * as schema from './schema.ts';

declare global {
  var _postgresPool: Pool | undefined;
}

function hasCloudSqlConfig(): boolean {
  return Boolean(
    process.env['SQL_HOST'] &&
      process.env['SQL_USER'] &&
      process.env['SQL_DB_NAME']
  );
}

function getDatabaseUrl(): string | undefined {
  return (
    process.env['DATABASE_URL'] ||
    process.env['POSTGRES_URL'] ||
    process.env['POSTGRES_URL_NON_POOLING'] ||
    process.env['POSTGRES_PRISMA_URL'] ||
    undefined
  );
}

export function hasDatabaseConfig(): boolean {
  return hasCloudSqlConfig() || Boolean(getDatabaseUrl());
}

function getSslConfigForConnectionString(connectionString: string): boolean | { rejectUnauthorized: boolean } | undefined {
  try {
    const parsed = new URL(connectionString);
    const host = parsed.hostname.toLowerCase();
    const isLocal = host === 'localhost' || host === '127.0.0.1' || host === '::1';
    const sslMode = (parsed.searchParams.get('sslmode') || '').toLowerCase();
    if (sslMode === 'disable') return false;
    if (isLocal && !sslMode) return undefined;
    // External managed Postgres (Neon, Supabase, Railway, Render) requires TLS;
    // rejectUnauthorized: false avoids pg 8.x strict CA failures with poolers.
    return { rejectUnauthorized: false };
  } catch {
    const isLocal =
      connectionString.includes('localhost') ||
      connectionString.includes('127.0.0.1');
    return isLocal ? undefined : { rejectUnauthorized: false };
  }
}

export const createPool = () => {
  if (!global._postgresPool) {
    if (hasCloudSqlConfig()) {
      global._postgresPool = new Pool({
        host: process.env['SQL_HOST'],
        user: process.env['SQL_USER'],
        password: process.env['SQL_PASSWORD'],
        database: process.env['SQL_DB_NAME'],
        max: 10,
        connectionTimeoutMillis: 10000,
      });
    } else {
      const connectionString = getDatabaseUrl();
      if (connectionString) {
        global._postgresPool = new Pool({
          connectionString,
          ssl: getSslConfigForConnectionString(connectionString),
          max: 10,
          connectionTimeoutMillis: 10000,
        });
      } else {
        global._postgresPool = new Pool({
          host: process.env['SQL_HOST'],
          user: process.env['SQL_USER'],
          password: process.env['SQL_PASSWORD'],
          database: process.env['SQL_DB_NAME'],
          max: 10,
          connectionTimeoutMillis: 10000,
        });
      }
    }

    global._postgresPool.on('error', (err) => {
      console.error('Unexpected error on idle SQL pool client:', err);
    });
  }
  return global._postgresPool;
};

const pool = createPool();
export const db = drizzle(pool, { schema });

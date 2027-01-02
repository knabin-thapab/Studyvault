import { sql } from 'drizzle-orm';
import { db, hasDatabaseConfig } from './index.ts';

interface GlobalBootstrapState {
  done: boolean;
  promise: Promise<void> | null;
}

declare global {
  var _studyvaultSchemaBootstrap: GlobalBootstrapState | undefined;
}

function getState(): GlobalBootstrapState {
  if (!globalThis._studyvaultSchemaBootstrap) {
    globalThis._studyvaultSchemaBootstrap = { done: false, promise: null };
  }
  return globalThis._studyvaultSchemaBootstrap;
}

const SCHEMA_STATEMENTS = [
  `CREATE TABLE IF NOT EXISTS "users" (
    "id" serial PRIMARY KEY NOT NULL,
    "uid" text NOT NULL UNIQUE,
    "email" text NOT NULL UNIQUE,
    "role" text DEFAULT 'student' NOT NULL,
    "is_suspended" boolean DEFAULT false NOT NULL,
    "storage_quota_bytes" bigint DEFAULT 209715200 NOT NULL,
    "storage_used_bytes" bigint DEFAULT 0 NOT NULL,
    "created_at" timestamp DEFAULT now() NOT NULL,
    "updated_at" timestamp DEFAULT now() NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS "profiles" (
    "id" serial PRIMARY KEY NOT NULL,
    "user_id" integer NOT NULL UNIQUE REFERENCES "users"("id") ON DELETE cascade,
    "display_name" text NOT NULL,
    "university" text DEFAULT '' NOT NULL,
    "department" text DEFAULT '' NOT NULL,
    "semester" text DEFAULT '' NOT NULL,
    "bio" text DEFAULT '' NOT NULL,
    "avatar_url" text DEFAULT '' NOT NULL,
    "theme_preference" text DEFAULT 'system' NOT NULL,
    "updated_at" timestamp DEFAULT now() NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS "document_categories" (
    "id" serial PRIMARY KEY NOT NULL,
    "slug" text NOT NULL UNIQUE,
    "name" text NOT NULL,
    "description" text DEFAULT '' NOT NULL,
    "sort_order" integer DEFAULT 0 NOT NULL,
    "created_at" timestamp DEFAULT now() NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS "document_folders" (
    "id" serial PRIMARY KEY NOT NULL,
    "user_id" integer NOT NULL REFERENCES "users"("id") ON DELETE cascade,
    "name" text NOT NULL,
    "parent_id" integer,
    "description" text DEFAULT '' NOT NULL,
    "created_at" timestamp DEFAULT now() NOT NULL,
    "updated_at" timestamp DEFAULT now() NOT NULL
  )`,
  `CREATE INDEX IF NOT EXISTS "idx_document_folders_user_id" ON "document_folders" ("user_id")`,
  `CREATE TABLE IF NOT EXISTS "documents" (
    "id" serial PRIMARY KEY NOT NULL,
    "owner_id" integer NOT NULL REFERENCES "users"("id") ON DELETE cascade,
    "category_id" integer REFERENCES "document_categories"("id") ON DELETE set null,
    "folder_id" integer REFERENCES "document_folders"("id") ON DELETE set null,
    "title" text NOT NULL,
    "description" text DEFAULT '' NOT NULL,
    "subject" text NOT NULL,
    "course_code" text DEFAULT '' NOT NULL,
    "university" text NOT NULL,
    "semester" text NOT NULL,
    "file_name" text NOT NULL,
    "mime_type" text DEFAULT 'application/pdf' NOT NULL,
    "file_size_bytes" bigint NOT NULL,
    "file_hash_sha256" text NOT NULL,
    "page_count" integer DEFAULT 1 NOT NULL,
    "pdf_title_meta" text DEFAULT '' NOT NULL,
    "pdf_author_meta" text DEFAULT '' NOT NULL,
    "visibility" text DEFAULT 'private' NOT NULL,
    "moderation_status" text DEFAULT 'approved' NOT NULL,
    "thumbnail_url" text DEFAULT '' NOT NULL,
    "source_type" text DEFAULT 'upload' NOT NULL,
    "external_source_url" text DEFAULT '' NOT NULL,
    "download_count" integer DEFAULT 0 NOT NULL,
    "view_count" integer DEFAULT 0 NOT NULL,
    "is_featured" boolean DEFAULT false NOT NULL,
    "created_at" timestamp DEFAULT now() NOT NULL,
    "updated_at" timestamp DEFAULT now() NOT NULL
  )`,
  `CREATE INDEX IF NOT EXISTS "idx_documents_owner_id" ON "documents" ("owner_id")`,
  `CREATE INDEX IF NOT EXISTS "idx_documents_category_id" ON "documents" ("category_id")`,
  `CREATE INDEX IF NOT EXISTS "idx_documents_visibility" ON "documents" ("visibility")`,
  `CREATE INDEX IF NOT EXISTS "idx_documents_hash" ON "documents" ("file_hash_sha256")`,
  `CREATE INDEX IF NOT EXISTS "idx_documents_created_at" ON "documents" ("created_at")`,
  `CREATE INDEX IF NOT EXISTS "idx_documents_download_count" ON "documents" ("download_count")`,
  `CREATE TABLE IF NOT EXISTS "document_files" (
    "id" serial PRIMARY KEY NOT NULL,
    "document_id" integer NOT NULL UNIQUE REFERENCES "documents"("id") ON DELETE cascade,
    "content_base64" text NOT NULL,
    "byte_length" bigint NOT NULL,
    "sha256" text NOT NULL,
    "created_at" timestamp DEFAULT now() NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS "favorites" (
    "id" serial PRIMARY KEY NOT NULL,
    "user_id" integer NOT NULL REFERENCES "users"("id") ON DELETE cascade,
    "document_id" integer NOT NULL REFERENCES "documents"("id") ON DELETE cascade,
    "created_at" timestamp DEFAULT now() NOT NULL
  )`,
  `CREATE UNIQUE INDEX IF NOT EXISTS "uq_favorites_user_doc" ON "favorites" ("user_id", "document_id")`,
  `CREATE INDEX IF NOT EXISTS "idx_favorites_user_id" ON "favorites" ("user_id")`,
  `CREATE TABLE IF NOT EXISTS "downloads" (
    "id" serial PRIMARY KEY NOT NULL,
    "document_id" integer NOT NULL REFERENCES "documents"("id") ON DELETE cascade,
    "user_id" integer REFERENCES "users"("id") ON DELETE set null,
    "share_token_hash" text DEFAULT '' NOT NULL,
    "ip_hash" text DEFAULT '' NOT NULL,
    "created_at" timestamp DEFAULT now() NOT NULL
  )`,
  `CREATE INDEX IF NOT EXISTS "idx_downloads_document_id" ON "downloads" ("document_id")`,
  `CREATE INDEX IF NOT EXISTS "idx_downloads_user_id" ON "downloads" ("user_id")`,
  `CREATE TABLE IF NOT EXISTS "recent_views" (
    "id" serial PRIMARY KEY NOT NULL,
    "user_id" integer NOT NULL REFERENCES "users"("id") ON DELETE cascade,
    "document_id" integer NOT NULL REFERENCES "documents"("id") ON DELETE cascade,
    "last_page" integer DEFAULT 1 NOT NULL,
    "viewed_at" timestamp DEFAULT now() NOT NULL
  )`,
  `CREATE UNIQUE INDEX IF NOT EXISTS "uq_recent_views_user_doc" ON "recent_views" ("user_id", "document_id")`,
  `CREATE INDEX IF NOT EXISTS "idx_recent_views_user_viewed" ON "recent_views" ("user_id", "viewed_at")`,
  `CREATE TABLE IF NOT EXISTS "shared_links" (
    "id" serial PRIMARY KEY NOT NULL,
    "document_id" integer NOT NULL REFERENCES "documents"("id") ON DELETE cascade,
    "created_by_user_id" integer NOT NULL REFERENCES "users"("id") ON DELETE cascade,
    "token" text NOT NULL UNIQUE,
    "label" text DEFAULT '' NOT NULL,
    "allow_download" boolean DEFAULT true NOT NULL,
    "expires_at" timestamp,
    "is_revoked" boolean DEFAULT false NOT NULL,
    "access_count" integer DEFAULT 0 NOT NULL,
    "created_at" timestamp DEFAULT now() NOT NULL
  )`,
  `CREATE INDEX IF NOT EXISTS "idx_shared_links_document_id" ON "shared_links" ("document_id")`,
  `CREATE INDEX IF NOT EXISTS "idx_shared_links_token" ON "shared_links" ("token")`,
  `CREATE TABLE IF NOT EXISTS "document_permissions" (
    "id" serial PRIMARY KEY NOT NULL,
    "document_id" integer NOT NULL REFERENCES "documents"("id") ON DELETE cascade,
    "grantee_email" text NOT NULL,
    "grantee_user_id" integer REFERENCES "users"("id") ON DELETE cascade,
    "granted_by_user_id" integer NOT NULL REFERENCES "users"("id") ON DELETE cascade,
    "permission" text DEFAULT 'view' NOT NULL,
    "created_at" timestamp DEFAULT now() NOT NULL
  )`,
  `CREATE UNIQUE INDEX IF NOT EXISTS "uq_doc_permissions_doc_email" ON "document_permissions" ("document_id", "grantee_email")`,
  `CREATE INDEX IF NOT EXISTS "idx_doc_permissions_grantee_email" ON "document_permissions" ("grantee_email")`,
  `CREATE TABLE IF NOT EXISTS "upload_logs" (
    "id" serial PRIMARY KEY NOT NULL,
    "user_id" integer REFERENCES "users"("id") ON DELETE set null,
    "document_id" integer REFERENCES "documents"("id") ON DELETE set null,
    "file_name" text NOT NULL,
    "file_size_bytes" bigint NOT NULL,
    "file_hash_sha256" text DEFAULT '' NOT NULL,
    "status" text NOT NULL,
    "reason" text DEFAULT '' NOT NULL,
    "created_at" timestamp DEFAULT now() NOT NULL
  )`,
  `CREATE INDEX IF NOT EXISTS "idx_upload_logs_user_id" ON "upload_logs" ("user_id")`,
  `CREATE TABLE IF NOT EXISTS "reports" (
    "id" serial PRIMARY KEY NOT NULL,
    "document_id" integer NOT NULL REFERENCES "documents"("id") ON DELETE cascade,
    "reporter_user_id" integer REFERENCES "users"("id") ON DELETE set null,
    "reason" text NOT NULL,
    "details" text DEFAULT '' NOT NULL,
    "status" text DEFAULT 'open' NOT NULL,
    "resolution_notes" text DEFAULT '' NOT NULL,
    "resolved_by_user_id" integer REFERENCES "users"("id") ON DELETE set null,
    "created_at" timestamp DEFAULT now() NOT NULL,
    "resolved_at" timestamp
  )`,
  `CREATE INDEX IF NOT EXISTS "idx_reports_status" ON "reports" ("status")`,
  `CREATE TABLE IF NOT EXISTS "audit_logs" (
    "id" serial PRIMARY KEY NOT NULL,
    "actor_user_id" integer REFERENCES "users"("id") ON DELETE set null,
    "action" text NOT NULL,
    "target_type" text NOT NULL,
    "target_id" text DEFAULT '' NOT NULL,
    "metadata_json" text DEFAULT '{}' NOT NULL,
    "created_at" timestamp DEFAULT now() NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS "admin_credentials" (
    "id" serial PRIMARY KEY NOT NULL,
    "email" text NOT NULL UNIQUE,
    "password_hash" text NOT NULL,
    "display_name" text DEFAULT 'Platform Administrator' NOT NULL,
    "user_id" integer REFERENCES "users"("id") ON DELETE set null,
    "failed_attempts" integer DEFAULT 0 NOT NULL,
    "locked_until" timestamp,
    "last_login_at" timestamp,
    "created_at" timestamp DEFAULT now() NOT NULL,
    "updated_at" timestamp DEFAULT now() NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS "admin_sessions" (
    "id" serial PRIMARY KEY NOT NULL,
    "token_hash" text NOT NULL UNIQUE,
    "admin_email" text NOT NULL,
    "user_id" integer REFERENCES "users"("id") ON DELETE set null,
    "ip_hash" text DEFAULT '' NOT NULL,
    "user_agent" text DEFAULT '' NOT NULL,
    "expires_at" timestamp NOT NULL,
    "revoked_at" timestamp,
    "created_at" timestamp DEFAULT now() NOT NULL
  )`,
  `CREATE INDEX IF NOT EXISTS "idx_admin_sessions_token_hash" ON "admin_sessions" ("token_hash")`,
  `CREATE INDEX IF NOT EXISTS "idx_admin_sessions_expires_at" ON "admin_sessions" ("expires_at")`,
  `CREATE TABLE IF NOT EXISTS "document_annotations" (
    "id" serial PRIMARY KEY NOT NULL,
    "document_id" integer NOT NULL REFERENCES "documents"("id") ON DELETE cascade,
    "user_id" integer NOT NULL REFERENCES "users"("id") ON DELETE cascade,
    "type" text NOT NULL,
    "page_number" integer DEFAULT 1 NOT NULL,
    "color" text DEFAULT 'yellow' NOT NULL,
    "rects_json" text DEFAULT '[]' NOT NULL,
    "selected_text" text DEFAULT '' NOT NULL,
    "note_text" text DEFAULT '' NOT NULL,
    "created_at" timestamp DEFAULT now() NOT NULL,
    "updated_at" timestamp DEFAULT now() NOT NULL
  )`,
  `CREATE INDEX IF NOT EXISTS "idx_doc_annotations_doc_user" ON "document_annotations" ("document_id", "user_id")`,
  `CREATE INDEX IF NOT EXISTS "idx_doc_annotations_page" ON "document_annotations" ("document_id", "page_number")`,
  `CREATE TABLE IF NOT EXISTS "document_summaries" (
    "id" serial PRIMARY KEY NOT NULL,
    "document_id" integer NOT NULL REFERENCES "documents"("id") ON DELETE cascade,
    "language" text DEFAULT 'en' NOT NULL,
    "overview" text DEFAULT '' NOT NULL,
    "key_points_json" text DEFAULT '[]' NOT NULL,
    "sections_json" text DEFAULT '[]' NOT NULL,
    "formulas_json" text DEFAULT '[]' NOT NULL,
    "definitions_json" text DEFAULT '[]' NOT NULL,
    "questions_json" text DEFAULT '[]' NOT NULL,
    "exam_topics_json" text DEFAULT '[]' NOT NULL,
    "prompt_version" integer DEFAULT 1 NOT NULL,
    "model_used" text DEFAULT '' NOT NULL,
    "created_by_user_id" integer REFERENCES "users"("id") ON DELETE set null,
    "created_at" timestamp DEFAULT now() NOT NULL,
    "updated_at" timestamp DEFAULT now() NOT NULL
  )`,
  `CREATE UNIQUE INDEX IF NOT EXISTS "uq_doc_summaries_doc_lang" ON "document_summaries" ("document_id", "language")`,
  `CREATE INDEX IF NOT EXISTS "idx_doc_summaries_doc_id" ON "document_summaries" ("document_id")`,
  `CREATE TABLE IF NOT EXISTS "document_ratings" (
    "id" serial PRIMARY KEY NOT NULL,
    "document_id" integer NOT NULL REFERENCES "documents"("id") ON DELETE cascade,
    "user_id" integer NOT NULL REFERENCES "users"("id") ON DELETE cascade,
    "rating" integer NOT NULL,
    "created_at" timestamp DEFAULT now() NOT NULL,
    "updated_at" timestamp DEFAULT now() NOT NULL
  )`,
  `CREATE UNIQUE INDEX IF NOT EXISTS "uq_doc_ratings_user_doc" ON "document_ratings" ("user_id", "document_id")`,
  `CREATE INDEX IF NOT EXISTS "idx_doc_ratings_doc_id" ON "document_ratings" ("document_id")`,
];

const REQUIRED_TABLES = [
  'users',
  'profiles',
  'document_categories',
  'document_folders',
  'documents',
  'document_files',
  'favorites',
  'downloads',
  'recent_views',
  'shared_links',
  'document_permissions',
  'upload_logs',
  'reports',
  'audit_logs',
  'admin_credentials',
  'admin_sessions',
  'document_annotations',
  'document_summaries',
  'document_ratings',
];

async function areAllTablesPresent(): Promise<boolean> {
  const result = await db.execute(
    sql`SELECT table_name FROM information_schema.tables WHERE table_schema = 'public'`
  );
  const existing = new Set<string>();
  const rows = (result as { rows?: { table_name?: string }[] }).rows ?? [];
  for (const row of rows) {
    if (typeof row.table_name === 'string') {
      existing.add(row.table_name);
    }
  }
  return REQUIRED_TABLES.every((t) => existing.has(t));
}

const DOCUMENT_SUMMARY_MIGRATIONS = [
  {
    column: 'sections_json',
    sql: `ALTER TABLE "document_summaries" ADD COLUMN IF NOT EXISTS "sections_json" text DEFAULT '[]' NOT NULL`,
  },
  {
    column: 'formulas_json',
    sql: `ALTER TABLE "document_summaries" ADD COLUMN IF NOT EXISTS "formulas_json" text DEFAULT '[]' NOT NULL`,
  },
  {
    column: 'questions_json',
    sql: `ALTER TABLE "document_summaries" ADD COLUMN IF NOT EXISTS "questions_json" text DEFAULT '[]' NOT NULL`,
  },
  {
    column: 'prompt_version',
    sql: `ALTER TABLE "document_summaries" ADD COLUMN IF NOT EXISTS "prompt_version" integer DEFAULT 1 NOT NULL`,
  },
];

async function getMissingSummaryColumns(): Promise<string[]> {
  const result = await db.execute(
    sql`SELECT column_name FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'document_summaries'`
  );
  const existing = new Set<string>();
  const rows = (result as { rows?: { column_name?: string }[] }).rows ?? [];
  for (const row of rows) {
    if (typeof row.column_name === 'string') {
      existing.add(row.column_name);
    }
  }
  return DOCUMENT_SUMMARY_MIGRATIONS.filter((m) => !existing.has(m.column)).map((m) => m.column);
}

/**
 * Idempotently creates any missing StudyVault PostgreSQL tables, indexes, and
 * newly added document_summaries columns without dropping existing data.
 * First checks information_schema so least-privilege runtime users (such as
 * Cloud SQL app accounts where migrations already ran) never execute DDL.
 * Uses a transaction-scoped advisory lock so concurrent serverless cold starts
 * on Vercel/Neon/Supabase safely serialize DDL execution.
 */
export async function ensureDatabaseSchema(force = false): Promise<void> {
  if (!hasDatabaseConfig()) return;
  const state = getState();
  if (!force && state.done) return;
  if (state.promise) return state.promise;

  state.promise = (async () => {
    const tablesReady = await areAllTablesPresent();
    const missingSummaryCols = tablesReady ? await getMissingSummaryColumns() : [];

    // Fast read-only check: skip DDL entirely when all tables & columns already exist
    if (tablesReady && missingSummaryCols.length === 0) {
      state.done = true;
      return;
    }

    await db.transaction(async (tx) => {
      await tx.execute(sql`SELECT pg_advisory_xact_lock(71928374)`);
      if (!tablesReady) {
        for (const stmt of SCHEMA_STATEMENTS) {
          await tx.execute(sql.raw(stmt));
        }
      }
      for (const migration of DOCUMENT_SUMMARY_MIGRATIONS) {
        if (!tablesReady || missingSummaryCols.includes(migration.column)) {
          await tx.execute(sql.raw(migration.sql));
        }
      }
    });
    state.done = true;
  })().catch((err) => {
    state.promise = null;
    throw err;
  });

  return state.promise;
}

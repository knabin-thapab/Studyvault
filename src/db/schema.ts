import { relations } from 'drizzle-orm';
import {
  bigint,
  boolean,
  index,
  integer,
  pgTable,
  serial,
  text,
  timestamp,
  uniqueIndex,
} from 'drizzle-orm/pg-core';

export const users = pgTable('users', {
  id: serial('id').primaryKey(),
  uid: text('uid').notNull().unique(),
  email: text('email').notNull().unique(),
  role: text('role').notNull().default('student'), // 'student' | 'admin'
  isSuspended: boolean('is_suspended').notNull().default(false),
  storageQuotaBytes: bigint('storage_quota_bytes', { mode: 'number' })
    .notNull()
    .default(209715200), // 200 MB
  storageUsedBytes: bigint('storage_used_bytes', { mode: 'number' })
    .notNull()
    .default(0),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const profiles = pgTable('profiles', {
  id: serial('id').primaryKey(),
  userId: integer('user_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull()
    .unique(),
  displayName: text('display_name').notNull(),
  university: text('university').notNull().default(''),
  department: text('department').notNull().default(''),
  semester: text('semester').notNull().default(''),
  bio: text('bio').notNull().default(''),
  avatarUrl: text('avatar_url').notNull().default(''),
  themePreference: text('theme_preference').notNull().default('system'),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const documentCategories = pgTable('document_categories', {
  id: serial('id').primaryKey(),
  slug: text('slug').notNull().unique(),
  name: text('name').notNull(),
  description: text('description').notNull().default(''),
  sortOrder: integer('sort_order').notNull().default(0),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const documentFolders = pgTable(
  'document_folders',
  {
    id: serial('id').primaryKey(),
    userId: integer('user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    name: text('name').notNull(),
    parentId: integer('parent_id'),
    description: text('description').notNull().default(''),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [index('idx_document_folders_user_id').on(table.userId)]
);

export const documents = pgTable(
  'documents',
  {
    id: serial('id').primaryKey(),
    ownerId: integer('owner_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    categoryId: integer('category_id').references(() => documentCategories.id, {
      onDelete: 'set null',
    }),
    folderId: integer('folder_id').references(() => documentFolders.id, {
      onDelete: 'set null',
    }),
    title: text('title').notNull(),
    description: text('description').notNull().default(''),
    subject: text('subject').notNull(),
    courseCode: text('course_code').notNull().default(''),
    university: text('university').notNull(),
    semester: text('semester').notNull(),
    fileName: text('file_name').notNull(),
    mimeType: text('mime_type').notNull().default('application/pdf'),
    fileSizeBytes: bigint('file_size_bytes', { mode: 'number' }).notNull(),
    fileHashSha256: text('file_hash_sha256').notNull(),
    pageCount: integer('page_count').notNull().default(1),
    pdfTitleMeta: text('pdf_title_meta').notNull().default(''),
    pdfAuthorMeta: text('pdf_author_meta').notNull().default(''),
    visibility: text('visibility').notNull().default('private'), // 'public' | 'unlisted' | 'private'
    moderationStatus: text('moderation_status').notNull().default('approved'), // 'approved' | 'pending' | 'removed'
    thumbnailUrl: text('thumbnail_url').notNull().default(''),
    sourceType: text('source_type').notNull().default('upload'), // 'upload' | 'external_url'
    externalSourceUrl: text('external_source_url').notNull().default(''),
    downloadCount: integer('download_count').notNull().default(0),
    viewCount: integer('view_count').notNull().default(0),
    isFeatured: boolean('is_featured').notNull().default(false),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [
    index('idx_documents_owner_id').on(table.ownerId),
    index('idx_documents_category_id').on(table.categoryId),
    index('idx_documents_visibility').on(table.visibility),
    index('idx_documents_hash').on(table.fileHashSha256),
    index('idx_documents_created_at').on(table.createdAt),
    index('idx_documents_download_count').on(table.downloadCount),
  ]
);

export const documentFiles = pgTable('document_files', {
  id: serial('id').primaryKey(),
  documentId: integer('document_id')
    .references(() => documents.id, { onDelete: 'cascade' })
    .notNull()
    .unique(),
  contentBase64: text('content_base64').notNull(),
  byteLength: bigint('byte_length', { mode: 'number' }).notNull(),
  sha256: text('sha256').notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const favorites = pgTable(
  'favorites',
  {
    id: serial('id').primaryKey(),
    userId: integer('user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    documentId: integer('document_id')
      .references(() => documents.id, { onDelete: 'cascade' })
      .notNull(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('uq_favorites_user_doc').on(table.userId, table.documentId),
    index('idx_favorites_user_id').on(table.userId),
  ]
);

export const downloads = pgTable(
  'downloads',
  {
    id: serial('id').primaryKey(),
    documentId: integer('document_id')
      .references(() => documents.id, { onDelete: 'cascade' })
      .notNull(),
    userId: integer('user_id').references(() => users.id, { onDelete: 'set null' }),
    shareTokenHash: text('share_token_hash').notNull().default(''),
    ipHash: text('ip_hash').notNull().default(''),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [
    index('idx_downloads_document_id').on(table.documentId),
    index('idx_downloads_user_id').on(table.userId),
  ]
);

export const recentViews = pgTable(
  'recent_views',
  {
    id: serial('id').primaryKey(),
    userId: integer('user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    documentId: integer('document_id')
      .references(() => documents.id, { onDelete: 'cascade' })
      .notNull(),
    lastPage: integer('last_page').notNull().default(1),
    viewedAt: timestamp('viewed_at').defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('uq_recent_views_user_doc').on(table.userId, table.documentId),
    index('idx_recent_views_user_viewed').on(table.userId, table.viewedAt),
  ]
);

export const sharedLinks = pgTable(
  'shared_links',
  {
    id: serial('id').primaryKey(),
    documentId: integer('document_id')
      .references(() => documents.id, { onDelete: 'cascade' })
      .notNull(),
    createdByUserId: integer('created_by_user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    token: text('token').notNull().unique(),
    label: text('label').notNull().default(''),
    allowDownload: boolean('allow_download').notNull().default(true),
    expiresAt: timestamp('expires_at'),
    isRevoked: boolean('is_revoked').notNull().default(false),
    accessCount: integer('access_count').notNull().default(0),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [
    index('idx_shared_links_document_id').on(table.documentId),
    index('idx_shared_links_token').on(table.token),
  ]
);

export const documentPermissions = pgTable(
  'document_permissions',
  {
    id: serial('id').primaryKey(),
    documentId: integer('document_id')
      .references(() => documents.id, { onDelete: 'cascade' })
      .notNull(),
    granteeEmail: text('grantee_email').notNull(),
    granteeUserId: integer('grantee_user_id').references(() => users.id, {
      onDelete: 'cascade',
    }),
    grantedByUserId: integer('granted_by_user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    permission: text('permission').notNull().default('view'), // 'view' | 'download' | 'edit'
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('uq_doc_permissions_doc_email').on(
      table.documentId,
      table.granteeEmail
    ),
    index('idx_doc_permissions_grantee_email').on(table.granteeEmail),
  ]
);

export const uploadLogs = pgTable(
  'upload_logs',
  {
    id: serial('id').primaryKey(),
    userId: integer('user_id').references(() => users.id, { onDelete: 'set null' }),
    documentId: integer('document_id').references(() => documents.id, {
      onDelete: 'set null',
    }),
    fileName: text('file_name').notNull(),
    fileSizeBytes: bigint('file_size_bytes', { mode: 'number' }).notNull(),
    fileHashSha256: text('file_hash_sha256').notNull().default(''),
    status: text('status').notNull(), // 'success' | 'rejected' | 'duplicate' | 'error'
    reason: text('reason').notNull().default(''),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [index('idx_upload_logs_user_id').on(table.userId)]
);

export const reports = pgTable(
  'reports',
  {
    id: serial('id').primaryKey(),
    documentId: integer('document_id')
      .references(() => documents.id, { onDelete: 'cascade' })
      .notNull(),
    reporterUserId: integer('reporter_user_id').references(() => users.id, {
      onDelete: 'set null',
    }),
    reason: text('reason').notNull(),
    details: text('details').notNull().default(''),
    status: text('status').notNull().default('open'), // 'open' | 'reviewed' | 'dismissed' | 'action_taken'
    resolutionNotes: text('resolution_notes').notNull().default(''),
    resolvedByUserId: integer('resolved_by_user_id').references(() => users.id, {
      onDelete: 'set null',
    }),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    resolvedAt: timestamp('resolved_at'),
  },
  (table) => [index('idx_reports_status').on(table.status)]
);

export const auditLogs = pgTable('audit_logs', {
  id: serial('id').primaryKey(),
  actorUserId: integer('actor_user_id').references(() => users.id, {
    onDelete: 'set null',
  }),
  action: text('action').notNull(),
  targetType: text('target_type').notNull(),
  targetId: text('target_id').notNull().default(''),
  metadataJson: text('metadata_json').notNull().default('{}'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const adminCredentials = pgTable('admin_credentials', {
  id: serial('id').primaryKey(),
  email: text('email').notNull().unique(),
  passwordHash: text('password_hash').notNull(),
  displayName: text('display_name').notNull().default('Platform Administrator'),
  userId: integer('user_id').references(() => users.id, {
    onDelete: 'set null',
  }),
  failedAttempts: integer('failed_attempts').notNull().default(0),
  lockedUntil: timestamp('locked_until'),
  lastLoginAt: timestamp('last_login_at'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const adminSessions = pgTable(
  'admin_sessions',
  {
    id: serial('id').primaryKey(),
    tokenHash: text('token_hash').notNull().unique(),
    adminEmail: text('admin_email').notNull(),
    userId: integer('user_id').references(() => users.id, {
      onDelete: 'set null',
    }),
    ipHash: text('ip_hash').notNull().default(''),
    userAgent: text('user_agent').notNull().default(''),
    expiresAt: timestamp('expires_at').notNull(),
    revokedAt: timestamp('revoked_at'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [
    index('idx_admin_sessions_token_hash').on(table.tokenHash),
    index('idx_admin_sessions_expires_at').on(table.expiresAt),
  ]
);

export const documentAnnotations = pgTable(
  'document_annotations',
  {
    id: serial('id').primaryKey(),
    documentId: integer('document_id')
      .references(() => documents.id, { onDelete: 'cascade' })
      .notNull(),
    userId: integer('user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    type: text('type').notNull(), // 'highlight' | 'note'
    pageNumber: integer('page_number').notNull().default(1),
    color: text('color').notNull().default('yellow'), // 'yellow' | 'blue' | 'green' | 'rose'
    rectsJson: text('rects_json').notNull().default('[]'), // normalized [{x,y,w,h}] in 0..1
    selectedText: text('selected_text').notNull().default(''),
    noteText: text('note_text').notNull().default(''),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [
    index('idx_doc_annotations_doc_user').on(table.documentId, table.userId),
    index('idx_doc_annotations_page').on(table.documentId, table.pageNumber),
  ]
);

export const documentSummaries = pgTable(
  'document_summaries',
  {
    id: serial('id').primaryKey(),
    documentId: integer('document_id')
      .references(() => documents.id, { onDelete: 'cascade' })
      .notNull(),
    language: text('language').notNull().default('en'), // 'en' | 'ne'
    overview: text('overview').notNull().default(''),
    keyPointsJson: text('key_points_json').notNull().default('[]'),
    sectionsJson: text('sections_json').notNull().default('[]'),
    formulasJson: text('formulas_json').notNull().default('[]'),
    definitionsJson: text('definitions_json').notNull().default('[]'),
    questionsJson: text('questions_json').notNull().default('[]'),
    examTopicsJson: text('exam_topics_json').notNull().default('[]'),
    promptVersion: integer('prompt_version').notNull().default(1),
    modelUsed: text('model_used').notNull().default(''),
    createdByUserId: integer('created_by_user_id').references(() => users.id, {
      onDelete: 'set null',
    }),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('uq_doc_summaries_doc_lang').on(table.documentId, table.language),
    index('idx_doc_summaries_doc_id').on(table.documentId),
  ]
);

export const documentRatings = pgTable(
  'document_ratings',
  {
    id: serial('id').primaryKey(),
    documentId: integer('document_id')
      .references(() => documents.id, { onDelete: 'cascade' })
      .notNull(),
    userId: integer('user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    rating: integer('rating').notNull(), // 1..5
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('uq_doc_ratings_user_doc').on(table.userId, table.documentId),
    index('idx_doc_ratings_doc_id').on(table.documentId),
  ]
);

// Relations
export const usersRelations = relations(users, ({ one, many }) => ({
  profile: one(profiles, { fields: [users.id], references: [profiles.userId] }),
  documents: many(documents),
  folders: many(documentFolders),
  favorites: many(favorites),
  downloads: many(downloads),
  recentViews: many(recentViews),
  annotations: many(documentAnnotations),
  summaries: many(documentSummaries),
  ratings: many(documentRatings),
}));

export const documentsRelations = relations(documents, ({ one, many }) => ({
  owner: one(users, { fields: [documents.ownerId], references: [users.id] }),
  category: one(documentCategories, {
    fields: [documents.categoryId],
    references: [documentCategories.id],
  }),
  folder: one(documentFolders, {
    fields: [documents.folderId],
    references: [documentFolders.id],
  }),
  sharedLinks: many(sharedLinks),
  permissions: many(documentPermissions),
  favorites: many(favorites),
  reports: many(reports),
  annotations: many(documentAnnotations),
  summaries: many(documentSummaries),
  ratings: many(documentRatings),
}));

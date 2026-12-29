import { z } from 'zod';

export const visibilitySchema = z.enum(['public', 'unlisted', 'private']);
export const permissionSchema = z.enum(['view', 'download', 'edit']);

export const documentMetaSchema = z.object({
  title: z.string().trim().min(2, 'Title must be at least 2 characters.').max(180),
  description: z.string().trim().max(2000).optional().default(''),
  subject: z.string().trim().min(2, 'Subject is required.').max(120),
  courseCode: z.string().trim().max(40).optional().default(''),
  university: z.string().trim().min(2, 'University or college is required.').max(160),
  semester: z.string().trim().min(1, 'Semester is required.').max(60),
  categoryId: z.coerce.number().int().positive().nullable().optional(),
  folderId: z.coerce.number().int().positive().nullable().optional(),
  visibility: visibilitySchema.default('private'),
});

export const documentUpdateSchema = z.object({
  title: z.string().trim().min(2).max(180).optional(),
  description: z.string().trim().max(2000).optional(),
  subject: z.string().trim().min(2).max(120).optional(),
  courseCode: z.string().trim().max(40).optional(),
  university: z.string().trim().min(2).max(160).optional(),
  semester: z.string().trim().min(1).max(60).optional(),
  categoryId: z.number().int().positive().nullable().optional(),
  folderId: z.number().int().positive().nullable().optional(),
  visibility: visibilitySchema.optional(),
});

export const folderCreateSchema = z.object({
  name: z.string().trim().min(1, 'Folder name is required.').max(80),
  description: z.string().trim().max(400).optional().default(''),
  parentId: z.number().int().positive().nullable().optional(),
});

export const shareLinkCreateSchema = z.object({
  label: z.string().trim().max(100).optional().default(''),
  allowDownload: z.boolean().optional().default(true),
  expiresInDays: z.number().int().min(1).max(365).nullable().optional(),
});

export const permissionGrantSchema = z.object({
  email: z.string().trim().email('Enter a valid student email address.').max(200),
  permission: permissionSchema.default('view'),
});

export const profileUpdateSchema = z.object({
  displayName: z.string().trim().min(2, 'Display name is required.').max(100),
  university: z.string().trim().max(160).optional().default(''),
  department: z.string().trim().max(120).optional().default(''),
  semester: z.string().trim().max(60).optional().default(''),
  bio: z.string().trim().max(600).optional().default(''),
  themePreference: z.enum(['light', 'dark', 'system']).optional(),
});

export const reportCreateSchema = z.object({
  reason: z.enum([
    'copyright',
    'inaccurate',
    'malicious_or_spam',
    'private_info',
    'wrong_category',
    'other',
  ]),
  details: z.string().trim().max(1000).optional().default(''),
});

export const categoryCreateSchema = z.object({
  name: z.string().trim().min(2).max(80),
  slug: z
    .string()
    .trim()
    .min(2)
    .max(80)
    .regex(/^[a-z0-9-]+$/, 'Slug must contain lowercase letters, numbers, and hyphens only.'),
  description: z.string().trim().max(300).optional().default(''),
  sortOrder: z.number().int().min(0).max(999).optional().default(10),
});

export const externalImportSchema = documentMetaSchema.extend({
  sourceUrl: z.string().trim().url('Enter a valid direct PDF or HTML URL.'),
  preferHtml: z.boolean().optional().default(false),
});

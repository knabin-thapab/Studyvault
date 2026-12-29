import { NextResponse } from 'next/server';
import { and, eq } from 'drizzle-orm';
import { z } from 'zod';
import { db } from '../../../../../src/db/index.ts';
import { documentFiles, documents, documentSummaries } from '../../../../../src/db/schema.ts';
import {
  getOptionalAuthContext,
  requireAuthContext,
} from '../../../../../src/lib/auth-server.ts';
import { evaluateDocumentAccess } from '../../../../../src/lib/access.ts';
import {
  extractPlainTextFromHtml,
  GeminiSummaryError,
  generateStudySummary,
  type SummaryDefinition,
  type SummaryLanguage,
} from '../../../../../src/lib/gemini.ts';
import { isBrowserWrapperHtml, isHtmlDocument } from '../../../../../src/lib/html-utils.ts';
import { checkRateLimit, hashClientIp, recordAuditLog } from '../../../../../src/lib/security.ts';

export const maxDuration = 60;

const MAX_INLINE_PDF_BYTES = 12 * 1024 * 1024; // 12 MB safety cap for serverless inline requests

const generateBodySchema = z.object({
  language: z.enum(['en', 'ne']).default('en'),
  force: z.boolean().optional().default(false),
  token: z.string().max(256).optional(),
});

interface SummaryDto {
  id: number;
  documentId: number;
  language: SummaryLanguage;
  overview: string;
  keyPoints: string[];
  definitions: SummaryDefinition[];
  examTopics: string[];
  modelUsed: string;
  usedFallback: boolean;
  canDelete: boolean;
  createdByUserId: number | null;
  createdAt: string;
  updatedAt: string;
}

function safeParseArray<T>(raw: string, fallback: T[]): T[] {
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as T[]) : fallback;
  } catch {
    return fallback;
  }
}

function toSummaryDto(
  row: typeof documentSummaries.$inferSelect,
  opts: { canEditDoc: boolean; isOwnerOrAdmin: boolean; currentUserId: number | null }
): SummaryDto {
  const canDelete =
    opts.isOwnerOrAdmin ||
    opts.canEditDoc ||
    (opts.currentUserId !== null && row.createdByUserId === opts.currentUserId);

  return {
    id: row.id,
    documentId: row.documentId,
    language: row.language === 'ne' ? 'ne' : 'en',
    overview: row.overview,
    keyPoints: safeParseArray<string>(row.keyPointsJson, []),
    definitions: safeParseArray<SummaryDefinition>(row.definitionsJson, []),
    examTopics: safeParseArray<string>(row.examTopicsJson, []),
    modelUsed: row.modelUsed,
    usedFallback: row.modelUsed === 'gemini-3.5-flash-lite',
    canDelete,
    createdByUserId: row.createdByUserId,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

export async function GET(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  const { id } = await context.params;
  const docId = Number.parseInt(id, 10);
  if (!Number.isInteger(docId) || docId <= 0) {
    return NextResponse.json({ error: 'Invalid document ID.' }, { status: 400 });
  }

  try {
    const { searchParams } = new URL(req.url);
    const shareToken = searchParams.get('token') ?? '';
    const authCtx = await getOptionalAuthContext(req);

    const docRows = await db
      .select()
      .from(documents)
      .where(eq(documents.id, docId))
      .limit(1);
    const doc = docRows[0];
    if (!doc) {
      return NextResponse.json({ error: 'Document not found.' }, { status: 404 });
    }

    const access = await evaluateDocumentAccess(doc, authCtx, shareToken);
    if (!access.canView) {
      return NextResponse.json(
        { error: 'You do not have permission to view this document summary.' },
        { status: authCtx ? 403 : 401 }
      );
    }

    const rows = await db
      .select()
      .from(documentSummaries)
      .where(eq(documentSummaries.documentId, docId));

    const opts = {
      canEditDoc: access.canEdit,
      isOwnerOrAdmin: access.isOwner || access.isAdmin,
      currentUserId: authCtx?.user.id ?? null,
    };

    const result: { en: SummaryDto | null; ne: SummaryDto | null } = { en: null, ne: null };
    for (const row of rows) {
      const dto = toSummaryDto(row, opts);
      result[dto.language] = dto;
    }

    return NextResponse.json({ summaries: result });
  } catch (error) {
    console.error('Failed to load document summaries:', error);
    return NextResponse.json({ error: 'Unable to load saved summaries.' }, { status: 500 });
  }
}

export async function POST(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  const ipHash = hashClientIp(req);
  const rl = checkRateLimit(`ai-summary:${ipHash}`, 12, 60_000);
  if (!rl.allowed) {
    return NextResponse.json(
      { error: `Too many summary requests. Please wait ${rl.retryAfterSec} seconds.` },
      { status: 429 }
    );
  }

  const { id } = await context.params;
  const docId = Number.parseInt(id, 10);
  if (!Number.isInteger(docId) || docId <= 0) {
    return NextResponse.json({ error: 'Invalid document ID.' }, { status: 400 });
  }

  try {
    const rawBody = await req.json().catch(() => ({}));
    const parsed = generateBodySchema.safeParse(rawBody);
    if (!parsed.success) {
      return NextResponse.json(
        { error: 'Invalid summary request parameters.' },
        { status: 400 }
      );
    }

    const { language, force, token: bodyToken } = parsed.data;
    const { searchParams } = new URL(req.url);
    const shareToken = bodyToken ?? searchParams.get('token') ?? '';
    const authCtx = await getOptionalAuthContext(req);

    const docRows = await db
      .select()
      .from(documents)
      .where(eq(documents.id, docId))
      .limit(1);
    const doc = docRows[0];
    if (!doc) {
      return NextResponse.json({ error: 'Document not found.' }, { status: 404 });
    }

    const access = await evaluateDocumentAccess(doc, authCtx, shareToken);
    if (!access.canView) {
      return NextResponse.json(
        { error: 'You do not have permission to summarize this document.' },
        { status: authCtx ? 403 : 401 }
      );
    }

    const dtoOpts = {
      canEditDoc: access.canEdit,
      isOwnerOrAdmin: access.isOwner || access.isAdmin,
      currentUserId: authCtx?.user.id ?? null,
    };

    // Return cached summary immediately unless user asked to regenerate
    if (!force) {
      const existingRows = await db
        .select()
        .from(documentSummaries)
        .where(
          and(
            eq(documentSummaries.documentId, docId),
            eq(documentSummaries.language, language)
          )
        )
        .limit(1);
      if (existingRows[0]) {
        return NextResponse.json({
          summary: toSummaryDto(existingRows[0], dtoOpts),
          cached: true,
        });
      }
    }

    const fileRows = await db
      .select({
        contentBase64: documentFiles.contentBase64,
        byteLength: documentFiles.byteLength,
      })
      .from(documentFiles)
      .where(eq(documentFiles.documentId, docId))
      .limit(1);

    const fileRow = fileRows[0];
    if (!fileRow || !fileRow.contentBase64) {
      return NextResponse.json(
        { error: 'Document file content is unavailable for summarization.' },
        { status: 404 }
      );
    }

    const isHtml = isHtmlDocument(doc);
    let generated;

    if (isHtml) {
      const rawHtml = Buffer.from(fileRow.contentBase64, 'base64').toString('utf8');
      if (isBrowserWrapperHtml(rawHtml)) {
        return NextResponse.json(
          {
            error:
              'This uploaded HTML file is a saved browser “Cookie check” redirect page rather than actual study notes. Upload the real PDF or HTML notes to generate a summary.',
          },
          { status: 400 }
        );
      }
      const plainText = extractPlainTextFromHtml(rawHtml, 60_000);
      if (plainText.length < 40) {
        return NextResponse.json(
          {
            error: 'Not enough readable text was found in this HTML note to summarize.',
          },
          { status: 400 }
        );
      }
      generated = await generateStudySummary({
        title: doc.title,
        subject: doc.subject,
        language,
        kind: 'html',
        htmlText: plainText,
      });
    } else {
      if (Number(fileRow.byteLength) > MAX_INLINE_PDF_BYTES) {
        return NextResponse.json(
          {
            error:
              'This PDF is larger than 12 MB and cannot be summarized inline. Try a smaller file or split it into chapters.',
          },
          { status: 400 }
        );
      }
      generated = await generateStudySummary({
        title: doc.title,
        subject: doc.subject,
        language,
        kind: 'pdf',
        contentBase64: fileRow.contentBase64,
      });
    }

    const now = new Date();
    const upserted = await db
      .insert(documentSummaries)
      .values({
        documentId: docId,
        language,
        overview: generated.overview,
        keyPointsJson: JSON.stringify(generated.keyPoints),
        definitionsJson: JSON.stringify(generated.definitions),
        examTopicsJson: JSON.stringify(generated.examTopics),
        modelUsed: generated.modelUsed,
        createdByUserId: authCtx?.user.id ?? null,
        createdAt: now,
        updatedAt: now,
      })
      .onConflictDoUpdate({
        target: [documentSummaries.documentId, documentSummaries.language],
        set: {
          overview: generated.overview,
          keyPointsJson: JSON.stringify(generated.keyPoints),
          definitionsJson: JSON.stringify(generated.definitions),
          examTopicsJson: JSON.stringify(generated.examTopics),
          modelUsed: generated.modelUsed,
          createdByUserId: authCtx?.user.id ?? null,
          updatedAt: now,
        },
      })
      .returning();

    const saved = upserted[0]!;
    return NextResponse.json({
      summary: {
        ...toSummaryDto(saved, dtoOpts),
        usedFallback: generated.usedFallback,
      },
      cached: false,
    });
  } catch (error) {
    if (error instanceof GeminiSummaryError) {
      return NextResponse.json(
        { error: error.message, code: error.code },
        { status: error.status }
      );
    }
    console.error('Failed to generate document summary:', error);
    return NextResponse.json(
      { error: 'Unable to generate AI summary right now. Please try again.' },
      { status: 500 }
    );
  }
}

export async function DELETE(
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
    const { searchParams } = new URL(req.url);
    const langParam = (searchParams.get('language') ?? 'en').toLowerCase();
    if (!['en', 'ne', 'all'].includes(langParam)) {
      return NextResponse.json({ error: 'Invalid language parameter.' }, { status: 400 });
    }

    const docRows = await db
      .select()
      .from(documents)
      .where(eq(documents.id, docId))
      .limit(1);
    const doc = docRows[0];
    if (!doc) {
      return NextResponse.json({ error: 'Document not found.' }, { status: 404 });
    }

    const access = await evaluateDocumentAccess(doc, auth.ctx);
    const isOwnerOrAdmin = access.isOwner || access.isAdmin;

    const existingRows =
      langParam === 'all'
        ? await db
            .select()
            .from(documentSummaries)
            .where(eq(documentSummaries.documentId, docId))
        : await db
            .select()
            .from(documentSummaries)
            .where(
              and(
                eq(documentSummaries.documentId, docId),
                eq(documentSummaries.language, langParam)
              )
            );

    if (existingRows.length === 0) {
      return NextResponse.json({ error: 'Saved summary not found.' }, { status: 404 });
    }

    const allowedToDelete = existingRows.filter(
      (row) =>
        isOwnerOrAdmin ||
        access.canEdit ||
        row.createdByUserId === auth.ctx.user.id
    );

    if (allowedToDelete.length === 0) {
      return NextResponse.json(
        { error: 'Only the document owner, editor, summary creator, or admin can delete this summary.' },
        { status: 403 }
      );
    }

    const deletedLanguages: string[] = [];
    for (const row of allowedToDelete) {
      const removed = await db
        .delete(documentSummaries)
        .where(eq(documentSummaries.id, row.id))
        .returning({ language: documentSummaries.language });
      if (removed[0]) {
        deletedLanguages.push(removed[0].language);
      }
    }

    await recordAuditLog({
      actorUserId: auth.ctx.user.id,
      action: 'document.summary.delete',
      targetType: 'document',
      targetId: docId,
      metadata: { deletedLanguages },
    });

    return NextResponse.json({
      deleted: true,
      deletedLanguages,
    });
  } catch (error) {
    console.error('Failed to delete document summary:', error);
    return NextResponse.json(
      { error: 'Unable to delete summary from database.' },
      { status: 500 }
    );
  }
}

import { NextResponse } from 'next/server';
import {
  and,
  asc,
  desc,
  eq,
  gte,
  ilike,
  inArray,
  lte,
  or,
  sql,
  type SQL,
} from 'drizzle-orm';
import { db } from '../../../src/db/index.ts';
import {
  documentCategories,
  documentFiles,
  documentPermissions,
  documents,
  favorites,
  profiles,
  uploadLogs,
  users,
} from '../../../src/db/schema.ts';
import {
  getOptionalAuthContext,
  requireAuthContext,
} from '../../../src/lib/auth-server.ts';
import { ensureSeeded } from '../../../src/lib/seed.ts';
import {
  checkRateLimit,
  hasPdfMagicBytes,
  hashClientIp,
  MAX_PDF_SIZE_BYTES,
  recordAuditLog,
  sanitizeFileName,
  sha256Hex,
} from '../../../src/lib/security.ts';
import { extractPdfMetadata } from '../../../src/lib/pdf-utils.ts';
import {
  extractHtmlMetadata,
  isHtmlFileName,
  isHtmlMimeType,
  isValidHtmlBuffer,
  MAX_HTML_SIZE_BYTES,
} from '../../../src/lib/html-utils.ts';
import { documentMetaSchema } from '../../../src/lib/validation.ts';
import { getSubjectThumbnail } from '../../../src/lib/format.ts';

export async function GET(req: Request) {
  try {
    const { searchParams } = new URL(req.url);
    const scope = searchParams.get('scope') ?? 'public'; // 'public' | 'all' | 'mine' | 'vault' | 'shared' | 'favorites'
    if (scope === 'public' || scope === 'all') {
      await ensureSeeded();
    }
    const q = (searchParams.get('q') ?? '').trim();
    const categorySlug = (searchParams.get('category') ?? '').trim();
    const subject = (searchParams.get('subject') ?? '').trim();
    const university = (searchParams.get('university') ?? '').trim();
    const semester = (searchParams.get('semester') ?? '').trim();
    const visibility = (searchParams.get('visibility') ?? '').trim();
    const folderIdParam = searchParams.get('folderId');
    const sizeFilter = searchParams.get('size') ?? ''; // 'small' | 'medium' | 'large'
    const typeFilter = (searchParams.get('type') ?? '').trim().toLowerCase(); // 'pdf' | 'html'
    const dateFilter = searchParams.get('date') ?? ''; // '7d' | '30d' | '365d'
    const sort = searchParams.get('sort') ?? 'newest'; // 'newest' | 'popular' | 'downloaded' | 'title'
    const featured = searchParams.get('featured') === 'true';
    const page = Math.max(1, Number.parseInt(searchParams.get('page') ?? '1', 10) || 1);
    const pageSize = Math.min(
      48,
      Math.max(1, Number.parseInt(searchParams.get('pageSize') ?? '12', 10) || 12)
    );

    const authCtx = await getOptionalAuthContext(req);
    const conditions: SQL[] = [];

    if (scope === 'mine' || scope === 'vault' || scope === 'shared' || scope === 'favorites') {
      if (!authCtx) {
        return NextResponse.json({ error: 'Authentication required.' }, { status: 401 });
      }
      if (scope === 'mine' || scope === 'vault') {
        conditions.push(eq(documents.ownerId, authCtx.user.id));
        if (visibility && ['public', 'unlisted', 'private'].includes(visibility)) {
          conditions.push(eq(documents.visibility, visibility));
        }
        if (folderIdParam === 'root') {
          conditions.push(sql`${documents.folderId} IS NULL`);
        } else if (folderIdParam && Number.isInteger(Number(folderIdParam))) {
          conditions.push(eq(documents.folderId, Number(folderIdParam)));
        }
      } else if (scope === 'shared') {
        const email = authCtx.user.email.toLowerCase();
        const sharedRows = await db
          .select({ documentId: documentPermissions.documentId })
          .from(documentPermissions)
          .where(
            or(
              eq(documentPermissions.granteeUserId, authCtx.user.id),
              eq(documentPermissions.granteeEmail, email)
            )
          );
        const ids = sharedRows.map((r) => r.documentId);
        if (ids.length === 0) {
          return NextResponse.json({
            documents: [],
            pagination: { page, pageSize, total: 0, totalPages: 1 },
          });
        }
        conditions.push(sql`${documents.id} IN (${sql.join(ids.map((id) => sql`${id}`), sql`, `)})`);
        conditions.push(sql`${documents.moderationStatus} != 'removed'`);
      } else if (scope === 'favorites') {
        const favRows = await db
          .select({ documentId: favorites.documentId })
          .from(favorites)
          .where(eq(favorites.userId, authCtx.user.id));
        const ids = favRows.map((r) => r.documentId);
        if (ids.length === 0) {
          return NextResponse.json({
            documents: [],
            pagination: { page, pageSize, total: 0, totalPages: 1 },
          });
        }
        conditions.push(sql`${documents.id} IN (${sql.join(ids.map((id) => sql`${id}`), sql`, `)})`);
        // Respect visibility for favorited docs
        conditions.push(
          or(
            eq(documents.visibility, 'public'),
            eq(documents.ownerId, authCtx.user.id),
            sql`EXISTS (SELECT 1 FROM document_permissions dp WHERE dp.document_id = ${documents.id} AND (dp.grantee_user_id = ${authCtx.user.id} OR dp.grantee_email = ${authCtx.user.email.toLowerCase()}))`
          )!
        );
      }
    } else if (scope === 'all' && authCtx) {
      const userId = authCtx.user.id;
      const email = authCtx.user.email.toLowerCase();
      conditions.push(
        or(
          and(eq(documents.visibility, 'public'), eq(documents.moderationStatus, 'approved'))!,
          eq(documents.ownerId, userId),
          and(
            sql`${documents.moderationStatus} != 'removed'`,
            sql`EXISTS (SELECT 1 FROM document_permissions dp WHERE dp.document_id = ${documents.id} AND (dp.grantee_user_id = ${userId} OR dp.grantee_email = ${email}))`
          )!
        )!
      );
    } else {
      // Public discovery strictly filters to public + approved documents
      conditions.push(eq(documents.visibility, 'public'));
      conditions.push(eq(documents.moderationStatus, 'approved'));
    }

    if (featured) {
      conditions.push(eq(documents.isFeatured, true));
    }

    if (q) {
      const pattern = `%${q}%`;
      conditions.push(
        or(
          ilike(documents.title, pattern),
          ilike(documents.description, pattern),
          ilike(documents.subject, pattern),
          ilike(documents.courseCode, pattern),
          ilike(documents.university, pattern),
          ilike(documents.semester, pattern),
          ilike(documents.fileName, pattern)
        )!
      );
    }

    if (typeFilter === 'html') {
      conditions.push(
        or(
          ilike(documents.mimeType, '%html%'),
          ilike(documents.fileName, '%.html'),
          ilike(documents.fileName, '%.htm')
        )!
      );
    } else if (typeFilter === 'pdf') {
      conditions.push(
        and(
          eq(documents.mimeType, 'application/pdf'),
          sql`lower(${documents.fileName}) NOT LIKE '%.html'`,
          sql`lower(${documents.fileName}) NOT LIKE '%.htm'`
        )!
      );
    }

    if (categorySlug) {
      const cat = await db
        .select({ id: documentCategories.id })
        .from(documentCategories)
        .where(eq(documentCategories.slug, categorySlug))
        .limit(1);
      if (!cat[0]) {
        return NextResponse.json({
          documents: [],
          pagination: { page, pageSize, total: 0, totalPages: 1 },
        });
      }
      conditions.push(eq(documents.categoryId, cat[0].id));
    }

    if (subject) {
      conditions.push(ilike(documents.subject, `%${subject}%`));
    }
    if (university) {
      conditions.push(ilike(documents.university, `%${university}%`));
    }
    if (semester) {
      conditions.push(ilike(documents.semester, `%${semester}%`));
    }

    if (sizeFilter === 'small') {
      conditions.push(lte(documents.fileSizeBytes, 1024 * 1024));
    } else if (sizeFilter === 'medium') {
      conditions.push(
        and(
          gte(documents.fileSizeBytes, 1024 * 1024),
          lte(documents.fileSizeBytes, 5 * 1024 * 1024)
        )!
      );
    } else if (sizeFilter === 'large') {
      conditions.push(gte(documents.fileSizeBytes, 5 * 1024 * 1024));
    }

    if (dateFilter === '7d' || dateFilter === '30d' || dateFilter === '365d') {
      const days = dateFilter === '7d' ? 7 : dateFilter === '30d' ? 30 : 365;
      const since = new Date(Date.now() - days * 86400_000);
      conditions.push(gte(documents.createdAt, since));
    }

    const whereClause = conditions.length > 0 ? and(...conditions) : undefined;

    const orderByClause =
      sort === 'popular'
        ? [desc(documents.viewCount), desc(documents.downloadCount), desc(documents.createdAt)]
        : sort === 'downloaded'
        ? [desc(documents.downloadCount), desc(documents.createdAt)]
        : sort === 'title'
        ? [asc(documents.title)]
        : [desc(documents.createdAt)];

    const [countRows, rows] = await Promise.all([
      db
        .select({ total: sql<number>`count(*)::int` })
        .from(documents)
        .where(whereClause),
      db
        .select({
          id: documents.id,
          ownerId: documents.ownerId,
          categoryId: documents.categoryId,
          folderId: documents.folderId,
          title: documents.title,
          description: documents.description,
          subject: documents.subject,
          courseCode: documents.courseCode,
          university: documents.university,
          semester: documents.semester,
          fileName: documents.fileName,
          mimeType: documents.mimeType,
          fileSizeBytes: documents.fileSizeBytes,
          pageCount: documents.pageCount,
          visibility: documents.visibility,
          moderationStatus: documents.moderationStatus,
          thumbnailUrl: documents.thumbnailUrl,
          sourceType: documents.sourceType,
          downloadCount: documents.downloadCount,
          viewCount: documents.viewCount,
          isFeatured: documents.isFeatured,
          createdAt: documents.createdAt,
          updatedAt: documents.updatedAt,
          categoryName: documentCategories.name,
          categorySlug: documentCategories.slug,
          uploaderName: profiles.displayName,
        })
        .from(documents)
        .leftJoin(documentCategories, eq(documents.categoryId, documentCategories.id))
        .leftJoin(profiles, eq(documents.ownerId, profiles.userId))
        .where(whereClause)
        .orderBy(...orderByClause)
        .limit(pageSize)
        .offset((page - 1) * pageSize),
    ]);

    let favSet = new Set<number>();
    if (authCtx && rows.length > 0) {
      const pageDocIds = rows.map((r) => r.id);
      const userFavs = await db
        .select({ documentId: favorites.documentId })
        .from(favorites)
        .where(
          and(
            eq(favorites.userId, authCtx.user.id),
            inArray(favorites.documentId, pageDocIds)
          )
        );
      favSet = new Set(userFavs.map((f) => f.documentId));
    }

    const total = countRows[0]?.total ?? 0;

    return NextResponse.json({
      documents: rows.map((r) => ({
        ...r,
        uploaderName: r.uploaderName ?? 'Student',
        isFavorited: favSet.has(r.id),
      })),
      pagination: {
        page,
        pageSize,
        total,
        totalPages: Math.max(1, Math.ceil(total / pageSize)),
      },
    });
  } catch (error) {
    console.error('Failed to query documents:', error);
    return NextResponse.json({ error: 'Unable to load documents.' }, { status: 500 });
  }
}

export async function POST(req: Request) {
  const ipHash = hashClientIp(req);
  const rl = checkRateLimit(`upload:${ipHash}`, 20, 60_000);
  if (!rl.allowed) {
    return NextResponse.json(
      { error: `Too many uploads. Please wait ${rl.retryAfterSec} seconds.` },
      { status: 429 }
    );
  }

  const auth = await requireAuthContext(req);
  if (!auth.ok) {
    return NextResponse.json({ error: auth.error }, { status: auth.status });
  }

  try {
    const formData = await req.formData();
    const fileEntry = formData.get('file');
    if (!(fileEntry instanceof File)) {
      return NextResponse.json({ error: 'Please select a PDF or HTML file to upload.' }, { status: 400 });
    }

    const originalName = fileEntry.name || 'document.pdf';
    const lowerName = originalName.toLowerCase();
    const isPdfExt = lowerName.endsWith('.pdf');
    const isHtmlExt = isHtmlFileName(lowerName);
    const safeName = sanitizeFileName(originalName, isHtmlExt ? '.html' : '.pdf');

    if (!isPdfExt && !isHtmlExt) {
      await db.insert(uploadLogs).values({
        userId: auth.ctx.user.id,
        fileName: safeName,
        fileSizeBytes: fileEntry.size,
        status: 'rejected',
        reason: 'Invalid file extension (PDF or HTML only)',
      });
      return NextResponse.json(
        { error: 'Only PDF (.pdf) and HTML (.html, .htm) files are allowed.' },
        { status: 400 }
      );
    }

    if (
      fileEntry.type &&
      isPdfExt &&
      fileEntry.type !== 'application/pdf' &&
      fileEntry.type !== 'application/octet-stream'
    ) {
      await db.insert(uploadLogs).values({
        userId: auth.ctx.user.id,
        fileName: safeName,
        fileSizeBytes: fileEntry.size,
        status: 'rejected',
        reason: `Disallowed MIME type: ${fileEntry.type}`,
      });
      return NextResponse.json({ error: 'PDF MIME type must be application/pdf.' }, { status: 400 });
    }

    if (
      fileEntry.type &&
      isHtmlExt &&
      !isHtmlMimeType(fileEntry.type) &&
      fileEntry.type !== 'text/plain' &&
      fileEntry.type !== 'application/octet-stream'
    ) {
      await db.insert(uploadLogs).values({
        userId: auth.ctx.user.id,
        fileName: safeName,
        fileSizeBytes: fileEntry.size,
        status: 'rejected',
        reason: `Disallowed MIME type: ${fileEntry.type}`,
      });
      return NextResponse.json({ error: 'HTML MIME type must be text/html.' }, { status: 400 });
    }

    if (fileEntry.size <= 0) {
      return NextResponse.json({ error: 'The selected file is empty.' }, { status: 400 });
    }

    const maxAllowed = isHtmlExt ? MAX_HTML_SIZE_BYTES : MAX_PDF_SIZE_BYTES;
    if (fileEntry.size > maxAllowed) {
      await db.insert(uploadLogs).values({
        userId: auth.ctx.user.id,
        fileName: safeName,
        fileSizeBytes: fileEntry.size,
        status: 'rejected',
        reason: isHtmlExt ? 'Exceeds 10 MB HTML limit' : 'Exceeds 15 MB limit',
      });
      return NextResponse.json(
        { error: isHtmlExt ? 'HTML file exceeds the 10 MB upload limit.' : 'File exceeds the 15 MB upload limit.' },
        { status: 400 }
      );
    }

    // Validate metadata fields
    const rawMeta = {
      title: String(formData.get('title') ?? ''),
      description: String(formData.get('description') ?? ''),
      subject: String(formData.get('subject') ?? ''),
      courseCode: String(formData.get('courseCode') ?? ''),
      university: String(formData.get('university') ?? ''),
      semester: String(formData.get('semester') ?? ''),
      categoryId: formData.get('categoryId') ? Number(formData.get('categoryId')) : null,
      folderId: formData.get('folderId') ? Number(formData.get('folderId')) : null,
      visibility: String(formData.get('visibility') ?? 'private'),
    };
    const parsedMeta = documentMetaSchema.safeParse(rawMeta);
    if (!parsedMeta.success) {
      return NextResponse.json(
        { error: parsedMeta.error.issues[0]?.message ?? 'Invalid document metadata.' },
        { status: 400 }
      );
    }

    const arrayBuf = await fileEntry.arrayBuffer();
    const buffer = Buffer.from(arrayBuf);

    // Real file content check (%PDF- for PDF, safe UTF-8 HTML markup for HTML)
    let storedMimeType: 'application/pdf' | 'text/html' = 'application/pdf';
    if (isPdfExt) {
      if (!hasPdfMagicBytes(buffer)) {
        await db.insert(uploadLogs).values({
          userId: auth.ctx.user.id,
          fileName: safeName,
          fileSizeBytes: buffer.length,
          status: 'rejected',
          reason: 'Invalid PDF magic header',
        });
        return NextResponse.json(
          { error: 'Security check failed: file content is not a valid PDF document.' },
          { status: 400 }
        );
      }
      storedMimeType = 'application/pdf';
    } else {
      if (!isValidHtmlBuffer(buffer)) {
        await db.insert(uploadLogs).values({
          userId: auth.ctx.user.id,
          fileName: safeName,
          fileSizeBytes: buffer.length,
          status: 'rejected',
          reason: 'Invalid HTML content',
        });
        return NextResponse.json(
          { error: 'Security check failed: file content is not a valid HTML document.' },
          { status: 400 }
        );
      }
      storedMimeType = 'text/html';
    }

    // Check storage quota
    const usedRows = await db
      .select({ total: sql<number>`coalesce(sum(${documents.fileSizeBytes}), 0)::bigint` })
      .from(documents)
      .where(eq(documents.ownerId, auth.ctx.user.id));
    const currentUsed = Number(usedRows[0]?.total ?? 0);
    if (currentUsed + buffer.length > auth.ctx.user.storageQuotaBytes) {
      return NextResponse.json(
        { error: 'Upload exceeds your remaining vault storage quota.' },
        { status: 400 }
      );
    }

    // Duplicate detection within user's vault
    const fileHash = sha256Hex(buffer);
    const dup = await db
      .select({ id: documents.id, title: documents.title })
      .from(documents)
      .where(
        and(
          eq(documents.ownerId, auth.ctx.user.id),
          eq(documents.fileHashSha256, fileHash)
        )
      )
      .limit(1);

    if (dup[0]) {
      await db.insert(uploadLogs).values({
        userId: auth.ctx.user.id,
        documentId: dup[0].id,
        fileName: safeName,
        fileSizeBytes: buffer.length,
        fileHashSha256: fileHash,
        status: 'duplicate',
        reason: `Matches existing document "${dup[0].title}"`,
      });
      return NextResponse.json(
        {
          error: `Duplicate detected: this exact file is already in your vault as "${dup[0].title}".`,
          duplicateDocumentId: dup[0].id,
        },
        { status: 409 }
      );
    }

    // Extract document metadata & page count
    let pageCount = 1;
    let pdfTitleMeta = '';
    let pdfAuthorMeta = '';
    if (storedMimeType === 'application/pdf') {
      try {
        const meta = await extractPdfMetadata(buffer);
        pageCount = meta.pageCount;
        pdfTitleMeta = meta.title;
        pdfAuthorMeta = meta.author;
      } catch {
        await db.insert(uploadLogs).values({
          userId: auth.ctx.user.id,
          fileName: safeName,
          fileSizeBytes: buffer.length,
          fileHashSha256: fileHash,
          status: 'rejected',
          reason: 'Encrypted or malformed PDF structure',
        });
        return NextResponse.json(
          { error: 'Could not read PDF structure. Encrypted or corrupted PDFs are not supported.' },
          { status: 400 }
        );
      }
    } else {
      const meta = extractHtmlMetadata(buffer);
      pageCount = meta.pageCount;
      pdfTitleMeta = meta.title;
      pdfAuthorMeta = meta.author;
    }

    // Look up category slug for fallback editorial cover
    let categorySlug: string | null = null;
    if (parsedMeta.data.categoryId) {
      const cat = await db
        .select({ slug: documentCategories.slug })
        .from(documentCategories)
        .where(eq(documentCategories.id, parsedMeta.data.categoryId))
        .limit(1);
      categorySlug = cat[0]?.slug ?? null;
    }

    // Optional thumbnail from PDF.js canvas uploaded by client (validated data URL)
    const thumbRaw = String(formData.get('thumbnailDataUrl') ?? '').trim();
    const validThumb =
      thumbRaw.startsWith('data:image/jpeg;base64,') && thumbRaw.length < 300_000
        ? thumbRaw
        : thumbRaw.startsWith('data:image/png;base64,') && thumbRaw.length < 300_000
        ? thumbRaw
        : getSubjectThumbnail(parsedMeta.data.subject, categorySlug);

    const insertedDoc = await db
      .insert(documents)
      .values({
        ownerId: auth.ctx.user.id,
        categoryId: parsedMeta.data.categoryId ?? null,
        folderId: parsedMeta.data.folderId ?? null,
        title: parsedMeta.data.title,
        description: parsedMeta.data.description,
        subject: parsedMeta.data.subject,
        courseCode: parsedMeta.data.courseCode,
        university: parsedMeta.data.university,
        semester: parsedMeta.data.semester,
        fileName: safeName,
        mimeType: storedMimeType,
        fileSizeBytes: buffer.length,
        fileHashSha256: fileHash,
        pageCount,
        pdfTitleMeta,
        pdfAuthorMeta,
        visibility: parsedMeta.data.visibility,
        moderationStatus: 'approved',
        thumbnailUrl: validThumb,
        sourceType: 'upload',
      })
      .returning();

    const doc = insertedDoc[0];

    await db.insert(documentFiles).values({
      documentId: doc.id,
      contentBase64: buffer.toString('base64'),
      byteLength: buffer.length,
      sha256: fileHash,
    });

    await db
      .update(users)
      .set({
        storageUsedBytes: currentUsed + buffer.length,
        updatedAt: new Date(),
      })
      .where(eq(users.id, auth.ctx.user.id));

    await db.insert(uploadLogs).values({
      userId: auth.ctx.user.id,
      documentId: doc.id,
      fileName: safeName,
      fileSizeBytes: buffer.length,
      fileHashSha256: fileHash,
      status: 'success',
      reason: '',
    });

    await recordAuditLog({
      actorUserId: auth.ctx.user.id,
      action: 'document.upload',
      targetType: 'document',
      targetId: doc.id,
      metadata: { title: doc.title, visibility: doc.visibility, bytes: buffer.length, pageCount },
    });

    return NextResponse.json({ document: doc }, { status: 201 });
  } catch (error) {
    console.error('PDF upload failed:', error);
    return NextResponse.json({ error: 'Upload failed. Please try again.' }, { status: 500 });
  }
}

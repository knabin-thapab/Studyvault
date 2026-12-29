import crypto from 'node:crypto';
import { NextResponse } from 'next/server';
import { z } from 'zod';
import { extractPdfMetadata } from '../../../src/lib/pdf-utils.ts';
import { extractHtmlMetadata, HTML_SANDBOX_CSP } from '../../../src/lib/html-utils.ts';
import { resolveAndFetchPdf } from '../../../src/lib/pdf-url-resolver.ts';
import {
  checkRateLimit,
  contentDispositionAttachment,
  getSigningSecret,
  hashClientIp,
  sanitizeFileName,
} from '../../../src/lib/security.ts';

function signExternalToken(
  url: string,
  fileName: string,
  kind: 'pdf' | 'html',
  ttlSeconds = 900
): string {
  const payload = Buffer.from(
    JSON.stringify({ u: url, f: fileName, k: kind, e: Math.floor(Date.now() / 1000) + ttlSeconds })
  ).toString('base64url');
  const sig = crypto.createHmac('sha256', getSigningSecret()).update(payload).digest('base64url');
  return `${payload}.${sig}`;
}

function verifyExternalToken(token: string): { url: string; fileName: string; kind: 'pdf' | 'html' } | null {
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [payload, sig] = parts;
  const expected = crypto.createHmac('sha256', getSigningSecret()).update(payload).digest('base64url');
  const a = Buffer.from(sig);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  try {
    const parsed = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')) as {
      u?: string;
      f?: string;
      k?: string;
      e?: number;
    };
    if (!parsed.u || !parsed.e || parsed.e < Math.floor(Date.now() / 1000)) return null;
    const kind: 'pdf' | 'html' = parsed.k === 'html' ? 'html' : 'pdf';
    return {
      url: parsed.u,
      fileName: sanitizeFileName(parsed.f || (kind === 'html' ? 'document.html' : 'document.pdf'), kind === 'html' ? '.html' : '.pdf'),
      kind,
    };
  } catch {
    return null;
  }
}

const bodySchema = z.object({
  url: z.string().trim().min(4, 'Paste a PDF, HTML, or Chrome URL to fetch.').max(2000),
  preferHtml: z.boolean().optional().default(false),
});

export async function POST(req: Request) {
  const rl = checkRateLimit(`fetch-pdf:${hashClientIp(req)}`, 20, 60_000);
  if (!rl.allowed) {
    return NextResponse.json(
      { error: `Too many requests. Wait ${rl.retryAfterSec} seconds.` },
      { status: 429 }
    );
  }

  try {
    const body = await req.json();
    const parsed = bodySchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message ?? 'Enter a valid URL.' },
        { status: 400 }
      );
    }

    const result = await resolveAndFetchPdf(
      parsed.data.url,
      !parsed.data.preferHtml,
      parsed.data.preferHtml
    );

    if (result.kind === 'candidates') {
      return NextResponse.json({
        mode: 'candidates',
        pageUrl: result.pageUrl,
        candidates: result.candidates,
        canViewAsHtml: result.canViewAsHtml,
      });
    }

    if (result.kind === 'html') {
      const meta = extractHtmlMetadata(result.buffer);
      const fallbackTitle = result.fileName.replace(/\.(html|htm)$/i, '').replace(/[_-]+/g, ' ').trim();
      const token = signExternalToken(result.finalUrl, result.fileName, 'html');
      return NextResponse.json({
        mode: 'html',
        mimeType: 'text/html',
        title: meta.title || fallbackTitle || 'HTML Document',
        author: meta.author,
        fileName: result.fileName,
        pageCount: meta.pageCount,
        sizeBytes: result.buffer.length,
        resolvedUrl: result.finalUrl,
        previewUrl: `/api/fetch-pdf?token=${encodeURIComponent(token)}&mode=inline`,
        downloadUrl: `/api/fetch-pdf?token=${encodeURIComponent(token)}&mode=attachment`,
      });
    }

    let pageCount = 1;
    let title = result.fileName.replace(/\.pdf$/i, '').replace(/[_-]+/g, ' ').trim();
    let author = '';
    try {
      const meta = await extractPdfMetadata(result.buffer);
      pageCount = meta.pageCount;
      if (meta.title) title = meta.title;
      author = meta.author;
    } catch {
      return NextResponse.json(
        {
          error:
            'This PDF appears encrypted, DRM-protected, or corrupted and cannot be previewed or imported.',
        },
        { status: 400 }
      );
    }

    const token = signExternalToken(result.finalUrl, result.fileName, 'pdf');

    return NextResponse.json({
      mode: 'pdf',
      mimeType: 'application/pdf',
      title,
      author,
      fileName: result.fileName,
      pageCount,
      sizeBytes: result.buffer.length,
      resolvedUrl: result.finalUrl,
      previewUrl: `/api/fetch-pdf?token=${encodeURIComponent(token)}&mode=inline`,
      downloadUrl: `/api/fetch-pdf?token=${encodeURIComponent(token)}&mode=attachment`,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Unable to fetch document from that link.';
    return NextResponse.json({ error: message }, { status: 400 });
  }
}

export async function GET(req: Request) {
  const rl = checkRateLimit(`fetch-pdf-dl:${hashClientIp(req)}`, 40, 60_000);
  if (!rl.allowed) {
    return NextResponse.json(
      { error: `Rate limit reached. Retry in ${rl.retryAfterSec}s.` },
      { status: 429 }
    );
  }

  const { searchParams } = new URL(req.url);
  const token = searchParams.get('token') ?? '';
  const mode = searchParams.get('mode') === 'attachment' ? 'attachment' : 'inline';

  const verified = verifyExternalToken(token);
  if (!verified) {
    return NextResponse.json(
      { error: 'This download link expired. Paste the document URL again.' },
      { status: 403 }
    );
  }

  try {
    const isHtml = verified.kind === 'html';
    const result = await resolveAndFetchPdf(verified.url, false, isHtml);
    if (result.kind !== verified.kind) {
      return NextResponse.json(
        { error: `The target link is no longer a valid ${isHtml ? 'HTML' : 'PDF'} document.` },
        { status: 400 }
      );
    }

    const safeName = sanitizeFileName(
      verified.fileName || result.fileName,
      isHtml ? '.html' : '.pdf'
    );
    const headers = new Headers();
    headers.set('Content-Type', isHtml ? 'text/html; charset=utf-8' : 'application/pdf');
    headers.set('Content-Length', String(result.buffer.length));
    headers.set('X-Content-Type-Options', 'nosniff');
    if (isHtml) {
      headers.set('Content-Security-Policy', HTML_SANDBOX_CSP);
    }
    headers.set('Cache-Control', 'no-store');
    headers.set(
      'Content-Disposition',
      mode === 'attachment'
        ? contentDispositionAttachment(safeName)
        : `inline; filename="${safeName.replace(/"/g, '')}"`
    );

    return new Response(new Uint8Array(result.buffer), { status: 200, headers });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Unable to stream document.';
    return NextResponse.json({ error: message }, { status: 502 });
  }
}

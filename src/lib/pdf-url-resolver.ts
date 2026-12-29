import { hasPdfMagicBytes, MAX_PDF_SIZE_BYTES, sanitizeFileName, validateExternalPdfUrl } from './security.ts';
import { isHtmlFileName, isValidHtmlBuffer, MAX_HTML_SIZE_BYTES } from './html-utils.ts';

export interface DiscoveredPdfLink {
  url: string;
  label: string;
}

export interface PdfFetchOutcome {
  kind: 'pdf';
  buffer: Buffer;
  finalUrl: string;
  fileName: string;
}

export interface HtmlFetchOutcome {
  kind: 'html';
  buffer: Buffer;
  finalUrl: string;
  fileName: string;
}

export interface PdfCandidatesOutcome {
  kind: 'candidates';
  pageUrl: string;
  candidates: DiscoveredPdfLink[];
  canViewAsHtml: boolean;
}

export type ResolvePdfResult = PdfFetchOutcome | HtmlFetchOutcome | PdfCandidatesOutcome;

const USER_AGENT =
  'Mozilla/5.0 (compatible; StudyVault-PDF-Fetcher/1.0; +https://studyvault.app)';

/**
 * Normalizes common Chrome viewer URLs and public academic/cloud share links
 * into direct downloadable PDF URLs (without bypassing auth or paywalls).
 */
export function normalizePdfInputUrl(rawInput: string): string {
  let cleaned = rawInput.trim();

  // Strip Chrome built-in PDF viewer / extension wrapper URLs
  // e.g. chrome-extension://mhjfbmdgcfjbbpaeojofohoefgiehjai/https://example.edu/notes.pdf
  const embeddedMatch = cleaned.match(/^(?:chrome-extension:\/\/[^/]+\/|view-source:)(https?:\/\/.+)$/i);
  if (embeddedMatch?.[1]) {
    cleaned = embeddedMatch[1];
  }

  let parsed: URL;
  try {
    parsed = new URL(cleaned);
  } catch {
    // Allow users to paste domain/path without scheme
    if (/^[\w.-]+\.[a-z]{2,}\//i.test(cleaned)) {
      cleaned = `https://${cleaned}`;
      parsed = new URL(cleaned);
    } else {
      return cleaned;
    }
  }

  const host = parsed.hostname.toLowerCase();

  // Google Drive share/view links -> direct public download link
  // https://drive.google.com/file/d/<ID>/view?...
  if (host === 'drive.google.com') {
    const fileMatch = parsed.pathname.match(/\/file\/d\/([a-zA-Z0-9_-]+)/);
    const idParam = parsed.searchParams.get('id');
    const fileId = fileMatch?.[1] || idParam;
    if (fileId) {
      return `https://drive.google.com/uc?export=download&id=${encodeURIComponent(fileId)}`;
    }
  }

  // arXiv abstract page -> direct PDF link
  if (host === 'arxiv.org' || host === 'www.arxiv.org') {
    const absMatch = parsed.pathname.match(/^\/abs\/([^?#]+)/);
    if (absMatch?.[1]) {
      const id = absMatch[1].replace(/\.pdf$/i, '');
      return `https://arxiv.org/pdf/${id}.pdf`;
    }
  }

  // Dropbox share link -> force direct download (?dl=1)
  if (host === 'www.dropbox.com' || host === 'dropbox.com') {
    parsed.searchParams.set('dl', '1');
    return parsed.toString();
  }

  // GitHub blob link to a PDF -> raw.githubusercontent.com
  if (host === 'github.com') {
    const blobMatch = parsed.pathname.match(/^\/([^/]+)\/([^/]+)\/blob\/(.+)$/);
    if (blobMatch) {
      const [, owner, repo, rest] = blobMatch;
      return `https://raw.githubusercontent.com/${owner}/${repo}/${rest}`;
    }
  }

  return parsed.toString();
}

function extractFilenameFromHeaders(
  headers: Headers,
  finalUrl: string,
  defaultExt: '.pdf' | '.html' = '.pdf'
): string {
  const disp = headers.get('content-disposition') ?? '';
  const utfMatch = disp.match(/filename\*=UTF-8''([^;]+)/i);
  if (utfMatch?.[1]) {
    try {
      return sanitizeFileName(decodeURIComponent(utfMatch[1].trim()), defaultExt);
    } catch {
      // fall through
    }
  }
  const simpleMatch = disp.match(/filename=["']?([^"';]+)["']?/i);
  if (simpleMatch?.[1]) {
    return sanitizeFileName(simpleMatch[1].trim(), defaultExt);
  }
  try {
    const parsed = new URL(finalUrl);
    const last = parsed.pathname.split('/').filter(Boolean).pop() ?? `document${defaultExt}`;
    const decoded = decodeURIComponent(last);
    return sanitizeFileName(decoded, defaultExt);
  } catch {
    return `document${defaultExt}`;
  }
}

async function readResponseWithLimit(res: Response, maxBytes: number): Promise<Buffer> {
  const declared = Number(res.headers.get('content-length') ?? 0);
  if (declared > maxBytes) {
    throw new Error('This PDF exceeds the 15 MB size limit.');
  }

  const reader = res.body?.getReader();
  if (!reader) {
    const ab = await res.arrayBuffer();
    const buf = Buffer.from(ab);
    if (buf.length > maxBytes) throw new Error('This PDF exceeds the 15 MB size limit.');
    return buf;
  }

  const chunks: Uint8Array[] = [];
  let total = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    if (value) {
      total += value.byteLength;
      if (total > maxBytes) {
        await reader.cancel();
        throw new Error('This PDF exceeds the 15 MB size limit.');
      }
      chunks.push(value);
    }
  }
  return Buffer.concat(chunks, total);
}

/**
 * Fetches a URL safely across up to 5 HTTPS/HTTP redirects,
 * re-validating every hop against SSRF / private IP rules.
 */
async function safeFetchFollowingRedirects(initialUrl: string, maxHops = 5): Promise<{
  res: Response;
  finalUrl: string;
}> {
  let currentUrl = initialUrl;

  for (let hop = 0; hop <= maxHops; hop++) {
    const check = validateExternalPdfUrl(currentUrl);
    if (!check.ok) {
      throw new Error(check.error);
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 18_000);
    let res: Response;
    try {
      res = await fetch(check.url.toString(), {
        method: 'GET',
        redirect: 'manual',
        signal: controller.signal,
        headers: {
          Accept: 'application/pdf, text/html;q=0.8, */*;q=0.5',
          'User-Agent': USER_AGENT,
        },
      });
    } catch (err) {
      if ((err as { name?: string })?.name === 'AbortError') {
        throw new Error('The link took too long to respond. Try downloading it directly in your browser and uploading it.');
      }
      throw new Error('Could not reach that link. Verify it is publicly accessible and try again.');
    } finally {
      clearTimeout(timer);
    }

    if (res.status >= 300 && res.status < 400) {
      const location = res.headers.get('location');
      if (!location) {
        throw new Error('The link returned an empty redirect.');
      }
      let resolvedNext: string;
      try {
        resolvedNext = new URL(location, check.url).toString();
      } catch {
        throw new Error('The link redirected to an invalid address.');
      }
      if (/accounts\.google\.com|\/login|\/signin|\/auth/i.test(resolvedNext)) {
        throw new Error(
          'This link redirects to a sign-in page. StudyVault cannot bypass logins—download the PDF in Chrome using your authorized account, then upload it here.'
        );
      }
      currentUrl = resolvedNext;
      continue;
    }

    return { res, finalUrl: check.url.toString() };
  }

  throw new Error('Too many redirects while following this link.');
}

/**
 * Extracts publicly linked PDF URLs from an HTML page (meta citation_pdf_url, embed, iframe, anchor).
 */
function discoverPdfLinksInHtml(html: string, baseUrl: string): DiscoveredPdfLink[] {
  const found = new Map<string, DiscoveredPdfLink>();

  const tryAdd = (rawHref: string, label: string) => {
    const trimmed = rawHref.trim().replace(/&amp;/g, '&');
    if (!trimmed || trimmed.startsWith('javascript:') || trimmed.startsWith('data:')) return;
    let abs: string;
    try {
      abs = new URL(trimmed, baseUrl).toString();
    } catch {
      return;
    }
    const check = validateExternalPdfUrl(abs);
    if (!check.ok) return;
    const cleanUrl = check.url.toString();
    if (!found.has(cleanUrl)) {
      found.set(cleanUrl, {
        url: cleanUrl,
        label: label.replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim().slice(0, 120) || cleanUrl.split('/').pop() || 'PDF Document',
      });
    }
  };

  // 1. Academic meta citation_pdf_url
  const metaMatches = html.matchAll(/<meta[^>]+name=["']citation_pdf_url["'][^>]+content=["']([^"']+)["'][^>]*>/gi);
  for (const m of metaMatches) {
    if (m[1]) tryAdd(m[1], 'Primary PDF (Citation)');
  }
  const metaMatchesRev = html.matchAll(/<meta[^>]+content=["']([^"']+)["'][^>]+name=["']citation_pdf_url["'][^>]*>/gi);
  for (const m of metaMatchesRev) {
    if (m[1]) tryAdd(m[1], 'Primary PDF (Citation)');
  }

  // 2. Embedded PDFs (<embed>, <iframe>, <object>)
  const embedMatches = html.matchAll(/<(?:embed|iframe|object)[^>]+(?:src|data)=["']([^"']*\.pdf[^"']*)["'][^>]*>/gi);
  for (const m of embedMatches) {
    if (m[1]) tryAdd(m[1], 'Embedded PDF');
  }

  // 3. Direct anchor links pointing to .pdf
  const anchorMatches = html.matchAll(/<a[^>]+href=["']([^"']*\.pdf(?:\?[^"']*)?)["'][^>]*>([\s\S]*?)<\/a>/gi);
  for (const m of anchorMatches) {
    if (m[1]) {
      tryAdd(m[1], m[2] || m[1].split('/').pop() || 'PDF Link');
    }
    if (found.size >= 12) break;
  }

  return Array.from(found.values());
}

function tryExtractEmbeddedDataPdf(html: string): Buffer | null {
  const match = html.match(/data:application\/pdf;base64,([A-Za-z0-9+/=\s]{64,})/i);
  if (!match?.[1]) return null;
  try {
    const cleaned = match[1].replace(/\s+/g, '');
    const decoded = Buffer.from(cleaned, 'base64');
    if (decoded.length <= MAX_PDF_SIZE_BYTES && hasPdfMagicBytes(decoded)) {
      return decoded;
    }
  } catch {
    // Ignore invalid data URI
  }
  return null;
}

/**
 * Resolves a pasted PDF/HTML/Chrome URL into either a verified PDF buffer,
 * a safe HTML document buffer, or discovered PDF link candidates.
 */
export async function resolveAndFetchPdf(
  rawUrl: string,
  allowHtmlDiscovery = true,
  preferHtml = false
): Promise<ResolvePdfResult> {
  const normalized = normalizePdfInputUrl(rawUrl);
  const { res, finalUrl } = await safeFetchFollowingRedirects(normalized);

  if (res.status === 401 || res.status === 403) {
    throw new Error(
      'Access denied by the source website (requires login or restricted permission). Download the file in Chrome using your authorized account and upload it to StudyVault.'
    );
  }
  if (!res.ok) {
    throw new Error(`The source server returned HTTP ${res.status}.`);
  }

  const contentType = (res.headers.get('content-type') ?? '').toLowerCase();
  const buffer = await readResponseWithLimit(res, MAX_PDF_SIZE_BYTES);

  // Case 1: Directly a valid PDF binary!
  if (hasPdfMagicBytes(buffer)) {
    return {
      kind: 'pdf',
      buffer,
      finalUrl,
      fileName: extractFilenameFromHeaders(res.headers, finalUrl, '.pdf'),
    };
  }

  // Case 2: HTML document / webpage
  const looksLikeHtml =
    contentType.includes('text/html') ||
    contentType.includes('application/xhtml+xml') ||
    isHtmlFileName(finalUrl) ||
    buffer.subarray(0, 400).toString('utf8').toLowerCase().includes('<html') ||
    buffer.subarray(0, 400).toString('utf8').toLowerCase().includes('<!doctype html');

  if (looksLikeHtml && isValidHtmlBuffer(buffer.subarray(0, Math.min(buffer.length, MAX_HTML_SIZE_BYTES)))) {
    const htmlBuffer =
      buffer.length > MAX_HTML_SIZE_BYTES ? buffer.subarray(0, MAX_HTML_SIZE_BYTES) : buffer;
    const html = htmlBuffer.subarray(0, Math.min(htmlBuffer.length, 600_000)).toString('utf8');

    // If caller explicitly asked to view the HTML document directly, return it
    if (preferHtml) {
      return {
        kind: 'html',
        buffer: htmlBuffer,
        finalUrl,
        fileName: extractFilenameFromHeaders(res.headers, finalUrl, '.html'),
      };
    }

    // Check for an embedded base64 PDF inside the HTML file
    const embeddedPdf = tryExtractEmbeddedDataPdf(html);
    if (embeddedPdf) {
      return {
        kind: 'pdf',
        buffer: embeddedPdf,
        finalUrl,
        fileName: extractFilenameFromHeaders(res.headers, finalUrl, '.pdf'),
      };
    }

    if (allowHtmlDiscovery) {
      const candidates = discoverPdfLinksInHtml(html, finalUrl);

      if (candidates.length === 1) {
        return resolveAndFetchPdf(candidates[0].url, false, false);
      }

      if (candidates.length > 1) {
        return {
          kind: 'candidates',
          pageUrl: finalUrl,
          candidates,
          canViewAsHtml: true,
        };
      }
    }

    // Fallback: return the HTML document itself so users can view & save .html format notes/docs!
    return {
      kind: 'html',
      buffer: htmlBuffer,
      finalUrl,
      fileName: extractFilenameFromHeaders(res.headers, finalUrl, '.html'),
    };
  }

  throw new Error(
    'That link did not return a valid PDF or HTML document.'
  );
}

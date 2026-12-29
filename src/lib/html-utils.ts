export const HTML_SANDBOX_CSP =
  "sandbox; default-src 'none'; style-src 'unsafe-inline'; img-src data: https:; font-src data: https:; media-src 'none'; script-src 'none'; object-src 'none'; form-action 'none'; base-uri 'none';";

export const HTML_META_CSP =
  "default-src 'none'; style-src 'unsafe-inline'; img-src data: https:; font-src data: https:; media-src 'none'; script-src 'none'; object-src 'none'; form-action 'none'; base-uri 'none';";

export const MAX_HTML_SIZE_BYTES = 10 * 1024 * 1024; // 10 MB

export function isHtmlFileName(name: string): boolean {
  const lower = (name || '').trim().toLowerCase();
  return lower.endsWith('.html') || lower.endsWith('.htm');
}

export function isHtmlMimeType(mimeType?: string | null): boolean {
  if (!mimeType) return false;
  const lower = mimeType.toLowerCase().split(';')[0]?.trim() ?? '';
  return lower === 'text/html' || lower === 'application/xhtml+xml';
}

export function isHtmlDocument(doc: { mimeType?: string | null; fileName?: string | null }): boolean {
  return isHtmlMimeType(doc.mimeType) || isHtmlFileName(doc.fileName ?? '');
}

/**
 * Validates that a buffer contains UTF-8 HTML/text markup and is not a binary/executable file.
 */
export function isValidHtmlBuffer(buffer: Buffer): boolean {
  if (buffer.length === 0 || buffer.length > MAX_HTML_SIZE_BYTES) return false;

  // Reject binary executables / common non-HTML magic bytes
  if (buffer.length >= 4) {
    // PE/MZ executable
    if (buffer[0] === 0x4d && buffer[1] === 0x5a) return false;
    // ELF binary
    if (buffer[0] === 0x7f && buffer[1] === 0x45 && buffer[2] === 0x4c && buffer[3] === 0x46) return false;
    // PNG
    if (buffer[0] === 0x89 && buffer[1] === 0x50 && buffer[2] === 0x4e && buffer[3] === 0x47) return false;
    // ZIP/DOCX/JAR
    if (buffer[0] === 0x50 && buffer[1] === 0x4b && buffer[2] === 0x03 && buffer[3] === 0x04) return false;
    // PDF (should be handled as PDF, not HTML)
    if (buffer[0] === 0x25 && buffer[1] === 0x50 && buffer[2] === 0x44 && buffer[3] === 0x46) return false;
  }

  // Reject null bytes inside sample prefix (binary indicator)
  const sampleLen = Math.min(buffer.length, 8192);
  for (let i = 0; i < sampleLen; i++) {
    if (buffer[i] === 0x00) return false;
  }

  const head = buffer.subarray(0, sampleLen).toString('utf8').trimStart().toLowerCase();
  if (!head) return false;

  // Accept documents containing common HTML/XHTML structural markers
  return (
    head.includes('<!doctype html') ||
    head.includes('<html') ||
    head.includes('<head') ||
    head.includes('<body') ||
    head.includes('<article') ||
    head.includes('<main') ||
    head.includes('<div') ||
    head.includes('<section') ||
    head.includes('<table') ||
    head.includes('<h1') ||
    head.includes('<h2') ||
    head.includes('<p') ||
    head.includes('<style')
  );
}

function decodeHtmlEntities(input: string): string {
  return input
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/&nbsp;/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export interface HtmlOutlineItem {
  id: string;
  level: number;
  text: string;
}

export interface HtmlMetadata {
  title: string;
  author: string;
  pageCount: number;
  wordCount: number;
  readingMinutes: number;
  excerpt: string;
  headings: HtmlOutlineItem[];
}

/**
 * Detects when an uploaded/saved .html file is actually a browser cookie-check
 * or redirect interstitial page rather than real study notes.
 */
export function isBrowserWrapperHtml(rawHtml: string): boolean {
  if (!rawHtml) return false;
  const sample = rawHtml.slice(0, 20_000).toLowerCase();
  return (
    sample.includes('__secure-aistudio_auth_flow_may_set_cookies') ||
    (sample.includes('<title>cookie check</title>') &&
      sample.includes('action required to load your app')) ||
    (sample.includes('authflowtestcookieisset') && sample.includes('requeststorageaccess'))
  );
}

/**
 * Strips stacked document extensions such as ".pdf.html", ".html", ".htm", or ".pdf"
 * and formats a clean human-readable default title.
 */
export function stripDocumentExtensions(fileName: string): string {
  return (fileName || '')
    .trim()
    .replace(/(\.(pdf|html?|xhtml))+$/i, '')
    .replace(/[_-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * Extracts safe metadata (<title>, author meta, estimated page count, word count,
 * reading time, excerpt, and section headings) from an HTML string or buffer
 * without executing any markup.
 */
export function extractHtmlMetadataFromText(rawHtml: string): HtmlMetadata {
  const html = rawHtml.slice(0, 2_000_000);

  const titleMatch = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
  const h1Match = html.match(/<h1[^>]*>([\s\S]*?)<\/h1>/i);
  const rawTitle = titleMatch?.[1] ?? h1Match?.[1] ?? '';
  const title = decodeHtmlEntities(rawTitle.replace(/<[^>]+>/g, ' ')).slice(0, 180);

  const authorMatch =
    html.match(/<meta[^>]+name=["']author["'][^>]+content=["']([^"']+)["'][^>]*>/i) ??
    html.match(/<meta[^>]+content=["']([^"']+)["'][^>]+name=["']author["'][^>]*>/i);
  const author = decodeHtmlEntities(authorMatch?.[1] ?? '').slice(0, 120);

  const headings: HtmlOutlineItem[] = [];
  const headingRegex = /<(h[1-3])\b[^>]*>([\s\S]*?)<\/\1>/gi;
  let hMatch: RegExpExecArray | null;
  let headingIdx = 0;
  while ((hMatch = headingRegex.exec(html)) !== null && headings.length < 40) {
    const level = Number(hMatch[1]?.[1] ?? 2);
    const text = decodeHtmlEntities((hMatch[2] ?? '').replace(/<[^>]+>/g, ' ')).slice(0, 110);
    if (text) {
      headings.push({ id: `sv-sec-${headingIdx}`, level, text });
      headingIdx += 1;
    }
  }

  // Strip scripts/styles/head before counting words & creating snippet
  const bodyCandidate = html.match(/<body\b[^>]*>([\s\S]*?)<\/body>/i)?.[1] ?? html;
  const stripped = bodyCandidate
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<[^>]+>/g, ' ');
  const normalizedText = decodeHtmlEntities(stripped);
  const wordCount = normalizedText ? normalizedText.split(/\s+/).length : 0;
  const pageCount = Math.max(1, Math.min(2000, Math.ceil(wordCount / 350)));
  const readingMinutes = Math.max(1, Math.ceil(wordCount / 220));
  const excerpt = normalizedText.slice(0, 220);

  return { title, author, pageCount, wordCount, readingMinutes, excerpt, headings };
}

export function extractHtmlMetadata(buffer: Buffer): HtmlMetadata {
  const html = buffer.subarray(0, Math.min(buffer.length, 2_000_000)).toString('utf8');
  return extractHtmlMetadataFromText(html);
}

/**
 * Counts and highlights plain-text matches strictly inside HTML text nodes
 * outside tags, <style>, and <head>. Always called on already-sanitized markup
 * intended for a strictly sandboxed iframe (sandbox="").
 */
function highlightSearchInHtml(html: string, rawQuery: string): { html: string; count: number } {
  const query = rawQuery.trim();
  if (!query || query.length < 2) {
    return { html, count: 0 };
  }
  const regex = new RegExp(`(${escapeRegExp(query)})`, 'gi');
  let count = 0;

  // Split by HTML tags so we never modify attribute values or tag names
  const parts = html.split(/(<[^>]+>)/g);
  let inStyleOrHead = false;

  const updated = parts.map((part) => {
    if (part.startsWith('<')) {
      const lower = part.toLowerCase();
      if (/^<(style|head|title|script)\b/.test(lower)) inStyleOrHead = true;
      else if (/^<\/(style|head|title|script)\b/.test(lower)) inStyleOrHead = false;
      return part;
    }
    if (inStyleOrHead || !part) return part;
    return part.replace(regex, (match) => {
      count += 1;
      const isFirst = count === 1;
      return `<mark data-sv-match="${count}"${isFirst ? ' data-sv-first="1"' : ''}>${match}</mark>`;
    });
  });

  return { html: updated.join(''), count };
}

export interface SandboxedHtmlOptions {
  forceLightPaper?: boolean;
  fontSizePx?: number;
  searchQuery?: string;
}

/**
 * Prepares untrusted HTML for display inside a strictly sandboxed iframe srcDoc
 * (sandbox="") by removing <script>, inline event handlers, and dangerous tags,
 * injecting heading IDs for TOC navigation, optional plain-text search highlights,
 * reading font sizing, and prepending a restrictive CSP meta tag.
 */
export function prepareSandboxedHtmlDocWithMeta(
  rawHtml: string,
  options: SandboxedHtmlOptions = {}
): { srcDoc: string; matchCount: number } {
  const { forceLightPaper = true, fontSizePx = 16, searchQuery = '' } = options;
  const safeFontSize = Math.min(24, Math.max(12, Math.round(fontSizePx)));

  // Strip executable / active elements as defense-in-depth alongside iframe sandbox=""
  let cleaned = rawHtml
    .replace(/<script\b[\s\S]*?<\/script\s*>/gi, '')
    .replace(/<script\b[^>]*\/?>/gi, '')
    .replace(/<noscript\b[\s\S]*?<\/noscript\s*>/gi, '')
    .replace(/<(iframe|frame|frameset|object|embed|applet|base|form)\b[\s\S]*?<\/\1\s*>/gi, '')
    .replace(/<(iframe|frame|frameset|object|embed|applet|base|form|meta[^>]+http-equiv=["']?refresh["']?)\b[^>]*\/?>/gi, '')
    .replace(/\s+on[a-z]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, '')
    .replace(/(href|src|action|xlink:href)\s*=\s*(["'])\s*(?:javascript|vbscript):[^"']*\2/gi, '$1=$2#$2')
    .replace(/(href|src|action|xlink:href)\s*=\s*(?:javascript|vbscript):[^\s>]+/gi, '$1="#"');

  // Add deterministic IDs to h1-h3 headings so the reader's Table of Contents works without scripts
  let headingIdx = 0;
  cleaned = cleaned.replace(/<(h[1-3])\b([^>]*)>([\s\S]*?)<\/\1>/gi, (full, tag: string, attrs: string, inner: string) => {
    const cleanText = decodeHtmlEntities(inner.replace(/<[^>]+>/g, ' '));
    if (!cleanText || headingIdx >= 40) return full;
    const id = `sv-sec-${headingIdx}`;
    headingIdx += 1;
    if (/\bid\s*=/i.test(attrs)) {
      const nextAttrs = attrs.replace(/\bid\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/i, `id="${id}"`);
      return `<${tag}${nextAttrs}>${inner}</${tag}>`;
    }
    return `<${tag} id="${id}"${attrs}>${inner}</${tag}>`;
  });

  // Safe highlight pass for in-note search
  const highlighted = highlightSearchInHtml(cleaned, searchQuery);
  cleaned = highlighted.html;

  const metaCsp = `<meta http-equiv="Content-Security-Policy" content="${HTML_META_CSP}">`;
  const viewportMeta = `<meta name="viewport" content="width=device-width, initial-scale=1">`;
  const baseStyle = forceLightPaper
    ? `<style>html{scroll-behavior:smooth;}html,body{background:#ffffff;color:#1c1917;font-family:system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;font-size:${safeFontSize}px;line-height:1.7;margin:0;padding:20px 20px 48px;word-wrap:break-word;overflow-wrap:anywhere;}h1,h2,h3{scroll-margin-top:24px;line-height:1.3;}img,svg,table{max-width:100%;}pre,code{white-space:pre-wrap;word-break:break-word;}table{border-collapse:collapse;overflow-x:auto;display:block;max-width:100%;}th,td{border:1px solid #e4e0d8;padding:6px 10px;}a{color:#1e3a8a;}mark[data-sv-match]{background:#fde68a;color:#1c1917;border-radius:3px;padding:0 2px;}mark[data-sv-first="1"]{background:#f59e0b;color:#111110;font-weight:600;}</style>`
    : `<style>html{scroll-behavior:smooth;}html,body{background:#181817;color:#f5f5f4;font-family:system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;font-size:${safeFontSize}px;line-height:1.7;margin:0;padding:20px 20px 48px;word-wrap:break-word;overflow-wrap:anywhere;}h1,h2,h3{scroll-margin-top:24px;line-height:1.3;}img,svg,table{max-width:100%;}pre,code{white-space:pre-wrap;word-break:break-word;}table{border-collapse:collapse;overflow-x:auto;display:block;max-width:100%;}th,td{border:1px solid #3f3d39;padding:6px 10px;}a{color:#93c5fd;}mark[data-sv-match]{background:#854d0e;color:#fef3c7;border-radius:3px;padding:0 2px;}mark[data-sv-first="1"]{background:#eab308;color:#111110;font-weight:600;}</style>`;

  let srcDoc: string;
  if (/<head\b[^>]*>/i.test(cleaned)) {
    srcDoc = cleaned.replace(/<head\b[^>]*>/i, (match) => `${match}${viewportMeta}${metaCsp}${baseStyle}`);
  } else if (/<html\b[^>]*>/i.test(cleaned)) {
    srcDoc = cleaned.replace(/<html\b[^>]*>/i, (match) => `${match}<head>${viewportMeta}${metaCsp}${baseStyle}</head>`);
  } else {
    srcDoc = `<!DOCTYPE html><html><head><meta charset="utf-8">${viewportMeta}${metaCsp}${baseStyle}</head><body>${cleaned}</body></html>`;
  }

  return { srcDoc, matchCount: highlighted.count };
}

export function prepareSandboxedHtmlDoc(rawHtml: string, forceLightPaper = true): string {
  return prepareSandboxedHtmlDocWithMeta(rawHtml, { forceLightPaper }).srcDoc;
}

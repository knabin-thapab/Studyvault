'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { AnimatePresence, motion } from 'motion/react';
import {
  AlertCircle,
  Code2,
  Download,
  FileCode,
  ListTree,
  Loader2,
  Maximize2,
  Minimize2,
  Moon,
  Search,
  ShieldCheck,
  Sun,
  Upload,
  X,
} from 'lucide-react';
import { Button } from '../ui/button';
import { Input } from '../ui/input';
import { authFetch } from '../../src/lib/firebase';
import { ViewerAiButton, ViewerAiDrawer } from './viewer-ai-drawer';
import {
  extractHtmlMetadataFromText,
  isBrowserWrapperHtml,
  prepareSandboxedHtmlDocWithMeta,
} from '../../src/lib/html-utils';

// Volatile in-memory session cache (never touches localStorage/IndexedDB -> 0 MB device storage).
// Makes reopening or switching between Library <-> Reader instantaneous.
const htmlMemoryCache = new Map<string, string>();
const MAX_CACHE_ENTRIES = 16;

function cacheKeyFromUrl(url: string): string {
  // Key by pathname so rotating ?sig= tokens still hit the warm cache for the same doc
  try {
    const u = new URL(url, 'http://local');
    if (u.pathname.includes('/api/documents/') && u.pathname.endsWith('/file')) {
      return u.pathname;
    }
    return url;
  } catch {
    return url;
  }
}

function setMemoryCache(key: string, html: string) {
  if (html.length > 2_500_000) return; // skip huge files in RAM
  if (htmlMemoryCache.has(key)) {
    htmlMemoryCache.delete(key);
  } else if (htmlMemoryCache.size >= MAX_CACHE_ENTRIES) {
    const oldest = htmlMemoryCache.keys().next().value;
    if (oldest) htmlMemoryCache.delete(oldest);
  }
  htmlMemoryCache.set(key, html);
}

interface HtmlViewerProps {
  documentId?: number;
  previewUrl: string;
  downloadUrl?: string | null;
  title: string;
  fileName: string;
  isAuthenticated?: boolean;
  shareToken?: string;
  onDownload?: () => void;
}

export function HtmlViewer({
  documentId,
  previewUrl,
  downloadUrl,
  title,
  fileName,
  isAuthenticated = false,
  shareToken = '',
  onDownload,
}: HtmlViewerProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const key = cacheKeyFromUrl(previewUrl);
  const cachedInitial = htmlMemoryCache.get(key) ?? '';

  const [rawHtml, setRawHtml] = useState<string>(cachedInitial);
  const [loading, setLoading] = useState<boolean>(!cachedInitial);
  const [error, setError] = useState<string | null>(null);
  const [retryCount, setRetryCount] = useState(0);

  const [fontSizePx, setFontSizePx] = useState(16);
  const [wideMode, setWideMode] = useState(false);
  const [lightPaper, setLightPaper] = useState(true);
  const [showSource, setShowSource] = useState(false);
  const [showSearch, setShowSearch] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [showToc, setShowToc] = useState(false);
  const [showAiDrawer, setShowAiDrawer] = useState(false);
  const [hasSavedAiSummary, setHasSavedAiSummary] = useState(false);
  const [nativeFullscreen, setNativeFullscreen] = useState(false);
  const [cssFullscreen, setCssFullscreen] = useState(false);
  const [activeAnchor, setActiveAnchor] = useState<string>('');
  const [dismissWrapperNotice, setDismissWrapperNotice] = useState(false);
  const isFullscreen = nativeFullscreen || cssFullscreen;

  useEffect(() => {
    const timer = setTimeout(() => setDebouncedSearch(searchQuery.trim()), 180);
    return () => clearTimeout(timer);
  }, [searchQuery]);

  // Check if a saved AI summary exists in PostgreSQL for this document
  useEffect(() => {
    if (!documentId) return;
    let active = true;
    async function checkSavedSummary() {
      try {
        const qs = shareToken ? `?token=${encodeURIComponent(shareToken)}` : '';
        const url = `/api/documents/${documentId}/summary${qs}`;
        const res = isAuthenticated
          ? await authFetch(url, { cache: 'no-store' })
          : await fetch(url, { cache: 'no-store' });
        if (!res.ok || !active) return;
        const data = (await res.json()) as {
          summaries?: { en?: unknown; ne?: unknown };
        };
        if (active) {
          setHasSavedAiSummary(Boolean(data.summaries?.en || data.summaries?.ne));
        }
      } catch {
        // Non-fatal: AI drawer will retry when opened
      }
    }
    void checkSavedSummary();
    return () => {
      active = false;
    };
  }, [documentId, isAuthenticated, shareToken]);

  useEffect(() => {
    if (!cssFullscreen) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const onEsc = (e: KeyboardEvent) => {
      if (showAiDrawer) return;
      if (e.key === 'Escape') setCssFullscreen(false);
    };
    window.addEventListener('keydown', onEsc);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', onEsc);
    };
  }, [cssFullscreen, showAiDrawer]);

  useEffect(() => {
    let active = true;
    const warm = retryCount === 0 ? htmlMemoryCache.get(key) : undefined;
    if (warm) {
      queueMicrotask(() => {
        if (!active) return;
        setRawHtml(warm);
        setLoading(false);
        setError(null);
      });
      return () => {
        active = false;
      };
    }

    const load = async () => {
      setLoading(true);
      setError(null);
      try {
        let targetUrl = previewUrl;
        if (shareToken && !targetUrl.includes('token=')) {
          targetUrl += `${targetUrl.includes('?') ? '&' : '?'}token=${encodeURIComponent(shareToken)}`;
        }
        const fetchOpts: RequestInit = {
          credentials: 'same-origin',
        };

        // Fast path: signed previewUrl doesn't wait for Firebase ID token refresh.
        let res = await fetch(targetUrl, fetchOpts);

        // Auth fallback: if ephemeral signature expired/rotated and user is signed in, retry with Bearer token.
        if ((res.status === 401 || res.status === 403) && isAuthenticated) {
          res = await authFetch(targetUrl, { ...fetchOpts, cache: 'no-store' }, false);
        }

        if (!res.ok) {
          let serverMsg = '';
          const ct = res.headers.get('content-type') ?? '';
          if (ct.includes('application/json')) {
            try {
              const json = (await res.json()) as { error?: string };
              serverMsg = json.error ?? '';
            } catch {
              // ignore JSON parse failure
            }
          }
          throw new Error(
            serverMsg ||
              (res.status === 403
                ? 'Access denied or sharing link expired.'
                : res.status === 404
                ? 'Document file was not found in cloud storage.'
                : `Unable to load this HTML document (HTTP ${res.status}).`)
          );
        }

        const text = await res.text();
        setMemoryCache(key, text);
        if (active) {
          setRawHtml(text);
          setLoading(false);
        }
      } catch (err: unknown) {
        if (!active) return;
        setError(
          err instanceof Error
            ? err.message
            : 'Unable to render this HTML document. Try downloading it instead.'
        );
        setLoading(false);
      }
    };
    void load();
    return () => {
      active = false;
    };
  }, [isAuthenticated, key, previewUrl, retryCount, shareToken]);

  useEffect(() => {
    const onFsChange = () => setNativeFullscreen(Boolean(document.fullscreenElement));
    document.addEventListener('fullscreenchange', onFsChange);
    return () => document.removeEventListener('fullscreenchange', onFsChange);
  }, []);

  const isCookieCheckWrapper = useMemo(
    () => (rawHtml ? isBrowserWrapperHtml(rawHtml) : false),
    [rawHtml]
  );

  const meta = useMemo(
    () => (rawHtml ? extractHtmlMetadataFromText(rawHtml) : null),
    [rawHtml]
  );

  const { srcDoc: sandboxedSrcDoc, matchCount } = useMemo(() => {
    if (!rawHtml) return { srcDoc: '', matchCount: 0 };
    return prepareSandboxedHtmlDocWithMeta(rawHtml, {
      forceLightPaper: lightPaper,
      fontSizePx,
      searchQuery: debouncedSearch,
    });
  }, [debouncedSearch, fontSizePx, lightPaper, rawHtml]);

  const handleJumpToHeading = (headingId: string, headingText: string) => {
    setActiveAnchor(headingId);
    setShowSource(false);
    setShowSearch(true);
    setSearchQuery(headingText.slice(0, 60));
    setDebouncedSearch(headingText.slice(0, 60));
    setShowToc(false);
  };

  const toggleFullscreen = async () => {
    if (cssFullscreen) {
      setCssFullscreen(false);
      return;
    }
    if (document.fullscreenElement) {
      try {
        await document.exitFullscreen();
      } catch {
        // Ignore
      }
      return;
    }
    const el = containerRef.current;
    if (el && typeof el.requestFullscreen === 'function') {
      try {
        await el.requestFullscreen();
        return;
      } catch {
        // Fallback to CSS 100dvh fullscreen (common on Android Chrome & iframes)
      }
    }
    setCssFullscreen(true);
  };

  return (
    <motion.div
      ref={containerRef}
      layout
      transition={{ duration: 0.24, ease: [0.22, 1, 0.36, 1] }}
      className={`flex flex-col overflow-hidden border border-[#E4E0D8] bg-[#EAE7E0] dark:border-[#2E2D2A] dark:bg-[#0D0D0C] ${
        cssFullscreen
          ? 'fixed inset-0 z-[100] h-[100dvh] w-screen rounded-none border-0'
          : nativeFullscreen
          ? 'h-screen w-screen rounded-none border-0'
          : 'rounded-lg'
      }`}
    >
      {/* Toolbar */}
      <motion.div
        layout
        transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}
        className="flex flex-wrap items-center justify-between gap-1.5 sm:gap-2 border-b border-[#E4E0D8] bg-white px-2.5 sm:px-3 py-1.5 sm:py-2 dark:border-[#2E2D2A] dark:bg-[#181817]"
      >
        <div className="flex items-center gap-1.5 sm:gap-2 min-w-0 text-xs text-[#57534E] dark:text-[#A8A29E]">
          <FileCode className="h-4 w-4 text-[#1E3A8A] dark:text-[#60A5FA] shrink-0" />
          <span className="font-mono font-medium text-[#1C1917] dark:text-[#F5F5F4] truncate max-w-[120px] sm:max-w-[220px]">
            {fileName}
          </span>
          {meta && meta.wordCount > 0 && (
            <span className="hidden sm:inline font-mono tabular-nums text-[11px] text-[#78716C] shrink-0">
              {meta.readingMinutes} min read
            </span>
          )}
          <span className="hidden lg:inline-flex items-center gap-1 text-[11px] text-[#15803D] dark:text-[#86EFAC] shrink-0">
            <ShieldCheck className="h-3.5 w-3.5" />
            Sandboxed
          </span>
        </div>

        <div className="flex items-center gap-0.5 sm:gap-1 flex-wrap">
          {documentId && (
            <ViewerAiButton
              hasSaved={hasSavedAiSummary}
              active={showAiDrawer}
              compact
              onClick={() => setShowAiDrawer(true)}
            />
          )}

          {!showSource && (
            <motion.button
              type="button"
              whileTap={{ scale: 0.92 }}
              onClick={() => setShowSearch((v) => !v)}
              aria-label="Find in note"
              title="Find in note"
              className={`h-9 px-2 inline-flex items-center gap-1 rounded-md text-xs font-medium transition-colors ${
                showSearch
                  ? 'bg-[#F2F0EB] text-[#1E3A8A] dark:bg-[#222220] dark:text-[#60A5FA]'
                  : 'hover:bg-[#F2F0EB] dark:hover:bg-[#222220]'
              }`}
            >
              <Search className="h-4 w-4" />
              <span className="hidden sm:inline">Find</span>
            </motion.button>
          )}

          {meta && meta.headings.length > 0 && (
            <motion.button
              type="button"
              whileTap={{ scale: 0.92 }}
              onClick={() => setShowToc((v) => !v)}
              aria-label="Toggle table of contents"
              title="Sections"
              className={`h-9 px-2 inline-flex items-center gap-1 rounded-md text-xs font-medium transition-colors ${
                showToc
                  ? 'bg-[#F2F0EB] text-[#1E3A8A] dark:bg-[#222220] dark:text-[#60A5FA]'
                  : 'hover:bg-[#F2F0EB] dark:hover:bg-[#222220]'
              }`}
            >
              <ListTree className="h-4 w-4" />
              <span className="hidden sm:inline">Outline</span>
            </motion.button>
          )}

          <motion.button
            type="button"
            whileTap={{ scale: 0.92 }}
            onClick={() => setShowSource((v) => !v)}
            aria-label={showSource ? 'Switch to rendered view' : 'View HTML source'}
            title={showSource ? 'Rendered view' : 'View source'}
            className={`h-9 px-2 inline-flex items-center gap-1 rounded-md text-xs font-medium transition-colors ${
              showSource
                ? 'bg-[#F2F0EB] text-[#1E3A8A] dark:bg-[#222220] dark:text-[#60A5FA]'
                : 'hover:bg-[#F2F0EB] dark:hover:bg-[#222220]'
            }`}
          >
            <Code2 className="h-4 w-4" />
            <span className="hidden sm:inline">{showSource ? 'Preview' : 'Source'}</span>
          </motion.button>

          {!showSource && (
            <>
              <motion.button
                type="button"
                whileTap={{ scale: 0.88 }}
                onClick={() => setFontSizePx((s) => Math.max(12, s - 1))}
                aria-label="Decrease font size"
                title="Smaller text"
                className="h-9 px-2 inline-flex items-center justify-center rounded-md text-xs font-semibold hover:bg-[#F2F0EB] dark:hover:bg-[#222220]"
              >
                A-
              </motion.button>
              <div className="hidden sm:flex w-10 h-6 items-center justify-center overflow-hidden">
                <AnimatePresence mode="popLayout" initial={false}>
                  <motion.span
                    key={fontSizePx}
                    initial={{ opacity: 0, y: 6 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, y: -6 }}
                    transition={{ duration: 0.14 }}
                    className="text-[11px] font-mono tabular-nums text-[#57534E] dark:text-[#A8A29E]"
                  >
                    {fontSizePx}px
                  </motion.span>
                </AnimatePresence>
              </div>
              <motion.button
                type="button"
                whileTap={{ scale: 0.88 }}
                onClick={() => setFontSizePx((s) => Math.min(24, s + 1))}
                aria-label="Increase font size"
                title="Larger text"
                className="h-9 px-2 inline-flex items-center justify-center rounded-md text-xs font-semibold hover:bg-[#F2F0EB] dark:hover:bg-[#222220]"
              >
                A+
              </motion.button>
              <motion.button
                type="button"
                whileTap={{ scale: 0.94 }}
                onClick={() => setWideMode((v) => !v)}
                className="hidden md:inline-flex h-9 px-2.5 items-center rounded-md text-xs font-medium hover:bg-[#F2F0EB] dark:hover:bg-[#222220]"
                title="Toggle page width"
              >
                {wideMode ? 'Reading' : 'Wide'}
              </motion.button>
              <motion.button
                type="button"
                whileTap={{ scale: 0.9 }}
                onClick={() => setLightPaper((v) => !v)}
                aria-label="Toggle paper theme"
                title={lightPaper ? 'Dark paper' : 'Light paper'}
                className="h-9 w-9 inline-flex items-center justify-center rounded-md hover:bg-[#F2F0EB] dark:hover:bg-[#222220]"
              >
                <AnimatePresence mode="wait" initial={false}>
                  <motion.span
                    key={lightPaper ? 'moon' : 'sun'}
                    initial={{ opacity: 0, rotate: -25, scale: 0.8 }}
                    animate={{ opacity: 1, rotate: 0, scale: 1 }}
                    exit={{ opacity: 0, rotate: 25, scale: 0.8 }}
                    transition={{ duration: 0.16 }}
                    className="inline-flex"
                  >
                    {lightPaper ? <Moon className="h-4 w-4" /> : <Sun className="h-4 w-4" />}
                  </motion.span>
                </AnimatePresence>
              </motion.button>
            </>
          )}

          <motion.button
            type="button"
            whileTap={{ scale: 0.9 }}
            onClick={toggleFullscreen}
            aria-label={isFullscreen ? 'Exit fullscreen' : 'Enter fullscreen'}
            className="h-9 w-9 inline-flex items-center justify-center rounded-md hover:bg-[#F2F0EB] dark:hover:bg-[#222220]"
          >
            <AnimatePresence mode="wait" initial={false}>
              <motion.span
                key={isFullscreen ? 'min' : 'max'}
                initial={{ opacity: 0, scale: 0.78 }}
                animate={{ opacity: 1, scale: 1 }}
                exit={{ opacity: 0, scale: 0.78 }}
                transition={{ duration: 0.16 }}
                className="inline-flex"
              >
                {isFullscreen ? <Minimize2 className="h-4 w-4" /> : <Maximize2 className="h-4 w-4" />}
              </motion.span>
            </AnimatePresence>
          </motion.button>

          {downloadUrl && (
            <Button asChild size="sm" className="ml-0.5" onClick={onDownload}>
              <a href={downloadUrl} download={fileName}>
                <Download className="h-4 w-4" />
                <span className="hidden sm:inline">Download</span>
              </a>
            </Button>
          )}
        </div>
      </motion.div>

      {/* Find inside note bar */}
      <AnimatePresence initial={false}>
        {showSearch && !showSource && (
          <motion.div
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: 'auto', opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
            className="overflow-hidden border-b border-[#E4E0D8] bg-[#FAF9F6] dark:border-[#2E2D2A] dark:bg-[#141413]"
          >
            <div className="flex flex-wrap items-center gap-2 px-3 py-2">
              <div className="relative flex-1 min-w-[180px] max-w-md">
                <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#78716C]" />
                <Input
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Find word or phrase inside this note…"
                  aria-label="Find inside note"
                  autoFocus
                  className="h-8 pl-8 pr-8 text-xs bg-white dark:bg-[#181817]"
                />
                {searchQuery && (
                  <button
                    type="button"
                    onClick={() => {
                      setSearchQuery('');
                      setDebouncedSearch('');
                    }}
                    aria-label="Clear search"
                    className="absolute right-2 top-1/2 -translate-y-1/2 text-[#78716C] hover:text-[#1C1917] dark:hover:text-[#F5F5F4]"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>
              {debouncedSearch.length >= 2 && (
                <span className="text-xs font-mono tabular-nums text-[#57534E] dark:text-[#A8A29E]">
                  {matchCount === 0
                    ? 'No matches'
                    : `${matchCount} ${matchCount === 1 ? 'match' : 'matches'} highlighted`}
                </span>
              )}
              <button
                type="button"
                onClick={() => {
                  setShowSearch(false);
                  setSearchQuery('');
                  setDebouncedSearch('');
                }}
                className="ml-auto text-xs text-[#66615B] hover:text-[#1C1917] dark:text-[#A8A29E] dark:hover:text-[#F5F5F4]"
              >
                Done
              </button>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Outline Drawer */}
      <AnimatePresence initial={false}>
        {showToc && meta && meta.headings.length > 0 && (
          <motion.div
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: 'auto', opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
            className="overflow-hidden border-b border-[#E4E0D8] bg-[#FAF9F6] dark:border-[#2E2D2A] dark:bg-[#141413]"
          >
            <div className="px-4 py-3 max-h-56 overflow-y-auto">
              <div className="flex items-center justify-between mb-2">
                <p className="text-xs font-medium text-[#1C1917] dark:text-[#F5F5F4]">
                  Document outline ({meta.headings.length}) — tap to highlight
                </p>
                <button
                  type="button"
                  onClick={() => setShowToc(false)}
                  aria-label="Close outline"
                  className="text-[#78716C] hover:text-[#1C1917] dark:hover:text-[#F5F5F4]"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
              <ul className="space-y-1">
                {meta.headings.map((h) => (
                  <li key={h.id}>
                    <button
                      type="button"
                      onClick={() => handleJumpToHeading(h.id, h.text)}
                      style={{ paddingLeft: `${(h.level - 1) * 12}px` }}
                      className={`w-full text-left text-xs py-1 pr-2 rounded hover:bg-[#EAE7E0] dark:hover:bg-[#222220] truncate ${
                        activeAnchor === h.id
                          ? 'font-medium text-[#1E3A8A] dark:text-[#60A5FA]'
                          : 'text-[#44403C] dark:text-[#D6D3D1]'
                      }`}
                    >
                      {h.text}
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Dismissible wrapper notice */}
      <AnimatePresence initial={false}>
        {!loading && !error && isCookieCheckWrapper && !dismissWrapperNotice && (
          <motion.div
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: 'auto', opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            transition={{ duration: 0.2 }}
            className="overflow-hidden border-b border-[#FDE68A] bg-[#FFFBEB] dark:border-[#78350F] dark:bg-[#451A03]/40"
          >
            <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5 text-xs text-[#92400E] dark:text-[#FDE68A]">
              <div className="flex items-start gap-2 min-w-0 flex-1">
                <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
                <p className="leading-snug">
                  This file doesn&apos;t contain your study notes — Chrome saved a &ldquo;Cookie check&rdquo; page instead.
                </p>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <Link
                  href="/upload"
                  className="inline-flex items-center gap-1 rounded-md border border-[#F59E0B]/50 bg-white/80 px-2.5 py-1 text-[11px] font-medium text-[#92400E] hover:bg-white dark:bg-[#451A03] dark:text-[#FDE68A]"
                >
                  <Upload className="h-3 w-3" />
                  Upload real file
                </Link>
                <button
                  type="button"
                  onClick={() => setDismissWrapperNotice(true)}
                  aria-label="Dismiss notice"
                  className="p-1 rounded hover:bg-black/5 dark:hover:bg-white/10"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Viewport */}
      <div
        className={`flex flex-1 flex-col items-center overflow-auto [-webkit-overflow-scrolling:touch] ${
          isFullscreen
            ? 'p-1.5 sm:p-4 min-h-0'
            : 'p-1.5 sm:p-5 min-h-[65dvh] sm:min-h-[620px]'
        }`}
      >
        <AnimatePresence mode="wait">
          {loading ? (
            <motion.div
              key="loading"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.16 }}
              className="flex flex-col items-center justify-center gap-3 py-24 text-[#57534E] dark:text-[#A8A29E]"
            >
              <Loader2 className="h-6 w-6 animate-spin" />
              <p className="text-sm">Opening note…</p>
            </motion.div>
          ) : error ? (
            <motion.div
              key="error"
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.2 }}
              className="flex max-w-md flex-col items-center justify-center gap-3 rounded-lg border border-[#E4E0D8] bg-white p-8 text-center dark:border-[#2E2D2A] dark:bg-[#181817] my-12"
            >
              <AlertCircle className="h-8 w-8 text-[#B91C1C]" />
              <h3 className="font-medium text-[#1C1917] dark:text-[#F5F5F4]">
                Preview unavailable
              </h3>
              <p className="text-sm text-[#66615B] dark:text-[#A8A29E]">{error}</p>
              <div className="flex flex-wrap items-center justify-center gap-2 mt-2">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => setRetryCount((c) => c + 1)}
                >
                  Retry
                </Button>
                {downloadUrl && (
                  <Button asChild size="sm">
                    <a href={downloadUrl} download={fileName}>
                      <Download className="h-4 w-4" />
                      Download HTML
                    </a>
                  </Button>
                )}
              </div>
            </motion.div>
          ) : showSource ? (
            <motion.div
              key="source"
              initial={{ opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -6 }}
              transition={{ duration: 0.18 }}
              className="w-full max-w-5xl rounded-lg border border-[#E4E0D8] bg-white p-4 sm:p-6 dark:border-[#2E2D2A] dark:bg-[#181817] overflow-auto"
            >
              <pre className="text-xs font-mono leading-relaxed text-[#1C1917] dark:text-[#E7E5E4] whitespace-pre-wrap break-words">
                {rawHtml}
              </pre>
            </motion.div>
          ) : (
            <motion.div
              key="preview"
              layout
              initial={{ opacity: 0, scale: 0.985 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.985 }}
              transition={{ duration: 0.24, ease: [0.22, 1, 0.36, 1] }}
              className={`w-full rounded-md border border-[#D6D1C7] shadow-sm overflow-hidden dark:border-[#2E2D2A] ${
                wideMode || isFullscreen ? 'max-w-full' : 'max-w-4xl'
              } ${isFullscreen ? 'flex-1 flex flex-col' : ''} ${
                lightPaper ? 'bg-white' : 'bg-[#181817]'
              }`}
            >
              <iframe
                title={`Preview of ${title}`}
                sandbox=""
                referrerPolicy="no-referrer"
                srcDoc={sandboxedSrcDoc}
                className={`w-full border-0 block transition-all duration-200 ${
                  isFullscreen
                    ? 'flex-1 min-h-[75dvh] h-full'
                    : 'min-h-[72dvh] h-[72dvh] sm:h-[760px]'
                }`}
              />
            </motion.div>
          )}
        </AnimatePresence>
      </div>
      {/* AI Study Summary Drawer (Mobile Bottom Sheet / Desktop Right Drawer) */}
      {documentId && (
        <ViewerAiDrawer
          open={showAiDrawer}
          onClose={() => setShowAiDrawer(false)}
          documentId={documentId}
          documentTitle={title}
          shareToken={shareToken}
          isAuthenticated={isAuthenticated}
          isHtml={true}
          onHasSavedChange={setHasSavedAiSummary}
        />
      )}
    </motion.div>
  );
}

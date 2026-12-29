'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  AlertCircle,
  ChevronLeft,
  ChevronRight,
  Download,
  Highlighter,
  Loader2,
  Maximize2,
  MessageSquareText,
  Minimize2,
  MousePointer2,
  PanelLeft,
  RotateCw,
  ScrollText,
  Square,
  StickyNote,
  Trash2,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '../ui/button';
import { authFetch } from '../../src/lib/firebase';
import {
  ANNOTATION_COLORS,
  getColorMeta,
  PdfAnnotationLayer,
  type AnnotationColor,
  type AnnotationRect,
  type AnnotationTool,
  type PdfAnnotation,
  type TextOverlayItem,
} from './pdf-annotation-layer';

import { HtmlViewer } from './html-viewer';
import { isHtmlDocument } from '../../src/lib/html-utils';

interface PdfViewerProps {
  previewUrl: string;
  downloadUrl?: string | null;
  title: string;
  fileName: string;
  mimeType?: string;
  initialPage?: number;
  documentId?: number;
  shareToken?: string;
  isAuthenticated?: boolean;
  storageKey?: string;
  onPageChange?: (page: number) => void;
  onDownload?: () => void;
}

interface PdfViewportLike {
  width: number;
  height: number;
  transform: number[];
}

interface PdfTextContentItem {
  str?: string;
  transform?: number[];
  width?: number;
  height?: number;
}

interface PdfRenderTaskLike {
  promise: Promise<unknown>;
  cancel: () => void;
}

interface PdfPageLike {
  getViewport: (params: { scale: number; rotation?: number }) => PdfViewportLike;
  render: (params: {
    canvas: HTMLCanvasElement;
    canvasContext: CanvasRenderingContext2D;
    viewport: PdfViewportLike;
  }) => PdfRenderTaskLike;
  getTextContent: () => Promise<{ items: PdfTextContentItem[] }>;
}

interface PdfDocLike {
  numPages: number;
  getPage: (pageNumber: number) => Promise<PdfPageLike>;
}

function multiplyTransform(m1: number[], m2: number[]): number[] {
  return [
    m1[0] * m2[0] + m1[2] * m2[1],
    m1[1] * m2[0] + m1[3] * m2[1],
    m1[0] * m2[2] + m1[2] * m2[3],
    m1[1] * m2[2] + m1[3] * m2[3],
    m1[0] * m2[4] + m1[2] * m2[5] + m1[4],
    m1[1] * m2[4] + m1[3] * m2[5] + m1[5],
  ];
}

async function extractTextOverlay(
  page: PdfPageLike,
  baseViewport: PdfViewportLike
): Promise<TextOverlayItem[]> {
  try {
    const content = await page.getTextContent();
    const out: TextOverlayItem[] = [];
    const vpW = baseViewport.width || 1;
    const vpH = baseViewport.height || 1;
    for (const raw of content.items) {
      const str = raw.str ?? '';
      if (!str || !raw.transform || raw.transform.length < 6) continue;
      const tx = multiplyTransform(baseViewport.transform, raw.transform);
      const fontHeight = Math.max(4, Math.hypot(tx[2], tx[3]));
      const leftPx = tx[4];
      const topPx = tx[5] - fontHeight * 0.85;
      const widthPx = Math.max(fontHeight * 0.4, (raw.width ?? 0) * Math.hypot(baseViewport.transform[0], baseViewport.transform[1]));
      if (leftPx > vpW || topPx > vpH || leftPx + widthPx < 0 || topPx + fontHeight < 0) {
        continue;
      }
      out.push({
        str,
        leftPct: Math.max(0, Math.min(100, (leftPx / vpW) * 100)),
        topPct: Math.max(0, Math.min(100, (topPx / vpH) * 100)),
        widthPct: Math.max(0.4, Math.min(100, (widthPx / vpW) * 100)),
        heightPct: Math.max(0.8, Math.min(15, ((fontHeight * 1.15) / vpH) * 100)),
        fontSizePct: Math.max(0.5, Math.min(12, (fontHeight / vpW) * 100)),
      });
    }
    return out;
  } catch {
    return [];
  }
}

function ContinuousPageCanvas({
  pdfDoc,
  pageNumber,
  scale,
  rotation,
  containerWidth,
  tool,
  activeColor,
  annotations,
  activeAnnotationId,
  onSelectAnnotation,
  onCreateAnnotation,
  onUpdateAnnotation,
  onDeleteAnnotation,
  onVisible,
}: {
  pdfDoc: PdfDocLike;
  pageNumber: number;
  scale: number;
  rotation: number;
  containerWidth: number;
  tool: AnnotationTool;
  activeColor: AnnotationColor;
  annotations: PdfAnnotation[];
  activeAnnotationId: string | number | null;
  onSelectAnnotation: (id: string | number | null) => void;
  onCreateAnnotation: (payload: {
    type: 'highlight' | 'note';
    pageNumber: number;
    color: AnnotationColor;
    rects: AnnotationRect[];
    selectedText: string;
    noteText: string;
  }) => Promise<PdfAnnotation | null>;
  onUpdateAnnotation: (
    id: string | number,
    patch: { color?: AnnotationColor; noteText?: string }
  ) => Promise<void>;
  onDeleteAnnotation: (id: string | number) => Promise<void>;
  onVisible: (page: number) => void;
}) {
  const wrapperRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [textItems, setTextItems] = useState<TextOverlayItem[]>([]);

  useEffect(() => {
    const el = wrapperRef.current;
    if (!el) return;
    const obs = new IntersectionObserver(
      (entries) => {
        if (entries[0]?.isIntersecting) {
          onVisible(pageNumber);
        }
      },
      { threshold: 0.45 }
    );
    obs.observe(el);
    return () => obs.disconnect();
  }, [onVisible, pageNumber]);

  useEffect(() => {
    let cancelled = false;
    let task: PdfRenderTaskLike | null = null;
    async function render() {
      const canvas = canvasRef.current;
      if (!pdfDoc || !canvas) return;
      try {
        const page = await pdfDoc.getPage(pageNumber);
        if (cancelled) return;
        const baseViewport = page.getViewport({ scale: 1, rotation });
        const responsiveFit = Math.min(
          1.5,
          Math.max(0.55, (containerWidth - 56) / baseViewport.width)
        );
        const dpr = Math.min(window.devicePixelRatio || 1, 2);
        const viewport = page.getViewport({ scale: responsiveFit * scale * dpr, rotation });
        canvas.width = Math.floor(viewport.width);
        canvas.height = Math.floor(viewport.height);
        canvas.style.width = `${Math.floor(viewport.width / dpr)}px`;
        canvas.style.height = `${Math.floor(viewport.height / dpr)}px`;
        const ctx = canvas.getContext('2d');
        if (!ctx) return;
        task = page.render({ canvas, canvasContext: ctx, viewport });
        await task.promise;
        if (!cancelled) {
          const items = await extractTextOverlay(page, baseViewport);
          if (!cancelled) setTextItems(items);
        }
      } catch {
        // Ignore cancelled renders
      }
    }
    void render();
    return () => {
      cancelled = true;
      try {
        task?.cancel();
      } catch {
        // Ignore
      }
    };
  }, [containerWidth, pageNumber, pdfDoc, rotation, scale]);

  return (
    <div
      ref={wrapperRef}
      id={`pdf-page-${pageNumber}`}
      className="flex flex-col items-center gap-1.5"
    >
      <div className="relative [container-type:inline-size] rounded-sm bg-white shadow-md">
        <canvas ref={canvasRef} aria-label={`Page ${pageNumber}`} className="block rounded-sm" />
        <PdfAnnotationLayer
          pageNumber={pageNumber}
          tool={tool}
          activeColor={activeColor}
          annotations={annotations}
          textItems={textItems}
          activeAnnotationId={activeAnnotationId}
          onSelectAnnotation={onSelectAnnotation}
          onCreate={onCreateAnnotation}
          onUpdate={onUpdateAnnotation}
          onDelete={onDeleteAnnotation}
        />
      </div>
      <span className="text-[11px] font-mono tabular-nums text-[#66615B] dark:text-[#A8A29E]">
        Page {pageNumber}
      </span>
    </div>
  );
}

export function PdfViewer(props: PdfViewerProps) {
  if (isHtmlDocument({ mimeType: props.mimeType, fileName: props.fileName })) {
    return (
      <HtmlViewer
        previewUrl={props.previewUrl}
        downloadUrl={props.downloadUrl}
        title={props.title}
        fileName={props.fileName}
        isAuthenticated={props.isAuthenticated}
        shareToken={props.shareToken}
        onDownload={props.onDownload}
      />
    );
  }
  return <PdfCanvasViewer {...props} />;
}

function PdfCanvasViewer({
  previewUrl,
  downloadUrl,
  title,
  fileName,
  initialPage = 1,
  documentId,
  shareToken = '',
  isAuthenticated = false,
  storageKey,
  onPageChange,
  onDownload,
}: PdfViewerProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const viewportRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const renderTaskRef = useRef<PdfRenderTaskLike | null>(null);

  const [pdfDoc, setPdfDoc] = useState<PdfDocLike | null>(null);
  const [numPages, setNumPages] = useState(0);
  const [pageNum, setPageNum] = useState(1);
  const [pageInput, setPageInput] = useState('1');
  const [scale, setScale] = useState(1.1);
  const [rotation, setRotation] = useState(0);
  const [viewMode, setViewMode] = useState<'single' | 'scroll'>('single');
  const [showThumbs, setShowThumbs] = useState(false);
  const [showNotesPanel, setShowNotesPanel] = useState(false);
  const [notesFilter, setNotesFilter] = useState<'all' | 'highlight' | 'note'>('all');
  const [thumbs, setThumbs] = useState<{ page: number; dataUrl: string }[]>([]);
  const [containerWidth, setContainerWidth] = useState(820);
  const [loading, setLoading] = useState(true);
  const [rendering, setRendering] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [isFullscreen, setIsFullscreen] = useState(false);

  // Annotation state
  const [tool, setTool] = useState<AnnotationTool>('select');
  const [activeColor, setActiveColor] = useState<AnnotationColor>('yellow');
  const [annotations, setAnnotations] = useState<PdfAnnotation[]>([]);
  const [activeAnnotationId, setActiveAnnotationId] = useState<string | number | null>(null);
  const [singleTextItems, setSingleTextItems] = useState<TextOverlayItem[]>([]);

  const useCloudAnnotations = Boolean(documentId && isAuthenticated);
  const localKey = useMemo(() => {
    const base = storageKey || (documentId ? `doc-${documentId}` : fileName);
    return `studyvault:annotations:${base}`;
  }, [documentId, fileName, storageKey]);

  // Load persisted annotations
  useEffect(() => {
    let active = true;
    const load = async () => {
      if (useCloudAnnotations && documentId) {
        try {
          const qs = shareToken ? `?token=${encodeURIComponent(shareToken)}` : '';
          const res = await authFetch(`/api/documents/${documentId}/annotations${qs}`);
          if (res.ok) {
            const data = await res.json();
            if (active) setAnnotations(data.annotations ?? []);
          }
        } catch {
          // Keep empty list silently
        }
        return;
      }
      try {
        const raw = window.localStorage.getItem(localKey);
        if (raw && active) {
          const parsed = JSON.parse(raw);
          if (Array.isArray(parsed)) setAnnotations(parsed);
        }
      } catch {
        // Ignore corrupt localStorage
      }
    };
    void load();
    return () => {
      active = false;
    };
  }, [documentId, localKey, shareToken, useCloudAnnotations]);

  const persistLocal = useCallback(
    (next: PdfAnnotation[]) => {
      try {
        window.localStorage.setItem(localKey, JSON.stringify(next));
      } catch {
        // Ignore quota errors
      }
    },
    [localKey]
  );

  const handleCreateAnnotation = useCallback(
    async (payload: {
      type: 'highlight' | 'note';
      pageNumber: number;
      color: AnnotationColor;
      rects: AnnotationRect[];
      selectedText: string;
      noteText: string;
    }): Promise<PdfAnnotation | null> => {
      if (useCloudAnnotations && documentId) {
        try {
          const res = await authFetch(`/api/documents/${documentId}/annotations`, {
            method: 'POST',
            body: JSON.stringify({ ...payload, shareToken }),
          });
          if (!res.ok) {
            toast.error('Could not save annotation.');
            return null;
          }
          const data = await res.json();
          const created = data.annotation as PdfAnnotation;
          setAnnotations((prev) => [...prev, created]);
          return created;
        } catch {
          toast.error('Could not save annotation.');
          return null;
        }
      }

      const now = new Date().toISOString();
      const created: PdfAnnotation = {
        id: `local-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        ...payload,
        createdAt: now,
        updatedAt: now,
      };
      setAnnotations((prev) => {
        const next = [...prev, created];
        persistLocal(next);
        return next;
      });
      return created;
    },
    [documentId, persistLocal, shareToken, useCloudAnnotations]
  );

  const handleUpdateAnnotation = useCallback(
    async (
      id: string | number,
      patch: { color?: AnnotationColor; noteText?: string }
    ) => {
      if (useCloudAnnotations && documentId && typeof id === 'number') {
        try {
          const res = await authFetch(`/api/documents/${documentId}/annotations`, {
            method: 'PATCH',
            body: JSON.stringify({ id, ...patch }),
          });
          if (!res.ok) {
            toast.error('Could not update annotation.');
            return;
          }
          const data = await res.json();
          const updated = data.annotation as PdfAnnotation;
          setAnnotations((prev) => prev.map((a) => (a.id === id ? updated : a)));
          return;
        } catch {
          toast.error('Could not update annotation.');
          return;
        }
      }

      setAnnotations((prev) => {
        const next = prev.map((a) =>
          a.id === id ? { ...a, ...patch, updatedAt: new Date().toISOString() } : a
        );
        persistLocal(next);
        return next;
      });
    },
    [documentId, persistLocal, useCloudAnnotations]
  );

  const handleDeleteAnnotation = useCallback(
    async (id: string | number) => {
      if (useCloudAnnotations && documentId && typeof id === 'number') {
        try {
          const res = await authFetch(
            `/api/documents/${documentId}/annotations?annotationId=${id}`,
            { method: 'DELETE' }
          );
          if (!res.ok) {
            toast.error('Could not delete annotation.');
            return;
          }
        } catch {
          toast.error('Could not delete annotation.');
          return;
        }
      }

      setAnnotations((prev) => {
        const next = prev.filter((a) => a.id !== id);
        if (!useCloudAnnotations) persistLocal(next);
        return next;
      });
    },
    [documentId, persistLocal, useCloudAnnotations]
  );

  const goPage = useCallback(
    (next: number, notify = true) => {
      const clamped = Math.max(1, Math.min(numPages || 1, next));
      setPageNum(clamped);
      setPageInput(String(clamped));
      if (notify) onPageChange?.(clamped);
      if (viewMode === 'scroll') {
        document
          .getElementById(`pdf-page-${clamped}`)
          ?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }
    },
    [numPages, onPageChange, viewMode]
  );

  useEffect(() => {
    const el = viewportRef.current;
    if (!el) return;
    const update = () => setContainerWidth(Math.max(320, el.clientWidth));
    update();
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => ro.disconnect();
  }, [showNotesPanel, showThumbs]);

  const renderSinglePage = useCallback(
    async (
      targetDoc: PdfDocLike,
      targetPage: number,
      targetScale: number,
      targetRotation: number,
      width: number
    ) => {
      const canvas = canvasRef.current;
      if (!targetDoc || !canvas) return;

      if (renderTaskRef.current) {
        try {
          renderTaskRef.current.cancel();
        } catch {
          // Ignore cancel error
        }
      }

      setRendering(true);
      try {
        const page = await targetDoc.getPage(targetPage);
        const baseViewport = page.getViewport({ scale: 1, rotation: targetRotation });
        const responsiveFit = Math.min(1.5, Math.max(0.55, (width - 48) / baseViewport.width));
        const dpr = Math.min(window.devicePixelRatio || 1, 2);
        const viewport = page.getViewport({
          scale: responsiveFit * targetScale * dpr,
          rotation: targetRotation,
        });

        canvas.width = Math.floor(viewport.width);
        canvas.height = Math.floor(viewport.height);
        canvas.style.width = `${Math.floor(viewport.width / dpr)}px`;
        canvas.style.height = `${Math.floor(viewport.height / dpr)}px`;

        const ctx = canvas.getContext('2d');
        if (!ctx) return;

        const task = page.render({ canvas, canvasContext: ctx, viewport });
        renderTaskRef.current = task;
        await task.promise;
        const items = await extractTextOverlay(page, baseViewport);
        setSingleTextItems(items);
      } catch (err: unknown) {
        if ((err as { name?: string })?.name !== 'RenderingCancelledException') {
          console.error('PDF page render error:', err);
        }
      } finally {
        setRendering(false);
      }
    },
    []
  );

  // Load PDF document via PDF.js
  useEffect(() => {
    let active = true;
    let loadingTask: { promise: Promise<unknown>; destroy: () => Promise<void> | void } | null =
      null;

    async function load() {
      if (active) {
        setLoading(true);
        setError(null);
        setThumbs([]);
        setSingleTextItems([]);
      }
      try {
        const pdfjsLib = await import('pdfjs-dist');
        pdfjsLib.GlobalWorkerOptions.workerSrc = '/pdf.worker.min.mjs';

        const response = await fetch(previewUrl, { cache: 'no-store' });
        if (!response.ok) {
          throw new Error(
            response.status === 403
              ? 'Access denied or sharing link expired.'
              : 'Unable to load this PDF document.'
          );
        }
        const bytes = new Uint8Array(await response.arrayBuffer());
        loadingTask = pdfjsLib.getDocument({ data: bytes });
        const loadedDoc = (await loadingTask.promise) as PdfDocLike;

        if (!active) {
          await loadingTask.destroy();
          return;
        }
        const startPage = Math.max(1, Math.min(loadedDoc.numPages, initialPage || 1));
        setPdfDoc(loadedDoc);
        setNumPages(loadedDoc.numPages);
        setPageNum(startPage);
        setPageInput(String(startPage));
        setLoading(false);
      } catch (err: unknown) {
        if (!active) return;
        console.error('Failed to load PDF via PDF.js:', err);
        setError(
          err instanceof Error
            ? err.message
            : 'Unable to render this PDF. Try downloading it instead.'
        );
        setLoading(false);
      }
    }

    void load();

    return () => {
      active = false;
      if (renderTaskRef.current) {
        try {
          renderTaskRef.current.cancel();
        } catch {
          // Ignore
        }
      }
      if (loadingTask) {
        try {
          loadingTask.destroy();
        } catch {
          // Ignore
        }
      }
      setPdfDoc(null);
    };
  }, [initialPage, previewUrl]);

  useEffect(() => {
    if (viewMode === 'single' && !loading && !error && numPages > 0 && pdfDoc) {
      queueMicrotask(() => {
        void renderSinglePage(pdfDoc, pageNum, scale, rotation, containerWidth);
      });
    }
  }, [containerWidth, error, loading, numPages, pageNum, pdfDoc, renderSinglePage, rotation, scale, viewMode]);

  useEffect(() => {
    if (!showThumbs || !pdfDoc || thumbs.length > 0 || numPages === 0) return;
    let cancelled = false;
    const activeDoc = pdfDoc;
    async function buildThumbs() {
      const limit = Math.min(numPages, 24);
      const list: { page: number; dataUrl: string }[] = [];
      for (let p = 1; p <= limit; p++) {
        if (cancelled) return;
        try {
          const page = await activeDoc.getPage(p);
          const vp = page.getViewport({ scale: 0.25 });
          const canvas = document.createElement('canvas');
          canvas.width = Math.floor(vp.width);
          canvas.height = Math.floor(vp.height);
          const ctx = canvas.getContext('2d');
          if (!ctx) continue;
          await page.render({ canvas, canvasContext: ctx, viewport: vp }).promise;
          list.push({ page: p, dataUrl: canvas.toDataURL('image/jpeg', 0.65) });
          if (p % 4 === 0 || p === limit) {
            setThumbs([...list]);
          }
        } catch {
          // Skip broken thumb
        }
      }
    }
    void buildThumbs();
    return () => {
      cancelled = true;
    };
  }, [numPages, pdfDoc, showThumbs, thumbs.length]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      if (e.key === 'ArrowRight' && pageNum < numPages) {
        goPage(pageNum + 1);
      } else if (e.key === 'ArrowLeft' && pageNum > 1) {
        goPage(pageNum - 1);
      } else if (e.key === '+' || e.key === '=') {
        setScale((s) => Math.min(2.4, Number((s + 0.15).toFixed(2))));
      } else if (e.key === '-') {
        setScale((s) => Math.max(0.6, Number((s - 0.15).toFixed(2))));
      } else if (e.key === 'Escape') {
        setActiveAnnotationId(null);
        setTool('select');
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [goPage, numPages, pageNum]);

  useEffect(() => {
    const onFsChange = () => setIsFullscreen(Boolean(document.fullscreenElement));
    document.addEventListener('fullscreenchange', onFsChange);
    return () => document.removeEventListener('fullscreenchange', onFsChange);
  }, []);

  const toggleFullscreen = async () => {
    if (!containerRef.current) return;
    try {
      if (!document.fullscreenElement) {
        await containerRef.current.requestFullscreen();
      } else {
        await document.exitFullscreen();
      }
    } catch {
      // Fullscreen unavailable in restricted frame
    }
  };

  const handlePageJump = (e: React.FormEvent) => {
    e.preventDefault();
    const parsed = Number.parseInt(pageInput, 10);
    if (Number.isInteger(parsed) && parsed >= 1 && parsed <= numPages) {
      goPage(parsed);
    } else {
      setPageInput(String(pageNum));
    }
  };

  const handleScrollVisible = useCallback(
    (p: number) => {
      setPageNum(p);
      setPageInput(String(p));
      onPageChange?.(p);
    },
    [onPageChange]
  );

  const visibleAnnotations = useMemo(
    () =>
      annotations
        .filter((a) => notesFilter === 'all' || a.type === notesFilter)
        .sort((a, b) => a.pageNumber - b.pageNumber),
    [annotations, notesFilter]
  );

  return (
    <motion.div
      ref={containerRef}
      layout
      transition={{ duration: 0.28, ease: [0.22, 1, 0.36, 1] }}
      className={`flex flex-col overflow-hidden border border-[#E4E0D8] bg-[#EAE7E0] dark:border-[#2E2D2A] dark:bg-[#0D0D0C] ${
        isFullscreen ? 'rounded-none border-0' : 'rounded-lg'
      }`}
    >
      {/* Primary Toolbar */}
      <motion.div
        layout
        transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}
        className="flex flex-wrap items-center justify-between gap-2 border-b border-[#E4E0D8] bg-white px-3 py-2 dark:border-[#2E2D2A] dark:bg-[#181817]"
      >
        <div className="flex items-center gap-1.5 min-w-0">
          <button
            type="button"
            onClick={() => setShowThumbs((v) => !v)}
            aria-label="Toggle page thumbnails"
            title="Pages"
            className={`h-9 w-9 inline-flex items-center justify-center rounded-md transition-colors ${
              showThumbs
                ? 'bg-[#F2F0EB] text-[#1E3A8A] dark:bg-[#222220] dark:text-[#60A5FA]'
                : 'hover:bg-[#F2F0EB] dark:hover:bg-[#222220]'
            }`}
          >
            <PanelLeft className="h-4 w-4" />
          </button>
          <button
            type="button"
            onClick={() => goPage(pageNum - 1)}
            disabled={pageNum <= 1 || loading}
            aria-label="Previous page"
            className="h-9 w-9 inline-flex items-center justify-center rounded-md border border-[#E4E0D8] bg-white hover:bg-[#F2F0EB] disabled:opacity-40 dark:border-[#2E2D2A] dark:bg-[#181817] dark:hover:bg-[#222220]"
          >
            <ChevronLeft className="h-4 w-4" />
          </button>
          <form onSubmit={handlePageJump} className="flex items-center gap-1 text-xs font-mono tabular-nums">
            <input
              type="text"
              inputMode="numeric"
              value={pageInput}
              onChange={(e) => setPageInput(e.target.value)}
              aria-label="Current page number"
              className="h-9 w-11 rounded-md border border-[#E4E0D8] bg-[#FAF9F6] text-center text-xs text-[#1C1917] dark:border-[#2E2D2A] dark:bg-[#111110] dark:text-[#F5F5F4]"
            />
            <span className="text-[#66615B] dark:text-[#A8A29E] px-0.5">/ {numPages || '—'}</span>
          </form>
          <button
            type="button"
            onClick={() => goPage(pageNum + 1)}
            disabled={pageNum >= numPages || loading}
            aria-label="Next page"
            className="h-9 w-9 inline-flex items-center justify-center rounded-md border border-[#E4E0D8] bg-white hover:bg-[#F2F0EB] disabled:opacity-40 dark:border-[#2E2D2A] dark:bg-[#181817] dark:hover:bg-[#222220]"
          >
            <ChevronRight className="h-4 w-4" />
          </button>
        </div>

        {/* Annotation Tool Group */}
        <div className="flex items-center gap-1 rounded-md bg-[#F2F0EB] p-1 dark:bg-[#222220]">
          <button
            type="button"
            onClick={() => setTool('select')}
            title="Select text"
            aria-label="Select text tool"
            className={`h-7 px-2 inline-flex items-center gap-1 rounded text-xs font-medium transition-colors ${
              tool === 'select'
                ? 'bg-white text-[#1C1917] shadow-sm dark:bg-[#181817] dark:text-[#F5F5F4]'
                : 'text-[#57534E] hover:text-[#1C1917] dark:text-[#A8A29E]'
            }`}
          >
            <MousePointer2 className="h-3.5 w-3.5" />
            <span className="hidden lg:inline">Select</span>
          </button>
          <button
            type="button"
            onClick={() => setTool('highlight')}
            title="Highlight text or drag area"
            aria-label="Highlight tool"
            className={`h-7 px-2 inline-flex items-center gap-1 rounded text-xs font-medium transition-colors ${
              tool === 'highlight'
                ? 'bg-white text-[#1C1917] shadow-sm dark:bg-[#181817] dark:text-[#F5F5F4]'
                : 'text-[#57534E] hover:text-[#1C1917] dark:text-[#A8A29E]'
            }`}
          >
            <Highlighter className="h-3.5 w-3.5" />
            <span className="hidden lg:inline">Highlight</span>
          </button>
          <button
            type="button"
            onClick={() => setTool('note')}
            title="Click page to add sticky note"
            aria-label="Sticky note tool"
            className={`h-7 px-2 inline-flex items-center gap-1 rounded text-xs font-medium transition-colors ${
              tool === 'note'
                ? 'bg-white text-[#1C1917] shadow-sm dark:bg-[#181817] dark:text-[#F5F5F4]'
                : 'text-[#57534E] hover:text-[#1C1917] dark:text-[#A8A29E]'
            }`}
          >
            <StickyNote className="h-3.5 w-3.5" />
            <span className="hidden lg:inline">Note</span>
          </button>
          <span className="mx-1 h-4 w-px bg-[#D6D1C7] dark:bg-[#3A3834]" />
          <div className="flex items-center gap-1 pr-1">
            {ANNOTATION_COLORS.map((c) => (
              <button
                key={c.id}
                type="button"
                aria-label={`${c.label} color`}
                title={`${c.label} highlight / note`}
                onClick={() => setActiveColor(c.id)}
                className={`h-4 w-4 rounded-full border transition-transform hover:scale-110 ${
                  c.swatch
                } ${
                  activeColor === c.id
                    ? 'ring-2 ring-[#1E3A8A] ring-offset-1 border-transparent dark:ring-[#60A5FA]'
                    : 'border-black/15'
                }`}
              />
            ))}
          </div>
        </div>

        {/* View / Zoom / Download Controls */}
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => setShowNotesPanel((v) => !v)}
            aria-label="Toggle notes and highlights panel"
            title="Notes & Highlights"
            className={`h-9 px-2 inline-flex items-center gap-1.5 rounded-md text-xs font-medium transition-colors ${
              showNotesPanel
                ? 'bg-[#F2F0EB] text-[#1E3A8A] dark:bg-[#222220] dark:text-[#60A5FA]'
                : 'hover:bg-[#F2F0EB] dark:hover:bg-[#222220]'
            }`}
          >
            <MessageSquareText className="h-4 w-4" />
            <span className="font-mono tabular-nums">{annotations.length}</span>
          </button>
          <button
            type="button"
            onClick={() => setViewMode((m) => (m === 'single' ? 'scroll' : 'single'))}
            aria-label={viewMode === 'single' ? 'Continuous scroll' : 'Single page'}
            title={viewMode === 'single' ? 'Scroll mode' : 'Single page'}
            className="h-9 px-2 inline-flex items-center gap-1 rounded-md text-xs font-medium hover:bg-[#F2F0EB] dark:hover:bg-[#222220]"
          >
            {viewMode === 'single' ? (
              <ScrollText className="h-4 w-4" />
            ) : (
              <Square className="h-4 w-4" />
            )}
          </button>
          <motion.button
            type="button"
            whileTap={{ scale: 0.88 }}
            onClick={() => setScale((s) => Math.max(0.6, Number((s - 0.15).toFixed(2))))}
            aria-label="Zoom out"
            className="h-9 w-9 inline-flex items-center justify-center rounded-md hover:bg-[#F2F0EB] dark:hover:bg-[#222220]"
          >
            <ZoomOut className="h-4 w-4" />
          </motion.button>
          <div className="hidden sm:flex w-11 h-6 items-center justify-center overflow-hidden">
            <AnimatePresence mode="popLayout" initial={false}>
              <motion.span
                key={Math.round(scale * 100)}
                initial={{ opacity: 0, y: 6 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -6 }}
                transition={{ duration: 0.14 }}
                className="text-xs font-mono tabular-nums text-[#57534E] dark:text-[#A8A29E]"
              >
                {Math.round(scale * 100)}%
              </motion.span>
            </AnimatePresence>
          </div>
          <motion.button
            type="button"
            whileTap={{ scale: 0.88 }}
            onClick={() => setScale((s) => Math.min(2.4, Number((s + 0.15).toFixed(2))))}
            aria-label="Zoom in"
            className="h-9 w-9 inline-flex items-center justify-center rounded-md hover:bg-[#F2F0EB] dark:hover:bg-[#222220]"
          >
            <ZoomIn className="h-4 w-4" />
          </motion.button>
          <motion.button
            type="button"
            whileTap={{ scale: 0.9, rotate: 45 }}
            onClick={() => setRotation((r) => (r + 90) % 360)}
            aria-label="Rotate page"
            className="h-9 w-9 inline-flex items-center justify-center rounded-md hover:bg-[#F2F0EB] dark:hover:bg-[#222220]"
          >
            <RotateCw className="h-4 w-4" />
          </motion.button>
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
            <Button asChild size="sm" className="ml-1" onClick={onDownload}>
              <a href={downloadUrl} download={fileName}>
                <Download className="h-4 w-4" />
                <span className="hidden sm:inline">Download</span>
              </a>
            </Button>
          )}
        </div>
      </motion.div>

      {/* Body: Thumbnails + Viewport + Notes Sidebar */}
      <div className="flex min-h-[580px] flex-1 overflow-hidden">
        <AnimatePresence initial={false}>
          {showThumbs && !loading && !error && (
            <motion.aside
              initial={{ width: 0, opacity: 0 }}
              animate={{ width: 144, opacity: 1 }}
              exit={{ width: 0, opacity: 0 }}
              transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}
              className="hidden sm:flex shrink-0 flex-col gap-3 overflow-y-auto overflow-x-hidden border-r border-[#E4E0D8] bg-[#F5F3EE] p-3 dark:border-[#2E2D2A] dark:bg-[#141413]"
            >
            {thumbs.length === 0 ? (
              <p className="text-[11px] text-[#66615B] text-center py-6">Generating…</p>
            ) : (
              thumbs.map((t) => (
                <button
                  key={t.page}
                  type="button"
                  onClick={() => goPage(t.page)}
                  className={`flex flex-col items-center gap-1 rounded p-1.5 transition-colors ${
                    pageNum === t.page
                      ? 'bg-[#1E3A8A]/10 ring-1 ring-[#1E3A8A] dark:bg-[#3B82F6]/20 dark:ring-[#3B82F6]'
                      : 'hover:bg-black/5 dark:hover:bg-white/5'
                  }`}
                >
                  <img
                    src={t.dataUrl}
                    alt={`Thumbnail page ${t.page}`}
                    className="w-full rounded-sm bg-white shadow-sm"
                  />
                  <span className="text-[10px] font-mono tabular-nums text-[#57534E] dark:text-[#A8A29E]">
                    {t.page}
                  </span>
                </button>
              ))
            )}
            </motion.aside>
          )}
        </AnimatePresence>

        <div
          ref={viewportRef}
          className="relative flex flex-1 flex-col items-center overflow-auto p-4 sm:p-8"
        >
          {loading && (
            <div className="flex flex-col items-center justify-center gap-3 py-24 text-[#57534E] dark:text-[#A8A29E]">
              <Loader2 className="h-6 w-6 animate-spin" />
              <p className="text-sm">Loading PDF preview…</p>
            </div>
          )}

          {!loading && error && (
            <div className="flex max-w-md flex-col items-center justify-center gap-3 rounded-lg border border-[#E4E0D8] bg-white p-8 text-center dark:border-[#2E2D2A] dark:bg-[#181817] my-12">
              <AlertCircle className="h-8 w-8 text-[#B91C1C]" />
              <h3 className="font-medium text-[#1C1917] dark:text-[#F5F5F4]">
                Preview unavailable
              </h3>
              <p className="text-sm text-[#66615B] dark:text-[#A8A29E]">{error}</p>
              {downloadUrl && (
                <Button asChild size="sm" className="mt-2">
                  <a href={downloadUrl} download={fileName}>
                    <Download className="h-4 w-4" />
                    Download PDF
                  </a>
                </Button>
              )}
            </div>
          )}

          {!loading && !error && viewMode === 'single' && (
            <motion.div
              key={`page-${pageNum}`}
              layout
              initial={{ opacity: 0.65, scale: 0.985 }}
              animate={{ opacity: 1, scale: 1 }}
              transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}
              className="relative [container-type:inline-size] rounded-sm bg-white shadow-md will-change-transform"
            >
              {rendering && (
                <div className="pointer-events-none absolute right-3 top-3 z-40 rounded bg-black/60 px-2 py-1 text-[11px] text-white">
                  Rendering…
                </div>
              )}
              <canvas
                ref={canvasRef}
                aria-label={`Page ${pageNum} of ${title}`}
                className="block rounded-sm"
              />
              <PdfAnnotationLayer
                pageNumber={pageNum}
                tool={tool}
                activeColor={activeColor}
                annotations={annotations}
                textItems={singleTextItems}
                activeAnnotationId={activeAnnotationId}
                onSelectAnnotation={setActiveAnnotationId}
                onCreate={handleCreateAnnotation}
                onUpdate={handleUpdateAnnotation}
                onDelete={handleDeleteAnnotation}
              />
            </motion.div>
          )}

          {!loading && !error && viewMode === 'scroll' && pdfDoc && (
            <div className="flex flex-col items-center gap-8 pb-8">
              {Array.from({ length: numPages }, (_, idx) => idx + 1).map((p) => (
                <ContinuousPageCanvas
                  key={p}
                  pdfDoc={pdfDoc}
                  pageNumber={p}
                  scale={scale}
                  rotation={rotation}
                  containerWidth={containerWidth}
                  tool={tool}
                  activeColor={activeColor}
                  annotations={annotations}
                  activeAnnotationId={activeAnnotationId}
                  onSelectAnnotation={setActiveAnnotationId}
                  onCreateAnnotation={handleCreateAnnotation}
                  onUpdateAnnotation={handleUpdateAnnotation}
                  onDeleteAnnotation={handleDeleteAnnotation}
                  onVisible={handleScrollVisible}
                />
              ))}
            </div>
          )}
        </div>

        {/* Notes & Highlights Sidebar */}
        <AnimatePresence initial={false}>
          {showNotesPanel && (
            <motion.aside
              initial={{ width: 0, opacity: 0 }}
              animate={{ width: 288, opacity: 1 }}
              exit={{ width: 0, opacity: 0 }}
              transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}
              className="shrink-0 flex flex-col overflow-hidden border-l border-[#E4E0D8] bg-white dark:border-[#2E2D2A] dark:bg-[#181817]"
            >
            <div className="border-b border-[#E4E0D8] p-3.5 space-y-2.5 dark:border-[#2E2D2A]">
              <div className="flex items-center justify-between">
                <h3 className="text-xs font-semibold text-[#1C1917] dark:text-[#F5F5F4]">
                  Notes &amp; Highlights
                </h3>
                <span className="text-[11px] text-[#78716C]">
                  {useCloudAnnotations ? 'Synced' : 'Local'}
                </span>
              </div>
              <div className="grid grid-cols-3 gap-1 rounded-md bg-[#F2F0EB] p-0.5 text-[11px] dark:bg-[#222220]">
                {(['all', 'highlight', 'note'] as const).map((k) => (
                  <button
                    key={k}
                    type="button"
                    onClick={() => setNotesFilter(k)}
                    className={`rounded py-1 font-medium capitalize transition-colors ${
                      notesFilter === k
                        ? 'bg-white text-[#1C1917] shadow-sm dark:bg-[#181817] dark:text-[#F5F5F4]'
                        : 'text-[#57534E] dark:text-[#A8A29E]'
                    }`}
                  >
                    {k === 'all' ? 'All' : k === 'highlight' ? 'Marks' : 'Notes'}
                  </button>
                ))}
              </div>
            </div>

            <div className="flex-1 overflow-y-auto divide-y divide-[#F2F0EB] dark:divide-[#262522]">
              {visibleAnnotations.length === 0 ? (
                <div className="p-6 text-center space-y-1.5 text-xs text-[#66615B] dark:text-[#A8A29E]">
                  <p>No annotations yet.</p>
                  <p className="text-[11px] opacity-80">
                    Select text to highlight or switch to Note mode and click the page.
                  </p>
                </div>
              ) : (
                visibleAnnotations.map((ann) => {
                  const meta = getColorMeta(ann.color);
                  return (
                    <div
                      key={ann.id}
                      onClick={() => {
                        goPage(ann.pageNumber);
                        setActiveAnnotationId(ann.id);
                      }}
                      className={`group cursor-pointer p-3.5 space-y-1.5 hover:bg-[#FAF9F6] dark:hover:bg-[#222220]/60 transition-colors ${
                        activeAnnotationId === ann.id ? 'bg-[#FAF9F6] dark:bg-[#222220]/60' : ''
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-1.5">
                          <span className={`h-2.5 w-2.5 rounded-full ${meta.swatch}`} />
                          <span className="font-mono text-[11px] tabular-nums text-[#66615B] dark:text-[#A8A29E]">
                            p.{ann.pageNumber}
                          </span>
                          <span className="text-[11px] text-[#78716C] capitalize">
                            {ann.type}
                          </span>
                        </div>
                        <button
                          type="button"
                          aria-label="Delete annotation"
                          onClick={(e) => {
                            e.stopPropagation();
                            void handleDeleteAnnotation(ann.id);
                          }}
                          className="opacity-0 group-hover:opacity-100 p-1 text-[#78716C] hover:text-[#B91C1C]"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                      {ann.selectedText && (
                        <p className="text-xs leading-snug text-[#44403C] line-clamp-2 dark:text-[#D6D3D1]">
                          “{ann.selectedText}”
                        </p>
                      )}
                      {ann.noteText && (
                        <p className="text-xs leading-snug text-[#1C1917] dark:text-[#F5F5F4]">
                          {ann.noteText}
                        </p>
                      )}
                    </div>
                  );
                })
              )}
            </div>
            </motion.aside>
          )}
        </AnimatePresence>
      </div>
    </motion.div>
  );
}

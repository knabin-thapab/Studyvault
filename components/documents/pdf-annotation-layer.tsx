'use client';

import { useEffect, useRef, useState } from 'react';
import { Check, StickyNote, Trash2, X } from 'lucide-react';

export type AnnotationColor = 'yellow' | 'blue' | 'green' | 'rose';
export type AnnotationTool = 'select' | 'highlight' | 'note';

export interface AnnotationRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface PdfAnnotation {
  id: string | number;
  type: 'highlight' | 'note';
  pageNumber: number;
  color: AnnotationColor;
  rects: AnnotationRect[];
  selectedText: string;
  noteText: string;
  createdAt: string;
  updatedAt: string;
}

export const ANNOTATION_COLORS: {
  id: AnnotationColor;
  label: string;
  fill: string;
  swatch: string;
  border: string;
  pinBg: string;
}[] = [
  {
    id: 'yellow',
    label: 'Amber',
    fill: 'rgba(253, 224, 71, 0.38)',
    swatch: 'bg-[#FDE047]',
    border: 'border-[#CA8A04]',
    pinBg: 'bg-[#FEF08A] text-[#713F12] border-[#EAB308]',
  },
  {
    id: 'blue',
    label: 'Sky',
    fill: 'rgba(96, 165, 250, 0.32)',
    swatch: 'bg-[#93C5FD]',
    border: 'border-[#2563EB]',
    pinBg: 'bg-[#BFDBFE] text-[#1E3A8A] border-[#3B82F6]',
  },
  {
    id: 'green',
    label: 'Sage',
    fill: 'rgba(74, 222, 128, 0.32)',
    swatch: 'bg-[#86EFAC]',
    border: 'border-[#16A34A]',
    pinBg: 'bg-[#BBF7D0] text-[#14532D] border-[#22C55E]',
  },
  {
    id: 'rose',
    label: 'Rose',
    fill: 'rgba(251, 113, 133, 0.3)',
    swatch: 'bg-[#FDA4AF]',
    border: 'border-[#E11D48]',
    pinBg: 'bg-[#FECDD3] text-[#881337] border-[#F43F5E]',
  },
];

export function getColorMeta(color: AnnotationColor) {
  return ANNOTATION_COLORS.find((c) => c.id === color) ?? ANNOTATION_COLORS[0];
}

export interface TextOverlayItem {
  str: string;
  leftPct: number;
  topPct: number;
  widthPct: number;
  heightPct: number;
  fontSizePct: number;
}

interface PdfAnnotationLayerProps {
  pageNumber: number;
  tool: AnnotationTool;
  activeColor: AnnotationColor;
  annotations: PdfAnnotation[];
  textItems: TextOverlayItem[];
  activeAnnotationId: string | number | null;
  onSelectAnnotation: (id: string | number | null) => void;
  onCreate: (payload: {
    type: 'highlight' | 'note';
    pageNumber: number;
    color: AnnotationColor;
    rects: AnnotationRect[];
    selectedText: string;
    noteText: string;
  }) => Promise<PdfAnnotation | null>;
  onUpdate: (
    id: string | number,
    patch: { color?: AnnotationColor; noteText?: string }
  ) => Promise<void>;
  onDelete: (id: string | number) => Promise<void>;
}

export function PdfAnnotationLayer({
  pageNumber,
  tool,
  activeColor,
  annotations,
  textItems,
  activeAnnotationId,
  onSelectAnnotation,
  onCreate,
  onUpdate,
  onDelete,
}: PdfAnnotationLayerProps) {
  const layerRef = useRef<HTMLDivElement | null>(null);
  const [dragStart, setDragStart] = useState<{ x: number; y: number } | null>(null);
  const [dragRect, setDragRect] = useState<AnnotationRect | null>(null);
  const [selectionPopup, setSelectionPopup] = useState<{
    xPct: number;
    yPct: number;
    text: string;
    rects: AnnotationRect[];
  } | null>(null);
  const [draftNoteText, setDraftNoteText] = useState('');
  const [savingNote, setSavingNote] = useState(false);

  const pageAnnotations = annotations.filter((a) => a.pageNumber === pageNumber);
  const activeAnnotation =
    pageAnnotations.find((a) => a.id === activeAnnotationId) ?? null;

  useEffect(() => {
    if (activeAnnotation) {
      queueMicrotask(() => {
        setDraftNoteText(activeAnnotation.noteText);
      });
    }
  }, [activeAnnotation]);

  const toNormalizedPoint = (clientX: number, clientY: number) => {
    const el = layerRef.current;
    if (!el) return null;
    const bounds = el.getBoundingClientRect();
    if (bounds.width <= 0 || bounds.height <= 0) return null;
    return {
      x: Math.max(0, Math.min(1, (clientX - bounds.left) / bounds.width)),
      y: Math.max(0, Math.min(1, (clientY - bounds.top) / bounds.height)),
    };
  };

  const handleMouseUpText = () => {
    if (tool === 'note') return;
    const sel = window.getSelection();
    if (!sel || sel.isCollapsed || !layerRef.current) {
      if (selectionPopup) setSelectionPopup(null);
      return;
    }
    const text = sel.toString().trim();
    if (!text) return;

    const range = sel.getRangeAt(0);
    if (!layerRef.current.contains(range.commonAncestorContainer)) return;

    const layerBounds = layerRef.current.getBoundingClientRect();
    const rawRects = Array.from(range.getClientRects()).filter(
      (r) => r.width > 2 && r.height > 2
    );
    if (rawRects.length === 0) return;

    const rects: AnnotationRect[] = rawRects.slice(0, 40).map((r) => ({
      x: Math.max(0, Math.min(1, (r.left - layerBounds.left) / layerBounds.width)),
      y: Math.max(0, Math.min(1, (r.top - layerBounds.top) / layerBounds.height)),
      w: Math.max(0.005, Math.min(1, r.width / layerBounds.width)),
      h: Math.max(0.008, Math.min(1, r.height / layerBounds.height)),
    }));

    if (tool === 'highlight') {
      sel.removeAllRanges();
      setSelectionPopup(null);
      void onCreate({
        type: 'highlight',
        pageNumber,
        color: activeColor,
        rects,
        selectedText: text.slice(0, 1500),
        noteText: '',
      });
      return;
    }

    const first = rects[0];
    setSelectionPopup({
      xPct: Math.min(0.72, Math.max(0.04, first.x)),
      yPct: Math.max(0.02, first.y - 0.065),
      text: text.slice(0, 1500),
      rects,
    });
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    const target = e.target as HTMLElement;
    if (target.closest('[data-annotation-ui="true"]')) return;

    const pt = toNormalizedPoint(e.clientX, e.clientY);
    if (!pt) return;

    if (tool === 'note') {
      e.preventDefault();
      setSelectionPopup(null);
      void onCreate({
        type: 'note',
        pageNumber,
        color: activeColor,
        rects: [{ x: pt.x, y: pt.y, w: 0.03, h: 0.03 }],
        selectedText: '',
        noteText: '',
      }).then((created) => {
        if (created) {
          onSelectAnnotation(created.id);
          setDraftNoteText('');
        }
      });
      return;
    }

    if (tool === 'highlight' && !target.closest('[data-text-span="true"]')) {
      setDragStart(pt);
      setDragRect({ x: pt.x, y: pt.y, w: 0, h: 0 });
    } else if (tool === 'select') {
      if (activeAnnotationId !== null) onSelectAnnotation(null);
    }
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!dragStart) return;
    const pt = toNormalizedPoint(e.clientX, e.clientY);
    if (!pt) return;
    setDragRect({
      x: Math.min(dragStart.x, pt.x),
      y: Math.min(dragStart.y, pt.y),
      w: Math.abs(pt.x - dragStart.x),
      h: Math.abs(pt.y - dragStart.y),
    });
  };

  const handlePointerUp = () => {
    if (!dragStart || !dragRect) return;
    const finished = dragRect;
    setDragStart(null);
    setDragRect(null);
    if (finished.w > 0.015 && finished.h > 0.01) {
      void onCreate({
        type: 'highlight',
        pageNumber,
        color: activeColor,
        rects: [finished],
        selectedText: '',
        noteText: '',
      });
    }
  };

  const handleSaveNote = async () => {
    if (!activeAnnotation) return;
    setSavingNote(true);
    try {
      await onUpdate(activeAnnotation.id, { noteText: draftNoteText });
      onSelectAnnotation(null);
    } finally {
      setSavingNote(false);
    }
  };

  const activeRect = activeAnnotation?.rects[0];
  const popoverLeftPct = activeRect ? Math.min(68, Math.max(2, activeRect.x * 100)) : 8;
  const popoverTopPct = activeRect
    ? Math.min(72, Math.max(2, (activeRect.y + activeRect.h) * 100 + 1.5))
    : 10;

  return (
    <div
      ref={layerRef}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      onMouseUp={handleMouseUpText}
      className={`absolute inset-0 overflow-hidden select-text ${
        tool === 'note'
          ? 'cursor-crosshair'
          : tool === 'highlight'
          ? 'cursor-text'
          : 'cursor-auto'
      }`}
    >
      {/* Existing highlights */}
      {pageAnnotations
        .filter((a) => a.type === 'highlight')
        .map((ann) => {
          const meta = getColorMeta(ann.color);
          const isActive = ann.id === activeAnnotationId;
          return ann.rects.map((r, idx) => (
            <button
              key={`${ann.id}-${idx}`}
              type="button"
              data-annotation-ui="true"
              aria-label={ann.selectedText ? `Highlight: ${ann.selectedText}` : 'Highlight'}
              onClick={(e) => {
                e.stopPropagation();
                onSelectAnnotation(isActive ? null : ann.id);
              }}
              style={{
                left: `${r.x * 100}%`,
                top: `${r.y * 100}%`,
                width: `${r.w * 100}%`,
                height: `${r.h * 100}%`,
                backgroundColor: meta.fill,
              }}
              className={`absolute z-10 rounded-[2px] transition-shadow ${
                isActive ? 'ring-2 ring-[#1E3A8A]/70' : 'hover:ring-1 hover:ring-black/25'
              }`}
            />
          ));
        })}

      {/* Transparent positioned PDF text layer for real text selection */}
      <div
        className={`absolute inset-0 z-20 ${
          tool === 'note' ? 'pointer-events-none' : 'pointer-events-auto'
        }`}
      >
        {textItems.map((item, idx) => (
          <span
            key={idx}
            data-text-span="true"
            style={{
              left: `${item.leftPct}%`,
              top: `${item.topPct}%`,
              width: `${item.widthPct}%`,
              height: `${item.heightPct}%`,
              fontSize: `${item.fontSizePct}cqw`,
              lineHeight: 1,
            }}
            className="absolute whitespace-pre text-transparent selection:bg-[#2563EB]/30 selection:text-transparent"
          >
            {item.str}
          </span>
        ))}
      </div>

      {/* Live drag rectangle preview */}
      {dragRect && dragRect.w > 0.005 && (
        <div
          style={{
            left: `${dragRect.x * 100}%`,
            top: `${dragRect.y * 100}%`,
            width: `${dragRect.w * 100}%`,
            height: `${dragRect.h * 100}%`,
            backgroundColor: getColorMeta(activeColor).fill,
          }}
          className="pointer-events-none absolute z-30 rounded-[2px] border border-dashed border-black/30"
        />
      )}

      {/* Existing sticky note pins */}
      {pageAnnotations
        .filter((a) => a.type === 'note')
        .map((ann, idx) => {
          const pos = ann.rects[0] ?? { x: 0.1, y: 0.1, w: 0.03, h: 0.03 };
          const meta = getColorMeta(ann.color);
          const isActive = ann.id === activeAnnotationId;
          return (
            <button
              key={ann.id}
              type="button"
              data-annotation-ui="true"
              title={ann.noteText || 'Sticky note'}
              onClick={(e) => {
                e.stopPropagation();
                onSelectAnnotation(isActive ? null : ann.id);
              }}
              style={{
                left: `${Math.min(94, Math.max(1, pos.x * 100))}%`,
                top: `${Math.min(94, Math.max(1, pos.y * 100))}%`,
              }}
              className={`absolute z-30 -translate-x-1/2 -translate-y-1/2 flex h-7 w-7 items-center justify-center rounded-md border shadow-sm transition-transform hover:scale-110 ${
                meta.pinBg
              } ${isActive ? 'scale-110 ring-2 ring-[#1E3A8A]' : ''}`}
            >
              <span className="sr-only">Note {idx + 1}</span>
              <StickyNote className="h-3.5 w-3.5" />
            </button>
          );
        })}

      {/* Floating selection action bar (when selecting text in Select mode) */}
      {selectionPopup && (
        <div
          data-annotation-ui="true"
          style={{
            left: `${selectionPopup.xPct * 100}%`,
            top: `${selectionPopup.yPct * 100}%`,
          }}
          className="absolute z-40 flex items-center gap-1.5 rounded-md border border-[#E4E0D8] bg-white px-2 py-1.5 shadow-lg dark:border-[#2E2D2A] dark:bg-[#181817]"
        >
          {ANNOTATION_COLORS.map((c) => (
            <button
              key={c.id}
              type="button"
              aria-label={`Highlight ${c.label}`}
              onClick={() => {
                const payload = selectionPopup;
                setSelectionPopup(null);
                window.getSelection()?.removeAllRanges();
                void onCreate({
                  type: 'highlight',
                  pageNumber,
                  color: c.id,
                  rects: payload.rects,
                  selectedText: payload.text,
                  noteText: '',
                });
              }}
              className={`h-5 w-5 rounded-full border border-black/15 transition-transform hover:scale-110 ${c.swatch}`}
            />
          ))}
          <span className="mx-0.5 h-4 w-px bg-[#E4E0D8] dark:bg-[#2E2D2A]" />
          <button
            type="button"
            onClick={() => {
              const payload = selectionPopup;
              setSelectionPopup(null);
              window.getSelection()?.removeAllRanges();
              void onCreate({
                type: 'highlight',
                pageNumber,
                color: activeColor,
                rects: payload.rects,
                selectedText: payload.text,
                noteText: '',
              }).then((created) => {
                if (created) {
                  onSelectAnnotation(created.id);
                  setDraftNoteText('');
                }
              });
            }}
            className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[11px] font-medium text-[#1C1917] hover:bg-[#F2F0EB] dark:text-[#F5F5F4] dark:hover:bg-[#222220]"
          >
            <StickyNote className="h-3 w-3" />
            Note
          </button>
          <button
            type="button"
            aria-label="Dismiss selection bar"
            onClick={() => setSelectionPopup(null)}
            className="p-0.5 text-[#78716C] hover:text-[#1C1917] dark:hover:text-[#F5F5F4]"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {/* Active annotation editor popover */}
      {activeAnnotation && (
        <div
          data-annotation-ui="true"
          style={{
            left: `${popoverLeftPct}%`,
            top: `${popoverTopPct}%`,
          }}
          className="absolute z-40 w-64 rounded-lg border border-[#E4E0D8] bg-white p-3 shadow-xl space-y-2.5 dark:border-[#2E2D2A] dark:bg-[#181817]"
        >
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-1.5">
              {ANNOTATION_COLORS.map((c) => (
                <button
                  key={c.id}
                  type="button"
                  aria-label={`Set color ${c.label}`}
                  onClick={() => void onUpdate(activeAnnotation.id, { color: c.id })}
                  className={`h-4 w-4 rounded-full border transition-transform hover:scale-110 ${
                    c.swatch
                  } ${
                    activeAnnotation.color === c.id
                      ? 'ring-2 ring-offset-1 ring-[#1E3A8A] border-transparent'
                      : 'border-black/15'
                  }`}
                />
              ))}
            </div>
            <div className="flex items-center gap-1">
              <button
                type="button"
                aria-label="Delete annotation"
                onClick={() => {
                  void onDelete(activeAnnotation.id);
                  onSelectAnnotation(null);
                }}
                className="p-1 text-[#78716C] hover:text-[#B91C1C]"
              >
                <Trash2 className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                aria-label="Close note"
                onClick={() => onSelectAnnotation(null)}
                className="p-1 text-[#78716C] hover:text-[#1C1917] dark:hover:text-[#F5F5F4]"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>

          {activeAnnotation.selectedText && (
            <p className="rounded bg-[#FAF9F6] px-2 py-1.5 text-[11px] leading-snug text-[#57534E] line-clamp-3 dark:bg-[#111110] dark:text-[#A8A29E]">
              “{activeAnnotation.selectedText}”
            </p>
          )}

          <textarea
            value={draftNoteText}
            onChange={(e) => setDraftNoteText(e.target.value)}
            rows={3}
            placeholder={
              activeAnnotation.type === 'note'
                ? 'Write a sticky note…'
                : 'Add a note to this highlight…'
            }
            className="w-full resize-none rounded border border-[#E4E0D8] bg-[#FAF9F6] p-2 text-xs text-[#1C1917] focus:outline-none focus:ring-1 focus:ring-[#1E3A8A] dark:border-[#2E2D2A] dark:bg-[#111110] dark:text-[#F5F5F4]"
          />

          <div className="flex justify-end">
            <button
              type="button"
              disabled={savingNote}
              onClick={() => void handleSaveNote()}
              className="inline-flex items-center gap-1 rounded bg-[#1E3A8A] px-2.5 py-1 text-[11px] font-medium text-white hover:bg-[#172D6B] disabled:opacity-50 dark:bg-[#2563EB]"
            >
              <Check className="h-3 w-3" />
              {savingNote ? 'Saving…' : 'Save'}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

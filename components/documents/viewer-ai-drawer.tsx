'use client';

import { useEffect } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { Sparkles, X } from 'lucide-react';
import { AiSummaryPanel } from './ai-summary-panel';

export function ViewerAiButton({
  hasSaved,
  active,
  onClick,
  compact = false,
}: {
  hasSaved: boolean;
  active: boolean;
  onClick: () => void;
  compact?: boolean;
}) {
  return (
    <motion.button
      type="button"
      whileTap={{ scale: 0.92 }}
      onClick={onClick}
      aria-label="Open AI Study Summary"
      title={hasSaved ? 'View saved AI summary' : 'Summarize with AI'}
      className={`relative h-9 inline-flex items-center gap-1 rounded-md text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
        compact ? 'px-2' : 'px-2.5'
      } ${
        active
          ? 'bg-[#1E3A8A] text-white dark:bg-[#2563EB]'
          : hasSaved
          ? 'bg-[#EFF6FF] text-[#1E3A8A] border border-[#BFDBFE] hover:bg-[#DBEAFE] dark:bg-[#1E3A8A]/25 dark:text-[#93C5FD] dark:border-[#1E3A8A]/60 dark:hover:bg-[#1E3A8A]/40'
          : 'bg-[#F2F0EB] text-[#1E3A8A] hover:bg-[#E7E4DC] dark:bg-[#222220] dark:text-[#60A5FA] dark:hover:bg-[#2E2D2A]'
      }`}
    >
      <Sparkles className="h-3.5 w-3.5 shrink-0" />
      <span>AI</span>
      {hasSaved && (
        <span
          aria-label="Saved summary available"
          className={`h-1.5 w-1.5 rounded-full shrink-0 ${
            active ? 'bg-[#86EFAC]' : 'bg-[#16A34A]'
          }`}
        />
      )}
    </motion.button>
  );
}

export function ViewerAiDrawer({
  open,
  onClose,
  documentId,
  documentTitle,
  shareToken,
  isAuthenticated,
  isHtml,
  onHasSavedChange,
}: {
  open: boolean;
  onClose: () => void;
  documentId: number;
  documentTitle: string;
  shareToken?: string;
  isAuthenticated: boolean;
  isHtml: boolean;
  onHasSavedChange?: (hasSaved: boolean) => void;
}) {
  useEffect(() => {
    if (!open) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', onKey);
    };
  }, [onClose, open]);

  return (
    <AnimatePresence>
      {open && (
        <div className="fixed inset-0 z-[130] flex items-end md:items-stretch md:justify-end">
          {/* Backdrop */}
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.18 }}
            onClick={onClose}
            className="fixed inset-0 bg-black/45 touch-none"
          />

          {/* Mobile Bottom Sheet / Desktop Right Drawer */}
          <motion.aside
            role="dialog"
            aria-modal="true"
            aria-label="AI Study Summary"
            initial={{ y: '100%', opacity: 0.9 }}
            animate={{ y: 0, opacity: 1 }}
            exit={{ y: '100%', opacity: 0.9 }}
            transition={{ type: 'spring', stiffness: 390, damping: 36 }}
            className="relative z-10 flex w-full max-h-[84dvh] md:max-h-none md:h-full md:w-[460px] md:max-w-[92vw] flex-col overflow-hidden rounded-t-2xl md:rounded-none md:border-l border-t md:border-t-0 border-[#E4E0D8] bg-white pb-[env(safe-area-inset-bottom)] shadow-2xl dark:border-[#2E2D2A] dark:bg-[#181817]"
          >
            {/* Mobile Drag Handle */}
            <div className="md:hidden flex justify-center pt-2.5 pb-1 shrink-0">
              <div className="h-1 w-10 rounded-full bg-[#D6D1C7] dark:bg-[#3A3834]" />
            </div>

            {/* Drawer Header */}
            <div className="flex items-center justify-between gap-3 border-b border-[#E4E0D8] px-4 py-2.5 sm:px-5 sm:py-3 shrink-0 dark:border-[#2E2D2A]">
              <p className="text-xs font-medium text-[#57534E] dark:text-[#A8A29E] truncate">
                {documentTitle}
              </p>
              <button
                type="button"
                onClick={onClose}
                aria-label="Close AI Summary"
                className="h-8 w-8 inline-flex items-center justify-center rounded-md text-[#57534E] hover:bg-[#F2F0EB] hover:text-[#1C1917] shrink-0 dark:text-[#A8A29E] dark:hover:bg-[#222220] dark:hover:text-[#F5F5F4]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {/* Scrollable Body */}
            <div className="flex-1 overflow-y-auto overscroll-contain p-4 sm:p-5">
              <AiSummaryPanel
                documentId={documentId}
                documentTitle={documentTitle}
                shareToken={shareToken}
                isAuthenticated={isAuthenticated}
                isHtml={isHtml}
                compact
                onHasSavedChange={onHasSavedChange}
              />
            </div>
          </motion.aside>
        </div>
      )}
    </AnimatePresence>
  );
}

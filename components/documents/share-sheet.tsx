'use client';

import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import Link from 'next/link';
import { AnimatePresence, motion } from 'motion/react';
import {
  Check,
  Copy,
  ExternalLink,
  Globe,
  Link2,
  Lock,
  Mail,
  MessageCircle,
  Send,
  Share2,
  X,
} from 'lucide-react';
import { toast } from 'sonner';

export interface ShareSheetProps {
  open: boolean;
  onClose: () => void;
  documentId: number;
  title: string;
  subject?: string;
  visibility: string;
}

export function ShareSheet({
  open,
  onClose,
  documentId,
  title,
  subject,
  visibility,
}: ShareSheetProps) {
  const [copied, setCopied] = useState(false);

  const shareUrl =
    typeof window !== 'undefined'
      ? `${window.location.origin}/documents/${documentId}`
      : `/documents/${documentId}`;

  const canNativeShare =
    typeof navigator !== 'undefined' && typeof navigator.share === 'function';

  useEffect(() => {
    if (!open) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [onClose, open]);

  if (typeof document === 'undefined') return null;

  const shareText = `Check out "${title}" on StudyVault`;
  const whatsappUrl = `https://wa.me/?text=${encodeURIComponent(`${shareText}\n${shareUrl}`)}`;
  const telegramUrl = `https://t.me/share/url?url=${encodeURIComponent(shareUrl)}&text=${encodeURIComponent(shareText)}`;
  const mailtoUrl = `mailto:?subject=${encodeURIComponent(title)}&body=${encodeURIComponent(`${shareText}:\n${shareUrl}`)}`;

  const handleCopy = async () => {
    let ok = false;
    try {
      if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
        await navigator.clipboard.writeText(shareUrl);
        ok = true;
      }
    } catch {
      ok = false;
    }
    if (!ok) {
      try {
        const input = document.createElement('textarea');
        input.value = shareUrl;
        input.setAttribute('readonly', '');
        input.style.position = 'fixed';
        input.style.opacity = '0';
        document.body.appendChild(input);
        input.select();
        ok = document.execCommand('copy');
        document.body.removeChild(input);
      } catch {
        ok = false;
      }
    }
    if (ok) {
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
      toast.success('Share link copied.');
    } else {
      toast.error('Could not copy link. Select and copy it manually.');
    }
  };

  const handleNativeShare = async () => {
    try {
      await navigator.share({
        title,
        text: shareText,
        url: shareUrl,
      });
    } catch {
      // User dismissed native share sheet
    }
  };

  const VisibilityIcon =
    visibility === 'private' ? Lock : visibility === 'unlisted' ? Link2 : Globe;
  const visibilityNote =
    visibility === 'private'
      ? 'Private document — only you and invited people can open this link.'
      : visibility === 'unlisted'
      ? 'Unlisted — anyone with this link can view it.'
      : 'Public — anyone can open and study this document.';

  return createPortal(
    <AnimatePresence>
      {open && (
        <div
          className="fixed inset-0 z-[120] flex items-end justify-center sm:items-center sm:p-4"
          role="dialog"
          aria-modal="true"
          aria-label={`Share ${title}`}
          onClick={(e) => {
            e.stopPropagation();
            onClose();
          }}
        >
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.16 }}
            className="fixed inset-0 bg-black/45 backdrop-blur-[1px]"
          />

          <motion.div
            initial={{ y: 40, opacity: 0, scale: 0.98 }}
            animate={{ y: 0, opacity: 1, scale: 1 }}
            exit={{ y: 40, opacity: 0, scale: 0.98 }}
            transition={{ type: 'spring', stiffness: 420, damping: 36 }}
            onClick={(e) => e.stopPropagation()}
            className="relative z-10 w-full max-w-md rounded-t-2xl border border-[#E4E0D8] bg-white p-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] shadow-2xl sm:rounded-2xl sm:p-6 dark:border-[#2E2D2A] dark:bg-[#181817]"
          >
            {/* Mobile grab handle */}
            <div className="mx-auto mb-3 h-1 w-10 rounded-full bg-[#D6D1C7] sm:hidden dark:bg-[#3A3834]" />

            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <h2 className="font-serif text-lg font-semibold text-[#1C1917] dark:text-[#F5F5F4]">
                  Share document
                </h2>
                <p className="mt-0.5 truncate text-xs text-[#66615B] dark:text-[#A8A29E]">
                  {title}
                  {subject ? ` · ${subject}` : ''}
                </p>
              </div>
              <button
                type="button"
                onClick={onClose}
                aria-label="Close share panel"
                className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-md text-[#57534E] hover:bg-[#F2F0EB] dark:text-[#A8A29E] dark:hover:bg-[#222220]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {/* Visibility notice */}
            <div className="mt-4 flex items-start gap-2 rounded-lg border border-[#E4E0D8] bg-[#FAF9F6] px-3 py-2.5 text-xs text-[#57534E] dark:border-[#2E2D2A] dark:bg-[#111110] dark:text-[#D6D3D1]">
              <VisibilityIcon className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#1E3A8A] dark:text-[#60A5FA]" />
              <span>{visibilityNote}</span>
            </div>

            {/* Copy link bar */}
            <div className="mt-4 flex items-center gap-2">
              <input
                type="text"
                readOnly
                value={shareUrl}
                onFocus={(e) => e.currentTarget.select()}
                aria-label="Share URL"
                className="h-10 flex-1 min-w-0 rounded-lg border border-[#E4E0D8] bg-[#FAF9F6] px-3 font-mono text-xs text-[#44403C] outline-none focus:border-[#1E3A8A] dark:border-[#2E2D2A] dark:bg-[#111110] dark:text-[#D6D3D1]"
              />
              <button
                type="button"
                onClick={handleCopy}
                className="inline-flex h-10 shrink-0 items-center gap-1.5 rounded-lg bg-[#1E3A8A] px-3.5 text-xs font-medium text-white transition-colors hover:bg-[#1D4ED8] dark:bg-[#2563EB] dark:hover:bg-[#3B82F6]"
              >
                {copied ? (
                  <>
                    <Check className="h-3.5 w-3.5" />
                    <span>Copied</span>
                  </>
                ) : (
                  <>
                    <Copy className="h-3.5 w-3.5" />
                    <span>Copy</span>
                  </>
                )}
              </button>
            </div>

            {/* Quick share actions */}
            <div className="mt-4 grid grid-cols-3 gap-2">
              <a
                href={whatsappUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="flex flex-col items-center gap-1.5 rounded-xl border border-[#E4E0D8] bg-white px-2 py-3 text-xs font-medium text-[#1C1917] transition-colors hover:bg-[#F2F0EB] dark:border-[#2E2D2A] dark:bg-[#1F1E1C] dark:text-[#F5F5F4] dark:hover:bg-[#282724]"
              >
                <MessageCircle className="h-5 w-5 text-[#16A34A]" />
                <span>WhatsApp</span>
              </a>
              <a
                href={telegramUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="flex flex-col items-center gap-1.5 rounded-xl border border-[#E4E0D8] bg-white px-2 py-3 text-xs font-medium text-[#1C1917] transition-colors hover:bg-[#F2F0EB] dark:border-[#2E2D2A] dark:bg-[#1F1E1C] dark:text-[#F5F5F4] dark:hover:bg-[#282724]"
              >
                <Send className="h-5 w-5 text-[#0284C7]" />
                <span>Telegram</span>
              </a>
              <a
                href={mailtoUrl}
                className="flex flex-col items-center gap-1.5 rounded-xl border border-[#E4E0D8] bg-white px-2 py-3 text-xs font-medium text-[#1C1917] transition-colors hover:bg-[#F2F0EB] dark:border-[#2E2D2A] dark:bg-[#1F1E1C] dark:text-[#F5F5F4] dark:hover:bg-[#282724]"
              >
                <Mail className="h-5 w-5 text-[#57534E] dark:text-[#A8A29E]" />
                <span>Email</span>
              </a>
            </div>

            {/* Native device share sheet (Android/iOS) + Manage permissions link */}
            <div className="mt-4 flex flex-col gap-2">
              {canNativeShare && (
                <button
                  type="button"
                  onClick={handleNativeShare}
                  className="inline-flex h-10 w-full items-center justify-center gap-2 rounded-lg border border-[#E4E0D8] bg-[#FAF9F6] text-xs font-medium text-[#1C1917] transition-colors hover:bg-[#F2F0EB] dark:border-[#2E2D2A] dark:bg-[#222220] dark:text-[#F5F5F4] dark:hover:bg-[#2B2A27]"
                >
                  <Share2 className="h-3.5 w-3.5" />
                  <span>More share options (Device sheet)</span>
                </button>
              )}
              <Link
                href={`/documents/${documentId}`}
                onClick={onClose}
                className="inline-flex h-9 w-full items-center justify-center gap-1.5 text-xs font-medium text-[#1E3A8A] hover:underline dark:text-[#60A5FA]"
              >
                <span>Open document page to manage access &amp; links</span>
                <ExternalLink className="h-3.5 w-3.5" />
              </Link>
            </div>
          </motion.div>
        </div>
      )}
    </AnimatePresence>,
    document.body
  );
}

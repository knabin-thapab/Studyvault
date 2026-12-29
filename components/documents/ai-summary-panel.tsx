'use client';

import { useCallback, useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  AlertCircle,
  BookOpen,
  Check,
  Copy,
  GraduationCap,
  ListChecks,
  Loader2,
  RefreshCw,
  Sparkles,
  Trash2,
} from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '../ui/button';
import { authFetch } from '../../src/lib/firebase';
import { formatDate } from '../../src/lib/format';
import { formatMathForCopy } from '../../src/lib/math-format';
import { MathText } from './math-text';

type SummaryLanguage = 'en' | 'ne';

interface SummaryDefinition {
  term: string;
  definition: string;
}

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

interface SummaryMap {
  en: SummaryDto | null;
  ne: SummaryDto | null;
}

function buildCopyText(summary: SummaryDto, docTitle: string): string {
  const isNe = summary.language === 'ne';
  const lines: string[] = [
    `${docTitle} — ${isNe ? 'AI सारांश' : 'AI Study Summary'}`,
    '',
    isNe ? 'मुख्य सारांश:' : 'Overview:',
    formatMathForCopy(summary.overview),
    '',
    isNe ? 'मुख्य बुँदाहरू:' : 'Key Points:',
    ...summary.keyPoints.map((pt) => `• ${formatMathForCopy(pt)}`),
  ];

  if (summary.definitions.length > 0) {
    lines.push('', isNe ? 'महत्वपूर्ण परिभाषाहरू:' : 'Key Definitions:');
    for (const def of summary.definitions) {
      lines.push(`• ${formatMathForCopy(def.term)}: ${formatMathForCopy(def.definition)}`);
    }
  }

  if (summary.examTopics.length > 0) {
    lines.push('', isNe ? 'परीक्षामा आउन सक्ने विषयहरू:' : 'Likely Exam Topics:');
    for (const topic of summary.examTopics) {
      lines.push(`• ${formatMathForCopy(topic)}`);
    }
  }

  return lines.join('\n');
}

export function AiSummaryPanel({
  documentId,
  documentTitle,
  shareToken,
  isAuthenticated,
  isHtml,
  compact = false,
  onHasSavedChange,
}: {
  documentId: number;
  documentTitle: string;
  shareToken?: string;
  isAuthenticated: boolean;
  isHtml: boolean;
  compact?: boolean;
  onHasSavedChange?: (hasSaved: boolean) => void;
}) {
  const [language, setLanguage] = useState<SummaryLanguage>('en');
  const [summaries, setSummaries] = useState<SummaryMap>({ en: null, ne: null });
  const [loadingSaved, setLoadingSaved] = useState(true);
  const [generating, setGenerating] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const loadSavedSummaries = useCallback(async () => {
    setLoadingSaved(true);
    const qs = shareToken ? `?token=${encodeURIComponent(shareToken)}` : '';
    try {
      const res = isAuthenticated
        ? await authFetch(`/api/documents/${documentId}/summary${qs}`, { cache: 'no-store' }, false)
        : await fetch(`/api/documents/${documentId}/summary${qs}`, { cache: 'no-store' });
      if (res.ok) {
        const data = await res.json();
        const nextMap: SummaryMap = {
          en: data.summaries?.en ?? null,
          ne: data.summaries?.ne ?? null,
        };
        setSummaries(nextMap);
        onHasSavedChange?.(Boolean(nextMap.en || nextMap.ne));
      }
    } catch {
      // Quietly allow manual generation if loading saved cache fails
    } finally {
      setLoadingSaved(false);
    }
  }, [documentId, isAuthenticated, onHasSavedChange, shareToken]);

  useEffect(() => {
    queueMicrotask(() => {
      void loadSavedSummaries();
    });
  }, [loadSavedSummaries]);

  useEffect(() => {
    if (!loadingSaved) {
      onHasSavedChange?.(Boolean(summaries.en || summaries.ne));
    }
  }, [loadingSaved, onHasSavedChange, summaries.en, summaries.ne]);

  const activeSummary = summaries[language];

  const handleGenerate = async (force = false) => {
    setError(null);
    setConfirmDelete(false);
    setGenerating(true);
    try {
      const qs = shareToken ? `?token=${encodeURIComponent(shareToken)}` : '';
      const payload = JSON.stringify({
        language,
        force,
        token: shareToken || undefined,
      });
      const res = isAuthenticated
        ? await authFetch(
            `/api/documents/${documentId}/summary${qs}`,
            { method: 'POST', body: payload },
            false
          )
        : await fetch(`/api/documents/${documentId}/summary${qs}`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: payload,
          });
      const data = await res.json();
      if (!res.ok) {
        const msg = data.error || 'Could not generate AI summary.';
        setError(msg);
        toast.error(msg);
        return;
      }

      const saved = data.summary as SummaryDto;
      setSummaries((prev) => ({
        ...prev,
        [saved.language]: saved,
      }));
      if (saved.usedFallback) {
        toast.success(
          language === 'ne'
            ? 'ब्याकअप मोडेलबाट नेपाली सारांश तयार भयो।'
            : 'Summary generated using fallback model.'
        );
      } else if (!data.cached) {
        toast.success(
          language === 'ne' ? 'नेपाली सारांश सुरक्षित गरियो।' : 'AI summary saved.'
        );
      }
    } catch {
      const msg = 'Network error while generating summary. Please try again.';
      setError(msg);
      toast.error(msg);
    } finally {
      setGenerating(false);
    }
  };

  const handleDelete = async () => {
    if (!activeSummary) return;
    if (!isAuthenticated) {
      toast.info('Please sign in to delete a saved summary.');
      return;
    }
    setDeleting(true);
    setError(null);
    try {
      const res = await authFetch(
        `/api/documents/${documentId}/summary?language=${activeSummary.language}`,
        { method: 'DELETE' }
      );
      const data = await res.json();
      if (!res.ok) {
        toast.error(data.error || 'Failed to delete summary.');
        return;
      }
      setSummaries((prev) => ({
        ...prev,
        [activeSummary.language]: null,
      }));
      setConfirmDelete(false);
      toast.success(
        activeSummary.language === 'ne'
          ? 'नेपाली सारांश डेटाबेसबाट हटाइयो।'
          : 'Summary permanently deleted from database.'
      );
    } catch {
      toast.error('Unable to delete summary right now.');
    } finally {
      setDeleting(false);
    }
  };

  const handleCopy = async () => {
    if (!activeSummary) return;
    try {
      await navigator.clipboard.writeText(buildCopyText(activeSummary, documentTitle));
      setCopied(true);
      toast.success('Summary copied.');
      setTimeout(() => setCopied(false), 1800);
    } catch {
      toast.error('Could not copy summary.');
    }
  };

  const isNe = language === 'ne';

  return (
    <section
      aria-label="AI Study Summary"
      className={
        compact
          ? 'space-y-5'
          : 'rounded-xl border border-[#E4E0D8] bg-white p-5 sm:p-6 space-y-5 dark:border-[#2E2D2A] dark:bg-[#181817]'
      }
    >
      {/* Header + Language Toggle */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-[#EFF6FF] text-[#1E3A8A] border border-[#BFDBFE] dark:bg-[#1E3A8A]/25 dark:text-[#60A5FA] dark:border-[#1E3A8A]/50">
            <Sparkles className="h-4 w-4" />
          </div>
          <div className="min-w-0">
            <h2 className="font-serif text-lg font-semibold text-[#1C1917] dark:text-[#F5F5F4] leading-tight">
              {isNe ? 'AI अध्ययन सारांश' : 'AI Study Summary'}
            </h2>
            <p className="text-xs text-[#66615B] dark:text-[#A8A29E] truncate">
              {isNe
                ? 'मुख्य बुँदा, परिभाषा र परीक्षा विषयहरू'
                : `Key points, definitions & exam topics from this ${isHtml ? 'HTML note' : 'PDF'}`}
            </p>
          </div>
        </div>

        {/* English / Nepali Toggle */}
        <div
          role="group"
          aria-label="Summary language"
          className="inline-flex items-center rounded-lg bg-[#F2F0EB] p-0.5 text-xs font-medium dark:bg-[#222220]"
        >
          {(
            [
              ['en', 'EN'],
              ['ne', 'नेपाली'],
            ] as const
          ).map(([code, label]) => {
            const active = language === code;
            const hasSaved = Boolean(summaries[code]);
            return (
              <button
                key={code}
                type="button"
                onClick={() => {
                  setLanguage(code);
                  setConfirmDelete(false);
                  setError(null);
                }}
                className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 transition-colors whitespace-nowrap ${
                  active
                    ? 'bg-white text-[#1E3A8A] shadow-sm dark:bg-[#181817] dark:text-[#60A5FA]'
                    : 'text-[#57534E] hover:text-[#1C1917] dark:text-[#A8A29E] dark:hover:text-[#F5F5F4]'
                }`}
              >
                <span>{label}</span>
                {hasSaved && (
                  <span
                    aria-label="Saved"
                    className={`h-1.5 w-1.5 rounded-full ${
                      active ? 'bg-[#1E3A8A] dark:bg-[#60A5FA]' : 'bg-[#16A34A]'
                    }`}
                  />
                )}
              </button>
            );
          })}
        </div>
      </div>

      {/* Error Notice */}
      {error && (
        <div
          role="alert"
          className="flex items-start gap-2.5 rounded-lg border border-[#FECACA] bg-[#FEF2F2] px-3.5 py-2.5 text-xs text-[#991B1B] dark:border-[#7F1D1D] dark:bg-[#450A0A]/40 dark:text-[#FCA5A5]"
        >
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {/* Body States */}
      <AnimatePresence mode="wait">
        {loadingSaved ? (
          <motion.div
            key="loading-saved"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="flex items-center gap-2 py-4 text-xs text-[#66615B] dark:text-[#A8A29E]"
          >
            <Loader2 className="h-4 w-4 animate-spin" />
            <span>{isNe ? 'सुरक्षित सारांश खोज्दै…' : 'Checking saved summary…'}</span>
          </motion.div>
        ) : generating ? (
          <motion.div
            key={`generating-${language}`}
            initial={{ opacity: 0, y: 4 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.16 }}
            className="rounded-lg border border-dashed border-[#BFDBFE] bg-[#EFF6FF]/50 px-5 py-8 text-center space-y-2 dark:border-[#1E3A8A]/60 dark:bg-[#1E3A8A]/10"
          >
            <Loader2 className="h-6 w-6 animate-spin mx-auto text-[#1E3A8A] dark:text-[#60A5FA]" />
            <p className="text-sm font-medium text-[#1C1917] dark:text-[#F5F5F4]">
              {isNe
                ? 'Gemini ले नोट पढेर नेपाली सारांश बनाउँदैछ…'
                : 'Gemini is extracting key points, definitions & exam topics…'}
            </p>
            <p className="text-xs text-[#66615B] dark:text-[#A8A29E]">
              {isNe
                ? 'प्राथमिक मोडेल व्यस्त भए स्वतः ब्याकअप मोडेल प्रयोग हुन्छ।'
                : 'Automatically switches to fallback model if primary is busy.'}
            </p>
          </motion.div>
        ) : activeSummary ? (
          <motion.div
            key={`summary-${activeSummary.language}-${activeSummary.updatedAt}`}
            initial={{ opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.18 }}
            className="space-y-5"
          >
            {/* Overview */}
            <div className="rounded-lg bg-[#FAF9F6] border border-[#E4E0D8] p-4 dark:bg-[#111110] dark:border-[#2E2D2A]">
              <p className="text-sm leading-relaxed text-[#1C1917] dark:text-[#F5F5F4]">
                <MathText text={activeSummary.overview} />
              </p>
            </div>

            {/* Key Points */}
            {activeSummary.keyPoints.length > 0 && (
              <div className="space-y-2.5">
                <h3 className="inline-flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-[#57534E] dark:text-[#A8A29E]">
                  <ListChecks className="h-3.5 w-3.5 text-[#1E3A8A] dark:text-[#60A5FA]" />
                  <span>{isNe ? 'मुख्य बुँदाहरू' : 'Key Bullet Points'}</span>
                </h3>
                <ul className="space-y-2 text-sm text-[#1C1917] dark:text-[#E7E5E4]">
                  {activeSummary.keyPoints.map((point, idx) => (
                    <li key={idx} className="flex items-start gap-2.5 leading-relaxed">
                      <span className="mt-2 h-1.5 w-1.5 shrink-0 rounded-full bg-[#1E3A8A] dark:bg-[#60A5FA]" />
                      <span><MathText text={point} /></span>
                    </li>
                  ))}
                </ul>
              </div>
            )}

            {/* Definitions */}
            {activeSummary.definitions.length > 0 && (
              <div className="space-y-2.5">
                <h3 className="inline-flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-[#57534E] dark:text-[#A8A29E]">
                  <BookOpen className="h-3.5 w-3.5 text-[#1E3A8A] dark:text-[#60A5FA]" />
                  <span>{isNe ? 'महत्वपूर्ण परिभाषाहरू' : 'Key Definitions'}</span>
                </h3>
                <dl className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  {activeSummary.definitions.map((item, idx) => (
                    <div
                      key={idx}
                      className="rounded-lg border border-[#E4E0D8] bg-[#FAF9F6] p-3.5 space-y-1 dark:border-[#2E2D2A] dark:bg-[#111110]"
                    >
                      <dt className="text-xs font-semibold text-[#1E3A8A] dark:text-[#60A5FA]">
                        <MathText text={item.term} />
                      </dt>
                      <dd className="text-xs leading-relaxed text-[#44403C] dark:text-[#D6D3D1]">
                        <MathText text={item.definition} />
                      </dd>
                    </div>
                  ))}
                </dl>
              </div>
            )}

            {/* Exam Topics */}
            {activeSummary.examTopics.length > 0 && (
              <div className="space-y-2.5">
                <h3 className="inline-flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-[#57534E] dark:text-[#A8A29E]">
                  <GraduationCap className="h-3.5 w-3.5 text-[#1E3A8A] dark:text-[#60A5FA]" />
                  <span>{isNe ? 'परीक्षामा आउन सक्ने विषयहरू' : 'Likely Exam Topics'}</span>
                </h3>
                <ul className="divide-y divide-[#E4E0D8] border-y border-[#E4E0D8] text-sm dark:divide-[#2E2D2A] dark:border-[#2E2D2A]">
                  {activeSummary.examTopics.map((topic, idx) => (
                    <li
                      key={idx}
                      className="flex items-start gap-3 py-2.5 text-[#1C1917] dark:text-[#E7E5E4]"
                    >
                      <span className="font-mono text-xs tabular-nums text-[#78716C] pt-0.5">
                        {String(idx + 1).padStart(2, '0')}
                      </span>
                      <span className="leading-relaxed"><MathText text={topic} /></span>
                    </li>
                  ))}
                </ul>
              </div>
            )}

            {/* Footer Metadata + Actions */}
            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[#E4E0D8] pt-4 dark:border-[#2E2D2A]">
              <p className="text-[11px] font-mono text-[#78716C] dark:text-[#A8A29E]">
                {activeSummary.modelUsed || 'gemini-helium'}
                {activeSummary.usedFallback ? ' (fallback)' : ''} ·{' '}
                {isNe ? 'सुरक्षित' : 'Saved'} {formatDate(activeSummary.updatedAt)}
              </p>

              <div className="flex flex-wrap items-center gap-2">
                <Button type="button" variant="outline" size="sm" onClick={handleCopy}>
                  {copied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                  {copied ? (isNe ? 'कपी भयो' : 'Copied') : isNe ? 'कपी' : 'Copy'}
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => void handleGenerate(true)}
                  disabled={generating || deleting}
                >
                  <RefreshCw className="h-3.5 w-3.5" />
                  {isNe ? 'फेरि बनाउनुहोस्' : 'Regenerate'}
                </Button>
                {activeSummary.canDelete &&
                  (confirmDelete ? (
                    <div className="inline-flex items-center gap-1.5">
                      <Button
                        type="button"
                        variant="destructive"
                        size="sm"
                        disabled={deleting}
                        onClick={() => void handleDelete()}
                      >
                        {deleting ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        ) : (
                          <Trash2 className="h-3.5 w-3.5" />
                        )}
                        {isNe ? 'हटाउनुहोस्' : 'Confirm'}
                      </Button>
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        disabled={deleting}
                        onClick={() => setConfirmDelete(false)}
                      >
                        {isNe ? 'रद्द' : 'Cancel'}
                      </Button>
                    </div>
                  ) : (
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      onClick={() => setConfirmDelete(true)}
                      className="text-[#B91C1C] hover:bg-[#FEF2F2] hover:text-[#991B1B] dark:hover:bg-[#450A0A]/40"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                      {isNe ? 'हटाउनुहोस्' : 'Delete'}
                    </Button>
                  ))}
              </div>
            </div>
          </motion.div>
        ) : (
          <motion.div
            key={`empty-${language}`}
            initial={{ opacity: 0, y: 4 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.16 }}
            className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 rounded-lg border border-dashed border-[#D6D1C7] bg-[#FAF9F6] p-4 dark:border-[#2E2D2A] dark:bg-[#111110]"
          >
            <p className="text-xs leading-relaxed text-[#57534E] dark:text-[#A8A29E] max-w-md">
              {isNe
                ? 'यस नोटको नेपाली सारांश तयार छैन। एक क्लिकमा मुख्य बुँदा, परिभाषा र परीक्षा विषय निकाल्नुहोस् — यो डेटाबेसमा सुरक्षित हुन्छ।'
                : 'No saved English summary yet. Extract key points, definitions, and exam topics in one click — saved to the database for instant reuse.'}
            </p>
            <Button
              type="button"
              size="sm"
              className="shrink-0"
              onClick={() => void handleGenerate(false)}
              disabled={generating}
            >
              <Sparkles className="h-4 w-4" />
              {isNe ? 'नेपाली सारांश बनाउनुहोस्' : 'Summarize with AI'}
            </Button>
          </motion.div>
        )}
      </AnimatePresence>
    </section>
  );
}

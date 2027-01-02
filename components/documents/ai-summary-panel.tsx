'use client';

import { useCallback, useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  AlertCircle,
  BookOpen,
  Check,
  ChevronDown,
  Copy,
  FlaskConical,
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
type QuestionType = 'theory' | 'derivation' | 'numerical' | 'short';

const DEFAULT_CURRENT_PROMPT_VERSION = 2;

interface SummaryDefinition {
  term: string;
  definition: string;
}

interface SummarySection {
  title: string;
  page: number | null;
  points: string[];
}

interface SummaryFormula {
  name: string;
  expression: string;
  symbols: string;
  whenToUse: string;
  page: number | null;
}

interface SummaryQuestion {
  question: string;
  type: QuestionType;
  answerOutline: string[];
}

interface SummaryDto {
  id: number;
  documentId: number;
  language: SummaryLanguage;
  overview: string;
  keyPoints: string[];
  sections: SummarySection[];
  formulas: SummaryFormula[];
  definitions: SummaryDefinition[];
  questions: SummaryQuestion[];
  examTopics: string[];
  promptVersion: number;
  modelUsed: string;
  usedFallback: boolean;
  canDelete: boolean;
  canRegenerate: boolean;
  createdByUserId: number | null;
  createdAt: string;
  updatedAt: string;
}

interface SummaryMap {
  en: SummaryDto | null;
  ne: SummaryDto | null;
}

function getQuestionTypeLabel(type: QuestionType, isNe: boolean): string {
  if (type === 'theory') return isNe ? 'थ्योरी' : 'Theory';
  if (type === 'derivation') return isNe ? 'डेरिभेसन' : 'Derivation';
  if (type === 'numerical') return isNe ? 'न्यूमेरिकल' : 'Numerical';
  return isNe ? 'छोटो उत्तर' : 'Short';
}

function buildCopyText(summary: SummaryDto, docTitle: string): string {
  const isNe = summary.language === 'ne';
  const lines: string[] = [
    `${docTitle} — ${isNe ? 'AI सारांश' : 'AI Study Summary'}`,
    '',
    isNe ? 'मुख्य सारांश:' : 'Overview:',
    formatMathForCopy(summary.overview),
  ];

  if (summary.sections.length > 0) {
    lines.push('', isNe ? 'अध्याय-अनुसार बुँदाहरू:' : 'Chapter-wise Points:');
    for (const section of summary.sections) {
      const pageSuffix = section.page ? ` (p. ${section.page})` : '';
      lines.push(`\n${formatMathForCopy(section.title)}${pageSuffix}`);
      for (const pt of section.points) {
        lines.push(`• ${formatMathForCopy(pt)}`);
      }
    }
  } else if (summary.keyPoints.length > 0) {
    lines.push('', isNe ? 'मुख्य बुँदाहरू:' : 'Key Points:');
    for (const pt of summary.keyPoints) {
      lines.push(`• ${formatMathForCopy(pt)}`);
    }
  }

  if (summary.formulas.length > 0) {
    lines.push('', isNe ? 'महत्वपूर्ण सूत्रहरू:' : 'Formulas:');
    for (const f of summary.formulas) {
      const pageSuffix = f.page ? ` (p. ${f.page})` : '';
      lines.push(`• ${formatMathForCopy(f.name)}${pageSuffix}: ${formatMathForCopy(f.expression)}`);
      if (f.symbols) lines.push(`  ${isNe ? 'चिन्ह' : 'Symbols'}: ${formatMathForCopy(f.symbols)}`);
      if (f.whenToUse) lines.push(`  ${isNe ? 'प्रयोग' : 'When to use'}: ${formatMathForCopy(f.whenToUse)}`);
    }
  }

  if (summary.definitions.length > 0) {
    lines.push('', isNe ? 'महत्वपूर्ण परिभाषाहरू:' : 'Definitions:');
    for (const def of summary.definitions) {
      lines.push(`• ${formatMathForCopy(def.term)}: ${formatMathForCopy(def.definition)}`);
    }
  }

  if (summary.questions.length > 0) {
    lines.push('', isNe ? 'अभ्यास प्रश्नहरू:' : 'Practice Questions:');
    summary.questions.forEach((q, idx) => {
      lines.push(`\n${idx + 1}. [${getQuestionTypeLabel(q.type, isNe)}] ${formatMathForCopy(q.question)}`);
      for (const step of q.answerOutline) {
        lines.push(`   - ${formatMathForCopy(step)}`);
      }
    });
  } else if (summary.examTopics.length > 0) {
    lines.push('', isNe ? 'परीक्षामा आउन सक्ने विषयहरू:' : 'Exam Topics:');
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
  const [currentPromptVersion, setCurrentPromptVersion] = useState<number>(
    DEFAULT_CURRENT_PROMPT_VERSION
  );
  const [truncatedByLang, setTruncatedByLang] = useState<Record<SummaryLanguage, boolean>>({
    en: false,
    ne: false,
  });
  const [openSections, setOpenSections] = useState<Record<string, boolean>>({});
  const [openAnswers, setOpenAnswers] = useState<Record<string, boolean>>({});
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
        if (typeof data.currentPromptVersion === 'number') {
          setCurrentPromptVersion(data.currentPromptVersion);
        }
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
  const isTruncated = truncatedByLang[language];
  const isOutdated = Boolean(
    activeSummary && (activeSummary.promptVersion ?? 1) < currentPromptVersion
  );

  const toggleSection = (key: string) => {
    setOpenSections((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  const toggleAnswer = (key: string) => {
    setOpenAnswers((prev) => ({ ...prev, [key]: !prev[key] }));
  };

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
      if (typeof data.currentPromptVersion === 'number') {
        setCurrentPromptVersion(data.currentPromptVersion);
      }
      setTruncatedByLang((prev) => ({
        ...prev,
        [saved.language]: Boolean(data.truncated),
      }));
      setSummaries((prev) => ({
        ...prev,
        [saved.language]: saved,
      }));
      // Reset expanded accordions on fresh generation so chapters & outlines start collapsed
      setOpenSections({});
      setOpenAnswers({});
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
      setTruncatedByLang((prev) => ({
        ...prev,
        [activeSummary.language]: false,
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
  const sections = activeSummary?.sections ?? [];
  const formulas = activeSummary?.formulas ?? [];
  const definitions = activeSummary?.definitions ?? [];
  const questions = activeSummary?.questions ?? [];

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
                ? 'अध्याय बुँदा, सूत्र, परिभाषा र अभ्यास प्रश्नहरू'
                : `Chapters, formulas, definitions & practice questions from this ${isHtml ? 'HTML note' : 'PDF'}`}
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
                ? 'Gemini ले पूरा नोट पढेर परीक्षा-तयारी सारांश बनाउँदैछ…'
                : 'Gemini is reading the full document to build exam revision notes…'}
            </p>
            <p className="text-xs text-[#66615B] dark:text-[#A8A29E]">
              {isNe
                ? 'लामो नोट भए ३०–५० सेकेन्ड लाग्न सक्छ। समस्या भए स्वतः ब्याकअप मोडेल प्रयोग हुन्छ।'
                : 'Long notes may take up to 50 seconds. Automatically falls back if primary fails.'}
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
            {/* Outdated prompt version banner */}
            {isOutdated && (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[#BFDBFE] bg-[#EFF6FF] px-3.5 py-2.5 text-xs text-[#1E3A8A] dark:border-[#1E3A8A]/60 dark:bg-[#1E3A8A]/20 dark:text-[#93C5FD]">
                <span>
                  {isNe
                    ? 'नयाँ सुधारिएको संस्करण उपलब्ध छ (अध्याय, सूत्र र अभ्यास प्रश्न सहित)।'
                    : 'Improved version available — includes chapter breakdown, formulas & practice questions.'}
                </span>
                {activeSummary.canRegenerate ? (
                  <Button
                    type="button"
                    size="sm"
                    onClick={() => void handleGenerate(true)}
                    disabled={generating || deleting}
                    className="h-7 px-2.5 text-xs"
                  >
                    <RefreshCw className="h-3 w-3" />
                    {isNe ? 'Regenerate' : 'Regenerate'}
                  </Button>
                ) : (
                  <span className="text-[11px] opacity-80">
                    {isNe ? 'मालिक/सम्पादकले अपडेट गर्न सक्नुहुन्छ।' : 'Owner or editor can regenerate.'}
                  </span>
                )}
              </div>
            )}

            {/* HTML Truncation Notice */}
            {isTruncated && (
              <div className="flex items-start gap-2 rounded-lg border border-[#FDE68A] bg-[#FFFBEB] px-3.5 py-2.5 text-xs text-[#92400E] dark:border-[#78350F] dark:bg-[#451A03]/40 dark:text-[#FCD34D]">
                <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                <span>
                  {isNe
                    ? 'यो HTML नोट ४,००,००० अक्षरभन्दा लामो भएकाले सुरुको ४,००,००० अक्षर मात्र पढियो।'
                    : 'This HTML note exceeded 400,000 characters, so only the first 400,000 characters were analyzed.'}
                </span>
              </div>
            )}

            {/* 1. Overview */}
            <div className="rounded-lg bg-[#FAF9F6] border border-[#E4E0D8] p-4 space-y-1.5 dark:bg-[#111110] dark:border-[#2E2D2A]">
              <h3 className="text-[11px] font-semibold uppercase tracking-wide text-[#57534E] dark:text-[#A8A29E]">
                {isNe ? 'मुख्य सारांश' : 'Overview'}
              </h3>
              <p className="text-sm leading-relaxed text-[#1C1917] dark:text-[#F5F5F4]">
                <MathText text={activeSummary.overview} />
              </p>
            </div>

            {/* 2. Chapter-wise Points (collapsed by default for mobile) */}
            {sections.length > 0 ? (
              <div className="space-y-2.5">
                <h3 className="inline-flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-[#57534E] dark:text-[#A8A29E]">
                  <ListChecks className="h-3.5 w-3.5 text-[#1E3A8A] dark:text-[#60A5FA]" />
                  <span>
                    {isNe
                      ? `अध्याय-अनुसार बुँदाहरू (${sections.length})`
                      : `Chapter-wise Points (${sections.length})`}
                  </span>
                </h3>
                <div className="space-y-2">
                  {sections.map((section, idx) => {
                    const secKey = `${activeSummary.language}-sec-${idx}`;
                    const isOpen = Boolean(openSections[secKey]);
                    return (
                      <div
                        key={secKey}
                        className="rounded-lg border border-[#E4E0D8] bg-[#FAF9F6] overflow-hidden dark:border-[#2E2D2A] dark:bg-[#111110]"
                      >
                        <button
                          type="button"
                          onClick={() => toggleSection(secKey)}
                          aria-expanded={isOpen}
                          className="flex w-full items-center justify-between gap-2 px-3.5 py-2.5 text-left hover:bg-[#F2F0EB]/70 transition-colors dark:hover:bg-[#1C1B19]"
                        >
                          <div className="flex items-center gap-2 min-w-0">
                            <span className="font-mono text-[11px] tabular-nums text-[#78716C] shrink-0">
                              {String(idx + 1).padStart(2, '0')}
                            </span>
                            <span className="text-sm font-medium text-[#1C1917] dark:text-[#F5F5F4] truncate">
                              <MathText text={section.title} />
                            </span>
                          </div>
                          <div className="flex items-center gap-2 shrink-0">
                            {section.page !== null && (
                              <span className="rounded bg-[#E4E0D8]/70 px-1.5 py-0.5 font-mono text-[10px] tabular-nums text-[#57534E] dark:bg-[#2E2D2A] dark:text-[#D6D3D1]">
                                p.{section.page}
                              </span>
                            )}
                            <ChevronDown
                              className={`h-4 w-4 text-[#78716C] transition-transform duration-150 ${
                                isOpen ? 'rotate-180' : ''
                              }`}
                            />
                          </div>
                        </button>
                        {isOpen && section.points.length > 0 && (
                          <ul className="border-t border-[#E4E0D8] px-3.5 py-3 space-y-2 text-sm text-[#1C1917] dark:border-[#2E2D2A] dark:text-[#E7E5E4]">
                            {section.points.map((point, pIdx) => (
                              <li key={pIdx} className="flex items-start gap-2.5 leading-relaxed">
                                <span className="mt-2 h-1.5 w-1.5 shrink-0 rounded-full bg-[#1E3A8A] dark:bg-[#60A5FA]" />
                                <span><MathText text={point} /></span>
                              </li>
                            ))}
                          </ul>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            ) : (
              activeSummary.keyPoints.length > 0 && (
                <div className="space-y-2.5">
                  <h3 className="inline-flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-[#57534E] dark:text-[#A8A29E]">
                    <ListChecks className="h-3.5 w-3.5 text-[#1E3A8A] dark:text-[#60A5FA]" />
                    <span>{isNe ? 'मुख्य बुँदाहरू' : 'Key Points'}</span>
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
              )
            )}

            {/* 3. Formulas */}
            {formulas.length > 0 && (
              <div className="space-y-2.5">
                <h3 className="inline-flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-[#57534E] dark:text-[#A8A29E]">
                  <FlaskConical className="h-3.5 w-3.5 text-[#1E3A8A] dark:text-[#60A5FA]" />
                  <span>
                    {isNe ? `सूत्रहरू (${formulas.length})` : `Formulas (${formulas.length})`}
                  </span>
                </h3>
                <div className="grid grid-cols-1 gap-2.5">
                  {formulas.map((formula, idx) => (
                    <div
                      key={idx}
                      className="rounded-lg border border-[#E4E0D8] bg-[#FAF9F6] p-3.5 space-y-1.5 dark:border-[#2E2D2A] dark:bg-[#111110]"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <h4 className="text-xs font-semibold text-[#1E3A8A] dark:text-[#60A5FA]">
                          <MathText text={formula.name} />
                        </h4>
                        {formula.page !== null && (
                          <span className="rounded bg-[#E4E0D8]/70 px-1.5 py-0.5 font-mono text-[10px] tabular-nums text-[#57534E] shrink-0 dark:bg-[#2E2D2A] dark:text-[#D6D3D1]">
                            p.{formula.page}
                          </span>
                        )}
                      </div>
                      <div className="rounded-md bg-white border border-[#E4E0D8] px-3 py-2 text-sm font-medium text-[#1C1917] overflow-x-auto dark:bg-[#181817] dark:border-[#2E2D2A] dark:text-[#F5F5F4]">
                        <MathText text={formula.expression} />
                      </div>
                      {formula.symbols && (
                        <p className="text-xs leading-relaxed text-[#44403C] dark:text-[#D6D3D1]">
                          <span className="font-medium">{isNe ? 'चिन्ह: ' : 'Symbols: '}</span>
                          <MathText text={formula.symbols} />
                        </p>
                      )}
                      {formula.whenToUse && (
                        <p className="text-xs leading-relaxed text-[#66615B] dark:text-[#A8A29E]">
                          <span className="font-medium">{isNe ? 'प्रयोग: ' : 'When to use: '}</span>
                          <MathText text={formula.whenToUse} />
                        </p>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* 4. Definitions */}
            {definitions.length > 0 && (
              <div className="space-y-2.5">
                <h3 className="inline-flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-[#57534E] dark:text-[#A8A29E]">
                  <BookOpen className="h-3.5 w-3.5 text-[#1E3A8A] dark:text-[#60A5FA]" />
                  <span>{isNe ? 'महत्वपूर्ण परिभाषाहरू' : 'Definitions'}</span>
                </h3>
                <dl className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  {definitions.map((item, idx) => (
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

            {/* 5. Practice Questions (answer outlines collapsed by default) */}
            {questions.length > 0 ? (
              <div className="space-y-2.5">
                <h3 className="inline-flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-[#57534E] dark:text-[#A8A29E]">
                  <GraduationCap className="h-3.5 w-3.5 text-[#1E3A8A] dark:text-[#60A5FA]" />
                  <span>
                    {isNe
                      ? `अभ्यास प्रश्नहरू (${questions.length})`
                      : `Practice Questions (${questions.length})`}
                  </span>
                </h3>
                <div className="space-y-2">
                  {questions.map((q, idx) => {
                    const ansKey = `${activeSummary.language}-ans-${idx}`;
                    const isOpen = Boolean(openAnswers[ansKey]);
                    return (
                      <div
                        key={ansKey}
                        className="rounded-lg border border-[#E4E0D8] bg-[#FAF9F6] overflow-hidden dark:border-[#2E2D2A] dark:bg-[#111110]"
                      >
                        <div className="p-3.5 space-y-2">
                          <div className="flex items-start justify-between gap-2">
                            <p className="text-sm font-medium leading-snug text-[#1C1917] dark:text-[#F5F5F4]">
                              <span className="font-mono text-xs tabular-nums text-[#78716C] mr-1.5">
                                {idx + 1}.
                              </span>
                              <MathText text={q.question} />
                            </p>
                            <span className="rounded bg-[#E4E0D8]/80 px-2 py-0.5 text-[10px] font-medium text-[#44403C] shrink-0 dark:bg-[#2E2D2A] dark:text-[#D6D3D1]">
                              {getQuestionTypeLabel(q.type, isNe)}
                            </span>
                          </div>
                          {q.answerOutline.length > 0 && (
                            <button
                              type="button"
                              onClick={() => toggleAnswer(ansKey)}
                              aria-expanded={isOpen}
                              className="inline-flex items-center gap-1 text-xs font-medium text-[#1E3A8A] hover:underline dark:text-[#60A5FA]"
                            >
                              <ChevronDown
                                className={`h-3.5 w-3.5 transition-transform duration-150 ${
                                  isOpen ? 'rotate-180' : ''
                                }`}
                              />
                              <span>
                                {isOpen
                                  ? isNe
                                    ? 'उत्तर रूपरेखा लुकाउनुहोस्'
                                    : 'Hide answer outline'
                                  : isNe
                                  ? 'उत्तर रूपरेखा हेर्नुहोस्'
                                  : 'Show answer outline'}
                              </span>
                            </button>
                          )}
                        </div>
                        {isOpen && q.answerOutline.length > 0 && (
                          <ol className="border-t border-[#E4E0D8] bg-white px-3.5 py-3 space-y-1.5 text-xs text-[#44403C] dark:border-[#2E2D2A] dark:bg-[#181817] dark:text-[#D6D3D1]">
                            {q.answerOutline.map((step, sIdx) => (
                              <li key={sIdx} className="flex items-start gap-2 leading-relaxed">
                                <span className="font-mono text-[11px] tabular-nums text-[#78716C] shrink-0">
                                  {sIdx + 1}.
                                </span>
                                <span><MathText text={step} /></span>
                              </li>
                            ))}
                          </ol>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            ) : (
              activeSummary.examTopics.length > 0 && (
                <div className="space-y-2.5">
                  <h3 className="inline-flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-[#57534E] dark:text-[#A8A29E]">
                    <GraduationCap className="h-3.5 w-3.5 text-[#1E3A8A] dark:text-[#60A5FA]" />
                    <span>{isNe ? 'परीक्षामा आउन सक्ने विषयहरू' : 'Exam Topics'}</span>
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
              )
            )}

            {/* Footer Metadata + Actions */}
            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[#E4E0D8] pt-4 dark:border-[#2E2D2A]">
              <p className="text-[11px] font-mono text-[#78716C] dark:text-[#A8A29E]">
                {activeSummary.modelUsed || 'gemini-helium'}
                {activeSummary.usedFallback ? ' (fallback)' : ''} · v{activeSummary.promptVersion ?? 1} ·{' '}
                {isNe ? 'सुरक्षित' : 'Saved'} {formatDate(activeSummary.updatedAt)}
              </p>

              <div className="flex flex-wrap items-center gap-2">
                <Button type="button" variant="outline" size="sm" onClick={handleCopy}>
                  {copied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                  {copied ? (isNe ? 'कपी भयो' : 'Copied') : isNe ? 'कपी' : 'Copy'}
                </Button>
                {activeSummary.canRegenerate && (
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
                )}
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
                ? 'यस नोटको नेपाली सारांश तयार छैन। एक क्लिकमा अध्याय-अनुसार बुँदा, सूत्र, परिभाषा र अभ्यास प्रश्न निकाल्नुहोस् — यो डेटाबेसमा सुरक्षित हुन्छ।'
                : 'No saved English summary yet. Extract chapter-wise points, formulas, definitions & practice questions in one click — saved for instant reuse.'}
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

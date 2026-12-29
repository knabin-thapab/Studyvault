'use client';

import { Suspense, useCallback, useEffect, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import Link from 'next/link';
import {
  Download,
  ExternalLink,
  FileText,
  FolderPlus,
  Link2,
  Loader2,
  AlertCircle,
} from 'lucide-react';
import { toast } from 'sonner';
import { SiteHeader } from '../../components/layout/site-header';
import { SiteFooter } from '../../components/layout/site-footer';
import { PdfViewer } from '../../components/documents/pdf-viewer';
import { Button } from '../../components/ui/button';
import { Input } from '../../components/ui/input';
import { useAuth } from '../../components/providers/auth-provider';
import { authFetch } from '../../src/lib/firebase';
import { formatBytes } from '../../src/lib/format';

interface FetchedPdfResult {
  mode: 'pdf' | 'html';
  mimeType?: string;
  title: string;
  author: string;
  fileName: string;
  pageCount: number;
  sizeBytes: number;
  resolvedUrl: string;
  previewUrl: string;
  downloadUrl: string;
}

interface CandidateResult {
  mode: 'candidates';
  pageUrl: string;
  candidates: { url: string; label: string }[];
  canViewAsHtml?: boolean;
}

function LinkDownloaderInner() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { appUser, profile, refreshProfile } = useAuth();

  const initialUrl = searchParams.get('url') ?? '';
  const [urlInput, setUrlInput] = useState(initialUrl);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pdfResult, setPdfResult] = useState<FetchedPdfResult | null>(null);
  const [candidatesResult, setCandidatesResult] = useState<CandidateResult | null>(null);

  const runFetch = useCallback(async (targetUrl: string, preferHtml = false) => {
    const trimmed = targetUrl.trim();
    if (!trimmed) return;
    setLoading(true);
    setError(null);
    setPdfResult(null);
    setCandidatesResult(null);

    try {
      const res = await fetch('/api/fetch-pdf', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ url: trimmed, preferHtml }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || 'Could not fetch a document from that link.');
        return;
      }
      if (data.mode === 'candidates') {
        setCandidatesResult(data);
      } else {
        setPdfResult(data);
      }
    } catch {
      setError('Network error while checking that URL. Please try again.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (initialUrl) {
      queueMicrotask(() => {
        void runFetch(initialUrl);
      });
    }
  }, [initialUrl, runFetch]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    void runFetch(urlInput);
  };

  const handleSaveToVault = async () => {
    if (!pdfResult) return;
    if (!appUser) {
      toast.info('Sign in to save this PDF to your private vault.');
      router.push(`/login?next=${encodeURIComponent(`/download?url=${encodeURIComponent(pdfResult.resolvedUrl)}`)}`);
      return;
    }

    setSaving(true);
    try {
      const res = await authFetch('/api/documents/import', {
        method: 'POST',
        body: JSON.stringify({
          sourceUrl: pdfResult.resolvedUrl,
          preferHtml: pdfResult.mode === 'html',
          title: pdfResult.title || pdfResult.fileName.replace(/\.(pdf|html|htm)$/i, ''),
          subject: 'General Studies',
          university: profile?.university || 'Imported from Web',
          semester: profile?.semester || 'Current Semester',
          visibility: 'private',
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        toast.error(data.error || 'Could not save PDF to vault.');
        return;
      }
      await refreshProfile();
      toast.success('Saved privately to your StudyVault.');
      router.push(`/documents/${data.document.id}`);
    } catch {
      toast.error('Unable to save document right now.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="mx-auto max-w-6xl w-full px-6 py-10 sm:py-14 space-y-8">
      <div className="max-w-2xl space-y-1.5">
        <h1 className="font-serif text-3xl sm:text-4xl font-semibold tracking-tight text-[#1C1917] dark:text-[#F5F5F4] text-balance">
          Paste PDF or HTML Link
        </h1>
        <p className="text-sm text-[#66615B] dark:text-[#A8A29E]">
          Direct PDF, HTML (.html), Chrome, Drive, Dropbox, GitHub, or arXiv link.
        </p>
      </div>

      <form onSubmit={handleSubmit} className="flex flex-col sm:flex-row gap-3 max-w-3xl">
        <div className="relative flex-1">
          <Link2 className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[#78716C]" />
          <Input
            type="text"
            required
            value={urlInput}
            onChange={(e) => setUrlInput(e.target.value)}
            placeholder="https://…"
            className="h-12 pl-10 bg-white dark:bg-[#181817]"
          />
        </div>
        <Button type="submit" size="lg" className="h-12 px-7" disabled={loading}>
          {loading ? (
            <>
              <Loader2 className="h-4 w-4 animate-spin" />
              Loading…
            </>
          ) : (
            'Open Link'
          )}
        </Button>
      </form>

      {error && (
        <div className="max-w-3xl rounded-lg border border-[#FECACA] bg-[#FEF2F2] p-5 flex items-start gap-3 dark:border-[#7F1D1D] dark:bg-[#450A0A]/40">
          <AlertCircle className="h-5 w-5 text-[#B91C1C] shrink-0 mt-0.5" />
          <div className="space-y-1.5 text-sm text-[#991B1B] dark:text-[#FCA5A5]">
            <p>{error}</p>
            <p className="text-xs opacity-90">
              If the file requires login, download it in Chrome and{' '}
              <Link href="/upload" className="underline font-medium">
                upload it here
              </Link>
              .
            </p>
          </div>
        </div>
      )}

      {candidatesResult && (
        <div className="max-w-3xl rounded-lg border border-[#E4E0D8] bg-white p-6 space-y-4 dark:border-[#2E2D2A] dark:bg-[#181817]">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="min-w-0">
              <h2 className="font-serif text-xl font-medium text-[#1C1917] dark:text-[#F5F5F4]">
                Found {candidatesResult.candidates.length} PDF links on this page
              </h2>
              <p className="text-xs text-[#66615B] dark:text-[#A8A29E] truncate mt-1">
                {candidatesResult.pageUrl}
              </p>
            </div>
            {candidatesResult.canViewAsHtml && (
              <Button
                variant="outline"
                size="sm"
                onClick={() => void runFetch(candidatesResult.pageUrl, true)}
              >
                View page as HTML
              </Button>
            )}
          </div>
          <div className="divide-y divide-[#E4E0D8] border-t border-[#E4E0D8] dark:divide-[#2E2D2A] dark:border-[#2E2D2A]">
            {candidatesResult.candidates.map((cand) => (
              <div
                key={cand.url}
                className="flex flex-wrap items-center justify-between gap-3 py-3.5"
              >
                <div className="flex items-start gap-2.5 min-w-0 flex-1">
                  <FileText className="h-4 w-4 text-[#1E3A8A] dark:text-[#60A5FA] mt-0.5 shrink-0" />
                  <div className="min-w-0">
                    <p className="text-sm font-medium text-[#1C1917] dark:text-[#F5F5F4] truncate">
                      {cand.label}
                    </p>
                    <p className="text-xs text-[#66615B] dark:text-[#A8A29E] truncate">
                      {cand.url}
                    </p>
                  </div>
                </div>
                <Button
                  size="sm"
                  onClick={() => {
                    setUrlInput(cand.url);
                    void runFetch(cand.url);
                  }}
                >
                  Open PDF
                </Button>
              </div>
            ))}
          </div>
        </div>
      )}

      {pdfResult && (
        <div className="space-y-5">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 rounded-lg border border-[#E4E0D8] bg-white p-5 dark:border-[#2E2D2A] dark:bg-[#181817]">
            <div className="min-w-0 space-y-1">
              <h2 className="font-serif text-xl font-semibold text-[#1C1917] dark:text-[#F5F5F4] truncate">
                {pdfResult.title}
              </h2>
              <p className="text-xs font-mono tabular-nums text-[#66615B] dark:text-[#A8A29E]">
                {pdfResult.fileName} · {pdfResult.pageCount} pages · {formatBytes(pdfResult.sizeBytes)}
                {pdfResult.author ? ` · ${pdfResult.author}` : ''}
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2.5 shrink-0">
              <Button asChild>
                <a href={pdfResult.downloadUrl} download={pdfResult.fileName}>
                  <Download className="h-4 w-4" />
                  {pdfResult.mode === 'html' ? 'Download HTML' : 'Download PDF'}
                </a>
              </Button>
              <Button variant="outline" onClick={handleSaveToVault} disabled={saving}>
                {saving ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <FolderPlus className="h-4 w-4" />
                )}
                Save to Vault
              </Button>
              <Button asChild variant="ghost" size="sm">
                <a href={pdfResult.resolvedUrl} target="_blank" rel="noopener noreferrer">
                  <ExternalLink className="h-4 w-4" />
                  Source
                </a>
              </Button>
            </div>
          </div>

          <PdfViewer
            previewUrl={pdfResult.previewUrl}
            downloadUrl={pdfResult.downloadUrl}
            title={pdfResult.title}
            fileName={pdfResult.fileName}
            mimeType={pdfResult.mimeType}
            storageKey={pdfResult.resolvedUrl}
          />
        </div>
      )}
    </div>
  );
}

export default function DownloadFromLinkPage() {
  return (
    <div className="min-h-screen flex flex-col">
      <SiteHeader />
      <main className="flex-1">
        <Suspense
          fallback={
            <div className="mx-auto max-w-6xl px-6 py-14 text-sm text-[#66615B]">
              Loading link downloader…
            </div>
          }
        >
          <LinkDownloaderInner />
        </Suspense>
      </main>
      <SiteFooter />
    </div>
  );
}

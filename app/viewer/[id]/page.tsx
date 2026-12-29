'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useParams, useSearchParams } from 'next/navigation';
import { ArrowLeft, Loader2, Lock } from 'lucide-react';
import { SiteHeader } from '../../../components/layout/site-header';
import { PdfViewer } from '../../../components/documents/pdf-viewer';
import { Button } from '../../../components/ui/button';
import { useAuth } from '../../../components/providers/auth-provider';
import { authFetch } from '../../../src/lib/firebase';
import { formatBytes } from '../../../src/lib/format';

export default function ViewerPage() {
  const params = useParams<{ id: string }>();
  const searchParams = useSearchParams();
  const { appUser, loading: authLoading } = useAuth();
  const token = searchParams.get('token') ?? '';
  const saveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [meta, setMeta] = useState<{
    id: number;
    title: string;
    fileName: string;
    mimeType?: string;
    fileSizeBytes: number;
    courseCode: string;
    university: string;
    lastPage?: number;
  } | null>(null);
  const [urls, setUrls] = useState<{ previewUrl: string; downloadUrl: string | null } | null>(null);

  useEffect(() => {
    if (authLoading) return;
    let active = true;
    const paramsQs = new URLSearchParams();
    if (token) paramsQs.set('token', token);
    paramsQs.set('details', '0');
    const qs = `?${paramsQs.toString()}`;
    const load = async () => {
      if (!active) return;
      setLoading(true);
      setError(null);
      try {
        const res = appUser
          ? await authFetch(`/api/documents/${params.id}${qs}`, {}, false)
          : await fetch(`/api/documents/${params.id}${qs}`);
        const data = await res.json();
        if (!active) return;
        if (!res.ok) {
          setError(data.error || 'Unable to open PDF viewer.');
          return;
        }
        setMeta(data.document);
        setUrls(data.urls);
      } catch {
        if (active) setError('Network error while loading document.');
      } finally {
        if (active) setLoading(false);
      }
    };
    void load();
    return () => {
      active = false;
      if (saveTimerRef.current) clearTimeout(saveTimerRef.current);
    };
  }, [appUser, authLoading, params.id, token]);

  const handlePageChange = useCallback(
    (page: number) => {
      if (!appUser) return;
      if (saveTimerRef.current) clearTimeout(saveTimerRef.current);
      saveTimerRef.current = setTimeout(() => {
        void authFetch(`/api/documents/${params.id}/progress`, {
          method: 'POST',
          body: JSON.stringify({ page, shareToken: token }),
        }).catch(() => {});
      }, 600);
    },
    [appUser, params.id, token]
  );

  return (
    <div className="min-h-screen flex flex-col bg-[#FAF9F6] dark:bg-[#111110]">
      <SiteHeader />
      <main className="flex-1 mx-auto w-full max-w-6xl px-2 py-2.5 sm:px-6 sm:py-6 space-y-2.5 sm:space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-1.5 sm:gap-3 px-1 sm:px-0">
          <div className="min-w-0">
            <Link
              href={`/documents/${params.id}${token ? `?token=${encodeURIComponent(token)}` : ''}`}
              className="inline-flex items-center gap-1.5 text-xs text-[#66615B] hover:text-[#1C1917] dark:text-[#A8A29E] dark:hover:text-[#F5F5F4]"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              Back to details
            </Link>
            {meta && (
              <h1 className="font-serif text-base sm:text-2xl font-semibold text-[#1C1917] dark:text-[#F5F5F4] truncate mt-0.5 sm:mt-1">
                {meta.title}
              </h1>
            )}
          </div>
          {meta && (
            <p className="text-[11px] sm:text-xs font-mono tabular-nums text-[#66615B] dark:text-[#A8A29E]">
              {meta.courseCode ? `${meta.courseCode} · ` : ''}
              {formatBytes(meta.fileSizeBytes)}
              {meta.lastPage && meta.lastPage > 1 ? ` · Resumed p.${meta.lastPage}` : ''}
            </p>
          )}
        </div>

        {loading ? (
          <div className="flex items-center justify-center py-28 text-sm text-[#66615B]">
            <Loader2 className="h-5 w-5 animate-spin mr-2" />
            Preparing viewer…
          </div>
        ) : error || !urls || !meta ? (
          <div className="max-w-md mx-auto rounded-lg border border-[#E4E0D8] bg-white p-8 text-center space-y-4 my-12 dark:border-[#2E2D2A] dark:bg-[#181817]">
            <Lock className="h-7 w-7 mx-auto text-[#66615B]" />
            <p className="text-sm text-[#66615B] dark:text-[#A8A29E]">{error}</p>
            <Button asChild size="sm">
              <Link href="/explore">Return to library</Link>
            </Button>
          </div>
        ) : (
          <PdfViewer
            previewUrl={urls.previewUrl}
            downloadUrl={urls.downloadUrl}
            title={meta.title}
            fileName={meta.fileName}
            mimeType={meta.mimeType}
            initialPage={meta.lastPage || 1}
            documentId={meta.id}
            shareToken={token}
            isAuthenticated={Boolean(appUser)}
            onPageChange={handlePageChange}
          />
        )}
      </main>
    </div>
  );
}

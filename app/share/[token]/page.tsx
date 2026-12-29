'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { Loader2, Lock } from 'lucide-react';
import { SiteHeader } from '../../../components/layout/site-header';
import { SiteFooter } from '../../../components/layout/site-footer';
import { PdfViewer } from '../../../components/documents/pdf-viewer';
import { Button } from '../../../components/ui/button';
import { formatBytes, formatDate } from '../../../src/lib/format';

export default function SharedLinkPage() {
  const params = useParams<{ token: string }>();
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [doc, setDoc] = useState<{
    id: number;
    title: string;
    fileName: string;
    mimeType?: string;
    fileSizeBytes: number;
    pageCount: number;
    subject: string;
    university: string;
    uploaderName: string;
  } | null>(null);
  const [shareMeta, setShareMeta] = useState<{
    label: string;
    allowDownload: boolean;
    expiresAt: string | null;
  } | null>(null);
  const [urls, setUrls] = useState<{ previewUrl: string; downloadUrl: string | null } | null>(null);

  useEffect(() => {
    fetch(`/api/share/${encodeURIComponent(params.token)}`)
      .then(async (res) => {
        const data = await res.json();
        if (!res.ok) {
          setError(data.error || 'This link is invalid or expired.');
          return;
        }
        setDoc(data.document);
        setShareMeta(data.shareLink);
        setUrls(data.urls);
      })
      .catch(() => setError('Unable to open sharing link.'))
      .finally(() => setLoading(false));
  }, [params.token]);

  return (
    <div className="min-h-screen flex flex-col">
      <SiteHeader />
      <main className="flex-1 mx-auto w-full max-w-6xl px-6 py-10 space-y-6">
        {loading ? (
          <div className="flex items-center justify-center py-24 text-sm text-[#66615B]">
            <Loader2 className="h-5 w-5 animate-spin mr-2" />
            Verifying sharing link…
          </div>
        ) : error || !doc || !urls ? (
          <div className="max-w-md mx-auto rounded-lg border border-[#E4E0D8] bg-white p-10 text-center space-y-4 dark:border-[#2E2D2A] dark:bg-[#181817]">
            <Lock className="h-8 w-8 mx-auto text-[#66615B]" />
            <h1 className="font-serif text-2xl font-semibold text-[#1C1917] dark:text-[#F5F5F4]">
              Link unavailable
            </h1>
            <p className="text-sm text-[#66615B] dark:text-[#A8A29E]">{error}</p>
            <Button asChild size="sm">
              <Link href="/explore">Explore public library</Link>
            </Button>
          </div>
        ) : (
          <>
            <div className="space-y-1.5">
              <p className="text-xs text-[#66615B] dark:text-[#A8A29E]">
                Shared document · {doc.uploaderName}
                {shareMeta?.expiresAt ? ` · Expires ${formatDate(shareMeta.expiresAt)}` : ''}
              </p>
              <h1 className="font-serif text-2xl sm:text-3xl font-semibold text-[#1C1917] dark:text-[#F5F5F4]">
                {doc.title}
              </h1>
              <p className="text-xs font-mono tabular-nums text-[#66615B] dark:text-[#A8A29E]">
                {doc.subject} · {doc.university} · {doc.pageCount}p · {formatBytes(doc.fileSizeBytes)}
                {!shareMeta?.allowDownload ? ' · View only' : ''}
              </p>
            </div>
            <PdfViewer
              previewUrl={urls.previewUrl}
              downloadUrl={urls.downloadUrl}
              title={doc.title}
              fileName={doc.fileName}
              mimeType={doc.mimeType}
              shareToken={params.token}
            />
          </>
        )}
      </main>
      <SiteFooter />
    </div>
  );
}

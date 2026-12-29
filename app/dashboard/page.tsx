'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { FileText, Link2, Upload } from 'lucide-react';
import { AppShell } from '../../components/layout/app-shell';
import { DocumentCard, type DocumentSummary } from '../../components/documents/document-card';
import { HeroSearch } from '../../components/home/hero-search';
import { Button } from '../../components/ui/button';
import { useAuth } from '../../components/providers/auth-provider';
import { authFetch } from '../../src/lib/firebase';
import { formatBytes } from '../../src/lib/format';

interface DashboardData {
  storage: {
    usedBytes: number;
    quotaBytes: number;
    totalUploads: number;
    privateCount: number;
    unlistedCount: number;
    publicCount: number;
    totalDownloadsReceived: number;
  };
  recentlyViewed: DocumentSummary[];
  recentlyDownloaded: DocumentSummary[];
  myUploads: DocumentSummary[];
  privateVault: DocumentSummary[];
  favorites: DocumentSummary[];
  popularMaterials: DocumentSummary[];
  recommended: DocumentSummary[];
}

function Section({
  title,
  href,
  docs,
  emptyText,
}: {
  title: string;
  href?: string;
  docs: DocumentSummary[];
  emptyText: string;
}) {
  return (
    <section className="space-y-4">
      <div className="flex items-center justify-between border-b border-[#E4E0D8] pb-2.5 dark:border-[#2E2D2A]">
        <h2 className="font-serif text-xl font-medium text-[#1C1917] dark:text-[#F5F5F4]">
          {title}
        </h2>
        {href && (
          <Link
            href={href}
            className="text-xs font-medium text-[#1E3A8A] hover:underline dark:text-[#60A5FA]"
          >
            View all
          </Link>
        )}
      </div>

      {docs.length === 0 ? (
        <p className="text-sm text-[#66615B] dark:text-[#A8A29E] py-4">{emptyText}</p>
      ) : (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {docs.map((d) => (
            <DocumentCard key={`${title}-${d.id}`} doc={d} compact />
          ))}
        </div>
      )}
    </section>
  );
}

export default function DashboardPage() {
  const { appUser, profile } = useAuth();
  const [data, setData] = useState<DashboardData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!appUser) return;
    let active = true;
    authFetch('/api/dashboard')
      .then(async (res) => {
        if (!res.ok) throw new Error('Failed to load dashboard');
        const json = await res.json();
        if (active) setData(json);
      })
      .catch(() => {
        if (active) setError('Could not load dashboard metrics.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [appUser]);

  return (
    <AppShell
      title={`Welcome, ${profile?.displayName || 'Student'}`}
      breadcrumb="Workspace / Dashboard"
      actions={
        <div className="flex items-center gap-2">
          <Button asChild variant="outline" size="sm">
            <Link href="/open">
              <FileText className="h-4 w-4" />
              <span className="hidden sm:inline">Quick Open</span>
              <span className="sm:hidden">Open</span>
            </Link>
          </Button>
          <Button asChild variant="outline" size="sm" className="hidden sm:inline-flex">
            <Link href="/download">
              <Link2 className="h-4 w-4" />
              Paste Link
            </Link>
          </Button>
          <Button asChild size="sm">
            <Link href="/upload">
              <Upload className="h-4 w-4" />
              <span className="hidden sm:inline">Upload PDF</span>
              <span className="sm:hidden">Upload</span>
            </Link>
          </Button>
        </div>
      }
    >
      <div className="space-y-8 sm:space-y-10">
        {/* Unified Search Library & External Link Bar */}
        <section className="rounded-xl border border-[#E4E0D8] bg-white p-4 sm:p-6 space-y-3 dark:border-[#2E2D2A] dark:bg-[#181817]">
          <div className="space-y-1">
            <h2 className="font-serif text-lg sm:text-xl font-medium text-[#1C1917] dark:text-[#F5F5F4]">
              Search PDFs or paste a link
            </h2>
            <p className="text-xs text-[#66615B] dark:text-[#A8A29E]">
              Search your private vault and public library, or paste any Drive, Dropbox, GitHub, arXiv, or Chrome PDF link.
            </p>
          </div>
          <HeroSearch defaultMode="search" fullWidth />
        </section>

        {loading ? (
          <div className="space-y-6">
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
              {[1, 2, 3, 4].map((i) => (
                <div
                  key={i}
                  className="h-24 rounded-lg border border-[#E4E0D8] bg-white dark:border-[#2E2D2A] dark:bg-[#181817] animate-pulse"
                />
              ))}
            </div>
          </div>
        ) : error || !data ? (
          <p className="text-sm text-[#B91C1C]">{error || 'Dashboard unavailable.'}</p>
        ) : (
          <div className="space-y-10">
            {/* Real Storage & Activity Summary Strip */}
            <div className="grid grid-cols-2 divide-x divide-[#E4E0D8] rounded-lg border border-[#E4E0D8] bg-white sm:grid-cols-4 dark:divide-[#2E2D2A] dark:border-[#2E2D2A] dark:bg-[#181817]">
            <div className="p-5">
              <p className="text-xs text-[#66615B] dark:text-[#A8A29E]">My uploads</p>
              <p className="mt-1 font-mono text-2xl font-medium tabular-nums">
                {data.storage.totalUploads}
              </p>
            </div>
            <div className="p-5">
              <p className="text-xs text-[#66615B] dark:text-[#A8A29E]">Private vault</p>
              <p className="mt-1 font-mono text-2xl font-medium tabular-nums">
                {data.storage.privateCount}
              </p>
            </div>
            <div className="p-5 border-t sm:border-t-0 border-[#E4E0D8] dark:border-[#2E2D2A]">
              <p className="text-xs text-[#66615B] dark:text-[#A8A29E]">Saved favorites</p>
              <p className="mt-1 font-mono text-2xl font-medium tabular-nums">
                {data.favorites.length}
              </p>
            </div>
            <div className="p-5 border-t sm:border-t-0 border-[#E4E0D8] dark:border-[#2E2D2A]">
              <p className="text-xs text-[#66615B] dark:text-[#A8A29E]">Storage used</p>
              <p className="mt-1 font-mono text-xl font-medium tabular-nums">
                {formatBytes(data.storage.usedBytes)}
              </p>
              <p className="text-[11px] font-mono text-[#66615B] dark:text-[#A8A29E]">
                of {formatBytes(data.storage.quotaBytes)}
              </p>
            </div>
          </div>

          <Section
            title="Recently Viewed"
            docs={data.recentlyViewed}
            emptyText="Documents you open in the viewer will appear here."
          />

          <Section
            title="Recently Downloaded"
            docs={data.recentlyDownloaded}
            emptyText="PDFs you download while signed in are tracked here."
          />

          <Section
            title="My Private Vault"
            href="/vault"
            docs={data.privateVault}
            emptyText="You have no private PDFs yet. Upload personal notes to store them securely."
          />

          <Section
            title="My Uploads"
            href="/uploads"
            docs={data.myUploads}
            emptyText="You have not uploaded any PDFs yet."
          />

          <Section
            title="Saved Favorites"
            href="/favorites"
            docs={data.favorites}
            emptyText="Bookmark study documents while browsing to keep them here."
          />

          <Section
            title="Popular Study Materials"
            href="/explore?sort=downloaded"
            docs={data.popularMaterials}
            emptyText="No public documents available yet."
          />

          <Section
            title="Recommended For You"
            href="/explore"
            docs={data.recommended}
            emptyText="Add your university in Profile settings to tailor recommendations."
          />
        </div>
      )}
      </div>
    </AppShell>
  );
}

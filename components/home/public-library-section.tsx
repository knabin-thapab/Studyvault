'use client';

import { useState } from 'react';
import Link from 'next/link';
import { ArrowRight, Link2, Loader2, Upload } from 'lucide-react';
import { DocumentCard, type DocumentSummary } from '../documents/document-card';
import { Button } from '../ui/button';
import { getCategoryIcon } from '../../src/lib/category-icons';

export interface HomeCategoryItem {
  id: number;
  slug: string;
  name: string;
  description: string;
  publicCount: number;
  totalDownloads: number;
}

export function PublicLibrarySection({
  initialDocs,
  categories,
}: {
  initialDocs: DocumentSummary[];
  categories: HomeCategoryItem[];
}) {
  const [docs, setDocs] = useState<DocumentSummary[]>(initialDocs);
  const [activeCategory, setActiveCategory] = useState('');
  const [activeSort, setActiveSort] = useState<'newest' | 'downloaded' | 'popular'>('newest');
  const [loading, setLoading] = useState(false);

  const loadFiltered = async (nextCategory: string, nextSort: 'newest' | 'downloaded' | 'popular') => {
    setActiveCategory(nextCategory);
    setActiveSort(nextSort);
    setLoading(true);
    try {
      const params = new URLSearchParams({
        scope: 'public',
        pageSize: '6',
        sort: nextSort,
      });
      if (nextCategory) params.set('category', nextCategory);
      const res = await fetch(`/api/documents?${params.toString()}`);
      if (res.ok) {
        const data = await res.json();
        setDocs(data.documents ?? []);
      }
    } finally {
      setLoading(false);
    }
  };

  return (
    <>
      {/* Modern Interactive Categories Grid */}
      <section className="mx-auto max-w-6xl px-6 py-12 space-y-6">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div className="space-y-1">
            <h2 className="font-serif text-2xl font-semibold text-[#1C1917] dark:text-[#F5F5F4]">
              Categories
            </h2>
            <p className="text-sm text-[#66615B] dark:text-[#A8A29E]">
              Pick a category to filter public documents.
            </p>
          </div>
          {activeCategory && (
            <button
              type="button"
              onClick={() => void loadFiltered('', activeSort)}
              className="text-xs font-medium text-[#1E3A8A] hover:underline dark:text-[#60A5FA]"
            >
              Show all categories
            </button>
          )}
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {categories.map((cat) => {
            const Icon = getCategoryIcon(cat.slug);
            const selected = activeCategory === cat.slug;
            return (
              <button
                key={cat.id}
                type="button"
                onClick={() =>
                  void loadFiltered(selected ? '' : cat.slug, activeSort)
                }
                className={`group flex flex-col justify-between gap-3 rounded-xl border p-4 text-left transition-all ${
                  selected
                    ? 'border-[#1E3A8A] bg-[#EFF6FF]/60 dark:border-[#3B82F6] dark:bg-[#1E3A8A]/20'
                    : 'border-[#E4E0D8] bg-white hover:border-[#C8C2B6] hover:bg-[#FAF9F6] dark:border-[#2E2D2A] dark:bg-[#181817] dark:hover:border-[#44403C]'
                }`}
              >
                <div className="flex items-start justify-between gap-2 w-full">
                  <div
                    className={`flex h-9 w-9 items-center justify-center rounded-lg transition-colors ${
                      selected
                        ? 'bg-[#1E3A8A] text-white dark:bg-[#2563EB]'
                        : 'bg-[#F2F0EB] text-[#1E3A8A] group-hover:bg-[#E7E4DC] dark:bg-[#222220] dark:text-[#60A5FA]'
                    }`}
                  >
                    <Icon className="h-4 w-4" />
                  </div>
                  <span className="font-mono text-xs tabular-nums text-[#66615B] dark:text-[#A8A29E]">
                    {cat.publicCount} PDF{cat.publicCount === 1 ? '' : 's'}
                  </span>
                </div>
                <div className="space-y-0.5">
                  <h3 className="text-sm font-semibold text-[#1C1917] dark:text-[#F5F5F4]">
                    {cat.name}
                  </h3>
                  <p className="text-xs text-[#66615B] dark:text-[#A8A29E] line-clamp-1">
                    {cat.totalDownloads > 0
                      ? `${cat.totalDownloads} downloads`
                      : cat.description}
                  </p>
                </div>
              </button>
            );
          })}
        </div>
      </section>

      {/* Live Filterable Public PDFs */}
      <section className="border-t border-[#E4E0D8] bg-[#F2F0EB]/40 dark:border-[#2E2D2A] dark:bg-[#161615]">
        <div className="mx-auto max-w-6xl px-6 py-12 space-y-6">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div className="flex flex-wrap items-center gap-4">
              <h2 className="font-serif text-2xl font-semibold text-[#1C1917] dark:text-[#F5F5F4]">
                {activeCategory
                  ? categories.find((c) => c.slug === activeCategory)?.name ?? 'Public PDFs'
                  : 'Public PDFs'}
              </h2>
              <div className="inline-flex items-center gap-1 rounded-lg bg-[#E9E6DF] p-0.5 text-xs font-medium dark:bg-[#222220]">
                {(
                  [
                    ['newest', 'Newest'],
                    ['downloaded', 'Top Downloads'],
                    ['popular', 'Most Viewed'],
                  ] as const
                ).map(([key, label]) => (
                  <button
                    key={key}
                    type="button"
                    onClick={() => void loadFiltered(activeCategory, key)}
                    className={`rounded-md px-3 py-1.5 transition-colors whitespace-nowrap ${
                      activeSort === key
                        ? 'bg-white text-[#1C1917] shadow-sm dark:bg-[#181817] dark:text-[#F5F5F4]'
                        : 'text-[#57534E] hover:text-[#1C1917] dark:text-[#A8A29E]'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>

            <Link
              href={
                activeCategory
                  ? `/explore?category=${encodeURIComponent(activeCategory)}&sort=${activeSort}`
                  : `/explore?sort=${activeSort}`
              }
              className="inline-flex items-center gap-1.5 text-sm font-medium text-[#1E3A8A] hover:underline dark:text-[#60A5FA] whitespace-nowrap shrink-0"
            >
              Explore all
              <ArrowRight className="h-4 w-4" />
            </Link>
          </div>

          {loading && docs.length === 0 ? (
            <div className="flex items-center justify-center py-16 text-sm text-[#66615B]">
              <Loader2 className="h-5 w-5 animate-spin mr-2" />
              Updating…
            </div>
          ) : docs.length === 0 ? (
            <div className="rounded-xl border border-dashed border-[#D6D1C7] bg-white px-6 py-12 text-center space-y-4 dark:border-[#2E2D2A] dark:bg-[#181817]">
              <p className="text-sm text-[#57534E] dark:text-[#A8A29E]">
                {activeCategory
                  ? 'No public PDFs in this category yet.'
                  : 'No public PDFs uploaded yet. Paste a link or upload the first file.'}
              </p>
              <div className="flex flex-wrap items-center justify-center gap-3">
                <Button asChild size="sm">
                  <Link href="/download">
                    <Link2 className="h-4 w-4" />
                    Paste PDF Link
                  </Link>
                </Button>
                <Button asChild variant="outline" size="sm">
                  <Link href="/upload">
                    <Upload className="h-4 w-4" />
                    Upload PDF
                  </Link>
                </Button>
              </div>
            </div>
          ) : (
            <div
              className={`grid grid-cols-1 gap-6 sm:grid-cols-2 lg:grid-cols-3 transition-opacity duration-150 ${
                loading ? 'opacity-60 pointer-events-none' : 'opacity-100'
              }`}
            >
              {docs.map((doc) => (
                <DocumentCard key={doc.id} doc={doc} />
              ))}
            </div>
          )}
        </div>
      </section>
    </>
  );
}

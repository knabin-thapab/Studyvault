'use client';

import { useCallback, useEffect, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { ChevronLeft, ChevronRight, Link2, Search, SlidersHorizontal, X } from 'lucide-react';
import { DocumentCard, type DocumentSummary } from './document-card';
import { Button } from '../ui/button';
import { Input } from '../ui/input';
import { authFetch } from '../../src/lib/firebase';
import { getCategoryIcon } from '../../src/lib/category-icons';
import { useAuth } from '../providers/auth-provider';

interface CategoryItem {
  id: number;
  slug: string;
  name: string;
  publicCount: number;
  docCount?: number;
  totalDownloads?: number;
}

export function ExploreBrowser({
  heading = 'Explore PDFs',
  subheading = 'Browse and filter uploaded public documents.',
  basePath = '/explore',
}: {
  heading?: string;
  subheading?: string;
  basePath?: string;
}) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { appUser } = useAuth();

  const [categories, setCategories] = useState<CategoryItem[]>([]);
  const [allScopeTotal, setAllScopeTotal] = useState<number | null>(null);
  const [docs, setDocs] = useState<DocumentSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [pagination, setPagination] = useState({ page: 1, pageSize: 12, total: 0, totalPages: 1 });
  const [filtersOpen, setFiltersOpen] = useState(false);

  const [q, setQ] = useState(searchParams.get('q') ?? '');
  const [debouncedQ, setDebouncedQ] = useState(searchParams.get('q') ?? '');
  const [scope, setScope] = useState<'all' | 'public' | 'vault'>(() => {
    const paramScope = searchParams.get('scope');
    if (paramScope === 'all' || paramScope === 'public' || paramScope === 'vault') {
      return paramScope;
    }
    return basePath === '/search' ? 'all' : 'public';
  });
  const [category, setCategory] = useState(searchParams.get('category') ?? '');
  const [university, setUniversity] = useState(searchParams.get('university') ?? '');
  const [semester, setSemester] = useState(searchParams.get('semester') ?? '');
  const [size, setSize] = useState(searchParams.get('size') ?? '');
  const [date, setDate] = useState(searchParams.get('date') ?? '');
  const [sort, setSort] = useState(searchParams.get('sort') ?? 'newest');
  const [page, setPage] = useState(Number(searchParams.get('page') ?? '1') || 1);

  const effectiveScope: 'all' | 'public' | 'vault' = appUser ? scope : 'public';

  // Debounce live search input
  useEffect(() => {
    const t = setTimeout(() => {
      setDebouncedQ(q.trim());
    }, 200);
    return () => clearTimeout(t);
  }, [q]);

  useEffect(() => {
    let active = true;
    const url = `/api/categories?scope=${effectiveScope}`;
    const request = appUser
      ? authFetch(url, { cache: 'no-store' }, false)
      : fetch(url, { cache: 'no-store' });
    request
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (!active || !d) return;
        setCategories(d.categories ?? []);
        if (typeof d.totalCount === 'number') {
          setAllScopeTotal(d.totalCount);
        }
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [appUser, effectiveScope]);

  const fetchDocuments = useCallback(async () => {
    setLoading(true);
    setError(null);
    const params = new URLSearchParams();
    params.set('scope', effectiveScope);
    params.set('page', String(page));
    params.set('pageSize', '12');
    params.set('sort', sort);
    if (debouncedQ) params.set('q', debouncedQ);
    if (category) params.set('category', category);
    if (university.trim()) params.set('university', university.trim());
    if (semester.trim()) params.set('semester', semester.trim());
    if (size) params.set('size', size);
    if (date) params.set('date', date);

    try {
      const res = appUser
        ? await authFetch(`/api/documents?${params.toString()}`, {}, false)
        : await fetch(`/api/documents?${params.toString()}`);
      if (!res.ok) throw new Error('Unable to load documents.');
      const data = await res.json();
      setDocs(data.documents ?? []);
      setPagination(data.pagination ?? { page: 1, pageSize: 12, total: 0, totalPages: 1 });
    } catch {
      setError('Could not fetch documents. Please try again.');
    } finally {
      setLoading(false);
    }
  }, [appUser, category, date, debouncedQ, effectiveScope, page, semester, size, sort, university]);

  useEffect(() => {
    queueMicrotask(() => {
      void fetchDocuments();
    });
  }, [fetchDocuments]);

  const applyUrlSync = (overrides: Record<string, string | number>) => {
    const next = new URLSearchParams();
    const values = {
      q: q.trim(),
      scope: effectiveScope,
      category,
      university: university.trim(),
      semester: semester.trim(),
      size,
      date,
      sort,
      page: String(page),
      ...Object.fromEntries(Object.entries(overrides).map(([k, v]) => [k, String(v)])),
    };
    Object.entries(values).forEach(([k, v]) => {
      if (
        v &&
        !(k === 'page' && v === '1') &&
        !(k === 'sort' && v === 'newest') &&
        !(k === 'scope' && ((basePath === '/search' && v === 'all') || (basePath !== '/search' && v === 'public')))
      ) {
        next.set(k, v);
      }
    });
    const qs = next.toString();
    router.replace(qs ? `${basePath}?${qs}` : basePath, { scroll: false });
  };

  const handleSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = q.trim();
    if (/^(https?:\/\/|www\.)\S+/i.test(trimmed)) {
      const normalized = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
      router.push(`/download?url=${encodeURIComponent(normalized)}`);
      return;
    }
    setDebouncedQ(trimmed);
    setPage(1);
    applyUrlSync({ page: 1, q: trimmed });
  };

  const handleReset = () => {
    setQ('');
    setDebouncedQ('');
    setCategory('');
    setUniversity('');
    setSemester('');
    setSize('');
    setDate('');
    setSort('newest');
    setPage(1);
    router.replace(basePath, { scroll: false });
  };

  const activeFilters: { key: string; label: string; clear: () => void }[] = [];
  if (debouncedQ) {
    activeFilters.push({
      key: 'q',
      label: `Search: "${debouncedQ}"`,
      clear: () => {
        setQ('');
        setDebouncedQ('');
        setPage(1);
        applyUrlSync({ q: '', page: 1 });
      },
    });
  }
  if (category) {
    const catName = categories.find((c) => c.slug === category)?.name ?? category;
    activeFilters.push({
      key: 'category',
      label: catName,
      clear: () => {
        setCategory('');
        setPage(1);
        applyUrlSync({ category: '', page: 1 });
      },
    });
  }
  if (university.trim()) {
    activeFilters.push({
      key: 'university',
      label: `University: ${university.trim()}`,
      clear: () => {
        setUniversity('');
        setPage(1);
        applyUrlSync({ university: '', page: 1 });
      },
    });
  }
  if (semester.trim()) {
    activeFilters.push({
      key: 'semester',
      label: `Semester: ${semester.trim()}`,
      clear: () => {
        setSemester('');
        setPage(1);
        applyUrlSync({ semester: '', page: 1 });
      },
    });
  }
  if (size) {
    const labels: Record<string, string> = {
      small: 'Under 1 MB',
      medium: '1–5 MB',
      large: 'Over 5 MB',
    };
    activeFilters.push({
      key: 'size',
      label: labels[size] ?? size,
      clear: () => {
        setSize('');
        setPage(1);
        applyUrlSync({ size: '', page: 1 });
      },
    });
  }
  if (date) {
    const labels: Record<string, string> = {
      '7d': 'Past 7 days',
      '30d': 'Past 30 days',
      '365d': 'Past year',
    };
    activeFilters.push({
      key: 'date',
      label: labels[date] ?? date,
      clear: () => {
        setDate('');
        setPage(1);
        applyUrlSync({ date: '', page: 1 });
      },
    });
  }

  return (
    <div className="mx-auto max-w-6xl px-6 py-10 sm:py-14 space-y-7">
      <div className="max-w-2xl space-y-1.5">
        <h1 className="font-serif text-3xl sm:text-4xl font-semibold tracking-tight text-[#1C1917] dark:text-[#F5F5F4] text-balance">
          {heading}
        </h1>
        <p className="text-sm text-[#66615B] dark:text-[#A8A29E]">{subheading}</p>
      </div>

      {/* Live Search + Filter Toggle + External Link Shortcut */}
      <form onSubmit={handleSearchSubmit} className="flex flex-col gap-3 sm:flex-row sm:items-center">
        <div className="relative flex-1">
          <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[#78716C]" />
          <Input
            value={q}
            onChange={(e) => {
              setQ(e.target.value);
              setPage(1);
            }}
            placeholder="Search PDFs, notes, university — or paste an external link…"
            className="pl-10 h-11 bg-white dark:bg-[#181817]"
          />
          {q && (
            <button
              type="button"
              aria-label="Clear search"
              onClick={() => {
                setQ('');
                setDebouncedQ('');
                setPage(1);
                applyUrlSync({ q: '', page: 1 });
              }}
              className="absolute right-3 top-1/2 -translate-y-1/2 text-[#78716C] hover:text-[#1C1917] dark:hover:text-[#F5F5F4]"
            >
              <X className="h-4 w-4" />
            </button>
          )}
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <Button
            type="button"
            variant={filtersOpen ? 'default' : 'outline'}
            className="h-11"
            onClick={() => setFiltersOpen((v) => !v)}
          >
            <SlidersHorizontal className="h-4 w-4" />
            <span>Filters</span>
          </Button>
          <Button type="submit" className="h-11">
            {/^(https?:\/\/|www\.)\S+/i.test(q.trim()) ? (
              <>
                <Link2 className="h-4 w-4" />
                <span>Get PDF</span>
              </>
            ) : (
              'Search'
            )}
          </Button>
        </div>
      </form>

      {/* Signed-in Scope Switcher (Search Vault + Public together) */}
      {appUser && (
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="inline-flex items-center gap-1 rounded-lg bg-[#F2F0EB] p-1 text-xs font-medium dark:bg-[#222220]">
            {(
              [
                ['all', 'All PDFs'],
                ['public', 'Public'],
                ['vault', 'My Vault'],
              ] as const
            ).map(([k, label]) => (
              <button
                key={k}
                type="button"
                onClick={() => {
                  setScope(k);
                  setPage(1);
                  applyUrlSync({ scope: k, page: 1 });
                }}
                className={`rounded-md px-3 py-1.5 transition-colors ${
                  effectiveScope === k
                    ? 'bg-white text-[#1C1917] shadow-sm dark:bg-[#181817] dark:text-[#F5F5F4]'
                    : 'text-[#57534E] hover:text-[#1C1917] dark:text-[#A8A29E]'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={() => router.push('/download')}
            className="text-xs text-[#1E3A8A] dark:text-[#60A5FA]"
          >
            <Link2 className="h-3.5 w-3.5" />
            Paste external link
          </Button>
        </div>
      )}

      {/* Modern Icon Category Tabs with Real Live Counts */}
      <div className="flex items-center gap-2 overflow-x-auto pb-1">
        <button
          type="button"
          onClick={() => {
            setCategory('');
            setPage(1);
            applyUrlSync({ category: '', page: 1 });
          }}
          className={`inline-flex items-center gap-2 px-3.5 py-2 text-xs font-medium rounded-lg border whitespace-nowrap shrink-0 transition-colors ${
            category === ''
              ? 'border-[#1E3A8A] bg-[#1E3A8A] text-white dark:border-[#2563EB] dark:bg-[#2563EB]'
              : 'border-[#E4E0D8] bg-white text-[#44403C] hover:border-[#C8C2B6] dark:border-[#2E2D2A] dark:bg-[#181817] dark:text-[#D6D3D1]'
          }`}
        >
          <span>All</span>
          <span className="font-mono text-[11px] tabular-nums opacity-75">
            {allScopeTotal ??
              categories.reduce((acc, c) => acc + (c.docCount ?? c.publicCount), 0)}
          </span>
        </button>
        {categories.map((cat) => {
          const Icon = getCategoryIcon(cat.slug);
          const active = category === cat.slug;
          const count = cat.docCount ?? cat.publicCount;
          return (
            <button
              key={cat.id}
              type="button"
              onClick={() => {
                setCategory(cat.slug);
                setPage(1);
                applyUrlSync({ category: cat.slug, page: 1 });
              }}
              className={`inline-flex items-center gap-2 px-3.5 py-2 text-xs font-medium rounded-lg border whitespace-nowrap shrink-0 transition-colors ${
                active
                  ? 'border-[#1E3A8A] bg-[#1E3A8A] text-white dark:border-[#2563EB] dark:bg-[#2563EB]'
                  : 'border-[#E4E0D8] bg-white text-[#44403C] hover:border-[#C8C2B6] dark:border-[#2E2D2A] dark:bg-[#181817] dark:text-[#D6D3D1]'
              }`}
            >
              <Icon className="h-3.5 w-3.5" />
              <span>{cat.name}</span>
              <span className="font-mono text-[11px] tabular-nums opacity-75">
                {count}
              </span>
            </button>
          );
        })}
      </div>

      {/* Expandable Secondary Filters */}
      {filtersOpen && (
        <div className="grid grid-cols-1 gap-4 rounded-xl border border-[#E4E0D8] bg-white p-5 sm:grid-cols-2 lg:grid-cols-4 dark:border-[#2E2D2A] dark:bg-[#181817]">
          <div className="space-y-1.5">
            <label className="text-xs font-medium text-[#57534E] dark:text-[#A8A29E]">
              University / College
            </label>
            <Input
              value={university}
              onChange={(e) => {
                setUniversity(e.target.value);
                setPage(1);
              }}
              placeholder="Any university"
            />
          </div>
          <div className="space-y-1.5">
            <label className="text-xs font-medium text-[#57534E] dark:text-[#A8A29E]">
              Semester
            </label>
            <Input
              value={semester}
              onChange={(e) => {
                setSemester(e.target.value);
                setPage(1);
              }}
              placeholder="e.g. Semester 4"
            />
          </div>
          <div className="space-y-1.5">
            <label className="text-xs font-medium text-[#57534E] dark:text-[#A8A29E]">
              File size
            </label>
            <select
              value={size}
              onChange={(e) => {
                setSize(e.target.value);
                setPage(1);
                applyUrlSync({ size: e.target.value, page: 1 });
              }}
              className="flex h-10 w-full rounded-md border border-[#E4E0D8] bg-white px-3 text-sm text-[#1C1917] dark:border-[#2E2D2A] dark:bg-[#181817] dark:text-[#F5F5F4]"
            >
              <option value="">Any size</option>
              <option value="small">Under 1 MB</option>
              <option value="medium">1 MB – 5 MB</option>
              <option value="large">Over 5 MB</option>
            </select>
          </div>
          <div className="space-y-1.5">
            <label className="text-xs font-medium text-[#57534E] dark:text-[#A8A29E]">
              Upload date
            </label>
            <select
              value={date}
              onChange={(e) => {
                setDate(e.target.value);
                setPage(1);
                applyUrlSync({ date: e.target.value, page: 1 });
              }}
              className="flex h-10 w-full rounded-md border border-[#E4E0D8] bg-white px-3 text-sm text-[#1C1917] dark:border-[#2E2D2A] dark:bg-[#181817] dark:text-[#F5F5F4]"
            >
              <option value="">Any time</option>
              <option value="7d">Past 7 days</option>
              <option value="30d">Past 30 days</option>
              <option value="365d">Past year</option>
            </select>
          </div>
        </div>
      )}

      {/* Results Count + Sort Segmented Tabs + Active Filter Controls */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#E4E0D8] pb-3 dark:border-[#2E2D2A]">
        <div className="flex flex-wrap items-center gap-2 text-xs text-[#66615B] dark:text-[#A8A29E]">
          <span className="font-mono tabular-nums">
            {loading ? 'Searching…' : `${pagination.total} PDF${pagination.total === 1 ? '' : 's'}`}
          </span>
          {activeFilters.map((f) => (
            <button
              key={f.key}
              type="button"
              onClick={f.clear}
              className="inline-flex items-center gap-1 rounded bg-[#F2F0EB] px-2 py-1 text-[11px] font-medium text-[#1C1917] hover:bg-[#E7E4DC] dark:bg-[#222220] dark:text-[#F5F5F4]"
            >
              <span>{f.label}</span>
              <X className="h-3 w-3" />
            </button>
          ))}
          {activeFilters.length > 1 && (
            <button
              type="button"
              onClick={handleReset}
              className="text-[11px] font-medium text-[#1E3A8A] hover:underline dark:text-[#60A5FA]"
            >
              Clear all
            </button>
          )}
        </div>

        <div className="inline-flex items-center gap-0.5 rounded-lg bg-[#F2F0EB] p-0.5 text-xs font-medium dark:bg-[#222220]">
          {(
            [
              ['newest', 'Newest'],
              ['popular', 'Viewed'],
              ['downloaded', 'Downloaded'],
              ['title', 'A–Z'],
            ] as const
          ).map(([key, label]) => (
            <button
              key={key}
              type="button"
              onClick={() => {
                setSort(key);
                setPage(1);
                applyUrlSync({ sort: key, page: 1 });
              }}
              className={`rounded-md px-2.5 py-1 transition-colors ${
                sort === key
                  ? 'bg-white text-[#1C1917] shadow-sm dark:bg-[#181817] dark:text-[#F5F5F4]'
                  : 'text-[#57534E] hover:text-[#1C1917] dark:text-[#A8A29E]'
              }`}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      {/* Results Grid */}
      {error ? (
        <div className="rounded-xl border border-[#E4E0D8] bg-white p-10 text-center dark:border-[#2E2D2A] dark:bg-[#181817]">
          <p className="text-sm text-[#B91C1C]">{error}</p>
          <Button variant="outline" size="sm" onClick={fetchDocuments} className="mt-4">
            Try again
          </Button>
        </div>
      ) : loading && docs.length === 0 ? (
        <div className="grid grid-cols-1 gap-6 sm:grid-cols-2 lg:grid-cols-3">
          {[1, 2, 3, 4, 5, 6].map((i) => (
            <div
              key={i}
              className="h-80 rounded-xl border border-[#E4E0D8] bg-white dark:border-[#2E2D2A] dark:bg-[#181817] animate-pulse"
            />
          ))}
        </div>
      ) : docs.length === 0 ? (
        <div className="rounded-xl border border-dashed border-[#D6D1C7] bg-white px-6 py-16 text-center dark:border-[#2E2D2A] dark:bg-[#181817]">
          <h3 className="font-serif text-xl font-medium text-[#1C1917] dark:text-[#F5F5F4]">
            No matching documents
          </h3>
          <p className="mt-2 text-sm text-[#66615B] dark:text-[#A8A29E]">
            Try a different keyword or clear active filters.
          </p>
          {activeFilters.length > 0 && (
            <Button variant="outline" size="sm" onClick={handleReset} className="mt-5">
              Clear all filters
            </Button>
          )}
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

      {/* Pagination */}
      {pagination.totalPages > 1 && (
        <div className="flex items-center justify-center gap-3 pt-4">
          <Button
            variant="outline"
            size="sm"
            disabled={page <= 1}
            onClick={() => {
              const p = Math.max(1, page - 1);
              setPage(p);
              applyUrlSync({ page: p });
            }}
          >
            <ChevronLeft className="h-4 w-4" />
            Previous
          </Button>
          <span className="text-xs font-mono tabular-nums text-[#66615B] dark:text-[#A8A29E]">
            Page {page} of {pagination.totalPages}
          </span>
          <Button
            variant="outline"
            size="sm"
            disabled={page >= pagination.totalPages}
            onClick={() => {
              const p = Math.min(pagination.totalPages, page + 1);
              setPage(p);
              applyUrlSync({ page: p });
            }}
          >
            Next
            <ChevronRight className="h-4 w-4" />
          </Button>
        </div>
      )}
    </div>
  );
}

'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { Link2, Search } from 'lucide-react';
import { Input } from '../ui/input';
import { Button } from '../ui/button';

function looksLikeUrl(value: string): boolean {
  return /^(https?:\/\/|www\.)\S+/i.test(value);
}

export function HeroSearch({
  defaultMode = 'link',
  fullWidth = false,
}: {
  defaultMode?: 'link' | 'search';
  fullWidth?: boolean;
}) {
  const router = useRouter();
  const [mode, setMode] = useState<'link' | 'search'>(defaultMode);
  const [query, setQuery] = useState('');

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = query.trim();
    if (trimmed && looksLikeUrl(trimmed)) {
      const normalized = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
      router.push(`/download?url=${encodeURIComponent(normalized)}`);
      return;
    }
    if (mode === 'link') {
      router.push(trimmed ? `/download?url=${encodeURIComponent(trimmed)}` : '/download');
    } else {
      router.push(trimmed ? `/search?q=${encodeURIComponent(trimmed)}` : '/search');
    }
  };

  return (
    <div className={`w-full space-y-2.5 ${fullWidth ? 'max-w-none' : 'max-w-xl'}`}>
      <div className="inline-flex items-center gap-1 rounded-md bg-[#F2F0EB] p-1 dark:bg-[#222220]">
        <button
          type="button"
          onClick={() => {
            setMode('link');
          }}
          className={`inline-flex items-center gap-1.5 rounded px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
            mode === 'link'
              ? 'bg-white text-[#1C1917] shadow-sm dark:bg-[#181817] dark:text-[#F5F5F4]'
              : 'text-[#57534E] dark:text-[#A8A29E]'
          }`}
        >
          <Link2 className="h-3.5 w-3.5" />
          Paste PDF Link
        </button>
        <button
          type="button"
          onClick={() => {
            setMode('search');
          }}
          className={`inline-flex items-center gap-1.5 rounded px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
            mode === 'search'
              ? 'bg-white text-[#1C1917] shadow-sm dark:bg-[#181817] dark:text-[#F5F5F4]'
              : 'text-[#57534E] dark:text-[#A8A29E]'
          }`}
        >
          <Search className="h-3.5 w-3.5" />
          Search Library
        </button>
      </div>

      <form onSubmit={handleSubmit} className="flex flex-col sm:flex-row gap-2.5 w-full">
        <div className="relative flex-1">
          {mode === 'link' ? (
            <Link2 className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[#78716C]" />
          ) : (
            <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[#78716C]" />
          )}
          <Input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={
              mode === 'link'
                ? 'Paste Drive, Dropbox, GitHub, arXiv, or Chrome link…'
                : 'Search PDFs, notes, subject, code — or paste a link…'
            }
            className="h-11 pl-10 bg-white dark:bg-[#181817]"
          />
        </div>
        <Button type="submit" size="lg" className="h-11 shrink-0">
          {query.trim() && looksLikeUrl(query.trim())
            ? 'Get PDF'
            : mode === 'link'
            ? 'Get PDF'
            : 'Search'}
        </Button>
      </form>
    </div>
  );
}

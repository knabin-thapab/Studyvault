'use client';

import Link from 'next/link';
import { useEffect, useRef, useState } from 'react';
import {
  Bookmark,
  Check,
  Download,
  Eye,
  FileText,
  Globe,
  Link2,
  Lock,
  Share2,
  Star,
} from 'lucide-react';
import { toast } from 'sonner';
import { formatBytes, formatDate, getSubjectThumbnail } from '../../src/lib/format';
import { authFetch } from '../../src/lib/firebase';
import { isHtmlDocument } from '../../src/lib/html-utils';
import { useAuth } from '../providers/auth-provider';

export interface DocumentSummary {
  id: number;
  title: string;
  description?: string;
  subject: string;
  courseCode?: string;
  university: string;
  semester: string;
  fileName: string;
  mimeType?: string;
  fileSizeBytes: number;
  pageCount: number;
  visibility: string;
  thumbnailUrl?: string;
  downloadCount: number;
  viewCount: number;
  createdAt: string;
  categoryName?: string | null;
  categorySlug?: string | null;
  uploaderName?: string;
  isFavorited?: boolean;
  folderId?: number | null;
  averageRating?: number | null;
  ratingCount?: number;
  userRating?: number | null;
}

export function DocumentCard({
  doc,
  onFavoriteChange,
  compact = false,
}: {
  doc: DocumentSummary;
  onFavoriteChange?: (id: number, favorited: boolean) => void;
  compact?: boolean;
}) {
  const { appUser } = useAuth();
  const [favorited, setFavorited] = useState(Boolean(doc.isFavorited));
  const [favPending, setFavPending] = useState(false);
  const [copied, setCopied] = useState(false);
  const [imgFailed, setImgFailed] = useState(false);
  const [avgRating, setAvgRating] = useState<number | null>(doc.averageRating ?? null);
  const [ratingCount, setRatingCount] = useState<number>(doc.ratingCount ?? 0);
  const [userRating, setUserRating] = useState<number | null>(doc.userRating ?? null);
  const [ratingOpen, setRatingOpen] = useState(false);
  const [hoverStar, setHoverStar] = useState<number>(0);
  const [ratingPending, setRatingPending] = useState(false);
  const ratingRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (doc.averageRating !== undefined) return;
    let active = true;
    async function loadRating() {
      try {
        const url = `/api/documents/${doc.id}/rating`;
        const res = appUser
          ? await authFetch(url, { cache: 'no-store' })
          : await fetch(url, { cache: 'no-store' });
        if (!res.ok || !active) return;
        const data = (await res.json()) as {
          average?: number | null;
          count?: number;
          userRating?: number | null;
        };
        if (!active) return;
        setAvgRating(data.average ?? null);
        setRatingCount(data.count ?? 0);
        setUserRating(data.userRating ?? null);
      } catch {
        // Non-fatal: badge stays in neutral Rate state
      }
    }
    void loadRating();
    return () => {
      active = false;
    };
  }, [appUser, doc.averageRating, doc.id]);

  useEffect(() => {
    if (!ratingOpen) return;
    const onPointerDown = (e: MouseEvent) => {
      if (ratingRef.current && !ratingRef.current.contains(e.target as Node)) {
        setRatingOpen(false);
        setHoverStar(0);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setRatingOpen(false);
        setHoverStar(0);
      }
    };
    document.addEventListener('mousedown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [ratingOpen]);

  const thumb =
    doc.thumbnailUrl && !imgFailed
      ? doc.thumbnailUrl
      : getSubjectThumbnail(doc.subject, doc.categorySlug);

  const handleToggleFavorite = async (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    if (!appUser) {
      toast.info('Sign in to save favorites to your StudyVault.');
      return;
    }
    setFavPending(true);
    try {
      const res = await authFetch(`/api/documents/${doc.id}/favorite`, {
        method: 'POST',
      });
      if (!res.ok) {
        const data = await res.json();
        toast.error(data.error || 'Could not update favorite.');
        return;
      }
      const data = await res.json();
      setFavorited(Boolean(data.favorited));
      onFavoriteChange?.(doc.id, Boolean(data.favorited));
      toast.success(data.favorited ? 'Saved to favorites.' : 'Removed from favorites.');
    } catch {
      toast.error('Unable to update favorite right now.');
    } finally {
      setFavPending(false);
    }
  };

  const handleCopyShareLink = async (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    const url = `${window.location.origin}/documents/${doc.id}`;
    let ok = false;
    try {
      if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
        await navigator.clipboard.writeText(url);
        ok = true;
      }
    } catch {
      ok = false;
    }
    if (!ok) {
      try {
        const input = document.createElement('textarea');
        input.value = url;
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
      setTimeout(() => setCopied(false), 1800);
      toast.success(
        doc.visibility === 'private'
          ? 'Link copied (only you and invited users can open it).'
          : 'Share link copied.'
      );
    } else {
      toast.error('Could not copy link. Please copy it from the document page.');
    }
  };

  const handleSelectRating = async (e: React.MouseEvent, star: number) => {
    e.preventDefault();
    e.stopPropagation();
    if (!appUser) {
      setRatingOpen(false);
      setHoverStar(0);
      toast.info('Sign in to rate study documents.');
      return;
    }
    setRatingPending(true);
    try {
      const removing = userRating === star;
      const res = await authFetch(`/api/documents/${doc.id}/rating`, {
        method: removing ? 'DELETE' : 'POST',
        body: removing ? undefined : JSON.stringify({ rating: star }),
      });
      const data = await res.json();
      if (!res.ok) {
        toast.error(data.error || 'Could not update rating.');
        return;
      }
      setAvgRating(data.average ?? null);
      setRatingCount(data.count ?? 0);
      setUserRating(data.userRating ?? null);
      setRatingOpen(false);
      setHoverStar(0);
      toast.success(removing ? 'Rating removed.' : `Rated ${star} out of 5.`);
    } catch {
      toast.error('Unable to save rating right now.');
    } finally {
      setRatingPending(false);
    }
  };

  const visibilityLabel =
    doc.visibility === 'private'
      ? 'Private'
      : doc.visibility === 'unlisted'
      ? 'Unlisted'
      : 'Public';

  const VisibilityIcon =
    doc.visibility === 'private' ? Lock : doc.visibility === 'unlisted' ? Link2 : Globe;

  return (
    <article className="group flex flex-col overflow-hidden rounded-lg border border-[#E4E0D8] bg-white shadow-sm will-change-transform transition-all duration-200 ease-out hover:-translate-y-0.5 hover:scale-[1.015] hover:border-[#C8C2B6] hover:shadow-lg dark:border-[#2E2D2A] dark:bg-[#181817] dark:hover:border-[#44403C] dark:hover:shadow-black/40">
      {!compact && (
        <Link
          href={`/documents/${doc.id}`}
          className="relative block aspect-[4/3] w-full overflow-hidden bg-[#F2F0EB] dark:bg-[#222220]"
        >
          {!imgFailed ? (
            <img
              src={thumb}
              alt={doc.title}
              referrerPolicy="no-referrer"
              onError={() => setImgFailed(true)}
              className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-[1.02]"
            />
          ) : (
            <div className="flex h-full w-full flex-col items-center justify-center gap-2 p-6 text-center text-[#66615B] dark:text-[#A8A29E]">
              <FileText className="h-8 w-8 stroke-[1.5]" />
              <span className="text-xs font-medium line-clamp-2">{doc.subject}</span>
            </div>
          )}
        </Link>
      )}

      <div className="flex flex-1 flex-col p-4 sm:p-5">
        {/* Quiet 1-line unboxed metadata kicker + interactive star rating badge */}
        <div className="flex items-center justify-between gap-2 text-xs text-[#66615B] dark:text-[#A8A29E]">
          <div className="flex items-center gap-1.5 min-w-0 truncate">
            {doc.courseCode && (
              <>
                <span className="font-mono font-medium text-[#1E3A8A] dark:text-[#60A5FA] shrink-0">
                  {doc.courseCode}
                </span>
                <span aria-hidden="true">·</span>
              </>
            )}
            <span className="truncate">{doc.categoryName || doc.subject}</span>
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            {doc.visibility !== 'public' && (
              <span className="inline-flex items-center gap-1 text-[11px] font-medium shrink-0 text-[#57534E] dark:text-[#D6D3D1]">
                <VisibilityIcon className="h-3 w-3" />
                {visibilityLabel}
              </span>
            )}
            <div ref={ratingRef} className="relative">
              <button
                type="button"
                onClick={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  setRatingOpen((v) => !v);
                  setHoverStar(0);
                }}
                aria-label={
                  ratingCount > 0 && avgRating !== null
                    ? `Rated ${avgRating.toFixed(1)} out of 5 from ${ratingCount} ${ratingCount === 1 ? 'rating' : 'ratings'}. Click to rate.`
                    : `Rate ${doc.title}`
                }
                aria-expanded={ratingOpen}
                title={userRating ? `Your rating: ${userRating}/5 (click to change)` : 'Rate this document'}
                className={`inline-flex items-center gap-1 rounded-md border px-1.5 py-0.5 text-[11px] font-medium tabular-nums transition-colors ${
                  ratingCount > 0 && avgRating !== null
                    ? 'border-[#FDE68A] bg-[#FFFBEB] text-[#92400E] hover:bg-[#FEF3C7] dark:border-[#78350F] dark:bg-[#451A03]/40 dark:text-[#FCD34D] dark:hover:bg-[#451A03]/70'
                    : 'border-[#E4E0D8] bg-[#FAF9F6] text-[#57534E] hover:border-[#D6D1C7] hover:text-[#1C1917] dark:border-[#2E2D2A] dark:bg-[#222220] dark:text-[#A8A29E] dark:hover:text-[#F5F5F4]'
                }`}
              >
                <Star
                  className={`h-3 w-3 shrink-0 ${
                    ratingCount > 0 || userRating
                      ? 'fill-[#F59E0B] text-[#D97706] dark:fill-[#FBBF24] dark:text-[#FBBF24]'
                      : ''
                  }`}
                />
                {ratingCount > 0 && avgRating !== null ? (
                  <>
                    <span className="font-mono">{avgRating.toFixed(1)}</span>
                    <span className="text-[10px] opacity-75">({ratingCount})</span>
                  </>
                ) : (
                  <span>Rate</span>
                )}
              </button>

              {ratingOpen && (
                <div
                  role="dialog"
                  aria-label={`Rate ${doc.title}`}
                  onClick={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                  }}
                  onMouseLeave={() => setHoverStar(0)}
                  className="absolute right-0 top-full z-20 mt-1.5 min-w-max rounded-lg border border-[#E4E0D8] bg-white px-2.5 py-2 shadow-md dark:border-[#2E2D2A] dark:bg-[#1E1D1B]"
                >
                  <div className="flex items-center gap-0.5">
                    {[1, 2, 3, 4, 5].map((star) => {
                      const active = hoverStar > 0 ? star <= hoverStar : star <= (userRating ?? 0);
                      return (
                        <button
                          key={star}
                          type="button"
                          disabled={ratingPending}
                          onMouseEnter={() => setHoverStar(star)}
                          onFocus={() => setHoverStar(star)}
                          onClick={(e) => handleSelectRating(e, star)}
                          aria-label={`Rate ${star} ${star === 1 ? 'star' : 'stars'}`}
                          className="rounded p-1 transition-transform hover:scale-110 disabled:opacity-50"
                        >
                          <Star
                            className={`h-4 w-4 ${
                              active
                                ? 'fill-[#F59E0B] text-[#D97706] dark:fill-[#FBBF24] dark:text-[#FBBF24]'
                                : 'text-[#C8C2B6] dark:text-[#57534E]'
                            }`}
                          />
                        </button>
                      );
                    })}
                  </div>
                  <p className="mt-1 text-center text-[10px] text-[#66615B] dark:text-[#A8A29E]">
                    {userRating ? `You rated ${userRating}/5 · tap same to clear` : 'Tap a star to rate'}
                  </p>
                </div>
              )}
            </div>
          </div>
        </div>

        <Link href={`/documents/${doc.id}`} className="mt-2 block">
          <h3 className="font-serif text-lg font-medium leading-snug text-[#1C1917] group-hover:text-[#1E3A8A] dark:text-[#F5F5F4] dark:group-hover:text-[#60A5FA] transition-colors line-clamp-2">
            {doc.title}
          </h3>
        </Link>

        {!compact && doc.description && (
          <p className="mt-1.5 text-sm leading-relaxed text-[#66615B] dark:text-[#A8A29E] line-clamp-2">
            {doc.description}
          </p>
        )}

        <div className="mt-3 text-xs text-[#66615B] dark:text-[#A8A29E] truncate">
          <span>{doc.university}</span>
          <span aria-hidden="true" className="mx-1.5">·</span>
          <span>{doc.semester}</span>
        </div>

        <div className="mt-auto pt-4 border-t border-[#F2F0EB] dark:border-[#262522] flex items-center justify-between gap-2 text-xs text-[#66615B] dark:text-[#A8A29E]">
          <div className="flex items-center gap-2 font-mono tabular-nums min-w-0">
            {isHtmlDocument(doc) && (
              <>
                <span className="text-[#1E3A8A] dark:text-[#60A5FA] font-medium">HTML</span>
                <span aria-hidden="true">·</span>
              </>
            )}
            <span>{doc.pageCount}p</span>
            <span aria-hidden="true">·</span>
            <span>{formatBytes(doc.fileSizeBytes)}</span>
            <span aria-hidden="true">·</span>
            <span className="inline-flex items-center gap-1">
              <Download className="h-3 w-3" />
              {doc.downloadCount}
            </span>
          </div>

          <div className="flex items-center gap-1 shrink-0">
            <Link
              href={`/viewer/${doc.id}`}
              aria-label={`Preview ${doc.title}`}
              className="h-8 w-8 inline-flex items-center justify-center rounded-md text-[#57534E] hover:bg-[#F2F0EB] hover:text-[#1C1917] transition-colors dark:text-[#A8A29E] dark:hover:bg-[#222220] dark:hover:text-[#F5F5F4]"
            >
              <Eye className="h-4 w-4" />
            </Link>
            <button
              type="button"
              onClick={handleCopyShareLink}
              aria-label={`Copy share link for ${doc.title}`}
              title="Copy share link"
              className="h-8 w-8 inline-flex items-center justify-center rounded-md text-[#57534E] hover:bg-[#F2F0EB] hover:text-[#1E3A8A] transition-colors dark:text-[#A8A29E] dark:hover:bg-[#222220] dark:hover:text-[#60A5FA]"
            >
              {copied ? (
                <Check className="h-4 w-4 text-[#16A34A] dark:text-[#4ADE80]" />
              ) : (
                <Share2 className="h-4 w-4" />
              )}
            </button>
            <button
              type="button"
              onClick={handleToggleFavorite}
              disabled={favPending}
              aria-label={favorited ? 'Remove from favorites' : 'Save to favorites'}
              className="h-8 w-8 inline-flex items-center justify-center rounded-md text-[#57534E] hover:bg-[#F2F0EB] hover:text-[#1E3A8A] transition-colors dark:text-[#A8A29E] dark:hover:bg-[#222220] dark:hover:text-[#60A5FA]"
            >
              <Bookmark
                className={`h-4 w-4 ${favorited ? 'fill-[#1E3A8A] text-[#1E3A8A] dark:fill-[#60A5FA] dark:text-[#60A5FA]' : ''}`}
              />
            </button>
          </div>
        </div>
        {!compact && (
          <p className="mt-2 text-[11px] text-[#78716C] dark:text-[#78716C] truncate">
            {doc.uploaderName || 'Student'} · {formatDate(doc.createdAt)}
          </p>
        )}
      </div>
    </article>
  );
}

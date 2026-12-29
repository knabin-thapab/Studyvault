'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useParams, useRouter, useSearchParams } from 'next/navigation';
import {
  ArrowLeft,
  Bookmark,
  Copy,
  Download,
  Eye,
  Flag,
  Globe,
  Link2,
  Lock,
  Trash2,
  UserPlus,
  Loader2,
  Pencil,
} from 'lucide-react';
import { toast } from 'sonner';
import { SiteHeader } from '../../../components/layout/site-header';
import { SiteFooter } from '../../../components/layout/site-footer';
import { Button } from '../../../components/ui/button';
import { Input } from '../../../components/ui/input';
import { useAuth } from '../../../components/providers/auth-provider';
import { AiSummaryPanel } from '../../../components/documents/ai-summary-panel';
import { authFetch } from '../../../src/lib/firebase';
import { formatBytes, formatDate, getSubjectThumbnail } from '../../../src/lib/format';
import { isHtmlDocument } from '../../../src/lib/html-utils';

interface DocumentDetailData {
  id: number;
  ownerId: number;
  categoryId: number | null;
  folderId: number | null;
  title: string;
  description: string;
  subject: string;
  courseCode: string;
  university: string;
  semester: string;
  fileName: string;
  mimeType?: string;
  fileSizeBytes: number;
  pageCount: number;
  pdfTitleMeta: string;
  pdfAuthorMeta: string;
  visibility: 'public' | 'unlisted' | 'private';
  moderationStatus: string;
  thumbnailUrl: string;
  sourceType: string;
  externalSourceUrl: string;
  downloadCount: number;
  viewCount: number;
  createdAt: string;
  categoryName: string | null;
  categorySlug: string | null;
  uploaderName: string;
  isFavorited: boolean;
}

interface ShareLinkItem {
  id: number;
  token: string;
  label: string;
  allowDownload: boolean;
  expiresAt: string | null;
  isRevoked: boolean;
  accessCount: number;
}

interface PermissionItem {
  id: number;
  granteeEmail: string;
  permission: string;
}

interface FolderItem {
  id: number;
  name: string;
}

export default function DocumentDetailPage() {
  const params = useParams<{ id: string }>();
  const searchParams = useSearchParams();
  const router = useRouter();
  const { appUser, loading: authLoading } = useAuth();

  const shareToken = searchParams.get('token') ?? '';
  const docId = params.id;

  const [doc, setDoc] = useState<DocumentDetailData | null>(null);
  const [access, setAccess] = useState({
    canView: false,
    canDownload: false,
    canEdit: false,
    isOwner: false,
    isAdmin: false,
  });
  const [urls, setUrls] = useState<{ previewUrl: string; downloadUrl: string | null } | null>(null);
  const [sharedLinks, setSharedLinks] = useState<ShareLinkItem[]>([]);
  const [permissions, setPermissions] = useState<PermissionItem[]>([]);
  const [folders, setFolders] = useState<FolderItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Edit state
  const [editing, setEditing] = useState(false);
  const [editTitle, setEditTitle] = useState('');
  const [editDescription, setEditDescription] = useState('');
  const [editVisibility, setEditVisibility] = useState<'public' | 'unlisted' | 'private'>('private');
  const [editFolderId, setEditFolderId] = useState<string>('');

  // Share link form
  const [linkLabel, setLinkLabel] = useState('');
  const [linkDays, setLinkDays] = useState('7');
  const [linkAllowDownload, setLinkAllowDownload] = useState(true);

  // Permission form
  const [granteeEmail, setGranteeEmail] = useState('');
  const [granteePerm, setGranteePerm] = useState<'view' | 'download' | 'edit'>('download');

  // Report modal inline
  const [showReport, setShowReport] = useState(false);
  const [reportReason, setReportReason] = useState('copyright');
  const [reportDetails, setReportDetails] = useState('');

  const loadDocument = useCallback(async () => {
    setLoading(true);
    setError(null);
    const qs = shareToken ? `?token=${encodeURIComponent(shareToken)}` : '';
    try {
      const res = appUser
        ? await authFetch(`/api/documents/${docId}${qs}`, {}, false)
        : await fetch(`/api/documents/${docId}${qs}`);
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || 'Document unavailable.');
        setDoc(null);
        return;
      }
      setDoc(data.document);
      setAccess(data.access);
      setUrls(data.urls);
      setSharedLinks(data.sharedLinks ?? []);
      setPermissions(data.permissions ?? []);
      setEditTitle(data.document.title);
      setEditDescription(data.document.description ?? '');
      setEditVisibility(data.document.visibility);
      setEditFolderId(data.document.folderId ? String(data.document.folderId) : '');
    } catch {
      setError('Unable to load document details.');
    } finally {
      setLoading(false);
    }
  }, [appUser, docId, shareToken]);

  useEffect(() => {
    if (!authLoading) {
      queueMicrotask(() => {
        void loadDocument();
      });
    }
  }, [authLoading, loadDocument]);

  useEffect(() => {
    if (appUser && access.isOwner) {
      authFetch('/api/folders')
        .then((r) => r.json())
        .then((d) => setFolders(d.folders ?? []))
        .catch(() => {});
    }
  }, [appUser, access.isOwner]);

  const handleToggleFavorite = async () => {
    if (!doc) return;
    if (!appUser) {
      toast.info('Please sign in to save favorites.');
      return;
    }
    const res = await authFetch(`/api/documents/${doc.id}/favorite`, { method: 'POST' });
    const data = await res.json();
    if (!res.ok) {
      toast.error(data.error || 'Could not update favorite.');
      return;
    }
    setDoc({ ...doc, isFavorited: data.favorited });
    toast.success(data.favorited ? 'Added to favorites.' : 'Removed from favorites.');
  };

  const handleSaveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!doc) return;
    const res = await authFetch(`/api/documents/${doc.id}`, {
      method: 'PATCH',
      body: JSON.stringify({
        title: editTitle,
        description: editDescription,
        visibility: editVisibility,
        folderId: editFolderId ? Number(editFolderId) : null,
      }),
    });
    const data = await res.json();
    if (!res.ok) {
      toast.error(data.error || 'Unable to save changes.');
      return;
    }
    setEditing(false);
    toast.success('Document updated.');
    loadDocument();
  };

  const handleDelete = async () => {
    if (!doc) return;
    const res = await authFetch(`/api/documents/${doc.id}`, { method: 'DELETE' });
    if (!res.ok) {
      const data = await res.json();
      toast.error(data.error || 'Failed to delete document.');
      return;
    }
    toast.success('Document permanently deleted.');
    router.push('/vault');
  };

  const handleCreateShareLink = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!doc) return;
    const res = await authFetch(`/api/documents/${doc.id}/share-links`, {
      method: 'POST',
      body: JSON.stringify({
        label: linkLabel,
        allowDownload: linkAllowDownload,
        expiresInDays: linkDays ? Number(linkDays) : null,
      }),
    });
    const data = await res.json();
    if (!res.ok) {
      toast.error(data.error || 'Could not create link.');
      return;
    }
    setLinkLabel('');
    setSharedLinks((prev) => [data.shareLink, ...prev]);
    toast.success('Sharing link created.');
  };

  const handleRevokeLink = async (linkId: number) => {
    if (!doc) return;
    const res = await authFetch(`/api/documents/${doc.id}/share-links?linkId=${linkId}`, {
      method: 'DELETE',
    });
    if (!res.ok) {
      toast.error('Failed to revoke link.');
      return;
    }
    setSharedLinks((prev) => prev.map((l) => (l.id === linkId ? { ...l, isRevoked: true } : l)));
    toast.success('Sharing link revoked.');
  };

  const handleGrantPermission = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!doc) return;
    const res = await authFetch(`/api/documents/${doc.id}/permissions`, {
      method: 'POST',
      body: JSON.stringify({ email: granteeEmail, permission: granteePerm }),
    });
    const data = await res.json();
    if (!res.ok) {
      toast.error(data.error || 'Could not grant permission.');
      return;
    }
    setGranteeEmail('');
    setPermissions((prev) => {
      const rest = prev.filter((p) => p.id !== data.permission.id && p.granteeEmail !== data.permission.granteeEmail);
      return [data.permission, ...rest];
    });
    toast.success('Access granted.');
  };

  const handleRevokePermission = async (permissionId: number) => {
    if (!doc) return;
    const res = await authFetch(
      `/api/documents/${doc.id}/permissions?permissionId=${permissionId}`,
      { method: 'DELETE' }
    );
    if (!res.ok) {
      toast.error('Failed to revoke access.');
      return;
    }
    setPermissions((prev) => prev.filter((p) => p.id !== permissionId));
    toast.success('Access revoked.');
  };

  const handleCopyShareUrl = async (token: string) => {
    const shareUrl = `${window.location.origin}/share/${token}`;
    try {
      await navigator.clipboard.writeText(shareUrl);
      toast.success('Sharing link copied to clipboard.');
    } catch {
      toast.info(shareUrl);
    }
  };

  const handleSubmitReport = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!doc) return;
    const res = await fetch(`/api/documents/${doc.id}/report`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ reason: reportReason, details: reportDetails }),
    });
    const data = await res.json();
    if (!res.ok) {
      toast.error(data.error || 'Unable to submit report.');
      return;
    }
    setShowReport(false);
    setReportDetails('');
    toast.success('Report submitted for administrator review.');
  };

  const viewerHref = doc
    ? `/viewer/${doc.id}${shareToken ? `?token=${encodeURIComponent(shareToken)}` : ''}`
    : '#';

  return (
    <div className="min-h-screen flex flex-col">
      <SiteHeader />

      <main className="flex-1 mx-auto max-w-6xl w-full px-6 py-10">
        <Link
          href="/explore"
          className="inline-flex items-center gap-1.5 text-sm text-[#66615B] hover:text-[#1C1917] dark:text-[#A8A29E] dark:hover:text-[#F5F5F4] mb-8"
        >
          <ArrowLeft className="h-4 w-4" />
          Back to library
        </Link>

        {loading ? (
          <div className="flex items-center justify-center py-24 text-[#66615B]">
            <Loader2 className="h-6 w-6 animate-spin mr-2" />
            Loading document…
          </div>
        ) : error || !doc ? (
          <div className="max-w-lg mx-auto rounded-lg border border-[#E4E0D8] bg-white p-10 text-center space-y-4 dark:border-[#2E2D2A] dark:bg-[#181817]">
            <Lock className="h-8 w-8 mx-auto text-[#66615B]" />
            <h1 className="font-serif text-2xl font-semibold text-[#1C1917] dark:text-[#F5F5F4]">
              Document unavailable
            </h1>
            <p className="text-sm text-[#66615B] dark:text-[#A8A29E]">{error}</p>
            {!appUser && (
              <Button asChild size="sm">
                <Link href={`/login?next=${encodeURIComponent(`/documents/${docId}`)}`}>
                  Sign in to check access
                </Link>
              </Button>
            )}
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-10 lg:grid-cols-12">
            {/* Left Column: Primary details + Vault controls */}
            <div className="lg:col-span-8 space-y-8">
              <div className="space-y-4">
                <div className="flex flex-wrap items-center gap-2 text-xs text-[#66615B] dark:text-[#A8A29E]">
                  {doc.courseCode && (
                    <>
                      <span className="font-mono font-medium text-[#1E3A8A] dark:text-[#60A5FA]">
                        {doc.courseCode}
                      </span>
                      <span aria-hidden="true">·</span>
                    </>
                  )}
                  <span>{doc.categoryName || 'Document'}</span>
                  <span aria-hidden="true">·</span>
                  <span className="inline-flex items-center gap-1 capitalize">
                    {doc.visibility === 'private' ? (
                      <Lock className="h-3 w-3" />
                    ) : doc.visibility === 'unlisted' ? (
                      <Link2 className="h-3 w-3" />
                    ) : (
                      <Globe className="h-3 w-3" />
                    )}
                    {doc.visibility}
                  </span>
                </div>

                <h1 className="font-serif text-3xl sm:text-4xl font-semibold tracking-tight text-[#1C1917] dark:text-[#F5F5F4]">
                  {doc.title}
                </h1>

                {doc.description && (
                  <p className="text-base leading-relaxed text-[#57534E] dark:text-[#A8A29E] max-w-prose">
                    {doc.description}
                  </p>
                )}

                <div className="flex flex-wrap items-center gap-3 pt-2">
                  <Button asChild size="lg">
                    <Link href={viewerHref}>
                      <Eye className="h-4 w-4" />
                      {isHtmlDocument(doc) ? 'Preview HTML' : 'Preview PDF'}
                    </Link>
                  </Button>
                  {urls?.downloadUrl && (
                    <Button
                      asChild
                      variant="outline"
                      size="lg"
                      onClick={() => {
                        setDoc((prev) =>
                          prev ? { ...prev, downloadCount: prev.downloadCount + 1 } : prev
                        );
                      }}
                    >
                      <a href={urls.downloadUrl} download={doc.fileName}>
                        <Download className="h-4 w-4" />
                        {isHtmlDocument(doc) ? 'Download HTML' : 'Download PDF'}
                      </a>
                    </Button>
                  )}
                  <Button variant="ghost" size="lg" onClick={handleToggleFavorite}>
                    <Bookmark
                      className={`h-4 w-4 ${doc.isFavorited ? 'fill-[#1E3A8A] text-[#1E3A8A] dark:fill-[#60A5FA] dark:text-[#60A5FA]' : ''}`}
                    />
                    {doc.isFavorited ? 'Saved' : 'Save'}
                  </Button>
                  {!access.isOwner && (
                    <button
                      type="button"
                      onClick={() => setShowReport((v) => !v)}
                      className="inline-flex items-center gap-1.5 text-xs text-[#66615B] hover:text-[#B91C1C] ml-auto"
                    >
                      <Flag className="h-3.5 w-3.5" />
                      Report
                    </button>
                  )}
                </div>
              </div>

              {showReport && (
                <form
                  onSubmit={handleSubmitReport}
                  className="rounded-lg border border-[#E4E0D8] bg-white p-5 space-y-4 dark:border-[#2E2D2A] dark:bg-[#181817]"
                >
                  <h3 className="font-medium text-sm text-[#1C1917] dark:text-[#F5F5F4]">
                    Report this document
                  </h3>
                  <select
                    value={reportReason}
                    onChange={(e) => setReportReason(e.target.value)}
                    className="h-10 w-full rounded-md border border-[#E4E0D8] bg-white px-3 text-sm dark:border-[#2E2D2A] dark:bg-[#111110]"
                  >
                    <option value="copyright">Copyright or unauthorized upload</option>
                    <option value="private_info">Contains private personal information</option>
                    <option value="inaccurate">Inaccurate or misleading content</option>
                    <option value="malicious_or_spam">Spam or suspicious file</option>
                    <option value="wrong_category">Wrong category</option>
                    <option value="other">Other</option>
                  </select>
                  <Input
                    value={reportDetails}
                    onChange={(e) => setReportDetails(e.target.value)}
                    placeholder="Additional details (optional)"
                  />
                  <div className="flex gap-2">
                    <Button type="submit" size="sm" variant="destructive">
                      Submit report
                    </Button>
                    <Button type="button" size="sm" variant="ghost" onClick={() => setShowReport(false)}>
                      Cancel
                    </Button>
                  </div>
                </form>
              )}

              <AiSummaryPanel
                documentId={doc.id}
                documentTitle={doc.title}
                shareToken={shareToken || undefined}
                isAuthenticated={Boolean(appUser)}
                isHtml={isHtmlDocument(doc)}
              />

              {/* Metadata Specification Table */}
              <div className="border-t border-[#E4E0D8] pt-6 dark:border-[#2E2D2A]">
                <h2 className="font-serif text-xl font-medium mb-4 text-[#1C1917] dark:text-[#F5F5F4]">
                  Document Details
                </h2>
                <dl className="divide-y divide-[#E4E0D8] border-y border-[#E4E0D8] text-sm dark:divide-[#2E2D2A] dark:border-[#2E2D2A]">
                  {[
                    ['Subject', doc.subject],
                    ['Course Code', doc.courseCode || '—'],
                    ['University / College', doc.university],
                    ['Semester', doc.semester],
                    ['Uploaded by', doc.uploaderName],
                    ['File name', doc.fileName],
                    ['Format', isHtmlDocument(doc) ? 'HTML Document' : 'PDF Document'],
                    ['File size', formatBytes(doc.fileSizeBytes)],
                    [isHtmlDocument(doc) ? 'Est. pages' : 'Page count', `${doc.pageCount} pages`],
                    ['Uploaded', formatDate(doc.createdAt)],
                    ['Downloads', String(doc.downloadCount)],
                    ['Views', String(doc.viewCount)],
                  ].map(([label, value]) => (
                    <div key={label} className="grid grid-cols-3 py-3 gap-4">
                      <dt className="text-[#66615B] dark:text-[#A8A29E]">{label}</dt>
                      <dd className="col-span-2 font-medium text-[#1C1917] dark:text-[#F5F5F4] tabular-nums break-all">
                        {value}
                      </dd>
                    </div>
                  ))}
                </dl>
              </div>

              {/* Owner / Admin Management Controls */}
              {(access.isOwner || access.isAdmin) && (
                <div className="space-y-8 pt-4">
                  <div className="flex items-center justify-between border-b border-[#E4E0D8] pb-3 dark:border-[#2E2D2A]">
                    <h2 className="font-serif text-xl font-medium text-[#1C1917] dark:text-[#F5F5F4]">
                      Manage &amp; Privacy Controls
                    </h2>
                    <div className="flex items-center gap-2">
                      <Button variant="outline" size="sm" onClick={() => setEditing((v) => !v)}>
                        <Pencil className="h-3.5 w-3.5" />
                        {editing ? 'Cancel' : 'Edit'}
                      </Button>
                      <Button variant="destructive" size="sm" onClick={handleDelete}>
                        <Trash2 className="h-3.5 w-3.5" />
                        Delete
                      </Button>
                    </div>
                  </div>

                  {editing && (
                    <form
                      onSubmit={handleSaveEdit}
                      className="space-y-4 rounded-lg border border-[#E4E0D8] bg-white p-5 dark:border-[#2E2D2A] dark:bg-[#181817]"
                    >
                      <div className="space-y-1.5">
                        <label className="text-xs font-medium">Title</label>
                        <Input value={editTitle} onChange={(e) => setEditTitle(e.target.value)} required />
                      </div>
                      <div className="space-y-1.5">
                        <label className="text-xs font-medium">Description</label>
                        <textarea
                          value={editDescription}
                          onChange={(e) => setEditDescription(e.target.value)}
                          rows={3}
                          className="w-full rounded-md border border-[#E4E0D8] bg-white p-3 text-sm dark:border-[#2E2D2A] dark:bg-[#111110]"
                        />
                      </div>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                        <div className="space-y-1.5">
                          <label className="text-xs font-medium">Visibility</label>
                          <select
                            value={editVisibility}
                            onChange={(e) =>
                              setEditVisibility(e.target.value as 'public' | 'unlisted' | 'private')
                            }
                            className="h-10 w-full rounded-md border border-[#E4E0D8] bg-white px-3 text-sm dark:border-[#2E2D2A] dark:bg-[#111110]"
                          >
                            <option value="private">Private (owner &amp; invited only)</option>
                            <option value="unlisted">Unlisted (valid share link only)</option>
                            <option value="public">Public (everyone can discover &amp; download)</option>
                          </select>
                        </div>
                        <div className="space-y-1.5">
                          <label className="text-xs font-medium">Vault Folder</label>
                          <select
                            value={editFolderId}
                            onChange={(e) => setEditFolderId(e.target.value)}
                            className="h-10 w-full rounded-md border border-[#E4E0D8] bg-white px-3 text-sm dark:border-[#2E2D2A] dark:bg-[#111110]"
                          >
                            <option value="">No folder (root)</option>
                            {folders.map((f) => (
                              <option key={f.id} value={f.id}>
                                {f.name}
                              </option>
                            ))}
                          </select>
                        </div>
                      </div>
                      <Button type="submit" size="sm">
                        Save changes
                      </Button>
                    </form>
                  )}

                  {/* Revocable Share Links */}
                  <div className="space-y-4">
                    <div>
                      <h3 className="text-sm font-semibold text-[#1C1917] dark:text-[#F5F5F4]">
                        Revocable sharing links
                      </h3>
                      <p className="text-xs text-[#66615B] dark:text-[#A8A29E] mt-0.5">
                        Share private or unlisted PDFs safely with optional expiration.
                      </p>
                    </div>
                    <form
                      onSubmit={handleCreateShareLink}
                      className="grid grid-cols-1 sm:grid-cols-12 gap-2.5 items-end"
                    >
                      <div className="sm:col-span-5 space-y-1">
                        <label className="text-xs text-[#66615B]">Label (optional)</label>
                        <Input
                          value={linkLabel}
                          onChange={(e) => setLinkLabel(e.target.value)}
                          placeholder="e.g. Study Group"
                        />
                      </div>
                      <div className="sm:col-span-3 space-y-1">
                        <label className="text-xs text-[#66615B]">Expiration</label>
                        <select
                          value={linkDays}
                          onChange={(e) => setLinkDays(e.target.value)}
                          className="h-10 w-full rounded-md border border-[#E4E0D8] bg-white px-3 text-sm dark:border-[#2E2D2A] dark:bg-[#181817]"
                        >
                          <option value="1">1 day</option>
                          <option value="7">7 days</option>
                          <option value="30">30 days</option>
                          <option value="">Never</option>
                        </select>
                      </div>
                      <div className="sm:col-span-2 flex items-center h-10 gap-2 text-xs">
                        <input
                          id="allow-dl"
                          type="checkbox"
                          checked={linkAllowDownload}
                          onChange={(e) => setLinkAllowDownload(e.target.checked)}
                        />
                        <label htmlFor="allow-dl">Download</label>
                      </div>
                      <div className="sm:col-span-2">
                        <Button type="submit" size="sm" className="w-full h-10">
                          Create link
                        </Button>
                      </div>
                    </form>

                    {sharedLinks.length > 0 && (
                      <div className="divide-y divide-[#E4E0D8] border-y border-[#E4E0D8] text-xs dark:divide-[#2E2D2A] dark:border-[#2E2D2A]">
                        {sharedLinks.map((link) => (
                          <div
                            key={link.id}
                            className="flex flex-wrap items-center justify-between gap-3 py-3"
                          >
                            <div className="min-w-0">
                              <p className="font-medium text-[#1C1917] dark:text-[#F5F5F4]">
                                {link.label || 'Shared link'}{' '}
                                <span className="font-normal text-[#66615B]">
                                  · {link.isRevoked ? 'Revoked' : 'Active'} · {link.accessCount} opens
                                  {link.expiresAt ? ` · Expires ${formatDate(link.expiresAt)}` : ''}
                                </span>
                              </p>
                            </div>
                            {!link.isRevoked && (
                              <div className="flex items-center gap-2 shrink-0">
                                <Button
                                  variant="outline"
                                  size="sm"
                                  onClick={() => handleCopyShareUrl(link.token)}
                                >
                                  <Copy className="h-3.5 w-3.5" />
                                  Copy
                                </Button>
                                <Button
                                  variant="ghost"
                                  size="sm"
                                  onClick={() => handleRevokeLink(link.id)}
                                  className="text-[#B91C1C]"
                                >
                                  Revoke
                                </Button>
                              </div>
                            )}
                          </div>
                        ))}
                      </div>
                    )}
                  </div>

                  {/* Direct User Permissions */}
                  <div className="space-y-4">
                    <div>
                      <h3 className="text-sm font-semibold text-[#1C1917] dark:text-[#F5F5F4]">
                        Invited users
                      </h3>
                      <p className="text-xs text-[#66615B] dark:text-[#A8A29E] mt-0.5">
                        Grant explicit access to specific students by account email.
                      </p>
                    </div>
                    <form
                      onSubmit={handleGrantPermission}
                      className="flex flex-col sm:flex-row gap-2.5"
                    >
                      <Input
                        type="email"
                        required
                        value={granteeEmail}
                        onChange={(e) => setGranteeEmail(e.target.value)}
                        placeholder="student@university.edu"
                        className="flex-1"
                      />
                      <select
                        value={granteePerm}
                        onChange={(e) =>
                          setGranteePerm(e.target.value as 'view' | 'download' | 'edit')
                        }
                        className="h-10 rounded-md border border-[#E4E0D8] bg-white px-3 text-sm dark:border-[#2E2D2A] dark:bg-[#181817]"
                      >
                        <option value="view">View only</option>
                        <option value="download">View &amp; download</option>
                        <option value="edit">Edit metadata</option>
                      </select>
                      <Button type="submit" size="sm" className="h-10">
                        <UserPlus className="h-4 w-4" />
                        Grant
                      </Button>
                    </form>

                    {permissions.length > 0 && (
                      <div className="divide-y divide-[#E4E0D8] border-y border-[#E4E0D8] text-xs dark:divide-[#2E2D2A] dark:border-[#2E2D2A]">
                        {permissions.map((perm) => (
                          <div key={perm.id} className="flex items-center justify-between py-3">
                            <span>
                              <strong className="font-medium text-[#1C1917] dark:text-[#F5F5F4]">
                                {perm.granteeEmail}
                              </strong>{' '}
                              <span className="text-[#66615B]">· {perm.permission}</span>
                            </span>
                            <Button
                              variant="ghost"
                              size="sm"
                              onClick={() => handleRevokePermission(perm.id)}
                              className="text-[#B91C1C]"
                            >
                              Remove
                            </Button>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              )}
            </div>

            {/* Right Column: Preview Thumbnail Card */}
            <aside className="lg:col-span-4">
              <div className="sticky top-24 space-y-4">
                <Link
                  href={viewerHref}
                  className="block overflow-hidden rounded-lg border border-[#E4E0D8] bg-[#F2F0EB] dark:border-[#2E2D2A] dark:bg-[#181817]"
                >
                  <img
                    src={doc.thumbnailUrl || getSubjectThumbnail(doc.subject, doc.categorySlug)}
                    alt={doc.title}
                    referrerPolicy="no-referrer"
                    className="w-full aspect-[4/3] object-cover"
                  />
                </Link>
                <p className="text-xs text-[#66615B] dark:text-[#A8A29E] leading-relaxed">
                  Click preview to open the full multi-page reader with zoom, rotation, fullscreen,
                  and page navigation controls.
                </p>
              </div>
            </aside>
          </div>
        )}
      </main>

      <SiteFooter />
    </div>
  );
}

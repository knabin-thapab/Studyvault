'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import {
  BookOpen,
  Check,
  Cloud,
  FileCode,
  FileText,
  Folder,
  FolderPlus,
  Globe,
  LayoutGrid,
  Link2,
  List,
  Lock,
  Pencil,
  Search,
  Share2,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { toast } from 'sonner';
import { AppShell } from '../../components/layout/app-shell';
import { Button } from '../../components/ui/button';
import { Input } from '../../components/ui/input';
import { useAuth } from '../../components/providers/auth-provider';
import { authFetch } from '../../src/lib/firebase';
import { formatBytes, formatDate } from '../../src/lib/format';
import { isHtmlDocument } from '../../src/lib/html-utils';
import type { DocumentSummary } from '../../components/documents/document-card';

interface FolderItem {
  id: number;
  name: string;
  description: string;
  documentCount: number;
}

export default function VaultPage() {
  const { appUser, refreshProfile } = useAuth();
  const [folders, setFolders] = useState<FolderItem[]>([]);
  const [docs, setDocs] = useState<DocumentSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [hasLoadedOnce, setHasLoadedOnce] = useState(false);

  const [tab, setTab] = useState<'all' | 'private' | 'unlisted' | 'public' | 'shared'>('all');
  const [typeFilter, setTypeFilter] = useState<'all' | 'pdf' | 'html'>('all');
  const [sort, setSort] = useState<'newest' | 'popular' | 'downloaded' | 'title'>('newest');
  const [searchInput, setSearchInput] = useState('');
  const [debouncedQuery, setDebouncedQuery] = useState('');
  const [viewMode, setViewMode] = useState<'grid' | 'table'>('grid');

  const [selectedFolder, setSelectedFolder] = useState<string>('');
  const [newFolderName, setNewFolderName] = useState('');
  const [showFolderForm, setShowFolderForm] = useState(false);
  const [renamingFolderId, setRenamingFolderId] = useState<number | null>(null);
  const [renamingFolderName, setRenamingFolderName] = useState('');
  const [savingRename, setSavingRename] = useState(false);
  const [confirmDeleteId, setConfirmDeleteId] = useState<number | null>(null);

  // Debounce live search query so typing feels smooth without hammering the DB
  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedQuery(searchInput.trim());
    }, 180);
    return () => clearTimeout(timer);
  }, [searchInput]);

  const loadFolders = useCallback(async () => {
    const res = await authFetch('/api/folders');
    if (res.ok) {
      const data = await res.json();
      setFolders(data.folders ?? []);
    }
  }, []);

  const loadDocs = useCallback(async () => {
    if (hasLoadedOnce) {
      setRefreshing(true);
    } else {
      setLoading(true);
    }
    const params = new URLSearchParams();
    params.set('pageSize', '48');
    params.set('sort', sort);
    if (debouncedQuery) params.set('q', debouncedQuery);
    if (typeFilter !== 'all') params.set('type', typeFilter);

    if (tab === 'shared') {
      params.set('scope', 'shared');
    } else {
      params.set('scope', 'vault');
      if (tab !== 'all') params.set('visibility', tab);
      if (selectedFolder) params.set('folderId', selectedFolder);
    }

    try {
      const res = await authFetch(`/api/documents?${params.toString()}`);
      if (res.ok) {
        const data = await res.json();
        setDocs(data.documents ?? []);
      }
    } finally {
      setLoading(false);
      setRefreshing(false);
      setHasLoadedOnce(true);
    }
  }, [debouncedQuery, hasLoadedOnce, selectedFolder, sort, tab, typeFilter]);

  useEffect(() => {
    if (!appUser) return;
    queueMicrotask(() => {
      void loadFolders();
      void loadDocs();
    });
  }, [appUser, loadDocs, loadFolders]);

  const handleCreateFolder = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newFolderName.trim()) return;
    const res = await authFetch('/api/folders', {
      method: 'POST',
      body: JSON.stringify({ name: newFolderName.trim() }),
    });
    const data = await res.json();
    if (!res.ok) {
      toast.error(data.error || 'Could not create folder.');
      return;
    }
    setNewFolderName('');
    setShowFolderForm(false);
    toast.success('Folder created.');
    loadFolders();
  };

  const handleDeleteFolder = async (folderId: number) => {
    const res = await authFetch(`/api/folders?id=${folderId}`, { method: 'DELETE' });
    if (!res.ok) {
      toast.error('Failed to delete folder.');
      return;
    }
    if (selectedFolder === String(folderId)) setSelectedFolder('');
    toast.success('Folder removed. Documents moved to root.');
    loadFolders();
    loadDocs();
  };

  const handleStartRename = (folder: FolderItem) => {
    setRenamingFolderId(folder.id);
    setRenamingFolderName(folder.name);
  };

  const handleCancelRename = () => {
    setRenamingFolderId(null);
    setRenamingFolderName('');
  };

  const handleRenameFolder = async (e: React.FormEvent, folderId: number) => {
    e.preventDefault();
    const trimmed = renamingFolderName.trim();
    if (!trimmed) {
      toast.error('Folder name cannot be empty.');
      return;
    }
    setSavingRename(true);
    try {
      const res = await authFetch('/api/folders', {
        method: 'PATCH',
        body: JSON.stringify({ id: folderId, name: trimmed }),
      });
      const data = await res.json();
      if (!res.ok) {
        toast.error(data.error || 'Could not rename folder.');
        return;
      }
      setFolders((prev) =>
        prev.map((f) => (f.id === folderId ? { ...f, name: trimmed } : f))
      );
      setRenamingFolderId(null);
      setRenamingFolderName('');
      toast.success('Folder renamed.');
    } catch {
      toast.error('Could not rename folder.');
    } finally {
      setSavingRename(false);
    }
  };

  const handleMoveDocToFolder = async (docId: number, rawFolderId: string) => {
    const folderId = rawFolderId ? Number(rawFolderId) : null;
    const prevDocs = docs;
    setDocs((cur) =>
      selectedFolder && selectedFolder !== (rawFolderId || 'root')
        ? cur.filter((d) => d.id !== docId)
        : cur.map((d) => (d.id === docId ? { ...d, folderId } : d))
    );
    const res = await authFetch(`/api/documents/${docId}`, {
      method: 'PATCH',
      body: JSON.stringify({ folderId }),
    });
    if (!res.ok) {
      setDocs(prevDocs);
      toast.error('Could not move document.');
      return;
    }
    toast.success(folderId ? 'Moved to folder.' : 'Moved to root.');
    void loadFolders();
  };

  const handleChangeVisibility = async (
    docId: number,
    visibility: 'private' | 'unlisted' | 'public'
  ) => {
    const prevDocs = docs;
    setDocs((cur) =>
      tab !== 'all' && tab !== 'shared' && tab !== visibility
        ? cur.filter((d) => d.id !== docId)
        : cur.map((d) => (d.id === docId ? { ...d, visibility } : d))
    );
    const res = await authFetch(`/api/documents/${docId}`, {
      method: 'PATCH',
      body: JSON.stringify({ visibility }),
    });
    if (!res.ok) {
      setDocs(prevDocs);
      toast.error('Could not update visibility.');
      return;
    }
    toast.success(`Visibility set to ${visibility}.`);
  };

  const handleDeleteDoc = async (docId: number) => {
    const prevDocs = docs;
    setConfirmDeleteId(null);
    setDocs((cur) => cur.filter((d) => d.id !== docId));
    const res = await authFetch(`/api/documents/${docId}`, { method: 'DELETE' });
    if (!res.ok) {
      setDocs(prevDocs);
      toast.error('Unable to delete document.');
      return;
    }
    toast.success('Document removed from cloud library.');
    void loadFolders();
    void refreshProfile();
  };

  const usedPct =
    appUser && appUser.storageQuotaBytes > 0
      ? Math.min(100, Math.round((appUser.storageUsedBytes / appUser.storageQuotaBytes) * 100))
      : 0;

  const hasFilters = Boolean(debouncedQuery || typeFilter !== 'all' || selectedFolder || tab !== 'all');

  return (
    <AppShell
      title="My Study Library"
      breadcrumb="Workspace / Library"
      actions={
        <div className="flex items-center gap-2">
          <Button variant="outline" size="sm" onClick={() => setShowFolderForm((v) => !v)}>
            <FolderPlus className="h-4 w-4" />
            <span className="hidden sm:inline">New folder</span>
          </Button>
          <Button asChild size="sm">
            <Link href="/upload">
              <Upload className="h-4 w-4" />
              <span>Upload</span>
            </Link>
          </Button>
        </div>
      }
    >
      <div className="grid grid-cols-1 gap-8 lg:grid-cols-12">
        {/* Sidebar: Cloud storage + Folders */}
        <aside className="lg:col-span-3 space-y-5">
          {appUser && (
            <div className="rounded-lg border border-[#E4E0D8] bg-white p-4 space-y-2.5 dark:border-[#2E2D2A] dark:bg-[#181817]">
              <div className="flex items-center justify-between text-xs">
                <span className="inline-flex items-center gap-1.5 font-medium text-[#1C1917] dark:text-[#F5F5F4]">
                  <Cloud className="h-3.5 w-3.5 text-[#1E3A8A] dark:text-[#60A5FA]" />
                  Cloud Storage
                </span>
                <span className="font-mono tabular-nums text-[#66615B] dark:text-[#A8A29E]">
                  {usedPct}%
                </span>
              </div>
              <div className="h-1.5 w-full rounded-full bg-[#F2F0EB] dark:bg-[#2E2D2A] overflow-hidden">
                <div
                  className="h-full bg-[#1E3A8A] dark:bg-[#3B82F6] transition-all"
                  style={{ width: `${usedPct}%` }}
                />
              </div>
              <p className="text-[11px] font-mono tabular-nums text-[#66615B] dark:text-[#A8A29E]">
                {formatBytes(appUser.storageUsedBytes)} of {formatBytes(appUser.storageQuotaBytes)}
              </p>
              <p className="text-[11px] leading-relaxed text-[#78716C] dark:text-[#78716C]">
                Saved in the cloud database — uses 0 MB of your phone storage.
              </p>
            </div>
          )}

          {showFolderForm && (
            <form
              onSubmit={handleCreateFolder}
              className="space-y-2 rounded-lg border border-[#E4E0D8] bg-white p-3 dark:border-[#2E2D2A] dark:bg-[#181817]"
            >
              <Input
                value={newFolderName}
                onChange={(e) => setNewFolderName(e.target.value)}
                placeholder="Folder name (e.g. BCT Sem 1)"
                required
              />
              <div className="flex gap-2">
                <Button type="submit" size="sm" className="flex-1">
                  Create
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  onClick={() => setShowFolderForm(false)}
                >
                  Cancel
                </Button>
              </div>
            </form>
          )}

          <div className="space-y-1">
            <p className="px-2 pb-1 text-xs font-medium text-[#66615B] dark:text-[#A8A29E]">
              Folders
            </p>
            <button
              type="button"
              onClick={() => {
                setSelectedFolder('');
                if (tab === 'shared') setTab('all');
              }}
              className={`w-full flex items-center justify-between px-3 py-2 rounded-md text-sm transition-colors ${
                selectedFolder === '' && tab !== 'shared'
                  ? 'bg-[#F2F0EB] font-medium text-[#1E3A8A] dark:bg-[#222220] dark:text-[#60A5FA]'
                  : 'text-[#57534E] hover:bg-[#F2F0EB]/60 dark:text-[#A8A29E] dark:hover:bg-[#222220]'
              }`}
            >
              <span className="inline-flex items-center gap-2">
                <Folder className="h-4 w-4" />
                All notes
              </span>
            </button>
            <button
              type="button"
              onClick={() => {
                setSelectedFolder('root');
                if (tab === 'shared') setTab('all');
              }}
              className={`w-full flex items-center justify-between px-3 py-2 rounded-md text-sm transition-colors ${
                selectedFolder === 'root' && tab !== 'shared'
                  ? 'bg-[#F2F0EB] font-medium text-[#1E3A8A] dark:bg-[#222220] dark:text-[#60A5FA]'
                  : 'text-[#57534E] hover:bg-[#F2F0EB]/60 dark:text-[#A8A29E] dark:hover:bg-[#222220]'
              }`}
            >
              <span className="inline-flex items-center gap-2">
                <Folder className="h-4 w-4" />
                Unfiled (Root)
              </span>
            </button>
            {folders.map((folder) => {
              const isRenaming = renamingFolderId === folder.id;
              return (
                <div
                  key={folder.id}
                  className={`group flex items-center justify-between gap-1 px-3 py-2 rounded-md text-sm transition-colors ${
                    selectedFolder === String(folder.id) && tab !== 'shared'
                      ? 'bg-[#F2F0EB] font-medium text-[#1E3A8A] dark:bg-[#222220] dark:text-[#60A5FA]'
                      : 'text-[#57534E] hover:bg-[#F2F0EB]/60 dark:text-[#A8A29E] dark:hover:bg-[#222220]'
                  }`}
                >
                  {isRenaming ? (
                    <form
                      onSubmit={(e) => handleRenameFolder(e, folder.id)}
                      className="flex items-center gap-1 flex-1 min-w-0"
                    >
                      <Input
                        value={renamingFolderName}
                        onChange={(e) => setRenamingFolderName(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Escape') handleCancelRename();
                        }}
                        aria-label={`New name for ${folder.name}`}
                        maxLength={80}
                        autoFocus
                        className="h-7 px-2 text-xs"
                      />
                      <button
                        type="submit"
                        disabled={savingRename}
                        aria-label="Save folder name"
                        className="p-1 text-[#1E3A8A] hover:text-[#172D6B] disabled:opacity-50 dark:text-[#60A5FA]"
                      >
                        <Check className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={handleCancelRename}
                        aria-label="Cancel folder rename"
                        className="p-1 text-[#78716C] hover:text-[#1C1917] dark:hover:text-[#F5F5F4]"
                      >
                        <X className="h-3.5 w-3.5" />
                      </button>
                    </form>
                  ) : (
                    <>
                      <button
                        type="button"
                        onClick={() => {
                          setSelectedFolder(String(folder.id));
                          if (tab === 'shared') setTab('all');
                        }}
                        className="flex items-center gap-2 min-w-0 flex-1 text-left"
                      >
                        <Folder className="h-4 w-4 shrink-0" />
                        <span className="truncate">{folder.name}</span>
                      </button>
                      <div className="flex items-center gap-0.5 shrink-0">
                        <span className="text-xs font-mono tabular-nums text-[#78716C] mr-0.5">
                          {folder.documentCount}
                        </span>
                        <button
                          type="button"
                          aria-label={`Rename folder ${folder.name}`}
                          onClick={() => handleStartRename(folder)}
                          className="opacity-70 sm:opacity-0 sm:group-hover:opacity-100 focus:opacity-100 p-1 text-[#78716C] hover:text-[#1E3A8A] dark:hover:text-[#60A5FA]"
                        >
                          <Pencil className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          aria-label={`Delete folder ${folder.name}`}
                          onClick={() => handleDeleteFolder(folder.id)}
                          className="opacity-70 sm:opacity-0 sm:group-hover:opacity-100 focus:opacity-100 p-1 text-[#78716C] hover:text-[#B91C1C]"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </>
                  )}
                </div>
              );
            })}
          </div>
        </aside>

        {/* Library Contents */}
        <div className="lg:col-span-9 space-y-5 min-w-0">
          {/* Search + Format + Sort + View controls */}
          <div className="space-y-3">
            <div className="flex flex-col sm:flex-row gap-2.5">
              <div className="relative flex-1 min-w-0">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#78716C]" />
                <Input
                  value={searchInput}
                  onChange={(e) => setSearchInput(e.target.value)}
                  placeholder="Search by title, subject, course code, or filename…"
                  aria-label="Search my library"
                  className="pl-9 pr-8 h-10 bg-white dark:bg-[#181817]"
                />
                {searchInput && (
                  <button
                    type="button"
                    onClick={() => setSearchInput('')}
                    aria-label="Clear search"
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[#78716C] hover:text-[#1C1917] dark:hover:text-[#F5F5F4]"
                  >
                    <X className="h-4 w-4" />
                  </button>
                )}
              </div>

              <div className="flex items-center gap-2 shrink-0">
                <select
                  value={typeFilter}
                  aria-label="Filter by file format"
                  onChange={(e) => setTypeFilter(e.target.value as 'all' | 'pdf' | 'html')}
                  className="h-10 rounded-md border border-[#E4E0D8] bg-white px-2.5 text-xs font-medium text-[#1C1917] dark:border-[#2E2D2A] dark:bg-[#181817] dark:text-[#F5F5F4]"
                >
                  <option value="all">All formats</option>
                  <option value="pdf">PDF only</option>
                  <option value="html">HTML notes</option>
                </select>

                <select
                  value={sort}
                  aria-label="Sort documents"
                  onChange={(e) =>
                    setSort(e.target.value as 'newest' | 'popular' | 'downloaded' | 'title')
                  }
                  className="h-10 rounded-md border border-[#E4E0D8] bg-white px-2.5 text-xs font-medium text-[#1C1917] dark:border-[#2E2D2A] dark:bg-[#181817] dark:text-[#F5F5F4]"
                >
                  <option value="newest">Newest</option>
                  <option value="title">Title A–Z</option>
                  <option value="popular">Most read</option>
                  <option value="downloaded">Most downloaded</option>
                </select>

                <div className="hidden md:inline-flex items-center rounded-md border border-[#E4E0D8] bg-white p-0.5 dark:border-[#2E2D2A] dark:bg-[#181817]">
                  <button
                    type="button"
                    onClick={() => setViewMode('grid')}
                    aria-label="Card view"
                    className={`h-8 w-8 inline-flex items-center justify-center rounded ${
                      viewMode === 'grid'
                        ? 'bg-[#F2F0EB] text-[#1E3A8A] dark:bg-[#222220] dark:text-[#60A5FA]'
                        : 'text-[#66615B] dark:text-[#A8A29E]'
                    }`}
                  >
                    <LayoutGrid className="h-4 w-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => setViewMode('table')}
                    aria-label="Table view"
                    className={`h-8 w-8 inline-flex items-center justify-center rounded ${
                      viewMode === 'table'
                        ? 'bg-[#F2F0EB] text-[#1E3A8A] dark:bg-[#222220] dark:text-[#60A5FA]'
                        : 'text-[#66615B] dark:text-[#A8A29E]'
                    }`}
                  >
                    <List className="h-4 w-4" />
                  </button>
                </div>
              </div>
            </div>

            {/* Visibility tabs */}
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#E4E0D8] pb-3 dark:border-[#2E2D2A]">
              <div className="flex flex-wrap items-center gap-1.5">
                {(
                  [
                    ['all', 'All Mine'],
                    ['private', 'Private'],
                    ['unlisted', 'Unlisted'],
                    ['public', 'Public'],
                    ['shared', 'Shared with me'],
                  ] as const
                ).map(([key, label]) => (
                  <button
                    key={key}
                    type="button"
                    onClick={() => setTab(key)}
                    className={`px-3 py-1.5 rounded-md text-xs font-medium whitespace-nowrap transition-colors ${
                      tab === key
                        ? 'bg-[#1E3A8A] text-white dark:bg-[#2563EB]'
                        : 'text-[#57534E] hover:bg-[#F2F0EB] dark:text-[#A8A29E] dark:hover:bg-[#222220]'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
              {!loading && (
                <span className="text-xs font-mono tabular-nums text-[#78716C]">
                  {docs.length} {docs.length === 1 ? 'item' : 'items'}
                </span>
              )}
            </div>
          </div>

          {loading ? (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              {[1, 2, 3, 4].map((i) => (
                <div
                  key={i}
                  className="h-36 rounded-lg border border-[#E4E0D8] bg-white dark:border-[#2E2D2A] dark:bg-[#181817] animate-pulse"
                />
              ))}
            </div>
          ) : docs.length === 0 ? (
            <div className="rounded-lg border border-[#E4E0D8] bg-white px-6 py-14 text-center space-y-3 dark:border-[#2E2D2A] dark:bg-[#181817]">
              <h3 className="font-serif text-xl font-medium text-[#1C1917] dark:text-[#F5F5F4]">
                {hasFilters ? 'No matching study notes' : 'Your library is empty'}
              </h3>
              <p className="text-sm text-[#66615B] dark:text-[#A8A29E] max-w-md mx-auto">
                {hasFilters
                  ? 'Try clearing your search or switching format and folder filters.'
                  : 'Upload your PDFs or HTML notes straight to your cloud library and read them cleanly anywhere without filling up phone storage.'}
              </p>
              <div className="flex flex-wrap items-center justify-center gap-2 pt-2">
                {hasFilters && (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => {
                      setSearchInput('');
                      setDebouncedQuery('');
                      setTypeFilter('all');
                      setSelectedFolder('');
                      setTab('all');
                    }}
                  >
                    Clear filters
                  </Button>
                )}
                <Button asChild size="sm">
                  <Link href="/upload">
                    <Upload className="h-4 w-4" />
                    Upload PDF or HTML
                  </Link>
                </Button>
              </div>
            </div>
          ) : (
            <>
              {/* Responsive Cards (always on mobile, optional on desktop) */}
              <div
                className={`${
                  viewMode === 'grid'
                    ? 'grid grid-cols-1 sm:grid-cols-2 gap-4'
                    : 'grid grid-cols-1 gap-3 md:hidden'
                } transition-opacity duration-150 ${refreshing ? 'opacity-60 pointer-events-none' : 'opacity-100'}`}
              >
                {docs.map((doc) => {
                  const html = isHtmlDocument(doc);
                  const isConfirming = confirmDeleteId === doc.id;
                  return (
                    <article
                      key={doc.id}
                      className="flex flex-col rounded-lg border border-[#E4E0D8] bg-white p-4 space-y-3.5 transition-colors hover:border-[#C8C2B6] dark:border-[#2E2D2A] dark:bg-[#181817] dark:hover:border-[#44403C]"
                    >
                      <div className="flex items-start gap-3 min-w-0">
                        <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-[#EFF6FF] text-[#1E3A8A] border border-[#BFDBFE] dark:bg-[#1E3A8A]/25 dark:text-[#60A5FA] dark:border-[#1E3A8A]/50">
                          {html ? <FileCode className="h-5 w-5" /> : <FileText className="h-5 w-5" />}
                        </div>
                        <div className="min-w-0 flex-1 space-y-0.5">
                          <Link
                            href={`/viewer/${doc.id}`}
                            className="block font-serif text-base font-medium leading-snug text-[#1C1917] hover:text-[#1E3A8A] dark:text-[#F5F5F4] dark:hover:text-[#60A5FA] line-clamp-2"
                          >
                            {doc.title}
                          </Link>
                          <p className="text-xs text-[#66615B] dark:text-[#A8A29E] truncate">
                            {doc.courseCode ? `${doc.courseCode} · ` : ''}
                            {doc.subject}
                          </p>
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[11px] font-mono tabular-nums text-[#66615B] dark:text-[#A8A29E]">
                        <span className="font-medium text-[#1E3A8A] dark:text-[#60A5FA]">
                          {html ? 'HTML' : 'PDF'}
                        </span>
                        <span>·</span>
                        <span>{html ? `~${doc.pageCount}p` : `${doc.pageCount}p`}</span>
                        <span>·</span>
                        <span>{formatBytes(doc.fileSizeBytes)}</span>
                        <span>·</span>
                        <span className="capitalize">{doc.visibility}</span>
                      </div>

                      {tab !== 'shared' && (
                        <div className="grid grid-cols-2 gap-2">
                          <select
                            value={doc.folderId ? String(doc.folderId) : ''}
                            aria-label={`Move ${doc.title} to folder`}
                            onChange={(e) => handleMoveDocToFolder(doc.id, e.target.value)}
                            className="h-8 w-full rounded border border-[#E4E0D8] bg-[#FAF9F6] px-2 text-xs text-[#1C1917] dark:border-[#2E2D2A] dark:bg-[#111110] dark:text-[#F5F5F4]"
                          >
                            <option value="">Unfiled (Root)</option>
                            {folders.map((folder) => (
                              <option key={folder.id} value={String(folder.id)}>
                                {folder.name}
                              </option>
                            ))}
                          </select>
                          <select
                            value={doc.visibility}
                            aria-label={`Change visibility for ${doc.title}`}
                            onChange={(e) =>
                              handleChangeVisibility(
                                doc.id,
                                e.target.value as 'private' | 'unlisted' | 'public'
                              )
                            }
                            className="h-8 w-full rounded border border-[#E4E0D8] bg-[#FAF9F6] px-2 text-xs text-[#1C1917] dark:border-[#2E2D2A] dark:bg-[#111110] dark:text-[#F5F5F4]"
                          >
                            <option value="private">Private</option>
                            <option value="unlisted">Unlisted</option>
                            <option value="public">Public</option>
                          </select>
                        </div>
                      )}

                      <div className="mt-auto flex items-center justify-between gap-2 border-t border-[#F2F0EB] pt-3 dark:border-[#262522]">
                        <div className="flex items-center gap-2">
                          <Button asChild size="sm" className="h-8 px-3 text-xs">
                            <Link href={`/viewer/${doc.id}`}>
                              <BookOpen className="h-3.5 w-3.5" />
                              Read
                            </Link>
                          </Button>
                          <Button asChild variant="outline" size="sm" className="h-8 px-2.5 text-xs">
                            <Link href={`/documents/${doc.id}`}>
                              <Share2 className="h-3.5 w-3.5" />
                              Details
                            </Link>
                          </Button>
                        </div>

                        {tab !== 'shared' &&
                          (isConfirming ? (
                            <div className="flex items-center gap-1.5">
                              <button
                                type="button"
                                onClick={() => void handleDeleteDoc(doc.id)}
                                className="rounded px-2 py-1 text-xs font-medium bg-[#B91C1C] text-white hover:bg-[#991B1B]"
                              >
                                Delete
                              </button>
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteId(null)}
                                className="rounded px-2 py-1 text-xs text-[#66615B] hover:bg-[#F2F0EB] dark:hover:bg-[#222220]"
                              >
                                Cancel
                              </button>
                            </div>
                          ) : (
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteId(doc.id)}
                              aria-label={`Delete ${doc.title}`}
                              className="p-1.5 rounded text-[#78716C] hover:bg-[#FEF2F2] hover:text-[#B91C1C] dark:hover:bg-[#450A0A]/40"
                            >
                              <Trash2 className="h-4 w-4" />
                            </button>
                          ))}
                      </div>
                    </article>
                  );
                })}
              </div>

              {/* Desktop Table View */}
              {viewMode === 'table' && (
                <div className="hidden md:block overflow-x-auto rounded-lg border border-[#E4E0D8] bg-white dark:border-[#2E2D2A] dark:bg-[#181817]">
                  <table className="w-full text-left text-sm">
                    <thead className="border-b border-[#E4E0D8] bg-[#FAF9F6] text-xs font-medium text-[#66615B] dark:border-[#2E2D2A] dark:bg-[#161615] dark:text-[#A8A29E]">
                      <tr>
                        <th className="px-4 py-3">Document</th>
                        {tab !== 'shared' && <th className="px-4 py-3">Folder</th>}
                        <th className="px-4 py-3">Visibility</th>
                        <th className="px-4 py-3 text-right">Size</th>
                        <th className="px-4 py-3 text-right">Updated</th>
                        <th className="px-4 py-3 text-right">Actions</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#E4E0D8] dark:divide-[#2E2D2A]">
                      {docs.map((doc) => {
                        const html = isHtmlDocument(doc);
                        const isConfirming = confirmDeleteId === doc.id;
                        return (
                          <tr
                            key={doc.id}
                            className="hover:bg-[#FAF9F6]/70 dark:hover:bg-[#222220]/50 transition-colors"
                          >
                            <td className="px-4 py-3">
                              <Link
                                href={`/viewer/${doc.id}`}
                                className="font-medium text-[#1C1917] hover:text-[#1E3A8A] dark:text-[#F5F5F4] dark:hover:text-[#60A5FA]"
                              >
                                {doc.title}
                              </Link>
                              <p className="text-xs text-[#66615B] dark:text-[#A8A29E]">
                                <span className="font-mono text-[#1E3A8A] dark:text-[#60A5FA]">
                                  {html ? 'HTML' : 'PDF'}
                                </span>{' '}
                                · {doc.subject} · {html ? `~${doc.pageCount}p` : `${doc.pageCount}p`}
                              </p>
                            </td>
                            {tab !== 'shared' && (
                              <td className="px-4 py-3">
                                <select
                                  value={doc.folderId ? String(doc.folderId) : ''}
                                  aria-label={`Move ${doc.title} to folder`}
                                  onChange={(e) => handleMoveDocToFolder(doc.id, e.target.value)}
                                  className="h-8 max-w-[160px] rounded border border-[#E4E0D8] bg-white px-2 text-xs text-[#1C1917] dark:border-[#2E2D2A] dark:bg-[#111110] dark:text-[#F5F5F4]"
                                >
                                  <option value="">Unfiled (Root)</option>
                                  {folders.map((folder) => (
                                    <option key={folder.id} value={String(folder.id)}>
                                      {folder.name}
                                    </option>
                                  ))}
                                </select>
                              </td>
                            )}
                            <td className="px-4 py-3">
                              {tab === 'shared' ? (
                                <span className="inline-flex items-center gap-1 text-xs text-[#57534E] dark:text-[#D6D3D1]">
                                  Shared
                                </span>
                              ) : (
                                <select
                                  value={doc.visibility}
                                  aria-label={`Change visibility for ${doc.title}`}
                                  onChange={(e) =>
                                    handleChangeVisibility(
                                      doc.id,
                                      e.target.value as 'private' | 'unlisted' | 'public'
                                    )
                                  }
                                  className="h-8 rounded border border-[#E4E0D8] bg-white px-2 text-xs dark:border-[#2E2D2A] dark:bg-[#111110]"
                                >
                                  <option value="private">Private</option>
                                  <option value="unlisted">Unlisted</option>
                                  <option value="public">Public</option>
                                </select>
                              )}
                            </td>
                            <td className="px-4 py-3 text-right font-mono text-xs tabular-nums text-[#66615B] dark:text-[#A8A29E]">
                              {formatBytes(doc.fileSizeBytes)}
                            </td>
                            <td className="px-4 py-3 text-right font-mono text-xs tabular-nums text-[#66615B] dark:text-[#A8A29E]">
                              {formatDate(doc.createdAt)}
                            </td>
                            <td className="px-4 py-3 text-right">
                              <div className="inline-flex items-center gap-2">
                                <Link
                                  href={`/viewer/${doc.id}`}
                                  className="text-xs font-medium text-[#1E3A8A] hover:underline dark:text-[#60A5FA]"
                                >
                                  Read
                                </Link>
                                <Link
                                  href={`/documents/${doc.id}`}
                                  className="text-xs text-[#57534E] hover:underline dark:text-[#A8A29E]"
                                >
                                  Details
                                </Link>
                                {tab !== 'shared' &&
                                  (isConfirming ? (
                                    <>
                                      <button
                                        type="button"
                                        onClick={() => void handleDeleteDoc(doc.id)}
                                        className="rounded px-2 py-0.5 text-xs font-medium bg-[#B91C1C] text-white"
                                      >
                                        Delete
                                      </button>
                                      <button
                                        type="button"
                                        onClick={() => setConfirmDeleteId(null)}
                                        className="text-xs text-[#66615B]"
                                      >
                                        No
                                      </button>
                                    </>
                                  ) : (
                                    <button
                                      type="button"
                                      onClick={() => setConfirmDeleteId(doc.id)}
                                      aria-label={`Delete ${doc.title}`}
                                      className="p-1 text-[#78716C] hover:text-[#B91C1C]"
                                    >
                                      <Trash2 className="h-3.5 w-3.5" />
                                    </button>
                                  ))}
                              </div>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </>
          )}

          {/* Legend */}
          <div className="flex flex-wrap items-center gap-5 text-xs text-[#66615B] dark:text-[#A8A29E]">
            <span className="inline-flex items-center gap-1.5">
              <Lock className="h-3.5 w-3.5" /> Private: only you and invited emails
            </span>
            <span className="inline-flex items-center gap-1.5">
              <Link2 className="h-3.5 w-3.5" /> Unlisted: valid share links only
            </span>
            <span className="inline-flex items-center gap-1.5">
              <Globe className="h-3.5 w-3.5" /> Public: searchable in library
            </span>
          </div>
        </div>
      </div>
    </AppShell>
  );
}

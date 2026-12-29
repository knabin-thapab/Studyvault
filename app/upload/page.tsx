'use client';

import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  AlertCircle,
  Cloud,
  Eye,
  EyeOff,
  FileCode,
  FileText,
  Link2,
  Loader2,
  RefreshCw,
  ShieldCheck,
  UploadCloud,
  X,
} from 'lucide-react';
import { toast } from 'sonner';
import { AppShell } from '../../components/layout/app-shell';
import { Button } from '../../components/ui/button';
import { Input } from '../../components/ui/input';
import { useAuth } from '../../components/providers/auth-provider';
import { auth, authFetch } from '../../src/lib/firebase';
import { formatBytes } from '../../src/lib/format';
import {
  extractHtmlMetadataFromText,
  isBrowserWrapperHtml,
  isHtmlFileName,
  MAX_HTML_SIZE_BYTES,
  prepareSandboxedHtmlDoc,
  stripDocumentExtensions,
  type HtmlMetadata,
} from '../../src/lib/html-utils';

interface CategoryItem {
  id: number;
  name: string;
}
interface FolderItem {
  id: number;
  name: string;
}

const MAX_BYTES = 15 * 1024 * 1024;

export default function UploadPage() {
  const router = useRouter();
  const { appUser, profile, refreshProfile } = useAuth();
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const xhrRef = useRef<XMLHttpRequest | null>(null);

  const [mode, setMode] = useState<'file' | 'url'>('file');
  const [categories, setCategories] = useState<CategoryItem[]>([]);
  const [folders, setFolders] = useState<FolderItem[]>([]);

  // File upload state
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [dragActive, setDragActive] = useState(false);
  const [thumbDataUrl, setThumbDataUrl] = useState<string>('');
  const [detectedPages, setDetectedPages] = useState<number | null>(null);
  const [htmlMeta, setHtmlMeta] = useState<HtmlMetadata | null>(null);
  const [htmlPreviewSrcDoc, setHtmlPreviewSrcDoc] = useState<string>('');
  const [htmlIsWrapper, setHtmlIsWrapper] = useState(false);
  const [showHtmlPreview, setShowHtmlPreview] = useState(false);
  const [progress, setProgress] = useState<number>(0);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Metadata fields
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [subject, setSubject] = useState('');
  const [courseCode, setCourseCode] = useState('');
  const [university, setUniversity] = useState('');
  const [semester, setSemester] = useState('');
  const [categoryId, setCategoryId] = useState('');
  const [folderId, setFolderId] = useState('');
  const [visibility, setVisibility] = useState<'private' | 'unlisted' | 'public'>('private');
  const [sourceUrl, setSourceUrl] = useState('');

  useEffect(() => {
    fetch('/api/categories')
      .then((r) => r.json())
      .then((d) => setCategories(d.categories ?? []))
      .catch(() => {});
  }, []);

  useEffect(() => {
    if (!appUser) return;
    authFetch('/api/folders')
      .then((r) => r.json())
      .then((d) => {
        setFolders(d.folders ?? []);
        if (profile?.university) {
          setUniversity((prev) => prev || profile.university);
        }
        if (profile?.semester) {
          setSemester((prev) => prev || profile.semester);
        }
      })
      .catch(() => {});
  }, [appUser, profile?.semester, profile?.university]);

  const clearSelectedFile = () => {
    setSelectedFile(null);
    setThumbDataUrl('');
    setDetectedPages(null);
    setHtmlMeta(null);
    setHtmlPreviewSrcDoc('');
    setHtmlIsWrapper(false);
    setShowHtmlPreview(false);
    if (fileInputRef.current) {
      fileInputRef.current.value = '';
    }
  };

  const handleFilePicked = async (file: File | null) => {
    setError(null);
    setThumbDataUrl('');
    setDetectedPages(null);
    setHtmlMeta(null);
    setHtmlPreviewSrcDoc('');
    setHtmlIsWrapper(false);
    setShowHtmlPreview(false);
    if (!file) return;

    const lower = file.name.toLowerCase();
    const isPdf = lower.endsWith('.pdf');
    const isHtml = isHtmlFileName(lower);
    if (!isPdf && !isHtml) {
      setError('Only PDF (.pdf) and HTML (.html, .htm) files are supported.');
      return;
    }
    if (file.size <= 0) {
      setError('The selected file is empty.');
      return;
    }
    const maxAllowed = isHtml ? MAX_HTML_SIZE_BYTES : MAX_BYTES;
    if (file.size > maxAllowed) {
      setError(isHtml ? 'HTML file exceeds the 10 MB limit.' : 'PDF file exceeds the 15 MB limit.');
      return;
    }

    setSelectedFile(file);
    const cleanFileTitle = stripDocumentExtensions(file.name);
    setTitle((prev) => prev.trim() || cleanFileTitle);

    // Extract safe metadata & build sandboxed mini-preview for HTML notes
    if (isHtml) {
      try {
        const rawText = await file.text();
        const wrapper = isBrowserWrapperHtml(rawText);
        setHtmlIsWrapper(wrapper);
        const meta = extractHtmlMetadataFromText(rawText);
        setHtmlMeta(meta);
        setDetectedPages(meta.pageCount);
        setHtmlPreviewSrcDoc(prepareSandboxedHtmlDoc(rawText, true));
        if (meta.title && !wrapper) {
          setTitle((prev) =>
            !prev.trim() || prev.trim() === cleanFileTitle ? meta.title : prev
          );
        }
      } catch {
        // Server still validates & extracts metadata on upload
      }
      return;
    }

    // Generate real page-1 thumbnail using PDF.js in browser
    try {
      const pdfjsLib = await import('pdfjs-dist');
      pdfjsLib.GlobalWorkerOptions.workerSrc = '/pdf.worker.min.mjs';
      const bytes = new Uint8Array(await file.arrayBuffer());
      const loadingTask = pdfjsLib.getDocument({ data: bytes });
      const doc = await loadingTask.promise;
      setDetectedPages(doc.numPages);
      const page = await doc.getPage(1);
      const vp = page.getViewport({ scale: 0.65 });
      const canvas = document.createElement('canvas');
      canvas.width = Math.min(480, Math.floor(vp.width));
      canvas.height = Math.floor((vp.height / vp.width) * canvas.width);
      const renderScale = canvas.width / vp.width;
      const scaledVp = page.getViewport({ scale: 0.65 * renderScale });
      const ctx = canvas.getContext('2d');
      if (ctx) {
        await page.render({ canvas, canvasContext: ctx, viewport: scaledVp }).promise;
        const dataUrl = canvas.toDataURL('image/jpeg', 0.72);
        if (dataUrl.length < 280_000) {
          setThumbDataUrl(dataUrl);
        }
      }
      await loadingTask.destroy();
    } catch {
      // Server still extracts page count & validates signature strictly
    }
  };

  const handleCancelUpload = () => {
    if (xhrRef.current) {
      xhrRef.current.abort();
      xhrRef.current = null;
    }
    setUploading(false);
    setProgress(0);
    toast.info('Upload cancelled.');
  };

  const handleFileSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!selectedFile) {
      setError('Select a PDF or HTML file first.');
      return;
    }
    const user = auth.currentUser;
    if (!user) {
      setError('Please sign in first.');
      return;
    }

    const token = await user.getIdToken();
    const formData = new FormData();
    formData.append('file', selectedFile);
    formData.append('title', title.trim());
    formData.append('description', description.trim());
    formData.append('subject', subject.trim());
    formData.append('courseCode', courseCode.trim());
    formData.append('university', university.trim());
    formData.append('semester', semester.trim());
    if (categoryId) formData.append('categoryId', categoryId);
    if (folderId) formData.append('folderId', folderId);
    formData.append('visibility', visibility);
    if (thumbDataUrl) formData.append('thumbnailDataUrl', thumbDataUrl);

    setUploading(true);
    setProgress(0);

    const xhr = new XMLHttpRequest();
    xhrRef.current = xhr;

    xhr.upload.onprogress = (evt) => {
      if (evt.lengthComputable) {
        setProgress(Math.round((evt.loaded / evt.total) * 100));
      }
    };

    xhr.onload = async () => {
      xhrRef.current = null;
      setUploading(false);
      let data: { error?: string; document?: { id: number } } = {};
      try {
        data = JSON.parse(xhr.responseText);
      } catch {
        // Fallback
      }
      if (xhr.status >= 200 && xhr.status < 300 && data.document) {
        await refreshProfile();
        toast.success(
          isHtmlFileName(selectedFile.name)
            ? 'HTML document uploaded and ready to view.'
            : 'PDF uploaded and verified.'
        );
        router.push(`/documents/${data.document.id}`);
      } else {
        setError(data.error || `Upload failed (HTTP ${xhr.status}).`);
      }
    };

    xhr.onerror = () => {
      xhrRef.current = null;
      setUploading(false);
      setError('Network error during upload.');
    };

    xhr.open('POST', '/api/documents');
    xhr.setRequestHeader('Authorization', `Bearer ${token}`);
    xhr.send(formData);
  };

  const handleUrlImport = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setUploading(true);
    try {
      const res = await authFetch('/api/documents/import', {
        method: 'POST',
        body: JSON.stringify({
          sourceUrl: sourceUrl.trim(),
          title: title.trim(),
          description: description.trim(),
          subject: subject.trim(),
          courseCode: courseCode.trim(),
          university: university.trim(),
          semester: semester.trim(),
          categoryId: categoryId ? Number(categoryId) : null,
          folderId: folderId ? Number(folderId) : null,
          visibility,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || 'Could not import PDF from this URL.');
        return;
      }
      await refreshProfile();
      toast.success('Document imported to your StudyVault.');
      router.push(`/documents/${data.document.id}`);
    } catch {
      setError('Network error while importing URL.');
    } finally {
      setUploading(false);
    }
  };

  return (
    <AppShell title="Upload Document" breadcrumb="Workspace / Upload">
      <div className="max-w-3xl space-y-6">
        {/* Source Mode Switch */}
        <div className="inline-flex items-center gap-1 rounded-lg bg-[#F2F0EB] p-1 dark:bg-[#222220]">
          <button
            type="button"
            onClick={() => {
              setMode('file');
              setError(null);
            }}
            className={`inline-flex items-center gap-2 rounded-md px-4 py-2 text-xs font-medium transition-colors ${
              mode === 'file'
                ? 'bg-white text-[#1C1917] shadow-sm dark:bg-[#181817] dark:text-[#F5F5F4]'
                : 'text-[#57534E] dark:text-[#A8A29E]'
            }`}
          >
            <UploadCloud className="h-4 w-4" />
            Upload File
          </button>
          <button
            type="button"
            onClick={() => {
              setMode('url');
              setError(null);
            }}
            className={`inline-flex items-center gap-2 rounded-md px-4 py-2 text-xs font-medium transition-colors ${
              mode === 'url'
                ? 'bg-white text-[#1C1917] shadow-sm dark:bg-[#181817] dark:text-[#F5F5F4]'
                : 'text-[#57534E] dark:text-[#A8A29E]'
            }`}
          >
            <Link2 className="h-4 w-4" />
            Import Direct URL
          </button>
        </div>

        <p className="text-xs text-[#66615B] dark:text-[#A8A29E]">
          Just want to view a file once without uploading?{' '}
          <Link href="/open" className="font-medium text-[#1E3A8A] hover:underline dark:text-[#60A5FA]">
            Quick Open PDF
          </Link>
        </p>

        {error && (
          <div className="rounded-md border border-[#FECACA] bg-[#FEF2F2] px-4 py-3 text-sm text-[#991B1B] dark:border-[#7F1D1D] dark:bg-[#450A0A]/40 dark:text-[#FCA5A5]">
            {error}
          </div>
        )}

        <form
          onSubmit={mode === 'file' ? handleFileSubmit : handleUrlImport}
          className="space-y-6 rounded-lg border border-[#E4E0D8] bg-white p-6 sm:p-8 dark:border-[#2E2D2A] dark:bg-[#181817]"
        >
          {mode === 'file' ? (
            <div className="space-y-3">
              <input
                ref={fileInputRef}
                type="file"
                accept="application/pdf,.pdf,text/html,.html,.htm"
                className="hidden"
                onChange={(e) => handleFilePicked(e.target.files?.[0] ?? null)}
              />

              {selectedFile ? (
                <div className="rounded-lg border border-[#C8C2B6] bg-[#FAF9F6] p-4 sm:p-5 space-y-4 overflow-hidden dark:border-[#3A3834] dark:bg-[#111110]">
                  <div className="flex items-start gap-3.5 min-w-0">
                    {thumbDataUrl ? (
                      <img
                        src={thumbDataUrl}
                        alt="Generated PDF preview thumbnail"
                        className="h-20 w-16 shrink-0 rounded border border-[#E4E0D8] object-cover bg-white"
                      />
                    ) : isHtmlFileName(selectedFile.name) ? (
                      <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-lg bg-[#EFF6FF] text-[#1E3A8A] border border-[#BFDBFE] dark:bg-[#1E3A8A]/25 dark:text-[#60A5FA] dark:border-[#1E3A8A]/50">
                        <FileCode className="h-6 w-6" />
                      </div>
                    ) : (
                      <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-lg bg-[#EFF6FF] text-[#1E3A8A] border border-[#BFDBFE] dark:bg-[#1E3A8A]/25 dark:text-[#60A5FA] dark:border-[#1E3A8A]/50">
                        <FileText className="h-6 w-6" />
                      </div>
                    )}

                    <div className="min-w-0 flex-1 space-y-1">
                      <p className="font-medium text-sm leading-snug text-[#1C1917] dark:text-[#F5F5F4] break-all">
                        {selectedFile.name}
                      </p>
                      <p className="text-xs font-mono tabular-nums text-[#66615B] dark:text-[#A8A29E] flex flex-wrap items-center gap-x-2 gap-y-0.5">
                        <span>{formatBytes(selectedFile.size)}</span>
                        <span>·</span>
                        <span>
                          {isHtmlFileName(selectedFile.name) ? 'HTML note' : 'PDF document'}
                        </span>
                        {detectedPages ? (
                          <>
                            <span>·</span>
                            <span>
                              {isHtmlFileName(selectedFile.name)
                                ? `~${detectedPages}p`
                                : `${detectedPages}p`}
                            </span>
                          </>
                        ) : null}
                        {htmlMeta && htmlMeta.wordCount > 0 ? (
                          <>
                            <span>·</span>
                            <span>{htmlMeta.readingMinutes} min read</span>
                          </>
                        ) : null}
                      </p>
                      {htmlMeta && htmlMeta.excerpt && (
                        <p className="text-xs leading-relaxed text-[#57534E] dark:text-[#A8A29E] line-clamp-2 pt-0.5">
                          {htmlMeta.excerpt}
                        </p>
                      )}
                    </div>
                  </div>

                  {htmlIsWrapper && (
                    <div className="flex items-start gap-2 rounded-md border border-[#FDE68A] bg-[#FFFBEB] px-3 py-2.5 text-xs text-[#92400E] dark:border-[#78350F] dark:bg-[#451A03]/40 dark:text-[#FDE68A]">
                      <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
                      <p className="leading-relaxed">
                        This file looks like a saved browser &ldquo;Cookie check&rdquo; redirect
                        page instead of actual study notes. Try downloading the original PDF/HTML
                        again after completing the page check in Chrome.
                      </p>
                    </div>
                  )}

                  {htmlMeta && htmlMeta.headings.length > 0 && (
                    <div className="border-t border-[#E4E0D8] pt-3 dark:border-[#2E2D2A]">
                      <p className="text-[11px] font-medium text-[#66615B] dark:text-[#A8A29E] mb-1.5">
                        Detected sections ({htmlMeta.headings.length})
                      </p>
                      <ul className="space-y-1 text-xs text-[#44403C] dark:text-[#D6D3D1]">
                        {htmlMeta.headings.slice(0, 4).map((h) => (
                          <li key={h.id} className="truncate">
                            <span className="font-mono text-[10px] text-[#78716C] mr-1.5">
                              H{h.level}
                            </span>
                            {h.text}
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}

                  {isHtmlFileName(selectedFile.name) && htmlPreviewSrcDoc && showHtmlPreview && (
                    <div className="space-y-2 border-t border-[#E4E0D8] pt-3 dark:border-[#2E2D2A]">
                      <div className="flex items-center justify-between text-[11px] text-[#15803D] dark:text-[#86EFAC]">
                        <span className="inline-flex items-center gap-1">
                          <ShieldCheck className="h-3.5 w-3.5" />
                          Sandboxed live preview (scripts disabled)
                        </span>
                      </div>
                      <div className="overflow-hidden rounded-md border border-[#D6D1C7] bg-white dark:border-[#2E2D2A]">
                        <iframe
                          title="Selected HTML note preview"
                          sandbox=""
                          referrerPolicy="no-referrer"
                          srcDoc={htmlPreviewSrcDoc}
                          className="w-full h-64 border-0 block"
                        />
                      </div>
                    </div>
                  )}

                  <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#E4E0D8] pt-3 dark:border-[#2E2D2A]">
                    <div className="flex flex-wrap items-center gap-2">
                      {isHtmlFileName(selectedFile.name) && htmlPreviewSrcDoc && (
                        <button
                          type="button"
                          onClick={() => setShowHtmlPreview((v) => !v)}
                          className="inline-flex items-center gap-1.5 rounded-md border border-[#E4E0D8] bg-white px-2.5 py-1.5 text-xs font-medium text-[#1C1917] hover:bg-[#F2F0EB] dark:border-[#2E2D2A] dark:bg-[#181817] dark:text-[#F5F5F4] dark:hover:bg-[#222220]"
                        >
                          {showHtmlPreview ? (
                            <EyeOff className="h-3.5 w-3.5" />
                          ) : (
                            <Eye className="h-3.5 w-3.5" />
                          )}
                          {showHtmlPreview ? 'Hide preview' : 'Quick preview'}
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => fileInputRef.current?.click()}
                        className="inline-flex items-center gap-1.5 rounded-md border border-[#E4E0D8] bg-white px-2.5 py-1.5 text-xs font-medium text-[#1C1917] hover:bg-[#F2F0EB] dark:border-[#2E2D2A] dark:bg-[#181817] dark:text-[#F5F5F4] dark:hover:bg-[#222220]"
                      >
                        <RefreshCw className="h-3.5 w-3.5" />
                        Replace
                      </button>
                    </div>
                    <button
                      type="button"
                      onClick={clearSelectedFile}
                      className="inline-flex items-center gap-1 rounded-md px-2 py-1.5 text-xs font-medium text-[#B91C1C] hover:bg-[#FEF2F2] dark:text-[#FCA5A5] dark:hover:bg-[#450A0A]/40"
                    >
                      <X className="h-3.5 w-3.5" />
                      Remove
                    </button>
                  </div>
                </div>
              ) : (
                <div
                  onDragOver={(e) => {
                    e.preventDefault();
                    setDragActive(true);
                  }}
                  onDragLeave={() => setDragActive(false)}
                  onDrop={(e) => {
                    e.preventDefault();
                    setDragActive(false);
                    const dropped = e.dataTransfer.files?.[0] ?? null;
                    void handleFilePicked(dropped);
                  }}
                  onClick={() => fileInputRef.current?.click()}
                  className={`cursor-pointer rounded-lg border border-dashed px-5 py-8 sm:p-10 text-center transition-colors ${
                    dragActive
                      ? 'border-[#1E3A8A] bg-[#EFF6FF] dark:border-[#3B82F6] dark:bg-[#1E3A8A]/20'
                      : 'border-[#C8C2B6] bg-[#FAF9F6] hover:border-[#1E3A8A] dark:border-[#44403C] dark:bg-[#111110]'
                  }`}
                >
                  <div className="space-y-2">
                    <UploadCloud className="mx-auto h-8 w-8 text-[#66615B]" />
                    <p className="text-sm font-medium text-[#1C1917] dark:text-[#F5F5F4]">
                      Tap to pick a PDF or HTML note
                    </p>
                    <p className="text-xs text-[#66615B] dark:text-[#A8A29E]">
                      PDF (.pdf, max 15 MB) · HTML (.html, .htm, max 10 MB)
                    </p>
                  </div>
                </div>
              )}

              {appUser && (
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[#66615B] dark:text-[#A8A29E] px-0.5">
                  <span className="inline-flex items-center gap-1.5">
                    <Cloud className="h-3.5 w-3.5 text-[#1E3A8A] dark:text-[#60A5FA]" />
                    Stored in Cloud Vault — uses 0 MB of your phone storage
                  </span>
                  <span className="font-mono tabular-nums">
                    {formatBytes(Math.max(0, appUser.storageQuotaBytes - appUser.storageUsedBytes))} free
                  </span>
                </div>
              )}
            </div>
          ) : (
            <div className="space-y-2">
              <label htmlFor="sourceUrl" className="text-xs font-medium">
                Direct public PDF or HTML URL
              </label>
              <Input
                id="sourceUrl"
                type="url"
                required
                value={sourceUrl}
                onChange={(e) => setSourceUrl(e.target.value)}
                placeholder="https://university.edu/course/lecture-01.pdf or .html"
              />
              <p className="text-xs text-[#66615B] dark:text-[#A8A29E]">
                Direct PDF, HTML notes, Chrome, Drive, Dropbox, GitHub, or arXiv links.
              </p>
            </div>
          )}

          {/* Metadata Fields */}
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div className="sm:col-span-2 space-y-1.5">
              <label htmlFor="title" className="text-xs font-medium">
                Document title
              </label>
              <Input
                id="title"
                required
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="e.g. Linear Algebra Midterm Review Notes"
              />
            </div>

            <div className="space-y-1.5">
              <label htmlFor="subject" className="text-xs font-medium">
                Subject
              </label>
              <Input
                id="subject"
                required
                value={subject}
                onChange={(e) => setSubject(e.target.value)}
                placeholder="e.g. Mathematics"
              />
            </div>

            <div className="space-y-1.5">
              <label htmlFor="courseCode" className="text-xs font-medium">
                Course code (optional)
              </label>
              <Input
                id="courseCode"
                value={courseCode}
                onChange={(e) => setCourseCode(e.target.value)}
                placeholder="e.g. MATH 204"
              />
            </div>

            <div className="space-y-1.5">
              <label htmlFor="university" className="text-xs font-medium">
                University / College
              </label>
              <Input
                id="university"
                required
                value={university}
                onChange={(e) => setUniversity(e.target.value)}
                placeholder="e.g. University of Toronto"
              />
            </div>

            <div className="space-y-1.5">
              <label htmlFor="semester" className="text-xs font-medium">
                Semester
              </label>
              <Input
                id="semester"
                required
                value={semester}
                onChange={(e) => setSemester(e.target.value)}
                placeholder="e.g. Semester 4"
              />
            </div>

            <div className="space-y-1.5">
              <label htmlFor="category" className="text-xs font-medium">
                Category
              </label>
              <select
                id="category"
                value={categoryId}
                onChange={(e) => setCategoryId(e.target.value)}
                className="flex h-10 w-full rounded-md border border-[#E4E0D8] bg-white px-3 text-sm dark:border-[#2E2D2A] dark:bg-[#111110]"
              >
                <option value="">Select category…</option>
                {categories.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            </div>

            <div className="space-y-1.5">
              <label htmlFor="folder" className="text-xs font-medium">
                Vault folder (optional)
              </label>
              <select
                id="folder"
                value={folderId}
                onChange={(e) => setFolderId(e.target.value)}
                className="flex h-10 w-full rounded-md border border-[#E4E0D8] bg-white px-3 text-sm dark:border-[#2E2D2A] dark:bg-[#111110]"
              >
                <option value="">Root (no folder)</option>
                {folders.map((f) => (
                  <option key={f.id} value={f.id}>
                    {f.name}
                  </option>
                ))}
              </select>
            </div>

            <div className="sm:col-span-2 space-y-1.5">
              <label htmlFor="visibility" className="text-xs font-medium">
                Visibility
              </label>
              <select
                id="visibility"
                value={visibility}
                onChange={(e) =>
                  setVisibility(e.target.value as 'private' | 'unlisted' | 'public')
                }
                className="flex h-10 w-full rounded-md border border-[#E4E0D8] bg-white px-3 text-sm dark:border-[#2E2D2A] dark:bg-[#111110]"
              >
                <option value="private">Private — only you and explicitly invited users</option>
                <option value="unlisted">Unlisted — accessible via revocable sharing links</option>
                <option value="public">Public — discoverable and downloadable by everyone</option>
              </select>
            </div>

            <div className="sm:col-span-2 space-y-1.5">
              <label htmlFor="description" className="text-xs font-medium">
                Description (optional)
              </label>
              <textarea
                id="description"
                rows={3}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Summarize key topics, chapters, or exam coverage…"
                className="w-full rounded-md border border-[#E4E0D8] bg-white p-3 text-sm dark:border-[#2E2D2A] dark:bg-[#111110]"
              />
            </div>
          </div>

          {uploading && mode === 'file' && (
            <div className="space-y-2">
              <div className="flex items-center justify-between text-xs font-mono tabular-nums">
                <span>Uploading…</span>
                <span>{progress}%</span>
              </div>
              <div className="h-2 w-full rounded-full bg-[#F2F0EB] dark:bg-[#222220] overflow-hidden">
                <div
                  className="h-full bg-[#1E3A8A] dark:bg-[#3B82F6] transition-all"
                  style={{ width: `${progress}%` }}
                />
              </div>
            </div>
          )}

          <div className="flex items-center gap-3 pt-2">
            <Button type="submit" disabled={uploading} size="lg">
              {uploading ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  {mode === 'file' ? 'Uploading…' : 'Importing…'}
                </>
              ) : mode === 'file' ? (
                'Upload Document'
              ) : (
                'Import Document'
              )}
            </Button>
            {uploading && mode === 'file' && (
              <Button type="button" variant="outline" onClick={handleCancelUpload}>
                Cancel upload
              </Button>
            )}
          </div>
        </form>
      </div>
    </AppShell>
  );
}

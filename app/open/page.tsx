'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import {
  AlertCircle,
  FileCode,
  FilePlus2,
  FileText,
  ShieldCheck,
  Upload,
  X,
} from 'lucide-react';
import { toast } from 'sonner';
import { SiteHeader } from '../../components/layout/site-header';
import { SiteFooter } from '../../components/layout/site-footer';
import { PdfViewer } from '../../components/documents/pdf-viewer';
import { Button } from '../../components/ui/button';
import { formatBytes } from '../../src/lib/format';
import { isHtmlFileName, stripDocumentExtensions } from '../../src/lib/html-utils';

interface LocalDocument {
  id: string;
  fileName: string;
  title: string;
  mimeType: string;
  sizeBytes: number;
  lastModified: number;
  objectUrl: string;
  isHtml: boolean;
}

function isSupportedFile(file: File): boolean {
  const lower = file.name.toLowerCase();
  return (
    file.type === 'application/pdf' ||
    file.type === 'text/html' ||
    lower.endsWith('.pdf') ||
    lower.endsWith('.html') ||
    lower.endsWith('.htm')
  );
}

export default function QuickOpenPage() {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const docsRef = useRef<LocalDocument[]>([]);
  const [docs, setDocs] = useState<LocalDocument[]>([]);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [dragActive, setDragActive] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    docsRef.current = docs;
  }, [docs]);

  // Revoke all temporary object URLs when leaving the page to release device RAM
  useEffect(() => {
    return () => {
      for (const d of docsRef.current) {
        URL.revokeObjectURL(d.objectUrl);
      }
    };
  }, []);

  const addFiles = useCallback((fileList: FileList | File[]) => {
    const incoming = Array.from(fileList);
    if (incoming.length === 0) return;

    const added: LocalDocument[] = [];
    let rejectedCount = 0;
    let emptyCount = 0;

    for (const file of incoming) {
      if (!isSupportedFile(file)) {
        rejectedCount += 1;
        continue;
      }
      if (file.size === 0) {
        emptyCount += 1;
        continue;
      }
      const isHtml = isHtmlFileName(file.name) || file.type === 'text/html';
      const mimeType = isHtml ? 'text/html' : 'application/pdf';
      const objectUrl = URL.createObjectURL(file);
      const id = `${file.name}-${file.size}-${file.lastModified}-${Math.random().toString(36).slice(2, 8)}`;

      added.push({
        id,
        fileName: file.name,
        title: stripDocumentExtensions(file.name) || file.name,
        mimeType,
        sizeBytes: file.size,
        lastModified: file.lastModified,
        objectUrl,
        isHtml,
      });
    }

    if (rejectedCount > 0) {
      const msg = 'Only PDF (.pdf) and HTML note (.html, .htm) files can be opened here.';
      setError(msg);
      toast.error(msg);
    } else if (emptyCount > 0) {
      const msg = 'That file appears to be empty.';
      setError(msg);
      toast.error(msg);
    } else {
      setError(null);
    }

    if (added.length > 0) {
      setDocs((prev) => [...prev, ...added]);
      setActiveId(added[added.length - 1].id);
    }

    if (inputRef.current) {
      inputRef.current.value = '';
    }
  }, []);

  const closeDoc = useCallback((id: string) => {
    setDocs((prev) => {
      const target = prev.find((d) => d.id === id);
      if (target) {
        URL.revokeObjectURL(target.objectUrl);
      }
      const next = prev.filter((d) => d.id !== id);
      setActiveId((current) => {
        if (current !== id) return current;
        return next.length > 0 ? next[next.length - 1].id : null;
      });
      return next;
    });
  }, []);

  const closeAll = useCallback(() => {
    for (const d of docsRef.current) {
      URL.revokeObjectURL(d.objectUrl);
    }
    setDocs([]);
    setActiveId(null);
    setError(null);
  }, []);

  const handleDrop = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    setDragActive(false);
    if (e.dataTransfer.files?.length) {
      addFiles(e.dataTransfer.files);
    }
  };

  const activeDoc = docs.find((d) => d.id === activeId) ?? docs[docs.length - 1] ?? null;

  return (
    <div className="min-h-screen flex flex-col bg-[#FAF9F6] dark:bg-[#111110]">
      <SiteHeader />

      <main className="flex-1 mx-auto w-full max-w-6xl px-3 sm:px-6 py-5 sm:py-8 space-y-4 sm:space-y-6">
        <input
          ref={inputRef}
          type="file"
          multiple
          accept=".pdf,.html,.htm,application/pdf,text/html"
          className="hidden"
          onChange={(e) => {
            if (e.target.files) addFiles(e.target.files);
          }}
        />

        {!activeDoc ? (
          <div className="mx-auto max-w-2xl space-y-6 py-4 sm:py-10">
            <div className="space-y-2 text-center sm:text-left">
              <h1 className="font-serif text-3xl sm:text-4xl font-semibold tracking-tight text-[#1C1917] dark:text-[#F5F5F4]">
                Quick Open PDF
              </h1>
              <p className="text-sm sm:text-base text-[#57534E] dark:text-[#A8A29E] leading-relaxed">
                Read any PDF or HTML note straight from your phone or computer — no upload and no sign-in required.
              </p>
            </div>

            {error && (
              <div className="flex items-start gap-2.5 rounded-lg border border-[#FECACA] bg-[#FEF2F2] px-4 py-3 text-sm text-[#991B1B] dark:border-[#7F1D1D] dark:bg-[#450A0A]/40 dark:text-[#FCA5A5]">
                <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
                <span>{error}</span>
              </div>
            )}

            <div
              role="button"
              tabIndex={0}
              onClick={() => inputRef.current?.click()}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  inputRef.current?.click();
                }
              }}
              onDragOver={(e) => {
                e.preventDefault();
                setDragActive(true);
              }}
              onDragLeave={(e) => {
                e.preventDefault();
                setDragActive(false);
              }}
              onDrop={handleDrop}
              className={`group flex flex-col items-center justify-center gap-4 rounded-xl border-2 border-dashed px-6 py-14 sm:py-20 text-center cursor-pointer transition-colors ${
                dragActive
                  ? 'border-[#1E3A8A] bg-[#EFF6FF] dark:border-[#3B82F6] dark:bg-[#1E3A8A]/15'
                  : 'border-[#D6D1C7] bg-white hover:border-[#1E3A8A]/60 hover:bg-[#FAF9F6] dark:border-[#3A3834] dark:bg-[#181817] dark:hover:border-[#60A5FA]/50'
              }`}
            >
              <div className="flex h-14 w-14 items-center justify-center rounded-full bg-[#F2F0EB] text-[#1E3A8A] transition-transform duration-200 group-hover:scale-105 dark:bg-[#222220] dark:text-[#60A5FA]">
                <FileText className="h-7 w-7" />
              </div>

              <div className="space-y-1.5">
                <p className="text-base font-medium text-[#1C1917] dark:text-[#F5F5F4]">
                  Tap to choose PDF or HTML file
                </p>
                <p className="text-xs sm:text-sm text-[#66615B] dark:text-[#A8A29E]">
                  Or drag and drop one or more files here to read immediately
                </p>
              </div>

              <Button
                type="button"
                size="sm"
                onClick={(e) => {
                  e.stopPropagation();
                  inputRef.current?.click();
                }}
              >
                <FilePlus2 className="h-4 w-4" />
                Open from Device
              </Button>
            </div>

            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-lg border border-[#E4E0D8] bg-white px-4 py-3 text-xs text-[#57534E] dark:border-[#2E2D2A] dark:bg-[#181817] dark:text-[#A8A29E]">
              <span className="inline-flex items-center gap-2">
                <ShieldCheck className="h-4 w-4 text-[#16A34A] shrink-0" />
                Opens locally in your browser — nothing is uploaded or saved to your account.
              </span>
              <Link
                href="/upload"
                className="font-medium text-[#1E3A8A] hover:underline whitespace-nowrap shrink-0 dark:text-[#60A5FA]"
              >
                Want to keep it? Upload to Vault
              </Link>
            </div>
          </div>
        ) : (
          <div className="space-y-3">
            {/* Compact session action bar */}
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[#E4E0D8] bg-white px-3 py-2 sm:px-4 dark:border-[#2E2D2A] dark:bg-[#181817]">
              <div className="flex items-center gap-2 min-w-0">
                {activeDoc.isHtml ? (
                  <FileCode className="h-4 w-4 text-[#1E3A8A] dark:text-[#60A5FA] shrink-0" />
                ) : (
                  <FileText className="h-4 w-4 text-[#1E3A8A] dark:text-[#60A5FA] shrink-0" />
                )}
                <div className="min-w-0">
                  <p className="text-xs sm:text-sm font-medium text-[#1C1917] dark:text-[#F5F5F4] truncate">
                    {activeDoc.fileName}
                  </p>
                  <p className="text-[11px] text-[#66615B] dark:text-[#A8A29E] truncate">
                    Temporary local preview · {formatBytes(activeDoc.sizeBytes)} · Not uploaded
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-1.5 shrink-0">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => inputRef.current?.click()}
                >
                  <FilePlus2 className="h-4 w-4" />
                  <span className="hidden sm:inline">Open Another</span>
                  <span className="sm:hidden">Open</span>
                </Button>
                <Button asChild variant="outline" size="sm" className="hidden sm:inline-flex">
                  <Link href="/upload">
                    <Upload className="h-4 w-4" />
                    Save to Vault
                  </Link>
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={docs.length > 1 ? closeAll : () => closeDoc(activeDoc.id)}
                  title={docs.length > 1 ? 'Close all temporary files' : 'Close file'}
                >
                  <X className="h-4 w-4" />
                  <span className="hidden sm:inline">{docs.length > 1 ? 'Close All' : 'Close'}</span>
                </Button>
              </div>
            </div>

            {/* Multi-file quick switcher tabs when more than 1 file is open */}
            {docs.length > 1 && (
              <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
                {docs.map((d) => {
                  const isActive = d.id === activeDoc.id;
                  return (
                    <div
                      key={d.id}
                      className={`inline-flex items-center gap-1 rounded-md border text-xs shrink-0 max-w-[220px] transition-colors ${
                        isActive
                          ? 'border-[#1E3A8A]/40 bg-[#EFF6FF] text-[#1E3A8A] dark:border-[#3B82F6]/50 dark:bg-[#1E3A8A]/20 dark:text-[#93C5FD]'
                          : 'border-[#E4E0D8] bg-white text-[#57534E] hover:bg-[#F2F0EB] dark:border-[#2E2D2A] dark:bg-[#181817] dark:text-[#A8A29E] dark:hover:bg-[#222220]'
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => setActiveId(d.id)}
                        className="pl-2.5 py-1.5 truncate font-medium"
                      >
                        {d.fileName}
                      </button>
                      <button
                        type="button"
                        aria-label={`Close ${d.fileName}`}
                        onClick={() => closeDoc(d.id)}
                        className="pr-2 pl-1 py-1.5 opacity-70 hover:opacity-100"
                      >
                        <X className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  );
                })}
              </div>
            )}

            {error && (
              <div className="flex items-center justify-between gap-2 rounded-md border border-[#FECACA] bg-[#FEF2F2] px-3 py-2 text-xs text-[#991B1B] dark:border-[#7F1D1D] dark:bg-[#450A0A]/40 dark:text-[#FCA5A5]">
                <span>{error}</span>
                <button
                  type="button"
                  onClick={() => setError(null)}
                  aria-label="Dismiss message"
                  className="p-0.5 hover:opacity-80"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
            )}

            {/* Full PdfViewer / HtmlViewer running 100% locally off the browser blob URL */}
            <div
              onDragOver={(e) => e.preventDefault()}
              onDrop={handleDrop}
            >
              <PdfViewer
                key={activeDoc.id}
                previewUrl={activeDoc.objectUrl}
                downloadUrl={null}
                title={activeDoc.title}
                fileName={activeDoc.fileName}
                mimeType={activeDoc.mimeType}
                storageKey={`quick:${activeDoc.fileName}:${activeDoc.sizeBytes}:${activeDoc.lastModified}`}
                isAuthenticated={false}
              />
            </div>
          </div>
        )}
      </main>

      <SiteFooter />
    </div>
  );
}

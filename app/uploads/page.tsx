'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { Upload } from 'lucide-react';
import { AppShell } from '../../components/layout/app-shell';
import { DocumentCard, type DocumentSummary } from '../../components/documents/document-card';
import { Button } from '../../components/ui/button';
import { useAuth } from '../../components/providers/auth-provider';
import { authFetch } from '../../src/lib/firebase';

export default function MyUploadsPage() {
  const { appUser } = useAuth();
  const [docs, setDocs] = useState<DocumentSummary[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (!appUser) return;
    authFetch('/api/documents?scope=mine&pageSize=48')
      .then((r) => r.json())
      .then((d) => setDocs(d.documents ?? []))
      .finally(() => setLoading(false));
  }, [appUser]);

  return (
    <AppShell
      title="My Uploads"
      breadcrumb="Workspace / My Uploads"
      actions={
        <Button asChild size="sm">
          <Link href="/upload">
            <Upload className="h-4 w-4" />
            Upload PDF
          </Link>
        </Button>
      }
    >
      {loading ? (
        <p className="text-sm text-[#66615B]">Loading uploads…</p>
      ) : docs.length === 0 ? (
        <div className="rounded-lg border border-[#E4E0D8] bg-white px-6 py-16 text-center space-y-3 dark:border-[#2E2D2A] dark:bg-[#181817]">
          <h2 className="font-serif text-xl font-medium">No uploads yet</h2>
          <p className="text-sm text-[#66615B] dark:text-[#A8A29E]">
            Share lecture notes publicly or store personal PDFs privately in your vault.
          </p>
          <Button asChild size="sm">
            <Link href="/upload">Upload your first PDF</Link>
          </Button>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-6 sm:grid-cols-2 lg:grid-cols-3">
          {docs.map((doc) => (
            <DocumentCard key={doc.id} doc={doc} />
          ))}
        </div>
      )}
    </AppShell>
  );
}

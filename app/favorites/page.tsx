'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { AppShell } from '../../components/layout/app-shell';
import { DocumentCard, type DocumentSummary } from '../../components/documents/document-card';
import { Button } from '../../components/ui/button';
import { useAuth } from '../../components/providers/auth-provider';
import { authFetch } from '../../src/lib/firebase';

export default function FavoritesPage() {
  const { appUser } = useAuth();
  const [docs, setDocs] = useState<DocumentSummary[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (!appUser) return;
    authFetch('/api/documents?scope=favorites&pageSize=48')
      .then((r) => r.json())
      .then((d) => setDocs(d.documents ?? []))
      .finally(() => setLoading(false));
  }, [appUser]);

  return (
    <AppShell title="Saved Favorites" breadcrumb="Workspace / Favorites">
      {loading ? (
        <p className="text-sm text-[#66615B]">Loading favorites…</p>
      ) : docs.length === 0 ? (
        <div className="rounded-lg border border-[#E4E0D8] bg-white px-6 py-16 text-center space-y-3 dark:border-[#2E2D2A] dark:bg-[#181817]">
          <h2 className="font-serif text-xl font-medium">No saved documents yet</h2>
          <p className="text-sm text-[#66615B] dark:text-[#A8A29E]">
            Click the bookmark icon on any PDF card to save it for quick access.
          </p>
          <Button asChild size="sm">
            <Link href="/explore">Explore library</Link>
          </Button>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-6 sm:grid-cols-2 lg:grid-cols-3">
          {docs.map((doc) => (
            <DocumentCard
              key={doc.id}
              doc={doc}
              onFavoriteChange={(id, fav) => {
                if (!fav) setDocs((prev) => prev.filter((item) => item.id !== id));
              }}
            />
          ))}
        </div>
      )}
    </AppShell>
  );
}

import { Suspense } from 'react';
import { SiteHeader } from '../../components/layout/site-header';
import { SiteFooter } from '../../components/layout/site-footer';
import { ExploreBrowser } from '../../components/documents/explore-browser';

export default function SearchPage() {
  return (
    <div className="min-h-screen flex flex-col">
      <SiteHeader />
      <main className="flex-1">
        <Suspense
          fallback={
            <div className="mx-auto max-w-6xl px-6 py-14 text-sm text-[#66615B]">
              Loading search results…
            </div>
          }
        >
          <ExploreBrowser
            heading="Search PDFs & Notes"
            subheading="Search your vault, shared notes, and the public archive — or paste an external PDF link."
            basePath="/search"
          />
        </Suspense>
      </main>
      <SiteFooter />
    </div>
  );
}

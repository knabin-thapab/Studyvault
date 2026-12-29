import { Suspense } from 'react';
import { SiteHeader } from '../../components/layout/site-header';
import { SiteFooter } from '../../components/layout/site-footer';
import { ExploreBrowser } from '../../components/documents/explore-browser';

export default function ExplorePage() {
  return (
    <div className="min-h-screen flex flex-col">
      <SiteHeader />
      <main className="flex-1">
        <Suspense
          fallback={
            <div className="mx-auto max-w-6xl px-6 py-14 text-sm text-[#66615B]">
              Loading library…
            </div>
          }
        >
          <ExploreBrowser basePath="/explore" />
        </Suspense>
      </main>
      <SiteFooter />
    </div>
  );
}

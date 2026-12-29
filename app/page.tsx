import Link from 'next/link';
import { asc, desc, eq, sql } from 'drizzle-orm';
import { FileText, Upload } from 'lucide-react';
import { db, hasDatabaseConfig } from '../src/db/index.ts';
import { documentCategories, documents, profiles } from '../src/db/schema.ts';
import { DEFAULT_CATEGORIES, ensureSeeded } from '../src/lib/seed.ts';
import { SiteHeader } from '../components/layout/site-header';
import { SiteFooter } from '../components/layout/site-footer';
import { HeroSearch } from '../components/home/hero-search';
import { HomeAuthRedirect } from '../components/home/home-auth-redirect';
import { PublicLibrarySection } from '../components/home/public-library-section';
import { Button } from '../components/ui/button';

export const dynamic = 'force-dynamic';

export default async function HomePage() {
  let categories: {
    id: number;
    slug: string;
    name: string;
    description: string;
    publicCount: number;
    totalDownloads: number;
  }[] = DEFAULT_CATEGORIES.map((c, idx) => ({
    id: idx + 1,
    slug: c.slug,
    name: c.name,
    description: c.description,
    publicCount: 0,
    totalDownloads: 0,
  }));

  let initialDocs: {
    id: number;
    title: string;
    description: string;
    subject: string;
    courseCode: string;
    university: string;
    semester: string;
    fileName: string;
    mimeType: string;
    fileSizeBytes: number;
    pageCount: number;
    visibility: string;
    thumbnailUrl: string;
    downloadCount: number;
    viewCount: number;
    createdAt: string;
    categoryName: string | null;
    categorySlug: string | null;
    uploaderName: string;
  }[] = [];

  if (hasDatabaseConfig()) {
    try {
      await ensureSeeded();

      const [dbCategories, recentPublic] = await Promise.all([
        db
          .select({
            id: documentCategories.id,
            slug: documentCategories.slug,
            name: documentCategories.name,
            description: documentCategories.description,
            publicCount: sql<number>`count(CASE WHEN ${documents.visibility} = 'public' AND ${documents.moderationStatus} = 'approved' THEN 1 END)::int`,
            totalDownloads: sql<number>`coalesce(sum(CASE WHEN ${documents.visibility} = 'public' AND ${documents.moderationStatus} = 'approved' THEN ${documents.downloadCount} ELSE 0 END), 0)::int`,
          })
          .from(documentCategories)
          .leftJoin(documents, eq(documents.categoryId, documentCategories.id))
          .groupBy(documentCategories.id)
          .orderBy(asc(documentCategories.sortOrder)),
        db
          .select({
            id: documents.id,
            title: documents.title,
            description: documents.description,
            subject: documents.subject,
            courseCode: documents.courseCode,
            university: documents.university,
            semester: documents.semester,
            fileName: documents.fileName,
            mimeType: documents.mimeType,
            fileSizeBytes: documents.fileSizeBytes,
            pageCount: documents.pageCount,
            visibility: documents.visibility,
            thumbnailUrl: documents.thumbnailUrl,
            downloadCount: documents.downloadCount,
            viewCount: documents.viewCount,
            createdAt: documents.createdAt,
            categoryName: documentCategories.name,
            categorySlug: documentCategories.slug,
            uploaderName: profiles.displayName,
          })
          .from(documents)
          .leftJoin(documentCategories, eq(documents.categoryId, documentCategories.id))
          .leftJoin(profiles, eq(documents.ownerId, profiles.userId))
          .where(sql`${documents.visibility} = 'public' AND ${documents.moderationStatus} = 'approved'`)
          .orderBy(desc(documents.isFeatured), desc(documents.createdAt))
          .limit(6),
      ]);

      if (dbCategories.length > 0) {
        categories = dbCategories;
      }
      initialDocs = recentPublic.map((doc) => ({
        ...doc,
        createdAt: doc.createdAt.toISOString(),
        uploaderName: doc.uploaderName ?? 'Student',
      }));
    } catch (error) {
      console.error('HomePage database query failed (rendering fallback):', error);
    }
  }

  return (
    <div className="min-h-screen flex flex-col">
      <HomeAuthRedirect />
      <SiteHeader />

      <main className="flex-1">
        {/* Clean Split Hero */}
        <section className="border-b border-[#E4E0D8] dark:border-[#2E2D2A]">
          <div className="mx-auto grid max-w-6xl grid-cols-1 items-center gap-10 px-6 py-12 lg:grid-cols-12 lg:gap-12 lg:py-16">
            <div className="flex flex-col justify-center space-y-5 lg:col-span-6">
              <h1 className="font-serif text-4xl font-semibold leading-[1.12] tracking-tight text-[#1C1917] sm:text-5xl dark:text-[#F5F5F4] text-balance">
                Paste a PDF link. Preview and download.
              </h1>
              <p className="max-w-md text-base leading-relaxed text-[#57534E] dark:text-[#A8A29E]">
                Direct PDF links, Drive, Dropbox, GitHub, and arXiv — or upload notes to your private vault.
              </p>
              <HeroSearch />
              <div className="flex flex-wrap items-center gap-3 pt-1 text-sm">
                <Button asChild size="sm">
                  <Link href="/open">
                    <FileText className="h-4 w-4" />
                    Open Local PDF
                  </Link>
                </Button>
                <Button asChild variant="outline" size="sm">
                  <Link href="/upload">
                    <Upload className="h-4 w-4" />
                    Upload PDF
                  </Link>
                </Button>
                <Link
                  href="/vault"
                  className="text-sm font-medium text-[#1E3A8A] hover:underline dark:text-[#60A5FA]"
                >
                  Open Vault
                </Link>
              </div>
            </div>

            <div className="lg:col-span-6">
              <div className="relative w-full aspect-[4/3] overflow-hidden rounded-xl border border-[#E4E0D8] bg-[#F2F0EB] dark:border-[#2E2D2A] dark:bg-[#181817]">
                <img
                  src="/images/hero_library_desk.jpg"
                  alt="Study desk with notebooks and printed lecture sheets"
                  referrerPolicy="no-referrer"
                  className="h-full w-full object-cover"
                />
              </div>
            </div>
          </div>
        </section>

        <PublicLibrarySection initialDocs={initialDocs} categories={categories} />
      </main>

      <SiteFooter />
    </div>
  );
}

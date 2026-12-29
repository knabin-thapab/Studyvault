import { db, hasDatabaseConfig } from '../db/index.ts';
import { documentCategories } from '../db/schema.ts';

export const DEFAULT_CATEGORIES = [
  { slug: 'class-notes', name: 'Class Notes', description: 'Lecture notes and handouts.', sortOrder: 1 },
  { slug: 'college-notes', name: 'College Notes', description: 'Course guides and revision packs.', sortOrder: 2 },
  { slug: 'assignments', name: 'Assignments', description: 'Problem sets and worked solutions.', sortOrder: 3 },
  { slug: 'lab-reports', name: 'Lab Reports', description: 'Lab procedures and reports.', sortOrder: 4 },
  { slug: 'practical-files', name: 'Practical Files', description: 'Practical records and workbooks.', sortOrder: 5 },
  { slug: 'question-papers', name: 'Question Papers', description: 'Midterm and quiz papers.', sortOrder: 6 },
  { slug: 'past-exams', name: 'Past Exams', description: 'Final exam papers.', sortOrder: 7 },
  { slug: 'study-materials', name: 'Study Materials', description: 'Formula sheets and references.', sortOrder: 8 },
];

let seedPromise: Promise<void> | null = null;

export async function ensureSeeded(): Promise<void> {
  if (!hasDatabaseConfig()) return;
  if (seedPromise) return seedPromise;
  seedPromise = runSeed().catch((err) => {
    seedPromise = null;
    console.error('Category seed failed:', err);
  });
  return seedPromise;
}

async function runSeed() {
  for (const cat of DEFAULT_CATEGORIES) {
    await db
      .insert(documentCategories)
      .values(cat)
      .onConflictDoNothing({ target: documentCategories.slug });
  }
}

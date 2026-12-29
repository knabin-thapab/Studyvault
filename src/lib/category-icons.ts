import {
  Archive,
  BookOpen,
  ClipboardList,
  FileQuestion,
  FlaskConical,
  GraduationCap,
  Layers,
  NotebookPen,
  type LucideIcon,
} from 'lucide-react';

export function getCategoryIcon(slug: string): LucideIcon {
  switch (slug) {
    case 'class-notes':
      return NotebookPen;
    case 'college-notes':
      return GraduationCap;
    case 'assignments':
      return ClipboardList;
    case 'lab-reports':
      return FlaskConical;
    case 'practical-files':
      return Layers;
    case 'question-papers':
      return FileQuestion;
    case 'past-exams':
      return Archive;
    case 'study-materials':
      return BookOpen;
    default:
      return BookOpen;
  }
}

export function isSafeInternalPath(path: string | null | undefined, fallback = '/dashboard'): string {
  if (!path) return fallback;
  const trimmed = path.trim();
  if (!trimmed.startsWith('/') || trimmed.startsWith('//') || trimmed.includes('\\')) {
    return fallback;
  }
  return trimmed;
}

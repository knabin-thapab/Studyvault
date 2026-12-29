import type { Metadata } from 'next';
import { Fraunces, Plus_Jakarta_Sans, JetBrains_Mono } from 'next/font/google';
import { Toaster } from 'sonner';
import './globals.css';
import { ThemeProvider } from '../components/providers/theme-provider';
import { AuthProvider } from '../components/providers/auth-provider';

const fraunces = Fraunces({
  subsets: ['latin'],
  weight: ['500', '600', '700'],
  variable: '--font-fraunces',
  display: 'swap',
});

const jakarta = Plus_Jakarta_Sans({
  subsets: ['latin'],
  weight: ['400', '500', '600', '700'],
  variable: '--font-jakarta',
  display: 'swap',
});

const jetbrains = JetBrains_Mono({
  subsets: ['latin'],
  weight: ['400', '500'],
  variable: '--font-jetbrains',
  display: 'swap',
});

export const metadata: Metadata = {
  title: 'StudyVault — Student PDF Library & Private Document Vault',
  description:
    'Discover, preview, download, and privately organize university lecture notes, past exams, lab reports, and personal study PDFs.',
  icons: {
    icon: [{ url: '/icon.svg', type: 'image/svg+xml' }],
    shortcut: '/icon.svg',
    apple: '/icon.svg',
  },
  openGraph: {
    title: 'StudyVault — Student PDF Library & Private Document Vault',
    description:
      'Discover, preview, download, and privately organize university lecture notes, past exams, lab reports, and personal study PDFs.',
    type: 'website',
  },
  twitter: {
    card: 'summary_large_image',
    title: 'StudyVault — Student PDF Library & Private Document Vault',
    description:
      'Discover, preview, download, and privately organize university lecture notes, past exams, lab reports, and personal study PDFs.',
  },
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html
      lang="en"
      className={`${fraunces.variable} ${jakarta.variable} ${jetbrains.variable}`}
      suppressHydrationWarning
    >
      <body
        className="font-sans antialiased bg-[#FAF9F6] text-[#1C1917] dark:bg-[#111110] dark:text-[#F5F5F4] min-h-screen flex flex-col"
        suppressHydrationWarning
      >
        <ThemeProvider>
          <AuthProvider>
            {children}
            <Toaster position="bottom-right" richColors />
          </AuthProvider>
        </ThemeProvider>
      </body>
    </html>
  );
}

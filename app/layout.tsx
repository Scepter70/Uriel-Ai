import type { Metadata, Viewport } from 'next';
import './globals.css';

/**
 * Root layout for the Uriel-AI Platform.
 * Created by Chetachukwu Sixtus Obiorah.
 */
export const metadata: Metadata = {
  title: 'Uriel-AI — Generative AI & Multi-Agent Platform',
  description:
    'A browser-based Generative AI and Multi-Agent platform featuring dual-engine LLM support (WebGPU + Cloud), client-side RAG, persistent chat history, and live agent orchestration.',
  keywords: [
    'Generative AI',
    'Multi-Agent',
    'WebLLM',
    'WebGPU',
    'RAG',
    'OpenRouter',
    'Groq',
    'Next.js',
    'Uriel-AI',
  ],
  authors: [{ name: 'Chetachukwu Sixtus Obiorah' }],
  creator: 'Chetachukwu Sixtus Obiorah',
  openGraph: {
    title: 'Uriel-AI — Generative AI & Multi-Agent Platform',
    description:
      'Run heavy AI agent workflows locally in the browser or via the cloud. Created by Chetachukwu Sixtus Obiorah.',
    type: 'website',
  },
};

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  maximumScale: 1,
  themeColor: '#0a0a0f',
};

export default function RootLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en" suppressHydrationWarning>
      <body className="min-h-screen bg-[var(--bg-primary)] text-[var(--text-primary)]">
        {children}
      </body>
    </html>
  );
}

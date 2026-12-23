import type { Metadata, Viewport } from 'next';
import './globals.css';

/**
 * Root layout for the Uriel-AI Platform.
 * Provides global metadata, viewport configuration (critical for WebGPU
 * canvas sizing on mobile), and the application shell.
 */
export const metadata: Metadata = {
  title: 'Uriel-AI — Generative AI & Multi-Agent Platform',
  description:
    'A browser-based Generative AI and Multi-Agent platform featuring dual-engine LLM support (WebGPU + Cloud), client-side RAG, and live agent orchestration.',
  keywords: [
    'Generative AI',
    'Multi-Agent',
    'WebLLM',
    'WebGPU',
    'RAG',
    'LangGraph',
    'OpenRouter',
    'Groq',
    'Next.js',
  ],
  authors: [{ name: 'Chetachukwu Sixtus Obi (Scepter70)' }],
  openGraph: {
    title: 'Uriel-AI — Generative AI & Multi-Agent Platform',
    description: 'Run heavy AI agent workflows locally in the browser or via the cloud.',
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

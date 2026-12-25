import type { Metadata } from 'next';
import './globals.css';

export const metadata: Metadata = {
  title: 'Uriel-AI | Advanced Multi-Agent Platform',
  description: 'Generative AI with web research, code execution, and multi-agent workflows.',
  manifest: '/Uriel-Ai/manifest.json',
  themeColor: '#7c3aed',
  appleWebApp: {
    capable: true,
    statusBarStyle: 'black-translucent',
    title: 'Uriel-AI',
  },
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className="dark">
      <head>
        <link rel="manifest" href="/Uriel-Ai/manifest.json" />
        <meta name="theme-color" content="#7c3aed" />
        <link rel="apple-touch-icon" href="https://em-content.zobj.net/source/twitter/376/robot_1f916.png" />
        <script>
          {`
            if ('serviceWorker' in navigator) {
              window.addEventListener('load', () => {
                navigator.serviceWorker.register('/Uriel-Ai/sw.js').catch((err) => console.log('SW registration failed', err));
              });
            }
          `}
        </script>
      </head>
      <body className="bg-[#0a0a0a] text-white antialiased min-h-screen flex flex-col">
        {children}
      </body>
    </html>
  );
}

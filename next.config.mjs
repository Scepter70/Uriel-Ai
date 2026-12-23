/**
 * Next.js configuration for the Uriel-AI Platform.
 *
 * Supports TWO deployment targets from a single codebase:
 *   1. Server (Vercel / Render)  — full app with secure /api/* route handlers.
 *   2. Static  (GitHub Pages)     — `PAGES_BUILD=true` triggers `output: 'export'`.
 *      In Pages mode the CI workflow removes the server-only `app/api` directory
 *      before building, and the frontend falls back to BYOK browser streaming.
 */
const isPages = process.env.PAGES_BUILD === 'true';
const basePath = process.env.NEXT_PUBLIC_BASE_PATH || '';

/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  // Static export is required for GitHub Pages.
  ...(isPages ? { output: 'export', images: { unoptimized: true }, trailingSlash: true } : {}),
  // Project-relative base path, e.g. "/Uriel-Ai" for a repo Pages site.
  ...(basePath ? { basePath, assetPrefix: basePath } : {}),
  experimental: {
    serverActions: {
      bodySizeLimit: '10mb',
    },
  },
  webpack: (config, { isServer }) => {
    if (!isServer) {
      config.resolve.fallback = {
        ...config.resolve.fallback,
        fs: false,
        net: false,
        tls: false,
        crypto: false,
      };
    }
    return config;
  },
  // COOP/COEP headers enable SharedArrayBuffer for multithreaded WebGPU models.
  // Note: GitHub Pages cannot set these headers; single-threaded WebLLM models
  // still run correctly there.
  async headers() {
    if (isPages) return []; // Static export ignores runtime headers.
    return [
      {
        source: '/(.*)',
        headers: [
          { key: 'Cross-Origin-Opener-Policy', value: 'same-origin' },
          { key: 'Cross-Origin-Embedder-Policy', value: 'require-corp' },
        ],
      },
    ];
  },
};

export default nextConfig;

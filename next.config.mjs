/**
 * Next.js configuration for the Uriel-AI Platform.
 * Supports BOTH server deployments (Vercel/Render) and a fully static
 * GitHub Pages export (`PAGES_BUILD=true`), from a single codebase.
 */
const isPages = process.env.PAGES_BUILD === 'true';
const basePath = process.env.NEXT_PUBLIC_BASE_PATH || '';

/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  // Static export is required for GitHub Pages.
  ...(isPages
    ? { output: 'export', images: { unoptimized: true }, trailingSlash: true }
    : {}),
  // Project-relative base path, e.g. "/Uriel-Ai" for a repo Pages site.
  ...(basePath ? { basePath, assetPrefix: basePath } : {}),
  // Server Actions are incompatible with `output: export`; include them only in server mode.
  experimental: isPages
    ? {}
    : { serverActions: { bodySizeLimit: '10mb' } },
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
  // GitHub Pages cannot set runtime headers, so single-threaded WebLLM models are used there.
  async headers() {
    if (isPages) return [];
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

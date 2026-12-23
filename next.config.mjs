/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  // Enable experimental features required for advanced AI streaming and edge compatibility
  experimental: {
    serverActions: {
      bodySizeLimit: '10mb', // Accommodate file uploads for local RAG processing
    },
  },
  // Webpack configuration to ensure compatibility with WebLLM and LangGraph browser/node polyfills
  webpack: (config, { isServer }) => {
    if (!isServer) {
      // Prevent bundling of node-specific modules in the browser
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
  // Headers for Cross-Origin Isolation (Required for WebGPU / SharedArrayBuffer in WebLLM)
  async headers() {
    return [
      {
        source: '/(.*)',
        headers: [
          {
            key: 'Cross-Origin-Opener-Policy',
            value: 'same-origin',
          },
          {
            key: 'Cross-Origin-Embedder-Policy',
            value: 'require-corp',
          },
        ],
      },
    ];
  },
};

export default nextConfig;

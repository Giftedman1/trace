import type { NextConfig } from 'next';

const staticExport = process.env.NODE_ENV === 'production';

const config: NextConfig = {
  output: staticExport ? 'export' : undefined,
  images: { unoptimized: true },
  poweredByHeader: false,
  outputFileTracingRoot: process.cwd(),
  ...(staticExport ? {} : {
    async rewrites() {
      return [{ source: '/api/:path*', destination: `${process.env.TRACE_BACKEND_URL ?? 'http://127.0.0.1:8000'}/api/:path*` }];
    },
  }),
};

export default config;

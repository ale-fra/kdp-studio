import type { NextConfig } from 'next';

const nextConfig: NextConfig = {
  reactStrictMode: true,
  serverExternalPackages: ['@prisma/client', '@prisma/adapter-pg', 'pg', 'sharp', 'opentype.js'],
  outputFileTracingIncludes: { '/api/books/*/cover/preview': ['./assets/fonts/*.ttf'] },
};

export default nextConfig;

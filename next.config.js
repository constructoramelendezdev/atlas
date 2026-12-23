/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  experimental: {
    // keep pdfjs out of the webpack bundle; load it at runtime in the Node route
    serverComponentsExternalPackages: ['pdfjs-dist', 'pg', 'bcryptjs'],
  },
};
module.exports = nextConfig;

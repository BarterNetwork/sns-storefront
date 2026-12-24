/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: false,
  // Shot glasses are paused. Remove this (and restore the nav link and quote support) to bring them back.
  async redirects() {
    return [{ source: "/shot-glasses/:path*", destination: "/", permanent: false }];
  },
  images: {
    remotePatterns: [
      {
        protocol: "https",
        hostname: "www.ssactivewear.com",
      },
    ],
  },
};

module.exports = nextConfig;

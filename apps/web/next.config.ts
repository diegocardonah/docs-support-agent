import type { NextConfig } from "next";

// Static export: the chat is one client-side page, so any static host can serve it (security headers live in public/_headers).
const nextConfig: NextConfig = {
  reactStrictMode: true,
  poweredByHeader: false,
  output: "export",
};

export default nextConfig;

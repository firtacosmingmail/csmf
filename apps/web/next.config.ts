import type { NextConfig } from "next";
import { standalonePageRewrites } from "./lib/standalone-pages";

const nextConfig: NextConfig = {
  // Clean URLs for the hand-written HTML pages in public/ (e.g.
  // /perseveo/privacy -> public/perseveo/privacy.html). Checked before the
  // dynamic app/[lang] routes; proxy.ts skips these paths.
  async rewrites() {
    return standalonePageRewrites();
  },
};

export default nextConfig;

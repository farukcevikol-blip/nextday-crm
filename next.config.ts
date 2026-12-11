import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Quote attachments are uploaded through server actions (default limit is 1 MB).
  experimental: { serverActions: { bodySizeLimit: "4.5mb" } },
};

export default nextConfig;

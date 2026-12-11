import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  output: "standalone",
  images: {
    domains: [
      "img.youtube.com",
      "i.ytimg.com",
      "instagram.fdel1-1.fna.fbcdn.net",
      "scontent.cdninstagram.com",
      "i.vimeocdn.com",
      "cdn.pixabay.com",
      "media.istockphoto.com",
      "res.cloudinary.com",
    ],
    unoptimized: true,
  },
  async headers() {
    return [
      {
        source: "/ifc",
        headers: [
          { key: "Cross-Origin-Opener-Policy", value: "same-origin" },
          { key: "Cross-Origin-Embedder-Policy", value: "require-corp" },
        ],
      },
    ];
  },
};

export default nextConfig;
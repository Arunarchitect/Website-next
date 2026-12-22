// app/modelblog/layout.tsx
import type { Metadata } from "next";
import { Suspense } from "react";
import { SHARE_IMAGE, SITE_URL } from "./site";
import "./modelblog.css";

const title = "ModelBlog";
const description = "Articles on architecture, BIM and building a home.";

// Defaults for the blog. Each article replaces these with its own.
export const metadata: Metadata = {
  title,
  description,
  openGraph: {
    type: "website",
    siteName: "Modelflick",
    url: `${SITE_URL}/modelblog/blog`,
    title,
    description,
    images: [SHARE_IMAGE],
  },
  twitter: { card: "summary_large_image", title, description, images: [SHARE_IMAGE] },
};

export default function ModelBlogLayout({ children }: { children: React.ReactNode }) {
  // Suspense boundary: the pages below read useSearchParams()
  return <Suspense>{children}</Suspense>;
}

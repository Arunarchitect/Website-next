// app/modelblog/blog/[slug]/page.tsx
// Server entry for an article. It writes the title, summary and cover image into
// the HTML, which is what WhatsApp, Facebook, LinkedIn, X and others read when a
// link is shared. The article itself is drawn by ArticleView.
import type { Metadata } from "next";
import {
  getCoverImage,
  getTranslation,
  type BlogPost,
  type LanguageCode,
} from "@/app/modelblog/blogapi";
import { SHARE_IMAGE, SITE_URL } from "@/app/modelblog/site";
import ArticleView from "./ArticleView";

interface PageProps {
  params: Promise<{ slug: string }>;
  searchParams: Promise<{ lang?: string | string[] }>;
}

const API = `${(process.env.NEXT_PUBLIC_HOST ?? "").replace(/\/$/, "")}/api/modelblog`;
const LOCALES: Record<LanguageCode, string> = {
  en: "en_IN",
  ml: "ml_IN",
  hi: "hi_IN",
  ta: "ta_IN",
};

async function fetchPost(slug: string): Promise<BlogPost | null> {
  try {
    const res = await fetch(`${API}/posts/${encodeURIComponent(slug)}/`, {
      next: { revalidate: 300 },
      signal: AbortSignal.timeout(5000),
    });
    return res.ok ? ((await res.json()) as BlogPost) : null;
  } catch {
    return null; // the page still loads; only the preview falls back
  }
}

export async function generateMetadata({ params, searchParams }: PageProps): Promise<Metadata> {
  const [{ slug }, { lang }] = await Promise.all([params, searchParams]);
  const post = await fetchPost(slug);
  if (!post) return {};

  const requested = (typeof lang === "string" ? lang : "en") as LanguageCode;
  const translation = getTranslation(post, requested);
  if (!translation) return {};

  // References ([ref:1]…[/ref]) are for the page, not for previews.
  const plain = (text: string) => text.replace(/\[ref:\d+\]([\s\S]*?)\[\/ref\]/g, "$1").trim();
  const title = plain(translation.title);
  const description = plain(translation.excerpt || translation.subtitle);

  const path = `${SITE_URL}/modelblog/blog/${post.slug}`;
  const urlFor = (code: string) => (code === "en" ? path : `${path}?lang=${code}`);
  const url = urlFor(translation.language);

  const cover = getCoverImage(post);
  const image = cover
    ? { url: cover.src, alt: cover.alt[translation.language] ?? cover.alt.en }
    : SHARE_IMAGE;

  return {
    title,
    description,
    authors: post.authors.map((a) => ({ name: a.name })),
    alternates: {
      canonical: url,
      languages: Object.fromEntries(Object.keys(post.translations).map((c) => [c, urlFor(c)])),
    },
    openGraph: {
      type: "article",
      siteName: "Modelflick",
      locale: LOCALES[translation.language],
      url,
      title,
      description,
      publishedTime: post.publishedAt,
      authors: post.authors.map((a) => a.name),
      tags: post.tags,
      images: [image],
    },
    twitter: { card: "summary_large_image", title, description, images: [image] },
  };
}

export default async function ArticlePage({ params }: PageProps) {
  const { slug } = await params;
  return <ArticleView slug={slug} />;
}

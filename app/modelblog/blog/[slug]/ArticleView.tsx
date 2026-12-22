// app/modelblog/blog/[slug]/ArticleView.tsx
"use client";
/* eslint-disable @next/next/no-img-element */

import { useCallback, useEffect, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import Link from "next/link";
import {
  apiFetchAds,
  apiFetchPostDetail,
  formatDate,
  getAdsForPost,
  getAvailableLanguages,
  getCoverImage,
  getImageById,
  getTranslation,
  type AdUnit,
  type BlogImage,
  type BlogPost,
  type BlogTranslation,
  type ContentBlock,
  type LanguageCode,
  type Source,
} from "@/app/modelblog/blogapi";
import {
  authorNames,
  displayTitle,
  isLanguageCode,
  LanguageSwitch,
  ThemeToggle,
  useBlogTheme,
  useIsBlogAdmin,
} from "@/app/modelblog/ui";

// ---------------------------------------------------------------------------
// Inline references: [ref:1]text[/ref]
// ---------------------------------------------------------------------------

type TextSegment = { text: string; marker?: number };

function parseRefText(raw: string): TextSegment[] {
  const segments: TextSegment[] = [];
  const RE = /\[ref:(\d+)\]([\s\S]*?)\[\/ref\]/g;
  let cursor = 0;
  let match: RegExpExecArray | null;
  while ((match = RE.exec(raw)) !== null) {
    if (match.index > cursor) segments.push({ text: raw.slice(cursor, match.index) });
    segments.push({ text: match[2], marker: parseInt(match[1], 10) });
    cursor = match.index + match[0].length;
  }
  if (cursor < raw.length) segments.push({ text: raw.slice(cursor) });
  return segments;
}

function stripRefSyntax(raw: string): string {
  return raw.replace(/\[ref:\d+\]([\s\S]*?)\[\/ref\]/g, "$1");
}

function RichText({
  text,
  sources,
  labels,
}: {
  text: string;
  sources: Source[];
  labels?: Record<number, string>;
}) {
  return (
    <>
      {parseRefText(text).map((seg, i) => {
        if (seg.marker === undefined) return <span key={i}>{seg.text}</span>;
        const source = sources[seg.marker - 1];
        // A marker with no source behind it has nowhere to link to: show plain text.
        if (!source) return <span key={i}>{seg.text}</span>;
        return (
          <a
            key={i}
            href={`#ref-${seg.marker}`}
            className="mb-ref"
            title={labels?.[seg.marker] ?? source.label}
          >
            {seg.text}
            <sup>{seg.marker}</sup>
          </a>
        );
      })}
    </>
  );
}

// ---------------------------------------------------------------------------
// Article body
// ---------------------------------------------------------------------------

function Figure({
  image,
  language,
  sources,
}: {
  image: BlogImage;
  language: LanguageCode;
  sources: Source[];
}) {
  return (
    <figure className="mb-figure" data-orientation={image.orientation}>
      <img src={image.src} alt={image.alt[language] ?? image.alt.en} loading="lazy" decoding="async" />
      <Caption image={image} language={language} sources={sources} />
    </figure>
  );
}

function Caption({
  image,
  language,
  sources,
}: {
  image: BlogImage;
  language: LanguageCode;
  sources: Source[];
}) {
  const caption = image.caption[language] ?? image.caption.en ?? "";
  const reference = image.reference[language] ?? image.reference.en ?? "";
  if (!caption && !reference) return null;
  return (
    <figcaption>
      {caption && (
        <div>
          <RichText text={caption} sources={sources} />
        </div>
      )}
      {reference && (
        <div>
          <RichText text={reference} sources={sources} />
        </div>
      )}
    </figcaption>
  );
}

type BodyProps = { post: BlogPost; language: LanguageCode; sources: Source[] };

function Block({ block, post, language, sources }: BodyProps & { block: ContentBlock }) {
  if (block.type === "image") {
    const image = block.imageId ? getImageById(post, block.imageId) : undefined;
    return image ? <Figure image={image} language={language} sources={sources} /> : null;
  }

  const labels = Object.fromEntries((block.inlineRefs ?? []).map((r) => [r.marker, r.sourceLabel]));
  const content = <RichText text={block.text ?? ""} sources={sources} labels={labels} />;

  if (block.type === "pullquote") return <blockquote>{content}</blockquote>;
  if (block.type === "callout") return <div className="mb-callout">{content}</div>;
  return <p>{content}</p>;
}

function ArticleBody({ translation, ...props }: BodyProps & { translation: BlogTranslation }) {
  return (
    <div className="mb-prose">
      {translation.sections.map((section) => (
        <section key={section.id} id={section.id}>
          <h2>
            <RichText text={section.title} sources={props.sources} />
          </h2>
          {section.blocks.map((block, i) => (
            <Block key={i} block={block} {...props} />
          ))}
          {section.subheadings?.map((sub) => (
            <section key={sub.id} id={sub.id}>
              <h3>
                <RichText text={sub.title} sources={props.sources} />
              </h3>
              {sub.blocks.map((block, i) => (
                <Block key={i} block={block} {...props} />
              ))}
            </section>
          ))}
        </section>
      ))}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Table of contents
// ---------------------------------------------------------------------------

function TableOfContents({
  translation,
  hasSources,
}: {
  translation: BlogTranslation;
  hasSources: boolean;
}) {
  const [activeId, setActiveId] = useState("");

  useEffect(() => {
    const observer = new IntersectionObserver(
      (entries) => {
        const visible = entries.filter((e) => e.isIntersecting);
        // Subsections sit inside sections, so the last match is the most specific.
        if (visible.length > 0) setActiveId(visible[visible.length - 1].target.id);
      },
      // A thin band near the top of the window decides which section is current.
      { rootMargin: "-15% 0px -80% 0px" },
    );
    const ids = translation.sections.flatMap((s) => [s.id, ...(s.subheadings ?? []).map((x) => x.id)]);
    if (hasSources) ids.push("references");
    ids.forEach((id) => {
      const el = document.getElementById(id);
      if (el) observer.observe(el);
    });
    return () => observer.disconnect();
  }, [translation, hasSources]);

  const item = (id: string, title: string, sub = false) => (
    <li key={id}>
      <a
        href={`#${id}`}
        className={sub ? "mb-toc-sub" : undefined}
        aria-current={activeId === id ? "location" : undefined}
      >
        {stripRefSyntax(title)}
      </a>
    </li>
  );

  return (
    <nav className="mb-toc" aria-label="In this article">
      <ol>
        {translation.sections.flatMap((s) => [
          item(s.id, s.title),
          ...(s.subheadings ?? []).map((sub) => item(sub.id, sub.title, true)),
        ])}
        {hasSources && item("references", "References")}
      </ol>
    </nav>
  );
}

// ---------------------------------------------------------------------------
// References, with an APA / MLA switch
// ---------------------------------------------------------------------------

type ReferenceStyle = "apa" | "mla";

function compactDate(
  value?: string | null,
  fallbackYear?: number | null,
): string {
  if (value) {
    const d = new Date(value);
    if (!Number.isNaN(d.getTime())) {
      return d.toLocaleDateString("en-IN", {
        day: "numeric",
        month: "long",
        year: "numeric",
      });
    }
    return value;
  }
  return fallbackYear ? String(fallbackYear) : "n.d.";
}

function yearOnly(value?: string | null, fallbackYear?: number | null): string {
  if (value) {
    const d = new Date(value);
    if (!Number.isNaN(d.getTime())) return String(d.getFullYear());
  }
  return fallbackYear ? String(fallbackYear) : "n.d.";
}

function formatAuthorNameAPA(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length <= 1) return name.trim();
  const last = parts[parts.length - 1];
  const initials = parts
    .slice(0, -1)
    .map((p) => `${p[0]?.toUpperCase()}.`)
    .join(" ");
  return `${last}, ${initials}`;
}

function formatAuthorNameMLA(name: string, index: number): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length <= 1 || index > 0) return name.trim();
  const last = parts[parts.length - 1];
  const first = parts.slice(0, -1).join(" ");
  return `${last}, ${first}`;
}

function formatAuthorsAPA(authors?: string[]): string {
  if (!authors || authors.length === 0) return "";
  if (authors.length === 1) return formatAuthorNameAPA(authors[0]);
  if (authors.length === 2)
    return `${formatAuthorNameAPA(authors[0])}, & ${formatAuthorNameAPA(authors[1])}`;
  return `${authors.slice(0, -1).map(formatAuthorNameAPA).join(", ")}, & ${formatAuthorNameAPA(authors[authors.length - 1])}`;
}

function formatAuthorsMLA(authors?: string[]): string {
  if (!authors || authors.length === 0) return "";
  if (authors.length === 1) return `${formatAuthorNameMLA(authors[0], 0)}.`;
  if (authors.length === 2)
    return `${formatAuthorNameMLA(authors[0], 0)}, and ${authors[1]}.`;
  return `${formatAuthorNameMLA(authors[0], 0)}, et al.`;
}

function cleanSentence(value: string): string {
  const trimmed = value.trim();
  if (!trimmed) return "";
  return /[.!?]$/.test(trimmed) ? trimmed : `${trimmed}.`;
}

function formatSourceAPA(source: Source): string {
  const title = source.title || source.label || "Untitled source";
  const authors = formatAuthorsAPA(source.authors);
  const date = yearOnly(source.publication_date, source.year ?? null);
  const container =
    source.journal || source.website_name || source.publisher || "";
  const parts: string[] = [];

  if (authors) parts.push(`${authors} (${date}).`);
  else parts.push(`(${date}).`);

  parts.push(cleanSentence(title));

  if (source.source_type === "journal") {
    const journalBits = [
      container,
      source.volume,
      source.issue ? `(${source.issue})` : "",
    ]
      .filter(Boolean)
      .join(", ");
    if (journalBits) parts.push(cleanSentence(journalBits));
    if (source.pages) parts.push(cleanSentence(source.pages));
  } else if (container) {
    parts.push(cleanSentence(container));
  }

  if (source.doi)
    parts.push(
      source.doi.startsWith("http")
        ? source.doi
        : `https://doi.org/${source.doi}`,
    );
  else if (source.url) parts.push(source.url);

  return parts.filter(Boolean).join(" ").replace(/\s+/g, " ").trim();
}

function formatSourceMLA(source: Source): string {
  const title = source.title || source.label || "Untitled source";
  const authors = formatAuthorsMLA(source.authors);
  const container =
    source.journal || source.website_name || source.publisher || "";
  const date = compactDate(source.publication_date, source.year ?? null);
  const parts: string[] = [];

  if (authors) parts.push(authors);
  parts.push(`"${title}."`);
  if (container) parts.push(cleanSentence(container));
  if (source.publisher && source.publisher !== container)
    parts.push(cleanSentence(source.publisher));
  if (date !== "n.d.") parts.push(cleanSentence(date));
  if (source.pages) parts.push(`pp. ${source.pages}.`);
  if (source.url) parts.push(source.url);
  if (source.accessed_date)
    parts.push(`Accessed ${compactDate(source.accessed_date)}.`);

  return parts.filter(Boolean).join(" ").replace(/\s+/g, " ").trim();
}

function formatSourceBasic(source: Source): string {
  const title = source.title || source.label || "Untitled source";
  const meta = [
    source.publisher || source.website_name,
    source.year ? String(source.year) : "",
  ]
    .filter(Boolean)
    .join(", ");
  return meta ? `${title}. ${meta}.` : `${title}.`;
}

function sourceSupportsStyle(source: Source, style: ReferenceStyle): boolean {
  if (style === "apa") return Boolean(source.isApaCompatible);
  return Boolean(source.isMlaCompatible);
}

function formattedSource(source: Source, style: ReferenceStyle): string {
  if (style === "apa" && sourceSupportsStyle(source, "apa"))
    return formatSourceAPA(source);
  if (style === "mla" && sourceSupportsStyle(source, "mla"))
    return formatSourceMLA(source);
  return formatSourceBasic(source);
}

function References({ sources }: { sources: Source[] }) {
  const [style, setStyle] = useState<ReferenceStyle>("apa");
  if (sources.length === 0) return null;

  return (
    <section id="references" className="mb-references">
      <header>
        <h2>References</h2>
        <div className="mb-segmented" role="group" aria-label="Citation style">
          {(["apa", "mla"] as const).map((s) => (
            <button key={s} type="button" aria-pressed={style === s} onClick={() => setStyle(s)}>
              {s.toUpperCase()}
            </button>
          ))}
        </div>
      </header>
      <ol>
        {sources.map((source, i) => (
          <li key={`${source.label}-${i}`} id={`ref-${i + 1}`}>
            <span>{i + 1}</span>
            <div>
              <p>{formattedSource(source, style)}</p>
              {source.url && (
                <a href={source.url} target="_blank" rel="noopener noreferrer">
                  Open source
                </a>
              )}
            </div>
          </li>
        ))}
      </ol>
    </section>
  );
}

// ---------------------------------------------------------------------------
// Authors and sponsors
// ---------------------------------------------------------------------------

function Authors({ post }: { post: BlogPost }) {
  return (
    <section className="mb-authors" aria-label="Authors">
      {post.authors.map((a) => (
        <div key={a.id}>
          <span className="mb-avatar" style={{ background: a.avatarColor }} aria-hidden="true">
            {a.avatarInitials}
          </span>
          <div>
            <strong>{a.name}</strong>
            <p>
              {[a.title, a.role].filter(Boolean).join(", ")}
            </p>
            {a.bio && <p>{a.bio}</p>}
          </div>
        </div>
      ))}
    </section>
  );
}

function Sponsors({ ads }: { ads: AdUnit[] }) {
  if (ads.length === 0) return null;
  return (
    <aside className="mb-ads" aria-label="Sponsored">
      <p>Sponsored</p>
      {ads.map((ad) => (
        <a key={ad.id} href={ad.url} target="_blank" rel="noopener noreferrer sponsored">
          <span className="mb-avatar" style={{ background: ad.accentColor }} aria-hidden="true">
            {ad.logoInitials}
          </span>
          <span>
            <strong>{ad.company}</strong>
            {ad.tagline}
          </span>
        </a>
      ))}
    </aside>
  );
}

/** Uses the saved value, or estimates from the text when none was entered. */
function readingMinutes(post: BlogPost, translation: BlogTranslation): number {
  if (post.readingTimeMinutes > 0) return post.readingTimeMinutes;
  const words = translation.sections
    .flatMap((s) => [...s.blocks, ...(s.subheadings ?? []).flatMap((x) => x.blocks)])
    .reduce((n, b) => n + (b.text ? b.text.trim().split(/\s+/).length : 0), 0);
  return Math.max(1, Math.round(words / 200));
}

// ---------------------------------------------------------------------------
// Page
// ---------------------------------------------------------------------------

export default function ArticleView({ slug }: { slug: string }) {
  const router = useRouter();
  const langParam = useSearchParams().get("lang");

  const { theme, toggleTheme } = useBlogTheme();
  const isAdmin = useIsBlogAdmin();

  const [chosen, setChosen] = useState<LanguageCode>(isLanguageCode(langParam) ? langParam : "en");
  const [post, setPost] = useState<BlogPost | null>(null);
  const [allAds, setAllAds] = useState<AdUnit[]>([]);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(() => {
    setError(null);
    apiFetchPostDetail(slug)
      .then(setPost)
      .catch((e: unknown) => setError(e instanceof Error ? e.message : "Unknown error"));
  }, [slug]);

  useEffect(load, [load]);

  // Sponsors load on their own: they never hold up or break the article.
  useEffect(() => {
    apiFetchAds().then(setAllAds).catch(() => {});
  }, []);

  const translation = post ? getTranslation(post, chosen) : undefined;
  const language = translation?.language ?? chosen;
  const listHref = `/modelblog/blog?lang=${chosen}`;

  function changeLanguage(next: LanguageCode) {
    setChosen(next);
    router.replace(`/modelblog/blog/${slug}?lang=${next}`, { scroll: false });
  }

  const bar = (
    <header className="mb-bar mb-bar-progress">
      <Link href={listHref} className="mb-back">
        Articles
      </Link>
      <div className="mb-tools">
        {post && (
          <LanguageSwitch
            language={language}
            languages={getAvailableLanguages(post)}
            onChange={changeLanguage}
          />
        )}
        <ThemeToggle onToggle={toggleTheme} />
        {isAdmin && (
          <Link href={`/modelblog/blog/edit/${slug}`} className="mb-btn">
            Edit
          </Link>
        )}
      </div>
    </header>
  );

  if (!post || !translation) {
    return (
      <div className="mb" data-theme={theme ?? undefined}>
        {bar}
        {error || post ? (
          <div className="mb-state" role="alert">
            <h1>{error ? "This article couldn’t be loaded" : "This article has no text yet"}</h1>
            <p>
              {error
                ? `It may have been moved or removed, or the connection dropped (${error}).`
                : "No translation has been added to it."}
            </p>
            <div className="mb-tools">
              {error && (
                <button type="button" className="mb-btn" onClick={load}>
                  Try again
                </button>
              )}
              <Link href={listHref} className="mb-btn mb-btn-quiet">
                All articles
              </Link>
            </div>
          </div>
        ) : (
          <div className="mb-article-head mb-skeleton" role="status" aria-label="Loading article">
            <i style={{ width: "20%" }} />
            <i style={{ width: "90%", height: "3.5rem" }} />
            <i style={{ width: "60%", height: "3.5rem" }} />
            <i style={{ width: "45%" }} />
          </div>
        )}
      </div>
    );
  }

  const cover = getCoverImage(post);
  const sources = translation.sources ?? post.sources ?? [];
  const toc = <TableOfContents translation={translation} hasSources={sources.length > 0} />;

  return (
    <div className="mb" data-theme={theme ?? undefined}>
      {bar}

      <article lang={language}>
        <div className="mb-article-head">
          <p className="mb-category">{post.category}</p>
          <h1>
            <RichText text={displayTitle(translation.title)} sources={sources} />
          </h1>
          {translation.subtitle && (
            <p className="mb-summary">
              <RichText text={translation.subtitle} sources={sources} />
            </p>
          )}
          <p className="mb-meta">
            <span>{authorNames(post)}</span>
            <time dateTime={post.publishedAt}>{formatDate(post.publishedAt)}</time>
            <span>{readingMinutes(post, translation)} min read</span>
          </p>
        </div>

        {cover && (
          <figure className="mb-article-cover">
            <div className="mb-cover" style={{ background: post.coverAccent }}>
              <img src={cover.src} alt={cover.alt[language] ?? cover.alt.en} fetchPriority="high" />
            </div>
            <Caption image={cover} language={language} sources={sources} />
          </figure>
        )}

        <div className="mb-article-grid">
          <details className="mb-toc-mobile">
            <summary>In this article</summary>
            {toc}
          </details>
          <div className="mb-toc-side">{toc}</div>

          <div>
            <ArticleBody post={post} translation={translation} language={language} sources={sources} />
            <References sources={sources} />
            {post.tags.length > 0 && <p className="mb-tags">Filed under {post.tags.join(", ")}</p>}
            <Authors post={post} />
          </div>

          <Sponsors ads={getAdsForPost(post, allAds)} />
        </div>
      </article>
    </div>
  );
}

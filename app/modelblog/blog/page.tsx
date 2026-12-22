// app/modelblog/blog/page.tsx
"use client";
/* eslint-disable @next/next/no-img-element */

import { useCallback, useDeferredValue, useEffect, useMemo, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import Link from "next/link";
import {
  apiFetchPosts,
  formatDate,
  getAvailableLanguages,
  getCoverImage,
  getTranslation,
  type Author,
  type BlogPost,
  type LanguageCode,
  type LanguageOption,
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

// Last loaded list, so coming back from an article paints at once.
// It is refreshed in the background on every visit.
let cachedPosts: BlogPost[] | null = null;

// ---------------------------------------------------------------------------
// Pieces
// ---------------------------------------------------------------------------

function Cover({
  post,
  language,
  eager = false,
}: {
  post: BlogPost;
  language: LanguageCode;
  eager?: boolean;
}) {
  const cover = getCoverImage(post);
  if (!cover) return null;
  return (
    <div className="mb-cover" style={{ background: post.coverAccent }}>
      <img
        src={cover.src}
        alt={cover.alt[language] ?? cover.alt.en}
        loading={eager ? "eager" : "lazy"}
        fetchPriority={eager ? "high" : "auto"}
        decoding="async"
      />
    </div>
  );
}

function PostMeta({ post }: { post: BlogPost }) {
  return (
    <p className="mb-meta">
      <span>{authorNames(post)}</span>
      <time dateTime={post.publishedAt}>{formatDate(post.publishedAt)}</time>
      {post.readingTimeMinutes > 0 && <span>{post.readingTimeMinutes} min read</span>}
    </p>
  );
}

type PostProps = { post: BlogPost; language: LanguageCode; isAdmin: boolean };

function PostText({ post, language, isAdmin, lead = false }: PostProps & { lead?: boolean }) {
  const t = getTranslation(post, language);
  const Heading = lead ? "h2" : "h3";
  return (
    <div className="mb-post-text">
      <p className="mb-category">{post.category}</p>
      <Heading>
        {/* ::after on this link stretches over the whole post */}
        <Link href={`/modelblog/blog/${post.slug}?lang=${language}`} className="mb-post-link">
          {displayTitle(t?.title ?? post.slug)}
        </Link>
      </Heading>
      <p className="mb-summary">{lead ? t?.subtitle || t?.excerpt : t?.excerpt || t?.subtitle}</p>
      <PostMeta post={post} />
      {isAdmin && (
        <Link href={`/modelblog/blog/edit/${post.slug}`} className="mb-edit">
          Edit post
        </Link>
      )}
    </div>
  );
}

function LeadPost(props: PostProps) {
  const hasCover = Boolean(getCoverImage(props.post));
  return (
    <article className={`mb-post mb-lead ${hasCover ? "" : "mb-no-cover"}`}>
      <Cover post={props.post} language={props.language} eager />
      <PostText {...props} lead />
    </article>
  );
}

function PostRow(props: PostProps) {
  return (
    <article className="mb-post mb-row">
      <PostText {...props} />
      <Cover post={props.post} language={props.language} />
    </article>
  );
}

function Contributors({ authors }: { authors: Author[] }) {
  if (authors.length === 0) return null;
  return (
    <section className="mb-contributors" aria-labelledby="mb-contributors">
      <h2 id="mb-contributors">Contributors</h2>
      <ul>
        {authors.map((a) => (
          <li key={a.id}>
            <span className="mb-avatar" style={{ background: a.avatarColor }} aria-hidden="true">
              {a.avatarInitials}
            </span>
            <span>
              <strong>{a.name}</strong>
              <span>{a.title}</span>
            </span>
          </li>
        ))}
      </ul>
    </section>
  );
}

function ListSkeleton() {
  return (
    <div className="mb-lead mb-skeleton" role="status" aria-label="Loading articles">
      <div className="mb-cover" />
      <div className="mb-post-text">
        <i style={{ width: "30%" }} />
        <i style={{ width: "95%", height: "2.5rem" }} />
        <i style={{ width: "70%", height: "2.5rem" }} />
        <i style={{ width: "60%" }} />
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Page
// ---------------------------------------------------------------------------

export default function ModelBlogPage() {
  const router = useRouter();
  const langParam = useSearchParams().get("lang");

  const { theme, toggleTheme } = useBlogTheme();
  const isAdmin = useIsBlogAdmin();

  const [language, setLanguage] = useState<LanguageCode>(isLanguageCode(langParam) ? langParam : "en");
  const [category, setCategory] = useState("All");
  const [search, setSearch] = useState("");
  const query = useDeferredValue(search.trim().toLowerCase());

  const [posts, setPosts] = useState<BlogPost[] | null>(cachedPosts);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(() => {
    setError(null);
    apiFetchPosts()
      .then((p) => {
        cachedPosts = p;
        setPosts(p);
      })
      .catch((e: unknown) => setError(e instanceof Error ? e.message : "Unknown error"));
  }, []);

  useEffect(load, [load]);

  // Filters and contributors come from the posts themselves: one request, no empty options.
  const { categories, languages, authors } = useMemo(() => {
    const cats = new Set<string>();
    const langs = new Map<LanguageCode, LanguageOption>();
    const people = new Map<string, Author>();
    for (const post of posts ?? []) {
      if (post.category) cats.add(post.category);
      getAvailableLanguages(post).forEach((l) => langs.set(l.code, l));
      post.authors.forEach((a) => people.set(a.id, a));
    }
    return {
      categories: [...cats].sort(),
      languages: [...langs.values()],
      authors: [...people.values()],
    };
  }, [posts]);

  const isFiltered = Boolean(query) || category !== "All";

  const results = useMemo(() => {
    return (posts ?? []).filter((post) => {
      const t = getTranslation(post, language);
      if (!t) return false;
      if (category !== "All" && post.category !== category) return false;
      if (!query) return true;
      return [t.title, t.subtitle, t.excerpt, post.category, authorNames(post), ...post.tags]
        .join(" ")
        .toLowerCase()
        .includes(query);
    });
  }, [posts, language, category, query]);

  // The first featured post leads; everything else follows once, in API order.
  const lead = isFiltered ? undefined : (results.find((p) => p.featured) ?? results[0]);
  const rest = results.filter((p) => p !== lead);

  function changeLanguage(next: LanguageCode) {
    setLanguage(next);
    router.replace(`/modelblog/blog?lang=${next}`, { scroll: false });
  }

  function clearFilters() {
    setSearch("");
    setCategory("All");
  }

  return (
    <div className="mb" data-theme={theme ?? undefined}>
      <header className="mb-masthead">
        <h1>ModelBlog</h1>
        <div className="mb-tools">
          <LanguageSwitch language={language} languages={languages} onChange={changeLanguage} />
          <ThemeToggle onToggle={toggleTheme} />
          {isAdmin && (
            <Link href="/modelblog/blog/edit/new" className="mb-btn">
              New post
            </Link>
          )}
        </div>
      </header>

      <div className="mb-filters">
        <div className="mb-tabs" role="group" aria-label="Category">
          {["All", ...categories].map((c) => (
            <button key={c} type="button" aria-pressed={category === c} onClick={() => setCategory(c)}>
              {c === "All" ? "All articles" : c}
            </button>
          ))}
        </div>
        <label className="mb-search">
          <svg viewBox="0 0 20 20" width="16" height="16" aria-hidden="true">
            <path
              d="M9 3.5a5.5 5.5 0 1 0 0 11 5.5 5.5 0 0 0 0-11zM13.2 13.2 17 17"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.6"
              strokeLinecap="round"
            />
          </svg>
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search articles"
            aria-label="Search articles, authors and tags"
          />
        </label>
      </div>

      {error && (
        <div className="mb-notice" role="alert">
          <p>
            The articles couldn’t be loaded ({error}). Check your connection, then try again.
          </p>
          <button type="button" className="mb-btn mb-btn-quiet" onClick={load}>
            Try again
          </button>
        </div>
      )}

      <main lang={language}>
        {!posts && !error && <ListSkeleton />}

        {lead && <LeadPost post={lead} language={language} isAdmin={isAdmin} />}

        {isFiltered && posts && (
          <p className="mb-count" role="status">
            {results.length === 1 ? "1 article" : `${results.length} articles`}
          </p>
        )}

        {rest.map((post) => (
          <PostRow key={post.id} post={post} language={language} isAdmin={isAdmin} />
        ))}

        {posts && results.length === 0 && (
          <div className="mb-notice">
            <p>
              {isFiltered
                ? "Nothing matches that search. Try a shorter word or another category."
                : "No articles have been published yet."}
            </p>
            {isFiltered && (
              <button type="button" className="mb-btn mb-btn-quiet" onClick={clearFilters}>
                Show all articles
              </button>
            )}
          </div>
        )}
      </main>

      <Contributors authors={authors} />
    </div>
  );
}

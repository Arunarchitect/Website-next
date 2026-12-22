// app/modelblog/site.ts
// Public address of the website (not the API). Used for shared links and previews.
export const SITE_URL = (process.env.NEXT_PUBLIC_SITE_URL ?? "https://modelflick.com").replace(/\/$/, "");

// Preview for the blog home page, and for any article without a cover.
export const SHARE_IMAGE = {
  url: `${SITE_URL}/modelblog-share.jpg`,
  width: 1200,
  height: 630,
  alt: "Scale model of a tiled-roof house rising from its floor plan",
};

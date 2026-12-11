import type { Metadata } from "next";

export const SITE_NAME = "eGhai Books";
export const SITE_URL = process.env.NEXT_PUBLIC_SITE_URL ?? "https://books.eghai.in";
export const TAGLINE = "Complete Business Accounting. One Simple Platform.";

/**
 * Per-page metadata. A child segment's `openGraph` replaces the parent's entirely (it is not deep-merged), so every
 * page passes a complete one. Relative URLs resolve against `metadataBase` from the root layout.
 */
export function pageMetadata({
  title,
  description,
  path,
  absoluteTitle = false,
}: {
  title: string;
  description: string;
  path: string;
  /** Use the title as-is instead of the "%s | eGhai Books" template (home page). */
  absoluteTitle?: boolean;
}): Metadata {
  const fullTitle = absoluteTitle ? title : `${title} | ${SITE_NAME}`;
  return {
    title: absoluteTitle ? { absolute: title } : title,
    description,
    alternates: { canonical: path },
    openGraph: {
      title: fullTitle,
      description,
      url: path,
      siteName: SITE_NAME,
      type: "website",
      locale: "en_IN",
      images: [{ url: "/brand/eghai-logo.png", alt: "eGhai | ஈகை" }],
    },
    twitter: { card: "summary", title: fullTitle, description },
  };
}

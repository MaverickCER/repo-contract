/** The API reference's root on GitHub Pages (see api-site-links.mjs). */
export const API_SITE: string

/** One linkinator-shaped result per link to the API site, checked against the local build (see api-site-links.mjs). */
export function checkApiSiteLinks(
  pages: readonly { readonly file: string; readonly text: string }[],
  siteDir: string,
): { url: string; status: 200 | 404; state: "OK" | "BROKEN"; parent: string }[]

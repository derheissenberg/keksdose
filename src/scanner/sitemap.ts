const decode = (text: string) => text.replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").trim();

/** The addresses in a sitemap, and the further sitemaps a sitemap index points to. */
export function parseSitemap(xml: string): { pages: string[]; sitemaps: string[] } {
  const locs = [...xml.matchAll(/<(?:\w+:)?loc>\s*(?:<!\[CDATA\[)?([\s\S]*?)(?:\]\]>)?\s*<\/(?:\w+:)?loc>/gi)];
  // <image:loc> and its relatives are files on a page, not pages.
  const all = locs.filter(([tag]) => /^<loc>/i.test(tag)).map(([, value]) => decode(value!));
  return /<(?:\w+:)?sitemapindex[\s>]/i.test(xml) ? { pages: [], sitemaps: all } : { pages: all, sitemaps: [] };
}

// The list of pages a scan visits, and what became of each.
import type { PageResult } from '../contract.js';

/** Files a link can point to that are not pages. */
const FILE = /\.(?:pdf|zip|gz|tgz|rar|7z|dmg|exe|apk|jpe?g|png|gif|webp|avif|svg|ico|mp[34]|m4[av]|mov|webm|wav|ogg|css|m?js|json|xml|txt|csv|ics|vcf|docx?|xlsx?|pptx?|woff2?|ttf|otf|md)$/i;

const bareHost = (host: string) => host.replace(/^www\./, '');

export class PageList {
  readonly pages: PageResult[] = [];
  /** Pages that were found but left out because of `maxPages`. */
  readonly skipped = new Set<string>();
  private readonly byKey = new Map<string, PageResult>();
  private readonly sitemap = new Set<string>();
  private readonly dropped = new Set<string>();

  constructor(
    /** Where the site really answers. Changes once, when the first answer comes from `www.` or https. */
    public origin: string,
    private readonly maxPages: number,
    private readonly exclude: string[],
    /**
     * Other origins whose addresses mean a page here: the site's own address while a copy of it is
     * scanned. A local build's sitemap names the live address; the page is visited on the copy.
     */
    private readonly aliases: string[] = [],
  ) {}

  /** The path of an address on this site, or null when it belongs elsewhere or is no page. */
  private pathOf(address: string): string | null {
    let url: URL;
    try {
      url = new URL(address, this.origin);
    } catch {
      return null;
    }
    const hosts = [this.origin, ...this.aliases].map((origin) => bareHost(new URL(origin).host));
    if (!/^https?:$/.test(url.protocol) || !hosts.includes(bareHost(url.host))) return null;
    if (FILE.test(url.pathname) || url.pathname.startsWith('/cdn-cgi/')) return null;
    if (this.exclude.some((prefix) => url.pathname.startsWith(prefix))) return null;
    return url.pathname + url.search;
  }

  private static key(path: string): string {
    const [name = '', query] = path.split('?', 2);
    return (name.length > 1 ? name.replace(/\/$/, '') : name) + (query ? `?${query}` : '');
  }

  addSitemap(addresses: string[]): void {
    for (const address of addresses) {
      const path = this.pathOf(address);
      if (path) this.sitemap.add(PageList.key(path));
    }
    for (const page of this.pages) if (this.sitemap.has(PageList.key(page.path))) page.source = 'sitemap';
    for (const address of addresses) this.add(address, 'sitemap');
  }

  add(address: string, source: PageResult['source']): void {
    const path = this.pathOf(address);
    if (!path) return;
    const key = PageList.key(path);
    if (this.byKey.has(key) || this.dropped.has(key)) return;
    if (this.pages.length >= this.maxPages) {
      this.skipped.add(key);
      return;
    }
    const page: PageResult = { url: this.origin + path, path, source: this.sitemap.has(key) ? 'sitemap' : source, status: null, ok: false };
    this.byKey.set(key, page);
    this.pages.push(page);
  }

  find(address: string): PageResult | undefined {
    const path = this.pathOf(address);
    return path ? this.byKey.get(PageList.key(path)) : undefined;
  }

  /** The address turned out to be no page of this site: a download, or a redirect to somewhere else. */
  drop(page: PageResult): void {
    const key = PageList.key(page.path);
    this.byKey.delete(key);
    this.dropped.add(key);
    this.pages.splice(this.pages.indexOf(page), 1);
  }
}

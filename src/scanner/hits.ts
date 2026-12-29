// The requests that count a visit in Google Analytics. A scan visits the site every day and says
// yes to Analytics in two states, so letting them through would put a headless browser among the
// site's visitors every day. The scanner records them as contacted and does not send them.
const HOSTS = /(^|\.)google-analytics\.com$|^analytics\.google\.com$|^stats\.g\.doubleclick\.net$/;
const PATHS = /^\/(g\/|j\/|r\/)?collect$/;

/** The same, as patterns for Chromium's blocking. A little wider than the test below, never narrower. */
export const BLOCKED_HITS = ['google-analytics.com', '*.google-analytics.com', 'analytics.google.com', 'stats.g.doubleclick.net'].flatMap((host) =>
  ['/collect', '/g/collect', '/j/collect', '/r/collect'].map((path) => `*://${host}${path}*`),
);

export function isMeasurementHit(address: string): boolean {
  try {
    const url = new URL(address);
    return HOSTS.test(url.hostname) && PATHS.test(url.pathname);
  } catch {
    return false;
  }
}

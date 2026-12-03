// Hand-written HTML pages served from public/ outside the blog's locale
// routing (e.g. the Perseveo app's privacy policy for the app stores).
// Each maps a clean public path to its file in public/. next.config.ts
// rewrites the clean path to the file, and proxy.ts lets these paths
// through untouched (no locale redirect), so the [lang] routes never see
// them.
export const standalonePages: Record<string, string> = {
  "/perseveo/privacy": "/perseveo/privacy.html",
};

function withoutTrailingSlash(pathname: string): string {
  return pathname.length > 1 && pathname.endsWith("/")
    ? pathname.slice(0, -1)
    : pathname;
}

export function isStandalonePage(pathname: string): boolean {
  return Object.hasOwn(standalonePages, withoutTrailingSlash(pathname));
}

export function standalonePageRewrites(): {
  source: string;
  destination: string;
}[] {
  return Object.entries(standalonePages).map(([source, destination]) => ({
    source,
    destination,
  }));
}

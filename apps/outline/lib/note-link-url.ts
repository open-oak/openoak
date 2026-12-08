const DEFAULT_PUBLIC_URL = "https://outline.openoak.org";

export function noteHref(id: string) {
  return `/?note=${encodeURIComponent(id)}`;
}

export function outlinePublicUrl(configured?: string) {
  return (configured?.trim() || DEFAULT_PUBLIC_URL).replace(/\/+$/, "");
}

export function noteLinkTarget(href: string, publicUrl = DEFAULT_PUBLIC_URL) {
  const relative = href.startsWith("/?");
  if (!relative && !/^https?:\/\//i.test(href)) return null;

  const url = URL.parse(href, relative ? DEFAULT_PUBLIC_URL : undefined);
  if (!url || url.username || url.password || url.hash) return null;
  if (!relative) {
    const app = URL.parse(outlinePublicUrl(publicUrl) + "/");
    if (!app || url.origin !== app.origin || url.pathname !== app.pathname) return null;
  }

  const id = url.searchParams.size === 1 ? url.searchParams.get("note") : null;
  return id && /^[\w-]{1,160}$/.test(id) ? id : null;
}

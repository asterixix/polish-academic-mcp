/**
 * Post-login destination: always a path on this site. Anything that would leave it
 * (another origin, protocol-relative, javascript:) falls back, so `?next=` is not an open redirect.
 * Shared by the Worker and the login page.
 */
export function safeNext(next: string | null | undefined, origin: string, fallback = "/account"): string {
  if (!next) return fallback;
  try {
    const url = new URL(next, origin);
    if (url.origin !== new URL(origin).origin) return fallback;
    return url.pathname.replace(/^\/{2,}/, "/") + url.search + url.hash;
  } catch {
    return fallback;
  }
}

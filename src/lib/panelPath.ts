/** A path inside the panel that signing in may lead back to; never another site ("//evil.com"). */
export const isPanelPath = (path: string) => /^\/dashboard(\/[\w\-/.]*)?(\?[\w\-/.=&%+]*)?$/.test(path) && !path.includes("..");

/** The panel page the middleware came from, out of its ?callbackUrl= (a whole address), or undefined. */
export function panelPathFrom(callbackUrl: string | undefined) {
  if (!callbackUrl) return undefined;
  try {
    const url = new URL(callbackUrl, "http://site");
    const path = url.pathname + url.search;
    return isPanelPath(path) && path !== "/dashboard" ? path : undefined;
  } catch {
    return undefined;
  }
}

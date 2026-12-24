export type AppRoute =
  "/practice" | "/online" | "/tournaments" | "/cards" | "/editor" | "/settings";

export const DEFAULT_ROUTE: AppRoute = "/practice";

const ROUTE_SET: ReadonlySet<string> = new Set<AppRoute>([
  "/practice",
  "/online",
  "/tournaments",
  "/cards",
  "/editor",
  "/settings",
]);

export function normalizeRoute(pathname: string): AppRoute {
  const cleaned = pathname.length > 1 ? pathname.replace(/\/+$/, "") : pathname;
  if (cleaned === "/" || cleaned === "") {
    return DEFAULT_ROUTE;
  }
  if (ROUTE_SET.has(cleaned)) {
    return cleaned as AppRoute;
  }
  return DEFAULT_ROUTE;
}

export function getCurrentRoute(): AppRoute {
  if (typeof window === "undefined") {
    return DEFAULT_ROUTE;
  }
  return normalizeRoute(window.location.pathname);
}

export function getReturnToPath(): string {
  if (typeof window === "undefined") {
    return DEFAULT_ROUTE;
  }
  return normalizeRoute(window.location.pathname);
}

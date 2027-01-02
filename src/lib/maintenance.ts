/** Hold public production traffic during data cutover while allowing the privacy page and its assets. */
export function maintenanceAction(environment: string | undefined, enabled: string | undefined, pathname: string) {
  if (environment !== "production" || enabled !== "1") return "continue";
  if (pathname === "/privacidad" || pathname === "/privacidad/" || pathname.startsWith("/_next/static/")) return "continue";
  return pathname === "/" ? "landing" : "unavailable";
}

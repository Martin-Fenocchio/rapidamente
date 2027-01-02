import { NextResponse, type NextRequest } from "next/server";
import { maintenanceAction } from "./lib/maintenance";

const landing = `<!doctype html><html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>RápidaMente</title></head><body style="font-family:system-ui;background:#10172b;color:#eaf0ff;max-width:42rem;margin:4rem auto;padding:0 1.5rem;line-height:1.6"><h1>RápidaMente</h1><p>Entrená tu mente y competí con otros en rápidas cuentas matemáticas.</p><p>Estamos preparando una nueva versión. Volvé pronto.</p><p><a href="/privacidad" style="color:#83e5d1">Política de privacidad</a></p></body></html>`;

export function proxy(request: NextRequest) {
  const action = maintenanceAction(process.env.VERCEL_ENV, process.env.RAPIDAMENTE_MAINTENANCE, request.nextUrl.pathname);
  if (action === "continue") return NextResponse.next();
  if (action === "landing") return new NextResponse(landing, { status: 200, headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" } });
  return new NextResponse("RápidaMente está en mantenimiento. Volvé pronto.", { status: 503, headers: { "Retry-After": "300", "Cache-Control": "no-store" } });
}

import { NextResponse, type NextRequest } from "next/server";
import { buildCsp, newNonce } from "@/lib/security/csp";

const SESSION_COOKIE = "hfs_pos_session";
const PUBLIC = ["/login", "/api/health", "/offline", "/download"];

/** Adds a per-request CSP nonce and sends signed-out visitors to /login (real checks run server-side). */
export function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl;
  const isPublic = PUBLIC.some((p) => pathname === p || pathname.startsWith(`${p}/`)) || pathname.startsWith("/api/agent/");
  if (!isPublic && !request.cookies.has(SESSION_COOKIE)) {
    // API callers (the till's sync) need a status code, not the login page.
    if (pathname.startsWith("/api/")) return Response.json({ ok: false, error: "Signed out", retryable: true }, { status: 401 });
    const url = request.nextUrl.clone();
    url.pathname = "/login";
    url.search = "";
    return NextResponse.redirect(url);
  }
  const nonce = newNonce();
  const csp = buildCsp(nonce);
  const headers = new Headers(request.headers);
  headers.set("x-nonce", nonce);
  headers.set("Content-Security-Policy", csp);
  const res = NextResponse.next({ request: { headers } });
  res.headers.set("Content-Security-Policy", csp);
  res.headers.set("Cache-Control", "no-store");
  return res;
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|.*\\..*).*)"],
};

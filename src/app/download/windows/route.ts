import { APP_BUILDS } from "@/lib/app-release";

/** Stable link to the latest windows build: /download/windows */
export function GET(req: Request) {
  return Response.redirect(new URL(APP_BUILDS.find((b) => b.platform === "windows")!.file, req.url), 302);
}

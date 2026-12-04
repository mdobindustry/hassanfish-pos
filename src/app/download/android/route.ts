import { APP_BUILDS } from "@/lib/app-release";

/** Stable link to the latest android build: /download/android */
export function GET(req: Request) {
  return Response.redirect(new URL(APP_BUILDS.find((b) => b.platform === "android")!.file, req.url), 302);
}

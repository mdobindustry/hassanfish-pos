import type { MetadataRoute } from "next";

/** Web app manifest (served at /manifest.webmanifest, public: no sign-in needed). */
export default function manifest(): MetadataRoute.Manifest {
  return {
    id: "/pos",
    name: "HFS POS",
    short_name: "HFS POS",
    description: "Hassan Fish Store point of sale",
    start_url: "/pos",
    scope: "/",
    display: "standalone",
    orientation: "any",
    theme_color: "#0b2131",
    background_color: "#0b2131",
    categories: ["business", "productivity"],
    icons: [
      { src: "/icons/icon-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
      { src: "/icons/icon-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
      { src: "/icons/icon-maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
  };
}

import type { Metadata, Viewport } from "next";
import { Inter } from "next/font/google";
import "./globals.css";
import { PwaRegister } from "@/components/pwa/pwa-register";
import { TableLabels } from "@/components/layout/table-labels";

const inter = Inter({ subsets: ["latin"], variable: "--font-inter", display: "swap" });

export const metadata: Metadata = {
  title: { default: "Hassan Fish Store POS", template: "%s · HFS POS" },
  applicationName: "HFS POS",
  robots: { index: false, follow: false },
  // iPhone/iPad "Add to Home Screen": full-screen app with its own icon and title.
  appleWebApp: { capable: true, title: "HFS POS", statusBarStyle: "black-translucent" },
  icons: {
    icon: [{ url: "/icons/favicon-48.png", sizes: "48x48", type: "image/png" }],
    apple: [{ url: "/icons/apple-touch-icon.png", sizes: "180x180" }],
  },
  formatDetection: { telephone: false },
};

export const viewport: Viewport = { width: "device-width", initialScale: 1, viewportFit: "cover", themeColor: "#0b2131" };

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" className={`${inter.variable} h-full`}>
      <body className="min-h-full">
        {children}
        <PwaRegister />
        <TableLabels />
      </body>
    </html>
  );
}

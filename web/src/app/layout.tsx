import type { Metadata, Viewport } from "next";
import { IBM_Plex_Sans_Arabic } from "next/font/google";
import "./globals.css";
import { AuthProvider } from "@/components/AuthProvider";
import { UpdateBanner } from "@/components/UpdateBanner";
import { PREFS_BOOT, PrefsProvider } from "@/components/Prefs";

const arabic = IBM_Plex_Sans_Arabic({
  subsets: ["arabic", "latin"],
  weight: ["400", "500", "600", "700"],
  variable: "--font-arabic",
  display: "swap",
});

export const metadata: Metadata = {
  title: "LMSA · ماسح المخزون",
  description: "ماسح المخزون ومواقع التخزين",
  manifest: "/manifest.webmanifest",
  appleWebApp: { capable: true, title: "مخزون", statusBarStyle: "default" },
  icons: { icon: [{ url: "/icons/favicon-48.png", sizes: "48x48" }, { url: "/icons/icon-192.png", sizes: "192x192" }], apple: "/icons/apple-touch-icon.png" },
};

export const viewport: Viewport = {
  themeColor: "#f4f4f2",
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="ar" dir="rtl" className={arabic.variable} suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: PREFS_BOOT }} />
      </head>
      <body className="min-h-dvh antialiased">
        <AuthProvider>
          <PrefsProvider>
            {children}
            <UpdateBanner />
          </PrefsProvider>
        </AuthProvider>
      </body>
    </html>
  );
}

// Root layout for the Next.js app. Wraps every page with the HTML shell and
// global styles: structure, metadata and the responsive page shell.
import type { Metadata, Viewport } from "next";
import {JetBrains_Mono, Sora} from "next/font/google";
import "./globals.css";
import {BottomNav} from "@/components/bottom-nav";

const jetbrains = JetBrains_Mono({subsets: ["latin"], variable: "--font-jetbrains"});
const sora = Sora({subsets: ["latin"], variable: "--font-sora"});

export const metadata: Metadata = {
  title: "SafeWatch",
  description: "Stay connected to local safety alerts and emergency support.",
  // Opened from the iPhone Home Screen, SafeWatch runs as its own app (the
  // manifest is app/manifest.ts): that's where iOS allows push.
  appleWebApp: { title: "SafeWatch", statusBarStyle: "default" },
};

export const viewport: Viewport = { themeColor: "#3658e7" };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    // Page shell: docs/specs/design-system.md ("The page shell").
    // Phone: a phone-width column; pb-24 clears the bottom dock.
    // 768px and up: <body> spans the viewport, pl-36 clears the nav rail, and
    // the inner wrapper caps and centers the content.
    <html lang="en" className={`bg-white ${jetbrains.variable} ${sora.variable}`}>
      <body className="mx-auto max-w-phone min-h-dvh px-4 pt-10 pb-24 md:max-w-none md:pl-36 md:pr-8 md:pb-10 font-sans text-fg antialiased bg-white font-normal">
        <div className="md:mx-auto md:max-w-6xl">{children}</div>
        <BottomNav />
      </body>
    </html>
  );
}
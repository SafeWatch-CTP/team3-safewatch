// Root layout for the Next.js app. Wraps every page with the HTML shell and
// global styles: structure, metadata and the responsive page shell.
import type { Metadata, Viewport } from "next";
import {JetBrains_Mono, Sora} from "next/font/google";
import "./globals.css";
import {BottomNav} from "@/components/bottom-nav";
import {LogoutButton} from "./_components/logout-button";

const jetbrains = JetBrains_Mono({subsets: ["latin"], variable: "--font-jetbrains"});
const sora = Sora({subsets: ["latin"], variable: "--font-sora"});

// Each screen sets its own title through the template (design-system.md,
// "The page shell"); a screen that sets none falls back to plain SafeWatch.
export const metadata: Metadata = {
  title: { default: "SafeWatch", template: "%s · SafeWatch" },
  description: "Stay connected to local safety alerts and emergency support.",
  // Opened from the iPhone Home Screen, SafeWatch runs as its own app (the
  // manifest is app/manifest.ts): that's where iOS allows push.
  appleWebApp: { title: "SafeWatch", statusBarStyle: "default" },
  icons: { icon: "/icon.svg" },
};

export const viewport: Viewport = { themeColor: "#3658e7" };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    // Page shell: docs/specs/design-system.md ("The page shell").
    // Phone: a phone-width column; pb-24 clears the bottom dock.
    // 768px and up: <body> spans the viewport and pl-48 clears the nav rail
    // (160px wide, flush left) with 32px to spare.
    // How wide a screen reads is the screen's own business — alerts cap at
    // max-w-3xl, the feed at max-w-6xl, contacts takes the width it is given
    // (ADR-0023). A cap here cannot be opted out of from inside it: a child
    // wider than a centered parent does not center, it overflows to the right.
    <html lang="en" className={`bg-white ${jetbrains.variable} ${sora.variable}`}>
      <body className="mx-auto max-w-phone min-h-dvh px-4 pt-10 pb-24 md:max-w-none md:pl-48 md:pr-8 md:pb-10 font-sans text-fg antialiased bg-white font-normal">
        {children}
        <BottomNav logout={<LogoutButton variant="nav" />} />
      </body>
    </html>
  );
}
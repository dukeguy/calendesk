import type { Metadata } from "next";
import "./globals.css";
import AnnouncementBanner from "@/components/AnnouncementBanner";
import SeasonalEffects from "@/components/SeasonalEffects";

export const metadata: Metadata = {
  title: "CalenDesk",
  description: "Internal staff calendar, customers and services",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>
        {/* Seasonal accent color, favicon and the snow/leaves/etc. overlay
            (see src/lib/seasonal) — mounted once, globally, so it's
            present even on the login screen. */}
        <SeasonalEffects />
        <AnnouncementBanner />
        {children}
      </body>
    </html>
  );
}

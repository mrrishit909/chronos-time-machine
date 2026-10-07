import type { Metadata, Viewport } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "CHRONOS · time machine",
  description: "A spatial-temporal map of 12,000 years of history: cited facts, illustrative boundaries, city sizes from published estimates, trade routes, synchronised comparisons and guided stories.",
};
export const viewport: Viewport = { width: "device-width", initialScale: 1, themeColor: "#05040a" };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}

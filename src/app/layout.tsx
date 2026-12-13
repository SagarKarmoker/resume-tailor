import type { Metadata, Viewport } from "next";

import "./globals.css";

export const metadata: Metadata = {
  title: {
    default: "Resume Modifier",
    template: "%s · Resume Modifier",
  },
  description:
    "Tailor your existing resume to a job description and get it back in the same format, with a conversation to refine it.",
  applicationName: "Resume Modifier",
  robots: { index: false, follow: false },
};

export const viewport: Viewport = {
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#ffffff" },
    { media: "(prefers-color-scheme: dark)", color: "#16181d" },
  ],
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    // suppressHydrationWarning: browser extensions (e.g. Bitdefender's bis_*) inject
    // attributes onto <html>/<body> before hydration; those are not app-rendered diffs.
    <html lang="en" suppressHydrationWarning data-scroll-behavior="smooth">
      <body className="min-h-dvh antialiased" suppressHydrationWarning>
        {children}
      </body>
    </html>
  );
}

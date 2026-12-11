import type { Metadata } from "next";
import type { ReactNode } from "react";
import { textSizeInitializationScript } from "../lib/textSize";
import { themeInitializationScript } from "../lib/theme";
import { AuthProvider } from "../components/providers/AuthProvider";
import { LocaleProvider } from "../components/providers/LocaleProvider";

import "./globals.css";

export const metadata: Metadata = {
  title: "Overview · LabOS",
  description: "Operational dashboard for university research groups.",
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en" suppressHydrationWarning>
      <head>
        <script
          dangerouslySetInnerHTML={{
            __html: themeInitializationScript + "\n" + textSizeInitializationScript,
          }}
        />
      </head>
      <body>
        {/* A single AuthProvider at the root keeps one session across the guest
            pages and the workspace, so the logged-in user survives navigation.
            LocaleProvider is here too so every page shares one locale. */}
        <LocaleProvider>
          <AuthProvider>{children}</AuthProvider>
        </LocaleProvider>
      </body>
    </html>
  );
}

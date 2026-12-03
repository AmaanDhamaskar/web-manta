import type { Metadata } from "next";

import "./globals.css";

export const metadata: Metadata = {
  title: "Website Builder",
  description: "Describe your website, watch it take shape, and make it yours.",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en">
      <body>
        {/* Its own stacking context, so popups portalled to the body always sit above the page */}
        <div className="isolate">{children}</div>
      </body>
    </html>
  );
}

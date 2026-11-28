import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Website Builder",
  description: "Describe your website, watch it take shape, and make it yours.",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}

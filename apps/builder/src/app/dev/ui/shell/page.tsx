import type { Metadata } from "next";

import { ShellPreview } from "./shell-preview";

export const metadata: Metadata = {
  title: "Workspace layout",
  robots: { index: false },
};

// A developer page (M0-T07): the workspace shell, full window, with sample
// content in each region. Not part of the product.
export default function ShellPage() {
  return <ShellPreview />;
}

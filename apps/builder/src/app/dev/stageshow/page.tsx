import type { Metadata } from "next";

import { StageshowCheck } from "./stageshow-check";

import "./tokens.css";
import "./page.css";

export const metadata: Metadata = {
  title: "Stageshow kit check",
  robots: { index: false },
};

// A developer page (M0-T04): proves the copied Stageshow kit renders in this app
// under React 19, styled by the builder's provisional tokens. Not part of the product.
export default function StageshowCheckPage() {
  return (
    <main className="dev-stageshow">
      <h1 className="dev-stageshow-title">Stageshow kit check</h1>
      <p className="dev-stageshow-lede">
        One stage with one window from the copied kit, styled by the builder’s provisional tokens.
      </p>
      <StageshowCheck />
    </main>
  );
}

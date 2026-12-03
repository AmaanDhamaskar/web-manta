import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // `next dev` otherwise writes an AGENTS.md into the app. The root CLAUDE.md is the
  // only agent instruction file in this repository.
  agentRules: false,
  // The workspace packages are consumed as TypeScript source (their `exports`
  // point at `src/*.ts`); Next.js compiles them with the app. Turbopack does this
  // for workspace packages on its own; listing them keeps it explicit for webpack too.
  transpilePackages: [
    "@builder/site-model",
    "@builder/blocks",
    "@builder/harness",
    "@builder/checks",
    "@builder/exporter",
  ],
};

export default nextConfig;

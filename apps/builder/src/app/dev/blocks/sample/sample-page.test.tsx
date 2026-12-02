import { render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import SampleNotFound from "./not-found";
import BlockSamplePage from "./page";

const search = vi.hoisted(() => ({ current: new URLSearchParams() }));

vi.mock("next/navigation", async (importOriginal) => ({
  ...(await importOriginal<typeof import("next/navigation")>()),
  useSearchParams: () => search.current,
}));

afterEach(() => {
  search.current = new URLSearchParams();
});

/** What the page does with a query: "drawn", or the digest of what it threw. */
async function outcome(query: Record<string, string | string[]>): Promise<string> {
  try {
    await BlockSamplePage({ searchParams: Promise.resolve(query) });
    return "drawn";
  } catch (error) {
    return String((error as { digest?: unknown }).digest ?? error);
  }
}

describe("the sample page", () => {
  it("draws a sample the address names", async () => {
    expect(await outcome({ block: "header", layout: "simple", sample: "full" })).toBe("drawn");
    expect(
      await outcome({
        block: "header",
        layout: "simple",
        content: '{"name":"Ty"}',
        mode: "builder",
      }),
    ).toBe("drawn");
  });

  it("answers not found for a block, layout, sample, brand or mode that is not there, and for a malformed query", async () => {
    const notFound = "NEXT_HTTP_ERROR_FALLBACK;404";
    const full = { block: "header", layout: "simple", sample: "full" };
    expect(await outcome({ ...full, block: "carousel" })).toBe(notFound);
    expect(await outcome({ ...full, layout: "sideways" })).toBe(notFound);
    expect(await outcome({ ...full, sample: "nope" })).toBe(notFound);
    expect(await outcome({ ...full, brand: "neon" })).toBe(notFound);
    expect(await outcome({ ...full, mode: "print" })).toBe(notFound);
    expect(await outcome({ ...full, sample: ["full", "starting"] })).toBe(notFound);
    expect(await outcome({ ...full, extra: "1" })).toBe(notFound);
    expect(await outcome({ block: "header", layout: "simple", content: "{" })).toBe(notFound);
    expect(await outcome({})).toBe(notFound);
  });
});

describe("the sample page's not-found page", () => {
  it("says what the address gets wrong, read from the address itself", () => {
    search.current = new URLSearchParams("block=header&layout=simple&sample=nope");
    render(<SampleNotFound />);
    expect(screen.getByRole("heading", { level: 1, name: "Sample not found" })).toBeInTheDocument();
    expect(
      screen.getByText('The simple layout of "header" has no sample "nope".'),
    ).toBeInTheDocument();
  });

  it("reads a key given twice as the page does, and refuses it", () => {
    search.current = new URLSearchParams("block=header&layout=simple&sample=full&sample=starting");
    render(<SampleNotFound />);
    expect(screen.getByText(/^The address does not name a sample: sample: /u)).toBeInTheDocument();
  });
});

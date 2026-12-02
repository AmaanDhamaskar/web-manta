import { headerFixtures } from "@builder/blocks/components";
import { describe, expect, it } from "vitest";

import { queryRecord, resolveSampleQuery, sampleHref } from "./sample-query";

describe("resolveSampleQuery", () => {
  it("finds a sample of the catalogue, on the test brand in export markup unless told", () => {
    const result = resolveSampleQuery({ block: "header", layout: "simple", sample: "full" });
    expect(result).toEqual({
      ok: true,
      sample: {
        type: "header",
        layout: "simple",
        props: headerFixtures.full.simple,
        name: "Every field filled",
        brandId: "standard",
        mode: "export",
      },
    });
    const builder = resolveSampleQuery({
      block: "header",
      layout: "centred",
      sample: "longest-japanese",
      brand: "largest",
      mode: "builder",
    });
    expect(builder.ok && builder.sample).toMatchObject({
      layout: "centred",
      brandId: "largest",
      mode: "builder",
      name: "Longest words, Japanese",
    });
  });

  it("reads content given in the address as JSON", () => {
    const props = { name: "Ty", menu: [], menuButton: "Menu" };
    const result = resolveSampleQuery({
      block: "header",
      layout: "simple",
      content: JSON.stringify(props),
    });
    expect(result.ok && result.sample.props).toEqual(props);
  });

  it("says why when the address names no sample", () => {
    const reason = (raw: Record<string, string | string[] | undefined>) => {
      const result = resolveSampleQuery(raw);
      return result.ok ? "found" : result.reason;
    };
    expect(reason({ block: "carousel", layout: "split", sample: "full" })).toBe(
      'There is no block "carousel".',
    );
    expect(reason({ block: "header", layout: "sideways", sample: "full" })).toBe(
      'The block "header" has no layout "sideways".',
    );
    expect(reason({ block: "header", layout: "simple", sample: "nope" })).toBe(
      'The simple layout of "header" has no sample "nope".',
    );
    // An example belongs to its own layout.
    expect(reason({ block: "header", layout: "simple", sample: "example-a-bakery-centred" })).toBe(
      'The simple layout of "header" has no sample "example-a-bakery-centred".',
    );
    expect(reason({ block: "header", layout: "simple", content: "{nope" })).toBe(
      "The content in the address is not JSON.",
    );
    for (const raw of [
      { block: "header", layout: "simple" },
      { block: "header", layout: "simple", sample: "full", content: "{}" },
      { block: "header", layout: "simple", sample: "full", brand: "neon" },
      { block: "header", layout: "simple", sample: "full", mode: "print" },
      { block: ["header", "header"], layout: "simple", sample: "full" },
      { block: "Header!", layout: "simple", sample: "full" },
      { block: "header", layout: "simple", sample: "full", extra: "1" },
      { block: "header", layout: "simple", content: "x".repeat(20_001) },
    ]) {
      expect(reason(raw), JSON.stringify(raw).slice(0, 80)).toMatch(
        /^The address does not name a sample: /u,
      );
    }
  });
});

describe("sampleHref", () => {
  it("writes an address the page reads back", () => {
    const href = sampleHref({
      block: "header",
      layout: "centred",
      sample: "example-a-bakery-centred",
      brand: "contrast",
      mode: "builder",
    });
    expect(href).toBe(
      "/dev/blocks/sample?block=header&layout=centred&sample=example-a-bakery-centred&brand=contrast&mode=builder",
    );
    const query = Object.fromEntries(new URL(href, "http://127.0.0.1").searchParams);
    expect(resolveSampleQuery(query).ok).toBe(true);
  });
});

describe("queryRecord", () => {
  it("gives a key given once as a string and a key given more than once as a list, as the page is given them", () => {
    expect(queryRecord(new URLSearchParams("block=header&sample=a&sample=b&empty="))).toEqual({
      block: "header",
      sample: ["a", "b"],
      empty: "",
    });
    expect(queryRecord(new URLSearchParams())).toEqual({});
  });
});

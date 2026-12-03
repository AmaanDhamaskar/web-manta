import { createRegistry, field, type Page } from "@builder/site-model";
import { makeBakerySite } from "@builder/site-model/fixtures";
import { describe, expect, it } from "vitest";
import * as z from "zod";

import { primitiveStyles } from "../primitives/styles";
import { defineBlock } from "../contract/define-block";
import { findStyleProblems } from "../testing/css-check";
import { baseStyles } from "./base-styles";
import { blockTypesIn, documentStylesheet, siteStylesheet } from "./stylesheet";
import { structuredDataFor, structuredDataScript } from "./structured-data";

describe("siteStylesheet", () => {
  const block = (type: string, styles: string) => ({ definition: { type }, styles });

  it("puts the base and primitive styles first, then each block's once, in the order given", () => {
    const css = siteStylesheet([
      block("b", ".sb-b {}"),
      block("a", ".sb-a {}\n"),
      block("b", ".sb-b { x: y }"),
    ]);
    expect(css.startsWith(baseStyles.trim())).toBe(true);
    expect(css.indexOf(primitiveStyles.trim())).toBeGreaterThan(0);
    expect(css.endsWith("/* b */\n.sb-b {}\n\n/* a */\n.sb-a {}\n")).toBe(true);
    expect(css.match(/\/\* b \*\//gu)).toHaveLength(1);
  });

  it("has base and primitive styles that use only --site-* variables and sb- classes", () => {
    expect(findStyleProblems(baseStyles)).toEqual([]);
    expect(findStyleProblems(primitiveStyles)).toEqual([]);
  });
});

describe("documentStylesheet", () => {
  it("takes the body's margin away, and gives the document the brand's variables and background", () => {
    const brand = makeBakerySite().brand;
    const css = documentStylesheet(brand);
    expect(css).toContain("body {\n  margin: 0;\n}");
    expect(css).toContain("  --site-color-background: #fffaf3;\n");
    expect(css).toContain("  background-color: var(--site-color-background);\n");
    expect(css).toContain(".sb-site {\n  min-height: 100vh;\n  min-height: 100dvh;\n}");
    // Past the brand's own declarations, it uses only the variables, as blocks do.
    expect(findStyleProblems(css.slice(css.indexOf("body {")))).toEqual([]);
  });

  it("writes no brand value that is not valid, as brandToCss does", () => {
    const brand = {
      ...makeBakerySite().brand,
      color: { ...makeBakerySite().brand.color, background: "red; } body { display: none" },
    };
    const css = documentStylesheet(brand);
    expect(css).not.toContain("display: none");
    expect(css.match(/\}/gu)).toHaveLength(3);
  });
});

describe("blockTypesIn", () => {
  it("lists the block types a site uses, once each, header first and footer last", () => {
    expect(blockTypesIn(makeBakerySite())).toEqual([
      "test-masthead",
      "test-showcase",
      "test-baseboard",
    ]);
  });
});

describe("the structured-data hook", () => {
  const schema = z.strictObject({
    question: field(z.string().min(1).max(80), { label: "Question", help: "What people ask." }),
  });
  const faq = defineBlock({
    type: "test-showcase",
    label: "Questions",
    description: "A toy block that says something to search engines.",
    placement: "page",
    layouts: [
      { id: "stacked", label: "Stacked", schema },
      { id: "split", label: "Split", schema },
    ],
    defaults: { stacked: { question: "Why?" }, split: { question: "Why?" } },
    structuredData: ({ props }, { site, page }) =>
      props.question === "Throw"
        ? (() => {
            throw new Error("no");
          })()
        : { "@type": "Question", name: props.question, site: site.name, page: page.title },
  });
  const registry = createRegistry({ blocks: [faq], fonts: [] });
  const site = makeBakerySite();
  const page = (props: unknown[], hidden: boolean[] = []): Page => ({
    ...(site.pages[0] as Page),
    sections: props.map((value, index) => ({
      id: `sec_q${index}` as never,
      block: "test-showcase",
      layout: "stacked",
      props: value,
      ...(hidden[index] ? { hidden: true } : {}),
    })),
  });

  it("collects what each section that fits and is not hidden says, in order", () => {
    const data = structuredDataFor(
      site,
      page(
        [
          { question: "Do you deliver?" },
          { question: "" },
          { question: "Hidden?" },
          { question: "Open on Sunday?" },
        ],
        [false, false, true],
      ),
      registry,
    );
    expect(data).toEqual([
      { "@type": "Question", name: "Do you deliver?", site: "Kirkstall Crumb", page: "Home" },
      { "@type": "Question", name: "Open on Sunday?", site: "Kirkstall Crumb", page: "Home" },
    ]);
  });

  it("leaves out a section that is not shown because its block is not made for its place", () => {
    const misplaced = { ...site, shared: { ...site.shared } };
    misplaced.shared.footer = {
      id: "sec_misplaced" as never,
      block: "test-showcase",
      layout: "stacked",
      props: { question: "In the footer?" },
    };
    expect(structuredDataFor(misplaced, page([{ question: "On the page" }]), registry)).toEqual([
      { "@type": "Question", name: "On the page", site: "Kirkstall Crumb", page: "Home" },
    ]);
  });

  it("never throws for a site read with problems: no shared sections, a page whose sections are not a list", () => {
    const broken = { ...site, shared: undefined } as unknown as typeof site;
    const sections = Object.defineProperty<Page>({ ...page([{ question: "Kept" }]) }, "sections", {
      get() {
        throw new Error("no");
      },
    });
    expect(structuredDataFor(broken, page([{ question: "Still read" }]), registry)).toEqual([
      { "@type": "Question", name: "Still read", site: "Kirkstall Crumb", page: "Home" },
    ]);
    expect(structuredDataFor(broken, sections, registry)).toEqual([]);
    expect(
      structuredDataFor(site, { ...page([]), sections: "x" } as unknown as Page, registry),
    ).toEqual([]);
  });

  it("leaves out a block's data when its function throws, and never throws itself", () => {
    expect(
      structuredDataFor(site, page([{ question: "Throw" }, { question: "Fine" }]), registry),
    ).toHaveLength(1);
    expect(structuredDataFor(site, page([null]), registry)).toEqual([]);
  });

  it("writes data as script text that no words in it can close", () => {
    const text = structuredDataScript({ name: "</script><script>alert(1)</script> & \u2028" });
    expect(text).toBe(
      '{"name":"\\u003c/script\\u003e\\u003cscript\\u003ealert(1)\\u003c/script\\u003e \\u0026 \\u2028"}',
    );
    expect(JSON.parse(text)).toEqual({ name: "</script><script>alert(1)</script> & \u2028" });
  });
});

// The shared test helpers are tested too: each check must catch what it is for,
// or a block could pass it without meeting the contract.

import {
  createRegistry,
  field,
  imageSchema,
  linkSchema,
  type BlockRegistry,
} from "@builder/site-model";
import { render } from "@testing-library/react";
import type { ReactNode } from "react";
import { describe, expect, it, vi } from "vitest";
import * as z from "zod";

import { headerStyles } from "../blocks/header/styles";
import { defineBlock } from "../contract/define-block";
import {
  defineBlockComponent,
  type BlockComponentProps,
  type RenderableBlock,
} from "../contract/renderable";
import type { BlockFixtures } from "../contract/types";
import { PageTitleHeading } from "../render/SectionRenderer";
import {
  checkBlock,
  expectRendersAccessibly,
  type CheckRegistrar,
  vitestRegistrar,
  headingProblems,
  headingProblemsInEverySample,
  scanSample,
  scannedModes,
} from "./check-block";
import { rulesOffInJsdom, scanAccessibility } from "./accessibility";
import { findStyleProblems, parseCss } from "./css-check";
import { longestWordsKinds } from "./longest-words";
import { sampleMarkup } from "./render";
import { blockSamples } from "./samples";
import { fieldsWithoutText, missingFromSample } from "./schema-checks";

describe("findStyleProblems", () => {
  const rule = (declaration: string, selector = ".sb-header") => `${selector} { ${declaration}; }`;
  const problems = (declaration: string, selector?: string) =>
    findStyleProblems(rule(declaration, selector), { blockType: "header" });

  it("passes the header's stylesheet", () => {
    expect(findStyleProblems(headerStyles, { blockType: "header" })).toEqual([]);
  });

  it("finds a colour written as a value, in any notation, in any property", () => {
    for (const declaration of [
      "color: #fff",
      "background: #1f6f5cff",
      "border: 1px solid rgb(0 0 0)",
      "box-shadow: 0 0 4px rgba(0, 0, 0, 0.2)",
      "color: hsl(10 50% 50%)",
      "color: oklch(0.5 0.1 200)",
      "outline-color: red",
      "background-color: White",
      "color: CanvasText",
      "text-decoration-color: color(srgb 1 0 0)",
    ]) {
      expect(problems(declaration), declaration).toHaveLength(1);
    }
    for (const declaration of [
      "color: var(--site-color-text)",
      "background: transparent",
      "border-color: currentColor",
      'content: "red"',
      "border-bottom: 2px solid var(--site-color-border)",
    ]) {
      expect(problems(declaration), declaration).toEqual([]);
    }
  });

  it("finds a font or a text size not from a variable, and the font shorthand", () => {
    expect(problems("font-family: Georgia, serif")).toHaveLength(1);
    expect(problems("font-family: var(--site-font-display)")).toHaveLength(2);
    expect(problems("font-size: 16px")).toHaveLength(1);
    expect(problems("font-size: 1.2em")).toHaveLength(1);
    expect(problems("font-size: smaller")).toHaveLength(1);
    expect(problems("font-size: calc(var(--site-text-lg) + 2px)")).toHaveLength(1);
    expect(problems("font-size: var(--site-space-3)")).toHaveLength(1);
    expect(problems("font: 700 1rem var(--site-font-body)")).toHaveLength(1);
    expect(problems("font-family: var(--site-font-heading)")).toEqual([]);
    expect(problems("font-size: var(--site-text-xl)")).toEqual([]);
    expect(problems("font-size: calc(var(--site-text-lg) * 1.25)")).toEqual([]);
  });

  it("finds a line height not from a --site-leading-* variable", () => {
    for (const declaration of [
      "line-height: 1.2",
      "line-height: 24px",
      "line-height: normal",
      "line-height: calc(1.5)",
      "line-height: var(--site-text-lg)",
    ]) {
      expect(problems(declaration), declaration).toEqual([
        `".sb-header" { ${declaration} }: line heights are var(--site-leading-body) or var(--site-leading-heading), each alone, or in calc(), min(), max() or clamp() with other such variables and plain numbers (no unit)`,
      ]);
    }
    for (const declaration of [
      "line-height: var(--site-leading-body)",
      "line-height: calc(var(--site-leading-heading) * 1.1)",
      "line-height: inherit",
    ]) {
      expect(problems(declaration), declaration).toEqual([]);
    }
  });

  it("finds a margin, padding or gap not from a --site-space-* variable", () => {
    for (const declaration of [
      "margin: 1rem",
      "padding: 0 12px",
      "gap: 8px",
      "margin-top: 5%",
      "padding-inline: 1em",
      "row-gap: calc(1rem + var(--site-space-1))",
      "margin: min(var(--site-space-4), 5vw)",
      "padding: var(--site-space-2, 8px)",
      "padding: calc(var(--site-radius-md) * 2)",
      "margin-block: var(--site-text-xl)",
      "gap: var(--site-width-content)",
      "padding: calc(2 * 3)",
    ]) {
      expect(problems(declaration), declaration).toHaveLength(1);
    }
    for (const declaration of [
      "margin: 0 auto",
      "padding: var(--site-space-3) var(--site-space-gutter)",
      "gap: var(--site-space-2)",
      "margin-top: calc(-1 * var(--site-space-2))",
      "padding: calc(var(--site-space-2) * 2)",
      "margin-inline: max(var(--site-space-2), var(--site-space-gutter))",
      "padding: inherit",
    ]) {
      expect(problems(declaration), declaration).toEqual([]);
    }
  });

  it("finds a corner not from a --site-radius-* variable", () => {
    expect(problems("border-radius: 4px")).toHaveLength(1);
    expect(problems("border-top-left-radius: 50%")).toHaveLength(1);
    expect(problems("border-radius: var(--site-space-2)")).toHaveLength(1);
    expect(problems("border-radius: calc(var(--site-space-2) * 2)")).toHaveLength(1);
    expect(problems("border-radius: calc(4px + var(--site-radius-sm))")).toHaveLength(1);
    expect(problems("border-radius: var(--site-radius-md)")).toEqual([]);
    expect(problems("border-radius: calc(var(--site-radius-md) * 2)")).toEqual([]);
    expect(problems("border-radius: var(--site-radius-md) / var(--site-radius-sm)")).toEqual([]);
    expect(problems("border-radius: 0")).toEqual([]);
  });

  it("leaves sizes, positions and letter spacing free", () => {
    for (const declaration of [
      "width: 12rem",
      "max-width: 36rem",
      "inset: 0",
      "inset-inline: auto 1rem",
      "min-height: 2.75rem",
      "grid-template-columns: minmax(0, 1fr) 20rem",
      "letter-spacing: 0.02em",
      "text-underline-offset: 0.35em",
    ]) {
      expect(problems(declaration), declaration).toEqual([]);
    }
  });

  it("lets color-mix() mix brand colours with each other, transparent and currentColor, and no literal colour", () => {
    for (const declaration of [
      "background-color: color-mix(in srgb, var(--site-color-primary) 20%, transparent)",
      "border-color: color-mix(in oklch, var(--site-color-text), currentColor)",
      "color: color-mix(in srgb, var(--site-color-primary), var(--site-color-background))",
    ]) {
      expect(problems(declaration), declaration).toEqual([]);
    }
    for (const declaration of [
      "background-color: color-mix(in srgb, var(--site-color-primary), white)",
      "background-color: color-mix(in srgb, var(--site-color-primary) 40%, #000)",
      "color: color-mix(in oklch, var(--site-color-text), oklch(0.5 0.1 200))",
    ]) {
      expect(problems(declaration), declaration).toHaveLength(1);
    }
  });

  it("finds anything that would fetch a file, so no block loads from another host", () => {
    for (const declaration of [
      "background: url(https://other.example/x.png)",
      'background-image: url("x.png")',
      'background-image: image-set("a.png" 1x, "b.png" 2x)',
      "background-image: -webkit-image-set(url(a.png) 1x)",
      "mask: url(#m)",
      "list-style-image: URL(dot.gif)",
      "border-image: cross-fade(url(a.png), url(b.png))",
    ]) {
      expect(problems(declaration), declaration).not.toEqual([]);
      expect(problems(declaration).join(" "), declaration).toContain("loads nothing");
    }
    expect(problems('content: "url(x)"')).toEqual([]);
  });

  // Each stylesheet here made Chromium 158 fetch its file (docs/decisions.md, M2-T17).
  it("refuses every spelling of a fetch that Chromium was measured to honour, escapes included", () => {
    const escape = "a backslash escape outside quotes";
    for (const [stylesheet, expected] of [
      [String.raw`.sb-header { background-image: \75 rl(x.png); }`, escape],
      [String.raw`.sb-header { background-image: u\72 l(x.png); }`, escape],
      [String.raw`.sb-header { background-image: \000055RL(x.png); }`, escape],
      [String.raw`.sb-header { background-image: \u\r\l(x.png); }`, escape],
      [String.raw`.sb-header { background-image: \69mage-set("x.png" 1x); }`, escape],
      [String.raw`.sb-header { b\61 ckground-image: url(x.png); }`, escape],
      [String.raw`@\69mport "x.css";`, escape],
      [`.sb-header { background-image: -webkit-image-set("x.png" 1x); }`, "loads nothing"],
      [`.sb-header::before { content: url(x.png); }`, "loads nothing"],
      [`.sb-header { cursor: url(x.png), auto; }`, "loads nothing"],
      [`.sb-header { filter: url(x.svg#f); }`, "loads nothing"],
      [`.sb-header { shape-outside: url(x.png); }`, "loads nothing"],
      [
        `.sb-header { border-image: -webkit-cross-fade(url(a.png), url(b.png), 50%) 4; }`,
        "loads nothing",
      ],
      [`@import url(x.css);`, "a statement outside any rule"],
      [`@import "x.css";`, "a statement outside any rule"],
      [
        `@font-face { font-family: "F"; src: url(x.woff2); } .sb-header { font-family: "F"; }`,
        '"@font-face" does not belong',
      ],
    ] as const) {
      const found = findStyleProblems(stylesheet, { blockType: "header" });
      expect(found.join(" "), stylesheet).toContain(expected);
    }
  });

  it("refuses image(), src(), element() and cross-fade() too, though Chromium 158 fetched nothing for them", () => {
    for (const declaration of [
      'background-image: image("x.png")',
      'background-image: src("x.png")',
      "background-image: element(#x)",
      'background-image: cross-fade("a.png", "b.png")',
    ]) {
      expect(problems(declaration).join(" "), declaration).toContain("loads nothing");
    }
  });

  // Each of these made Chromium 158 fetch its file (docs/decisions.md, M2-T17): a
  // browser ends a string at an unescaped line break, and a backslash before a line
  // break continues it.
  it("reads strings as a browser does, so nothing hides after a line break or between strings", () => {
    const broken = "a quoted string runs onto a new line";
    for (const [stylesheet, expected] of [
      [`.sb-header { quotes: "a\n; background-image: url(x.png); quotes: "\n; }`, broken],
      [`.sb-header { quotes: "a\r; background-image: url(x.png); quotes: "\r; }`, broken],
      [`.sb-header { quotes: "a\f; background-image: url(x.png); quotes: "\f; }`, broken],
      [`.sb-header { quotes: "a\n; background-image: url(x.png); quotes: "\n; }`, "loads nothing"],
      [
        `.sb-header { quotes: "a\n; background-image: \\75 rl(x.png); quotes: "\n; }`,
        "a backslash escape outside quotes",
      ],
      [`.sb-header::before { content: "a\\\n" url(x.png) "b"; }`, "loads nothing"],
      [`.sb-header::before { content: "a\\\r\n" url(x.png) "b"; }`, "loads nothing"],
    ] as const) {
      const found = findStyleProblems(stylesheet, { blockType: "header" });
      expect(found.join(" "), JSON.stringify(stylesheet)).toContain(expected);
    }
    // A string continued on the next line is one string, not a broken one.
    expect(problems(`content: "a\\\nb"`)).toEqual([]);
    expect(problems(`content: "a\\\r\nb"`)).toEqual([]);
  });

  it("finds a bracket that closes nothing, reads on after it, and finds one left open", () => {
    expect(
      findStyleProblems(".sb-header { width: min(100%, 40rem)); padding: 13px; line-height: 1; }", {
        blockType: "header",
      }).map((problem) => problem.slice(problem.indexOf("}: ") + 3)),
    ).toEqual([
      'a ")" that closes no bracket: a browser drops this declaration and reads on after it, so close each bracket once',
      expect.stringMatching(/^margins, paddings and gaps are/u),
      expect.stringMatching(/^line heights are/u),
    ]);
    expect(problems("width: min(100%, 40rem")).toEqual([
      '".sb-header" { width: min(100%, 40rem; }: a bracket left open: a browser drops this declaration and the CSS after it, so close the bracket',
    ]);
    // Brackets inside strings do not count.
    expect(problems('content: "(" ")" "]" "[("')).toEqual([]);
  });

  it("finds a bracket that closes nothing in a selector or an at-rule's prelude", () => {
    const rule = (prelude: string) =>
      findStyleProblems(`${prelude} { .sb-header { width: 1px; } }`, { blockType: "header" });
    expect(
      findStyleProblems(".sb-header:not(.sb-header--centred)) { width: 77px; }", {
        blockType: "header",
      }),
    ).toEqual([
      '".sb-header:not(.sb-header--centred))": a ")" that closes no bracket, so close each bracket once',
    ]);
    expect(
      findStyleProblems('.sb-header[data-x="y"]] { width: 77px; }', { blockType: "header" }),
    ).toEqual([
      '".sb-header[data-x="y"]]": a "]" that closes no bracket, so close each bracket once',
    ]);
    expect(rule("@media (min-width: 1px))")).toEqual([
      '"@media (min-width: 1px))": a ")" that closes no bracket, so close each bracket once',
    ]);
    expect(rule("@container (min-width: 1px))")).toHaveLength(1);
    expect(rule("@media (min-width: 1px)), (min-width: 2px)")).toEqual([
      '"@media (min-width: 1px)), (min-width: 2px)": a ")" that closes no bracket, so close each bracket once',
    ]);
    // At every level: a rule inside an at-rule, and an at-rule inside another.
    expect(
      findStyleProblems(
        "@media (min-width: 1px) { .sb-header:not(.sb-header--centred)) { width: 77px; } }",
        { blockType: "header" },
      ),
    ).toEqual([
      '".sb-header:not(.sb-header--centred))": a ")" that closes no bracket, so close each bracket once',
    ]);
    expect(
      findStyleProblems(
        "@media (min-width: 1px) { @supports (display: grid)) { .sb-header { width: 1px; } } }",
        { blockType: "header" },
      ),
    ).toEqual([
      '"@supports (display: grid))": a ")" that closes no bracket, so close each bracket once',
    ]);
    // Sound selectors and preludes pass.
    for (const prelude of [
      "@media (min-width: 48rem) and (max-width: 64rem)",
      "@container name (min-width: 30rem)",
      "@supports (display: grid) and (not (display: inline-grid))",
    ]) {
      expect(rule(prelude), prelude).toEqual([]);
    }
    for (const selector of [
      '.sb-header[title="a)b"]',
      ".sb-header:not(.sb-header--centred)",
      ".sb-header:has(.sb-header__x)",
      ".sb-header:is(.sb-header--a, .sb-header--b)",
      ".sb-header__link:nth-child(2n+1)",
    ]) {
      expect(problems("display: block", selector), selector).toEqual([]);
    }
  });

  it("allows an escape inside a quoted string, and nowhere else", () => {
    expect(problems(String.raw`content: "\201C"`)).toEqual([]);
    expect(problems(String.raw`content: '\201C'`)).toEqual([]);
    expect(problems(String.raw`content: "x"\75 rl(x.png)`).join(" ")).toContain(
      "a backslash escape outside quotes",
    );
    expect(problems("display: block", String.raw`.sb-header\:wide`)).toEqual([
      String.raw`near ".sb-header\:wide { display: bl": a backslash escape outside quotes. A browser reads an escaped name as the name itself (\75 rl( is url(, which fetches a file), so write every name out plainly; an escape belongs only inside a quoted string, as in content: "\201C"`,
    ]);
  });

  it("finds a variable that does not exist, and a variable declared", () => {
    expect(problems("color: var(--site-color-txt)")).toEqual([
      '".sb-header" { color: var(--site-color-txt) }: "--site-color-txt" is not one of the --site-* variables',
    ]);
    expect(problems("color: var(--brand)")).toHaveLength(1);
    expect(problems("--sb-gap: 4px")).toHaveLength(1);
  });

  it("finds a selector that does not name the block's own class, and a class without the sb- prefix", () => {
    expect(problems("display: block", "a")).toHaveLength(1);
    expect(problems("display: block", ".sb-hero__title")).toHaveLength(1);
    expect(problems("display: block", ".sb-headers")).toHaveLength(1);
    expect(problems("display: block", ".sb-header .menu")).toHaveLength(1);
    expect(problems("display: block", ".sb-header__menu, .sb-header--centred a[href]")).toEqual([]);
    expect(findStyleProblems(".x { display: block; }")).toHaveLength(1);
  });

  it("reads rules inside @media and @supports, and refuses other at-rules and nested rules", () => {
    expect(
      findStyleProblems(
        "@media (min-width: 48rem) { @supports (display: grid) { .sb-header { color: #000; } } }",
        { blockType: "header" },
      ),
    ).toHaveLength(1);
    expect(findStyleProblems('@font-face { font-family: "X"; }')).toHaveLength(1);
    expect(findStyleProblems("@import url(x.css);")).toHaveLength(1);
    expect(
      findStyleProblems(".sb-header { .sb-header__x { color: red; } }", { blockType: "header" }),
    ).toHaveLength(1);
    expect(
      findStyleProblems(".sb-header { color: var(--site-color-text)", { blockType: "header" }),
    ).toHaveLength(1);
  });

  it("reads declarations exactly, comments and strings included", () => {
    const parsed = parseCss(
      '/* a; } */ .sb-x, .sb-y::after { content: "a;b}"; margin: 0 } @media (x) { .sb-z { gap: 0 } }',
    );
    expect(parsed.problems).toEqual([]);
    expect(parsed.selectors).toEqual([".sb-x", ".sb-y::after", ".sb-z"]);
    expect(parsed.declarations.map((d) => `${d.property}=${d.value}`)).toEqual([
      'content="a;b}"',
      "margin=0",
      "gap=0",
    ]);
  });
});

describe("fieldsWithoutText", () => {
  it("names every field, at any depth, with no label or no help text", () => {
    const schema = z.strictObject({
      good: field(z.string().max(4), { label: "Good", help: "Fine." }),
      bare: z.string().max(4),
      group: field(
        z.strictObject({ inner: field(z.string().max(4), { label: "Inner", help: "" }) }),
        {
          label: "Group",
          help: "A group.",
        },
      ),
      list: field(z.array(field(linkSchema, { label: "Item", help: "" })).max(2), {
        label: "List",
        help: "A list.",
      }),
    });
    expect(fieldsWithoutText(schema)).toEqual([
      "bare has no label",
      "bare has no help text",
      "group.inner has no help text",
      "list[] has no help text",
    ]);
  });
});

describe("missingFromSample", () => {
  const schema = z.strictObject({
    name: field(z.string().max(10), { label: "Name", help: "A name." }),
    picture: field(imageSchema, {
      label: "Picture",
      help: "A picture.",
      start: { alt: "" },
    }).exactOptional(),
    items: field(
      z
        .array(
          field(
            z.strictObject({
              title: field(z.string().max(10), { label: "Title", help: "A title." }),
              tags: field(
                z
                  .array(field(z.string().max(5), { label: "Tag", help: "A tag.", start: "x" }))
                  .max(3),
                {
                  label: "Tags",
                  help: "Tags.",
                },
              ),
            }),
            { label: "Item", help: "An item.", start: { title: "x", tags: [] } },
          ),
        )
        .max(4),
      { label: "Items", help: "Items." },
    ),
  });

  it("names every optional field left out and every list with no item, at any depth", () => {
    expect(missingFromSample(schema, { name: "x", items: [] })).toEqual([
      "picture is left out",
      "items has no item",
    ]);
    expect(
      missingFromSample(schema, {
        name: "x",
        picture: { alt: "" },
        items: [{ title: "a", tags: [] }],
      }),
    ).toEqual(["items[0].tags has no item"]);
    expect(
      missingFromSample(schema, {
        name: "x",
        picture: { alt: "" },
        items: [{ title: "a", tags: ["t"] }],
      }),
    ).toEqual([]);
  });
});

describe("scanAccessibility", () => {
  it("finds what jsdom can judge: a picture with no description, a link with no name, a field with no label", async () => {
    const { container } = render(
      <div>
        {/* eslint-disable-next-line jsx-a11y/alt-text -- the scan must find this */}
        <img src="x.png" />
        {/* eslint-disable-next-line jsx-a11y/anchor-has-content -- the scan must find this */}
        <a href="/x" />
        <input type="text" />
      </div>,
    );
    const found = (await scanAccessibility(container)).map((problem) => problem.rule).sort();
    expect(found).toEqual(["image-alt", "label", "link-name"]);
  });

  it("passes markup with nothing wrong, and turns off only the rules that need a real browser", async () => {
    const { container } = render(
      <nav aria-label="Main">
        <a href="/x">Home</a>
      </nav>,
    );
    expect(await scanAccessibility(container)).toEqual([]);
    expect(rulesOffInJsdom).toEqual(["color-contrast", "link-in-text-block", "target-size"]);
  });
});

describe("scanSample", () => {
  // A toy block whose export markup alone has a picture with no description.
  const schema = z.strictObject({
    heading: field(z.string().min(1).max(40), { label: "Heading", help: "The main line." }),
  });
  const shifty = defineBlock({
    type: "shifty",
    label: "Shifty",
    description: "Accessible in the builder only.",
    placement: "page",
    layouts: [{ id: "plain", label: "Plain", schema }],
    defaults: { plain: { heading: "Hello" } },
  });
  function Shifty({ props, context }: BlockComponentProps<typeof shifty.layouts>) {
    const described = context.mode === "builder" ? { alt: "The shop" } : {};
    return (
      <section className="sb-shifty">
        <h2>{props.heading}</h2>
        {/* eslint-disable-next-line jsx-a11y/alt-text -- the export's picture has no description on purpose */}
        <img src="shop.png" {...described} />
      </section>
    );
  }
  const block = defineBlockComponent(shifty, Shifty, "", {
    full: { plain: { heading: "Full" } },
    examples: [],
  });
  const registry = createRegistry({ blocks: [shifty], fonts: [] });

  it("is run by checkBlock on both markups", () => {
    expect(scannedModes).toEqual(["builder", "export"]);
  });

  it("passes the builder's markup and catches the problem in the export's, which visitors get", async () => {
    const sample = { block, layout: "plain", props: { heading: "Hi" }, registry };
    const builder = await scanSample({ ...sample, mode: "builder" });
    expect(builder).toMatchObject({ placeholder: false, present: true, problems: [] });
    const exported = await scanSample({ ...sample, mode: "export" });
    expect(exported.present).toBe(true);
    expect(exported.problems.map((problem) => problem.rule)).toEqual(["image-alt"]);
  });

  it("is what checkBlock runs on every sample it renders: the export's markup fails it", async () => {
    await expect(
      expectRendersAccessibly(block, "plain", { heading: "Hi" }, registry),
    ).rejects.toThrow(/^export mode: /u);
  });
});

// Toy blocks for the heading case and for `checkBlock`'s checks, drawn by `draw`.
// "plain" has a heading of up to 40 letters and starts with "Hello"; "boxed" has a
// heading of up to 30 letters and an optional note, and starts with "Welcome". The
// two differ so that a check that reads the other layout's schema, starting content
// or full sample gets another answer.
const toyHeading = (max: number, help = "The main line.") =>
  field(z.string().min(1).max(max), { label: "Heading", help });
const toyNote = field(z.string().max(60), {
  label: "Note",
  help: "A line under the heading.",
  start: "Open daily",
}).exactOptional();
const toyPlainSchema = z.strictObject({ heading: toyHeading(40) });
const toyBoxedSchema = z.strictObject({ heading: toyHeading(30), note: toyNote });
const toyDefinition = (
  type: string,
  placement: "page" | "header",
  schemas: { plain?: typeof toyPlainSchema; boxed?: typeof toyBoxedSchema } = {},
) =>
  defineBlock({
    type,
    label: "Toy",
    description: "A toy block for the shared checks.",
    placement,
    layouts: [
      { id: "plain", label: "Plain", schema: schemas.plain ?? toyPlainSchema },
      { id: "boxed", label: "Boxed", schema: schemas.boxed ?? toyBoxedSchema },
    ],
    defaults: { plain: { heading: "Hello" }, boxed: { heading: "Welcome" } },
  });
type ToyDefinition = ReturnType<typeof toyDefinition>;
type ToyProps = BlockComponentProps<ToyDefinition["layouts"]>;
type ToyFixtures = BlockFixtures<ToyDefinition["layouts"]>;
interface Toy {
  readonly block: RenderableBlock;
  readonly registry: BlockRegistry;
}

function toyBlock(
  type: string,
  draw: (props: ToyProps) => ReactNode,
  options: {
    placement?: "page" | "header";
    examples?: ToyFixtures["examples"];
    styles?: string;
    full?: ToyFixtures["full"];
    longest?: ToyFixtures["longest"];
    /** The block's definition; `toyDefinition`'s unless given. */
    definition?: ToyDefinition;
    /** The registry; one of the block's definition unless given. */
    registry?: BlockRegistry;
  } = {},
): Toy {
  const definition = options.definition ?? toyDefinition(type, options.placement ?? "page");
  const block = defineBlockComponent(
    definition,
    (props: ToyProps) => <section className={`sb-${type}`}>{draw(props)}</section>,
    options.styles ?? "",
    {
      full: options.full ?? {
        plain: { heading: "Full" },
        boxed: { heading: "Full", note: "Open daily" },
      },
      examples: options.examples ?? [],
      ...(options.longest ? { longest: options.longest } : {}),
    },
  );
  return {
    block,
    registry: options.registry ?? createRegistry({ blocks: [definition], fonts: [] }),
  };
}

/** The toy's heading at the level the renderer gives, as the contract asks. */
function ownHeading({ props, headingLevel }: ToyProps) {
  const Heading = headingLevel === 1 ? "h1" : "h2";
  return <Heading>{props.heading}</Heading>;
}

describe("headingProblems", () => {
  it("asks for exactly one h1 at level 1, none at level 2, and no level skipped", () => {
    expect(headingProblems([1, 2, 3, 3, 2], 1)).toEqual([]);
    expect(headingProblems([2, 3, 2], 2)).toEqual([]);
    expect(headingProblems([], 2)).toEqual([]);
    expect(headingProblems([], 1)).toEqual([
      "given heading level 1, it has 0 h1 headings: write exactly one, the block's own heading as an h1, or PageTitleHeading({ context }) if it has none (contract/renderable.tsx, HeadingLevel)",
    ]);
    expect(headingProblems([1, 2, 1], 1)).toHaveLength(1);
    expect(headingProblems([1], 2)).toEqual([
      "given heading level 2, it has 1 h1 headings: only the page's lead section, given level 1, writes one; write the block's heading at headingLevel",
    ]);
    expect(headingProblems([2, 4], 2)).toEqual([
      "an h4 follows an h2: a heading is at most one level below the one before it (contract/renderable.tsx, HeadingLevel)",
    ]);
    expect(headingProblems([3], 2)).toEqual([
      "an h3 follows an h1: a heading is at most one level below the one before it (contract/renderable.tsx, HeadingLevel)",
    ]);
    expect(headingProblems([2], 1)).toEqual([
      expect.stringContaining("0 h1 headings"),
      expect.stringContaining("an h2 follows the top of the page"),
    ]);
  });
});

describe("headingProblemsInEverySample", () => {
  const problemsOf = ({ block, registry }: ReturnType<typeof toyBlock>) =>
    headingProblemsInEverySample(block, "plain", registry);

  it("passes a block that writes its heading at the level it is given", () => {
    expect(problemsOf(toyBlock("follows", ownHeading))).toEqual([]);
  });

  it("fails a block that ignores headingLevel, in every sample, in both markups", () => {
    const ignoring = problemsOf(toyBlock("ignoring", ({ props }) => <h2>{props.heading}</h2>));
    // Two problems (no h1; an h2 at the top of the page) in each of 2 markups of
    // 6 samples: the starting content, the full sample and 4 longest-words samples.
    expect(longestWordsKinds).toHaveLength(4);
    expect(ignoring).toHaveLength(24);
    expect(ignoring.slice(0, 2)).toEqual([
      "the starting content, at heading level 1, in builder mode: given heading level 1, it has 0 h1 headings: write exactly one, the block's own heading as an h1, or PageTitleHeading({ context }) if it has none (contract/renderable.tsx, HeadingLevel)",
      "the starting content, at heading level 1, in builder mode: an h2 follows the top of the page: a heading is at most one level below the one before it (contract/renderable.tsx, HeadingLevel)",
    ]);
    const alwaysTop = problemsOf(toyBlock("always-top", ({ props }) => <h1>{props.heading}</h1>));
    expect(alwaysTop[0]).toMatch(
      /^the starting content, at heading level 2, in builder mode: given heading level 2, it has 1 h1/u,
    );
  });

  it("fails a block that skips a level", () => {
    const skipping = toyBlock("skipping", (props) => (
      <>
        {ownHeading(props)}
        <h4>Opening hours</h4>
      </>
    ));
    expect(problemsOf(skipping)[0]).toMatch(
      /^the starting content, at heading level 1, in builder mode: an h4 follows an h1/u,
    );
  });

  it("fails a block whose headings are wrong only in an export, in an example or in the longest words", () => {
    const exportOnly = toyBlock("export-only", (props) =>
      props.context.mode === "builder" ? ownHeading(props) : <h2>{props.props.heading}</h2>,
    );
    expect(problemsOf(exportOnly)[0]).toMatch(
      /^the starting content, at heading level 1, in export mode: /u,
    );
    const exampleOnly = toyBlock(
      "example-only",
      (props) => (props.props.heading === "Broken" ? <h3>Broken</h3> : ownHeading(props)),
      { examples: [{ name: "broken", layout: "plain", props: { heading: "Broken" } }] },
    );
    expect(problemsOf(exampleOnly)[0]).toMatch(/^example "broken", at heading level 1, /u);
    const longOnly = toyBlock("long-only", (props) =>
      props.props.heading.length > 20 ? <h2>{props.props.heading}</h2> : ownHeading(props),
    );
    expect(problemsOf(longOnly)[0]).toMatch(
      /^the longest-words sample \([\w-]+\), at heading level 1, /u,
    );
  });

  it("asks a block with no heading of its own for the page's title at level 1, and nothing in the shared header", () => {
    const silent = toyBlock("silent", ({ props }) => <p>{props.heading}</p>);
    expect(problemsOf(silent)[0]).toMatch(/at heading level 1, .*it has 0 h1 headings/u);
    const titled = toyBlock("titled", ({ props, context, headingLevel }) => (
      <>
        {headingLevel === 1 ? PageTitleHeading({ context }) : null}
        <p>{props.heading}</p>
      </>
    ));
    expect(problemsOf(titled)).toEqual([]);
    const header = toyBlock("masthead", ({ props }) => <p>{props.heading}</p>, {
      placement: "header",
    });
    expect(problemsOf(header)).toEqual([]);
  });
});

// `checkBlock`'s checks, each run on toy blocks. `registeredChecks` passes
// `checkBlock` a registrar that keeps each body `checkBlock` hands to `it`, and
// `failuresOf` awaits each kept body: the lines `checkBlock` registers with Vitest
// when a block's test calls it with the block alone.

/** One check `checkBlock` registered: its groups' names and its own, and its body. */
interface RegisteredCheck {
  readonly path: readonly string[];
  readonly body: () => void | Promise<void>;
}

/** A registrar that keeps each check it is given, with its groups' names, in `checks`. */
function keepingRegistrar(): { registrar: CheckRegistrar; checks: RegisteredCheck[] } {
  const checks: RegisteredCheck[] = [];
  const groups: string[] = [];
  const registrar: CheckRegistrar = {
    describe: (name, body) => {
      groups.push(name);
      try {
        body();
      } finally {
        groups.pop();
      }
    },
    it: (name, body) => {
      checks.push({ path: [...groups, name], body });
    },
  };
  return { registrar, checks };
}

/** The checks `checkBlock` registers for a toy, in order, kept instead of registered. */
function registeredChecks({ block, registry }: Toy): RegisteredCheck[] {
  const { registrar, checks } = keepingRegistrar();
  checkBlock(block, { registry, registrar });
  return checks;
}

/** A check's name under its block's group: "layout "boxed" › …", or the name alone. */
const checkName = (check: RegisteredCheck): string => check.path.slice(1).join(" › ");

/** An assertion's message, then the value it received, which the message may shorten. */
function failureText(error: unknown): string {
  if (!(error instanceof Error)) return String(error);
  const received = "actual" in error ? JSON.stringify(error.actual) : undefined;
  return received === undefined ? error.message : `${error.message}\nreceived: ${received}`;
}

/** Runs each check, awaiting it, and gives each one that fails with what it said, in order. */
async function failuresOf(checks: readonly RegisteredCheck[]): Promise<Map<string, string>> {
  const failures = new Map<string, string>();
  for (const check of checks) {
    try {
      await check.body();
    } catch (error) {
      failures.set(checkName(check), failureText(error));
    }
  }
  return failures;
}

/** The same check for every layout or every example: the key the faulty toys are listed by. */
function checkKind(name: string): string {
  const [group, ...rest] = name.split(" › ");
  if (rest.length === 0) return name;
  if (group?.startsWith('layout "')) return `each layout › ${rest.join(" › ")}`;
  if (group?.startsWith('example "')) return `each example › ${rest.join(" › ")}`;
  return name;
}

const firstExample = { name: "first", layout: "plain", props: { heading: "First" } } as const;
const soundExamples: ToyFixtures["examples"] = [
  firstExample,
  { name: "second", layout: "boxed", props: { heading: "Second", note: "Fresh bread" } },
];

/** A toy that meets the contract unless `options` or `draw` make it faulty: two layouts, two examples. */
const contractToy = (
  type: string,
  options: Parameters<typeof toyBlock>[2] = {},
  draw: (props: ToyProps) => ReactNode = ownHeading,
): Toy => toyBlock(type, draw, { examples: soundExamples, ...options });

/** The toy's heading, and, in an export when `when` holds, a picture with no description. */
function undescribedInExportWhen(when: (props: ToyProps) => boolean) {
  return function draw(props: ToyProps): ReactNode {
    return (
      <>
        {ownHeading(props)}
        {props.context.mode === "export" && when(props) ? (
          // eslint-disable-next-line jsx-a11y/alt-text -- the scan must find this
          <img src="x.png" />
        ) : null}
      </>
    );
  };
}

/** Whether the toy draws the "boxed" layout with this heading. */
const boxedWith =
  (heading: string) =>
  (props: ToyProps): boolean =>
    props.layout === "boxed" && props.props.heading === heading;

/**
 * In an export of "boxed", a longest-words sample's own fault, which the scan names
 * by its rule: a link with no name (Japanese), a field with no label (Korean, Thai
 * and emoji), a picture with no description (wide letters, with the note) and a
 * button with no name (wide letters, without it). Nothing for a short heading.
 */
function longestWordsFault(props: ToyProps): ReactNode {
  if (props.layout !== "boxed" || props.context.mode !== "export") return null;
  const { heading, note } = props.props;
  if (heading.length <= 20) return null;
  // eslint-disable-next-line jsx-a11y/anchor-has-content -- the scan must find this
  if (heading.includes("カ")) return <a href="/x" />;
  if (heading.startsWith("메")) return <input type="text" />;
  // eslint-disable-next-line jsx-a11y/alt-text -- the scan must find this
  return note === undefined ? <button type="button" /> : <img src="x.png" />;
}
/** The rule the scan names for each kind's fault in `longestWordsFault`. */
const longestWordsFaultRule: Record<string, string> = {
  wide: "image-alt",
  japanese: "link-name",
  mixed: "label",
  "wide-bare": "button-name",
};

/** The toy's heading, and `data-field` or `data-node-id` in an export of "boxed" when the note is the full sample's. */
function attributeInExport(attribute: "data-field" | "data-node-id") {
  return function draw(props: ToyProps): ReactNode {
    return (
      <>
        {ownHeading(props)}
        {props.layout === "boxed" &&
        props.context.mode === "export" &&
        props.props.note === soundFull.boxed.note ? (
          <p {...{ [attribute]: "note" }}>{props.props.note}</p>
        ) : null}
      </>
    );
  };
}

/** The checks `checkBlock` registers, by name: a name it does not register fails a faulty toy's test below. */
const check = {
  registry: "is the registry's own definition, frozen",
  labels: "has a label and help text on every field of every layout",
  styles:
    "uses only --site-* variables for colour, font, text size, line height, space and corners, and only its own classes",
  fullForEvery: "has a full sample for every layout, and no other",
  starting:
    "renders its starting content with no accessibility problems, for the builder and an export",
  full: "has a full sample: every optional field present, every list with an item",
  fullValid: "passes validateSection with its full sample",
  fullRenders:
    "renders its full sample with no accessibility problems, for the builder and an export",
  longest: (kind: string) =>
    `has a longest-words sample (${kind}) that passes validateSection and renders with no accessibility problems`,
  headings:
    "writes its headings at the level the renderer gives, in every sample, for the builder and an export",
  exportAttributes: "writes no data-node-id or data-field for an export",
  exampleValid: "passes validateSection",
  exampleRenders: "renders with no accessibility problems, for the builder and an export",
};
const inPlain = (name: string) => `layout "plain" › ${name}`;
const inBoxed = (name: string) => `layout "boxed" › ${name}`;
const inFirst = (name: string) => `example "first" (layout "plain") › ${name}`;
const inSecond = (name: string) => `example "second" (layout "boxed") › ${name}`;
const inEveryKind = (pattern: (kind: string) => RegExp): Record<string, RegExp> =>
  Object.fromEntries(
    longestWordsKinds.map((kind) => [inBoxed(check.longest(kind.id)), pattern(kind.id)]),
  );

/** 35 letters: valid in "plain" (40 at most), too long in "boxed" (30 at most). */
const tooLongForBoxed = "A heading of thirty-five letters...";
const tooLongFound = /“Heading” is too long\. Shorten it to 30 characters or fewer\./u;
const placeholderFound = /^The section was shown as a placeholder/u;
const undescribedInExport = /^export mode: .*"rule":"image-alt"/su;
const undescribedInBuilder = /^builder mode: .*"rule":"image-alt"/su;
const refusedFor = (kind: string) =>
  new RegExp(
    String.raw`longest-words sample \\"${kind}\\": the block's .longest\.boxed. changed \\"heading\\", which the generated sample already filled validly`,
    "u",
  );
const soundFull = {
  plain: { heading: "Full" },
  boxed: { heading: "Full", note: "Open daily" },
} as const;

/**
 * Toy blocks, each faulty in one way, and every check that fails on it with the
 * message it fails with, in the order `checkBlock` registers them. Most faults are
 * in "boxed", the second layout, or in "second", the second example, so a loop cut
 * to the first one fails a test; three are in the first, so a loop that skips the
 * first one fails a test too. One draws its fault in the builder's markup alone,
 * the others that draw a fault in one markup in the export's.
 */
const faultyToys: { fault: string; toy: () => Toy; fails: Record<string, RegExp> }[] = [
  {
    fault: "a registry that holds another definition of its type",
    toy: () =>
      contractToy("elsewhere", {
        registry: createRegistry({ blocks: [toyDefinition("elsewhere", "page")], fonts: [] }),
      }),
    fails: { [check.registry]: /^expected \{ type: 'elsewhere'.* to be \{ type: 'elsewhere'/u },
  },
  {
    fault: "a definition that is not frozen",
    toy: () => contractToy("thawed", { definition: { ...toyDefinition("thawed", "page") } }),
    fails: { [check.registry]: /^expected false to be true/u },
  },
  {
    fault: "layouts that are not frozen",
    toy: () => {
      const definition = toyDefinition("loose", "page");
      return contractToy("loose", {
        definition: Object.freeze({ ...definition, layouts: [...definition.layouts] as const }),
      });
    },
    fails: { [check.registry]: /^expected false to be true/u },
  },
  {
    fault: "a field whose help text is blank, in its first layout",
    toy: () =>
      contractToy("unhelpful-first", {
        definition: toyDefinition("unhelpful-first", "page", {
          plain: z.strictObject({ heading: toyHeading(40, " ") }),
        }),
      }),
    fails: { [check.labels]: /^layout "plain": .*received: \["heading has no help text"\]$/su },
  },
  {
    fault: "a field whose help text is blank, in its second layout",
    toy: () =>
      contractToy("unhelpful", {
        definition: toyDefinition("unhelpful", "page", {
          boxed: z.strictObject({ heading: toyHeading(30, " "), note: toyNote }),
        }),
      }),
    fails: { [check.labels]: /^layout "boxed": .*received: \["heading has no help text"\]$/su },
  },
  {
    fault: "a colour written as a value in its stylesheet",
    toy: () => contractToy("painted", { styles: ".sb-painted { color: #fff; }" }),
    fails: { [check.styles]: /color: #fff \}: write colours as --site-color-\* variables/u },
  },
  {
    fault: "another block's class in its stylesheet",
    toy: () => contractToy("meddling", { styles: ".sb-other { display: block; }" }),
    fails: { [check.styles]: /sb-other\\" must name one of the block's own classes/u },
  },
  {
    fault: "a full sample for a layout it does not have",
    toy: () => {
      const full = { ...soundFull, wide: { heading: "Full" } };
      return contractToy("extra", { full });
    },
    fails: { [check.fullForEvery]: /received: \["boxed","plain","wide"\]$/u },
  },
  {
    fault: "headings that ignore the level given, in its first layout",
    toy: () =>
      contractToy("flat-first", {}, (props) =>
        props.layout === "plain" ? <h2>{props.props.heading}</h2> : ownHeading(props),
      ),
    fails: {
      [inPlain(check.headings)]:
        /received: \["the starting content, at heading level 1, in builder mode: given heading level 1, it has 0 h1/u,
    },
  },
  {
    fault: "starting content that an export draws inaccessibly",
    toy: () => contractToy("starting", {}, undescribedInExportWhen(boxedWith("Welcome"))),
    fails: { [inBoxed(check.starting)]: undescribedInExport },
  },
  {
    fault: "a full sample with an optional field left out",
    toy: () => contractToy("partial", { full: { ...soundFull, boxed: { heading: "Full" } } }),
    fails: { [inBoxed(check.full)]: /received: \["note is left out"\]$/u },
  },
  {
    fault: "a full sample that is not valid",
    toy: () =>
      contractToy("invalid-full", {
        full: { ...soundFull, boxed: { heading: tooLongForBoxed, note: "Open daily" } },
      }),
    fails: {
      [inBoxed(check.fullValid)]: tooLongFound,
      [inBoxed(check.fullRenders)]: placeholderFound,
      [inBoxed(check.headings)]:
        /received: \["the full sample, at heading level 1, in builder mode: given heading level 1, it has 0 h1/u,
    },
  },
  {
    fault: "a full sample that an export draws inaccessibly",
    toy: () => contractToy("full-export", {}, undescribedInExportWhen(boxedWith("Full"))),
    fails: { [inBoxed(check.fullRenders)]: undescribedInExport },
  },
  {
    fault: "longest words that an export draws inaccessibly, each kind in its own way",
    toy: () =>
      contractToy("long-export", {}, (props) => (
        <>
          {ownHeading(props)}
          {longestWordsFault(props)}
        </>
      )),
    fails: inEveryKind(
      (kind) =>
        new RegExp(
          String.raw`^export mode: .*received: \[\{"rule":"${longestWordsFaultRule[kind]}"`,
          "su",
        ),
    ),
  },
  {
    fault: "longest words in Japanese that an export draws inaccessibly",
    toy: () =>
      contractToy(
        "japanese-export",
        {},
        undescribedInExportWhen(
          (props) => props.layout === "boxed" && props.props.heading.includes("カ"),
        ),
      ),
    fails: { [inBoxed(check.longest("japanese"))]: undescribedInExport },
  },
  {
    fault: "a longest-words hook the guard refuses",
    toy: () =>
      contractToy("shortened", {
        longest: { boxed: (generated) => ({ ...generated, heading: "Short" }) },
      }),
    fails: inEveryKind(refusedFor),
  },
  {
    fault: "a longest-words hook the guard refuses for Japanese only",
    toy: () =>
      contractToy("shortened-japanese", {
        longest: {
          boxed: (generated, kind) =>
            kind.id === "japanese" ? { ...generated, heading: "Short" } : generated,
        },
      }),
    fails: { [inBoxed(check.longest("japanese"))]: refusedFor("japanese") },
  },
  {
    fault: "headings that ignore the level given, in its second layout",
    toy: () =>
      contractToy("flat", {}, (props) =>
        props.layout === "boxed" ? <h2>{props.props.heading}</h2> : ownHeading(props),
      ),
    fails: {
      [inBoxed(check.headings)]:
        /received: \["the starting content, at heading level 1, in builder mode: given heading level 1, it has 0 h1/u,
    },
  },
  {
    fault: "samples the builder draws inaccessibly, in its second layout",
    toy: () =>
      contractToy("builder-only", {}, (props) => (
        <>
          {ownHeading(props)}
          {props.layout === "boxed" && props.context.mode === "builder" ? (
            // eslint-disable-next-line jsx-a11y/alt-text -- the scan must find this
            <img src="x.png" />
          ) : null}
        </>
      )),
    fails: {
      [inBoxed(check.starting)]: undescribedInBuilder,
      [inBoxed(check.fullRenders)]: undescribedInBuilder,
      ...inEveryKind(() => undescribedInBuilder),
      [inSecond(check.exampleRenders)]: undescribedInBuilder,
    },
  },
  {
    fault: "a data-field in an export of the full sample",
    toy: () => contractToy("field-export", {}, attributeInExport("data-field")),
    fails: { [inBoxed(check.exportAttributes)]: /not to contain 'data-field'/u },
  },
  {
    fault: "a data-node-id in an export of the full sample",
    toy: () => contractToy("node-export", {}, attributeInExport("data-node-id")),
    fails: { [inBoxed(check.exportAttributes)]: /not to contain 'data-node-id'/u },
  },
  {
    fault: "a first example that an export draws inaccessibly",
    toy: () =>
      contractToy(
        "first-example-export",
        {},
        undescribedInExportWhen((props) => props.props.heading === "First"),
      ),
    fails: { [inFirst(check.exampleRenders)]: undescribedInExport },
  },
  {
    fault: "an example that is not valid",
    toy: () =>
      contractToy("invalid-example", {
        examples: [
          firstExample,
          { name: "second", layout: "boxed", props: { heading: tooLongForBoxed } },
        ],
      }),
    fails: {
      [inBoxed(check.headings)]:
        /received: \["example \\"second\\", at heading level 1, in builder mode: given heading level 1, it has 0 h1/u,
      [inSecond(check.exampleValid)]: tooLongFound,
      [inSecond(check.exampleRenders)]: placeholderFound,
    },
  },
  {
    fault: "an example that an export draws inaccessibly",
    toy: () => contractToy("example-export", {}, undescribedInExportWhen(boxedWith("Second"))),
    fails: { [inSecond(check.exampleRenders)]: undescribedInExport },
  },
];

describe("checkBlock, run on a toy block that meets the contract", () => {
  const sound = contractToy("sound");
  checkBlock(sound.block, { registry: sound.registry });

  it("registers with Vitest the same checks, in the same order, as registeredChecks keeps for failuresOf to run", ({
    task,
  }) => {
    const registered = (suite: typeof task.suite, path: readonly string[]): string[][] =>
      (suite?.tasks ?? []).flatMap((child) =>
        child.type === "suite" ? registered(child, [...path, child.name]) : [[...path, child.name]],
      );
    const checks = task.suite?.tasks.find(
      (candidate) => candidate.name === 'the "sound" block, through the shared checks',
    );
    expect(checks?.type).toBe("suite");
    const names = checks?.type === "suite" ? registered(checks, [checks.name]) : [];
    expect(names).toEqual(registeredChecks(sound).map((entry) => entry.path));
  });

  it("vitestRegistrar holds Vitest's own describe and it", () => {
    expect(vitestRegistrar.describe).toBe(describe);
    expect(vitestRegistrar.it).toBe(it);
  });

  it("registers through vitestRegistrar when given no registrar: the same checks, whose bodies fail a faulty toy", async () => {
    const painted = contractToy("painted", { styles: ".sb-painted { color: #fff; }" });
    const { registrar, checks } = keepingRegistrar();
    const describeSpy = vi
      .spyOn(vitestRegistrar, "describe")
      .mockImplementation(registrar.describe);
    const itSpy = vi.spyOn(vitestRegistrar, "it").mockImplementation(registrar.it);
    try {
      checkBlock(painted.block, { registry: painted.registry });
    } finally {
      describeSpy.mockRestore();
      itSpy.mockRestore();
    }
    expect(checks.map((entry) => entry.path)).toEqual(
      registeredChecks(painted).map((entry) => entry.path),
    );
    expect([...(await failuresOf(checks)).keys()]).toEqual([check.styles]);
  });

  it("registers the heading case for every layout", ({ task }) => {
    const checks = task.suite?.tasks.find(
      (candidate) => candidate.name === 'the "sound" block, through the shared checks',
    );
    const layouts = checks?.type === "suite" ? checks.tasks : [];
    for (const layout of ["plain", "boxed"]) {
      const suite = layouts.find((candidate) => candidate.name === `layout "${layout}"`);
      const names = suite?.type === "suite" ? suite.tasks.map((test) => test.name) : [];
      expect(names, layout).toContain(check.headings);
    }
  });

  it("passes every check it registers", async () => {
    expect([...(await failuresOf(registeredChecks(sound))).entries()]).toEqual([]);
  });

  it("has a faulty toy for every kind of check it registers", () => {
    const held = new Set(faultyToys.flatMap(({ fails }) => Object.keys(fails).map(checkKind)));
    const unheld = [
      ...new Set(registeredChecks(sound).map((entry) => checkKind(checkName(entry)))),
    ].filter((kind) => !held.has(kind));
    expect(
      unheld,
      "checkBlock registers a check no faulty toy fails: add one to faultyToys",
    ).toEqual([]);
  });
});

describe("checkBlock's checks, each run on a toy block faulty in one way", () => {
  for (const { fault, toy, fails } of faultyToys) {
    const count = Object.keys(fails).length;
    it(`fails a block with ${fault}: ${count === 1 ? "one check" : `${count} checks`}, and no other`, async () => {
      const failures = await failuresOf(registeredChecks(toy()));
      expect([...failures.keys()]).toEqual(Object.keys(fails));
      for (const [name, message] of Object.entries(fails)) {
        expect(failures.get(name), name).toMatch(message);
      }
    });
  }

  /** Each sample of `toy` (its layout and id) whose export markup holds `text`. */
  const exportsHolding = ({ block, registry }: Toy, text: string): string[] =>
    blockSamples(block)
      .filter((sample) =>
        sampleMarkup({
          block,
          layout: sample.layout,
          props: sample.props,
          mode: "export",
          registry,
        }).includes(text),
      )
      .map((sample) => `${sample.layout} ${sample.id}`);
  const toyOf = (type: string): Toy => {
    const entry = faultyToys
      .map(({ toy }) => toy())
      .find((toy) => toy.block.definition.type === type);
    if (!entry) throw new Error(`No faulty toy "${type}"`);
    return entry;
  };

  // What makes the export check fail when it is fed another sample: the attribute
  // toys draw their attribute beside the full sample's own note, which no other
  // sample of the toy has.
  it('draws the attribute toys\' attribute in an export of the full sample of "boxed" alone', () => {
    expect(exportsHolding(toyOf("field-export"), 'data-field="')).toEqual(["boxed full"]);
    expect(exportsHolding(toyOf("node-export"), 'data-node-id="')).toEqual(["boxed full"]);
  });

  // Its own test passes with its fault drawn in both markups too, since the scan
  // stops at the builder's failure.
  it("draws the builder-only toy's fault in no export", () => {
    expect(exportsHolding(toyOf("builder-only"), "<img")).toEqual([]);
  });
});

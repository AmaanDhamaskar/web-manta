// The shared test helpers are tested too: each check must catch what it is for,
// or a block could pass it without meeting the contract.

import { createRegistry, field, imageSchema, linkSchema } from "@builder/site-model";
import { render } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import * as z from "zod";

import { headerStyles } from "../blocks/header/styles";
import { defineBlock } from "../contract/define-block";
import { defineBlockComponent, type BlockComponentProps } from "../contract/renderable";
import { scanSample, scannedModes } from "./check-block";
import { rulesOffInJsdom, scanAccessibility } from "./accessibility";
import { findStyleProblems, parseCss } from "./css-check";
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
    expect(problems("font: 700 1rem var(--site-font-body)")).toHaveLength(1);
    expect(problems("font-family: var(--site-font-heading)")).toEqual([]);
    expect(problems("font-size: var(--site-text-xl)")).toEqual([]);
  });

  it("finds a margin, padding or gap not from a variable", () => {
    for (const declaration of [
      "margin: 1rem",
      "padding: 0 12px",
      "gap: 8px",
      "margin-top: 5%",
      "padding-inline: 1em",
      "row-gap: calc(1rem + var(--site-space-1))",
    ]) {
      expect(problems(declaration), declaration).toHaveLength(1);
    }
    for (const declaration of [
      "margin: 0 auto",
      "padding: var(--site-space-3) var(--site-space-gutter)",
      "gap: var(--site-space-2)",
      "margin-top: calc(-1 * var(--site-space-2))",
      "padding: inherit",
    ]) {
      expect(problems(declaration), declaration).toEqual([]);
    }
  });

  it("finds a corner not from a --site-radius-* variable", () => {
    expect(problems("border-radius: 4px")).toHaveLength(1);
    expect(problems("border-top-left-radius: 50%")).toHaveLength(1);
    expect(problems("border-radius: var(--site-space-2)")).toHaveLength(1);
    expect(problems("border-radius: var(--site-radius-md)")).toEqual([]);
    expect(problems("border-radius: 0")).toEqual([]);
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
});

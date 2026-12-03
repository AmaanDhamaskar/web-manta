import { choice, createRegistry, field, linkSchema, type Path } from "@builder/site-model";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, expectTypeOf, it } from "vitest";
import * as z from "zod";

import { testContext } from "../testing/render";
import { css } from "./css";
import { defineBlock } from "./define-block";
import { decodeFieldPath, encodeFieldPath } from "./field-path";
import { createCatalogue, defineBlockComponent, type BlockComponentProps } from "./renderable";

// A toy block whose two layouts hold different content, to show how the
// component's content is typed per layout.
const cardsSchema = z.strictObject({
  heading: field(z.string().min(1).max(40), { label: "Heading", help: "The main line." }),
  cards: field(
    z
      .array(
        field(z.string().min(1).max(40), {
          label: "Card",
          help: "One card's words.",
          start: "New card",
        }),
      )
      .max(6),
    { label: "Cards", help: "The cards, in order." },
  ),
});
const bannerSchema = z.strictObject({
  heading: field(z.string().min(1).max(40), { label: "Heading", help: "The main line." }),
  tone: choice({ calm: "Calm", loud: "Loud" }, { label: "Tone", help: "How loud the banner is." }),
  action: field(linkSchema, {
    label: "Button",
    help: "Where the button leads.",
    start: { label: "Go", to: { kind: "url", href: "https://example.com" } },
  }).exactOptional(),
});

const toy = defineBlock({
  type: "toy",
  label: "Toy",
  description: "A toy block for the contract's tests.",
  placement: "page",
  layouts: [
    { id: "cards", label: "Cards", schema: cardsSchema },
    { id: "banner", label: "Banner", schema: bannerSchema },
  ],
  // Plain values, checked against each layout's schema type with no annotation:
  // `tone: "calm"` is one of the choice's values.
  defaults: {
    cards: { heading: "Hello", cards: [] },
    banner: { heading: "Hello", tone: "calm" },
  },
  tweaks: [{ id: "tone", label: "Tone", path: ["tone"] }],
  needs: { service: "toy service", note: "Nothing really." },
});

function ToyBlock(props: BlockComponentProps<typeof toy.layouts>) {
  switch (props.layout) {
    case "cards":
      return <p data-cards={props.props.cards.length}>{props.props.heading}</p>;
    case "banner":
      return <p data-tone={props.props.tone}>{props.props.heading}</p>;
  }
}

describe("defineBlock", () => {
  it("keeps each layout's id and content type, so a component's content narrows by layout", () => {
    type Props = BlockComponentProps<typeof toy.layouts>;
    expectTypeOf<Props["layout"]>().toEqualTypeOf<"cards" | "banner">();
    expectTypeOf<Extract<Props, { layout: "cards" }>["props"]>().toEqualTypeOf<{
      heading: string;
      cards: string[];
    }>();
    expectTypeOf<Extract<Props, { layout: "banner" }>["props"]["tone"]>().toEqualTypeOf<
      "calm" | "loud"
    >();
    expectTypeOf<Props["sectionId"]>().toEqualTypeOf<string>();
  });

  it("freezes the definition, its layouts, its tweaks with their paths, and its needs", () => {
    expect(Object.isFrozen(toy)).toBe(true);
    expect(Object.isFrozen(toy.layouts)).toBe(true);
    expect(toy.layouts.every((layout) => Object.isFrozen(layout))).toBe(true);
    expect(Object.isFrozen(toy.tweaks)).toBe(true);
    expect(Object.isFrozen(toy.tweaks[0])).toBe(true);
    expect(Object.isFrozen(toy.tweaks[0]?.path)).toBe(true);
    expect(Object.isFrozen(toy.needs)).toBe(true);
    expect(() => {
      (toy.layouts as unknown as unknown[]).push({});
    }).toThrow();
  });

  it("checks each layout's starting content against that layout's schema type", () => {
    defineBlock({
      type: "typed",
      label: "Typed",
      description: "Checks the starting content's types.",
      placement: "page",
      layouts: [{ id: "banner", label: "Banner", schema: bannerSchema }],
      // @ts-expect-error -- "shouting" is not one of the tone's values.
      defaults: { banner: { heading: "Hi", tone: "shouting" } },
    });
    defineBlock({
      type: "typed",
      label: "Typed",
      description: "Checks every layout has starting content.",
      placement: "page",
      layouts: [{ id: "banner", label: "Banner", schema: bannerSchema }],
      // @ts-expect-error -- the layout "banner" has no starting content.
      defaults: {},
    });
  });

  it("keeps a private copy of the starting content, so changing what it was given changes nothing", () => {
    const start = { heading: "Before", cards: [] as string[] };
    const block = defineBlock({
      type: "copied",
      label: "Copied",
      description: "Keeps its own copy.",
      placement: "page",
      layouts: [{ id: "cards", label: "Cards", schema: cardsSchema }],
      defaults: { cards: start },
    });
    start.heading = "After";
    start.cards.push("Sneaked in");
    expect(block.defaults("cards")).toEqual({ heading: "Before", cards: [] });
  });

  it("leaves starting content that cannot be copied for createRegistry to report, naming the block", () => {
    const broken = defineBlock({
      type: "broken",
      label: "Broken",
      description: "Starting content that is not plain data.",
      placement: "page",
      layouts: [{ id: "cards", label: "Cards", schema: cardsSchema }],
      defaults: { cards: { heading: "x", cards: [], extra: () => 1 } as never },
    });
    expect(() => createRegistry({ blocks: [broken], fonts: [] })).toThrow(
      /^Block "broken", layout "cards": defaults\(\) threw/u,
    );
  });

  it("gives each layout's own starting content, fresh each time, and nothing for another name", () => {
    expect(toy.defaults("cards")).toEqual({ heading: "Hello", cards: [] });
    expect(toy.defaults("banner")).toEqual({ heading: "Hello", tone: "calm" });
    expect(toy.defaults("cards")).not.toBe(toy.defaults("cards"));
    for (const name of ["nope", "toString", "__proto__", "constructor"]) {
      expect(toy.defaults(name)).toBeUndefined();
    }
  });

  it("makes a definition createRegistry accepts", () => {
    const registry = createRegistry({ blocks: [toy], fonts: [] });
    expect(registry.get("toy")).toBe(toy);
  });
});

describe("defineBlockComponent and createCatalogue", () => {
  const registry = createRegistry({ blocks: [toy], fonts: [] });
  const fixtures = {
    full: {
      cards: { heading: "Full", cards: ["One"] },
      banner: {
        heading: "Full",
        tone: "loud" as const,
        action: { label: "Go", to: { kind: "url" as const, href: "https://example.com" } },
      },
    },
    examples: [],
  };
  const block = defineBlockComponent(
    toy,
    ToyBlock,
    css`
      .sb-toy {
        color: var(--site-color-text);
      }
    `,
    fixtures,
  );

  it("renders a layout's content through the component, called as a plain function", () => {
    const element = block.render({
      layout: "banner",
      props: { heading: "Big news", tone: "loud" },
      sectionId: "sec_x",
      context: testContext(),
    });
    expect(renderToStaticMarkup(<>{element}</>)).toBe('<p data-tone="loud">Big news</p>');
    expect(block.styles.trim()).toBe(".sb-toy {\n        color: var(--site-color-text);\n      }");
    expect(block.fixtures).toBe(fixtures);
    expect(Object.isFrozen(block)).toBe(true);
  });

  it("pairs every registered block with its component", () => {
    const catalogue = createCatalogue({ registry, blocks: [block] });
    expect(catalogue.block("toy")).toBe(block);
    expect(catalogue.block("nope")).toBeUndefined();
    expect(catalogue.blocks).toEqual([block]);
  });

  it("refuses a registered block with no component, a component given twice, and a definition not the registry's", () => {
    expect(() => createCatalogue({ registry, blocks: [] })).toThrow(
      'Block "toy" has no component; add it to the list in components.ts.',
    );
    expect(() => createCatalogue({ registry, blocks: [block, block] })).toThrow(
      'Block "toy" has two components.',
    );
    const copy = defineBlock({
      ...toy,
      layouts: toy.layouts,
      defaults: { cards: { heading: "x", cards: [] }, banner: { heading: "x", tone: "calm" } },
    });
    const stranger = defineBlockComponent(copy, ToyBlock, "", fixtures);
    expect(() => createCatalogue({ registry, blocks: [stranger] })).toThrow(
      /its component's definition is not the one in the registry/u,
    );
  });
});

describe("encodeFieldPath and decodeFieldPath", () => {
  it("keep every path exactly, odd keys and list positions included", () => {
    const paths: Path[] = [
      [],
      ["name"],
      ["menu", 0],
      ["items", 99, "tags", 3],
      ["a.b", "0", 0, "with space", 'quo"te', "back\\slash", "__proto__", "ünïcödé", "]", "["],
    ];
    for (const path of paths) {
      const text = encodeFieldPath(path);
      expect(decodeFieldPath(text)).toEqual(path);
    }
    // A key that looks like a number stays a key; a position stays a position.
    expect(decodeFieldPath(encodeFieldPath(["0"]))).toEqual(["0"]);
    expect(decodeFieldPath(encodeFieldPath([0]))).toEqual([0]);
  });

  it("refuse anything that is not a path: not JSON, not a list, a step of another kind, too long", () => {
    for (const text of [
      "",
      "menu.0",
      "{}",
      '"menu"',
      "[null]",
      "[true]",
      "[-1]",
      "[1.5]",
      '[["nested"]]',
      "[1e400]",
      JSON.stringify(Array.from({ length: 17 }, () => "a")),
    ]) {
      expect(decodeFieldPath(text), text).toBeUndefined();
    }
    expect(decodeFieldPath(JSON.stringify(Array.from({ length: 16 }, () => "a")))).toHaveLength(16);
  });
});

describe("css", () => {
  it("returns the stylesheet exactly as written, backslashes kept", () => {
    const text = css`
      .sb-x::before {
        content: "\201C";
      }
    `;
    // Prettier formats the CSS inside the tag, which is what keeps every block's
    // stylesheet in one style; the text is what was written, to the character.
    expect(text).toBe('\n      .sb-x::before {\n        content: "\\201C";\n      }\n    ');
  });

  it("takes no values", () => {
    const tag = css as unknown as (strings: TemplateStringsArray, ...values: unknown[]) => string;
    expect(() => tag`.sb-x { color: ${"red"}; }`).toThrow("A stylesheet takes no values");
  });
});

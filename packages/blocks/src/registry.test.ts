import { createRegistry, field, linkSchema, type BlockDefinition } from "@builder/site-model";
import { describe, expect, it } from "vitest";
import * as z from "zod";

import { fontChoices } from "./brand/fonts";
import { defineBlock } from "./contract/define-block";
import { blockDefinitions, blockRegistry } from "./definitions";
import { createBlockRegistry } from "./registry";

const heading = field(z.string().min(1).max(40), { label: "Heading", help: "The main line." });

/** A block built with defineBlock around one layout's schema and starting content. */
const blockWith = (schema: z.ZodObject<z.core.$ZodShape, z.core.$strict>, start: unknown) =>
  defineBlock({
    type: "faulty",
    label: "Faulty",
    description: "A block with a mistake.",
    placement: "page",
    layouts: [{ id: "only", label: "Only", schema }],
    defaults: { only: start } as never,
  });

describe("the block registry", () => {
  it("is createRegistry's own registry over every block and every font, and createRegistry accepts it again", () => {
    expect(blockRegistry.list()).toEqual(blockDefinitions);
    expect(blockRegistry.list().map((definition) => definition.type)).toContain("header");
    expect(blockRegistry.fonts()).toEqual(fontChoices);
    expect(() => createRegistry({ blocks: blockDefinitions, fonts: fontChoices })).not.toThrow();
  });

  it("holds only frozen definitions", () => {
    for (const definition of blockRegistry.list()) {
      expect(Object.isFrozen(definition), definition.type).toBe(true);
      expect(Object.isFrozen(definition.layouts), definition.type).toBe(true);
    }
  });

  it("refuses a block whose schema is outside the allow-list, naming the block, the layout and the field", () => {
    const faulty = blockWith(
      z.strictObject({ heading, note: field(z.string(), { label: "Note", help: "A note." }) }),
      { heading: "x", note: "y" },
    );
    expect(() => createBlockRegistry([faulty])).toThrow(
      /^Block "faulty", layout "only": field "note" /u,
    );
  });

  it("refuses a field with no label or help, and a list with no starting item", () => {
    expect(() =>
      createBlockRegistry([
        blockWith(z.strictObject({ heading, bare: z.string().max(4) }), {
          heading: "x",
          bare: "",
        }),
      ]),
    ).toThrow(/field "bare" has no label/u);
    expect(() =>
      createBlockRegistry([
        blockWith(
          z.strictObject({
            heading,
            links: field(z.array(field(linkSchema, { label: "Link", help: "A link." })).max(4), {
              label: "Links",
              help: "Some links.",
            }),
          }),
          { heading: "x", links: [] },
        ),
      ]),
    ).toThrow(/field "links\[\]"/u);
  });

  it("refuses starting content its schema refuses, or that names a page", () => {
    expect(() =>
      createBlockRegistry([blockWith(z.strictObject({ heading }), { heading: "" })]),
    ).toThrow(/its defaults are refused by its own schema/u);
    const linking = blockWith(
      z.strictObject({
        heading,
        action: field(linkSchema, { label: "Button", help: "Where it leads." }),
      }),
      { heading: "x", action: { label: "Menu", to: { kind: "page", pageId: "pg_menu" } } },
    );
    expect(() => createBlockRegistry([linking])).toThrow(
      /a link to a page, which no site has yet/u,
    );
  });

  it("refuses a definition that is not frozen, so nothing can change it after the check", () => {
    const loose: BlockDefinition = {
      ...blockWith(z.strictObject({ heading }), { heading: "x" }),
    };
    expect(() => createBlockRegistry([loose])).toThrow(
      'Block "faulty" is not frozen: make its definition with defineBlock, so nothing can change it after the registry has checked it.',
    );
  });
});

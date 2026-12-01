// The React half of the block contract: a block's component, and the renderable
// block that pairs it with its definition and its stylesheet. The renderer only
// ever sees renderable blocks; it never needs a block's own types.

import type { BlockDefinition, BlockRegistry } from "@builder/site-model";
import type { ReactNode } from "react";

import type {
  BlockContent,
  BlockFixtures,
  LongestWordsKind,
  RenderContext,
  TypedBlockDefinition,
  TypedLayout,
} from "./types";

/**
 * The level of a section's own heading. 1 for the page's lead section (the first
 * one shown), 2 for every other section and for the shared header and footer.
 * A block with a heading writes it at this level and its items one below; a
 * block without one puts its items at this level, except that given 1 it writes
 * the page's title as a visually hidden `<h1>` and its items at 2. Below items,
 * each nested level is one below its parent (a menu's categories, then their
 * dishes). So a page has exactly one `<h1>` and no level is skipped.
 * `PageRenderer` chooses the level (`leadSectionIndex`). The hidden `<h1>` is
 * `PageTitleHeading`, from `render/SectionRenderer.tsx` (a block imports it from
 * there, as it imports the primitives); call it as a function like any helper:
 * `PageTitleHeading({ context })`.
 */
export type HeadingLevel = 1 | 2;

/** What a block's component is given: its layout and content, its section's id, and the context. */
export type BlockComponentProps<Layouts extends readonly TypedLayout[]> = BlockContent<Layouts> & {
  /** The section's id: unique on the page, so it can make ids for the block's own elements. */
  readonly sectionId: string;
  readonly context: RenderContext;
  /** The level of the section's own heading; 1 also means it is the top of the page. */
  readonly headingLevel: HeadingLevel;
};

/**
 * A block's component: a plain function of its props, with no hooks and no state,
 * so it renders the same in a server component, in the preview and with
 * `react-dom/server` for the exports. A block that needs behaviour HTML cannot
 * give ships a small plain script of its own (docs/architecture.md, Export).
 */
export type BlockComponent<Layouts extends readonly TypedLayout[]> = (
  props: BlockComponentProps<Layouts>,
) => ReactNode;

/** What the renderer gives a block to render: content already accepted by `validateSection`. */
export interface RenderInput {
  readonly layout: string;
  readonly props: unknown;
  readonly sectionId: string;
  readonly context: RenderContext;
  /** 2 when left out: only the page's lead section is given 1. */
  readonly headingLevel?: HeadingLevel;
}

/** A block's fixtures with their types erased, as the gallery and the shared test helper read them. */
export interface AnyBlockFixtures {
  readonly full: { readonly [layout: string]: unknown };
  readonly examples: readonly {
    readonly name: string;
    readonly layout: string;
    readonly props: unknown;
  }[];
  /** Each layout's longest-words adjustment, its argument's type erased (`never`). */
  readonly longest?: {
    readonly [layout: string]: ((generated: never, kind: LongestWordsKind) => unknown) | undefined;
  };
}

/** A block the renderer can draw: its definition, its stylesheet, and how to render it. */
export interface RenderableBlock {
  readonly definition: BlockDefinition;
  /** The block's plain CSS (its `styles.ts`). */
  readonly styles: string;
  /** Its sample content (its `fixtures.ts`), for the tests and the block gallery. */
  readonly fixtures: AnyBlockFixtures;
  /**
   * Renders content that `validateSection` accepted for `layout`. It calls the
   * component as a plain function (components have no hooks), so the renderer can
   * catch a component that throws and show a placeholder instead.
   */
  readonly render: (input: RenderInput) => ReactNode;
}

/**
 * Pairs a block's definition with its component, stylesheet and fixtures. The
 * component's content and the fixtures are typed from the definition's layouts.
 */
export function defineBlockComponent<const Layouts extends readonly TypedLayout[]>(
  definition: TypedBlockDefinition<Layouts>,
  Component: BlockComponent<Layouts>,
  styles: string,
  fixtures: BlockFixtures<Layouts>,
): RenderableBlock {
  return Object.freeze({
    definition,
    styles,
    fixtures: fixtures,
    render: (input: RenderInput) =>
      // The renderer calls this only with content `validateSection` accepted for
      // `input.layout` against this definition, which is exactly what the union
      // type says: the one place the content's type is asserted.
      Component({
        layout: input.layout,
        props: input.props,
        sectionId: input.sectionId,
        context: input.context,
        headingLevel: input.headingLevel ?? 2,
      } as BlockComponentProps<Layouts>),
  });
}

/** The registry and the components the renderer draws a site with. */
export interface BlockCatalogue {
  readonly registry: BlockRegistry;
  /** The renderable block of a registered type, or `undefined`. */
  readonly block: (type: string) => RenderableBlock | undefined;
  /** Every renderable block, in the registry's order. */
  readonly blocks: readonly RenderableBlock[];
}

/**
 * A catalogue over a registry and the renderable blocks for it. Throws when a
 * registered block has no component, when a component's definition is not the one
 * the registry holds, or when a component is given twice: a mistake in
 * `components.ts`, found when it is loaded.
 */
export function createCatalogue(options: {
  registry: BlockRegistry;
  blocks: readonly RenderableBlock[];
}): BlockCatalogue {
  const byType = new Map<string, RenderableBlock>();
  for (const block of options.blocks) {
    const type = block.definition.type;
    if (byType.has(type)) throw new Error(`Block "${type}" has two components.`);
    if (options.registry.get(type) !== block.definition) {
      throw new Error(
        `Block "${type}": its component's definition is not the one in the registry; register the definition in definitions.ts and pair the same object with its component in components.ts.`,
      );
    }
    byType.set(type, block);
  }
  const blocks = options.registry.list().map((definition) => {
    const block = byType.get(definition.type);
    if (!block) {
      throw new Error(
        `Block "${definition.type}" has no component; add it to the list in components.ts.`,
      );
    }
    return block;
  });
  return Object.freeze({
    registry: options.registry,
    block: (type: string) => byType.get(type),
    blocks: Object.freeze(blocks),
  });
}

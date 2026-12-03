// The block contract, without React: how a block's definition is typed, what a
// block is given when it renders, and the hook for structured data. React-free,
// so the definitions entry (and the harness, which reads it) loads no React.
// The React half of the contract (a block's component, and the renderable block
// that pairs it with its definition) is in ./renderable.tsx.

import type {
  Asset,
  BlockDefinition,
  BlockLayout,
  Page,
  Placement,
  PropsSchema,
  Site,
  Tweak,
} from "@builder/site-model";
import type * as z from "zod";

/**
 * Who the markup is for. `"builder"`: the preview inside the builder, where every
 * section carries `data-node-id`, every editable field `data-field`, and a section
 * or picture that cannot be shown gets a plain placeholder the owner can see.
 * `"export"`: a downloaded site, with none of those attributes and no placeholders.
 */
export type RenderMode = "builder" | "export";

/**
 * Everything a block may know besides its own content. The renderer builds one
 * for each page it renders; a block never builds an address itself, because the
 * preview and each export address pages and pictures differently.
 */
export interface RenderContext {
  readonly mode: RenderMode;
  /** The whole site: its pages (for menus), its pictures, its name and language. */
  readonly site: Site;
  /** The page being rendered: links to it are marked as the current page. */
  readonly page: Page;
  /**
   * The address of a page of the site, as a link on the page `from` writes it
   * ("/menu" in the preview, "../menu/" in a static export). Never a web address of
   * another site: an address with a scheme must also pass `isSafeLinkAddress`.
   */
  readonly pageAddress: (target: Page, from: Page) => string;
  /**
   * The address of a picture's file, or `undefined` when the caller knows the file
   * cannot be served (it is missing from the store). The picture then shows a
   * placeholder in the builder and nothing in an export.
   */
  readonly pictureAddress: (asset: Asset) => string | undefined;
}

/** A layout whose id and schema types are kept, so a block's component gets typed content. */
export interface TypedLayout<
  Id extends string = string,
  Schema extends PropsSchema = PropsSchema,
> extends BlockLayout {
  readonly id: Id;
  readonly label: string;
  readonly schema: Schema;
}

/**
 * One layout's content as a block's component receives it: the layout's id and
 * the properties its schema accepted. A block with several layouts gets the union
 * of these, so `switch (content.layout)` narrows `content.props`.
 */
export type LayoutContent<Layout> =
  Layout extends TypedLayout<infer Id, infer Schema>
    ? { layout: Id; props: z.infer<Schema> }
    : never;

/**
 * One layout's content as it is written (ids as plain text), before a schema has
 * read it: what fixtures and starting content are written as.
 */
export type LayoutInput<Layout> =
  Layout extends TypedLayout<infer Id, infer Schema>
    ? { layout: Id; props: z.input<Schema> }
    : never;

/** Every layout's content of a block with these layouts, as a union on `layout`. */
export type BlockContent<Layouts extends readonly TypedLayout[]> = LayoutContent<Layouts[number]>;

/**
 * Each layout's starting content, by the layout's id, written as a plain value.
 * A value, not a function: TypeScript checks a value against its layout's schema
 * type (a choice's words included) without an annotation, which it cannot do for
 * a function's result while it is still working out the layouts' types.
 */
export type DefaultsByLayout<Layouts extends readonly TypedLayout[]> = {
  readonly [Layout in Layouts[number] as Layout["id"]]: z.input<Layout["schema"]>;
};

/** What the structured-data hook is given besides a section's content. */
export interface StructuredDataContext {
  readonly site: Site;
  readonly page: Page;
}

/**
 * A structured-data object (JSON-LD, such as a schema.org `FAQPage`): plain JSON
 * only, so it can be written into a page as it is.
 */
export type StructuredData = { readonly [key: string]: JsonValue };
export type JsonValue =
  string | number | boolean | null | readonly JsonValue[] | { readonly [key: string]: JsonValue };

/**
 * A block definition that keeps its layouts' types, as `defineBlock` makes it. It is
 * a `BlockDefinition` (the site model's interface), so `createRegistry` takes it.
 */
export interface TypedBlockDefinition<
  Layouts extends readonly TypedLayout[] = readonly TypedLayout[],
> extends BlockDefinition {
  readonly layouts: Layouts;
  /**
   * The hook for structured data: what this block says about the business to
   * search engines, from one section's content, or `undefined` for nothing. Only
   * blocks that have something to say define it (an FAQ, a menu, a location).
   * `structuredDataFor` collects it for a page from every section that fits and
   * is not hidden; the preview and the exports write each object into the page's
   * head with `structuredDataScript`.
   */
  readonly structuredData?: (
    content: BlockContent<Layouts>,
    context: StructuredDataContext,
  ) => StructuredData | undefined;
}

/** What a block's `definition.ts` gives `defineBlock`. */
export interface BlockSpec<Layouts extends readonly TypedLayout[]> {
  /** "header": lowercase letters, digits and hyphens. */
  type: string;
  /** What the owner sees: "Top of every page". */
  label: string;
  /** What it is for, shown to the AI and to the owner. */
  description: string;
  placement: Placement;
  /** At least one; the first is the one a new section starts with. */
  layouts: Layouts;
  /**
   * The starting content of each layout, as plain data. `defineBlock` keeps a
   * private copy, and the definition's `defaults(layout)` returns a fresh copy of it.
   */
  defaults: NoInfer<DefaultsByLayout<Layouts>>;
  tweaks?: readonly Tweak[];
  /** A service the block needs once downloaded (a form's destination). */
  needs?: { service: string; note: string };
  structuredData?: TypedBlockDefinition<Layouts>["structuredData"];
}

/**
 * A block's sample content, in its `fixtures.ts`: what the tests and the block
 * gallery render. Fixtures may link to the pages of the site model's bakery
 * fixture site (`pg_home`, `pg_menu`, `pg_cakes`, `pg_about`, `pg_contact`, and
 * the section `sec_cakesorder`) and show its one picture (`ast_shopfront`), which
 * is the site the tests render them in.
 */
export interface BlockFixtures<Layouts extends readonly TypedLayout[]> {
  /**
   * For every layout, its fullest content: every optional field present and every
   * list with at least one item, so the test of a layout's schema meets every field.
   */
  readonly full: {
    readonly [Layout in Layouts[number] as Layout["id"]]: z.input<Layout["schema"]>;
  };
  /** More content worth rendering: a real business's, the longest words, the edge cases. */
  readonly examples: readonly ({ readonly name: string } & LayoutInput<Layouts[number]>)[];
  /**
   * Optional, by layout: the layout's longest-words samples adjusted, for a field
   * the generated sample cannot fill validly (a text field with a pattern, a rule
   * written with `.refine()`); `checkBlock` names the field. Called for each kind
   * (`LongestWordsKind`; "wide-bare" leaves every optional field out, except a
   * number that `fitNumbers` in testing/longest-words.ts adds because a failing
   * rule names it with `path`, which it does only in a group or list item the
   * sample has) with a copy of the generated sample; return
   * content that passes. A guard
   * (`testing/longest-guard.ts`) refuses an adjustment that makes the sample
   * easier to lay out:
   * - Only a value that fails its own schema or a rule that names it with `path`,
   *   and the fields under a failing rule on a group, a list or the whole content,
   *   may change. Everything else comes back exactly as generated: return
   *   `generated` itself for a kind that already passes.
   * - No text may end shorter and no list with fewer items than generated, and an
   *   on/off, a number or a choice under a failing rule keeps its generated value
   *   unless the rule names it. The failing value itself may not be removed. An
   *   optional field under a failing rule may be, and `checkBlock` then finds the
   *   sample not full, in the kinds with optional fields present. A picture's
   *   optional parts (its `assetId` and `wanted`) may not be removed.
   * - Where the generated sample leaves out a field such a rule names, the field
   *   may be added, and so may the optional group it is in (with that group's
   *   other optional fields, or without them). What is added is held to the sample
   *   with every optional field present, not the generated one: every text at
   *   least as long, a list with all its items, each as long, a setting at the
   *   same value unless the rule names it (then any value its schema allows), a
   *   picture with every part, a link to a web address as the generator makes it.
   * The guard counts a text's length as `.max()` does, not how wide its letters
   * are, so build a text the hook rewrites from the generated text's own letters.
   * Give a field with a pattern the `.max()` of the longest value its pattern
   * matches.
   * A refused hook, or one that throws, fails `checkBlock`, and the generated
   * sample is used instead. A hook for a required phone field with a pattern, at
   * the top of the layout and 20 long at most:
   * `(generated) => ({ ...generated, phone: "+44 113 496 0000 000" })`.
   */
  readonly longest?: {
    readonly [Layout in Layouts[number] as Layout["id"]]?: (
      generated: z.input<Layout["schema"]>,
      kind: LongestWordsKind,
    ) => z.input<Layout["schema"]>;
  };
}

/** Which longest-words sample a block's `longest` adjusts (testing/longest-words.ts). */
export interface LongestWordsKind {
  /** "wide", "japanese", "mixed" or "wide-bare". */
  readonly id: string;
  /** The characters its text repeats: "wide" (W and M), "japanese" or "mixed". */
  readonly characters: string;
  /**
   * Every optional field present (true), or every one left out (false), except a
   * number that `fitNumbers` (testing/longest-words.ts) adds because a failing
   * rule names it with `path`, which it does only in a group or list item the
   * sample has.
   */
  readonly optionalFields: boolean;
}

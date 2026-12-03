// The site a build starts from: the brief, a brand, a header and a footer made
// from their blocks' defaults, and an empty home page.

import { newId, type RandomSource } from "../ids";
import { layoutOf, validateSection, type BlockRegistry, type Placement } from "../registry";
import type { Brand } from "./brand";
import type { Brief } from "./brief";
import { faultMessage, inputProblem, parseWith, type Problem } from "./problems";
import { fail, ok, type Result } from "./result";
import { copyPlain } from "./same-value";
import { siteSchema, type Section, type Site } from "./site";

export interface EmptySiteOptions {
  /** The site's name, usually the business name. */
  name: string;
  /** BCP 47, such as "en-GB". */
  language: string;
  brand: Brand;
  registry: BlockRegistry;
  /** Where the new ids' random parts come from. */
  random: RandomSource;
  /** The header block and layout. Default: the first header block in the registry, in its first layout. */
  header?: { block: string; layout?: string };
  /** The footer block and layout. Default: the first footer block in the registry, in its first layout. */
  footer?: { block: string; layout?: string };
  /** The home page's name. Default: "Home". */
  homeTitle?: string;
}

export type EmptySiteErrorCode =
  /** The registry has no block for the header or footer, or not the one asked for. */
  | "no-block"
  /** The block asked for has no such layout. */
  | "no-layout"
  /** The block's default properties fail its own layout's schema. */
  | "invalid-section"
  /** The brand names a font the registry does not offer. */
  | "unknown-font"
  /** The result is not a valid site (a name too long, a language not recognised…). */
  | "invalid-site";

export interface EmptySiteError {
  code: EmptySiteErrorCode;
  message: string;
  problems: Problem[];
}

const placeWords: Record<Exclude<Placement, "page">, string> = {
  header: "the top of every page",
  footer: "the bottom of every page",
};

/**
 * A new site with exactly one page, the home page (slug ""), which has no
 * sections; a header and a footer section in their blocks' default properties; no
 * pictures and no unconfirmed facts. Every id comes from `options.random`. The
 * brand's fonts must be ones the registry offers (checked once the brand is known
 * to be a brand). Everything given is read once, into a private copy, and the copy
 * is what is checked and returned: the site shares no object with `brief`,
 * `options.brand` or what a block's `defaults()` returned. Never throws.
 */
export function createEmptySite(
  brief: Brief,
  options: EmptySiteOptions,
): Result<Site, EmptySiteError> {
  // Nothing the caller passes in (a getter in the brief or brand, a block's
  // defaults, the registry) may throw out of here.
  try {
    return buildEmptySite(brief, options);
  } catch {
    const message = faultMessage("site", "save");
    return fail({
      code: "invalid-site",
      message,
      problems: [{ code: "reading-failed", path: [], message }],
    });
  }
}

function buildEmptySite(brief: Brief, options: EmptySiteOptions): Result<Site, EmptySiteError> {
  const { registry, random } = options;
  const taken = new Set<string>();
  const id = <K extends Parameters<typeof newId>[0]>(kind: K) => {
    const made = newId(kind, random, taken);
    taken.add(made);
    return made;
  };

  const sharedSection = (
    place: Exclude<Placement, "page">,
    choice: { block: string; layout?: string } | undefined,
  ): Result<Section, EmptySiteError> => {
    const definition = choice
      ? registry.get(choice.block)
      : registry.list().find((candidate) => candidate.placement === place);
    if (!definition || definition.placement !== place) {
      return fail({
        code: "no-block",
        message: `There's no section available for ${placeWords[place]}, so the site can't be started yet. Reload the page and try again.`,
        problems: [],
      });
    }
    const layout = choice?.layout ? layoutOf(definition, choice.layout) : definition.layouts[0];
    if (!layout) {
      return fail({
        code: "no-layout",
        message: `“${definition.label}” doesn't have that layout, so the site can't be started yet. Reload the page and try again.`,
        problems: [],
      });
    }
    const notFilledIn = (problems: Problem[]): Result<Section, EmptySiteError> =>
      fail({
        code: "invalid-section",
        message: `The section for ${placeWords[place]} isn't filled in correctly, so the site can't be started yet. Reload the page and try again.`,
        problems,
      });
    // What defaults() returned is copied once, here, and only the copy is used:
    // the section that is checked is the section that goes into the site.
    const props = copyPlain(definition.defaults(layout.id));
    if (!props.ok) return notFilledIn([inputProblem(layout.schema, props.error, "section")]);
    const section = validateSection(
      { id: id("section"), block: definition.type, layout: layout.id, props: props.value },
      registry,
      { placement: place },
    );
    return section.ok ? section : notFilledIn(section.error.problems);
  };

  const header = sharedSection("header", options.header);
  if (!header.ok) return header;
  const footer = sharedSection("footer", options.footer);
  if (!footer.ok) return footer;

  const candidate = {
    schemaVersion: 1,
    id: id("site"),
    name: options.name,
    language: options.language,
    brief,
    brand: options.brand,
    shared: { header: header.value, footer: footer.value },
    pages: [
      {
        id: id("page"),
        slug: "",
        title: options.homeTitle ?? "Home",
        description: "",
        sections: [],
      },
    ],
    assets: {},
    unconfirmed: [],
  };
  const invalid = (problems: Problem[]): Result<Site, EmptySiteError> =>
    fail({
      code: "invalid-site",
      message: problems[0]?.message ?? "The site can't be started. Try again.",
      problems,
    });
  // The candidate is copied first, and the copy is what is checked and returned:
  // the brief and the brand are read once, so a value that reads differently the
  // next time cannot reach the site, and the site shares no object with the brief,
  // the brand or what a block's defaults() returned.
  const copy = copyPlain(candidate);
  if (!copy.ok) return invalid([inputProblem(siteSchema, copy.error, "site")]);
  const parsed = parseWith(siteSchema, copy.value, "site");
  if (!parsed.ok) return invalid(parsed.error);
  const site = parsed.value;

  // Checked on the validated brand: a brand with no fonts at all has already had
  // its ordinary problem above.
  const fonts = new Set(registry.fonts().map((font) => font.id));
  for (const [role, words] of [
    ["heading", "headings"],
    ["body", "text"],
  ] as const) {
    if (!fonts.has(site.brand.type[role])) {
      return fail({
        code: "unknown-font",
        message: `The font chosen for ${words} isn't available. Choose another font.`,
        problems: [],
      });
    }
  }
  return ok(site);
}

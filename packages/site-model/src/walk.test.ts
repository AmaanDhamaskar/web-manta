// The schema-directed walker: every link, picture, bare address and piece of
// formatted text in a section's content, with its path, at every depth the
// allow-list permits, and nothing from a value that is left out.

import { describe, expect, it } from "vitest";
import * as z from "zod";

import {
  bakerySite,
  makeBakerySite,
  makeMinimalSite,
  minimalSite,
  testBlocks,
  testFonts,
  testRegistry,
} from "./fixtures";
import { freezeDeep } from "./ops/test-support";
import {
  createRegistry,
  validateSection,
  type BlockDefinition,
  type BlockRegistry,
} from "./registry";
import { emailAddressSchema, webAddressSchema } from "./schema/addresses";
import { choice, field } from "./schema/labels";
import type { Section } from "./schema/site";
import { imageSchema, linkSchema, richTextSchema } from "./schema/values";
import { walkSection, walkSite, type Found } from "./walk";

const json = <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T;

/** A found value in short: its kind, path, label and what it holds. */
const brief = (found: Found): unknown[] => {
  switch (found.kind) {
    case "link":
      return ["link", found.path, found.label, found.link];
    case "picture":
      return ["picture", found.path, found.label, found.picture];
    case "richText":
      return ["richText", found.path, found.label, found.text];
    default:
      return [found.kind, found.path, found.label, found.address];
  }
};

const page = (pageId: string, label: string) => ({ label, to: { kind: "page", pageId } });

describe("walkSite on the fixture sites", () => {
  it("finds every link, picture, address and formatted text in the bakery, with its path", () => {
    const walked = walkSite(bakerySite, testRegistry);
    if (!walked.ok) throw new Error("The bakery could not be walked");
    const found = Object.fromEntries(
      walked.value.map((entry) => [
        entry.sectionId,
        entry.found.ok ? entry.found.value.map(brief) : entry.found.error,
      ]),
    );
    const showcase = (id: string) =>
      bakerySite.pages.flatMap((p) => p.sections).find((s) => s.id === id) as Section;
    const props = (id: string) => showcase(id).props as Record<string, unknown>;
    const content = (id: string, withAction = true) => [
      ["richText", ["body"], "Text", props(id).body],
      ["picture", ["picture"], "Picture", props(id).picture],
      ...(withAction ? [["link", ["action"], "Button", props(id).action]] : []),
    ];
    expect(found).toEqual({
      sec_header: [
        ["link", ["menu", 0], "Menu link", page("pg_home", "Home")],
        ["link", ["menu", 1], "Menu link", page("pg_menu", "Menu")],
        ["link", ["menu", 2], "Menu link", page("pg_cakes", "Cake orders")],
        ["link", ["menu", 3], "Menu link", page("pg_about", "About us")],
        ["link", ["menu", 4], "Menu link", page("pg_contact", "Find us")],
      ],
      sec_footer: [
        [
          "richText",
          ["note"],
          "Footer note",
          "**Kirkstall Crumb**, 12 Abbey Road, Leeds. Open Tuesday to Sunday. [Call us](tel:01134960000) or [book a tasting](https://example.com/book).",
        ],
        [
          "link",
          ["contact"],
          "Contact link",
          { label: "Call 0113 496 0000", to: { kind: "phone", number: "0113 496 0000" } },
        ],
        ["emailAddress", ["messagesTo"], "Email for messages", "orders@example.com"],
        ["webAddress", ["bookingPage"], "Booking page", "https://example.com/book"],
      ],
      sec_homehero: content("sec_homehero"),
      sec_homebaked: content("sec_homebaked"),
      // No button: an optional value that is left out is not reported.
      sec_homexmas: content("sec_homexmas", false),
      sec_menubread: content("sec_menubread"),
      sec_cakesorder: content("sec_cakesorder"),
      sec_aboutstory: content("sec_aboutstory"),
      sec_contactvisit: content("sec_contactvisit"),
    });
    // Every kind of link the bakery holds is reported with its kind.
    const kinds = walked.value.flatMap((entry) =>
      entry.found.ok
        ? entry.found.value.flatMap((item) => (item.kind === "link" ? [item.link.to.kind] : []))
        : [],
    );
    expect(new Set(kinds)).toEqual(new Set(["page", "section", "url", "phone", "email"]));
    expect(walked.value.map((entry) => [entry.place, entry.path])).toEqual([
      ["header", ["shared", "header"]],
      ["footer", ["shared", "footer"]],
      ["pg_home", ["pages", 0, "sections", 0]],
      ["pg_home", ["pages", 0, "sections", 1]],
      ["pg_home", ["pages", 0, "sections", 2]],
      ["pg_menu", ["pages", 1, "sections", 0]],
      ["pg_cakes", ["pages", 2, "sections", 0]],
      ["pg_about", ["pages", 3, "sections", 0]],
      ["pg_contact", ["pages", 4, "sections", 0]],
    ]);
  });

  it("finds what is in the minimal site, and nothing for its left-out link", () => {
    const walked = walkSite(minimalSite, testRegistry);
    if (!walked.ok) throw new Error("The minimal site could not be walked");
    expect(
      walked.value.map((entry) => (entry.found.ok ? entry.found.value.map(brief) : [])),
    ).toEqual([
      [],
      [
        ["richText", ["note"], "Footer note", "Piano lessons in Leeds."],
        ["emailAddress", ["messagesTo"], "Email for messages", "lessons@example.com"],
        ["webAddress", ["bookingPage"], "Booking page", "https://example.com/lessons"],
      ],
      [
        ["richText", ["body"], "Text", ""],
        ["picture", ["picture"], "Picture", { alt: "", decorative: true }],
      ],
    ]);
  });

  it("returns the problems of a value that is not shaped like a site", () => {
    const site = { ...makeMinimalSite(), name: "" };
    const walked = walkSite(site, testRegistry);
    expect(walked.ok).toBe(false);
    if (!walked.ok) expect(walked.error[0]?.path).toEqual(["name"]);
  });

  it("reports a section that does not fit its block or place, and still walks the rest", () => {
    const site = makeBakerySite();
    site.shared.header = { ...site.shared.header, block: "test-showcase", layout: "split" };
    const first = site.pages[0]?.sections[0] as Section;
    (site.pages[0] as { sections: Section[] }).sections[0] = { ...first, block: "test-gone" };
    const walked = walkSite(site, testRegistry);
    if (!walked.ok) throw new Error("not walked");
    const codes = walked.value.map((entry) => (entry.found.ok ? "ok" : entry.found.error.code));
    expect(codes).toEqual([
      "wrong-placement",
      "ok",
      "unknown-block",
      "ok",
      "ok",
      "ok",
      "ok",
      "ok",
      "ok",
    ]);
  });
});

// A block that uses links, pictures, addresses and formatted text at every depth
// the allow-list permits: in list entries, in a list inside an entry, in an
// optional group inside an entry, and as a list of links.
const deepSchema = z.strictObject({
  title: field(z.string().max(40), { label: "Title", help: "The title." }),
  groups: field(
    z
      .array(
        field(
          z.strictObject({
            name: field(z.string().max(40), { label: "Group name", help: "The name." }),
            count: field(z.number().max(10), { label: "Count", help: "How many." }),
            size: choice({ small: "Small", large: "Large" }, { label: "Size", help: "The size." }),
            open: field(z.boolean(), { label: "Open", help: "Whether open." }),
            links: field(
              z
                .array(
                  field(linkSchema, {
                    label: "Group link",
                    help: "A link.",
                    start: { label: "Call", to: { kind: "phone", number: "0113 496 0000" } },
                  }),
                )
                .max(4),
              { label: "Group links", help: "Links." },
            ),
            extra: field(
              z.strictObject({
                photo: field(imageSchema, { label: "Group photo", help: "A photo." }),
                site: field(webAddressSchema, {
                  label: "Group web address",
                  help: "An address.",
                  start: "https://example.com",
                }).exactOptional(),
                note: field(richTextSchema.max(200), { label: "Group note", help: "A note." }),
              }),
              { label: "Extra", help: "More.", start: { photo: { alt: "" }, note: "" } },
            ).exactOptional(),
            rows: field(
              z
                .array(
                  field(
                    z
                      .array(
                        field(emailAddressSchema, {
                          label: "Row email",
                          help: "An email address.",
                          start: "hello@example.com",
                        }),
                      )
                      .max(3),
                    { label: "Row", help: "A row.", start: [] as string[] },
                  ),
                )
                .max(3),
              { label: "Rows", help: "Rows of addresses." },
            ),
          }),
          {
            label: "Group",
            help: "A group.",
            start: {
              name: "New",
              count: 0,
              size: "small",
              open: false,
              links: [],
              rows: [],
            } as never,
          },
        ),
      )
      .max(4),
    { label: "Groups", help: "Groups." },
  ),
});

const deepBlock: BlockDefinition = {
  type: "test-deep",
  label: "Test deep",
  description: "Test double with shared values at every depth.",
  placement: "page",
  layouts: [{ id: "plain", label: "Test plain", schema: deepSchema }],
  defaults: () => ({ title: "Deep", groups: [] }),
  tweaks: [],
};

const deepRegistry = createRegistry({ blocks: [...testBlocks, deepBlock], fonts: testFonts });

const deepProps = {
  title: "Deep",
  groups: [
    {
      name: "First",
      count: 1,
      size: "large",
      open: true,
      links: [
        page("pg_home", "Home"),
        { label: "Web", to: { kind: "url", href: "https://example.com/a" } },
      ],
      extra: {
        photo: { assetId: "ast_shopfront", alt: "The shop" },
        site: "https://example.com/b",
        note: "Some *words* and [a link](https://example.com/c).",
      },
      rows: [["one@example.com"], ["two@example.com", "three@example.com"]],
    },
    // Left out: the optional group, and in it the optional address.
    { name: "Second", count: 2, size: "small", open: false, links: [], rows: [[]] },
    {
      name: "Third",
      count: 3,
      size: "small",
      open: false,
      links: [{ label: "Mail", to: { kind: "email", address: "x@example.com" } }],
      extra: { photo: { alt: "" }, note: "" },
      rows: [],
    },
  ],
};

const deepSection = (props: unknown = deepProps): Section =>
  ({ id: "sec_deep", block: "test-deep", layout: "plain", props }) as Section;

describe("walkSection at every depth", () => {
  it("finds every shared value in list entries, lists inside entries and optional groups, and nothing that is left out", () => {
    const walked = walkSection(freezeDeep(deepSection()), deepRegistry);
    if (!walked.ok) throw new Error(walked.error.message);
    expect(walked.value.map(brief)).toEqual([
      ["link", ["groups", 0, "links", 0], "Group link", page("pg_home", "Home")],
      ["link", ["groups", 0, "links", 1], "Group link", deepProps.groups[0]?.links[1]],
      [
        "picture",
        ["groups", 0, "extra", "photo"],
        "Group photo",
        { assetId: "ast_shopfront", alt: "The shop" },
      ],
      ["webAddress", ["groups", 0, "extra", "site"], "Group web address", "https://example.com/b"],
      [
        "richText",
        ["groups", 0, "extra", "note"],
        "Group note",
        "Some *words* and [a link](https://example.com/c).",
      ],
      ["emailAddress", ["groups", 0, "rows", 0, 0], "Row email", "one@example.com"],
      ["emailAddress", ["groups", 0, "rows", 1, 0], "Row email", "two@example.com"],
      ["emailAddress", ["groups", 0, "rows", 1, 1], "Row email", "three@example.com"],
      [
        "link",
        ["groups", 2, "links", 0],
        "Group link",
        { label: "Mail", to: { kind: "email", address: "x@example.com" } },
      ],
      ["picture", ["groups", 2, "extra", "photo"], "Group photo", { alt: "" }],
      ["richText", ["groups", 2, "extra", "note"], "Group note", ""],
    ]);
  });

  it("finds the same on every walk: nothing depends on a clock, a random source or an earlier walk", () => {
    const first = walkSection(deepSection(), deepRegistry);
    const second = walkSection(deepSection(), deepRegistry);
    expect(second).toStrictEqual(first);
  });

  it("hands out values that belong to the caller, never the section's own objects", () => {
    const section = deepSection(json(deepProps));
    const walked = walkSection(section, deepRegistry);
    if (!walked.ok) throw new Error(walked.error.message);
    const link = walked.value[0];
    if (link?.kind !== "link") throw new Error("No link");
    (link.link as { label: string }).label = "Changed";
    expect(section).toStrictEqual(deepSection());
    expect(walkSection(section, deepRegistry)).toStrictEqual(
      walkSection(deepSection(), deepRegistry),
    );
  });

  it("gives validateSection's error, and nothing found, for a section that does not fit", () => {
    expect(walkSection({ ...deepSection(), block: "test-gone" }, deepRegistry)).toMatchObject({
      ok: false,
      error: { code: "unknown-block" },
    });
    expect(walkSection({ ...deepSection(), layout: "wide" }, deepRegistry)).toMatchObject({
      ok: false,
      error: { code: "unknown-layout" },
    });
    expect(walkSection(deepSection({ ...deepProps, title: 5 }), deepRegistry)).toMatchObject({
      ok: false,
      error: { code: "invalid-props", path: ["title"] },
    });
    expect(walkSection(deepSection(), deepRegistry, { placement: "header" })).toMatchObject({
      ok: false,
      error: { code: "wrong-placement" },
    });
    expect(walkSection({ id: "sec_x" }, deepRegistry)).toMatchObject({
      ok: false,
      error: { code: "invalid-section" },
    });
  });
});

describe("the walker on input that throws or is not plain data", () => {
  const throwingGetter = () => {
    const props = json(deepProps) as Record<string, unknown>;
    Object.defineProperty(props, "title", {
      enumerable: true,
      get() {
        throw new Error("read");
      },
    });
    return deepSection(props);
  };
  const revoked = () => {
    const { proxy, revoke } = Proxy.revocable({}, {});
    revoke();
    return proxy;
  };
  const throwingRegistry: BlockRegistry = {
    get() {
      throw new Error("get");
    },
    list: () => [],
    fonts: () => [],
  };
  const throwingBlock: BlockRegistry = {
    get: () => ({
      ...deepBlock,
      get layouts(): never {
        throw new Error("layouts");
      },
    }),
    list: () => [],
    fonts: () => [],
  };

  it.each([
    ["a getter that throws", () => throwingGetter(), deepRegistry],
    ["a revoked proxy", () => revoked(), deepRegistry],
    ["a registry whose get throws", () => deepSection(), throwingRegistry],
    ["a block whose layouts throw", () => deepSection(), throwingBlock],
  ])("walkSection gives reading-failed for %s, and never throws", (_name, make, registry) => {
    const walked = walkSection(make(), registry);
    expect(walked).toMatchObject({ ok: false, error: { code: "reading-failed" } });
  });

  it("walkSection refuses what is not plain data, as validateSection does", () => {
    const section = deepSection({ ...deepProps, groups: new Map() });
    const walked = walkSection(section, deepRegistry);
    expect(walked.ok).toBe(false);
    expect(walked).toStrictEqual(validateSection(section, deepRegistry));
  });

  it("walkSite gives a fault problem for a site that throws, and never throws", () => {
    const site = makeBakerySite() as unknown as Record<string, unknown>;
    Object.defineProperty(site, "pages", {
      enumerable: true,
      get() {
        throw new Error("read");
      },
    });
    for (const value of [site, revoked()]) {
      const walked = walkSite(value, testRegistry);
      expect(walked).toMatchObject({ ok: false, error: [{ code: "reading-failed" }] });
    }
  });

  it("walkSite gives each section reading-failed for a registry that throws", () => {
    const walked = walkSite(bakerySite, throwingRegistry);
    if (!walked.ok) throw new Error("not walked");
    expect(
      walked.value.every((entry) => !entry.found.ok && entry.found.error.code === "reading-failed"),
    ).toBe(true);
  });
});

// The site invariants: each one broken on its own, with a message a first-time
// site owner could act on; the fixture sites whole; every site the operations make
// whole, except where an operation leaves an invariant to the check; the check
// limited to what changed giving exactly what the full check gives; and nothing
// that throws, changes its input or reads a clock or a random source.

import { afterEach, describe, expect, it, vi } from "vitest";

import { aaThresholds, contrastRatio, passesAA } from "./color";
import { bakerySite, makeBakerySite, makeMinimalSite, minimalSite, testRegistry } from "./fixtures";
import { newId, seededRandom } from "./ids";
import {
  checkInvariants,
  maxInvariantProblems,
  ordinal,
  type InvariantProblem,
} from "./invariants";
import { applyOp } from "./ops/apply";
import type { Actor, OpType } from "./ops/schema";
import { allSections, applyAll, freezeDeep, plainSentenceProblems } from "./ops/test-support";
import type { BlockRegistry } from "./registry";
import type { Asset } from "./schema/asset";
import type { Page, Section, Site } from "./schema/site";
import { sameValue } from "./schema/same-value";
import { isWithinScope, type Scope } from "./scope";
import { walkSection, walkSite } from "./walk";

/** Checks `site`, and that every message is a sentence a first-time owner could act on. */
function check(site: unknown, registry: BlockRegistry = testRegistry): InvariantProblem[] {
  const problems = checkInvariants(site, registry);
  for (const found of problems) {
    expect(plainSentenceProblems(found.message), found.message).toEqual([]);
    expect(found.places.length).toBeGreaterThan(0);
    expect({ path: found.path, node: found.node, field: found.field }).toEqual({
      path: found.places[0]?.path,
      node: found.places[0]?.node,
      field: found.places[0]?.field,
    });
  }
  return problems;
}

const json = <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T;

const codes = (problems: readonly InvariantProblem[]) => problems.map((found) => found.code);

const applied = (site: Site, ops: readonly unknown[]): Site => {
  const result = applyAll(site, ops, testRegistry);
  if (!result.ok) throw new Error(result.error.message);
  return result.value;
};

const pageOf = (site: Site, index: number): Page => site.pages[index] as Page;
const sectionAt = (site: Site, pageIndex: number, index: number): Section =>
  pageOf(site, pageIndex).sections[index] as Section;
const setSection = (site: Site, pageIndex: number, index: number, section: Section): void => {
  (pageOf(site, pageIndex) as { sections: Section[] }).sections[index] = section;
};
const propsOf = (section: Section) => section.props as Record<string, unknown>;

const showcase = (id: string, props: Record<string, unknown> = {}): Section =>
  ({
    id,
    block: "test-showcase",
    layout: "split",
    props: {
      heading: "A heading",
      body: "",
      picture: { alt: "" },
      style: { spacing: "normal", highlight: false },
      side: "left",
      ...props,
    },
  }) as Section;

describe("whole sites", () => {
  it("finds nothing wrong with the fixture sites, frozen or not", () => {
    expect(check(makeBakerySite())).toEqual([]);
    expect(check(makeMinimalSite())).toEqual([]);
    expect(check(bakerySite)).toEqual([]);
    expect(check(minimalSite)).toEqual([]);
  });

  it("never changes the site it checks, and gives the same answer every time", () => {
    const site = makeBakerySite();
    site.pages.pop();
    const before = json(site);
    const first = check(site);
    expect(site).toStrictEqual(before);
    expect(check(site)).toStrictEqual(first);
    expect(check(freezeDeep(site))).toStrictEqual(first);
  });
});

describe("ids are unique across the site", () => {
  it("reports two sections with one id, naming both", () => {
    const site = makeBakerySite();
    setSection(site, 3, 0, { ...sectionAt(site, 3, 0), id: "sec_contactvisit" } as Section);
    const problems = check(site);
    expect(problems).toEqual([
      {
        code: "id-taken",
        message:
          "The “Test showcase” section on the page “About us” and the “Test showcase” section on the page “Find us” are marked as the same thing inside the builder, so it can't tell them apart. Remove one of them and add it again.",
        path: ["pages", 3, "sections", 0],
        node: { kind: "section", id: "sec_contactvisit" },
        places: [
          { path: ["pages", 3, "sections", 0], node: { kind: "section", id: "sec_contactvisit" } },
          { path: ["pages", 4, "sections", 0], node: { kind: "section", id: "sec_contactvisit" } },
        ],
      },
    ]);
  });

  it("reports a section of a page with the shared header's id", () => {
    const site = makeBakerySite();
    setSection(site, 3, 0, { ...sectionAt(site, 3, 0), id: "sec_header" } as Section);
    propsOf(sectionAt(site, 4, 0)).action = {
      label: "Story",
      to: { kind: "section", sectionId: "sec_header" },
    };
    const [found, link] = check(site);
    expect(found?.code).toBe("id-taken");
    // A link to that id leads to the shared header, whatever else has the id.
    expect(link?.code).toBe("link-to-shared");
    expect(found?.message).toMatch(
      /^The section at the top of every page and the “Test showcase” section on the page “About us” are marked/u,
    );
  });

  it("reports two pages with one id", () => {
    const site = makeBakerySite();
    site.pages.push({ ...pageOf(site, 3), slug: "about-again", sections: [showcase("sec_again")] });
    const problems = check(site);
    expect(codes(problems)).toEqual(["id-taken"]);
    expect(problems[0]?.message).toMatch(
      /^The page “About us” and the page “About us” are marked/u,
    );
    expect(problems[0]?.places.map((at) => at.path)).toEqual([
      ["pages", 3],
      ["pages", 5],
    ]);
  });

  it("reports two details to check with one id", () => {
    const site = makeBakerySite();
    site.unconfirmed.push({
      ...site.unconfirmed[0],
      path: ["items", 1, "price"],
    } as Site["unconfirmed"][number]);
    // A price that is there to be flagged.
    propsOf(sectionAt(site, 1, 0)).items = [
      { title: "Sourdough loaf", detail: "", price: 4.5, tags: [] },
      { title: "Croissant", detail: "", price: 2.2, tags: [] },
    ];
    const problems = check(site);
    expect(codes(problems)).toEqual(["id-taken"]);
    expect(problems[0]?.places).toEqual([
      { path: ["unconfirmed", 0], node: { kind: "fact", id: "fact_loafprice" } },
      { path: ["unconfirmed", 1], node: { kind: "fact", id: "fact_loafprice" } },
    ]);
    expect(problems[0]?.message).toMatch(
      /^The detail to check “The brief didn't give prices, so the AI suggested a usual…”/u,
    );
  });

  it("cannot meet an id of one kind used for another: each kind's prefix is checked when the site is read", () => {
    const site = makeBakerySite() as unknown as { pages: { id: string }[] };
    (site.pages[3] as { id: string }).id = "sec_aboutstory";
    expect(codes(check(site))).toEqual(["invalid-site"]);
  });
});

describe("addresses and the home page", () => {
  it("reports two pages with one address", () => {
    const site = makeBakerySite();
    (pageOf(site, 3) as { slug: string }).slug = "menu";
    expect(check(site)).toEqual([
      {
        code: "slug-taken",
        message:
          "The pages “Menu” and “About us” have the same address. Give each of them an address of its own.",
        path: ["pages", 1, "slug"],
        node: { kind: "page", id: "pg_menu" },
        places: [
          { path: ["pages", 1, "slug"], node: { kind: "page", id: "pg_menu" } },
          { path: ["pages", 3, "slug"], node: { kind: "page", id: "pg_about" } },
        ],
      },
    ]);
  });

  it("reports more than one home page", () => {
    const site = makeBakerySite();
    (pageOf(site, 3) as { slug: string }).slug = "";
    const problems = check(site);
    expect(codes(problems)).toEqual(["several-home-pages"]);
    expect(problems[0]?.message).toBe(
      "The pages “Home” and “About us” are both set as the home page, because neither has an address. Give one of them an address.",
    );
  });

  it("says all of them, for more than two home pages", () => {
    const site = makeBakerySite();
    (pageOf(site, 3) as { slug: string }).slug = "";
    (pageOf(site, 4) as { slug: string }).slug = "";
    expect(check(site)[0]?.message).toBe(
      "The pages “Home”, “About us” and “Find us” are all set as the home page, because none of them has an address. Give each of them but one an address.",
    );
  });

  it("reports no home page", () => {
    const site = applied(makeBakerySite(), [
      { type: "updatePage", pageId: "pg_home", patch: { slug: "home" } },
    ]);
    expect(check(site)).toEqual([
      {
        code: "no-home-page",
        message:
          "No page is set as the home page, the one people see first. Remove the address of the page that should be the home page.",
        path: ["pages"],
        places: [{ path: ["pages"] }],
      },
    ]);
  });
});

describe("fonts", () => {
  it("reports each font the registry does not offer", () => {
    const site = applied(makeBakerySite(), [
      { type: "setBrand", patch: { type: { heading: "comic-sans", body: "papyrus" } } },
    ]);
    expect(check(site)).toEqual([
      {
        code: "unknown-font",
        message:
          "“Heading font” is set to a font the builder doesn't offer. Choose another font for headings.",
        path: ["brand", "type", "heading"],
        places: [{ path: ["brand", "type", "heading"] }],
        missing: { kind: "font", id: "comic-sans" },
      },
      {
        code: "unknown-font",
        message:
          "“Text font” is set to a font the builder doesn't offer. Choose another font for your text.",
        path: ["brand", "type", "body"],
        places: [{ path: ["brand", "type", "body"] }],
        missing: { kind: "font", id: "papyrus" },
      },
    ]);
  });
});

describe("every section fits its block, layout and place", () => {
  it("reports a block the registry does not have", () => {
    const site = makeBakerySite();
    setSection(site, 3, 0, { ...sectionAt(site, 3, 0), block: "test-gone" });
    expect(check(site)).toEqual([
      {
        code: "unknown-block",
        message:
          "The first section on the page “About us” has a problem. This kind of section isn't available. Choose another kind of section.",
        path: ["pages", 3, "sections", 0],
        node: { kind: "section", id: "sec_aboutstory" },
        places: [
          { path: ["pages", 3, "sections", 0], node: { kind: "section", id: "sec_aboutstory" } },
        ],
      },
    ]);
  });

  it("reports a layout the block does not have", () => {
    const site = makeBakerySite();
    setSection(site, 3, 0, { ...sectionAt(site, 3, 0), layout: "wide" });
    const problems = check(site);
    expect(codes(problems)).toEqual(["unknown-layout"]);
    expect(problems[0]?.message).toBe(
      "The “Test showcase” section on the page “About us” has a problem. “Test showcase” doesn't have that layout. Choose one of its layouts.",
    );
  });

  it("reports content its layout refuses, with the field's path, and every problem in it", () => {
    const site = makeBakerySite();
    const section = sectionAt(site, 0, 1);
    setSection(site, 0, 1, {
      ...section,
      props: { ...propsOf(section), heading: "", body: 5 },
    });
    const problems = check(site);
    expect(codes(problems)).toEqual(["invalid-props", "invalid-props"]);
    expect(problems[0]).toMatchObject({
      path: ["pages", 0, "sections", 1, "props", "heading"],
      field: ["heading"],
      node: { kind: "section", id: "sec_homebaked" },
      message:
        "The second “Test showcase” section on the page “Home” has a problem. “Heading” is empty. Write something in it.",
    });
    expect(problems[1]?.field).toEqual(["body"]);
  });

  it("reports a section in a place its block isn't made for: the header slot, the footer slot and a page", () => {
    const header = makeBakerySite();
    header.shared.header = showcase("sec_header");
    expect(check(header)).toEqual([
      {
        code: "wrong-placement",
        message:
          "The section at the top of every page has a problem. “Test showcase” can't go at the top of every page. Choose a section made for that place.",
        path: ["shared", "header"],
        node: { kind: "section", id: "sec_header" },
        places: [{ path: ["shared", "header"], node: { kind: "section", id: "sec_header" } }],
      },
    ]);
    const footer = makeBakerySite();
    footer.shared.footer = { ...footer.shared.header, id: "sec_footer" } as Section;
    expect(codes(check(footer))).toEqual(["wrong-placement"]);
    expect(check(footer)[0]?.message).toMatch(
      /^The section at the bottom of every page has a problem/u,
    );
    const onPage = makeBakerySite();
    setSection(onPage, 3, 0, { ...onPage.shared.footer, id: "sec_aboutstory" } as Section);
    expect(codes(check(onPage))).toEqual(["wrong-placement"]);
    expect(check(onPage)[0]?.message).toMatch(/can't go on a page/u);
  });
});

describe("every link leads to a page or a section the site has", () => {
  it("reports the links to a page that is gone, naming where each one is", () => {
    const site = applied(makeBakerySite(), [{ type: "removePage", pageId: "pg_cakes" }]);
    expect(check(site)).toEqual([
      {
        code: "broken-link",
        message:
          "These links lead to a page that isn't in your site any more: the link “Cake orders” in the section at the top of every page and the link “Order a cake” in the first “Test showcase” section on the page “Home”. Choose another page for each of them, or remove them.",
        path: ["shared", "header", "props", "menu", 2],
        node: { kind: "section", id: "sec_header" },
        field: ["menu", 2],
        places: [
          {
            path: ["shared", "header", "props", "menu", 2],
            node: { kind: "section", id: "sec_header" },
            field: ["menu", 2],
          },
          {
            path: ["pages", 0, "sections", 0, "props", "action"],
            node: { kind: "section", id: "sec_homehero" },
            field: ["action"],
          },
        ],
        missing: { kind: "page", id: "pg_cakes" },
      },
      // The section on that page was linked to as well.
      {
        code: "broken-link",
        message:
          "The link “Order a cake” in the “Test showcase” section on the page “Menu” leads to a section that isn't in your site any more. Choose another page or section for it, or remove the link.",
        path: ["pages", 1, "sections", 0, "props", "action"],
        node: { kind: "section", id: "sec_menubread" },
        field: ["action"],
        places: [
          {
            path: ["pages", 1, "sections", 0, "props", "action"],
            node: { kind: "section", id: "sec_menubread" },
            field: ["action"],
          },
        ],
        missing: { kind: "section", id: "sec_cakesorder" },
      },
    ]);
  });

  it("reports a link to a section that is gone", () => {
    const site = applied(makeBakerySite(), [
      { type: "removeSection", sectionId: "sec_cakesorder" },
    ]);
    expect(codes(check(site))).toEqual(["broken-link"]);
    expect(check(site)[0]?.missing).toEqual({ kind: "section", id: "sec_cakesorder" });
  });

  it("names five links and says how many more there are", () => {
    const site = makeBakerySite();
    propsOf(site.shared.header).menu = Array.from({ length: 8 }, (_, index) => ({
      label: `Link ${index + 1}`,
      to: { kind: "page", pageId: "pg_gone" },
    }));
    const problems = check(site);
    expect(codes(problems)).toEqual(["broken-link"]);
    expect(problems[0]?.places).toHaveLength(8);
    expect(problems[0]?.message).toBe(
      "These links lead to a page that isn't in your site any more: the link “Link 1” in the section at the top of every page, the link “Link 2” in the section at the top of every page, the link “Link 3” in the section at the top of every page, the link “Link 4” in the section at the top of every page, the link “Link 5” in the section at the top of every page and 3 more. Choose another page for each of them, or remove them.",
    );
  });

  it("reports a link to the shared header or footer, which no link may lead to", () => {
    const site = makeBakerySite();
    propsOf(sectionAt(site, 3, 0)).action = {
      label: "Contact",
      to: { kind: "section", sectionId: "sec_footer" },
    };
    propsOf(sectionAt(site, 4, 0)).action = {
      label: "Top",
      to: { kind: "section", sectionId: "sec_header" },
    };
    const problems = check(site);
    expect(codes(problems)).toEqual(["link-to-shared", "link-to-shared"]);
    expect(problems[0]).toMatchObject({
      message:
        "The link “Contact” in the “Test showcase” section on the page “About us” leads to the section at the bottom of every page, which a link can't lead to. Choose a page, or a section on a page, for it.",
      field: ["action"],
      missing: { kind: "section", id: "sec_footer" },
    });
    expect(problems[1]?.message).toMatch(/leads to the section at the top of every page/u);
  });
});

describe("every picture's file is among the site's pictures", () => {
  it("reports a picture whose file was removed", () => {
    const site = applied(makeBakerySite(), [{ type: "removeAsset", assetId: "ast_shopfront" }]);
    expect(check(site)).toEqual([
      {
        code: "missing-picture",
        message:
          "“Picture” in the first “Test showcase” section on the page “Home” shows a picture that isn't in your site any more. Choose another picture for it, or take the picture out.",
        path: ["pages", 0, "sections", 0, "props", "picture"],
        node: { kind: "section", id: "sec_homehero" },
        field: ["picture"],
        places: [
          {
            path: ["pages", 0, "sections", 0, "props", "picture"],
            node: { kind: "section", id: "sec_homehero" },
            field: ["picture"],
          },
        ],
        missing: { kind: "asset", id: "ast_shopfront" },
      },
    ]);
  });

  it("names every picture that shows it", () => {
    const site = makeBakerySite();
    propsOf(sectionAt(site, 3, 0)).picture = { assetId: "ast_gone", alt: "A" };
    propsOf(sectionAt(site, 4, 0)).picture = { assetId: "ast_gone", alt: "B" };
    const problems = check(site);
    expect(codes(problems)).toEqual(["missing-picture"]);
    expect(problems[0]?.message).toMatch(
      /^These show a picture that isn't in your site any more: “Picture” in/u,
    );
  });
});

describe("every detail to check is about one value of a section the site has", () => {
  const withFact = (sectionId: string, path: (string | number)[], id = "fact_extra") => {
    const site = makeBakerySite();
    site.unconfirmed.push({
      id,
      sectionId,
      path,
      reason: "A guess about the opening times.",
    } as Site["unconfirmed"][number]);
    return site;
  };

  it("reports a detail about a section that is gone", () => {
    expect(check(withFact("sec_gone", ["heading"]))).toEqual([
      {
        code: "fact-section-missing",
        message:
          "The detail to check “A guess about the opening times” is about a section that isn't in your site any more. Clear it from your details to check.",
        path: ["unconfirmed", 1, "sectionId"],
        node: { kind: "fact", id: "fact_extra" },
        places: [
          { path: ["unconfirmed", 1, "sectionId"], node: { kind: "fact", id: "fact_extra" } },
        ],
      },
    ]);
  });

  it("reports a detail about something no longer in its section", () => {
    const problems = check(withFact("sec_menubread", ["items", 9, "price"]));
    expect(codes(problems)).toEqual(["fact-path-missing"]);
    expect(problems[0]?.message).toBe(
      "The detail to check “A guess about the opening times” is about something in the “Test showcase” section on the page “Menu” that isn't there any more. Clear it from your details to check.",
    );
  });

  it("reports a detail about the whole of a section", () => {
    const problems = check(withFact("sec_header", []));
    expect(codes(problems)).toEqual(["fact-whole-section"]);
    expect(problems[0]?.message).toBe(
      "The detail to check “A guess about the opening times” is about the whole of the section at the top of every page, not one thing in it. Clear it, and mark the one thing to check instead.",
    );
  });

  it("reports two details about the same thing", () => {
    const problems = check(withFact("sec_menubread", ["items", 0, "price"]));
    expect(codes(problems)).toEqual(["fact-repeated"]);
    expect(problems[0]?.message).toBe(
      "The details to check “The brief didn't give prices, so the AI suggested a usual…” and “A guess about the opening times” are about the same thing in the “Test showcase” section on the page “Menu”. Clear all of them but one.",
    );
    expect(problems[0]?.places).toEqual([
      { path: ["unconfirmed", 0], node: { kind: "fact", id: "fact_loafprice" } },
      { path: ["unconfirmed", 1], node: { kind: "fact", id: "fact_extra" } },
    ]);
  });

  it("accepts the same place in another section, and a place inside a flagged value", () => {
    expect(check(withFact("sec_cakesorder", ["items", 0, "title"]))).toEqual([]);
    expect(check(withFact("sec_menubread", ["items", 0]))).toEqual([]);
  });
});

describe("a value that is not a whole site", () => {
  it("returns the problems of a value not shaped like a site, and nothing else", () => {
    const site = { ...makeBakerySite(), name: "" };
    const problems = check(site);
    expect(codes(problems)).toEqual(["invalid-site"]);
    expect(problems[0]).toMatchObject({
      path: ["name"],
      message: "“Site name” is empty. Write something in it.",
    });
  });

  it("reads the site once, into a private copy, and checks only that copy", () => {
    const whole = makeBakerySite();
    const clashing = json(whole.pages);
    (clashing[3] as { slug: string }).slug = "menu";
    let reads = 0;
    const site = Object.defineProperty({ ...whole }, "pages", {
      enumerable: true,
      get() {
        reads += 1;
        // A whole site the first time, two pages with one address after.
        return reads === 1 ? whole.pages : clashing;
      },
    });
    expect(checkInvariants(site, testRegistry)).toEqual([]);
    expect(reads).toBe(1);
  });

  it("lists at most a hundred problems, the last saying how many more there are", () => {
    const site = makeBakerySite();
    for (let index = 0; index < 3; index += 1) {
      site.pages.push({
        id: `pg_more${index}`,
        slug: `more-${index}`,
        title: `More ${index}`,
        description: "",
        sections: Array.from({ length: 40 }, (_, at) => ({
          ...showcase(`sec_m${index}x${at}`),
          block: "test-gone",
        })),
      } as Page);
    }
    const problems = check(site);
    expect(problems).toHaveLength(maxInvariantProblems);
    expect(problems.at(-1)).toEqual({
      code: "more-problems",
      message:
        "There are 21 more problems in your site that aren't listed here. Fix the ones above, then check your site again.",
      path: [],
      places: [{ path: [] }],
    });
  });
});

describe("nothing throws", () => {
  const throwingPages = () => {
    const site = makeBakerySite() as unknown as Record<string, unknown>;
    Object.defineProperty(site, "pages", {
      enumerable: true,
      get() {
        throw new Error("read");
      },
    });
    return site;
  };
  const revoked = () => {
    const { proxy, revoke } = Proxy.revocable({}, {});
    revoke();
    return proxy;
  };
  const fault = [
    {
      code: "fault",
      message:
        "This site couldn't be opened because of a fault in the builder, not anything you did. Nothing was changed. Reload the page to try again.",
      path: [],
      places: [{ path: [] }],
    },
  ];

  it.each([
    ["a getter that throws", throwingPages],
    ["a revoked proxy", revoked],
  ])("gives one fault for a site holding %s", (_name, make) => {
    expect(checkInvariants(make(), testRegistry)).toEqual(fault);
  });

  it("gives one fault for a registry that throws, a since that throws, and a site that throws when trusted", () => {
    const fonts: BlockRegistry = {
      ...testRegistry,
      fonts: () => {
        throw new Error("fonts");
      },
    };
    const get: BlockRegistry = {
      ...testRegistry,
      get: () => {
        throw new Error("get");
      },
    };
    expect(checkInvariants(bakerySite, fonts)).toEqual(fault);
    expect(checkInvariants(bakerySite, get)).toEqual(fault);
    const options = Object.defineProperty({}, "since", {
      get() {
        throw new Error("since");
      },
    }) as { since?: Site };
    expect(checkInvariants(bakerySite, testRegistry, options)).toEqual(fault);
    expect(checkInvariants(throwingPages(), testRegistry, { since: bakerySite })).toEqual(fault);
    expect(checkInvariants(null, testRegistry, { since: bakerySite })).toEqual(fault);
  });
});

describe("the check limited to what changed", () => {
  it("does not read the content of a section a transaction did not change", () => {
    const before = makeBakerySite();
    const unread = (section: Section): Section => ({
      ...section,
      get props(): unknown {
        throw new Error("read");
      },
    });
    setSection(before, 3, 0, unread(sectionAt(before, 3, 0)));
    // The header and footer too: each is compared with its own slot before, never the other.
    before.shared = { header: unread(before.shared.header), footer: unread(before.shared.footer) };
    const after = applied(before, [
      { type: "setProp", sectionId: "sec_menubread", path: ["heading"], value: "Bread" },
      { type: "updatePage", pageId: "pg_menu", patch: { title: "Our bread" } },
    ]);
    expect(checkInvariants(after, testRegistry, { since: before })).toEqual([]);
    // The full check reads every section.
    expect(codes(checkInvariants(after, testRegistry))).toEqual(["fault"]);
  });

  it("looks into unchanged sections for links and pictures when a page, a section or a picture went", () => {
    const before = makeBakerySite();
    for (const ops of [
      [{ type: "removePage", pageId: "pg_cakes" }],
      [{ type: "removeSection", sectionId: "sec_cakesorder" }],
      [{ type: "removeAsset", assetId: "ast_shopfront" }],
    ]) {
      const after = applied(before, ops);
      const full = checkInvariants(after, testRegistry);
      expect(full.length).toBeGreaterThan(0);
      expect(checkInvariants(after, testRegistry, { since: before })).toStrictEqual(full);
    }
  });

  it("checks a changed section's new links, and passes a site that a later change repaired", () => {
    const before = makeBakerySite();
    const broken = applied(before, [
      {
        type: "setProp",
        sectionId: "sec_aboutstory",
        path: ["action"],
        value: { label: "Gone", to: { kind: "page", pageId: "pg_gone" } },
      },
    ]);
    expect(codes(checkInvariants(broken, testRegistry, { since: before }))).toEqual([
      "broken-link",
    ]);
    const repaired = applied(broken, [
      { type: "setProp", sectionId: "sec_aboutstory", path: ["action"], value: null },
    ]);
    expect(checkInvariants(repaired, testRegistry, { since: before })).toEqual([]);
  });

  it("notices a removed page that held no sections, linked from a section that did not change", () => {
    const before = applied(makeBakerySite(), [
      {
        type: "addPage",
        page: { id: "pg_empty", slug: "empty", title: "Empty", description: "", sections: [] },
        index: 5,
      },
      {
        type: "insertItem",
        sectionId: "sec_header",
        path: ["menu"],
        index: 0,
        value: { label: "Empty", to: { kind: "page", pageId: "pg_empty" } },
      },
    ]);
    expect(checkInvariants(before, testRegistry)).toEqual([]);
    const after = applied(before, [{ type: "removePage", pageId: "pg_empty" }]);
    const full = checkInvariants(after, testRegistry);
    expect(codes(full)).toEqual(["broken-link"]);
    expect(checkInvariants(after, testRegistry, { since: before })).toStrictEqual(full);
  });

  it("checks the shared header and footer again when they changed", () => {
    const before = makeBakerySite();
    const header = applied(before, [
      {
        type: "insertItem",
        sectionId: "sec_header",
        path: ["menu"],
        index: 0,
        value: { label: "Gone", to: { kind: "page", pageId: "pg_gone" } },
      },
    ]);
    expect(codes(checkInvariants(header, testRegistry, { since: before }))).toEqual([
      "broken-link",
    ]);
    const footer = applied(before, [
      {
        type: "setProp",
        sectionId: "sec_footer",
        path: ["contact"],
        value: { label: "Gone", to: { kind: "section", sectionId: "sec_gone" } },
      },
    ]);
    expect(codes(checkInvariants(footer, testRegistry, { since: before }))).toEqual([
      "broken-link",
    ]);
  });

  it.each([
    ["header", "test-masthead", { siteTitle: "New", menu: [] }],
    ["footer", "test-baseboard", { note: "" }],
  ] as const)(
    "notices a linked page section whose id now belongs to the shared %s, with the old one's id reused on a page",
    (slot, block, props) => {
      const before = makeBakerySite();
      const after = applied(before, [
        // The section the bread section links to.
        { type: "removeSection", sectionId: "sec_cakesorder" },
        {
          type: "replaceShared",
          slot,
          section: {
            id: "sec_cakesorder",
            block,
            layout: slot === "header" ? "bar" : "plain",
            props,
          },
        },
        { type: "addSection", pageId: "pg_cakes", index: 0, section: showcase(`sec_${slot}`) },
      ]);
      // No id went: each was given to something else.
      const full = checkInvariants(after, testRegistry);
      expect(codes(full)).toEqual(["link-to-shared"]);
      expect(full[0]?.places.map((at) => at.node)).toEqual([
        { kind: "section", id: "sec_menubread" },
      ]);
      expect(checkInvariants(after, testRegistry, { since: before })).toStrictEqual(full);
    },
  );

  it("says nothing about unchanged parts when the site before was not whole: no throw, the old problem unreported", () => {
    const before = makeBakerySite();
    propsOf(sectionAt(before, 3, 0)).action = {
      label: "Gone",
      to: { kind: "page", pageId: "pg_gone" },
    };
    expect(codes(checkInvariants(before, testRegistry))).toEqual(["broken-link"]);
    const after = applied(before, [
      { type: "setProp", sectionId: "sec_menubread", path: ["heading"], value: "Bread" },
    ]);
    // Deliberate: the check of what changed trusts that the site before was whole.
    expect(checkInvariants(after, testRegistry, { since: before })).toEqual([]);
    expect(codes(checkInvariants(after, testRegistry))).toEqual(["broken-link"]);
  });

  it("checks a section that changed place without changing (moved between pages)", () => {
    const before = makeBakerySite();
    const after = applied(before, [
      { type: "moveSection", sectionId: "sec_aboutstory", toPageId: "pg_menu", index: 0 },
    ]);
    expect(checkInvariants(after, testRegistry, { since: before })).toEqual([]);
  });
});

// ---------------------------------------------------------------------------
// A seeded random walk over every operation, from whole sites: every site the
// operations make is whole, except where an operation is documented as leaving
// an invariant to the check, and there the right problem is reported; the check
// limited to what changed always gives exactly what the full check gives.
// ---------------------------------------------------------------------------

type Random = () => number;
const below = (random: Random, n: number) => Math.floor(random() * n);
const pick = <T>(random: Random, list: readonly T[]): T => list[below(random, list.length)] as T;

/** What each operation may leave broken for the check (docs/site-model.md, "What `applyOp` refuses, and what it leaves to the invariants"). */
const mayBreak: { [T in OpType]: readonly InvariantProblem["code"][] } = {
  setSiteName: [],
  setSiteLanguage: [],
  setBrief: [],
  setBrand: ["unknown-font"],
  addPage: ["broken-link", "link-to-shared", "missing-picture"],
  removePage: ["broken-link", "no-home-page"],
  movePage: [],
  updatePage: ["no-home-page"],
  addSection: ["broken-link", "link-to-shared", "missing-picture"],
  removeSection: ["broken-link"],
  moveSection: [],
  duplicateSection: [],
  setHidden: [],
  replaceShared: ["broken-link", "link-to-shared", "missing-picture"],
  addAsset: [],
  removeAsset: ["missing-picture"],
  flagUnconfirmed: [],
  confirmFact: [],
  setProp: ["broken-link", "link-to-shared", "missing-picture"],
  insertItem: ["broken-link", "link-to-shared", "missing-picture"],
  removeItem: [],
  moveItem: [],
  setLayout: ["broken-link", "link-to-shared", "missing-picture"],
};

function idsOf(site: Site): Set<string> {
  return new Set([
    ...allSections(site).map((section) => section.id as string),
    ...site.pages.map((page) => page.id as string),
    ...site.unconfirmed.map((fact) => fact.id as string),
    ...Object.keys(site.assets),
  ]);
}

/** A link to somewhere: mostly a page or section the site has, sometimes one it doesn't, a shared section, or a phone number. */
function randomLink(random: Random, site: Site): unknown {
  const sections = site.pages.flatMap((page) => page.sections);
  const roll = below(random, 10);
  if (roll < 4)
    return { label: "A page", to: { kind: "page", pageId: pick(random, site.pages).id } };
  if (roll < 6 && sections.length > 0) {
    return { label: "A section", to: { kind: "section", sectionId: pick(random, sections).id } };
  }
  if (roll === 6) return { label: "Gone", to: { kind: "page", pageId: "pg_gone" } };
  if (roll === 7)
    return { label: "Shared", to: { kind: "section", sectionId: site.shared.footer.id } };
  return { label: "Call", to: { kind: "phone", number: "0113 496 0000" } };
}

function randomPicture(random: Random, site: Site): unknown {
  const assets = Object.keys(site.assets);
  const roll = below(random, 4);
  if (roll === 0 && assets.length > 0) return { assetId: pick(random, assets), alt: "A photo" };
  if (roll === 1) return { assetId: "ast_gone", alt: "Gone" };
  return { alt: "" };
}

function randomShowcase(random: Random, site: Site, id: string): Section {
  return showcase(id, { action: randomLink(random, site), picture: randomPicture(random, site) });
}

/** An operation, loosely typed: the walk makes some the operations will refuse. */
type RandomOp = { type: OpType } & Record<string, unknown>;

function nextOp(random: Random, site: Site): RandomOp {
  const taken = idsOf(site);
  const fresh = (kind: "page" | "section" | "asset" | "fact"): string => {
    const id = newId(kind, random, taken);
    taken.add(id);
    return id;
  };
  const pageSections = site.pages.flatMap((page) => page.sections);
  const anySection = pick(random, allSections(site));
  const target = pageSections.length > 0 ? pick(random, pageSections) : anySection;
  const showcases = pageSections.filter((section) => section.block === "test-showcase");
  const aShowcase = showcases.length > 0 ? pick(random, showcases) : undefined;
  const type = pick(random, Object.keys(mayBreak) as OpType[]);
  switch (type) {
    case "setSiteName":
      return { type, name: `Site ${below(random, 100)}` };
    case "setSiteLanguage":
      return { type, language: pick(random, ["en", "cy", "en-GB"]) };
    case "setBrief":
      return { type, patch: { tone: "Calm" } };
    case "setBrand":
      return random() < 0.5
        ? { type, patch: { radius: pick(random, ["none", "large"] as const) } }
        : {
            type,
            patch: { type: { heading: pick(random, ["test-serif", "test-sans", "test-gone"]) } },
          };
    case "addPage": {
      const id = fresh("page");
      return {
        type,
        page: {
          id,
          slug: `page-${id.slice(3)}`,
          title: "New",
          description: "",
          sections: [randomShowcase(random, site, fresh("section"))],
        },
        index: below(random, site.pages.length + 1),
      };
    }
    case "removePage":
      return { type, pageId: pick(random, site.pages).id };
    case "movePage":
      return { type, pageId: pick(random, site.pages).id, index: below(random, site.pages.length) };
    case "updatePage":
      return {
        type,
        pageId: pick(random, site.pages).id,
        patch:
          random() < 0.5
            ? { title: "Renamed" }
            : { slug: pick(random, ["", "fresh-address", "menu"]) },
      };
    case "addSection": {
      const page = pick(random, site.pages);
      return {
        type,
        pageId: page.id,
        section: randomShowcase(random, site, fresh("section")),
        index: below(random, page.sections.length + 1),
      };
    }
    case "removeSection":
      return { type, sectionId: target.id };
    case "moveSection": {
      const page = pick(random, site.pages);
      return {
        type,
        sectionId: target.id,
        toPageId: page.id,
        index: below(random, page.sections.length + 1),
      };
    }
    case "duplicateSection": {
      const facts = site.unconfirmed.filter((fact) => fact.sectionId === target.id);
      const newSectionId = fresh("section");
      return {
        type,
        sectionId: target.id,
        newSectionId,
        newFactIds: facts.map(() => fresh("fact")),
      };
    }
    case "setHidden":
      return { type, sectionId: anySection.id, hidden: pick(random, [true, false, null]) };
    case "replaceShared":
      return random() < 0.5
        ? {
            type,
            slot: "header",
            section: {
              id: fresh("section"),
              block: "test-masthead",
              layout: "bar",
              props: {
                siteTitle: "New",
                menu: [randomLink(random, site), randomLink(random, site)],
              },
            },
          }
        : {
            type,
            slot: "footer",
            section: {
              id: fresh("section"),
              block: "test-baseboard",
              layout: "plain",
              props: { note: "", contact: randomLink(random, site) },
            },
          };
    case "addAsset": {
      const id = fresh("asset");
      return {
        type,
        asset: {
          id,
          hash: "a".repeat(64),
          type: "image/png",
          width: 10,
          height: 10,
          bytes: 100,
          name: "photo.png",
        },
      };
    }
    case "removeAsset": {
      const assets = Object.keys(site.assets);
      return { type, assetId: assets.length > 0 ? pick(random, assets) : "ast_none" };
    }
    case "flagUnconfirmed": {
      const section = anySection;
      const path =
        section.block === "test-masthead"
          ? ["siteTitle"]
          : section.block === "test-baseboard"
            ? ["note"]
            : ["heading"];
      return {
        type,
        fact: { id: fresh("fact"), sectionId: section.id, path, reason: "A guess." },
      };
    }
    case "confirmFact":
      return {
        type,
        factId: site.unconfirmed.length > 0 ? pick(random, site.unconfirmed).id : "fact_none",
      };
    case "setProp":
      if (aShowcase === undefined)
        return { type, sectionId: anySection.id, path: ["heading"], value: "A" };
      return random() < 0.5
        ? { type, sectionId: aShowcase.id, path: ["action"], value: randomLink(random, site) }
        : { type, sectionId: aShowcase.id, path: ["picture"], value: randomPicture(random, site) };
    case "insertItem":
      return {
        type,
        sectionId: site.shared.header.id,
        path: ["menu"],
        index: 0,
        value: randomLink(random, site),
      };
    case "removeItem":
      return { type, sectionId: site.shared.header.id, path: ["menu"], index: 0 };
    case "moveItem":
      return { type, sectionId: site.shared.header.id, path: ["menu"], from: 0, to: 1 };
    case "setLayout":
      if (aShowcase === undefined) return { type, sectionId: anySection.id, layout: "bar" };
      return random() < 0.5
        ? {
            type,
            sectionId: aShowcase.id,
            layout: aShowcase.layout === "split" ? "stacked" : "split",
          }
        : {
            type,
            sectionId: aShowcase.id,
            layout: "split",
            props: randomShowcase(random, site, aShowcase.id).props,
          };
  }
}

describe("every site the operations make", () => {
  it("is whole, or broken only as its operation may leave it, and the limited check agrees with the full one", () => {
    const accepted: Record<string, number> = {};
    const broke: Record<string, number> = {};
    const failures: string[] = [];
    for (let seed = 1; seed <= 60; seed += 1) {
      const random = seededRandom(seed);
      let site = freezeDeep(seed % 3 === 0 ? makeMinimalSite() : makeBakerySite());
      for (let step = 0; step < 40; step += 1) {
        const op = nextOp(random, site);
        const actor: Actor = random() < 0.3 ? "ai" : "owner";
        const result = applyOp(site, freezeDeep(json(op)), testRegistry, actor);
        if (!result.ok) continue;
        accepted[op.type] = (accepted[op.type] ?? 0) + 1;
        const after = freezeDeep(result.value.site);
        const full = checkInvariants(after, testRegistry);
        const limited = checkInvariants(after, testRegistry, { since: site });
        if (JSON.stringify(limited) !== JSON.stringify(full)) {
          failures.push(`${seed}/${step} ${op.type}: the limited check differs`);
        }
        const unexpected = full.filter((found) => !mayBreak[op.type].includes(found.code));
        if (unexpected.length > 0) {
          failures.push(
            `${seed}/${step} ${op.type}: ${unexpected.map((found) => found.message).join(" | ")}`,
          );
        }
        for (const found of full) {
          broke[found.code] = (broke[found.code] ?? 0) + 1;
          const plain = plainSentenceProblems(found.message);
          if (plain.length > 0)
            failures.push(`${seed}/${step} ${found.message}: ${plain.join(", ")}`);
        }
        if (full.length > 0) {
          // Undoing it gives back a whole site.
          const undone = applyAll(after, result.value.inverse, testRegistry);
          if (!undone.ok || checkInvariants(undone.value, testRegistry).length > 0) {
            failures.push(`${seed}/${step} ${op.type}: undoing it did not give a whole site`);
          }
          continue;
        }
        site = after;
      }
    }
    expect(failures.slice(0, 10)).toEqual([]);
    for (const type of Object.keys(mayBreak)) expect(accepted[type] ?? 0, type).toBeGreaterThan(5);
    for (const code of [
      "broken-link",
      "link-to-shared",
      "missing-picture",
      "unknown-font",
      "no-home-page",
    ]) {
      expect(broke[code] ?? 0, code).toBeGreaterThan(0);
    }
  }, 120_000);
});

// ---------------------------------------------------------------------------
// The check of what changed over whole transactions: several operations between
// a whole `before` and `after`, through broken states, with removals and re-adds,
// ids reused across roles, sections moved, the shared sections replaced, a value
// changed and changed back, and partial undos. After every step it must give
// exactly what the full check gives.
// ---------------------------------------------------------------------------

/** What has been removed so far, so its ids can be given to something new. */
interface Gone {
  pageSections: { section: Section; pageId: string }[];
  shared: Section[];
  pages: Page[];
  assets: Asset[];
}

function noteGone(before: Site, after: Site, gone: Gone): void {
  const pages = new Set(after.pages.map((page) => page.id as string));
  const sections = new Set(allSections(after).map((section) => section.id as string));
  for (const page of before.pages) {
    if (!pages.has(page.id) && !gone.pages.some((known) => known.id === page.id))
      gone.pages.push(page);
    for (const section of page.sections) {
      if (
        !sections.has(section.id) &&
        !gone.pageSections.some((known) => known.section.id === section.id)
      ) {
        gone.pageSections.push({ section, pageId: page.id });
      }
    }
  }
  for (const section of [before.shared.header, before.shared.footer]) {
    if (!sections.has(section.id) && !gone.shared.some((known) => known.id === section.id))
      gone.shared.push(section);
  }
  for (const [id, asset] of Object.entries(before.assets)) {
    if (!Object.hasOwn(after.assets, id) && !gone.assets.some((known) => known.id === id))
      gone.assets.push(asset);
  }
}

const sharedSection = (
  slot: "header" | "footer",
  id: string,
  random: Random,
  site: Site,
): Section =>
  (slot === "header"
    ? {
        id,
        block: "test-masthead",
        layout: "bar",
        props: { siteTitle: "New", menu: [randomLink(random, site)] },
      }
    : {
        id,
        block: "test-baseboard",
        layout: "plain",
        props: { note: "", contact: randomLink(random, site) },
      }) as Section;

/** The page sections some link leads to. */
function linkedSections(site: Site): string[] {
  const walked = walkSite(site, testRegistry);
  if (!walked.ok) return [];
  return walked.value.flatMap((entry) =>
    entry.found.ok
      ? entry.found.value.flatMap((found) =>
          found.kind === "link" && found.link.to.kind === "section"
            ? [found.link.to.sectionId as string]
            : [],
        )
      : [],
  );
}

/** A few operations that reuse ids across roles, or change a value and change it back, with what kind they are. */
function reuseOps(
  random: Random,
  site: Site,
  gone: Gone,
): { kind: string; ops: RandomOp[] } | undefined {
  const taken = idsOf(site);
  const pageSections = site.pages.flatMap((page) => page.sections);
  const free = <T extends { id: string }>(list: readonly T[]) =>
    list.filter((node) => !taken.has(node.id));
  const freeSections = gone.pageSections.filter((known) => !taken.has(known.section.id));
  const slot = pick(random, ["header", "footer"] as const);
  switch (below(random, 8)) {
    case 0: {
      // A page section that links lead to gives its id to the new shared section, and the old shared section's id goes to a page.
      const linked = linkedSections(site).filter((id) =>
        pageSections.some((section) => section.id === id),
      );
      const target =
        linked.length > 0
          ? pick(random, linked)
          : pageSections.length > 0
            ? pick(random, pageSections).id
            : undefined;
      if (target === undefined) return undefined;
      const old = site.shared[slot].id;
      const page = pick(random, site.pages);
      return {
        kind: "swap",
        ops: [
          { type: "removeSection", sectionId: target },
          { type: "replaceShared", slot, section: sharedSection(slot, target, random, site) },
          {
            type: "addSection",
            pageId: page.id,
            index: 0,
            section: randomShowcase(random, site, old),
          },
        ],
      };
    }
    case 1: {
      if (freeSections.length === 0) return undefined;
      const { section } = pick(random, freeSections);
      return {
        kind: `page section to ${slot}`,
        ops: [
          { type: "replaceShared", slot, section: sharedSection(slot, section.id, random, site) },
        ],
      };
    }
    case 2: {
      if (freeSections.length === 0) return undefined;
      const known = pick(random, freeSections);
      const others = site.pages.filter((page) => page.id !== known.pageId);
      const page = others.length > 0 ? pick(random, others) : pick(random, site.pages);
      const section =
        random() < 0.5 ? known.section : randomShowcase(random, site, known.section.id);
      return {
        kind: "page section to another page",
        ops: [
          {
            type: "addSection",
            pageId: page.id,
            index: below(random, page.sections.length + 1),
            section,
          },
        ],
      };
    }
    case 3: {
      const sharedIds = free(gone.shared);
      if (sharedIds.length === 0) return undefined;
      const page = pick(random, site.pages);
      return {
        kind: "shared to page section",
        ops: [
          {
            type: "addSection",
            pageId: page.id,
            index: 0,
            section: randomShowcase(random, site, pick(random, sharedIds).id),
          },
        ],
      };
    }
    case 4: {
      const pages = free(gone.pages);
      if (pages.length === 0) return undefined;
      const page = pick(random, pages);
      const slugTaken = site.pages.some((other) => other.slug === page.slug);
      return {
        kind: "page to page",
        ops: [
          {
            type: "addPage",
            index: below(random, site.pages.length + 1),
            page: {
              ...page,
              slug: slugTaken || page.slug === "" ? `again-${page.id.slice(3)}` : page.slug,
              sections: [],
            },
          },
        ],
      };
    }
    case 5: {
      const assets = free(gone.assets);
      if (assets.length === 0) return undefined;
      return {
        kind: "picture to picture",
        ops: [{ type: "addAsset", asset: pick(random, assets) }],
      };
    }
    case 6: {
      const showcases = pageSections.filter((section) => section.block === "test-showcase");
      if (showcases.length === 0) return undefined;
      const section = pick(random, showcases);
      const heading = propsOf(section).heading;
      return {
        kind: "change and change back",
        ops: [
          {
            type: "setProp",
            sectionId: section.id,
            path: ["heading"],
            value: "Changed for a moment",
          },
          { type: "setProp", sectionId: section.id, path: ["heading"], value: heading },
        ],
      };
    }
    default: {
      // A section moved to another page.
      if (pageSections.length === 0 || site.pages.length < 2) return undefined;
      const section = pick(random, pageSections);
      const page = pick(random, site.pages);
      return {
        kind: "moved between pages",
        ops: [
          {
            type: "moveSection",
            sectionId: section.id,
            toPageId: page.id,
            index: below(random, page.sections.length + 1),
          },
        ],
      };
    }
  }
}

describe("the check of what changed over whole transactions", () => {
  it("gives exactly what the full check gives after every step, broken or whole, with ids reused across roles", () => {
    const counts: Record<string, number> = {};
    const count = (name: string) => {
      counts[name] = (counts[name] ?? 0) + 1;
    };
    const failures: string[] = [];
    for (let seed = 1; seed <= 48; seed += 1) {
      const random = seededRandom(5_000 + seed);
      let before = freezeDeep(seed % 4 === 0 ? makeMinimalSite() : makeBakerySite());
      const gone: Gone = { pageSections: [], shared: [], pages: [], assets: [] };
      for (let transaction = 0; transaction < 10; transaction += 1) {
        let site = before;
        const inverses: unknown[][] = [];
        const trail: unknown[] = [];
        const compare = (step: string): InvariantProblem[] => {
          const full = checkInvariants(site, testRegistry);
          const limited = checkInvariants(site, testRegistry, { since: before });
          count("comparisons");
          if (full.length > 0) count("broken states");
          if (!sameValue(limited, full)) {
            failures.push(
              `${seed}/${transaction}/${step}: full ${codes(full).join(",")} limited ${codes(limited).join(",")} after ${JSON.stringify(trail).slice(0, 600)}`,
            );
          }
          return full;
        };
        const apply = (op: unknown, actor: Actor): boolean => {
          const result = applyOp(site, freezeDeep(json(op)), testRegistry, actor);
          if (!result.ok) return false;
          noteGone(site, result.value.site, gone);
          site = freezeDeep(result.value.site);
          inverses.push(result.value.inverse);
          trail.push(op);
          compare(`op ${trail.length}`);
          return true;
        };
        const length = 1 + below(random, 8);
        while (trail.length < length) {
          const reuse = random() < 0.4 ? reuseOps(random, site, gone) : undefined;
          if (reuse !== undefined) {
            if (reuse.ops.every((op) => apply(op, "owner"))) count(`reuse: ${reuse.kind}`);
            if (trail.length === 0) trail.push({ refused: reuse.kind });
            continue;
          }
          const op = nextOp(random, site);
          if (apply(op, random() < 0.3 ? "ai" : "owner")) count(`op: ${op.type}`);
          else trail.push({ refused: op.type });
        }
        let full = compare("end");
        if (inverses.length > 0 && random() < 0.5) {
          // A partial undo: the inverses of the last few operations, newest first.
          const undo = inverses
            .splice(inverses.length - 1 - below(random, inverses.length))
            .reverse();
          for (const inverse of undo) {
            for (const op of inverse) {
              if (!apply(op, "owner")) count("undo refused");
            }
          }
          count("partial undos");
          full = compare("after undo");
        }
        if (full.length === 0) {
          before = site;
          count("whole at the end");
        } else count("broken at the end");
      }
    }
    expect(failures.slice(0, 5)).toEqual([]);
    expect(counts.comparisons ?? 0).toBeGreaterThan(2000);
    expect(counts["broken states"] ?? 0).toBeGreaterThan(300);
    expect(counts["whole at the end"] ?? 0).toBeGreaterThan(50);
    expect(counts["broken at the end"] ?? 0).toBeGreaterThan(50);
    expect(counts["partial undos"] ?? 0).toBeGreaterThan(50);
    for (const type of Object.keys(mayBreak))
      expect(counts[`op: ${type}`] ?? 0, type).toBeGreaterThan(10);
    for (const kind of [
      "swap",
      "page section to header",
      "page section to footer",
      "page section to another page",
      "shared to page section",
      "page to page",
      "picture to picture",
      "change and change back",
      "moved between pages",
    ]) {
      expect(counts[`reuse: ${kind}`] ?? 0, kind).toBeGreaterThan(10);
    }
  }, 120_000);
});

describe("nothing here reads a clock or a random source", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("gives the same answers with every clock and random source made to throw", () => {
    const before = [
      checkInvariants(bakerySite, testRegistry),
      walkSite(bakerySite, testRegistry),
      walkSection(bakerySite.shared.header, testRegistry, { placement: "header" }),
      isWithinScope(
        { type: "setSiteName", name: "New" },
        { kind: "page", pageId: "pg_menu" } as Scope,
        bakerySite,
      ),
      contrastRatio("#000000", "#ffffff"),
    ];
    const boom = () => {
      throw new Error("A clock or a random source was read.");
    };
    vi.spyOn(Math, "random").mockImplementation(boom);
    vi.spyOn(Date, "now").mockImplementation(boom);
    const global = globalThis as unknown as Record<
      string,
      { now?: () => number; getRandomValues?: unknown; randomUUID?: unknown }
    >;
    const performance = global.performance;
    if (performance?.now)
      vi.spyOn(performance as { now: () => number }, "now").mockImplementation(boom);
    const crypto = global.crypto as
      { getRandomValues: () => unknown; randomUUID: () => string } | undefined;
    if (crypto) {
      vi.spyOn(crypto, "getRandomValues").mockImplementation(boom);
      vi.spyOn(crypto, "randomUUID").mockImplementation(boom);
    }
    const after = [
      checkInvariants(bakerySite, testRegistry),
      walkSite(bakerySite, testRegistry),
      walkSection(bakerySite.shared.header, testRegistry, { placement: "header" }),
      isWithinScope(
        { type: "setSiteName", name: "New" },
        { kind: "page", pageId: "pg_menu" } as Scope,
        bakerySite,
      ),
      contrastRatio("#000000", "#ffffff"),
    ];
    expect(after).toStrictEqual(before);
    expect(passesAA(21, "text")).toBe(true);
    expect(aaThresholds.text).toBe(4.5);
    const broken = applied(makeBakerySite(), [{ type: "removePage", pageId: "pg_cakes" }]);
    expect(checkInvariants(broken, testRegistry, { since: bakerySite }).length).toBeGreaterThan(0);
  });
});

describe("ordinal", () => {
  it.each([
    [1, "first"],
    [2, "second"],
    [12, "twelfth"],
    [19, "nineteenth"],
    [20, "twentieth"],
    [21, "twenty-first"],
    [33, "thirty-third"],
    [40, "fortieth"],
  ])("calls position %d the %s", (position, word) => {
    expect(ordinal(position)).toBe(word);
  });
});

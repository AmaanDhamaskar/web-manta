import {
  assetFileName,
  checkInvariants,
  createRegistry,
  type Page,
  type Site,
} from "@builder/site-model";
import {
  makeBakerySite,
  testBaseboardBlock,
  testBaseboardSchema,
  testShowcaseBlock,
  testShowcaseSplitSchema,
  testShowcaseStackedSchema,
} from "@builder/site-model/fixtures";
import { field } from "@builder/site-model";
import { render, screen, within } from "@testing-library/react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import * as z from "zod";

import { headerBlock } from "../blocks/header";
import { fontChoices } from "../brand/fonts";
import { defineBlock } from "../contract/define-block";
import {
  createCatalogue,
  defineBlockComponent,
  type BlockComponentProps,
} from "../contract/renderable";
import { testFonts } from "@builder/site-model/fixtures";
import { leadSectionIndex } from "./PageRenderer";
import { PageTitleHeading } from "./SectionRenderer";
import { SiteRenderer } from "./SiteRenderer";

// The bakery fixture site with the real header in its shared slot, and simple
// components for the site model's toy footer and content blocks.
const showcase = defineBlock({
  type: testShowcaseBlock.type,
  label: testShowcaseBlock.label,
  description: testShowcaseBlock.description,
  placement: "page",
  layouts: [
    { id: "stacked", label: "Stacked", schema: testShowcaseStackedSchema },
    { id: "split", label: "Split", schema: testShowcaseSplitSchema },
  ],
  defaults: {
    stacked: testShowcaseBlock.defaults("stacked") as never,
    split: testShowcaseBlock.defaults("split") as never,
  },
});
const baseboard = defineBlock({
  type: testBaseboardBlock.type,
  label: testBaseboardBlock.label,
  description: testBaseboardBlock.description,
  placement: "footer",
  layouts: [{ id: "plain", label: "Plain", schema: testBaseboardSchema }],
  defaults: { plain: { note: "" } },
});

function Showcase({ props, layout, headingLevel }: BlockComponentProps<typeof showcase.layouts>) {
  if (props.heading === "Throw") throw new Error("A component that fails");
  const Heading = headingLevel === 1 ? "h1" : "h2";
  return (
    <section className={`showcase showcase--${layout}`}>
      <Heading>{props.heading}</Heading>
    </section>
  );
}
// A list whose own heading is optional, as many blocks' are: it follows the
// heading rule (contract/renderable.tsx, HeadingLevel).
const listSchema = z.strictObject({
  heading: field(z.string().min(1).max(40), {
    label: "Heading",
    help: "The list's heading.",
    start: "A list",
  }).exactOptional(),
  items: field(
    z
      .array(
        field(
          z.strictObject({
            title: field(z.string().min(1).max(40), { label: "Title", help: "The item." }),
          }),
          {
            label: "Item",
            help: "One item.",
            start: { title: "New item" },
          },
        ),
      )
      .max(10),
    { label: "Items", help: "The list's items." },
  ),
});
const list = defineBlock({
  type: "test-list",
  label: "Test list",
  description: "A list whose heading is optional.",
  placement: "page",
  layouts: [{ id: "plain", label: "Plain", schema: listSchema }],
  defaults: { plain: { items: [] } },
});
function List({ props, headingLevel, context }: BlockComponentProps<typeof list.layouts>) {
  const Heading = headingLevel === 1 ? "h1" : "h2";
  // With a heading of its own, items one level below it; without, at its own
  // level (given 1, the page's title is the h1 and the items are at 2).
  const Item = props.heading !== undefined && headingLevel === 2 ? "h3" : "h2";
  return (
    <section>
      {props.heading !== undefined ? (
        <Heading>{props.heading}</Heading>
      ) : headingLevel === 1 ? (
        PageTitleHeading({ context })
      ) : null}
      {props.items.map((item, index) => (
        <Item key={index}>{item.title}</Item>
      ))}
    </section>
  );
}

function Baseboard({ props, headingLevel }: BlockComponentProps<typeof baseboard.layouts>) {
  return <footer data-heading-level={headingLevel}>{props.note}</footer>;
}

const registry = createRegistry({
  blocks: [headerBlock.definition, showcase, baseboard, list],
  fonts: [...fontChoices, ...testFonts],
});
const catalogue = createCatalogue({
  registry,
  blocks: [
    headerBlock,
    defineBlockComponent(showcase, Showcase, "", {
      full: { stacked: {} as never, split: {} as never },
      examples: [],
    }),
    defineBlockComponent(baseboard, Baseboard, "", { full: { plain: { note: "" } }, examples: [] }),
    defineBlockComponent(list, List, "", { full: { plain: { items: [] } }, examples: [] }),
  ],
});

function siteWithHeader(): Site {
  const site = makeBakerySite();
  site.shared.header = {
    ...site.shared.header,
    block: "header",
    layout: "simple",
    props: {
      name: "Kirkstall Crumb",
      menu: [
        { label: "Home", to: { kind: "page", pageId: "pg_home" } },
        { label: "Menu", to: { kind: "page", pageId: "pg_menu" } },
      ],
      menuButton: "Menu",
    },
  };
  return site;
}

const home = (site: Site) => site.pages[0] as Page;

function renderSite(site: Site, mode: "builder" | "export", page: Page = home(site)) {
  return (
    <SiteRenderer
      site={site}
      page={page}
      mode={mode}
      pageAddress={(target) => (target.slug === "" ? "/" : `/${target.slug}`)}
      pictureAddress={(asset) => `/pictures/${assetFileName(asset)}`}
      catalogue={catalogue}
    />
  );
}

describe("SiteRenderer", () => {
  it("renders a whole site the invariants accept", () => {
    expect(checkInvariants(siteWithHeader(), registry)).toEqual([]);
  });

  it("renders the shared header, the page's sections in order, and the shared footer", () => {
    const { container } = render(renderSite(siteWithHeader(), "builder"));
    const root = container.firstElementChild;
    expect(root?.className).toBe("sb-site");
    const children = [...(root?.children ?? [])];
    expect(children.map((child) => child.tagName)).toEqual(["DIV", "MAIN", "DIV"]);
    expect(children[0]?.querySelector("header.sb-header")).not.toBeNull();
    expect(children[2]?.querySelector("footer")?.textContent).toContain("Kirkstall Crumb");
    // The home page's two visible sections, in order; the hidden third is left out.
    expect(
      within(screen.getByRole("main"))
        .getAllByRole("heading")
        .map((heading) => heading.textContent),
    ).toEqual(["Fresh bread and celebration cakes in Leeds", "Baked this morning"]);
  });

  it("marks each section with data-node-id, and page sections with their anchor", () => {
    const { container } = render(renderSite(siteWithHeader(), "builder"));
    const nodes = [...container.querySelectorAll("[data-node-id]")].map((element) => [
      element.getAttribute("data-node-id"),
      element.getAttribute("id"),
    ]);
    expect(nodes).toEqual([
      ["sec_header", null],
      ["sec_homehero", "sec_homehero"],
      ["sec_homebaked", "sec_homebaked"],
      ["sec_footer", null],
    ]);
    expect(container.querySelectorAll("[data-field]").length).toBeGreaterThan(0);
  });

  it("writes no data-node-id or data-field for an export, and keeps the anchors", () => {
    const markup = renderToStaticMarkup(renderSite(siteWithHeader(), "export"));
    expect(markup).not.toContain("data-node-id");
    expect(markup).not.toContain("data-field");
    expect(markup).toContain('id="sec_homehero"');
    expect(markup).toContain("<header");
  });

  it("puts the brand's variables and the site's language on the root", () => {
    const { container } = render(renderSite(siteWithHeader(), "builder"));
    const root = container.firstElementChild as HTMLElement;
    expect(root.getAttribute("lang")).toBe("en-GB");
    expect(root.style.getPropertyValue("--site-color-primary")).toBe("#8a3b12");
    expect(root.style.getPropertyValue("--site-space-4")).toBe("1rem");
  });

  it("marks the page being rendered as current in the header's menu", () => {
    const site = siteWithHeader();
    render(renderSite(site, "builder", site.pages[1]));
    expect(screen.getByRole("link", { name: "Menu" }).getAttribute("aria-current")).toBe("page");
    expect(screen.getByRole("link", { name: "Home" }).getAttribute("aria-current")).toBeNull();
  });

  it("does not render a hidden section, in the builder or in an export", () => {
    const site = siteWithHeader();
    const builder = renderToStaticMarkup(renderSite(site, "builder"));
    const exported = renderToStaticMarkup(renderSite(site, "export"));
    for (const markup of [builder, exported]) {
      expect(markup).not.toContain("Christmas orders");
      expect(markup).not.toContain("sec_homexmas");
    }
    site.shared.footer.hidden = true;
    expect(renderToStaticMarkup(renderSite(site, "builder"))).not.toContain("<footer");
  });

  describe("heading levels", () => {
    const levels = (markup: string) =>
      [...markup.matchAll(/<h([1-6])[^>]*>([^<]*)</gu)].map((match) => `h${match[1]} ${match[2]}`);

    it("gives the page's first shown section the one h1, every other section h2, in both markups", () => {
      // The home page: two shown sections, then a hidden one.
      for (const mode of ["builder", "export"] as const) {
        expect(levels(renderToStaticMarkup(renderSite(siteWithHeader(), mode)))).toEqual([
          "h1 Fresh bread and celebration cakes in Leeds",
          "h2 Baked this morning",
        ]);
      }
    });

    it("passes over a first section that is hidden or cannot be shown, the same in both markups", () => {
      const site = siteWithHeader();
      const [first, second] = home(site).sections;
      first!.hidden = true;
      for (const mode of ["builder", "export"] as const) {
        expect(levels(renderToStaticMarkup(renderSite(site, mode)))).toEqual([
          "h1 Baked this morning",
        ]);
      }
      first!.hidden = false;
      first!.layout = "gone";
      second!.hidden = true;
      home(site).sections[2]!.hidden = false;
      for (const mode of ["builder", "export"] as const) {
        expect(levels(renderToStaticMarkup(renderSite(site, mode)))).toEqual([
          "h1 Christmas orders",
        ]);
      }
    });

    it("gives the shared header and footer level 2: they are not the page's sections", () => {
      const markup = renderToStaticMarkup(renderSite(siteWithHeader(), "export"));
      expect(markup).toContain('<footer data-heading-level="2">');
    });

    /** Exactly one h1, first, and no level more than one below the one before it. */
    const outlineProblems = (found: string[]) => {
      const numbers = found.map((entry) => Number(entry.slice(1, 2)));
      const problems: string[] = [];
      if (numbers.filter((level) => level === 1).length !== 1) problems.push("not exactly one h1");
      if (numbers[0] !== 1) problems.push("the h1 is not first");
      numbers.forEach((level, index) => {
        if (index > 0 && level > (numbers[index - 1] ?? 0) + 1)
          problems.push(`skips to ${found[index]}`);
      });
      return problems;
    };
    const listSection = (id: string, extra: Record<string, unknown> = {}) =>
      ({
        id,
        block: "test-list",
        layout: "plain",
        props: { items: [{ title: "Sponge" }, { title: "Rye" }], ...extra },
      }) as unknown as Site["pages"][number]["sections"][number];

    it("puts the items of a block with no heading at its own level, so no level is skipped", () => {
      const site = siteWithHeader();
      const [first] = home(site).sections;
      home(site).sections = [
        first!,
        listSection("sec_list"),
        listSection("sec_named", { heading: "Breads" }),
      ];
      for (const mode of ["builder", "export"] as const) {
        const found = levels(renderToStaticMarkup(renderSite(site, mode)));
        expect(found).toEqual([
          "h1 Fresh bread and celebration cakes in Leeds",
          "h2 Sponge",
          "h2 Rye",
          "h2 Breads",
          "h3 Sponge",
          "h3 Rye",
        ]);
        expect(outlineProblems(found)).toEqual([]);
      }
      // Leading the page with no heading: the page's title is the h1, the items at 2.
      home(site).sections = [listSection("sec_list"), first!];
      for (const mode of ["builder", "export"] as const) {
        const found = levels(renderToStaticMarkup(renderSite(site, mode)));
        expect(found).toEqual([
          "h1 Home",
          "h2 Sponge",
          "h2 Rye",
          "h2 Fresh bread and celebration cakes in Leeds",
        ]);
        expect(outlineProblems(found)).toEqual([]);
      }
    });

    describe("a page with no section to lead it keeps one h1, the page's title, hidden", () => {
      const pages: [string, (site: Site) => void][] = [
        ["an empty page", (site) => void (home(site).sections = [])],
        ["every section hidden", (site) => home(site).sections.forEach((s) => (s.hidden = true))],
        [
          "every section unshowable",
          (site) => home(site).sections.forEach((s) => (s.layout = "gone")),
        ],
        [
          "every section of a block the site cannot draw",
          (site) => home(site).sections.forEach((s) => (s.block = "carousel")),
        ],
      ];
      for (const [name, change] of pages) {
        it(name, () => {
          const site = siteWithHeader();
          change(site);
          for (const mode of ["builder", "export"] as const) {
            const markup = renderToStaticMarkup(renderSite(site, mode));
            expect(levels(markup)).toEqual(["h1 Home"]);
            expect(markup).toContain(
              '<main class="sb-main" id="main"><h1 class="sb-visually-hidden">Home</h1>',
            );
          }
        });
      }

      it("a lead section whose component fails", () => {
        const site = siteWithHeader();
        home(site).sections[0]!.props = {
          ...(home(site).sections[0]!.props as object),
          heading: "Throw",
        };
        for (const mode of ["builder", "export"] as const) {
          const markup = renderToStaticMarkup(renderSite(site, mode));
          expect(levels(markup)).toEqual(["h1 Home", "h2 Baked this morning"]);
        }
      });

      it("a section after the lead whose component fails adds no h1", () => {
        const site = siteWithHeader();
        home(site).sections[1]!.props = {
          ...(home(site).sections[1]!.props as object),
          heading: "Throw",
        };
        for (const mode of ["builder", "export"] as const) {
          const markup = renderToStaticMarkup(renderSite(site, mode));
          expect(levels(markup)).toEqual(["h1 Fresh bread and celebration cakes in Leeds"]);
        }
      });

      it("the site's name when the page has no title", () => {
        const site = siteWithHeader();
        home(site).sections = [];
        (home(site) as { title: string }).title = " ";
        expect(levels(renderToStaticMarkup(renderSite(site, "export")))).toEqual([
          "h1 Kirkstall Crumb",
        ]);
      });

      it("the site's name when the page's title has nothing a person can see", () => {
        const site = siteWithHeader();
        home(site).sections = [];
        (home(site) as { title: string }).title = "\u200b\u200f";
        for (const mode of ["builder", "export"] as const) {
          expect(levels(renderToStaticMarkup(renderSite(site, mode)))).toEqual([
            "h1 Kirkstall Crumb",
          ]);
        }
      });

      it("the words of the page's address when neither its title nor the site's name can be seen", () => {
        const site = siteWithHeader();
        const page = site.pages.find((entry) => entry.slug === "cake-orders") as Page;
        page.sections = [];
        (page as { title: string }).title = "   ";
        (site as { name: string }).name = "\u00a0\u200b";
        for (const mode of ["builder", "export"] as const) {
          expect(levels(renderToStaticMarkup(renderSite(site, mode, page)))).toEqual([
            "h1 cake orders",
          ]);
        }
        render(renderSite(site, "export", page));
        expect(screen.getByRole("heading", { level: 1, name: "cake orders" })).toBeDefined();
      });

      it("“Home” on the home page, whose address is empty, when neither can be seen", () => {
        const site = siteWithHeader();
        home(site).sections = [];
        (home(site) as { title: string }).title = " ";
        (site as { name: string }).name = "\u200b";
        expect(renderToStaticMarkup(renderSite(site, "export"))).toContain(
          '<main class="sb-main" id="main"><h1 class="sb-visually-hidden">Home</h1>',
        );
      });
    });

    it("chooses the lead section by what is shown, not by the mode", () => {
      const site = siteWithHeader();
      expect(leadSectionIndex(home(site).sections, catalogue)).toBe(0);
      home(site).sections[0]!.hidden = true;
      expect(leadSectionIndex(home(site).sections, catalogue)).toBe(1);
      expect(leadSectionIndex([], catalogue)).toBe(-1);
    });
  });

  describe("a section that cannot be shown", () => {
    const broken = (change: (site: Site) => void) => {
      const site = siteWithHeader();
      change(site);
      return site;
    };
    const cases: [string, Site][] = [
      [
        "a block the registry does not have",
        broken((site) => void (home(site).sections[0]!.block = "carousel")),
      ],
      [
        "a layout the block does not have",
        broken((site) => void (home(site).sections[0]!.layout = "zigzag")),
      ],
      [
        "content its schema refuses",
        broken(
          (site) => void ((home(site).sections[0]!.props as { heading: string }).heading = ""),
        ),
      ],
      [
        "a block made for another place",
        broken((site) => void (home(site).sections[0]!.block = "header")),
      ],
      [
        "a component that throws",
        broken(
          (site) => void ((home(site).sections[0]!.props as { heading: string }).heading = "Throw"),
        ),
      ],
      [
        "something that is not a section at all",
        broken((site) => void (home(site).sections[0] = null as never)),
      ],
    ];

    for (const [name, site] of cases) {
      it(`(${name}) is a plain placeholder in the builder, and the rest of the page is still shown`, () => {
        const { container } = render(renderSite(site, "builder"));
        const placeholder = container.querySelector(".sb-placeholder");
        expect(placeholder?.getAttribute("role")).toBe("note");
        expect(placeholder?.textContent).toMatch(/^This section can't be shown\./u);
        expect(screen.getByRole("heading", { name: "Baked this morning" })).toBeInTheDocument();
      });

      it(`(${name}) is nothing at all in an export, and never throws`, () => {
        const markup = renderToStaticMarkup(renderSite(site, "export"));
        expect(markup).not.toContain("sb-placeholder");
        expect(markup).not.toContain("can&#x27;t be shown");
        expect(markup).toContain("Baked this morning");
      });
    }

    it("tells the owner what is wrong with content, in the words of the site model", () => {
      const site = broken(
        (s) => void ((home(s).sections[0]!.props as { heading: string }).heading = ""),
      );
      const { container } = render(renderSite(site, "builder"));
      expect(container.querySelector(".sb-placeholder__detail")?.textContent).toBe(
        "“Heading” is empty. Write something in it.",
      );
      expect(container.querySelector(".sb-placeholder")?.getAttribute("data-node-id")).toBe(
        "sec_homehero",
      );
    });

    it("renders two sections that share an id (a damaged site) without a warning from React", () => {
      const site = siteWithHeader();
      const first = home(site).sections[0];
      if (first)
        home(site).sections[1] = {
          ...first,
          props: { ...(first.props as object), heading: "Twin" },
        };
      const errors = vi.spyOn(console, "error").mockImplementation(() => undefined);
      try {
        render(renderSite(site, "builder"));
        expect(errors).not.toHaveBeenCalled();
      } finally {
        errors.mockRestore();
      }
      expect(screen.getByRole("heading", { name: "Twin" })).toBeInTheDocument();
    });

    it("leaves out a shared header that does not fit, and still renders the page", () => {
      const site = makeBakerySite(); // its header is the site model's toy, which this registry lacks
      const markup = renderToStaticMarkup(renderSite(site, "export"));
      expect(markup).not.toContain("<header");
      expect(markup).toContain("Fresh bread and celebration cakes in Leeds");
    });
  });
});

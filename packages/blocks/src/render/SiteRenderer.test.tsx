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
import { render, screen, within } from "@testing-library/react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

import { headerBlock } from "../blocks/header";
import { fontChoices } from "../brand/fonts";
import { defineBlock } from "../contract/define-block";
import {
  createCatalogue,
  defineBlockComponent,
  type BlockComponentProps,
} from "../contract/renderable";
import { testFonts } from "@builder/site-model/fixtures";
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

function Showcase({ props, layout }: BlockComponentProps<typeof showcase.layouts>) {
  if (props.heading === "Throw") throw new Error("A component that fails");
  return (
    <section className={`showcase showcase--${layout}`}>
      <h2>{props.heading}</h2>
    </section>
  );
}
function Baseboard({ props }: BlockComponentProps<typeof baseboard.layouts>) {
  return <footer>{props.note}</footer>;
}

const registry = createRegistry({
  blocks: [headerBlock.definition, showcase, baseboard],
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

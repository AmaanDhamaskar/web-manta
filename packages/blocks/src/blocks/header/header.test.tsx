import { validateSection, type Brand } from "@builder/site-model";
import { makeBakerySite } from "@builder/site-model/fixtures";
import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";

import { siteCatalogue } from "../../components";
import { decodeFieldPath } from "../../contract/field-path";
import { checkBlock } from "../../testing/check-block";
import { blockSamples, sampleBrands } from "../../testing/samples";
import { renderSample, sampleMarkup, testContext } from "../../testing/render";
import { headerDefinition } from "./definition";
import { headerFixtures } from "./fixtures";
import { headerBlock } from "./index";
import { headerLook, menuFitsFrom, menuRow, roomAt, textWidth } from "./menu-fit";

checkBlock(headerBlock);

const full = headerFixtures.full.simple;
const example = (name: string) => {
  const found = headerFixtures.examples.find((entry) => entry.name === name);
  if (!found) throw new Error(`No example "${name}"`);
  return found;
};

describe("the header", () => {
  it("has two layouts, simple first, and goes at the top of every page", () => {
    expect(headerDefinition.layouts.map((layout) => layout.id)).toEqual(["simple", "centred"]);
    expect(headerDefinition.placement).toBe("header");
  });

  it("starts with the business name, an empty menu and no button: a starting value names no page", () => {
    expect(headerDefinition.defaults("simple")).toEqual({
      name: "Your business",
      menu: [],
      menuButton: "Menu",
    });
    expect(headerDefinition.defaults("centred")).toEqual(headerDefinition.defaults("simple"));
  });

  it("marks each layout with its own class", () => {
    // The full sample: in the bar from 64rem in the simple layout, from 48rem in
    // the centred one, where the name has a row of its own.
    for (const [layout, from] of [
      ["simple", "lg"],
      ["centred", "md"],
    ] as const) {
      const { container, unmount } = renderSample({ block: headerBlock, layout, props: full });
      expect(container.querySelector("header")?.className).toBe(
        `sb-header sb-header--${layout} sb-header--inline-${from}`,
      );
      unmount();
    }
  });

  it("links the business name to the home page", () => {
    renderSample({
      block: headerBlock,
      layout: "simple",
      props: example("a bakery, name in words").props,
    });
    const home = screen.getByRole("link", { name: "Kirkstall Crumb" });
    expect(home.getAttribute("href")).toBe("/");
  });

  it("leads each menu link to its page and marks the page being shown as the current one", () => {
    const site = makeBakerySite();
    const menuPage = site.pages.find((page) => page.id === "pg_menu");
    renderSample({
      block: headerBlock,
      layout: "simple",
      props: full,
      context: testContext({ site, ...(menuPage ? { page: menuPage } : {}) }),
    });
    const menu = within(screen.getByRole("navigation", { name: "Menu" }));
    const links = menu.getAllByRole("link");
    expect(links.map((link) => [link.textContent, link.getAttribute("href")])).toEqual([
      ["Home", "/"],
      ["Menu", "/menu"],
      ["Cake orders", "/cake-orders"],
      ["About us", "/about"],
      ["Find us", "/contact"],
    ]);
    expect(links.map((link) => link.getAttribute("aria-current"))).toEqual([
      null,
      "page",
      null,
      null,
      null,
    ]);
  });

  describe("a text the owner must fill with nothing a person can see", () => {
    const section = (layout: string, props: Record<string, unknown>) => ({
      id: "sec_header",
      block: "header",
      layout,
      props: { ...full, ...props },
    });
    const problems = (layout: string, props: Record<string, unknown>) => {
      const checked = validateSection(section(layout, props), siteCatalogue.registry, {
        placement: "header",
      });
      return checked.ok ? [] : checked.error.problems;
    };

    it("refuses a business name of a no-break space and a zero-width space, in both layouts", () => {
      for (const layout of ["simple", "centred"]) {
        expect(problems(layout, { name: "\u00a0\u200b" })).toEqual([
          {
            code: "rule",
            path: ["name"],
            field: "Business name",
            message:
              "“Business name” looks empty: it has only spaces or other characters that can't be seen. Write something in it.",
          },
        ]);
      }
    });

    it("refuses a menu button of only spaces, which would leave the menu without a name", () => {
      expect(problems("simple", { menuButton: "   " })).toEqual([
        {
          code: "rule",
          path: ["menuButton"],
          field: "Menu button",
          message:
            "“Menu button” looks empty: it has only spaces or other characters that can't be seen. Write something in it.",
        },
      ]);
    });

    it("refuses an empty business name with the site model's own words, once", () => {
      expect(problems("simple", { name: "" }).map((problem) => problem.message)).toEqual([
        "“Business name” is empty. Write something in it.",
      ]);
    });

    it("needs no hook for the longest words: every generated sample passes its layout", () => {
      expect("longest" in headerFixtures).toBe(false);
      const longest = blockSamples(headerBlock).filter((sample) => sample.kind === "longest");
      expect(longest.length).toBeGreaterThan(0);
      for (const sample of longest) {
        const checked = validateSection(
          { id: "sec_header", block: "header", layout: sample.layout, props: sample.props },
          siteCatalogue.registry,
          { placement: "header" },
        );
        expect(checked.ok, `${sample.layout} ${sample.id}`).toBe(true);
      }
    });
  });

  describe("the width the menu sits in the bar from", () => {
    const words = (count: number, label = "About us") => Array.from({ length: count }, () => label);
    const brandOf = (id: string) => {
      const found = sampleBrands.find((entry) => entry.id === id);
      if (!found) throw new Error(`No brand "${id}"`);
      return found.brand;
    };
    const standard = brandOf("standard");
    const largest = brandOf("largest");
    const lookOf = (brand: Brand) => {
      const look = headerLook(brand);
      if (!look) throw new Error("The brand cannot be read");
      return look;
    };
    const bakery = {
      layout: "simple" as const,
      name: "Kirkstall Crumb",
      links: ["Home", "Menu", "Cake orders", "About us", "Find us"],
      action: "Order a cake",
    };
    const solicitors = {
      layout: "simple" as const,
      name: "Smith & Daughters Family Solicitors",
      links: ["Home", "About", "Contact"],
      action: "Call 0113 496 0000",
    };

    it("puts an ordinary three-link and five-link menu in the bar from 1024 on the standard brand", () => {
      // The reviewers' typical headers: both folded at every width when the
      // estimate assumed the largest text and spacing for every brand.
      expect(menuFitsFrom(solicitors, standard)).toBe("lg");
      expect(menuFitsFrom(bakery, standard)).toBe("lg");
      expect(menuFitsFrom({ ...bakery, links: words(3, "Home") }, standard)).toBe("md");
    });

    it("estimates with the site's own text size and spacing: larger folds later", () => {
      expect(menuFitsFrom(solicitors, largest)).toBe("xl");
      const standardLook = lookOf(standard);
      const largestLook = lookOf(largest);
      expect(standardLook.textSize).toBe(1);
      expect(standardLook.nameSize).toBe(1.375);
      expect(standardLook.gap).toBe(1);
      expect(largestLook.textSize).toBe(1.125);
      expect(largestLook.nameSize).toBe(1.5);
      expect(largestLook.gap).toBe(1.25);
      expect(menuRow(bakery, largestLook, 100)).toBeGreaterThan(
        menuRow(bakery, standardLook, 100) ?? Infinity,
      );
    });

    it("reads every text size and spacing a brand may choose", () => {
      for (const scale of ["compact", "default", "large"] as const) {
        for (const space of ["tight", "normal", "airy"] as const) {
          const look = headerLook({ ...standard, type: { ...standard.type, scale }, space });
          expect(look, `${scale} ${space}`).toBeDefined();
        }
      }
      // A brand read with problems is drawn with the standard values, and estimated with them.
      const damaged = { ...standard, space: "huge" } as unknown as Brand;
      expect(headerLook(damaged)).toEqual(lookOf(standard));
    });

    it("leans further towards folding with the fonts every device has", () => {
      const system = { ...standard, type: { ...standard.type, heading: "system-serif" } };
      expect(lookOf(standard).margin).toBe(1.05);
      expect(lookOf(system).margin).toBe(1.12);
      expect(menuRow(bakery, lookOf(system), 100)).toBeGreaterThan(
        menuRow(bakery, lookOf(standard), 100) ?? Infinity,
      );
    });

    it("has the room of the bar's content at each width and every wider screen, less a scroll bar", () => {
      const look = lookOf(standard);
      // 48rem less a scroll bar (1.0625rem) and the side space there (1.7rem each side).
      expect(roomAt("md", look)).toBeCloseTo(48 - 1.0625 - 3.4);
      expect(roomAt("lg", look)).toBeCloseTo(64 - 1.0625 - 4.2);
      // The bar stops at 72rem and its side space at 2.5rem: 67rem from 80rem on.
      expect(roomAt("xl", look)).toBeCloseTo(67);
      // Roomy spacing: the side space grows to 3.5rem past 80rem, so 65rem, not 65.4.
      expect(roomAt("xl", lookOf(largest))).toBeCloseTo(65);
    });

    it("counts the button's own room: its padding and borders at the brand's spacing", () => {
      expect(lookOf(standard).buttonSpace).toBe(3.25);
      expect(lookOf(largest).buttonSpace).toBe(4);
      const look = lookOf(standard);
      const { action: _action, ...noButton } = bakery;
      const without = menuRow(noButton, look, 100) ?? 0;
      const withButton = menuRow(bakery, look, 100) ?? 0;
      expect(withButton - without).toBeCloseTo(
        (textWidth("Order a cake") * look.textSize + 3.25 + look.gap) * look.margin,
      );
    });

    it("counts a picture character at 1.3em, and what joins or changes it at nothing", () => {
      expect(textWidth("🍰")).toBeCloseTo(1.3);
      // A family: three pictures joined by zero-width joiners, drawn as one.
      expect(textWidth("\u{1f468}\u200d\u{1f469}\u200d\u{1f467}")).toBeCloseTo(1.3);
      // A flag: two regional indicators, drawn as one.
      expect(textWidth("🇬🇧")).toBeCloseTo(1.3);
      expect(textWidth("🇬🇧🇫🇷")).toBeCloseTo(2.6);
      // A variation selector and a skin tone add nothing.
      expect(textWidth("\u2615\ufe0f")).toBeCloseTo(1.3);
      expect(textWidth("👍🏽")).toBeCloseTo(1.3);
      expect(textWidth("⭐⭐⭐⭐⭐")).toBeCloseTo(6.5);
    });

    it("counts Chinese, Japanese and Korean characters at 1.05em, capitals and W wider, accents as their letter", () => {
      expect(textWidth("ケーキのご注文")).toBeCloseTo(7 * 1.05);
      expect(textWidth("메뉴판")).toBeCloseTo(3 * 1.05);
      expect(textWidth("WWWW")).toBeGreaterThan(textWidth("HOLE"));
      expect(textWidth("HOLE")).toBeGreaterThan(textWidth("hole"));
      expect(textWidth("Café")).toBeCloseTo(textWidth("Cafe"));
      expect(textWidth("ภาษาไทย")).toBeCloseTo(7 * 0.7);
    });

    it("lets the name take half the row and wrap once, and folds a name that would need a third line", () => {
      const look = lookOf(standard);
      const room = roomAt("xl", look);
      const long = { ...solicitors, name: "The Kirkstall Crumb Bakery and Celebration Cake Shop" };
      const row = menuRow(long, look, room) ?? Infinity;
      const half = menuRow({ ...long, name: "x" }, look, room) ?? 0;
      // The name counts as half the row, not its full width.
      expect(row - half).toBeCloseTo((room / 2 - textWidth("x") * look.nameSize) * look.margin);
      expect(menuRow({ ...long, name: "W".repeat(60) }, look, roomAt("md", look))).toBeUndefined();
      expect(menuFitsFrom({ ...long, name: "W".repeat(60) }, standard)).not.toBe("md");
    });

    it("is never for a menu too long for the widest bar, or no menu", () => {
      const reviewers = [
        "Home",
        "Our menu and prices",
        "Cake orders",
        "About us",
        "Find us",
        "Gallery of celebration cakes",
        "Opening hours",
        "Wholesale",
      ];
      expect(
        menuFitsFrom(
          {
            layout: "simple",
            name: "x",
            logoWidth: 4,
            links: reviewers,
            action: "Call 0113 496 0000",
          },
          standard,
        ),
      ).toBeUndefined();
      expect(menuFitsFrom({ layout: "simple", name: "x", links: [] }, standard)).toBeUndefined();
      expect(
        menuFitsFrom({ ...bakery, links: words(8, "Opening hours and prices") }, standard),
      ).toBeUndefined();
    });

    it("leaves out the name in the centred layout, where it has a row of its own", () => {
      const look = lookOf(standard);
      const measure = { ...bakery, name: "Siop Goffi a Becws Teuluol Llanfair-ym-Muallt" };
      expect(menuRow({ ...measure, layout: "centred" }, look, 100)).toBeLessThan(
        menuRow({ ...measure, layout: "simple" }, look, 100) ?? 0,
      );
      expect(menuFitsFrom({ ...measure, layout: "centred" }, standard)).toBe("md");
    });

    it("marks the header with it, from the site's brand, so the stylesheet shows the menu in the bar only from there", () => {
      const eight = {
        ...full,
        menu: words(8, "Opening hours and prices").map((label) => ({
          label,
          to: { kind: "url" as const, href: "https://example.com" },
        })),
      };
      const { container, unmount } = renderSample({
        block: headerBlock,
        layout: "simple",
        props: eight,
      });
      expect(container.querySelector("header")?.className).toBe("sb-header sb-header--simple");
      unmount();
      const { logo: _logo, ...noLogo } = full;
      const props = { ...noLogo, name: solicitors.name, menu: full.menu.slice(0, 3) };
      const classIn = (brand: Brand) => {
        const site = { ...makeBakerySite(), brand };
        const markup = sampleMarkup({
          block: headerBlock,
          layout: "simple",
          props,
          mode: "export",
          context: testContext({ site, mode: "export" }),
        });
        return /<header class="([^"]*)"/u.exec(markup)?.[1];
      };
      expect(classIn(standard)).toBe("sb-header sb-header--simple sb-header--inline-lg");
      expect(classIn(largest)).toBe("sb-header sb-header--simple sb-header--inline-xl");
    });
  });

  describe("the menu on phones", () => {
    it("folds into a disclosure whose button, in the owner's own word, names the menu", () => {
      renderSample({
        block: headerBlock,
        layout: "centred",
        props: { ...full, menuButton: "Dewislen" },
      });
      const nav = screen.getByRole("navigation", { name: "Dewislen" });
      const details = nav.querySelector("details");
      const summary = details?.querySelector(":scope > summary");
      expect(summary?.textContent).toBe("Dewislen");
      expect(details?.querySelector("ul")?.querySelectorAll("li a")).toHaveLength(5);
      // No script: the markup holds no handler and no button that needs one.
      expect(nav.querySelector("button, [onclick]")).toBeNull();
    });

    it("opens and closes with the keyboard and the pointer, with no script of its own", async () => {
      const user = userEvent.setup();
      renderSample({ block: headerBlock, layout: "simple", props: full });
      const details = screen.getByRole("navigation", { name: "Menu" }).querySelector("details");
      const summary = details?.querySelector("summary");
      if (!details || !summary) throw new Error("No disclosure");
      expect(details.open).toBe(false);
      // The summary is in the tab order after the home link.
      await user.tab();
      expect(document.activeElement).toBe(screen.getByRole("link", { name: "Kirkstall Crumb" }));
      await user.tab();
      expect(document.activeElement).toBe(summary);
      await user.click(summary);
      expect(details.open).toBe(true);
      await user.click(summary);
      expect(details.open).toBe(false);
    });

    it("leaves the menu and its button out when the menu is empty", () => {
      const { container } = renderSample({
        block: headerBlock,
        layout: "centred",
        props: example("the longest name, in Welsh, with no menu").props,
      });
      expect(container.querySelector("nav, details, summary")).toBeNull();
      expect(screen.getByText(/Siop Goffi/u).className).toBe("sb-header__name");
    });
  });

  describe("the logo", () => {
    it("stands in for the name, which still names the link to the home page", () => {
      renderSample({ block: headerBlock, layout: "simple", props: full });
      const home = screen.getByRole("link", { name: "Kirkstall Crumb" });
      const image = home.querySelector("img");
      expect(image?.getAttribute("src")).toMatch(/^\/pictures\/3f9a[0-9a-f]+\.jpg$/u);
      expect(image?.getAttribute("alt")).toBe("");
      expect(image?.getAttribute("width")).toBe("1600");
      expect(image?.getAttribute("height")).toBe("1067");
      expect(within(home).getByText("Kirkstall Crumb").className).toBe("sb-visually-hidden");
    });

    it("with no file yet, is a placeholder in the builder and leaves the name in words in an export", () => {
      const props = example("a logo still to add, and every kind of link").props;
      const { container } = renderSample({ block: headerBlock, layout: "simple", props });
      expect(container.querySelector(".sb-header__logo.sb-image--missing")?.textContent).toBe(
        "Picture to add: Your logo",
      );

      const markup = sampleMarkup({ block: headerBlock, layout: "simple", props, mode: "export" });
      expect(markup).not.toContain("Picture to add");
      expect(markup).not.toContain("<img");
      expect(markup).toContain('<span class="sb-header__name">Leeds Lawn and Garden Care</span>');
    });
  });

  it("shows the button, which here calls the bakery", () => {
    renderSample({ block: headerBlock, layout: "simple", props: full });
    const button = screen.getByRole("link", { name: "Call 0113 496 0000" });
    expect(button.getAttribute("href")).toBe("tel:01134960000");
    expect(button.className).toBe("sb-link sb-button sb-header__action");
  });

  it("shows a link to a removed page as words in the builder, and leaves it out of an export", () => {
    const props = example("a logo still to add, and every kind of link").props;
    renderSample({ block: headerBlock, layout: "simple", props });
    const gone = screen.getByText("A page that was removed");
    expect(gone.tagName).toBe("SPAN");
    expect(gone.closest("a")).toBeNull();

    const markup = sampleMarkup({ block: headerBlock, layout: "simple", props, mode: "export" });
    expect(markup).not.toContain("A page that was removed");
    expect(markup).toContain('href="https://example.com/blog"');
    expect(markup).toContain('href="mailto:hello@example.com"');
  });

  it("marks every editable field with its path, menu links with their position", () => {
    const { container } = renderSample({ block: headerBlock, layout: "simple", props: full });
    const fields = [...container.querySelectorAll("[data-field]")].map((element) =>
      decodeFieldPath(element.getAttribute("data-field") ?? ""),
    );
    expect(fields).toEqual([
      ["logo"],
      ["name"],
      ["menuButton"],
      ["menu", 0],
      ["menu", 1],
      ["menu", 2],
      ["menu", 3],
      ["menu", 4],
      ["action"],
    ]);
  });
});

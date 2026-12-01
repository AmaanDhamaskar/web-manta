import { makeBakerySite } from "@builder/site-model/fixtures";
import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";

import { decodeFieldPath } from "../../contract/field-path";
import { checkBlock } from "../../testing/check-block";
import { renderSample, sampleMarkup, testContext } from "../../testing/render";
import { headerDefinition } from "./definition";
import { headerFixtures } from "./fixtures";
import { headerBlock } from "./index";
import { menuFitsFrom, menuRow, roomAt } from "./menu-fit";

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
    for (const layout of ["simple", "centred"]) {
      const { container, unmount } = renderSample({ block: headerBlock, layout, props: full });
      expect(container.querySelector("header")?.className).toBe(
        `sb-header sb-header--${layout} sb-header--inline-lg`,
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

  describe("the width the menu sits in the bar from", () => {
    const words = (count: number, label = "About us") => Array.from({ length: count }, () => label);
    const bakery = { layout: "simple" as const, name: "Kirkstall Crumb", action: "Order a cake" };

    it("is the narrowest the name, the menu and the button fit at, leaning towards folding", () => {
      expect(menuFitsFrom({ layout: "simple", name: "Ty", links: words(3, "Home") })).toBe("md");
      expect(menuFitsFrom({ ...bakery, links: words(5) })).toBe("xl");
      expect(menuFitsFrom({ ...bakery, links: words(7) })).toBeUndefined();
    });

    it("leaves out the name in the centred layout, where it has a row of its own", () => {
      const measure = {
        name: "Siop Goffi a Becws Teuluol Llanfair",
        links: words(4),
        action: "Call us",
      };
      expect(menuRow({ ...measure, layout: "centred" })).toBeLessThan(
        menuRow({ ...measure, layout: "simple" }),
      );
      expect(menuFitsFrom({ ...measure, layout: "centred" })).toBe("md");
      expect(menuFitsFrom({ ...measure, layout: "simple" })).toBeUndefined();
    });

    it("has, at the widest, the bar's content less its side space: 65rem, not 72", () => {
      expect(roomAt("md")).toBe(41);
      expect(roomAt("lg")).toBe(57);
      expect(roomAt("xl")).toBe(65);
      // A row of 65 to 72rem, which would wrap at 1280 and 1440, folds.
      const links: string[] = [];
      while (menuRow({ ...bakery, links }) <= 65) links.push("Gallery");
      expect(menuRow({ ...bakery, links })).toBeLessThanOrEqual(72);
      expect(menuFitsFrom({ ...bakery, links })).toBeUndefined();
    });

    it("counts Chinese, Japanese and Korean characters at about 1em, and capitals wider", () => {
      const one = (label: string) => menuRow({ layout: "centred", name: "", links: [label] });
      expect(one("ケーキのご注文")).toBeCloseTo(7 * 1.125 * 1.15);
      expect(one("메뉴판")).toBeCloseTo(3 * 1.125 * 1.15);
      expect(one("WWWW")).toBeGreaterThan(one("HOLE"));
      expect(one("HOLE")).toBeGreaterThan(one("hole"));
      const japanese = ["ホーム", "メニュー", "ケーキのご注文", "私たちについて", "アクセス"];
      expect(
        menuFitsFrom({
          layout: "simple",
          name: "カークストール・クラム",
          links: japanese,
          action: "電話する",
        }),
      ).toBeUndefined();
      expect(
        menuFitsFrom({ layout: "centred", name: "", links: japanese, action: "電話する" }),
      ).toBe("lg");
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
        menuFitsFrom({
          layout: "simple",
          name: "x",
          logoWidth: 4,
          links: reviewers,
          action: "Call 0113 496 0000",
        }),
      ).toBeUndefined();
      expect(menuFitsFrom({ layout: "simple", name: "x", links: [] })).toBeUndefined();
    });

    it("marks the header with it, so the stylesheet shows the menu in the bar only from there", () => {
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
      const short = { name: "Ty", menu: [full.menu[0]], menuButton: "Menu" };
      renderSample({ block: headerBlock, layout: "simple", props: short });
      expect(document.querySelector("header")?.className).toBe(
        "sb-header sb-header--simple sb-header--inline-md",
      );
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

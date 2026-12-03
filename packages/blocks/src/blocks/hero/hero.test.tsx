import {
  contrastRatio,
  passesAA,
  toLabelledJsonSchema,
  validateSection,
  type Brand,
  type Section,
} from "@builder/site-model";
import { makeBakerySite } from "@builder/site-model/fixtures";
import { render, screen } from "@testing-library/react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { siteCatalogue } from "../../components";
import { decodeFieldPath } from "../../contract/field-path";
import { PageRenderer } from "../../render/PageRenderer";
import { checkBlock } from "../../testing/check-block";
import { parseCss } from "../../testing/css-check";
import { renderSample, sampleMarkup, testContext } from "../../testing/render";
import { blockSamples, sampleBrands } from "../../testing/samples";
import { heroDefinition } from "./definition";
import { heroFixtures } from "./fixtures";
import { heroBlock } from "./index";
import { black, blend, heroScrim, luminance, scrimContrast, white, wordsContrast } from "./scrim";
import { heroStyles } from "./styles";

checkBlock(heroBlock);

const full = heroFixtures.full.split;
const example = (name: string) => {
  const found = heroFixtures.examples.find((entry) => entry.name === name);
  if (!found) throw new Error(`No example "${name}"`);
  return found;
};
const layouts = ["split", "centred", "image-behind"] as const;

describe("the hero", () => {
  it("has three layouts, split first, and goes on a page", () => {
    expect(heroDefinition.layouts.map((layout) => layout.id)).toEqual([...layouts]);
    expect(heroDefinition.placement).toBe("page");
  });

  it("starts with words to replace, a button to call and a picture still to choose", () => {
    for (const layout of layouts) {
      expect(heroDefinition.defaults(layout)).toEqual({
        heading: "Your heading goes here",
        text: "Say in a sentence or two why people choose you.",
        action: { label: "Call us", to: { kind: "phone", number: "0113 496 0000" } },
        picture: { alt: "", wanted: "A photo that shows what you do" },
      });
    }
  });

  it("uses none of the words an owner should not have to learn in its labels, help and starting words", () => {
    // Every text an owner reads: the block's and layouts' names, and each field's
    // label, help and starting value (the shared link and picture fields included).
    const shown: string[] = [heroDefinition.label, heroDefinition.description];
    const collect = (value: unknown, owned = false): void => {
      if (typeof value === "string") {
        if (owned) shown.push(value);
      } else if (Array.isArray(value)) {
        value.forEach((item) => collect(item, owned));
      } else if (value !== null && typeof value === "object") {
        for (const [key, inner] of Object.entries(value)) {
          collect(inner, owned || key === "label" || key === "help" || key === "start");
        }
      }
    };
    for (const layout of heroDefinition.layouts) {
      shown.push(layout.label);
      collect(toLabelledJsonSchema(layout.schema));
      collect(heroDefinition.defaults(layout.id), true);
    }
    expect(shown.length).toBeGreaterThan(30);
    // docs/ui-guidelines.md, section 9: the whole "Not" column, and the words
    // for this block's own kind of thing.
    const forbidden = [
      "block",
      "component",
      "module",
      "variant",
      "design system",
      "tokens?",
      "theme",
      "route",
      "assets?",
      "alt text",
      "checkpoints?",
      "snapshots?",
      "commits?",
      "revert",
      "roll back",
      "export",
      "eject",
      "model",
      "LLM",
      "lint",
      "audit",
      "validate",
      "responsive",
      "breakpoints?",
      "provider",
      "JSON",
      "property",
      "hero",
      "CTA",
      "h1",
      "layout",
    ];
    for (const text of shown) {
      for (const word of forbidden) {
        expect(text, word).not.toMatch(new RegExp(`\\b${word}\\b`, "iu"));
      }
    }
  });

  it("draws no paragraph for words under the heading with nothing a person can see", () => {
    for (const text of ["", "   ", "\u200b", "\u00a0\u200f"]) {
      const { container, unmount } = renderSample({
        block: heroBlock,
        layout: "centred",
        props: { ...full, text },
      });
      expect(container.querySelector(".sb-hero__text")).toBeNull();
      unmount();
    }
  });

  describe("a heading with nothing a person can see", () => {
    const section = (layout: (typeof layouts)[number], heading: string) => ({
      id: "sec_hero",
      block: "hero",
      layout,
      props: { ...heroFixtures.full[layout], heading },
    });

    it("is refused in every layout, in words the owner can act on", () => {
      for (const layout of layouts) {
        const checked = validateSection(section(layout, "   "), siteCatalogue.registry, {
          placement: "page",
        });
        expect(checked.ok ? [] : checked.error.problems).toEqual([
          {
            code: "rule",
            path: ["heading"],
            field: "Heading",
            message:
              "“Heading” looks empty: it has only spaces or other characters that can't be seen. Write something in it.",
          },
        ]);
      }
    });

    it("is refused when empty with the site model's own words, once", () => {
      const checked = validateSection(section("split", ""), siteCatalogue.registry, {
        placement: "page",
      });
      expect(checked.ok ? [] : checked.error.problems.map((problem) => problem.message)).toEqual([
        "“Heading” is empty. Write something in it.",
      ]);
    });

    it("needs no hook for the longest words: every generated sample passes its layout", () => {
      expect("longest" in heroFixtures).toBe(false);
      const longest = blockSamples(heroBlock).filter((sample) => sample.kind === "longest");
      expect(longest.length).toBeGreaterThan(0);
      for (const sample of longest) {
        const checked = validateSection(
          { id: "sec_hero", block: "hero", layout: sample.layout, props: sample.props },
          siteCatalogue.registry,
          { placement: "page" },
        );
        expect(checked.ok, `${sample.layout} ${sample.id}`).toBe(true);
      }
    });
  });

  it("names its section by its heading, at level 2 unless it leads the page", () => {
    renderSample({ block: heroBlock, layout: "split", props: full });
    const heading = screen.getByRole("heading", { level: 2, name: full.heading });
    const region = screen.getByRole("region", { name: full.heading });
    expect(region.contains(heading)).toBe(true);
  });

  it("marks each layout with its own class, and every editable field with its path", () => {
    for (const layout of layouts) {
      const { container, unmount } = renderSample({ block: heroBlock, layout, props: full });
      const section = container.querySelector("section");
      expect(section?.classList.contains(`sb-hero--${layout}`)).toBe(true);
      const fields = [...container.querySelectorAll("[data-field]")].map((element) =>
        decodeFieldPath(element.getAttribute("data-field") ?? ""),
      );
      expect(fields).toEqual(
        layout === "image-behind"
          ? // The picture behind the words, then its note for a file that fails.
            [["picture"], ["heading"], ["text"], ["action"], ["secondAction"], ["picture"]]
          : [["heading"], ["text"], ["action"], ["secondAction"], ["picture"]],
      );
      unmount();
    }
  });

  describe("its buttons", () => {
    it("lead where their links say; the second is outlined, not only another colour", () => {
      renderSample({ block: heroBlock, layout: "centred", props: full });
      const first = screen.getByRole("link", { name: "Order a cake" });
      const second = screen.getByRole("link", { name: "See the menu" });
      expect(first.getAttribute("href")).toBe("/cake-orders");
      expect(second.getAttribute("href")).toBe("/menu");
      expect(first.className).toBe("sb-link sb-button sb-hero__action");
      expect(second.className).toBe("sb-link sb-button sb-hero__action sb-hero__action--second");
      const declarations = parseCss(heroStyles).declarations.filter((entry) =>
        entry.selectors.includes(".sb-hero__action--second"),
      );
      expect(declarations).toEqual(
        expect.arrayContaining([
          expect.objectContaining({ property: "background-color", value: "transparent" }),
          expect.objectContaining({ property: "border-color", value: "currentColor" }),
        ]),
      );
    });

    it("are at least 44px each way", () => {
      const sized = parseCss(heroStyles).declarations.filter((entry) =>
        entry.selectors.includes(".sb-hero__action"),
      );
      expect(sized).toEqual(
        expect.arrayContaining([
          expect.objectContaining({ property: "min-width", value: "2.75rem" }),
          expect.objectContaining({ property: "min-height", value: "2.75rem" }),
        ]),
      );
    });

    it("show a link to a removed page as words in the builder, and leave it out of an export", () => {
      const { props, layout } = example(
        "a picture still to add, and a button to a page that was removed",
      );
      renderSample({ block: heroBlock, layout, props });
      const gone = screen.getByText("A page that was removed");
      expect(gone.tagName).toBe("SPAN");
      expect(gone.closest("a")).toBeNull();

      const markup = sampleMarkup({ block: heroBlock, layout, props, mode: "export" });
      expect(markup).not.toContain("A page that was removed");
      expect(markup).toContain('href="tel:01134960000"');
    });

    it("leave the row of buttons out when none leads anywhere in an export", () => {
      const props = { ...full, action: { label: "Gone", to: { kind: "page", pageId: "pg_gone" } } };
      const { secondAction: _second, ...one } = props;
      const markup = sampleMarkup({
        block: heroBlock,
        layout: "split",
        props: one,
        mode: "export",
      });
      expect(markup).not.toContain("sb-hero__actions");
    });
  });

  describe("its picture", () => {
    it("reserves its space, and is described or decorative as the owner says", () => {
      renderSample({ block: heroBlock, layout: "split", props: full });
      const image = screen.getByRole("img", { name: full.picture.alt });
      expect(image.getAttribute("width")).toBe("1600");
      expect(image.getAttribute("height")).toBe("1067");

      const { props, layout } = example("a decorative picture behind a one-word heading");
      const { container } = renderSample({ block: heroBlock, layout, props });
      expect(container.querySelector(".sb-hero__backdrop img")?.getAttribute("alt")).toBe("");
    });

    it("loads lazily, except when the hero leads the page", () => {
      renderSample({ block: heroBlock, layout: "split", props: full });
      expect(document.querySelector("img")?.getAttribute("loading")).toBe("lazy");
    });

    it("with no file yet, is a placeholder in the builder; an export shows the words alone", () => {
      const { props, layout } = example(
        "a picture still to add, and a button to a page that was removed",
      );
      const { container } = renderSample({ block: heroBlock, layout, props });
      expect(container.querySelector(".sb-hero__picture.sb-image--missing")?.textContent).toMatch(
        /^Picture to add: A wide photo of a freshly cut lawn/u,
      );
      expect(container.querySelector("section")?.classList.contains("sb-hero--no-picture")).toBe(
        false,
      );

      const markup = sampleMarkup({ block: heroBlock, layout, props, mode: "export" });
      expect(markup).not.toContain("Picture to add");
      expect(markup).toContain("sb-hero--no-picture");
    });

    it("caps its height beside and below the words, cropping a tall picture rather than squeezing it", () => {
      const rules = parseCss(heroStyles).declarations.filter((entry) =>
        entry.selectors.includes(".sb-hero__picture .sb-image__file"),
      );
      expect(rules.map((rule) => `${rule.property}: ${rule.value}`)).toEqual([
        "max-height: 24rem",
        "object-fit: cover",
        "max-height: 36rem",
      ]);
    });
  });

  describe("the words over a picture", () => {
    const brandOf = (id: string): Brand => {
      const found = sampleBrands.find((entry) => entry.id === id);
      if (!found) throw new Error(`No brand "${id}"`);
      return found.brand;
    };
    const hex = (channels: readonly number[], round: (value: number) => number) =>
      `#${channels.map((channel) => round(channel).toString(16).padStart(2, "0")).join("")}`;
    const rgbOf = (color: string) =>
      [1, 3, 5].map((start) => Number.parseInt(color.slice(start, start + 2), 16)) as [
        number,
        number,
        number,
      ];

    it.each(sampleBrands.map((entry) => [entry.id, entry.brand] as const))(
      "keep AA contrast over a white picture, a black one, the band and a picture that fails, on the %s brand",
      (_id, brand) => {
        const { color, opacity } = heroScrim(brand);
        const words = color === "text" ? brand.color.background : brand.color.text;
        const scrim = color === "text" ? brand.color.text : brand.color.background;
        // Some of the picture still shows through.
        expect(opacity).toBeLessThan(1);
        // Whatever is behind the scrim, every channel lies between black and white;
        // the browser rounds each blended channel either way.
        for (const behind of [white, black, rgbOf(brand.color.surface), rgbOf(scrim)]) {
          for (const round of [Math.floor, Math.ceil]) {
            const drawn = hex(blend(rgbOf(scrim), opacity, behind), round);
            const ratio = contrastRatio(words, drawn);
            if (!ratio.ok) throw new Error("Not a colour");
            expect(passesAA(ratio.value, "text"), `${words} on ${drawn}`).toBe(true);
            expect(luminance(rgbOf(words))).toBeGreaterThan(luminance(rgbOf(drawn)));
          }
        }
      },
    );

    it("uses the brand's darker colour for the scrim and the lighter for the words", () => {
      expect(heroScrim(brandOf("standard")).color).toBe("text");
      expect(heroScrim(brandOf("contrast")).color).toBe("background");
    });

    it("is as see-through as the contrast allows, and no more", () => {
      for (const { brand } of sampleBrands) {
        const { color, opacity } = heroScrim(brand);
        const words = rgbOf(color === "text" ? brand.color.background : brand.color.text);
        const scrim = rgbOf(color === "text" ? brand.color.text : brand.color.background);
        expect(wordsContrast(words, blend(scrim, opacity - 0.01, white))).toBeLessThan(
          scrimContrast,
        );
      }
      expect(scrimContrast).toBeGreaterThanOrEqual(4.5);
      // The standard brand: about two thirds dark.
      expect(heroScrim(brandOf("standard")).opacity).toBe(0.64);
    });

    it("is solid for a brand whose two colours are too close for any lighter scrim", () => {
      const standard = brandOf("standard");
      const close = { ...standard, color: { ...standard.color, text: "#808080" } };
      expect(heroScrim(close)).toEqual({ color: "text", opacity: 1 });
    });

    it("are drawn with the scrim the brand needs, over the picture and under the words", () => {
      for (const id of ["standard", "contrast"]) {
        const brand = brandOf(id);
        const site = { ...makeBakerySite(), brand };
        const { container, unmount } = renderSample({
          block: heroBlock,
          layout: "image-behind",
          props: full,
          context: testContext({ site }),
        });
        const section = container.querySelector("section");
        const scrim = heroScrim(brand);
        expect(section?.classList.contains(`sb-hero--scrim-${scrim.color}`)).toBe(true);
        const layer = container.querySelector<HTMLElement>(".sb-hero__scrim");
        expect(layer?.style.opacity).toBe(String(scrim.opacity));
        expect(layer?.getAttribute("aria-hidden")).toBe("true");
        // In order: the picture, the scrim, the words.
        expect([...(section?.children ?? [])].map((child) => child.className)).toEqual([
          "sb-image sb-hero__backdrop",
          "sb-hero__scrim",
          "sb-hero__inner",
        ]);
        unmount();
      }
    });

    it("take the lighter colour and the scrim the darker in the stylesheet, focus rings and hovered buttons too", () => {
      const rules = parseCss(heroStyles).declarations.map(
        (entry) => `${entry.selectors.join(", ")} { ${entry.property}: ${entry.value} }`,
      );
      expect(rules).toEqual(
        expect.arrayContaining([
          ".sb-hero--scrim-text { background-color: var(--site-color-text) }",
          ".sb-hero--scrim-text { color: var(--site-color-background) }",
          ".sb-hero--scrim-text .sb-hero__scrim { background-color: var(--site-color-text) }",
          ".sb-hero--scrim-background { background-color: var(--site-color-background) }",
          ".sb-hero--scrim-background { color: var(--site-color-text) }",
          ".sb-hero--scrim-background .sb-hero__scrim { background-color: var(--site-color-background) }",
          ".sb-hero--image-behind .sb-hero__text { color: inherit }",
          ".sb-hero__action--second { color: inherit }",
          ".sb-hero--scrim-text .sb-hero__action:focus-visible { outline-color: var(--site-color-background) }",
          ".sb-hero--scrim-background .sb-hero__action:focus-visible { outline-color: var(--site-color-text) }",
          ".sb-hero--scrim-text .sb-hero__action:hover { background-color: var(--site-color-background) }",
          ".sb-hero--scrim-text .sb-hero__action:hover { color: var(--site-color-text) }",
          ".sb-hero--scrim-text .sb-hero__action { border-color: var(--site-color-background) }",
          ".sb-hero--scrim-background .sb-hero__action { border-color: var(--site-color-text) }",
        ]),
      );
      // Nothing else in the stylesheet sets a colour inside the image-behind layout.
      const colours = parseCss(heroStyles).declarations.filter(
        (entry) =>
          /color/u.test(entry.property) &&
          entry.selectors.some((selector) => /image-behind|scrim|backdrop/u.test(selector)),
      );
      for (const entry of colours) {
        expect(entry.value, entry.selectors.join(", ")).toMatch(
          /^var\(--site-color-(?:text|background)\)$|^inherit$|^transparent$/u,
        );
      }
    });

    it("with no file to show, are on a solid band, with the picture still to add below the buttons in the builder", () => {
      const { props, layout } = example("a picture still to add, behind the words");
      const { container } = renderSample({ block: heroBlock, layout, props });
      const section = container.querySelector("section");
      expect(section?.classList.contains("sb-hero--no-picture")).toBe(true);
      expect(container.querySelector(".sb-hero__scrim, .sb-hero__backdrop")).toBeNull();
      const inner = container.querySelector(".sb-hero__inner");
      expect([...(inner?.children ?? [])].map((child) => child.className)).toEqual([
        "sb-hero__words",
        "sb-image sb-hero__picture sb-hero__picture--to-add sb-image--missing",
      ]);

      const markup = sampleMarkup({ block: heroBlock, layout, props, mode: "export" });
      expect(markup).toContain("sb-hero--no-picture");
      expect(markup).not.toContain("sb-image");
      // A file that is gone is the same.
      const gone = example(
        "a German heading of one long word, behind a picture whose file is gone",
      );
      const goneMarkup = sampleMarkup({
        block: heroBlock,
        layout: gone.layout,
        props: gone.props,
        mode: "export",
      });
      expect(goneMarkup).toContain("sb-hero--no-picture");
      expect(goneMarkup).not.toContain("<img");
    });

    it("in the builder, say below the buttons when the file behind them fails, never under the words", () => {
      const { container } = renderSample({ block: heroBlock, layout: "image-behind", props: full });
      const inner = container.querySelector(".sb-hero__inner");
      const note = inner?.lastElementChild;
      expect(note?.className).toBe(
        "sb-image sb-hero__picture sb-hero__picture--to-add sb-image--note",
      );
      expect(note?.hasAttribute("hidden")).toBe(true);
      expect(note?.textContent).toBe(
        `This picture didn't load. Add it again: ${full.picture?.alt}`,
      );
      const markup = sampleMarkup({
        block: heroBlock,
        layout: "image-behind",
        props: full,
        mode: "export",
      });
      expect(markup).not.toContain("sb-image--note");
      // The stylesheet: the backdrop's own panel is not drawn; the note is, while the file fails.
      const rules = parseCss(heroStyles).declarations.map(
        (entry) => `${entry.selectors.join(", ")} { ${entry.property}: ${entry.value} }`,
      );
      expect(rules).toEqual(
        expect.arrayContaining([
          ".sb-hero__backdrop > .sb-image__file[hidden] + .sb-image__fallback { display: none }",
          ".sb-hero:has(> .sb-hero__backdrop > .sb-image__file[hidden]) .sb-image--note { display: flex }",
        ]),
      );
    });

    it("hide a failed file's own words under the hero's words in an export", () => {
      const rules = parseCss(heroStyles).declarations.map(
        (entry) => `${entry.selectors.join(", ")} { ${entry.property}: ${entry.value} }`,
      );
      expect(rules).toContain(".sb-hero__backdrop .sb-image__file { color: transparent }");
    });
  });

  describe("on a page", () => {
    const hero = (id: string, heading: string, extra: Partial<Section> = {}): Section =>
      ({
        id,
        block: "hero",
        layout: "split",
        props: { ...full, heading },
        ...extra,
      }) as Section;

    function renderPage(sections: Section[], mode: "builder" | "export" = "builder") {
      const site = makeBakerySite();
      const page = { ...site.pages[0], sections } as (typeof site.pages)[number];
      const element = (
        <PageRenderer
          page={page}
          context={testContext({ site, page, mode })}
          catalogue={siteCatalogue}
        />
      );
      return { element, page };
    }

    it("is the page's one h1 when it is the first section shown, and h2 after it", () => {
      const { element } = renderPage([
        hero("sec_hiddenhero", "Hidden", { hidden: true }),
        { id: "sec_broken", block: "hero", layout: "split", props: {} } as Section,
        hero("sec_first", "First"),
        hero("sec_second", "Second"),
      ]);
      render(element);
      expect(screen.getAllByRole("heading", { level: 1 }).map((h) => h.textContent)).toEqual([
        "First",
      ]);
      expect(screen.getAllByRole("heading", { level: 2 }).map((h) => h.textContent)).toEqual([
        "Second",
      ]);
      const first = screen.getByRole("region", { name: "First" });
      expect(first.querySelector("img")?.getAttribute("loading")).toBe("eager");
      const second = screen.getByRole("region", { name: "Second" });
      expect(second.querySelector("img")?.getAttribute("loading")).toBe("lazy");
    });

    it("leaves out a hero whose heading is only spaces, so the next section shown leads the page", () => {
      const { element } = renderPage(
        [hero("sec_blank", "   "), hero("sec_first", "First")],
        "export",
      );
      const markup = renderToStaticMarkup(element);
      expect(markup).not.toContain("sec_blank");
      expect(markup.match(/<h1[^>]*>[^<]*<\/h1>/gu)).toEqual([
        '<h1 id="sec_first-heading" class="sb-hero__heading">First</h1>',
      ]);
    });

    it("chooses the same h1 in an export", () => {
      const { element } = renderPage(
        [
          hero("sec_hiddenhero", "Hidden", { hidden: true }),
          { id: "sec_broken", block: "hero", layout: "split", props: {} } as Section,
          hero("sec_first", "First"),
          hero("sec_second", "Second"),
        ],
        "export",
      );
      const markup = renderToStaticMarkup(element);
      expect(markup.match(/<h1[^>]*>[^<]*<\/h1>/gu)).toEqual([
        '<h1 id="sec_first-heading" class="sb-hero__heading">First</h1>',
      ]);
      expect(markup).toContain('<h2 id="sec_second-heading" class="sb-hero__heading">Second</h2>');
    });
  });
});

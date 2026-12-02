import { assetIdSchema, pageIdSchema, type Image, type Link } from "@builder/site-model";
// Testing Library's `act`, not React's: with React's, these tests printed "The
// current testing environment is not configured to support act(...)".
import { act, fireEvent, render, screen } from "@testing-library/react";
import { hydrateRoot, type Root } from "react-dom/client";
import { renderToStaticMarkup, renderToString } from "react-dom/server";
import { afterEach, describe, expect, it } from "vitest";

import { scanAccessibility } from "../testing/accessibility";
import { testContext } from "../testing/render";
import { SiteImage } from "./SiteImage";
import { SiteLink } from "./SiteLink";
import { primitiveStyles } from "./styles";

const shopfront: Image = {
  assetId: assetIdSchema.parse("ast_shopfront"),
  alt: "The green shop front",
  wanted: "The shop front in the morning",
};
const toBePlaced: Image = { alt: "", wanted: "A tray of loaves" };

describe("SiteImage", () => {
  it("shows the file from the caller's address, with its description and its stored size", () => {
    const { container } = render(
      <SiteImage picture={shopfront} context={testContext()} field={["picture"]} />,
    );
    const image = screen.getByRole("img", { name: "The green shop front" });
    expect(image.getAttribute("src")).toMatch(/^\/pictures\/3f9a[0-9a-f]{60}\.jpg$/u);
    expect(image.getAttribute("width")).toBe("1600");
    expect(image.getAttribute("height")).toBe("1067");
    expect(image.getAttribute("loading")).toBe("lazy");
    expect(container.firstElementChild?.getAttribute("data-field")).toBe('["picture"]');
  });

  it("is not read aloud when it is only decoration, or when the block says so", () => {
    const { container, rerender } = render(
      <SiteImage
        picture={{ ...shopfront, alt: "", decorative: true }}
        context={testContext()}
        field={["picture"]}
      />,
    );
    expect(container.querySelector("img")?.getAttribute("alt")).toBe("");
    rerender(
      <SiteImage picture={shopfront} context={testContext()} field={["picture"]} decorative />,
    );
    expect(container.querySelector("img")?.getAttribute("alt")).toBe("");
  });

  it("with no file, shows the builder a placeholder saying what the picture should show, shaped as asked", async () => {
    const { container } = render(
      <SiteImage
        picture={toBePlaced}
        context={testContext()}
        field={["picture"]}
        placeholderRatio={2}
      />,
    );
    expect(
      screen.getByRole("img", { name: "Picture to add: A tray of loaves" }),
    ).toBeInTheDocument();
    const box = container.querySelector(".sb-image--missing");
    expect(box?.getAttribute("style")).toBe("aspect-ratio: 2 / 1;");
    expect(box?.getAttribute("data-field")).toBe('["picture"]');
    expect(container.querySelector("img")).toBeNull();
    expect(await scanAccessibility(container)).toEqual([]);
  });

  it("with no file, a file the site lacks, or one the caller cannot serve, shows nothing in an export", () => {
    const exportContext = testContext({ mode: "export" });
    const gone: Image = { assetId: assetIdSchema.parse("ast_gone"), alt: "Gone" };
    for (const picture of [toBePlaced, gone]) {
      expect(
        renderToStaticMarkup(<SiteImage picture={picture} context={exportContext} field={["p"]} />),
      ).toBe("");
    }
    const cannotServe = { ...exportContext, pictureAddress: () => undefined };
    expect(
      renderToStaticMarkup(<SiteImage picture={shopfront} context={cannotServe} field={["p"]} />),
    ).toBe("");
  });

  it("in an export, writes the picture alone: no placeholder, no handler, no editing attribute", () => {
    const markup = renderToStaticMarkup(
      <SiteImage
        picture={shopfront}
        context={testContext({ mode: "export" })}
        field={["picture"]}
      />,
    );
    expect(markup).toMatch(
      /^<span class="sb-image"><img class="sb-image__file" src="\/pictures\/3f9a[0-9a-f]+\.jpg" alt="The green shop front" width="1600" height="1067" loading="lazy" decoding="async"\/><\/span>$/u,
    );
  });

  it("asks for a picture at the top of the page at once, which React also preloads", () => {
    // React 19 adds a preload for an image that is not lazy; rendering a whole
    // document puts it in the head.
    const markup = renderToStaticMarkup(
      <SiteImage
        picture={shopfront}
        context={testContext({ mode: "export" })}
        field={["picture"]}
        eager
      />,
    );
    expect(markup).toMatch(
      /^<link rel="preload" as="image" href="\/pictures\/3f9a[0-9a-f]+\.jpg"\/><span class="sb-image"><img [^>]*loading="eager"/u,
    );
  });

  it("in the builder, hides a file that fails to load under a panel saying so, and shows a file that loads again", () => {
    const { container } = render(
      <SiteImage picture={shopfront} context={testContext()} field={["picture"]} />,
    );
    const image = container.querySelector("img");
    if (!image) throw new Error("No picture");
    const fallback = container.querySelector(".sb-image__fallback");
    expect(image.hidden).toBe(false);
    fireEvent.error(image);
    expect(image.hidden).toBe(true);
    // The stylesheet shows the fallback's panel over a hidden file.
    expect(image.nextElementSibling).toBe(fallback);
    expect(fallback?.getAttribute("style")).toBeNull();
    expect(
      screen.getByRole("img", {
        name: "This picture didn't load. Add it again: The green shop front",
      }),
    ).toBe(fallback?.firstElementChild);
    // A good file put in its place.
    fireEvent.load(image);
    expect(image.hidden).toBe(false);
  });

  it("names a failed picture by its description, else by what it should show, else says only what to do", () => {
    const words = (picture: Image, decorative = false) => {
      const { container, unmount } = render(
        <SiteImage
          picture={picture}
          context={testContext()}
          field={["picture"]}
          decorative={decorative}
        />,
      );
      const panel = container.querySelector(".sb-image__fallback .sb-image__placeholder");
      const found = {
        text: panel?.textContent,
        hidden: panel?.getAttribute("aria-hidden") === "true",
      };
      unmount();
      return found;
    };
    expect(words({ ...shopfront, alt: "  " })).toEqual({
      text: "This picture didn't load. Add it again: The shop front in the morning",
      hidden: false,
    });
    expect(
      words({ assetId: assetIdSchema.parse("ast_shopfront"), alt: "", decorative: true }),
    ).toEqual({
      text: "This picture didn't load. Add it again.",
      hidden: true,
    });
    // A logo the block marks as decoration shows its description, and is not read aloud.
    expect(words(shopfront, true)).toEqual({
      text: "This picture didn't load. Add it again: The green shop front",
      hidden: true,
    });
  });

  it("draws, when asked, only a hidden note for its file failing, for a picture behind other content", async () => {
    const { container } = render(
      <SiteImage
        picture={shopfront}
        context={testContext()}
        field={["picture"]}
        className="x"
        placeholderRatio={4}
        failedFileNote
      />,
    );
    const note = container.firstElementChild;
    expect(note?.className).toBe("sb-image x sb-image--note");
    expect(note?.hasAttribute("hidden")).toBe(true);
    expect(note?.getAttribute("style")).toBe("aspect-ratio: 4 / 1;");
    expect(note?.getAttribute("data-field")).toBe('["picture"]');
    expect(note?.querySelector("img")).toBeNull();
    expect(note?.querySelector(".sb-image__placeholder")?.getAttribute("aria-label")).toBe(
      "This picture didn't load. Add it again: The green shop front",
    );
    expect(await scanAccessibility(container)).toEqual([]);
    // Nothing in an export, nor for a picture with no file to fail.
    for (const [picture, mode] of [
      [shopfront, "export"],
      [toBePlaced, "builder"],
    ] as const) {
      expect(
        renderToStaticMarkup(
          <SiteImage
            picture={picture}
            context={testContext({ mode })}
            field={["p"]}
            failedFileNote
          />,
        ),
      ).toBe("");
    }
  });
});

describe("SiteImage drawn on the server, then hydrated", () => {
  // jsdom loads no file, so each test sets the file's `complete` and
  // `naturalWidth` itself, before hydrating, to what Chromium reports for it
  // (docs/decisions.md, M2-T16): a file that failed, true and 0; one still
  // loading, false and 0; one that loaded, true and its width. The primitives'
  // stylesheet is on the page, so what is read aloud is what it shows.
  const undo: (() => void)[] = [];
  afterEach(() => {
    for (const step of undo.splice(0).reverse()) step();
  });

  function hydrateWithFile(
    file: { complete: boolean; naturalWidth: number },
    mode: "builder" | "export" = "builder",
  ) {
    const style = document.createElement("style");
    style.textContent = primitiveStyles;
    document.head.append(style);
    const picture = (
      <SiteImage picture={shopfront} context={testContext({ mode })} field={["picture"]} />
    );
    const container = document.createElement("div");
    container.innerHTML = renderToString(picture);
    document.body.append(container);
    const image = container.querySelector("img");
    if (!image) throw new Error("No picture");
    // What the browser knew of the file before the page's scripts ran.
    Object.defineProperty(image, "complete", { configurable: true, value: file.complete });
    Object.defineProperty(image, "naturalWidth", { configurable: true, value: file.naturalWidth });
    const errors: unknown[] = [];
    let root: Root | undefined;
    act(() => {
      root = hydrateRoot(container, picture, { onRecoverableError: (error) => errors.push(error) });
    });
    undo.push(() => {
      act(() => root?.unmount());
      container.remove();
      style.remove();
    });
    return { image, errors };
  }

  const failedWords = "This picture didn't load. Add it again: The green shop front";

  it("hides a file that had already failed, uncovering the panel saying so", () => {
    const { image, errors } = hydrateWithFile({ complete: true, naturalWidth: 0 });
    expect(errors).toEqual([]);
    expect(image.hidden).toBe(true);
    expect(getComputedStyle(image).visibility).toBe("hidden");
    expect(screen.queryByRole("img", { name: "The green shop front" })).toBeNull();
    expect(screen.getByRole("img", { name: failedWords })).toHaveTextContent(failedWords);
    // React heard nothing of the failure: a good file put in its place is shown again.
    fireEvent.load(image);
    expect(image.hidden).toBe(false);
  });

  it("leaves a file still loading, or one that loaded, shown", () => {
    for (const file of [
      { complete: false, naturalWidth: 0 },
      { complete: true, naturalWidth: 1600 },
    ]) {
      const { image, errors } = hydrateWithFile(file);
      expect(errors).toEqual([]);
      expect(image.hidden).toBe(false);
      expect(screen.getByRole("img", { name: "The green shop front" })).toBe(image);
      expect(screen.queryByRole("img", { name: failedWords })).toBeNull();
      // Hydrated: the picture hears the error event from now on.
      fireEvent.error(image);
      expect(image.hidden).toBe(true);
      for (const step of undo.splice(0).reverse()) step();
    }
  });

  it("in export markup, hydrated, leaves a file that had already failed as it is: the check is the builder's", () => {
    const { image, errors } = hydrateWithFile({ complete: true, naturalWidth: 0 }, "export");
    expect(errors).toEqual([]);
    expect(image.hidden).toBe(false);
    expect(screen.getByRole("img", { name: "The green shop front" })).toBe(image);
  });
});

describe("SiteLink", () => {
  const toMenu: Link = {
    label: "Our menu",
    to: { kind: "page", pageId: pageIdSchema.parse("pg_menu") },
  };

  it("leads where its target says, with its words, marking the current page", () => {
    const { container } = render(
      <SiteLink
        link={toMenu}
        context={testContext({ page: testContext().site.pages[1] })}
        field={["menu", 1]}
        className="x"
      />,
    );
    const link = screen.getByRole("link", { name: "Our menu" });
    expect(link.getAttribute("href")).toBe("/menu");
    expect(link.getAttribute("aria-current")).toBe("page");
    expect(link.className).toBe("sb-link x");
    expect(container.firstElementChild?.getAttribute("data-field")).toBe('["menu",1]');
  });

  it("is words, not a link, when its target leads nowhere", () => {
    const gone: Link = {
      label: "Old page",
      to: { kind: "page", pageId: pageIdSchema.parse("pg_gone") },
    };
    const markup = renderToStaticMarkup(
      <SiteLink link={gone} context={testContext({ mode: "export" })} field={["a"]} />,
    );
    expect(markup).toBe('<span class="sb-link sb-link--inert">Old page</span>');
  });

  it("shows other content in place of its words when given some", () => {
    render(
      <SiteLink link={toMenu} context={testContext()} field={["a"]}>
        <span>See what we bake</span>
      </SiteLink>,
    );
    expect(screen.getByRole("link", { name: "See what we bake" }).getAttribute("href")).toBe(
      "/menu",
    );
  });

  it("writes no editing attribute in an export", () => {
    const markup = renderToStaticMarkup(
      <SiteLink link={toMenu} context={testContext({ mode: "export" })} field={["a"]} />,
    );
    expect(markup).toBe('<a class="sb-link" href="/menu">Our menu</a>');
  });
});

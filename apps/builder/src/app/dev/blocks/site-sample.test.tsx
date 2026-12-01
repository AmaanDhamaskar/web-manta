import { headerFixtures } from "@builder/blocks/components";
import { sampleBrand } from "@builder/blocks/definitions";
import { render } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { SiteSample } from "./site-sample";

const brandOf = (id: string) => {
  const found = sampleBrand(id);
  if (!found) throw new Error(`No brand "${id}"`);
  return found.brand;
};

describe("SiteSample", () => {
  it("draws one section inside the site's root, with the brand's variables on it", () => {
    const { container } = render(
      <SiteSample
        type="header"
        layout="simple"
        props={headerFixtures.full.simple}
        brand={brandOf("contrast")}
        mode="builder"
      />,
    );
    const root = container.querySelector(".sb-site");
    expect(root?.getAttribute("lang")).toBe("en-GB");
    expect((root as HTMLElement | null)?.style.getPropertyValue("--site-color-background")).toBe(
      "#15181d",
    );
    expect(root?.querySelectorAll(".sb-section")).toHaveLength(1);
    expect(root?.querySelector("header.sb-header--simple")).not.toBeNull();
    // A header is not inside <main>; builder markup carries the editing attributes.
    expect(root?.querySelector("main")).toBeNull();
    expect(root?.querySelector('[data-node-id="sec_sample"]')).not.toBeNull();
    expect(root?.querySelector("[data-field]")).not.toBeNull();
    // The logo's file is drawn: the sample's pictures have files.
    expect(root?.querySelector(".sb-header__logo img")?.getAttribute("src")).toMatch(
      /^data:image\/svg\+xml,/u,
    );
  });

  it("writes no editing attributes in export markup", () => {
    const { container } = render(
      <SiteSample
        type="header"
        layout="centred"
        props={headerFixtures.full.centred}
        brand={brandOf("standard")}
        mode="export"
      />,
    );
    expect(container.querySelector("header.sb-header--centred")).not.toBeNull();
    expect(container.querySelector("[data-node-id], [data-field]")).toBeNull();
  });

  it("shows a placeholder in builder markup, and nothing in an export, for content its layout refuses", () => {
    const refused = { name: "", menu: [], menuButton: "Menu" };
    const builder = render(
      <SiteSample
        type="header"
        layout="simple"
        props={refused}
        brand={brandOf("standard")}
        mode="builder"
      />,
    );
    expect(builder.container.querySelector(".sb-placeholder")).not.toBeNull();
    builder.unmount();
    const exported = render(
      <SiteSample
        type="header"
        layout="simple"
        props={refused}
        brand={brandOf("standard")}
        mode="export"
      />,
    );
    expect(exported.container.querySelector(".sb-site")?.children).toHaveLength(0);
  });
});

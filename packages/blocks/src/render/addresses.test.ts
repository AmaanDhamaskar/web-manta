import {
  assetIdSchema,
  pageIdSchema,
  sectionIdSchema,
  type LinkTarget,
  type Page,
} from "@builder/site-model";
import { makeBakerySite } from "@builder/site-model/fixtures";
import { describe, expect, it } from "vitest";

import { testContext } from "../testing/render";
import { isCurrentPage, linkHref, pictureSource } from "./addresses";

const page = (id: string): LinkTarget => ({ kind: "page", pageId: pageIdSchema.parse(id) });
const section = (id: string): LinkTarget => ({
  kind: "section",
  sectionId: sectionIdSchema.parse(id),
});

describe("linkHref", () => {
  const context = testContext();

  it("leads to a page of the site through the caller's page addresses", () => {
    expect(linkHref(page("pg_home"), context)).toBe("/");
    expect(linkHref(page("pg_cakes"), context)).toBe("/cake-orders");
  });

  it("leads to a section: on the page shown, by its anchor; on another page, after that page's address", () => {
    const onCakes = testContext({ page: context.site.pages[2] as Page });
    expect(linkHref(section("sec_cakesorder"), onCakes)).toBe("#sec_cakesorder");
    expect(linkHref(section("sec_cakesorder"), context)).toBe("/cake-orders#sec_cakesorder");
  });

  it("leads nowhere for a page or section the site does not have, a hidden section, or the shared header", () => {
    expect(linkHref(page("pg_gone"), context)).toBeUndefined();
    expect(linkHref(section("sec_gone"), context)).toBeUndefined();
    expect(linkHref(section("sec_homexmas"), context)).toBeUndefined(); // hidden
    expect(linkHref(section("sec_header"), context)).toBeUndefined();
    expect(linkHref(section("sec_footer"), context)).toBeUndefined();
  });

  it("writes web addresses as they are, phone numbers after tel: without spaces, email after mailto:", () => {
    expect(linkHref({ kind: "url", href: "https://example.com/a?b=1#c" }, context)).toBe(
      "https://example.com/a?b=1#c",
    );
    expect(linkHref({ kind: "phone", number: "(0113) 496 0000" }, context)).toBe(
      "tel:(0113)4960000",
    );
    expect(linkHref({ kind: "phone", number: "+44 113 496 0000" }, context)).toBe(
      "tel:+441134960000",
    );
    expect(linkHref({ kind: "email", address: "hello@example.com" }, context)).toBe(
      "mailto:hello@example.com",
    );
  });

  it("checks every address from content with isSafeLinkAddress, whatever the field's schema said", () => {
    const sneaky = [
      { kind: "url", href: "javascript:alert(1)" },
      { kind: "url", href: " https://example.com" },
      { kind: "url", href: "//evil.example" },
      { kind: "url", href: "data:text/html,<script>alert(1)</script>" },
      { kind: "phone", number: "1; javascript:alert(1)" },
      { kind: "email", address: "a@example.com?subject=x" },
    ] as unknown as LinkTarget[];
    for (const target of sneaky)
      expect(linkHref(target, context), JSON.stringify(target)).toBeUndefined();
  });

  it("refuses a page address with a scheme isSafeLinkAddress refuses, and never throws", () => {
    const evil = { ...context, pageAddress: () => "javascript:alert(1)" };
    expect(linkHref(page("pg_menu"), evil)).toBeUndefined();
    expect(linkHref(section("sec_cakesorder"), evil)).toBeUndefined();
    const elsewhere = { ...context, pageAddress: () => "https://example.com/menu" };
    expect(linkHref(page("pg_menu"), elsewhere)).toBe("https://example.com/menu");
    const throwing = {
      ...context,
      pageAddress: () => {
        throw new Error("no");
      },
    };
    expect(linkHref(page("pg_menu"), throwing)).toBeUndefined();
    expect(linkHref({ kind: "elsewhere" } as unknown as LinkTarget, context)).toBeUndefined();
    expect(linkHref(null as unknown as LinkTarget, context)).toBeUndefined();
  });

  it("refuses a page address with whitespace or a control character anywhere, which could hide a scheme", () => {
    for (const address of [
      " javascript:alert(1)",
      "\tjavascript:alert(1)",
      "\u0000javascript:alert(1)",
      "\u001fjavascript:alert(1)",
      "java\tscript:alert(1)",
      "java\nscript:alert(1)",
      "java\rscript:alert(1)",
      "/\t/evil.example",
      "/menu ",
      "/me\u007fnu",
      "\u00a0/menu",
      "/menu\u3000",
    ]) {
      const odd = { ...context, pageAddress: () => address };
      expect(linkHref(page("pg_menu"), odd), JSON.stringify(address)).toBeUndefined();
      expect(linkHref(section("sec_cakesorder"), odd), JSON.stringify(address)).toBeUndefined();
    }
  });

  it("refuses a page address that starts with two slashes, forward or back, which leads to another site", () => {
    for (const address of [
      "//evil.example",
      "/\\evil.example",
      "\\\\evil.example",
      "\\/evil.example",
    ]) {
      const odd = { ...context, pageAddress: () => address };
      expect(linkHref(page("pg_menu"), odd), address).toBeUndefined();
      expect(linkHref(section("sec_cakesorder"), odd), address).toBeUndefined();
    }
    // One slash, a relative path or a place on the page is the site's own.
    for (const address of ["/menu", "\\menu", "../menu/", "./", "#page-menu"]) {
      const own = { ...context, pageAddress: () => address };
      expect(linkHref(page("pg_menu"), own)).toBe(address);
      expect(linkHref(section("sec_cakesorder"), own)).toBe(`${address}#sec_cakesorder`);
    }
  });
});

describe("isCurrentPage", () => {
  it("is true only for a link to the page being shown", () => {
    const context = testContext();
    expect(isCurrentPage(page("pg_home"), context)).toBe(true);
    expect(isCurrentPage(page("pg_menu"), context)).toBe(false);
    expect(isCurrentPage(section("sec_homebaked"), context)).toBe(false);
  });
});

describe("pictureSource", () => {
  const shopfront = assetIdSchema.parse("ast_shopfront");

  it("gives the caller's address and the stored width and height for a picture with a file", () => {
    expect(pictureSource({ assetId: shopfront, alt: "Shop" }, testContext())).toEqual({
      src: "/pictures/3f9a1c0e5b7d2468ace013579bdf2468ace013579bdf2468ace013579bdf2468.jpg",
      width: 1600,
      height: 1067,
    });
  });

  it("gives nothing for a picture with no file, a file the site does not have, or one the caller cannot serve", () => {
    const context = testContext();
    expect(pictureSource({ alt: "" }, context)).toBeUndefined();
    expect(
      pictureSource({ assetId: assetIdSchema.parse("ast_gone"), alt: "" }, context),
    ).toBeUndefined();
    expect(
      pictureSource(
        { assetId: shopfront, alt: "" },
        { ...context, pictureAddress: () => undefined },
      ),
    ).toBeUndefined();
    expect(
      pictureSource(
        { assetId: shopfront, alt: "" },
        { ...context, pictureAddress: () => "javascript:x" },
      ),
    ).toBeUndefined();
    const site = makeBakerySite();
    expect(
      pictureSource(
        { assetId: shopfront, alt: "" },
        testContext({ site: { ...site, assets: {} } }),
      ),
    ).toBeUndefined();
  });
});

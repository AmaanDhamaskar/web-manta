// Two fixture sites, valid against the test registry and for the site
// invariants (docs/site-model.md, "Invariants"), with readable fixed ids.
//
//   makeBakerySite()   the bakery in Leeds from scenario S1: five pages, links
//                      between pages and to a section, one picture with a file and
//                      some without, a picture that is only decoration and two
//                      whose description is still missing, formatted text with a
//                      link, a footer with a bare email and web address, a hidden
//                      section and one unconfirmed fact.
//   makeMinimalSite()  one page with one section, whose picture is decoration,
//                      and a footer with a bare email and web address.
//
// Each `make…` function returns a fresh copy that a test may change freely.
// `bakerySite` and `minimalSite` are frozen copies for tests that only read.

import type { Brand } from "../schema/brand";
import type { Brief } from "../schema/brief";
import { siteSchema, type Site } from "../schema/site";

export function makeTestBrand(): Brand {
  return {
    locked: false,
    color: {
      background: "#fffaf3",
      surface: "#ffffff",
      text: "#2b2118",
      mutedText: "#5f5040",
      primary: "#8a3b12",
      onPrimary: "#ffffff",
      accent: "#d9a441",
      border: "#e6d8c6",
    },
    type: { heading: "test-serif", body: "test-sans", scale: "default" },
    space: "normal",
    radius: "small",
    voice: { tone: "Warm and down to earth", avoid: ["artisanal", "curated"] },
  };
}

export function makeBakeryBrief(): Brief {
  return {
    description: "A neighbourhood bakery in Leeds that takes cake orders by phone",
    businessType: "bakery",
    location: "Leeds",
    goals: ["calls", "orders"],
    audience: "Neighbours and families planning a celebration",
    tone: "Friendly and relaxed",
    pack: "restaurant",
  };
}

const style = (spacing: "tight" | "normal" | "airy" = "normal", highlight = false) => ({
  spacing,
  highlight,
});

const page = (pageId: string, label: string) => ({ label, to: { kind: "page", pageId } });

function bakeryRaw(): unknown {
  return {
    schemaVersion: 1,
    id: "site_bakery",
    name: "Kirkstall Crumb",
    language: "en-GB",
    brief: makeBakeryBrief(),
    brand: makeTestBrand(),
    shared: {
      header: {
        id: "sec_header",
        block: "test-masthead",
        layout: "bar",
        props: {
          siteTitle: "Kirkstall Crumb",
          menu: [
            page("pg_home", "Home"),
            page("pg_menu", "Menu"),
            page("pg_cakes", "Cake orders"),
            page("pg_about", "About us"),
            page("pg_contact", "Find us"),
          ],
        },
      },
      footer: {
        id: "sec_footer",
        block: "test-baseboard",
        layout: "plain",
        props: {
          note: "**Kirkstall Crumb**, 12 Abbey Road, Leeds. Open Tuesday to Sunday. [Call us](tel:01134960000) or [book a tasting](https://example.com/book).",
          contact: { label: "Call 0113 496 0000", to: { kind: "phone", number: "0113 496 0000" } },
          messagesTo: "orders@example.com",
          bookingPage: "https://example.com/book",
        },
      },
    },
    pages: [
      {
        id: "pg_home",
        slug: "",
        title: "Home",
        description:
          "Fresh bread every morning and celebration cakes made to order in Kirkstall, Leeds.",
        sections: [
          {
            id: "sec_homehero",
            block: "test-showcase",
            layout: "split",
            props: {
              heading: "Fresh bread and celebration cakes in Leeds",
              body: "Baked every morning in Kirkstall. Cakes made to order: *call us* to plan yours.",
              picture: {
                assetId: "ast_shopfront",
                alt: "The bakery's green shop front on a sunny morning",
              },
              action: page("pg_cakes", "Order a cake"),
              style: style("airy", true),
              side: "right",
            },
          },
          {
            id: "sec_homebaked",
            block: "test-showcase",
            layout: "stacked",
            props: {
              heading: "Baked this morning",
              body: "Our loaves are ready from 7am.",
              picture: {
                alt: "A tray of sourdough loaves",
                wanted: "A close photo of loaves cooling on a rack",
              },
              action: page("pg_menu", "See the menu"),
              style: style(),
              items: [
                { title: "Sourdough", detail: "Slow-proved over two days.", tags: ["Vegan"] },
                { title: "Seeded rye", detail: "Dense and nutty.", tags: [] },
              ],
            },
          },
          {
            id: "sec_homexmas",
            block: "test-showcase",
            layout: "stacked",
            hidden: true,
            props: {
              heading: "Christmas orders",
              body: "Order your Christmas cake by 1 December.",
              picture: { alt: "", wanted: "A decorated Christmas cake" },
              style: style("tight"),
              items: [],
            },
          },
        ],
      },
      {
        id: "pg_menu",
        slug: "menu",
        title: "Menu",
        description: "Bread, pastries and cakes baked fresh every day.",
        sections: [
          {
            id: "sec_menubread",
            block: "test-showcase",
            layout: "stacked",
            props: {
              heading: "Bread and pastries",
              body: "Everything is baked on the premises.",
              picture: { alt: "Pastries on the counter", wanted: "Croissants on the counter" },
              action: {
                label: "Order a cake",
                to: { kind: "section", sectionId: "sec_cakesorder" },
              },
              style: style(),
              items: [
                { title: "Sourdough loaf", detail: "Our everyday loaf.", price: 4.5, tags: [] },
                {
                  title: "Croissant",
                  detail: "Butter, flaky, warm.",
                  price: 2.2,
                  tags: ["Fresh", "Warm"],
                },
                { title: "Cinnamon bun", detail: "A Saturday favourite.", tags: ["Saturday"] },
              ],
            },
          },
        ],
      },
      {
        id: "pg_cakes",
        slug: "cake-orders",
        title: "Cake orders",
        description: "Birthday, wedding and celebration cakes made to order. Call to order yours.",
        sections: [
          {
            id: "sec_cakesorder",
            block: "test-showcase",
            layout: "stacked",
            props: {
              heading: "Order a celebration cake",
              body: "Tell us the date, the size and the flavour. We need a week's notice.",
              picture: { alt: "", wanted: "A tiered birthday cake with fresh flowers" },
              action: { label: "Call to order", to: { kind: "phone", number: "0113 496 0000" } },
              style: style("normal", true),
              items: [
                { title: "Birthday cakes", detail: "Any flavour, any size.", tags: [] },
                { title: "Wedding cakes", detail: "Come in for a tasting first.", tags: [] },
              ],
            },
          },
        ],
      },
      {
        id: "pg_about",
        slug: "about",
        title: "About us",
        description: "A family bakery in Kirkstall since 2009.",
        sections: [
          {
            id: "sec_aboutstory",
            block: "test-showcase",
            layout: "split",
            props: {
              heading: "A family bakery",
              body: "We opened in 2009 with one oven and a lot of flour.",
              picture: { alt: "The bakers at work", wanted: "The two of us at the oven" },
              action: {
                label: "Read about us in the paper",
                to: { kind: "url", href: "https://example.com/news/kirkstall-crumb" },
              },
              style: style(),
              side: "left",
            },
          },
        ],
      },
      {
        id: "pg_contact",
        slug: "contact",
        title: "Find us",
        description: "Our address, opening times and how to get in touch.",
        sections: [
          {
            id: "sec_contactvisit",
            block: "test-showcase",
            layout: "stacked",
            props: {
              heading: "Come and see us",
              body: "12 Abbey Road, Kirkstall, Leeds.",
              // Only decoration: the text beside it already says where the shop is.
              picture: { alt: "", decorative: true, wanted: "The street outside the shop" },
              action: {
                label: "Email us",
                to: { kind: "email", address: "hello@example.com" },
              },
              style: style(),
              items: [
                { title: "Tuesday to Friday", detail: "7am to 4pm", tags: [] },
                { title: "Saturday and Sunday", detail: "8am to 2pm", tags: [] },
              ],
            },
          },
        ],
      },
    ],
    assets: {
      ast_shopfront: {
        id: "ast_shopfront",
        hash: "3f9a1c0e5b7d2468ace013579bdf2468ace013579bdf2468ace013579bdf2468",
        type: "image/jpeg",
        width: 1600,
        height: 1067,
        bytes: 245760,
        name: "shop-front.jpg",
      },
    },
    unconfirmed: [
      {
        id: "fact_loafprice",
        sectionId: "sec_menubread",
        path: ["items", 0, "price"],
        reason:
          "The brief didn't give prices, so the AI suggested a usual price for a sourdough loaf.",
      },
    ],
  };
}

function minimalRaw(): unknown {
  return {
    schemaVersion: 1,
    id: "site_minimal",
    name: "Plain Page",
    language: "en",
    brief: { description: "A single page for a local piano teacher", goals: [] },
    brand: makeTestBrand(),
    shared: {
      header: {
        id: "sec_top",
        block: "test-masthead",
        layout: "bar",
        props: { siteTitle: "Plain Page", menu: [] },
      },
      footer: {
        id: "sec_bottom",
        block: "test-baseboard",
        layout: "plain",
        props: {
          note: "Piano lessons in Leeds.",
          messagesTo: "lessons@example.com",
          bookingPage: "https://example.com/lessons",
        },
      },
    },
    pages: [
      {
        id: "pg_only",
        slug: "",
        title: "Home",
        description: "",
        sections: [
          {
            id: "sec_welcome",
            block: "test-showcase",
            layout: "stacked",
            props: {
              heading: "Piano lessons for all ages",
              body: "",
              picture: { alt: "", decorative: true },
              style: { spacing: "normal", highlight: false },
              items: [],
            },
          },
        ],
      },
    ],
    assets: {},
    unconfirmed: [],
  };
}

/** A fresh copy of the bakery site. */
export const makeBakerySite = (): Site => siteSchema.parse(bakeryRaw());

/** A fresh copy of the minimal site. */
export const makeMinimalSite = (): Site => siteSchema.parse(minimalRaw());

/** Freezes a value and everything inside it, so a test that changes it fails loudly. */
function freezeDeep<T>(value: T): T {
  if (typeof value === "object" && value !== null && !Object.isFrozen(value)) {
    Object.freeze(value);
    for (const inner of Object.values(value)) freezeDeep(inner);
  }
  return value;
}

/** The bakery site, frozen: read it, or call `makeBakerySite()` for a copy to change. */
export const bakerySite: Site = freezeDeep(makeBakerySite());

/** The minimal site, frozen: read it, or call `makeMinimalSite()` for a copy to change. */
export const minimalSite: Site = freezeDeep(makeMinimalSite());

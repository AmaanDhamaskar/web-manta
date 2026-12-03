// The header's sample content: what its tests and the block gallery render. The
// links and the picture are the bakery fixture site's (see `BlockFixtures`).

import type * as z from "zod";

import type { BlockFixtures } from "../../contract/types";
import type { headerDefinition } from "./definition";

type HeaderInput = z.input<(typeof headerDefinition.layouts)[number]["schema"]>;

const page = (pageId: string, label: string) => ({
  label,
  to: { kind: "page" as const, pageId },
});

/** Every optional field present, and an item in the menu. */
const full: HeaderInput = {
  name: "Kirkstall Crumb",
  logo: { assetId: "ast_shopfront", alt: "Kirkstall Crumb", wanted: "The bakery's logo" },
  menu: [
    page("pg_home", "Home"),
    page("pg_menu", "Menu"),
    page("pg_cakes", "Cake orders"),
    page("pg_about", "About us"),
    page("pg_contact", "Find us"),
  ],
  menuButton: "Menu",
  action: { label: "Call 0113 496 0000", to: { kind: "phone", number: "0113 496 0000" } },
};

/** The bakery's own header: its name in words, its pages and a button to call. */
const bakery: HeaderInput = {
  name: "Kirkstall Crumb",
  menu: full.menu,
  menuButton: "Menu",
  action: { label: "Order a cake", to: { kind: "section" as const, sectionId: "sec_cakesorder" } },
};

export const headerFixtures: BlockFixtures<typeof headerDefinition.layouts> = {
  full: { simple: full, centred: full },
  examples: [
    { name: "a bakery, name in words", layout: "simple", props: bakery },
    { name: "a bakery, centred", layout: "centred", props: bakery },
    {
      name: "a logo still to add, and every kind of link",
      layout: "simple",
      props: {
        name: "Leeds Lawn and Garden Care",
        logo: { alt: "", wanted: "Your logo" },
        menu: [
          page("pg_home", "Home"),
          { label: "Our blog", to: { kind: "url", href: "https://example.com/blog" } },
          { label: "Email us", to: { kind: "email", address: "hello@example.com" } },
          page("pg_gone", "A page that was removed"),
        ],
        menuButton: "Menu",
      },
    },
    {
      name: "the longest name, in Welsh, with no menu",
      layout: "centred",
      props: {
        name: "Siop Goffi a Becws Teuluol Llanfair-ym-Muallt ger yr Afon Wy",
        menu: [],
        menuButton: "Dewislen",
      },
    },
  ],
};

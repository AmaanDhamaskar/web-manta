// The hero's sample content: what its tests and the block gallery render. The
// links and the picture are the bakery fixture site's (see `BlockFixtures`);
// `ast_missing` is a picture the site does not have, as a file that is gone.

import type * as z from "zod";

import type { BlockFixtures } from "../../contract/types";
import type { heroDefinition, heroSplitSchema } from "./definition";

/** The split layout's content, which every layout takes (the picture is optional only when centred). */
type HeroInput = z.input<typeof heroSplitSchema>;

const page = (pageId: string, label: string) => ({
  label,
  to: { kind: "page" as const, pageId },
});

const shopFront = {
  assetId: "ast_shopfront",
  alt: "The bakery's green shop front on a sunny morning",
} as const;

/** Every optional field present: both buttons, the words under the heading, a described picture. */
const full: HeroInput = {
  heading: "Fresh bread and celebration cakes in Kirkstall",
  text: "Baked every morning in Leeds since 1998. Order a cake for your celebration, or call in for a warm loaf.",
  action: page("pg_cakes", "Order a cake"),
  secondAction: page("pg_menu", "See the menu"),
  picture: shopFront,
};

/**
 * A note of what a picture still to add should show, at its 300-character limit,
 * with an unbroken web address in it: the builder's placeholder must hold it all.
 */
const longNote = {
  alt: "",
  wanted:
    "The shop front in the morning, with the awning down and the bread in the window, like the one at https://www.example.com/photos/kirkstall-crumb-shop-front-in-the-morning-light-with-the-awning-down.jpg; taken from across the road so the whole sign shows, with the door open and a queue waiting outside",
};

const withLongNote = {
  heading: "Kirkstall Crumb",
  text: "Sourdough, rye and cakes made to order, baked every morning.",
  action: page("pg_cakes", "Order a cake"),
  secondAction: page("pg_menu", "See the menu"),
  picture: longNote,
};

export const heroFixtures: BlockFixtures<typeof heroDefinition.layouts> = {
  full: { split: full, centred: full, "image-behind": full },
  examples: [
    {
      name: "a bakery, one button to call",
      layout: "split",
      props: {
        heading: "Kirkstall Crumb",
        text: "Sourdough, rye and cakes made to order, baked every morning.",
        action: { label: "Call 0113 496 0000", to: { kind: "phone", number: "0113 496 0000" } },
        picture: shopFront,
      },
    },
    {
      name: "a solicitor, words only",
      layout: "centred",
      props: {
        heading: "Family law, explained plainly",
        text: "Smith & Daughters have helped families in Leeds through divorce, care and adoption for forty years.",
        action: {
          label: "Book a free first call",
          to: { kind: "url", href: "https://example.com/book" },
        },
        secondAction: { label: "Email us", to: { kind: "email", address: "hello@example.com" } },
      },
    },
    {
      name: "a decorative picture behind a one-word heading",
      layout: "image-behind",
      props: {
        heading: "Bread.",
        action: page("pg_menu", "See today's loaves"),
        picture: { assetId: "ast_shopfront", alt: "", decorative: true },
      },
    },
    {
      name: "a German heading of one long word, behind a picture whose file is gone",
      layout: "image-behind",
      props: {
        heading: "Hochzeitstortenbestellungsberatungstermin",
        text: "Vereinbaren Sie einen Termin für Ihre Hochzeitstorte.",
        action: { label: "Termin vereinbaren", to: { kind: "phone", number: "0113 496 0000" } },
        secondAction: page("pg_about", "Über uns"),
        picture: { assetId: "ast_missing", alt: "Eine dreistöckige Hochzeitstorte" },
      },
    },
    {
      name: "a picture still to add, and a button to a page that was removed",
      layout: "split",
      props: {
        heading: "Garden care across Leeds",
        text: "Lawns, hedges and borders, kept tidy all year.",
        action: page("pg_gone", "A page that was removed"),
        secondAction: { label: "Call us", to: { kind: "phone", number: "0113 496 0000" } },
        picture: {
          alt: "",
          wanted:
            "A wide photo of a freshly cut lawn with neat stripes, a trimmed hedge behind it and a flower border in bloom, taken on a bright morning",
        },
      },
    },
    {
      name: "a picture still to add, behind the words",
      layout: "image-behind",
      props: {
        heading: "ケーキのご注文はお気軽に",
        text: "誕生日や結婚式のケーキを、ご希望に合わせてお作りします。",
        action: page("pg_cakes", "ケーキを注文する"),
        secondAction: page("pg_contact", "お店の場所"),
        picture: { alt: "", wanted: "The cake counter, seen from the door" },
      },
    },
    { name: "the longest note for a picture still to add", layout: "split", props: withLongNote },
    {
      name: "the longest note for a picture still to add, centred",
      layout: "centred",
      props: withLongNote,
    },
    {
      name: "the longest note for a picture still to add, behind the words",
      layout: "image-behind",
      props: withLongNote,
    },
  ],
};

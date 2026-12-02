// Addresses a link may lead to: one allow-list for web, email and phone addresses,
// shared by the `Link` value, the bare web and email address values, and whatever
// turns text into a link (formatted text, the checks, the exports), so nothing can
// carry an address a `Link` would refuse (docs/site-model.md, "Link addresses").
//
// It only accepts or refuses: nothing here changes what was written.

import * as z from "zod";

import { fieldMeta } from "./labels";
import { limits } from "./limits";

/** Characters refused anywhere in a web address: whitespace, control, format and other invisible characters. */
const unseen = String.raw`\s\p{Cc}\p{Cf}\p{Default_Ignorable_Code_Point}`;

/** One character of a host name: a letter, a digit or a combining mark (any script), or a hyphen. */
const hostCharacter = String.raw`(?:(?!\p{Default_Ignorable_Code_Point})[\p{L}\p{Nd}\p{M}-])`;

/** A host name: two or more labels joined by dots, the last starting with a letter. */
const hostName = String.raw`(?:${hostCharacter}+\.)+(?!\p{Default_Ignorable_Code_Point})\p{L}${hostCharacter}*`;

/** A number from 0 to 255, written without leading zeros. */
const ipv4Part = String.raw`(?:25[0-5]|2[0-4][0-9]|1[0-9][0-9]|[1-9]?[0-9])`;

/**
 * A web address as a link may hold it: `http://` or `https://` (any mix of
 * capitals), the host, an optional port, then, after a `/`, `?` or `#`, the rest.
 * - The host is an allow-list: a name made of letters, digits and combining marks
 *   of any script and hyphens, in labels joined by dots (the last starting with a
 *   letter); four numbers from 0 to 255 (an IPv4 address); or an IPv6 address in
 *   brackets. Nothing else: no `%`, no `@` (a user name before the host hides where
 *   an address goes), no symbol or punctuation that could look like a slash or a
 *   dot, and no invisible character.
 * - The port is up to five digits.
 * - Anywhere: no whitespace, control characters, format characters (zero-width and
 *   direction marks) or other invisible characters (Unicode's default-ignorable
 *   ones, such as the combining grapheme joiner and variation selectors), and no
 *   backslash, which browsers read as a slash and other programs do not. Browsers
 *   delete tabs and line breaks and ignore leading spaces, and an invisible
 *   character can hide what an address says. This also keeps Zod's web-address
 *   check from trimming or stripping the text, which it does as it reads.
 * Letters that look like others (a name written in another alphabet) are letters,
 * and are not detected. Every repetition is followed by a character it cannot
 * hold, so matching takes time in proportion to the length of the text. The
 * scheme is spelled out letter by letter rather than with a flag, so the pattern
 * means the same in the JSON Schema given to the AI.
 */
const webAddressPattern = new RegExp(
  String.raw`^[hH][tT][tT][pP][sS]?://(?:${hostName}|(?:${ipv4Part}\.){3}${ipv4Part}|\[[0-9A-Fa-f:.]+\])(?::[0-9]{1,5})?(?:[/?#][^${unseen}\\]*)?$`,
  "u",
);

/** Strips the anchors from one of Zod's patterns, to use it inside another. */
const inner = (pattern: RegExp): string => pattern.source.replace(/^\^/u, "").replace(/\$$/u, "");

/**
 * The host as the browser reads it (lowercase, international names in their
 * `xn--` form, an IPv6 address in brackets): a domain name whose top-level name is
 * two or more of the letters A to Z (so not `localhost`, `example.c`, `пример.рф`
 * or `example.xn--p1ai`), whose labels neither start nor end with a hyphen and are
 * at most 63 characters, up to 253 in all; an IPv4 address; or an IPv6 address.
 */
const parsedHost = new RegExp(
  `^(?:${inner(z.regexes.domain)}|${inner(z.regexes.ipv4)}|\\[(?:${inner(z.regexes.ipv6)})\\])$`,
);

/**
 * A bare web address: the full address of a web page (http or https, with a
 * domain name such as `example.com`, or an IP address), with no label and no
 * choice of kind. For a booking page, a map, a form's destination. A field built
 * from it is recognised as itself by the field check and described as a
 * `webAddress`; it parses to exactly what was written. Use `linkSchema` for words
 * people click.
 */
export const webAddressSchema = z
  .string()
  .max(limits.url)
  // `abort`: text the pattern refuses is not read by the check after it, so one
  // wrong address gives one problem, not two.
  .regex(webAddressPattern, { abort: true })
  // After the pattern, which refuses everything this check would trim or strip:
  // it refuses what the browser cannot read (a port over 65535, an IPv6 address
  // that is not one) and a host that, as the browser reads it, is neither an IP
  // address nor a domain name `parsedHost` accepts.
  .check(z.url({ protocol: z.regexes.httpProtocol, hostname: parsedHost }))
  .register(fieldMeta, {
    kind: "webAddress",
    label: "Web address",
    help: "The full address of the web page, starting with https://.",
  });

/**
 * A bare email address, such as `hello@example.com`, with no label and no choice
 * of kind: where a contact form's messages go. Recognised as itself by the field
 * check and described as an `emailAddress`; it parses to exactly what was written.
 */
export const emailAddressSchema = z
  .string()
  .max(limits.email)
  .check(z.email())
  .register(fieldMeta, {
    kind: "emailAddress",
    label: "Email address",
    help: "The address messages should go to, such as hello@example.com.",
  });

/**
 * A phone number as people write it: an optional leading "+", then digits,
 * spaces, brackets and hyphens, starting with a digit or "(" and ending with a
 * digit, with 7 to 15 digits in all ("(0113) 496 0000", "+44 113 496 0000").
 */
const phonePattern = /^(?=(?:[^0-9]*[0-9]){7,15}[^0-9]*$)\+?[0-9(][0-9 ()-]*[0-9]$/u;

/** A phone number as a link's phone target holds it. */
export const phoneNumberSchema = z.string().max(limits.phone).regex(phonePattern);

/** A scheme at the very start of an address: letters, then a colon. */
const schemePattern = /^([A-Za-z]+):/u;

/**
 * Whether `address` is safe to put in a link (an `href`): a web address
 * (`https://…` or `http://…`), an email address after `mailto:`, or a phone number
 * after `tel:`, each by exactly the rule a `Link` applies to that kind, so the two
 * can never disagree. The scheme may be in any mix of capitals.
 *
 * Everything else is refused: other schemes (`javascript:`, `data:`, `vbscript:`,
 * `file:`, `ftp:`…), addresses with no scheme (`example.com`, `/menu`, `#top`),
 * protocol-relative ones (`//example.com`), and anything with a control
 * character or an invisible character anywhere, leading ones included, since
 * browsers skip those and would read a scheme behind them. Whitespace is refused
 * everywhere too, but for the plain spaces the phone rule allows inside a phone
 * number, after its first digit or opening bracket and before its last digit
 * (`tel:+44 113 496 0000`, not `tel:+ 44…`); a tab, a non-breaking space or a
 * space at either end is refused there as well. A web address's
 * host is an allow-list (see `webAddressPattern`). An email address takes nothing
 * after it (`?subject=…`). A percent-encoded character is allowed only in a web
 * address's path, query or fragment; it is never decoded here, and a scheme cannot
 * be percent-encoded, since a `%` before the first colon leaves no scheme to accept.
 *
 * For formatted text (its renderer), the checks and the exports. Links to the
 * site's own pages and sections are made by id with a `Link`, not by address.
 * Pure: it only answers, and never throws, whatever it is given.
 */
export function isSafeLinkAddress(address: unknown): boolean {
  if (typeof address !== "string") return false;
  const scheme = schemePattern.exec(address)?.[1]?.toLowerCase();
  const rest = scheme === undefined ? "" : address.slice(scheme.length + 1);
  switch (scheme) {
    case "http":
    case "https":
      return webAddressSchema.safeParse(address).success;
    case "mailto":
      return emailAddressSchema.safeParse(rest).success;
    case "tel":
      return phoneNumberSchema.safeParse(rest).success;
    default:
      return false;
  }
}

export type WebAddress = z.infer<typeof webAddressSchema>;
export type EmailAddress = z.infer<typeof emailAddressSchema>;

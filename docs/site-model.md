# The site model

**A site is a typed tree, and the only way to change it is an operation.** The editor, the AI, undo, the checks and the exports all depend on that being true without exception.

The shapes below are the design. `packages/site-model` holds the real Zod schemas; where they differ after M1, this file is updated to match.

## Shape

```ts
type Site = {
  schemaVersion: 1;
  id: SiteId;
  name: string;                     // 1–80 characters
  language: string;                 // BCP 47, e.g. "en-GB"
  brief: Brief;                     // what the owner told us; kept so later AI runs stay grounded
  brand: Brand;
  shared: { header: Section; footer: Section };   // rendered on every page
  pages: Page[];                    // 1–30; array order is navigation order
  assets: Record<AssetId, Asset>;   // each filed under its own id
  unconfirmed: UnconfirmedFact[];   // things the AI invented that the owner has not confirmed
};

type Brief = {
  description: string;              // the owner's own words
  businessType?: string;
  location?: string;
  goals: string[];                  // "calls", "bookings", "orders", "leads"…
  audience?: string;
  tone?: string;
  pack?: "restaurant" | "salon" | "home-services";
};

type Page = {
  id: PageId;
  slug: string;                     // "" for the home page; unique
  title: string;
  description: string;              // for search results; may be ""
  sections: Section[];              // up to 40
};

type Section = {
  id: SectionId;
  block: string;                    // a block type in the registry, e.g. "hero"
  layout: string;                   // one of that block's layouts, e.g. "split"
  props: unknown;                   // validated against the layout's schema through the registry
  hidden?: boolean;
};

type Brand = {
  locked: boolean;                  // when true, AI operations on the brand are rejected
  color: {
    background: Color; surface: Color; text: Color; mutedText: Color;
    primary: Color; onPrimary: Color; accent: Color; border: Color;
  };
  type: { heading: FontId; body: FontId; scale: "compact" | "default" | "large" };
  space: "tight" | "normal" | "airy";
  radius: "none" | "small" | "medium" | "large";
  voice: { tone: string; avoid: string[] };
};

type Color = string;                // "#" and six lowercase hex digits: "#1f6f5c"
type FontId = string;               // an id from the font list blocks own: "source-serif-4"

type Asset = {
  id: AssetId;
  hash: string;                     // SHA-256 of the file, 64 lowercase hex digits
  type: "image/jpeg" | "image/png" | "image/webp" | "image/gif";   // read from the content
  width: number; height: number;    // pixels
  bytes: number;                    // up to 20 MB
  name: string;                     // the file's name when uploaded, shown to the owner
};
```

Every type is inferred from its Zod schema (`siteSchema`, `pageSchema`, `sectionSchema`, `brandSchema`, `briefSchema`, `assetSchema`, `unconfirmedFactSchema`); there are no hand-written copies. **What is accepted is stored exactly as it was written.** Undo, stored transactions and the browser's working copy depend on it. `parseWith` (which `parseSite` and `createEmptySite` use) and `validateSection` never hand the caller's value to a schema: they parse a private deep copy, compare the result with the untouched original by deep strict equality, and on success return the caller's own value. So validating never changes what the caller holds, whatever a schema does (even one that edits the copy it reads), and what is returned is certainly what was written. When it is accepted, the caller's value has been read exactly twice, once to copy it and once to compare; whatever is checked after that (a section's block, layout and properties) is taken from the validated result, never read from the caller's value again. (A value that fails its schema is looked at again only at the place of each problem whose value is missing or of the wrong kind, without any risk of a throw, to tell a missing field from a wrong one; everything else a message needs, such as the limit it names, is read from the private copy that was parsed.) A result that differs from the original in any way is refused with the code `changed-by-reading`, and a schema that throws with `reading-failed`: both are faults in the builder, and the message says so ("couldn't be saved… Try again" for something being saved, "couldn't be opened… Reload the page to try again" for a site being opened). Input is expected to be what `JSON.parse` or structured clone produces. Refused as an ordinary problem with its path: array subclasses, sparse arrays and arrays with extra properties; dates, maps, sets, boxed primitives, class instances, functions and any other object that is not a plain object or array; nesting deeper than 256 levels (a value that contains itself included); and an own `__proto__` key, which `JSON.parse` can create and Zod would silently drop. `-0` is refused too, wherever it is, because saving and reloading turns it into `0` (`JSON.parse` can make one, `JSON.stringify` writes it as `0`). In a value that passes a schema built only from the fields `findFieldProblems` accepts (a block's properties) it can only be in a number field, so it is that field's problem, named by its label ("“Price” isn't filled in correctly"); where a schema holds anything at all (`z.unknown()`, as a section's properties do when `parseSite` reads a whole site) it is named by the closest label around it. Each is reported after the schema's own problems, every `-0` in one round (at most 20, in the order they appear), leaving out one at or under a place that already has a problem, so a `-0` inside a key that does not belong is one problem, the key. Finding them is one walk over the private copy, made before the parse, and choosing which to report walks that and the problems' paths together once, so the cost stays linear in the input however many there are. Every number field of every block gets this without its author doing anything. An object with no prototype is read as a plain object. Own symbol keys and non-enumerable keys are not looked at, and a property defined by a getter is read as its value. None of these functions throws, whatever the input, a schema, a rule's message function or the registry does: a getter or proxy that throws, a rule or a rule's message function that throws, a result that throws when compared, and, for `validateSection`, a registry whose `get()` or block definition throws and options that throw, all give `reading-failed`. A rule's message that is not text counts as no message, and every step of a problem's path is a string or a number. The site's own schemas are built only from checks that leave a value alone (patterns, lengths, bounds, choices); Zod's web-address check trims and strips tabs as it reads, so web addresses refuse spaces and control characters before that check runs.

- **Strict.** Every object rejects a key it does not name. Anything an AI or a damaged file adds is an error, never kept and never dropped silently.
- **Bounded.** Every string and list has an upper limit (`limits` in `schema/limits.ts`): a site name 80 characters, a slug 60, a page title 80, a search description 300, 30 pages, 40 sections a page, 500 pictures, 500 unconfirmed facts, formatted text 5,000 characters. A runaway reply cannot make an unbounded site.
- **Slugs** are `""` for the home page, otherwise lowercase letters and digits in words joined by single hyphens (`cake-orders`).
- **Language** is checked in the common BCP 47 form: two or three lowercase letters, then subtags of 2–8 letters or digits (`en`, `en-GB`, `zh-Hant-TW`).
- **Colours** have one notation, so contrast can be computed from the string directly, every export writes it unchanged (CSS, the Tailwind theme, token JSON), and two equal colours are always the same string. No alpha: contrast against an unknown backdrop is undefined.
- **Fonts.** This package does not know the font list. `FontId` is only a lowercase hyphenated name here; `packages/blocks` owns the list and offers it through `BlockRegistry.fonts()`, so whatever checks a site against a registry can check its fonts too.
- **Assets.** The model keeps what the preview needs to serve a picture, the exports need to copy it, and the checks need to reason about it; never its bytes. The file is stored under the project's `assets/` folder as `assetFileName(asset)`: its hash and the extension for its type (`3f9a…68.jpg`). SVG is not accepted in v0: it can carry script.
- `Section.props` stays `unknown` here, because the site schema cannot know the blocks. `validateSection` checks it through a registry.

`parseSite(value)` parses a whole site (from disk, from a request) and returns the site or its problems in plain language (see "Problems" below). It does not check section properties or anything across nodes; those are the invariants'. Like every value read, a site holding input that cannot be stored as written (a `-0`, a `Map`) is refused even inside a section's properties.

**One way in.** `parseWith`, `parseSite` and `validateSection` are the only ways the package reads a value to accept it, and `createEmptySite` builds on them. Each of these three copies the input privately, contains every throw, and compares the result with what was given. The steps they are made of (explaining Zod's issues, comparing two values) are not exported: a caller who ran `safeParse` itself and explained the issues afterwards would read Zod's lazily built error outside any guard, and a rule's message function could throw at them. Two more functions read a value only to answer a question about it, and accept nothing: `isSafeLinkAddress` (is this text safe as a link's address?) and `isMissingDescription` (is this picture's description missing?). They neither copy nor compare: `isSafeLinkAddress` refuses anything that is not text before reading it, and `isMissingDescription` reads a picture's `alt` and `decorative` once each; each answers, and never throws, whatever it is given (below).

What each exported function may throw, exactly:

- `parseWith`, `parseSite`, `validateSection`, `createEmptySite` never throw (above). `getAtPath` and `hasPath` never throw either: a value that throws when read is "not found".
- `createRegistry` throws on a faulty block definition: that is its job, at start-up.
- `choice` throws on a mistake in the choice it is given (below), when the block file is loaded.
- The field readers (`findFieldProblems`, `describeFields`, `describeFieldAt`, `labelAlong`, `startingValueAt`, `readFieldMeta`, `toLabelledJsonSchema`), `field`, `describeTweak` and `layoutOf` read a block author's schema or definition and do not guard against it: a schema whose getter or method throws makes them throw, as a mistake in a definition should, when the blocks are loaded. `createRegistry` reads every layout with `findFieldProblems`, and its starting content and starting values with the same read `validateSection` uses, so a schema that throws when read is refused when the registry is made, not met later. Inside `parseWith` and `validateSection` the readers run within the guard. A starting value is read guarded by `field`, `describeFields`, `describeFieldAt`, `startingValueAt` and `readFieldMeta`, which contain a value that throws when copied (they keep it as given, or report no starting value). `toLabelledJsonSchema` does not: for a schema holding a starting value that cannot be written as JSON (a getter that throws, a value that contains itself) it throws ("Error converting schema to JSON"). `createRegistry` refuses such a block, so this only happens for a schema that was never registered.
- `newId` and a ref mapper's `define` throw for a random source that breaks its contract (a number outside [0, 1), or the same id fifty times). A ref mapper's `resolve`, which walks an operation from the AI before any schema reads it, never throws: it reads the value once, guarded, into a private copy with the readers' own copier, and walks the copy, so a getter or proxy that throws gives `reading-failed` and anything that is not plain data `not-plain` (see "Ids").
- `applyOp`, `touches`, `factsClearedBy` and `readOperation` never throw, whatever the operation, the site or the registry does (see "Operations"). A `ReadOperation`'s constructor throws when anything but `readOperation` calls it, which is what keeps one from being forged.
- `applyTransaction`, `openTransaction`, `addOperation`, `closeTransaction`, `stopTransaction`, `undo`, `redo`, `historyCursor`, `replayTransaction`, `createVersion`, `restoreVersion`, `parseTransaction` and `parseVersion` never throw, whatever they are given. The `OpenTransaction` constructor, like `ReadOperation`'s, throws when anything but the history's own functions calls it, which is what keeps an open transaction from being forged (see "Transactions and history").
- `checkInvariants`, `walkSection`, `walkSite`, `isWithinScope`, `contrastRatio` and `passesAA` never throw, whatever they are given (see "Invariants" and "Scope and locality").
- `isSafeLinkAddress` never throws, whatever it is given: anything that is not text (an object, a proxy, an object whose text says an address) is refused, `false`, before it is read. `isMissingDescription` never throws either: it answers `true` only for a picture it can read (an object whose `alt` is text), and `false` for anything else (`null`, a number, an object without a text `alt`, a getter or proxy that throws).
- The id guards (`isPageId`, `kindOfId`…) only ask Zod whether a value is text of a pattern, which runs none of the value's code. `pathsEqual` and `pathStartsWith` compare paths, `assetFileName` formats an asset the caller has already validated, and `seededRandom`, `systemRandom`, `ok` and `fail` take no value to read; none of them is guarded. The fixtures' functions take no input.

### Shared value types

Blocks build their property schemas from these (`linkSchema`, `imageSchema`, `richTextSchema`, `webAddressSchema`, `emailAddressSchema`), so links, pictures, text and addresses behave the same everywhere.

```ts
type Link = {
  label: string;                    // 1–80 characters, not all of them spaces or line breaks
  to:
    | { kind: "page"; pageId: PageId }
    | { kind: "section"; sectionId: SectionId }
    | { kind: "url"; href: WebAddress }      // see "Link addresses"
    | { kind: "phone"; number: string }      // see below: "(0113) 496 0000", "+44 113 496 0000"
    | { kind: "email"; address: EmailAddress };
};

type Image = {
  assetId?: AssetId;                // absent → a neutral placeholder is shown
  alt: string;                      // read aloud; "" when decorative (required then), or not yet written
  wanted?: string;                  // what the picture should show, written by the AI for the owner
  decorative?: true;                // only decoration: not read aloud at all
};

type RichText = string;             // a small Markdown subset: bold, italic, links, lists; up to 5,000 characters
type WebAddress = string;           // "https://example.com/book": http or https, a domain name or IP address, up to 2,000 characters
type EmailAddress = string;         // "hello@example.com", up to 254 characters
```

A phone number is written the way people write one: an optional leading `+`, then digits, spaces, brackets and hyphens, starting with a digit or `(` and ending with a digit, with 7 to 15 digits in all.

**A bare web address and a bare email address** (`webAddressSchema`, `emailAddressSchema`) are for a block that needs an address with no label and no choice of kind: a contact form's destination, a booking page, a map. A `Link` is for words people click. Both are recognised by the field check as themselves, from what Zod will parse with: a `z.string()` that does not coerce and runs the shared schema's own checks, the identical objects, first and in order (a copy made by `field()`, `.max()` or `.refine()` keeps them and may add checks of its own after them, which are judged like any text's). A mark inherited from the shared schema is not enough. `describeFields` describes them as `webAddress` and `emailAddress`, with their length limit, and the JSON Schema carries the same `kind` with Zod's `format` (`uri`, `email`). They parse to exactly what was written. One wrong address gives one problem: the web address's pattern stops the check after it from reading text it refused (`abort`), and the email address and the phone number are each one check. (Text that is too long and also not an address gives two problems, too long and not filled in correctly, which are two different things to fix.) Empty link text gives one problem too, "is empty", not that and "isn't filled in correctly". A hand-written address check (`.url()`, `z.httpUrl()`, `z.email()`, or a schema built the same way as the shared one but not it) is refused, with a reason that names the shared value to use; the `Link`'s own web and email addresses are these two values.

**A decorative picture** says so itself: `decorative: true`. A picture that is only decoration is not read aloud, so its `alt` must be `""`; a decorative picture with a description is refused, with the message "A picture that is only decoration isn't read aloud, so it has no description. Remove the description, or say the picture isn't only decoration." at `alt`. `decorative: false` is refused: there is one way to say a picture is not decoration, leaving the key out (the editor deletes the key, never writes `false`). Any other picture should have a description, but one with an empty `alt` is accepted, because pictures are often added before they are described. `isMissingDescription(picture)` tells the checks (the missing-description check of scenario S5) which pictures were forgotten: those not marked as decoration whose `alt` has no character that can be seen, that is, nothing but whitespace, control characters and invisible characters (format characters such as zero-width spaces and direction marks, and Unicode's other default-ignorable characters). One letter among them counts as a description. The rule about decoration belongs to the shared picture, so a copy made without it (Zod's clone API with other checks) is not taken for a picture.

#### Link addresses

`isSafeLinkAddress(address)` is the one allow-list for what may become a link's address (an `href`): a web address (`https://…` or `http://…`), an email address after `mailto:`, or a phone number after `tel:`, each by exactly the rule a `Link` applies to that kind, since the `Link` is built from the same schemas, so the two cannot disagree. The renderer of formatted text (M2), the checks and the exports call it, so formatted text cannot carry an address a `Link` would refuse. It only answers yes or no; nothing is changed, decoded or normalised. Links to the site's own pages and sections are made by id with a `Link`, never by address.

- **Scheme.** Only `http`, `https`, `mailto` and `tel`, in any mix of capitals (`HTTPS://`, `Mailto:`), as browsers read them. Everything else is refused: `javascript:`, `data:`, `vbscript:`, `file:`, `ftp:` in any spelling.
- **Characters refused anywhere in a web address**, leading ones included: whitespace of every kind (spaces, no-break spaces, tabs, line breaks), control characters (`\p{Cc}`), format characters (`\p{Cf}`: zero-width spaces, direction marks, soft hyphens) and Unicode's other default-ignorable characters (`\p{Default_Ignorable_Code_Point}`: the combining grapheme joiner, variation selectors, Hangul fillers), and the backslash. Browsers ignore leading spaces and controls and delete tabs and line breaks inside an address, so ` javascript:` or `java\tscript:` would otherwise reach a script; an invisible character can hide what an address says; browsers read `\` as `/` and other programs do not, so one address could lead to two places. (A phone number after `tel:` may hold the spaces the `Link`'s phone rule allows.)
- **No scheme, or protocol-relative.** `example.com`, `/menu`, `#top` and `//example.com` are refused: an address must say where it goes.
- **The host is an allow-list**, as written: a name made of letters (`\p{L}`), decimal digits (`\p{Nd}`) and combining marks (`\p{M}`) of any script and hyphens, in two or more labels joined by dots, the last starting with a letter (`example.com`, `bücher.de`, `xn--bcher-kva.de`); four numbers from 0 to 255 without leading zeros (`1.2.3.4`); or an IPv6 address in brackets (`[2001:db8::1]`); then an optional port of up to five digits. Everything else in the host is refused: `%` (a percent-encoded host such as `%65%76%69%6c.com` leads to `evil.com`), `@` (a user name or password before the host, `https://shop.example@other.example`, leads to the host after it), symbols and punctuation (slash-like characters such as U+2044, U+2215 and U+29F8 make `google.com⁄login.evil.example` lead to a host under `evil.example`), other number characters (`²`), underscores, an empty host (`https:///example.com`), a single word (`localhost`), a number written any other way (`2130706433`, `01.2.3.4`) and a colon with no port after it (`https://example.com:`).
- **A second check** runs on what the pattern accepts: Zod's web-address check, which reads the address as the browser does (the host in lowercase, an international name in its `xn--` form) and requires the host, read that way, to be an IP address or a domain name of the usual form. It refuses more than the pattern does:
  - a top-level name (the last label) that is not two or more of the letters A to Z once converted: every top-level name in another script (`пример.рф`, `例え.テスト`: `.рф` becomes `.xn--p1ai`), one written in its `xn--` form (`example.xn--p1ai`), one letter (`example.c`) and a digit (`example.co1`);
  - a label that starts or ends with a hyphen (`-example.com`, `example-.com`), a label over 63 characters once converted, and a host over 253;
  - a port over 65535 (`https://example.com:99999`), and anything the browser cannot read at all: an IPv6 address that is not one (`[1::2::3]`), a label that starts with a combining mark.
  So a name in another script is accepted only under a top-level name in the letters A to Z (`bücher.de`, `हिन्दी.com`).
- **Not detected:** letters that look like others, and marks that are easy to miss. A name written in another alphabet (a Cyrillic `а` in `аpple.com`), or a letter that the browser maps to another (full-width `ｅｘａｍｐｌｅ.com`), is made of letters and is accepted; so is a name with a combining mark that is small or easily overlooked (a dot below in `goog̣le.com`, a stroke through a letter). Each can read like a known name and lead elsewhere. Telling such names apart needs the list of names a person trusts, which the model does not have.
- **Percent-encoding** is allowed in the path, query and fragment; it is never decoded here. A scheme cannot be percent-encoded: a `%` before the first colon leaves no scheme to accept (`javascript%3Aalert(1)`, `%6Aavascript:`).
- **Email and phone.** Nothing after `mailto:` but one address (no `?subject=`, no `//`), and nothing after `tel:` but a phone number.

### Ids

Every id is a prefix naming its kind, an underscore and a short part of lowercase letters and digits: `pg_k3x9q2m7ab`. Ids are made by the model package, never by the AI.

| Kind | Prefix | Kind | Prefix |
| --- | --- | --- | --- |
| site | `site_` | unconfirmed fact | `fact_` |
| page | `pg_` | transaction | `tx_` |
| section | `sec_` | version | `ver_` |
| asset | `ast_` | | |

- **Branded types.** `SiteId`, `PageId`, `SectionId`, `AssetId`, `FactId`, `TransactionId` and `VersionId` are branded strings inferred from their schemas, used the same way everywhere, `Link` included: a `SectionId` cannot be passed where a `PageId` is wanted, and plain text becomes an id only by parsing. `isPageId`, `kindOfId` and the other guards tell the kinds apart by prefix.
- **The random part** is ten characters from `[a-z0-9]`, drawn from a `RandomSource` (a function returning a number in [0, 1), like `Math.random`) that the caller passes in: `newId(kind, random, taken?)`. Nothing in the package reaches for randomness on its own. The app passes `systemRandom` at the outermost call; tests and replays pass `seededRandom(seed)`, which gives the same ids in Node and the browser. Ids written by hand, as in the fixtures (`pg_menu`), are valid too: the part after the prefix may be 1–32 characters.
- **Collisions.** 36¹⁰ random parts make two ids in a site of ten thousand nodes coincide with a chance near one in a hundred million. `newId` also skips any id in `taken` (the site's ids, when the caller has them), and the invariants reject a duplicate whatever its cause.
- **Pure operations.** An operation that creates a node carries the node's new id (`addPage`, `addSection`, `duplicateSection`, which also carries the new ids of the copied details to check, `replaceShared`, `addAsset`, `flagUnconfirmed`). Applying an operation never makes an id, so the browser's working copy and the server get the same result, and a stored transaction applies again identically.

When the AI adds a node it writes a **temporary reference** where the id would go: `ref:` and a short name of lowercase letters, digits and hyphens (`ref:about-page`). An id never contains a colon, so a reference can never be mistaken for one. The harness keeps one `RefMapper` per run (`createRefMapper(random, taken)`):

- `define(ref, kind)` gives the reference a new id of that kind when an operation creates the node. Defining the same reference twice fails with `duplicate-ref`.
- `resolve(value)` returns a copy of an operation with every reference replaced by its id, however deeply nested (a `Link` target inside a section's properties). Any string that starts with `ref:` is read as a reference: if it is badly written (`ref: a`, `ref:About`, a space or a line break inside) it fails with `malformed-ref`, and if the run has not defined it with `unknown-ref`, each naming the path where it was found. Real ids and all other text pass through untouched. A value nested more than 64 levels deep fails with `too-deep` instead of exhausting the stack, since `resolve` runs before any schema has bounded its input. `resolve` never throws: the value is read once, guarded, into a private copy (`copyPlain`, the readers' copier), and the copy is what is walked, so each getter is read once. A value that throws when read (a getter, a proxy) fails with `reading-failed`; anything that is not plain data (a class instance, a date, a map, a function, a sparse array, an own `__proto__` key) with `not-plain`, naming where it is. An operation is JSON, so neither happens to one a model wrote.
- Each error carries a message for the AI's repair loop. A reference resolved to the wrong kind of id (a section where a page is wanted) is caught by the operation's own schema, since ids carry their kind.

### Paths

```ts
type Path = (string | number)[];    // ["items", 2, "title"]: the title of the third item
```

A path addresses one value inside a section's properties, for `setProp`, the item operations and unconfirmed facts. A step is a property name (a letter, then letters, digits or underscores, so never `__proto__`) or a list position up to 100; a path has at most 16 steps. `getAtPath(root, path)` reads a value, following only own properties of plain objects (made by a literal or `JSON.parse`, not class instances) and positions inside arrays; `hasPath`, `pathsEqual` and `pathStartsWith` compare.

## Blocks and the registry

`site-model` defines the interface; `packages/blocks` implements it.

```ts
type BlockDefinition = {
  type: string;                     // "hero": lowercase letters, digits, hyphens
  label: string;                    // "Welcome banner": what the owner sees
  description: string;              // what it is for: shown to the model and to the owner
  placement: "header" | "footer" | "page";   // where it may be used; exactly one
  layouts: { id: string; label: string; schema: PropsSchema }[];   // at least one; the first is the default
  defaults: (layout: string) => unknown;     // starting props for a new section; they pass that layout's schema
  tweaks: Tweak[];                  // instant, model-free controls: spacing, alignment, emphasis
  needs?: { service: string; note: string };   // e.g. a form's destination; surfaces in export notes
};

interface BlockRegistry {
  get(type: string): BlockDefinition | undefined;
  list(): BlockDefinition[];        // in the order given to createRegistry
  fonts(): { id: FontId; label: string }[];   // the fonts a brand may name
}

type Tweak = {
  id: string;                       // "spacing"
  label: string;                    // "Space around"
  path: Path;                       // a choice field in the section's props
};
```

- **Each layout has its own props schema.** Layouts of one block may share fields and differ in others; `setLayout` keeps what the two share. A `PropsSchema` is a strict Zod object built only from what `findFieldProblems` accepts (an allow-list, below), so its parse returns a value equal to its input; `createRegistry` refuses a layout that is not. Anything that slips past that check and changes a value is refused at run time by `validateSection`. A new section starts from `defaults(layout)`.
- **Starting values.** Schemas carry no defaults (a default changes a value as it is read), so what a new list item, or an optional field being switched on, starts with is given beside the field's label: `field(schema, { label, help, start })`. Every list's item and every optional field must have one, at any depth: an optional field inside a list item, a list inside a list item, a field inside an optional group (whose own starting value is a whole group). A starting value given anywhere else is ignored. `field()` keeps a private copy of it, so changing the object afterwards changes nothing, and every reader hands out a fresh copy, so no two uses share an object: `startingValueAt(schema, path)` gives the starting value for a path ending in a list position (the list's new item; a position is a whole number that is not negative, as in every path lookup, so `-1`, `1.5` and `null` lead nowhere) or in an optional field's name, as a `PathLookup`; `describeFields` reports it as `start` on a list's `item` and on an optional field; the JSON Schema carries it as a `start` keyword. A starting value cannot know the site's pages, sections or pictures, so it names none: a starting link leads to a web address, a phone number or an email address, and a starting picture has no file. `createRegistry` refuses one that does (below), since the invariants would refuse the section the moment a person pressed "Add an item". Who uses them: `insertItem` with no value adds `startingValueAt(layout.schema, [...listPath, index])`, and `setProp` with no value writes `startingValueAt(layout.schema, path)` (an optional field switched on, or a list's entry), each a fresh copy, so the stored operation stays short and deterministic (the starting value comes from the registry, which the browser and the server both have) while the inspector or a model may still pass a value of its own; either is validated with the section as usual; `setLayout` takes the new layout's `defaults()` for what the two layouts do not share; M5's "Add an item" and the switch on an optional field read the same function; M3's catalogue shows the `start` keyword.
- **Placement** answers one question for everyone: which blocks may be the header, which the footer, and which go on pages. `validateSection` checks it when given a placement, `createEmptySite` uses it, and it is an invariant (see "Invariants"); the "add a section" list and the catalogue given to the model will read it too.
- **A tweak** points at a choice field. The inspector shows the tweak's label and that field's labelled choices (`describeTweak(definition, layout, tweak)`), leaves it out in a layout without that field, and applies the choice picked as an ordinary `setProp`.
- `createRegistry({ blocks, fonts })` builds a registry and checks once, at start-up, what can be checked, so that no registry with a faulty definition can exist: types and layout ids well formed and unique, a placement that is one of the three, at least one layout; every layout's schema passes `findFieldProblems` (nothing unlabelled, unbounded or able to change a value); every layout's starting content, `defaults(layout)`, is read exactly as `validateSection` reads a section's properties (a private copy, parsed, compared with what `defaults()` returned), so starting content its own schema rejects, starting content that changes when read, a `-0`, input that is not plain data, and a rule or a rule's message that throws are all refused here and not when a person first adds the section; every list's item and optional field has a starting value (a missing one is reported by `findFieldProblems`), and each is read the same way against that field's own schema, so a rule on a list item or an optional field is met here and not when a person first adds one; starting content and starting values hold no link to a page or a section and no picture with a file, at any depth (found by the walker, see "Invariants"), each refusal naming the field (`Block "hero", layout "split": field "items[].action": its starting value holds a link to a page, which no site has yet; start the link at a web address, a phone number or an email address instead.`; in starting content the field is named by its place in the content, `items.0.action`); tweaks that point at a choice field in at least one layout; fonts listed once. A failure throws, with every problem of the layout in one message naming the block, the layout and the field (`Block "hero", layout "split": field "items[].title" has no label; …`), each refusal of a value with its real reason (refused by its own schema, with each problem's place; cannot be stored as written: a `-0`, not plain data, an own `__proto__` key, or nesting deeper than 256 levels or containing itself, with a path cut to its first eight steps; changed by reading; threw), ending as a sentence (one full stop is added unless the message already ends with a full stop, a question mark or an exclamation mark, as a rule's message or a thrown error's may; a thrown error with no message, or one whose message is not text, is called "an error with no message", one that throws when its message is read "an error that could not be read", and anything thrown that is not an `Error` "something that is not an Error"); a malformed font is named by its place in the list. It is a mistake in a block definition, not something the owner can fix.

`validateSection(section, registry, { placement? })` checks one section: it is shaped like a section, its block exists, its layout exists on that block, its props pass that layout's schema, and, when `placement` is given, the block may go there. It returns the caller's own section (read as described under Shape: through a private copy, compared with the original), or a `SectionError` with a code (`invalid-section`, `unknown-block`, `unknown-layout`, `wrong-placement`, `invalid-props`, `changed-by-reading`, `reading-failed`), a plain-language message, the path of the first problem (inside the props, for `invalid-props` and a fault in the props) and every problem found. `changed-by-reading` means the props passed their schema but reading them changed them, and `reading-failed` that the schema (or the registry) threw: faults in the block's definition, so the message tells the person the section couldn't be saved, that it is not their doing, and to try again. Checking every section of a site is the invariants' job.

### Labels and help text

Every field in a block schema carries a plain-language label and help text. Those feed three places from one source: the properties panel, the catalogue given to the model, and the wording of validation messages.

- `field(schema, { label, help, multiline?, start? })` returns a labelled copy, so a shared schema (a link, a picture) can carry a different label at every place it is used. It copies only those four keys (`start` as a private copy: see "Starting values"); the mark of a shared link, picture, formatted text or address is set by those schemas alone. The mark is only a claim, since a schema inherits it from the one it was copied from, so a schema is taken for a shared link or picture only if it parses with that schema's own fields: an object with the same keys (every own key, symbols included, since Zod 4.6.7 parses a shape's symbol keys too, each enumerable exactly where the shared one's is, since Zod skips a key that is not), each holding the identical schema as a plain value (not a getter, which could answer Zod differently), the same handling of unknown keys, and the shared schema's own rules first (the picture's rule about decoration). A web or email address must run the shared schema's own checks first and not coerce (see "Shared value types"). These are read from the definition Zod parses with (`_zod.def`), not from the writable `.def` beside it. `field(linkSchema, …)`, `.refine()` with a message and `.exactOptional()` keep them, inside a list or a group too. A schema copied from a shared one with other fields (Zod's `clone(…, { parent: true })`), one made with `.extend()`, `.pick()` or `.partial()`, or a custom schema whose parent is a shared one is examined as an ordinary schema. Formatted text is taken as such only if it is text, and its checks are judged like any text's. The label survives `.max()`, `.refine()` and making the field optional, before or after.
- `choice({ left: "Left", centre: "Centre" }, { label, help })` is a choice whose every value has the label a person sees, in that order. JavaScript puts an object's keys that look like whole numbers ("5", "30") first and in number order, and Zod's enum does the same, so such a choice is listed as pairs, which keep the order written: `choice([["30", "Half an hour"], ["5", "Five minutes"]], { label, help })`. The order is kept beside the labels and `describeFields` lists the choices in it. An object with such a key (its order is already lost), a value listed twice and no choices at all throw when the block file is loaded. `choice()` takes no starting value: an optional choice, or a list of choices, gets one from `field()` around it, `field(choice(…, { label, help }), { label, help, start: "small" }).exactOptional()`, which keeps the choice's labelled values.
- `readFieldMeta(schema)` returns a copy of what is registered on one schema. The registry itself stays inside the package, so nothing outside can relabel a shared schema or wipe the labels. `toLabelledJsonSchema(schema)` gives a schema's JSON Schema with each field's label, help and kind as extra keywords, for the catalogue given to the AI.
- `describeFields(schema)` reads them back: for every field its key, path, label, help, kind (`text`, `longText`, `richText`, `choice` with labelled options, `toggle`, `number`, `link`, `image`, `webAddress`, `emailAddress`, `group`, `list`), whether it is optional, its limits (lengths, number range, item counts), and, on a list's item and an optional field, its starting value (`start`, a fresh copy). Groups list their fields; a list describes its item, with paths that start from the item. Links, pictures, formatted text and addresses are leaves: a panel edits each as one value. `describeFieldAt(schema, path)` finds one field by a concrete path; `startingValueAt(schema, path)` finds a starting value.
- `findFieldProblems(schema)` is an **allow-list**: a field passes only if it is built from what is known to leave a value as written, and anything else is reported, with a reason naming what was found and what to use instead. A construct a future Zod adds is refused by default. Accepted:
  - text: a `z.string()` with `.max()` (required), `.min()`, `.length()` and `.regex()`;
  - a number with `.min()`, `.max()`, `.int()` and `.step()`/`.multipleOf()`;
  - on/off: a boolean; a choice made with `choice()`, every value labelled;
  - a group: a strict object, its fields under names; a list: an array with `.max()` of at most 100 (as many as a path can address);
  - every limit given to a text's or a list's `.min()`, `.max()` or `.length()`: a whole number from 0 to `Number.MAX_SAFE_INTEGER` (9007199254740991);
  - a layout's whole schema: a group;
  - the shared `linkSchema`, `imageSchema`, `richTextSchema` (with `.max()`), `webAddressSchema` and `emailAddressSchema`, recognised as themselves and not looked inside;
  - `.exactOptional()`, and `.refine()` with a message, on any of these;
  - every field labelled with help text (a list's item needs only a label);
  - a starting value on every list's item and every optional field (whether it passes the field's schema is `createRegistry`'s to check).

  Refused, among everything else: plain `.optional()` (it can hold an explicit empty value), defaults, null, fallbacks, read-only and required-again wrappers, transforms, rewriting checks (`.trim()`, `.toLowerCase()`…), coercion (read, like everything else, from the definition Zod parses with), string formats (`.url()` and `z.httpUrl()`: use `webAddressSchema`; `z.email()`: use `emailAddressSchema`; `z.e164()`: use the shared link value for a phone number people call, otherwise `.regex()`), text formats it cannot check (made with `z.stringFormat()`, even one named "regex", or Zod's own formats built the same way, such as `z.hex()` and `z.hash()`), any other kind of text than `z.string()` (as an unknown check is), strict bounds (`.positive()`, `.gt()`, `.lt()`: use `.min()` and `.max()`), `.superRefine()` and bare check functions (their messages cannot be checked: use `.refine()` with a message), a rule with no message, a check of any kind with a `when` option Zod acts on that is not Zod's own for that kind of check (Zod runs such a check only when the function says so, so `.max(5, { when: () => false })` limits nothing, and the `when` Zod gives its length checks, copied onto a number's `.max()`, switches it off: use the same check without it; Zod's length `when` is recognised, by identity, and accepted only on a length check, and refused on any other kind of check, whether it switches the check off there (a number, on/off, a group, a picture, a link: no length) or not (a `.regex()`, or a `.refine()` on text or a list, which still runs); a falsy `when`, which Zod ignores, is accepted except on a list's length checks: Zod calls it, and reading fails, only on a `.max()` or `.length()` among the list's leading length checks, for a list longer than that limit, but it is refused on every length check of a list), a limit on a text's or a list's length that is not a whole number from 0 to 9007199254740991 (`.max(Infinity)`, `.max(1e308)`, `.max(2.5)`, `.min(-1)`, `.length(NaN)`; the reason names the method and the limit), unions, literals, records, any other kind, a field under a symbol key, a list's item or optional field with no starting value, and any check kind it does not know (a size check such as `z.maxSize()` among them: the kind of a check is judged before its `when`, so the reason is the check's kind, not Zod's own `when` for size checks). Every reason ends with what to use instead. `createRegistry` runs it on every layout.
- The readers follow at most 16 levels of groups and lists, as many as a path can address, and at most 1,000 fields in all (`limits.schemaFields`); that holds for every reader, including the path lookups behind `describeFieldAt`, `labelAlong`, `startingValueAt` and so every problem message. A schema that nests deeper, refers to itself, or is larger is cut off there: `describeFields` marks the fields past the cut `unsupported`, `findFieldProblems` reports it, and a path lookup stops where it is. A path lookup follows a list only by a position that is a whole number and not negative, with no upper limit (a site's own list of unconfirmed facts holds 500, more than a `Path` can address, and a problem in one is still named by its label); any other step into a list leads nowhere, as a name a group does not have does.

The site schema's own fields are labelled the same way ("Site name", "Page address", "Main colour"), so a problem anywhere in a site can be explained.

### Problems

A failed parse becomes a list of `Problem`s: `{ code, path, message, field? }`. The message says what is wrong and what to do, naming the field by its label in quotes, in sentences that read correctly whatever the label's grammar: "“Heading” is too long. Shorten it to 80 characters or fewer."; "“Pages” is empty. Add at least one." A field without a label of its own is named by the closest labelled field around it ("Something in “Page” isn't filled in correctly. Change it and try again."). A rule's own message is shown as written; a rule that brought none gets the plain "isn't filled in correctly" message instead of Zod's. A bound that leaves out the limit itself is explained without offering it ("Use a number above 0."). A bound's message names the field's own tightest limit in that direction, so meeting it is enough: formatted text with its own `.max(200)` given more than 5,000 characters is told "Shorten it to 200 characters or fewer.", not the shared 5,000; a whole number with `.max(30)` given 2^53 is told "Use 30 or less.", not Zod's own safe range (9007199254740991); a list with two limits is told the smaller, although Zod reads a long list against the first and stops. The field's own limit is named only when it is certain to be the field Zod read and the issue's limit is one of that field's: the path leads to one field for certain in the private copy that was parsed, never in the caller's value, which a getter could answer differently (through a union, only the one option that reaches the rest of the path while every other option certainly does not, so an option the lookup cannot see into, such as a lazy schema, an intersection, a tuple or a key a catchall reads, or an option that is itself uncertain, makes it uncertain; for a discriminated union, among the options whose tag is the copy's own; never through a transform), and one of the field's checks sets exactly the issue's limit (or its whole-number range, for `z.int()`). Checks that may not run (a `when` that is not Zod's own) are not read. Anywhere else the issue's own limit is named, which is always true: a position through `opSchema` names its own operation's limit (an `insertItem` given 101 or 2^53: "Use 100 or less."), and through a plain union that several options reach, every limit Zod reported is named, with no guess among the options. Two limits a value fails together give the same problem when both name the field's own, which is listed once. The path and a stable code (`missing`, `too-long`, `too-short`, `too-many`, `too-few`, `too-high`, `too-low`, `not-allowed`, `extra`, `rule`, `changed-by-reading`, `reading-failed`) travel beside the message as data, never inside it; no message holds a property name, a code or JSON. For an extra key the path ends with that key. Every step of a path is a string or a number: a path stops before any other step, at the closest place that can be named, whether it is a symbol in a Zod path (a key of a shape no `Path` can address, whose text could be taken for a real key) or anything else a rule put there. `parseWith(schema, value, subject, purpose?)` reads as described under Shape and explains; `purpose` is `"save"` (the default) or `"open"`, and decides the words of a fault message. Inside the package, the comparison behind it gives the path of the first difference between two JSON-like values (deep and strict: no coercion, and a key holding `undefined` on one side only is a difference); neither it nor the step that explains Zod's issues is exported (see "One way in").

### Starting a site

```ts
createEmptySite(brief, { name, language, brand, registry, random, header?, footer?, homeTitle? }):
  Result<Site, EmptySiteError>
```

A brief alone cannot make a valid site, so the caller passes the rest. The result has exactly one page, the home page (slug `""`, titled `homeTitle`, default "Home", with no sections); a header and a footer made from their blocks' defaults, by default the first `header` and the first `footer` block in the registry in their first layouts; no pictures and no unconfirmed facts. Every id comes from `random`. Everything it is given is read once, into a private copy (what a block's `defaults()` returned is copied before its section is checked, and the whole site is copied before it is checked), and the copy is what is checked and returned, so a value that reads differently the next time cannot reach the site, and the site shares no object with the brief, the brand or what `defaults()` returned. It never throws: anything the caller passes in that throws (a getter, a block's `defaults()`, the registry) gives `invalid-site` with a `reading-failed` problem. It fails, with a plain message, if the registry has no such block or layout, if what it was given does not make a valid site (a name too long, a language not recognised, a brand with no fonts: each the ordinary problem with its path), or if the brand names a font the registry does not offer (checked on the validated brand).

## Operations

Every change to a site is an operation: the owner's edits and the AI's alike. `packages/site-model/src/ops` holds them. Twenty-three are built: seventeen on the site, its pages and its sections (M1-T02), the five that change what is inside a section, and one that changes the site's language (M1-T09).

```ts
type Op =
  // the site's own settings
  | { type: "setSiteName"; name: string }
  | { type: "setSiteLanguage"; language: string }    // translates nothing
  | { type: "setBrief"; patch: BriefPatch }          // keys of the brief; null removes an optional one
  | { type: "setBrand"; patch: BrandPatch }          // keys of the look at any depth; nothing removable
  // pages
  | { type: "addPage"; page: Page; index: number }   // with any sections it holds
  | { type: "removePage"; pageId: PageId }
  | { type: "movePage"; pageId: PageId; index: number }
  | { type: "updatePage"; pageId: PageId; patch: { slug?: string; title?: string; description?: string } }
  // sections of pages, and the shared header and footer
  | { type: "addSection"; pageId: PageId; section: Section; index: number }
  | { type: "removeSection"; sectionId: SectionId }
  | { type: "moveSection"; sectionId: SectionId; toPageId: PageId; index: number }
  | { type: "duplicateSection"; sectionId: SectionId; newSectionId: SectionId; newFactIds: FactId[] }
  | { type: "setHidden"; sectionId: SectionId; hidden: boolean | null }
  | { type: "replaceShared"; slot: "header" | "footer"; section: Section }
  // pictures and details to check
  | { type: "addAsset"; asset: Asset }
  | { type: "removeAsset"; assetId: AssetId }
  | { type: "flagUnconfirmed"; fact: UnconfirmedFact; index?: number }
  | { type: "confirmFact"; factId: FactId }          // the owner's alone
  // inside a section, on a page or shared
  | { type: "setProp"; sectionId: SectionId; path: Path; value?: unknown }   // null: switch off; no value: starting value
  | { type: "insertItem"; sectionId: SectionId; path: Path; index: number; value?: unknown }  // no value: starting entry
  | { type: "removeItem"; sectionId: SectionId; path: Path; index: number }
  | { type: "moveItem"; sectionId: SectionId; path: Path; from: number; to: number }
  | { type: "setLayout"; sectionId: SectionId; layout: string; props?: unknown };
```

`opSchema` is the whole union as one Zod schema (a discriminated union on `type`), for the `Op` type and for the AI's tools: `z.toJSONSchema(opSchema)` gives one `oneOf` entry per operation (content is `{}`, any JSON value). `opVariants` holds each operation's own schema by type, and `briefPatchSchema`, `brandPatchSchema` and `pagePatchSchema` the patches. Every object is strict and every optional key exact-optional, as in the site.

Rules every operation follows:

- **An operation that creates a node carries its id.** `addPage` (and the ids of the sections in it), `addSection`, `duplicateSection` (the copy's id and one new id for each detail to check in the section, in the order those details are listed), `replaceShared`, `addAsset` and `flagUnconfirmed`. Applying never makes an id.
- **Absent means absent.** A key is either there with a value or not there; no operation ever writes `undefined`, and a key holding `undefined` in an operation is refused (content included: "Something in this change is empty…"). A patch names only the keys it changes. **`null` means "leave this key out"**: it removes an optional key of the brief (`{ location: null }`), `setHidden` with `hidden: null` leaves a section's `hidden` out, and `setProp` with `value: null` switches an optional field off. A required key's schema does not accept `null`, so a patch cannot make a brief, a look or a page that fails its schema; a required field switched off with `setProp` is missing, and refused by its block like any missing field. `null` is never a stored value inside a section either: the fields a block may use (`findFieldProblems`) have no empty value. `null` survives a JSON round trip and a model can write it, which is why it was chosen over a separate list of keys to remove; it is the convention of JSON Merge Patch. A group in a patch (the look's colours, fonts and voice) is patched key by key; a list (the brief's goals, the words to avoid) is replaced whole.
- **`setHidden` writes what it is given.** `true` and `false` are stored as given and `null` removes the key, so the inverse can put back exactly what was there: `true`, `false`, or no key. The editor should show a section again with `null`, so stored sites keep one form for "shown".
- **Content is checked where it lands.** What an operation writes into a section (`setProp`'s and `insertItem`'s `value`, `setLayout`'s `props`) is any JSON value to the operation's schema; once it is in place, the whole section is checked against its block, layout and place with `validateSection`, so a problem is named by the field's label, whatever the operation.

### Applying an operation

```ts
applyOp(site: Site, op: unknown, registry: BlockRegistry, actor: "owner" | "ai"):
  Result<{ site: Site; inverse: Op[] }, OpError>
```

- **Pure and immutable.** The site given is never changed; the new one shares every part that did not change (only the objects and lists on the way to a changed node are copied, inside a section's content too). Nothing reads a clock or a random source, so the same operation on equal sites gives strictly equal results, in the browser's working copy and on the server; a starting value comes from the registry, which both have. The new site shares no object with the operation given, nor with what a block's `defaults()` returned.
- **The inverse is a list of operations from the same union.** Applied in order to the new site, it gives back the site before, strictly (`toStrictEqual`: every value, list order and absent key; the order of an object's keys is not part of a site, see "Key order"). An inverse is valid against the new site, survives a JSON round trip, and is applied like any operation. **Inverses are applied as the owner** (undo and redo do; see "Transactions and history"): an inverse may hold `confirmFact` (the inverse of `flagUnconfirmed`), which only the owner may send.
- **The operation is read; the site is trusted.** The operation is read the way everything the package accepts is read: its `type` is looked up (never throwing), then the whole value is read with that operation's own schema through `readExactly` (a private copy, parsed, compared with the original), so a problem is named by that operation's labels ("“Page name” is too long…"). What is applied is that private result. An operation can also be read once for several uses: `readOperation(value)` gives a `ReadOperation`, which `touches`, `isWithinScope`, `factsClearedBy`, `applyOp` and the history's functions take wherever they take an operation, using what was read instead of reading it again (see "Reading an operation once"). Each section the operation carries, and each section an operation changes inside, is checked against its block and its place with `validateSection`. A `-0` is refused as an ordinary problem by the readers: inside a section's content (a section carried, or the content an operation writes, which `contentCarried` names) by `validateSection`, named by the field's label ("“Price” isn't filled in correctly"); anywhere else (a position, a step of a path) where it is, named by the closest label. It is never changed to `0`. The site was valid when stored and only `applyOp` makes a new one, so it is not read again: the cost follows the size of the operation, the number of pages and sections (finding a node and checking that an id is free walk the lists of ids) and, for an operation inside a section, the size of that one section's content (it is read to find the place, build the new content and check it), never the content of sections the operation does not carry or change. A test gives every other section content that throws when read and applies each of the twenty-three kinds of operation. Measured roughly on one machine: 3–30 µs an operation on the bakery fixture, and 1–65 µs on a site of 200 pages of 39 sections each (more pages than a site may hold); 25–65 µs for an operation inside one of the bakery's sections, most of it the check of that section against its block.
- **The actor decides only what is refused**, never what an accepted operation does: anything but the owner (`"ai"`, or any other value) cannot change a locked look, nor the lock (`brand-locked`), nor confirm a detail to check (`owner-only`). Undo and redo replay operations as the owner and must rebuild a site exactly, whoever made the first change, so no effect of an accepted operation depends on who sent it. What an owner's edit clears is written into the transaction as operations of its own (`factsClearedBy`, under "Unconfirmed facts").
- **Never throws**, whatever the operation holds (a getter or proxy that throws, a value that answers differently each time, something that is not plain data) and whatever the site or registry does (a section's content that throws when read, a block's `defaults()` that throws): anything unexpected is a `fault` error.

### What each operation does

| Operation | Does | Inverse |
| --- | --- | --- |
| `setSiteName` | Renames the site. | `setSiteName` with the old name. |
| `setSiteLanguage` | Sets the language the site is written in, which browsers and screen readers are told. Nothing is translated. | `setSiteLanguage` with the old language. |
| `setBrief` | Sets the keys it names; `null` removes an optional key (business type, location, audience, tone, starting point). | `setBrief` with the old value of each key, or `null` where it was absent. |
| `setBrand` | Sets the keys it names, at any depth. | `setBrand` with the old value of each key named. |
| `addPage` | Adds a page with its sections at `index` in the menu (0 to the number of pages). | `removePage`. |
| `removePage` | Removes a page, its sections and the details to check in them. | `addPage` at its old place, then `flagUnconfirmed` for each detail at its old place. |
| `movePage` | Moves a page to `index` (its place once moved). | `movePage` back to its old place. |
| `updatePage` | Sets the page's address, name or description. | `updatePage` with the old values. |
| `addSection` | Adds a section to a page at `index` (0 to the number of sections). | `removeSection`. |
| `removeSection` | Removes a section of a page and the details to check in it. | `addSection` at its old place, then `flagUnconfirmed` for each detail at its old place. |
| `moveSection` | Moves a section of a page to `index` on `toPageId` (its place there once moved; on the same page, among the others). Its details go with it. | `moveSection` back to its old page and place. |
| `duplicateSection` | Puts a copy just below the section, under `newSectionId`, with a private copy of its content; copies its details to check under `newFactIds`, to the end of the list. | `removeSection` of the copy (which removes the copied details). |
| `setHidden` | Writes `hidden` as given, or removes it for `null`; on a page section or a shared one. | `setHidden` with the old value, or `null` where there was none. |
| `replaceShared` | Puts a new section, made from a block for that place, in the header or footer slot; removes the details to check in the old one. | `replaceShared` with the old section, then `flagUnconfirmed` for each removed detail. |
| `addAsset` | Adds a picture under its own id. | `removeAsset`. |
| `removeAsset` | Removes a picture. | `addAsset`. |
| `flagUnconfirmed` | Adds a detail to check at `index` (the end when left out). | `confirmFact`. |
| `confirmFact` | Clears a detail to check. The owner's alone. | `flagUnconfirmed` at the place it had. |
| `setProp` | Writes `value` at `path` in a section's content: replaces what is there, switches an optional field on, or, with `null`, switches it off. With no `value`, writes the field's starting value. The empty path is the whole content. | `setProp` with the old value, or `null` where there was none; then `flagUnconfirmed` for each detail that went, at its old place. |
| `insertItem` | Adds an entry to the list at `path`, at `index` (0 to the number of entries): `value`, or with none the list's starting entry. | `removeItem` at the same place. |
| `removeItem` | Removes the entry at `index` from the list at `path`, with the details in it. | `insertItem` of the old entry at its place, then `flagUnconfirmed` for each detail at its old place. |
| `moveItem` | Moves the entry at `from` to `to` (its place once moved), with the details in it. | `moveItem` from `to` back to `from`. |
| `setLayout` | Changes the section's layout. Without `props`, keeps what the two layouts share and starts the rest from the new layout's starting content; with `props`, that is the content. | `setLayout` to the old layout with the old content as `props`, then `flagUnconfirmed` for each detail that went. |

Moving a page, a section or an entry to where it already is changes nothing, and its inverse is the same move. Setting the layout a section already has (without `props`), and switching off a field that is already off, return the same site, with an inverse that does the same. Details removed with a page, a section, a shared section, an entry or a value come back each at its old place: the inverse lists them lowest place first, so each one finds the places before it as they were.

**The shared header and footer.** A site always has exactly one of each, shown on every page. `addSection` takes a page id only. `replaceShared` replaces one, with a section whose block's placement is that slot (`validateSection` with that placement) and a new id. Removing, moving or copying a shared section is refused (`shared-section`) with a message that says what can be done instead. **A shared section may be hidden** (`setHidden`): hidden on every page, kept in the site, and shown again the same way. A page with no header is a choice an owner can reasonably make (a single landing page), and hiding keeps the slot filled, so the site's shape and the placement invariant stay as they are. The operations inside a section reach a shared one by its id like any other, layout changes included.

**The site's language** is set when the site is made (`createEmptySite`) and changed with `setSiteLanguage`, by the owner or the AI. Localisation (a site in several languages, translation) is out of v0; this only corrects the language a site is said to be in, which the browser, screen readers and search engines are told (`<html lang>`). Without it, a language guessed wrong at the start could not be put right.

### Inside a section

The five operations inside a section build the new content from the trusted content of the one section they change and the operation's private value, then check the whole section with `validateSection` (its block, its layout and its place), so the result is always a section its block accepts.

- **Paths.** `setProp`'s `path` is a `Path` (up to 16 steps). The `path` of a list (`insertItem`, `removeItem`, `moveItem`) has at most 15, so the path of each of its entries is a `Path` too, which a detail to check can name and the field readers can look up. Every path handed to `describeFieldAt`, `labelAlong` and `startingValueAt` is one `pathSchema` accepted.
- **Where a path leads.** Each step must lead to a value: a key a group has, or a position inside a list. A position past the end of a list is `out-of-range`, naming the list ("“Items” has 2 entries, so there's no such place in it."), with the step in `path` (`["path", 1]`). Anything else that leads nowhere (a key a group does not have before the last step, a step into text) is `unknown-node`. The last step of `setProp` may name a key the group does not have only if the layout has a field there (an optional field switched off), which is then switched on; for a list operation the path must lead to a list (otherwise `unknown-node`: "That part of the section isn't a list…"). Positions: `insertItem` 0 to the number of entries; `removeItem`, `moveItem`'s `from` and `to` an entry that is there.
- **`setProp`.** A value given replaces what is there, inside a list's entry and inside a shared value too (a button's words, `["action", "label"]`; a picture's description, `["picture", "alt"]`). `null` switches an optional field off (deleting the key, never writing `undefined`); `null` for an entry of a list ("Remove the entry instead"), or for the whole content, is refused as `invalid-op`. No `value` writes the starting value at the path (`startingValueAt`: an optional field's, or a list's entry), a fresh copy; where there is none (a required field, the whole content) it is refused ("…has no starting content. Say what to put there…"). Switching off a field that is already off changes nothing.
- **The list operations.** `insertItem` with no value adds `startingValueAt(schema, [...path, index])`, a fresh copy. A list over its maximum or under its minimum is refused by its block's schema (`invalid-section`, `field` the list's path), with a message that says what the change was: "“Menu” already has 8 entries, the most it can hold. Remove one before adding another."; "“Steps” needs at least 1 entry, so this one can't be removed. Add another entry first, or change this one instead."
- **What `setLayout` keeps.** Without `props`, for each field of the new layout: if the old layout has a field under the same key and the section's value passes the new field (its own schema, rules included, read with `readExactly`), the value is kept as it is (the same value, not a copy); an optional field both layouts have that was left out stays out. Every other field takes the new layout's starting content (`defaults(layout)`, copied privately), or stays out where that leaves it out. Then the whole section is checked, so a rule across fields of the new layout is met or the change refused (`invalid-section`, at `["layout"]`). With `props`, those are the section's content in the new layout, checked the same way; undo uses this to bring back the earlier content exactly, and an editor or a model may use it to change the layout and the content in one step. A layout the block does not have is `invalid-section` at `["layout"]` ("“Test showcase” doesn't have that layout. Choose one of its layouts."); so is a section whose block or layout the registry no longer has ("This kind of section isn't available. Choose another kind of section.").
- **Errors in content** are `invalid-section`, with `field` the path of the first problem inside the section's content. `path` (where in the operation) is under the content the operation gave when the problem is in it (`["value"]`, `["value", "title"]`, `["props", "heading"]`), and otherwise the part of the operation that caused it: `["path"]` for `setProp` and the list operations (a required field switched off, a list made too long or too short, a rule across fields), `["layout"]` for `setLayout`.

**Details to check follow their value.** After every one of these operations every detail still points at a value in its section:

- **An entry that moves takes its details with it.** `insertItem`, `removeItem` and `moveItem` change the position in the path of every detail at or inside an entry of that list, in that section; inside a list inside an entry too, and an operation on the outer list moves the details inside its entries' own lists. A detail on the list itself, in another entry's list or in another section is left alone. The details keep their places in the site's list.
- **A value that goes takes the details at and under it**: an entry removed; a field switched off; a value replaced by a starting value (`setProp` with no value: the starting value is not what the detail was about); under `setLayout` without `props`, every field that is not kept (dropped, or replaced by the starting content). A detail on the whole content (the empty path, which `flagUnconfirmed` does not accept, in a site stored before it was refused) goes with any layout change made without `props`. Each comes back with the inverse, at its place.
- **A value written in place of another keeps the details whose path still leads to a value in it** (`setProp` with a value, `setLayout` with `props`): an AI rewriting a flagged price leaves it flagged, as it should, since the new price is the AI's too. A detail whose path no longer leads anywhere (inside a list the new value makes shorter, inside a field the new value leaves out) goes, and comes back with the inverse.
- **Nothing is cleared because of who made the change.** An owner's edit of flagged text clears the flag through `factsClearedBy`, as `confirmFact` operations of their own (see "Unconfirmed facts").

### Key order

Strict equality ignores the order of an object's keys, and so does every comparison in the package. A key that an inverse brings back goes at the end of its object: an optional field switched off and on again, a key of the brief removed with `null` and put back, `hidden` removed and put back, a picture removed and added back (last among `site.assets`). So the site after an undo is equal to the one before as a value, but its JSON text may list keys in another order. **Nothing may compare or hash a saved site as text.** What M1-T04 can rely on when it writes a site to disk: every value, every list's order and every absent key are restored exactly; the order of keys is not. If it needs a stable text (to tell whether a file changed, or for a readable difference), it writes keys in one canonical order (sorted), which makes the text a function of the value. Anything that lists pictures for a person orders them itself (by name or by when they were added, if that is ever stored), never by the order of `site.assets`.

Putting a returning key back in its schema's order was looked at and not done: what is stored keeps the key order it was written in (a section or a brief a model wrote, content set with `setProp`), so the schema's order would match only content that happened to be written in it, and a key put back "in order" among keys that are not would change the text all the same. Putting it back exactly where it was would need every such inverse to carry its whole parent object (the whole brief, the whole section) for a difference nothing reads.

### What `applyOp` refuses, and what it leaves to the invariants

`applyOp` refuses whatever would make its own result or its inverse ill-defined, and whatever would leave a value that is not shaped like a site: **its result always passes `parseSite`** when the site given did. It refuses:

- an operation that is not shaped like one (`invalid-op`), including new ids for details that do not match the details in the section being copied, a detail at the whole of a section's content (the empty path), `null` for an entry of a list or for the whole content, and no value where there is no starting value;
- a page, section, picture or detail the site does not have, a detail whose path leads nowhere in its section, and a part of a section that is not there (`unknown-node`);
- a new id already used by a node of its kind anywhere in the site (a section on another page, the shared header or footer, a detail), or given twice in one operation (`id-taken`);
- a position outside its list (`out-of-range`), the list of pages, sections or details, or a list inside a section;
- an address another page has, the empty one included: a second page without an address would be a second home page (`slug-taken`);
- a list over its limit (30 pages, 40 sections on a page, 500 pictures, 500 details to check) and removing the only page (`limit-reached`);
- removing, moving or copying a shared section (`shared-section`);
- a section that does not fit its block: an unknown block or layout, content its layout's schema refuses (with the field's path), or a block not made for the place it goes (`invalid-section`); for the operations inside a section, the section as it would be after the change;
- an AI change to a locked look, or to the lock (`brand-locked`);
- an AI confirming a detail to check (`owner-only`);
- a second detail at a place in a section that already has one (`already-flagged`).

Left to the invariants, which run after a whole transaction, because a later operation in the same transaction may restore them:

- **exactly one home page.** Removing the home page, or giving it an address, is applied; the same transaction can give another page the empty address (`slug-taken` keeps it to one at a time, so a swap goes through an address of its own);
- **links** to a page or section that no longer exists (removing a linked page or section);
- **pictures in use**: removing a picture a section shows;
- **fonts** the registry does not offer, set with `setBrand`;
- every section valid for its block and placement across the whole site (`applyOp` checks the sections an operation carries or changes, not the rest);
- details to check that point at a value no longer there, two details at one place, and a detail at the whole of a section's content, in a site that was not made by these operations (one read from disk): no operation makes one, and the invariant is the backstop. The operations rely on it: an inverse that puts back a detail is refused if another detail already holds its place.

### Errors

```ts
type OpError = {
  code: OpErrorCode;
  message: string;      // the first problem, for the owner: what happened, then what to do
  path: Path;           // where in the operation: ["section", "props", "items", 0, "title"], ["value", "title"]; [] for the whole
  field?: Path;         // for a mistake in a section's content: the path inside its properties, ["items", 0, "title"]
  problems: Problem[];  // every problem found, each with its path from the root of the operation
  node?: { kind: "page" | "section" | "asset" | "fact"; id: string };  // for the AI's repair loop, never shown
};
```

| Code | When |
| --- | --- |
| `invalid-op` | The operation is not shaped like one: an unknown `type`, a missing, extra or wrong value (a name too long, a colour written another way, `-0`, a key holding `undefined`), new ids for details that do not match, a detail at the whole of a section, `null` for an entry of a list or the whole content, no value where there is no starting value. |
| `unknown-node` | It names a page, section, picture or detail the site does not have, or a part of a section that is not there (or is not a list, for a list operation). |
| `id-taken` | A new id it carries is already in use, or given twice. |
| `out-of-range` | A position outside its list. |
| `slug-taken` | Another page has that address (the home page has the empty one). |
| `limit-reached` | A list would go over its limit, or the only page would be removed. |
| `shared-section` | The header or footer would be removed, moved or copied. |
| `invalid-section` | A section it carries, or the section it changes as it would be after the change, does not fit its block, layout or place; `field` is set for a problem in the content. |
| `brand-locked` | The AI tried to change a locked look, or the lock. |
| `owner-only` | The AI tried to confirm a detail to check ("Only you can confirm a detail to check, so the AI didn't confirm it. Check it yourself, and confirm it if it's right."). |
| `already-flagged` | That part of the section is already a detail to check (`node` names the one there). |
| `fault` | Reading the operation threw or changed it, or something else unexpected happened: a fault in the builder, not the owner's doing ("This change couldn't be saved because of a fault in the builder, not anything you did. Nothing was changed. Try again."). |

Messages name things the way the interface does ("the page “About us”", "the section at the top of every page", "“Main colour”", "“Items”"), never an id, a property name or a code, and use only the words of `docs/ui-guidelines.md` section 9. Problems in an operation's values reuse the readers' wording; a message for a mistake the owner cannot make by hand (an id that clashes) says nothing was changed and to try again.

### Adding an operation

An operation is added by adding its schema to `opVariants` and to `opSchema`'s list (`ops/schema.ts`), a handler to `handlers` (`ops/apply.ts`, whose type makes a missing handler a type error), and a case to `touches` (`ops/touches.ts`, a switch over the union). If it carries a section's content, `contentCarried` (`ops/read-op.ts`) returns the paths of that content in the operation, so a `-0` in it is left for `validateSection` to name by the field's label; if it writes over text a person could be asked to check, `writtenOver` (`ops/clears.ts`) says which part, so `factsClearedBy` lists what it clears. The tests that range over every type (`apply.test.ts`'s samples and its table of errors, `touches.test.ts`'s expectations, the random walk in `walk.test.ts`) make a missing case a type error or a failure. The shared pieces are there to reuse: `findSection` (a section wherever it lives, with its page and place), `replaceSection` (the same place, copying only the path to it), `placementOf` (the placement to pass `validateSection`), `removeFactsWhere` and `restoreFacts` (details that go, and the operations that put them back at their places), `shiftFacts` and the shifts `insertShift`, `removeShift`, `moveShift` (details that follow the entries of a list), `placeIn` and `replacedAt` (what is at a path in a section's content, and a copy with it replaced), `sectionSchemaOf` (a section's block and layout schema), `sectionContentError` and `editedContentError` (an `OpError` with the field's path from a `SectionError`, for a section carried or changed inside), `refuse`, `unknownNode` and the naming helpers (`pageName`, `sectionName`, `slotName`, `listName`). Nothing exported from the package changes a site except by returning a new one from `applyOp`.

### Transactions and history

**A change is a transaction: all of its operations or none, a site that cannot become invalid, and an undo that cannot fail.** `packages/site-model/src/history` holds them. One owner action is one transaction; one AI turn is one transaction, however many operations it holds. Undo, redo and bringing back a version are transactions too, appended to a log that is never rewritten. Everything here is plain data in and plain data out: a site, a log and versions go in, a site and a transaction to append come out, and nothing is kept between calls that changes an answer (see "Which check, and when" for the one thing that is remembered, and why it cannot). Ids and times are passed in; nothing reads a clock or a random source.

```ts
type Transaction =                  // one of four kinds, each with exactly its own fields
  | Common & { kind: "change"; actor: "owner" | "ai"; summary?: string; runId?: string; final?: true }
  | Common & { kind: "undo" | "redo"; actor: "owner"; undoes: TransactionId }
  | Common & { kind: "restore"; actor: "owner"; versionId: VersionId; final?: true };
type Common = {
  id: TransactionId;
  at: string;                       // "2026-11-30T09:15:00.000Z": a real UTC date and time, as toISOString() writes it; passed in
  label: string;                    // 1–120 characters: "Changed the heading", shown in history and in "Undo: …"
  startedWithProblems?: true;       // the site it started from was not whole (see "A site that is not whole")
  endsWithProblems?: true;          // the site it gave is not whole
  ops: Op[];                        // as applied, in order, up to 10,000 (`historyLimits.ops`)
  inverse: Op[];                    // applied in order to the site after, gives back the site before
};
type Version = { id: VersionId; name: string; at: string; site: Site };   // name 1–80 characters
```

`summary` is up to 2,000 characters (what an AI turn changed and why), `runId` the harness's id for the run, `undoes` the transaction whose inverse an undo or redo replays, `versionId` the version a restore brought back, and `final` marks a change the owner made knowing it can't be undone (see "A site that is not whole"). `transactionSchema` (a union by `transactionKindSchema`) and `versionSchema` are strict like everything else, and `parseTransaction` and `parseVersion` read a stored one into a private copy through the guarded readers (problems in plain language, never a throw): an undo without `undoes`, a change with one, a restore without `versionId`, an undo by the AI, and `final` anywhere this package does not make it (on an AI's change, or on a change or restore that did not start from a site with problems) are all refused there. `transactionMetaSchema` reads what describes a new transaction (`TransactionMeta`); `TransactionKind` is the kind. `historyLimits` holds the bounds; `isoTimeSchema` the time, checked against the calendar by arithmetic (no thirteenth month, no 30 February, no 24:00). The shape differs from the first design in the keys each feature needs: `kind` and `undoes` let the cursor be worked out from the log alone; `versionId` says which version a restore brought back; `startedWithProblems` lets undo return exactly to a site that was read from disk with problems, and to no other broken site; `endsWithProblems` says the site it gave is not whole (for the history panel and M4; nothing here decides on it); `final` stops undo at a change that cannot be undone.

#### Applying a transaction

```ts
applyTransaction(site, input: TransactionInput, registry): Result<{ site: Site; transaction: Transaction }, TransactionError>
type TransactionInput = TransactionMeta & { actor: "owner" | "ai"; ops: readonly unknown[] };
type TransactionMeta = { id: TransactionId; at: string; label: string; summary?: string; runId?: string; final?: true };
```

- **In order, with `applyOp`'s rules, as the actor.** Each operation may be a value to read or a `ReadOperation`; the input is read once (each key of it, each entry of `ops`, each operation through the guarded readers), so a value that answers differently the next time it is read is applied as it was first read.
- **An owner's edit clears what it covers, as operations.** After each operation of an owner's transaction, the `confirmFact` operations for the details to check it clears (`factsClearedBy`'s rule, on the site just before that operation within the transaction, in the order the site lists them) are applied and stored right after it. An AI's transaction gets none; undo and redo get none. So the browser and the server, running the same function on the same input, get strictly equal sites and strictly equal stored transactions.
- **What is posted and what is stored.** The browser posts what the owner did (the input); the server runs `applyTransaction` on it and stores what it returns. The stored form posted again gives the same transaction: a `confirmFact` in the input for a detail that this transaction's own clearing already confirmed is already done and is not applied again (an owner who edits flagged text and presses Confirm in one action gets one confirmation). It is not dropped anywhere else, so a `confirmFact` for a detail that is not there is refused as usual.
- **Then the end is checked.** A transaction may break an invariant half-way if a later operation repairs it (the home page's address given to another page through a second step; a page removed together with the links that led to it); one that ends broken is refused whole (`leaves-problems`, with every problem). An AI's transaction that takes a flag away while its value stays is refused (`flag-removed`, below). On a site with problems, the transaction must also come back exactly when undone and redone (below).
- **Nothing changes on a refusal**: the site given is returned untouched (nothing here changes what it is given), and the error says which operation failed and why, or what the site would have been left with. What describes the transaction is written by the app or the harness, never typed by the person, so a wrong one is refused with which part the builder gave wrongly ("This change couldn't be saved because the builder gave its description in the history wrongly, not because of anything you did. …"), with the readers' problems beside it in `input`.
- **What is returned shares nothing.** The stored transaction's operations and inverse are copies of their own, so they share no object with the site returned beside them (nor do the operations `addOperation` returns). Nothing returned may be changed by the caller all the same: sites are never changed once made.
- **Ids.** `applyTransaction`, `closeTransaction` and `restoreVersion` are not given the log, so the caller (M1-T04) must give each transaction an id the log does not hold; a log with an id twice gives `damaged-history` for good. `undo` and `redo` are given the log, and refuse an id it already holds.
- Never throws: an input that throws when read gives `fault` or, for an operation, `op-refused` with the operation's `fault`. Measured roughly: 95 µs for an owner's edit inside one of the bakery's sections (30 µs applying it, 30 µs the check of what changed), about 60 µs for its undo.

#### Reading an operation once

`readOperation(value): Result<ReadOperation, OpError>` reads an operation once, for every check and for applying it: the harness reads what a model wrote, checks it against a scope (`isWithinScope`, through `touches`), and applies it (`addOperation` or `applyOp`), each taking what was read; `factsClearedBy` takes one too. The error for an operation that cannot be read is the one `applyOp` gives. A `ReadOperation` holds the private result of the read, frozen, in a private class field that only `read-op.ts` reads, and only `readOperation` can make one (its constructor needs a key kept in that module), so it cannot be forged: a lookalike object, a proxy of one, an object made from its prototype or a value that is not one at all is read as an ordinary, unread operation, exactly as before, and refused if it is not one. `type` names the kind; `JSON.stringify` writes the operation. Applying one copies the operation (it is not parsed again), so two sites never share an object through it. An unread value given to any of these functions is read exactly as it always was.

#### Which check, and when

`checkInvariants(after, registry, { since: before })` equals the full check only when `before` passed the full check against the same registry and `after` was made from it by `applyOp`. The history keeps to that by remembering the full check's answer for each site it has checked or made, per registry object (a `WeakMap` from the registry to a `WeakMap` from the site to its problems). A site it has not seen (one read from disk, or any site with a registry object it has not been checked against, such as the one made after a restart or after a block's definition changed) gets the full check first; the check of what changed is used only for a site made here, by `applyOp`, from one remembered as whole against the same registry object; a site that is not whole is followed by the full check. What is remembered changes how long a check takes, never its answer, under one rule every caller already keeps: a site is never changed once made (nothing in the package changes one). A registry is the same registry while it is the same object. M1-T04 and M4 can therefore pass the site they read and the registry they have; the first transaction on a site read from disk costs one full check (0.6 ms on the bakery, up to about 175 ms on the largest site), and later ones about a millisecond. On a site with problems every transaction costs a full check, since the check of what changed is not defined after it.

#### A site that is not whole

A site read from disk may fail the full check (it was damaged, or a block's definition changed since it was saved). Refusing every transaction until everything is fixed would be a dead end, so on such a site **a transaction is accepted when it adds no problem**: the places of every problem after it, counted by the problem's code, what it is missing, and the node it is in (or its path when it is in none), are no more than before it. The comparison is between complete lists: the full check uncut (`allInvariantProblems`, inside the package; `checkInvariants` lists 99 and says how many more), so on a site with more than 100 problems fixing a listed one does not bring an unlisted one into view as new. It costs what the full check costs, since the whole site is checked either way. Fixing one problem, changing something unrelated, or moving an entry inside a section that already has a problem are accepted (the field inside the section is left out of the count, so a move is not a new problem); a new broken link, a second link from the same section to a page that is already missing, or another section linking to it, is refused (`adds-problems`, listing only what it adds). **A section that does not fit its block** (its block or layout gone, its content refused by a rule tightened since, or in a place it may not go: `unknown-block`, `unknown-layout`, `invalid-props`, `wrong-placement`) cannot have its content looked at, so the check finds none of its links and pictures. Its link and picture problems (`broken-link`, `link-to-shared`, `missing-picture`) are therefore not counted as added, nor towards the count of places they share with another section (two sections using one id share it): whatever it holds was there already, unseen, so when it and another section lead to the same missing page or show the same missing picture, the link its fix shows does not make the other section's look new. A page section is known by its id; the header and footer by their slot, so whatever section holds the slot afterwards is covered, a replacement under a new id included (the only fix for a header or footer whose block is gone or does not belong there, since they are never removed). **A page section whose id another section uses too** (only a damaged file has one) is known by its rank among the sections using that id, in the order the site lists them (the header, the footer, then each page's from top to bottom), which is the order an operation naming the id searches them in: so a fix that keeps the id reaches it when it comes first and lands on the same rank, while the other section, which fits, keeps its own rank and its links and pictures stay counted, even when sections added or removed above them move both on the page. Once only one section uses the id (only a change the owner confirms can't be undone takes one away, since no operation can put it back while another holds the id), the one left is covered if it is a page section, whichever of them it is; when three or more used it and one is taken away, none is. When the section that does not fit comes after the other, an operation naming the id reaches the other one, so the id's own problem comes first there ("Remove one of them and add it again": removing reaches the first one, with `final`), and the section then fixes like any other. **The one case left open:** a page move in the same change that changes which section holds that rank gives the exemption to the section that then holds it, for that change: the owner or the AI could then set a link leading nowhere in it, or remove a page it links to, and the link shows afterwards as an ordinary problem. It needs a damaged file with an id that several sections use, one of them no longer fitting, and them on different pages. Moving the section itself behind the other is no way round: an operation naming the id would then reach the other one, so the move cannot be undone and needs the owner's `final`. Fixing such a section (choosing one of its layouts, shortening what a rule now limits, replacing the header or footer with one carrying the same links) is accepted when the only problems it shows are in its own content, and they then appear as ordinary problems with their own fixes, so a person is never sent between the section's problem and its link's. A page section added under a new id is new content, and its links and pictures are checked like any other: the way to swap a page section that no longer fits for another kind is to remove it (with `final`) and add the new one with content that leads somewhere. What this lets through, and only on a site that has such a section at the start (a site without one, whole or not, is untouched): removing a page, section or picture that such a section's links or pictures use is not refused there, and fixing the section may bring in content with a link or picture problem of its own, which then shows as an ordinary problem. It is stored with `startedWithProblems: true` (and `endsWithProblems: true` while problems remain), so its undo brings that site back exactly, problems and all; an undo of a transaction that started whole must end whole (otherwise it is refused, which with the same blocks would be a fault). A value that cannot be read as a site at all refuses every transaction (`unreadable-site`): `applyOp` trusts the site it is given.

**Every transaction accepted on a site with problems comes back exactly.** Some changes there could not: no operation can put back a detail to check that points at nothing (about a section the site does not have, about a part a section does not have, or a second detail about one place), a section that no longer fits its block, an id used twice or an address two pages share, because the operations that would put them back check what they put back. So before a transaction on a site with problems is accepted, its inverse is applied as undo would apply it and must give the site before exactly, and the inverse of that, as redo would, the site after (applying only, as `applyOp` applies; a few operations' cost). A transaction that would not come back is refused (`would-not-undo`), in words true for the owner and for the AI's repair loop: "Nothing was changed, because this change couldn't be undone afterwards: it changes something in your site that needs fixing (a detail to check about a section that isn't there). Only the site's owner can make a change like this, by confirming it can't be undone; confirming also means nothing done before it can be undone any more." **That is the way forward**: the owner, told so, confirms, and the editor sends the same change again with `final: true` (in the transaction's description, or in `restoreVersion`'s stamp to bring back a saved version over the problems). It is then accepted if it adds no problem, stored with `final: true`, and undo stops at it: the cursor offers nothing earlier, since the steps behind it cannot be reached without it. Only the owner may confirm one (an AI's `final` is refused, by `closeTransaction`, `stopTransaction` and `applyTransaction` alike), a change that does come back is never stored as final, and undo and redo never are. So no site is a dead end: every problem can be fixed, each fix either undoable or confirmed by the owner as final, and a whole site never gets a `final` change, because there every transaction comes back (the property test). M4 shows the problems (`checkInvariants` on the site it loaded) with places to go to; M5 asks the owner before sending `final`.

#### Only the owner clears a flag

A detail to check goes with its value, so without a rule an AI could make a flag disappear while the value stays: remove a flagged entry and insert the same entry, switch a flagged field off and on, replace the list around it and put it back, change the layout there and back, remove the section and add it again (under its id or another), or flag something else under the same id. **An AI's transaction is refused (`flag-removed`) when a detail that was there before it was removed by any of its operations, and at its end a value strictly equal to that detail's value is at an unflagged place, along the same field (the same path, any position in each list on it), in a section the transaction changed or added, that the transaction wrote.** A place is flagged when a detail is on it or on anything holding it (the entry, the list). A place was not written by the transaction when the object holding its value is an object the section held before (operations copy only the path to what they change, and never put an object of the site, or of a `ReadOperation`, anywhere new), or, for a path with no list position, when the section had a strictly equal value there with no detail on it. A rewrite (the value changed: the flag stays or goes as the operations decide), a deletion for good, the flag kept on a copy (`duplicateSection` copies the details) and the value flagged again, on itself or on the entry holding it, are all accepted. The error's `failed` names the operation that removed the detail, and its message is true for the owner and the AI's repair loop alike: "This change wasn't made, because it would take away the detail to check “…” but keep the same value. A detail to check stays until the site's owner confirms it. Make the change with that value marked to check again, or leave it as it was." Its cost: nothing is looked at unless a detail that was there before was removed, and then only the changed sections along one field; an honest change is refused only when the AI removes a flagged value for good and, in the same transaction, writes a strictly equal value into the same field of a section it changed (two menu entries at one price, one removed and the other edited), which the repair loop can satisfy by flagging what it wrote. Across transactions it does nothing: an AI that removes a flagged value in one turn and writes it again in the next writes a new value, which M3's harness must flag as it flags anything the AI invents. The owner's transactions are not held to it.

#### Undo and redo

```ts
historyCursor(log): Result<HistoryCursor, TransactionError>
undo(site, log, registry, stamp: Stamp): Result<{ site; transaction }, TransactionError>
redo(site, log, registry, stamp: Stamp): Result<{ site; transaction }, TransactionError>
type HistoryCursor = { undo?: CursorStep; redo?: CursorStep };
type CursorStep = { transactionId: TransactionId; label: string };
type Stamp = { id: TransactionId; at: string };   // stampSchema
```

The log is every stored transaction, oldest first, and `site` is the site after all of it. What undo and redo would do is worked out from the log alone, by walking it with two stacks: a change or a restore goes on the done stack and empties the redo stack; one marked `final` empties both; an undo takes the top of the done stack (it must name it in `undoes`) and goes on the redo stack; a redo takes the top of the redo stack (it must name it) and goes on the done stack.

- **Undo** replays the inverse of the transaction on top of the done stack; **redo** replays the inverse of the undo on top of the redo stack. Each returns the transaction to append (`kind` `undo` or `redo`, `undoes` that transaction's id, the owner's, and the label of the change it is about, so the top bar shows "Undo: Changed the heading" after any number of undos and redos).
- Undo after undo walks further back; redo after undo walks forward; undoing an undo is redo, and undoing a redo undoes the change again, never a third thing.
- **A new change ends the redo side.** The log then holds the change, its undo and the new change; nothing is lost from it, but redo no longer reaches what was undone. Undo walks back over the new change and then to the change before the one undone.
- **Replayed as the owner, with nothing added**: no `confirmFact` for what an edit clears, no rule about the AI's flags. What is replayed was accepted when it was made, and must rebuild a site exactly whoever made it (an AI's flag is undone by a `confirmFact`, which only the owner may send).
- **Undo cannot fail when the blocks are what they were.** From a whole site, every transaction comes back; from a site with problems, only transactions that were found to come back are accepted (or are `final`, which undo does not reach). The property test checks it over random transactions from whole sites and from sites with problems (a broken link, and a detail to check of each of the three kinds that point at nothing), undoing everything back to the start strictly. The inverses are still checked: every operation is read and applied with `applyOp`, so a section brought back is checked against today's blocks. The end is checked when the change undone started whole (it must end whole, or, on a site that has problems now because the blocks changed, add none); it is not checked when the change started from a site with problems, since the undo then brings back that site, and the history does not keep that site's problems to compare with. With the same blocks it is that site exactly; if the blocks changed since (a font withdrawn), it may also hold what no longer fits today, which the full check on load reports, as it would for the same site read from disk.
- **A block that changed.** If a block's definition changed between a change and its undo so that what the undo brings back no longer fits (its block or layout gone, its content now refused), the undo is refused (`cannot-undo`, or `cannot-redo`), saying what it would have meant and what the person can do: "“Removed a section” can't be undone, because it would mean adding a section to the page “About us”, which no longer fits your site. Nothing was changed. You can keep working, or bring back a saved version." Nothing is appended, so the history stays as it was: a new change, its undo and redo, and bringing back a version all work, and undo offers the same step again (and refuses it again) when the owner gets back to it.
- A log that does not fit together (an undo or redo that names no transaction, or not the last one in effect, an id twice) gives `damaged-history`; nothing to do gives `nothing-to-undo` or `nothing-to-redo`; a stamp whose id the log already holds is refused (`invalid-transaction`).

`replayTransaction(site, transaction, registry)` applies a stored transaction's operations again exactly as stored (as the owner, nothing added) and, given the site it started from, gives exactly the site that was returned with it, whatever its kind: a change, an undo or redo (one that returns to a site with problems included), a restore, a stopped build, a `final` change. This holds whatever today's blocks are: the rules a transaction is held to when it is made (no problem added, the AI's flags, coming back when undone) were met when it was accepted, so nothing about the site's problems is checked here; what today's blocks make of the result is the full check's to say, as for any site read from disk. It refuses only an operation `applyOp` no longer applies (a section of a block that has since gone) and a transaction that cannot be read. That can only be the log's last line, since the line is appended before the site is written and the person is told a change succeeded only after both: so it was never confirmed to anyone. M1-T04 then moves that line out of the log into a side file kept for inspection (not deleted), and the history continues from the site on disk; this recovers an unfinished write, it does not rewrite history (the cursor, undo and redo read the whole log they are given, so the line must not stay in it). It is for bringing a site forward along its own log after a stop between two writes (below), not for transactions from anywhere else.

#### A transaction made one operation at a time

```ts
openTransaction(site, registry, actor): Result<OpenTransaction, TransactionError>
addOperation(open, op, registry): Result<Added, TransactionError>
closeTransaction(open, registry, meta: TransactionMeta): Result<{ site; transaction }, TransactionError>
stopTransaction(open, registry, meta: TransactionMeta): Result<Stopped, TransactionError>
type Added = { open: OpenTransaction; ops: Op[] };
type Stopped = {
  site: Site; transaction: Transaction | undefined; kept: number;
  rolledBack: { count: number; inverse?: Op[]; reason: TransactionError | undefined };
};
```

An AI turn is applied as the model writes it: the harness reads each operation (`readOperation`), checks it against the run's scope, and adds it. `addOperation` applies one operation as the open transaction's actor, with the owner's clearing after an owner's edit, and returns a new open transaction and the operations as applied (copies: what a browser applying the same changes applies); a refused operation gives `op-refused` with `applyOp`'s error and leaves the open transaction as it was, usable. Invariants are not checked on the way: a build passes through broken states (a page linking to one not added yet). `closeTransaction` checks the end exactly as `applyTransaction` does and gives the stored transaction; a refusal leaves the open transaction usable, so the repair loop can add operations that fix what was reported and close again. `applyTransaction` is an open transaction, each operation added, closed: one code path. An `OpenTransaction` keeps its state in a private field, so a site that was not made from the one it was opened on by `applyOp` cannot be closed into the history; `site`, `start`, `actor` and `count` can be read.

**A build stopped half-way** keeps the operations already applied, as one transaction the owner can undo: `stopTransaction` (an AI's `final` refused up front, so a build is never dropped by it) keeps every operation added if they can be closed (the site whole, or on a site with problems none added and the change coming back exactly; for the AI, no flag taken away with its value kept); otherwise the first ones, up to the last point at which they could, and takes the rest back. `rolledBack.inverse`, applied in order to the open transaction's site, gives the site kept, for a browser that applied every operation as it came; it is left out when it would not (only on a site that started with a problem no operation can put back, such as a detail to check that points at nothing), and the browser then takes `site`. `rolledBack.reason` is what keeping the rest would have left. When no point after the start qualifies, nothing is kept and no transaction is made. The kept transaction is an ordinary `change`, and undo reverses it exactly. Keeping a broken state was not an option (the site must stay whole), and refusing the whole build would throw away the pages that were finished; the last whole point keeps everything that can be kept. **Its cost**, for M3: stopping looks back from the last operation and checks each point until one qualifies, with the check of what changed from a whole start (57 ms for 600 operations on a site of 105 sections when the very first broke it) and the full check from a site with problems (1.6 s for the same). A build on a site with problems should therefore be closed in parts (one transaction a page) rather than stopped after hundreds of operations.

#### Versions

```ts
createVersion(site, meta: VersionMeta): Result<Version, TransactionError>
restoreVersion(site, version, registry, stamp: RestoreStamp): Result<{ site; transaction }, TransactionError>
type VersionMeta = { id: VersionId; name: string; at: string };              // versionMetaSchema; name: versionNameSchema
type RestoreStamp = { id: TransactionId; at: string; final?: true };         // restoreStampSchema
```

A version is the whole site with a name and the time it was saved; saving changes nothing, so it is not a transaction, and it is never refused because the site has problems (a person can always save). **There is no operation that replaces a whole site, and none was added.** Bringing a version back computes the ordinary operations that turn the current site into the version's and applies them as the owner like any transaction, so nothing goes round the operation layer: every section brought back is checked against today's blocks, and the stored transaction (`kind: "restore"`, the owner's, `versionId`, labelled "Brought back the version “Before the launch”") holds the operations and their inverse like any other, so undo replays the inverse exactly. An operation carrying a whole site was considered: its inverse would carry the whole earlier site (the size of two sites for every restore, where the computed operations carry only what differs), `touches` would have to list every node, and the AI must never send one, so it would need a refusal of its own; computing the operations needs none of that.

The operations (computed inside `versions.ts`, not exported) are ordered so that each is valid where it is applied: details to check are confirmed first and flagged again last, in the version's order (unless the list and every section with a detail are unchanged); pages and sections that go are removed before those that come are added, so no id is in use twice and no list goes over its limit; when every page goes, the first stays, emptied, until the first page of the version has come; page addresses on their way elsewhere pass through addresses neither site uses (`moving-page-1`…), so no two pages ever share one; the header and footer are changed in place (`setLayout` with content, `setHidden`) when they keep their id and block, and otherwise replaced, through a section of their own (`sec_restoring1`…) when the id they need is still in use by the other slot; pages and sections that are the same in both are left alone; then pictures, the site's name, language, brief (with `null` for keys the version leaves out) and look (the lock included), and the menu's order.

`restoreVersion` reads the version through its schema, refuses one of another site, and gives the version's site **the full check against today's blocks**. Bringing it back follows the rule every change follows: it is accepted when it adds no problem the site does not have now, and is otherwise refused (`version-unfit`) with what the version has that needs fixing, in plain words and without advice meant for a live site: "The version “Before the launch” has something that needs fixing that your site today doesn't: a section in a layout the builder doesn't have any more. Your site hasn't changed. Choose another version." (a version saved before a block's definition changed, or one saved with a broken link, brought back onto a whole site). A version saved while the site had problems comes back onto the same problems when the operations can put them back: a broken link, a missing picture, a withdrawn font. Problems no operation can put back (a detail to check that points at nothing, a section that no longer fits its block) come back only where the site still has them, unchanged, so the steps leave them alone; otherwise the version is refused (`version-unfit`, "…can't be brought back, because part of it can't be put back as it was. Your site hasn't changed. Choose another version."), and `final` does not help, since it is the bringing back, not the undo, that cannot be done. The steps find pages, sections and details by id, so when either site uses an id twice the version is refused up front with what to do: onto a site that does, "A saved version can't be brought back right now, because your site has two parts the builder can't tell apart. Your site hasn't changed. <first step> then bring the version back.", the first step worded by what uses the id: two sections, "First remove one of the two sections, or, if one of them is the section at the top or bottom of every page, replace that one;"; two pages, "First remove one of the two pages (if that would leave your site without a home page, make another page the home page before removing it);"; two details to check, "First confirm one of the two details to check;"; a mix, "First deal with each pair: remove one of two sections or pages (if that would leave your site without a home page, make another page the home page before removing it), replace the section at the top or bottom of every page, or confirm one of two details to check;" (two pictures cannot share an id: each is filed under its own). Each step names its node by id and reaches the first of the two in the order the site lists them (sections: the header, the footer, then each page from top to bottom), whichever the person meant, and is an accepted change with `final` (the one removed or confirmed cannot be put back while its twin holds the id; a whole saved version, brought back afterwards, does put it back). Removing the first of two pages is refused when it is the home page, since no page would be left as the home page; making another page the home page first (both addresses in one change, which can be undone) lets the removal through, and so does one change that removes the page and gives the other one the home page's empty address. When a page section reuses the header's or footer's id, removing reaches the shared section and is refused (it is never removed), and replacing the header or footer, which gives it a new id, is the way, accepted with `final`. A version that uses an id twice is refused ("Choose another version."). The pre-check compares problems as any change does, exemption included: a version whose section fits but has a link or picture problem passes it when that section does not fit in today's site (today's problems hide its content), and brought back with `final` it shows that broken link, as an ordinary problem. The result must then be the version's site exactly (every value, list order and absent key; not the order of an object's keys), or it is a fault, which no pair of readable sites reaches. From a site with problems, the restore must come back exactly when undone and redone, or it is refused (`would-not-undo`) unless the owner confirms it can't be undone (`final` in the stamp): bringing back a whole version is how a site whose details to check point at nothing gets whole in one step. A site that already is the version gives `no-change` ("…so nothing needed bringing back. Choose another version if you were looking for a different one."). What describes a version is the person's name for it, whose problem is named by its field ("“Version name” is empty…"), and the builder's id and time, whose problem says the builder gave it wrongly.

#### Errors

```ts
type TransactionError = {
  code: TransactionErrorCode;
  message: string;                  // for the owner and the AI's repair loop: what happened, then what to do
  failed?: FailedOp;                // which operation, what it does, and why
  problems: InvariantProblem[];     // what the site would have been left with
  input?: Problem[];                // what describes the transaction, when that is what is wrong
};
type FailedOp = { index: number; does: string; error: OpError };
```

| Code | When |
| --- | --- |
| `invalid-transaction` | Its id, time, label, summary or run is not right, `ops` is not a list, it holds no operations or more than 10,000 (sent or stored), the AI asked for `final`, or an undo's or redo's id is already in the log. |
| `op-refused` | An operation was refused: `failed.index` is its place (from 0), `failed.does` a few words naming it ("removing the page “About us”"), `failed.error` `applyOp`'s error. For a transaction of several: "Nothing was changed: the third of its 4 changes (removing a section) couldn't be made. That section isn't in your site…" |
| `leaves-problems` | It would leave the site not whole: the first problem's message, how many more, and every problem. |
| `adds-problems` | On a site that was not whole: it would add a problem (only those it adds are listed). |
| `would-not-undo` | On a site that was not whole: it could not be undone afterwards; made again with `final`, the owner's, it is accepted, and undo stops at it (`problems`: what it fixes). |
| `flag-removed` | The AI took a detail to check away and kept its value; `failed` names the operation that removed it. |
| `cannot-undo`, `cannot-redo` | What the undo or redo would bring back no longer fits, or would not come back exactly (`failed`, or `problems`). |
| `nothing-to-undo`, `nothing-to-redo` | There is nothing to undo, or nothing to redo (a `final` change empties both). |
| `version-unfit` | A version that cannot be read, is another site's, has a problem the site today does not (`problems`), cannot be put back as it was, or is brought back where either site uses an id twice. |
| `no-change` | The site already is the version. |
| `empty` | An open transaction closed with no operations. |
| `unreadable-site` | The site cannot be read as a site at all. |
| `damaged-history` | The log does not fit together. |
| `fault` | Something unexpected: a fault in the builder, not anyone's doing. |

Messages are plain sentences with no ids or code words. Whatever the error, nothing was changed, and the site given is returned untouched. The `problems` list is complete, not cut at 100 like `checkInvariants`'s, so a caller that passes it on (M3's repair loop, M4's list) should cut it.

#### What M1-T04 stores, and in what order

- **The log**: each `Transaction` exactly as returned, one per line, appended in order (`history.jsonl`). Nothing else is needed for undo and redo after a restart: the cursor is worked out from the log, and every inverse is in it. Read each line with `parseTransaction`. Give every transaction an id the log does not hold.
- **The site**: the site as returned, after the last transaction in the log (`site.json`), written with the id of the transaction it follows, so that it can be checked against the log on start.
- **Versions**: each `Version` as `createVersion` returned it (`versions/<id>.json`); read with `parseVersion`. A version is never changed.
- **Order of writing**: append the transaction to the log first, then write the site (atomically, with the id of that transaction). After a stop between the two, the site on disk is one transaction behind the log; on start, a site whose transaction id is not the log's last is brought forward with `replayTransaction` for each transaction after it, which gives exactly the site that was returned, for every kind, whatever the blocks are after the restart (today's problems are then the full check's to report). The one exception is a line with an operation `applyOp` no longer applies: that change was never confirmed to anyone (the person is told only after both writes), so M1-T04 moves the line out of the log into a side file kept for inspection, not deleted, and the history continues from the site on disk. The other order would leave a site holding a change the log does not know, which undo would then work against.
- **The log is the server's own file, and is trusted as such.** `parseTransaction` checks each line's shape, not its truth: a hand-edited or corrupted line could, for example, carry `startedWithProblems: true` on a change that started whole, and the end check of that change's undo would then be skipped (undone after a font was withdrawn, it would give a site with `unknown-font`). The full check on load reports whatever does not fit, as for any site read from disk.
- Keys may come back in another order (see "Key order"); nothing compares saved sites as text. Each call takes the site and log as read and the registry the server holds; keeping the site in memory between requests saves the full check a site read from disk gets first.

**As built (M1-T04, `apps/builder/src/server/store/file-store.ts`).** The store keeps to the above, with these particulars:

- `site.json` is `{ "format": 1, "after": <transaction id or null>, "site": <the site> }`: `after` is the id of the last log line the site includes (`null` before the first). Every record is written as `JSON.stringify` writes what the history returned; no key order is imposed and nothing is compared as text.
- **On opening**, the lines up to `after` must all read (newline-terminated, valid UTF-8, JSON, `parseTransaction`), hold no id twice, and fit together (`historyCursor`). Each line after `after` is replayed in turn; the first that cannot be (a torn line with no newline, one that does not read, an id the log already holds, an operation `applyOp` no longer applies, or a log that would no longer fit together) is moved, with everything after it, to `history.set-aside.jsonl` (appended, kept), the log is cut back to just before it, and the person is told once ("The last change wasn't saved, because the builder stopped before it finished…"). If any line was replayed, `site.json` is rewritten with the new `after`. Setting aside first and writing the site second means a stop between the two only repeats the work on the next opening.
- **A damaged history** (a line that does not read at or before `after`, an `after` the log does not hold, or a log that does not fit together) cannot be a write that stopped, since only the last line is ever unconfirmed. The site on disk is the last one saved and is kept; the whole log is renamed to `history.damaged-<time>-<random>.jsonl` (kept), and then `site.json` is rewritten with `after: null`, so a site that follows nothing never meets the old log. The person is told once: changes before now can't be undone, the site itself hasn't changed, and any versions they saved are still there. Undo and redo work again from the next change.
- **A site that does not read** (not JSON, not a site record, or `parseSite` refuses it after migration) is a damaged project: it is refused with "This site couldn't be opened, because what's saved for it is damaged. Nothing was changed. If you saved a version of it, you can carry on from that." Its versions can still be listed and read, and a version's site can start a new project. `project.json` alone never makes a project unopenable: it holds only a copy of the site's name, the time it was made and empty settings, so when it can't be used it is rebuilt (the id from the folder, the name from the site, the time from the first log line or now) and the site is served. It is written back only when it was read and found missing, not JSON, the wrong shape or naming another project; when it could not be read just now, is over its limit or is not a regular file, the rebuilt one is served from memory, the file is left as it is, and it is read again the next time the project is used (M1-T14). One from a newer builder is refused, never overwritten.
- **Told once, from the files** (M1-T14). Each notice about an opening has a marker beside the log (`history.set-aside.untold`, `history.reset.untold`), written before the step that sets the change aside or resets the history, and removed when the notice goes out in an answer. So an opening that fails after its recovery, or a listing that recovered the project followed by a restart, still leads to the person being told at the next opening; if a marker can't be removed, they are told again later, never not at all.
- A site that reads but fails the full check is served and can be changed under the rule for a site that is not whole; the store does not check it.
- Ids for transactions and versions come from `newId` with the ids already in the log, or in `versions/`, as `taken`. `final` is passed through from the caller; the store never sets it.
- **Pictures (M1-T12).** A picture enters `site.assets` only through `addPicture`, as a transaction with one `addAsset` operation (the owner's, labelled "Added a picture"), committed like any other change, after its file is on the disk under `assets/<hash>.<ext>`. Its id comes from `newId` with every picture id in the site and in the log's operations as `taken`, so redo never meets a clash. `applyTransaction` refuses an `addAsset` operation from a caller; undo, redo and bringing back a version add back pictures the project has had, whose files are never deleted. Width and height are as Chromium shows the picture (other browsers not checked): a JPEG's or a PNG's EXIF orientation applied, and a GIF grown to its first frame. One known difference: a JPEG whose EXIF records halved pixel sizes at 144 dots per inch is shown by Chromium at the halved size and stored at its pixel size (with an orientation that turns it, stored 30 × 40, shown 15 × 20); no common real file was found that it affects. `docs/architecture.md`, "State and persistence", has the order of an upload, the types taken and the limits.

#### The property test

`property-1.test.ts` to `property-4.test.ts`, with the engine in `property-support.ts`: 200 random transactions a run, from the bakery or the minimal fixture (six runs in ten) or from the bakery with a problem (four in ten: a link to a page it does not have, a detail to check about a part a section does not have, two details about one place, a detail about a section the site does not have). Each transaction is built from fast-check's choices against the site as it stands (model-based: each choice is a kind of operation and numbers that pick what it acts on, so every one of the twenty-three operations is generated valid where it is applied, removals with the fixes they need), by the owner and by the AI, through open transactions (some stopped), with the owner's clearing and the rule about flags in play (ways round it from the AI must be refused and are accepted from the owner), undo and redo mixed in and compared with a stack of sites and their labels, versions saved and brought back, and at the end everything undone back to the starting site, strictly. A transaction refused (about 8% of them: 6% from whole sites, up to 17% from sites with problems, where every change that could not be undone is refused) is checked to have changed nothing and is followed by a plain rename, so every one of the 200 steps makes one change. On the way it checks that every stored transaction survives JSON (the log undo reads is the JSON copy) and, applied again with `replayTransaction` from the site before it, gives exactly the site returned with it; that every refusal's words are plain; and that nothing given is changed (every input and site is frozen); after whole sites, at every eighth transaction, that the check of what changed equals the full check on the site its operations reached (broken or whole); and at every twenty-fifth, that `applyTransaction` gives what the open transaction gave, that the same input gives strictly equal results twice, that the stored form posted again gives the same transaction, that the stored transaction reads back, and that the site adds no problem by the full check. 1,000 runs (250 a part) take about 320 seconds of processor time (about 78 seconds a part; runs from sites with problems cost about three times as much, every check after them being the full one); Vitest ran two parts at a time on the four-core machine they were measured on, so the parts took about 2 minutes 30 seconds together, and 5,000 runs about 13 minutes 30 seconds. The gate raises the count from the command line, at least 4 (one run a part; fewer is refused with a message):

```
HISTORY_RUNS=5000 npm run test -- --project site-model src/history/property
```

`HISTORY_SEED=<seed>` replays a failure fast-check reported.

### Invariants

**A site is whole when every invariant holds.** `checkInvariants(site, registry, { since? })` (`invariants.ts`) returns every broken one as an `InvariantProblem`, and an empty list for a whole site. `applyTransaction` runs it at the end of every transaction and rejects a transaction that ends broken, whole (see "Transactions and history"); M4 runs it on a site read from disk, to show the owner what is wrong with it.

- **Ids are unique across the site**: every page, every section (on pages and in the two shared slots), every picture and every detail to check has an id no other node has. Ids of different kinds cannot meet, since each kind has its own prefix and the site's schema checks it, so "unique" is checked over all of them together and in practice means unique within each kind. A picture is filed under its own id, which the site's schema already checks.
- **Addresses**: no two pages have the same address, and exactly one page has the empty one (the home page).
- **Fonts**: the look's heading and text fonts are in the registry's list (`registry.fonts()`).
- **Every section fits**: its block is in the registry, its layout is one of that block's, its content passes that layout's schema, and its block is made for where it is: the header slot holds a `header` block, the footer slot a `footer` block, and pages hold `page` blocks. This is `validateSection` with the placement of the section's place.
- **Every link leads somewhere the site has.** A link to a page leads to a page of the site; a link to a section leads to a section **on a page**. A link may not lead to the shared header or footer: it is on every page, so the link would have no page to go to (an export could only scroll the page already open), a link to "the top of the page" is not something an owner needs, and replacing the header gives it a new id, so such a link would break at every replacement. A link that should reach the contact details at the bottom leads to the contact page, or a section on it. Links to web addresses, phone numbers and email addresses are checked by their own schemas (and `isSafeLinkAddress`), not here.
- **Every picture's file is among the site's pictures**: a picture's `assetId`, when it has one, is a key of `site.assets`. A picture without one is a placeholder.
- **Every detail to check is about one value of a section the site has**: its section exists (on a page or shared), its path is not empty (not the whole content) and leads to a value in that section's content, and no two details are about the same section and path. `applyOp` keeps these for its own results; a site read from disk may break them, and an inverse that puts a detail back would then fail.

Content an operation writes can name a page, a section or a picture that does not exist (a `setProp` writing a link to a page the site does not have, an `addSection` carrying one): `applyOp` checks content against its block's schema, which cannot know the site, so such a link is the invariants' to catch, like a link left behind by a removal.

```ts
type InvariantProblem = {
  code: InvariantCode;
  message: string;            // for the owner: what is wrong, where, and what to do
  path: Path;                 // the first place, from the root of the site: ["pages", 1, "sections", 0, "props", "action"]
  node?: OpErrorNode;         // the page, section, picture or detail it is in (as in OpError): for the editor and the AI's repair loop, never shown
  field?: Path;               // for a place inside a section's content: the path inside its properties (as in OpError)
  places: InvariantPlace[];   // every place, the first included: both pages with one address, every link to a page that is gone
  missing?: { kind: "page" | "section" | "asset" | "font"; id: string };  // what a link, picture or font names that is not there
};
type InvariantPlace = { path: Path; node?: OpErrorNode; field?: Path };
```

The problem type follows `OpError` (`node`, `field`) and `Problem` (a code, a path, a message), adding only what a problem across nodes needs: more than one place, and what is missing. The codes reuse the existing ones where they fit:

| Code | When |
| --- | --- |
| `invalid-site` | The value is not shaped like a site: one for each of `parseSite`'s problems, with its message and path; nothing else is checked. |
| `id-taken` | Two or more nodes have one id (`places` has each). |
| `slug-taken` | Two or more pages have one address. |
| `no-home-page`, `several-home-pages` | No page, or more than one, has the empty address. |
| `unknown-font` | The heading or text font is not in the registry's list (`missing` names it). |
| `invalid-section`, `unknown-block`, `unknown-layout`, `wrong-placement`, `invalid-props` | A section does not fit, with `validateSection`'s code: one problem for each of its problems, `field` set for a problem in the content. |
| `broken-link` | Links to a page or a section that is not in the site: one problem for each missing page or section, naming every link to it. |
| `link-to-shared` | Links to the shared header or footer: one problem for each. |
| `missing-picture` | Pictures whose file is not among the site's pictures: one problem for each missing file, naming every picture that shows it. |
| `fact-section-missing`, `fact-path-missing`, `fact-whole-section`, `fact-repeated` | A detail to check about a section that is gone, a part of a section that is not there, a whole section, or a place another detail is about (one problem naming all of them). |
| `more-problems` | The last entry of a list cut at `maxInvariantProblems`. |
| `fault` | Something threw (the site, the registry, a block's schema): a fault in the builder, not the owner's doing. |

- **Messages** name things the way the interface does, never by id: "the page “About us”", "the “Welcome banner” section on the page “Home”" (with its position, "the second “Text” section on the page “Home”", where the page has more than one of that kind; "the third section on the page “Home”" for a block the registry does not have), "the section at the top of every page", "the link “Order a cake”", "“Picture” in …" (the field's label), "the detail to check “The brief didn't give prices…”" (the start of its reason, at most 60 characters, cut between words). A link to a page that is gone: "These links lead to a page that isn't in your site any more: the link “Cake orders” in the section at the top of every page and the link “Order a cake” in the first “Test showcase” section on the page “Home”. Choose another page for each of them, or remove them." A message names at most five places and then says how many more there are; `places` lists them all. A section's own problems keep `validateSection`'s words after where it is: "The second “Test showcase” section on the page “Home” has a problem. “Heading” is empty. Write something in it."
- **Order.** Ids, then the home page and addresses, fonts, each section in the order the site shows them (the header, the footer, then each page's from top to bottom), links (in the order the first link to each missing thing was met), links to the shared sections, pictures, then details to check: first those about a section that is gone, a whole section or a part that is not there, in their list's order, and after them those about one place another is about too (`fact-repeated`, in the order the first of each group appears). The same site always gives the same list.
- **Bounded.** At most `maxInvariantProblems` (100). A site with more problems gets the first 99 and a last `more-problems` entry: "There are 21 more problems in your site that aren't listed here. Fix the ones above, then check your site again." The whole site is still checked, so the count is exact; a site is bounded by its schema (30 pages of 40 sections, 500 pictures, 500 details), so the work is too. Inside the package, `allInvariantProblems` is the same check uncut (`checkInvariants` is it, cut); the history compares complete lists with it.
- **Never throws, never changes what it is given**, and reads no clock or random source: anything that throws gives one `fault` problem.

**The full check and the check of what changed.** Without `since`, `site` is read as untrusted: once, into a private copy (the readers' copier), which must pass `parseSite`; then every section is checked against its block and walked. With `since`, the site before a transaction, it checks only what the transaction could have broken. It needs a `since` that passed the full check against the same registry and a `site` made from it by `applyOp`, so `site` is shaped like a site and every part an operation did not change is the same object as before (operations copy only the path to what they change, and a section an operation carries is always a new object). It then skips the private copy and `parseSite`; checks again only the sections that are not the same object at a place of the same kind as before (a page, the header slot, the footer slot); looks into the unchanged ones, for links and pictures, whenever something a link or picture could name in `since` can no longer be named in `site`; and checks ids, addresses, fonts and details to check in full, which costs little. Under that assumption it gives exactly what the full check gives. **Otherwise its answer says nothing about the parts that did not change**: it never throws, but a problem `since` already had in a section the transaction did not touch is not reported (a `since` with a broken link and a change elsewhere gives no problems; a test pins it). So a site loaded from disk is given the full check before it is used as a `since`. A transaction may break an invariant half-way and repair it later: only its end is checked. The history calls `checkInvariants(after, registry, { since: before })` after a transaction only when `before` is a site it has itself found whole against the same registry object (see "Which check, and when" under "Transactions and history"); it needs to know nothing about the operations, and does not need `touches`.

Why it sees every way a transaction can break an invariant, invariant by invariant, given a whole `since`:

- **Ids, addresses, the home page, fonts** are checked in full on `site`.
- **Details to check** are checked in full: each is looked up in `site` as it is now (its section by id, its path in that section's present content), so a section that went, changed, moved or now has another role cannot hide one.
- **A section fits** when its block and layout are in the registry, its content passes the layout's schema and its block is made for the kind of place it is in. That depends only on the section, the registry and the kind of place, so a section that is the same object at a place of the same kind fitted before and still fits; every other section is checked again.
- **Links and pictures** in a section checked again are checked against `site`'s targets. One in an unchanged section named a valid target of `since` (it passed), and is wrong in `site` exactly when that target is not a valid target of `site`. A valid target is a page; a section on a page whose id is not also the shared header's or footer's; a picture's file. A target stops being valid when it is gone (a page or picture removed, a section removed, alone or with its page) or when its id now belongs to something that is not a valid target: a page section's id given to the new shared header or footer, so the link now leads to a shared section. A target that moved stays valid (a section may be linked on any page, a page anywhere in the menu), and ids carry their kind, so a page's or picture's id cannot pass to a node of another kind. So the unchanged sections are looked into whenever any valid target of `since` is not a valid target of `site`; when every one still is, nothing in them can have broken. The full check and the check of what changed use one definition of a valid target, so they cannot disagree about it.
- **Problems** are made by the same code, in the same order, from `site`, so messages and places are the same.

A seeded test compares the two over whole transactions: 1 to 8 operations each from a whole site, through broken states, ending whole or broken, with removals and re-adds, ids reused across roles (a removed page section's id given to the new header, the new footer or a section on another page; the old header's id to a page section; a removed page's id to a new page; a removed picture's id to a new picture), sections moved between pages, the shared sections replaced, a value changed and changed back, and partial undos. It makes about 3,400 comparisons in under 2 seconds, every operation type at least 40 times and every kind of reuse at least 19.

Measured on one machine, with sections as lightly filled as the fixtures' (the bakery fixture; the largest site the schema allows, 30 pages of 40 sections; and 200 pages of 39 sections, more than a site may hold, which the full check refuses at once as `invalid-site`, so it is measured by checking every section without `parseSite`):

| | Bakery | 30 × 40 | 200 × 39 |
| --- | --- | --- | --- |
| Full check | 0.6–0.8 ms | 35–48 ms | 135–165 ms (every section, without `parseSite`) |
| `since`, after a change inside one section | 0.05 ms | 0.8–1.7 ms | 6.5–13 ms |
| `since`, after removing a section | 0.03 ms | 2.2–3.2 ms | 18–23 ms |

Almost all of a full check is checking each section against its block (copying, parsing and comparing its content), so the cost follows how full the sections are. With every one of 30 × 40 sections filled heavily (long text, a described picture, twelve entries with four tags each), the full check takes about 175 ms; the check of what changed takes about 1.2 ms after a change inside one section and about 12 ms after removing one (it then walks every section). The full check is affordable after every transaction on the bakery, and so in the history's property test; the check of what changed keeps a person's edits on the largest site to a few milliseconds, where the full check would take 40 to 175 ms a pause.

#### Finding links, pictures and text (the walker)

`walk.ts` holds the one schema-directed walker. The invariants, `createRegistry`'s check on starting values, the checks (M6) and the harness (M3) all use it, so there is one answer to "what is in this section".

```ts
walkSection(section: unknown, registry, { placement? }): Result<Found[], SectionError>
walkSite(site: unknown, registry): Result<SectionContents[], Problem[]>

type Found =
  | { kind: "link"; path: Path; label: string; link: Link }          // link.to.kind: page, section, url, phone, email
  | { kind: "picture"; path: Path; label: string; picture: Image }   // picture.assetId, alt, decorative
  | { kind: "webAddress"; path: Path; label: string; address: WebAddress }
  | { kind: "emailAddress"; path: Path; label: string; address: EmailAddress }
  | { kind: "richText"; path: Path; label: string; text: RichText };
type SectionContents = { sectionId; place: SectionPlace; path: Path; found: Result<Found[], SectionError> };
```

- **From the schema, never from a value's shape.** It follows the field readers' own description of the section's layout (`describeFieldAt(schema, [])`, made once per schema object and kept): a value is a link, a picture, an address or formatted text exactly when its field is one of the shared values, recognised as the readers recognise them. It goes into groups, optional groups that are there, list entries and lists inside entries, as deep as the allow-list permits, and reports each value with its path inside the section's properties and the label of its field (a list's entries carry the label of its item: "Menu link"). An optional value that is left out is not reported. Text, numbers, choices and on/off hold nothing to report.
- **Only content known to fit.** `walkSection` reads the section once, into a private copy, checks it with `validateSection` (with the placement when given), and walks that copy; a section whose block or layout the registry does not have, whose content does not pass its layout's schema, or whose block is not made for the placement, gives `validateSection`'s error and nothing found, since what does not fit a schema cannot be read by it. The values returned belong to the caller.
- **Formatted text is returned whole.** The links written inside it are the renderer's to read (M2); every address in them goes through `isSafeLinkAddress` (M6), and M2 decides whether formatted text may ever link to a page of the site.
- `walkSite` reads the site once, into a private copy that must pass `parseSite` (or its problems are returned), and gives every section in order (the header, the footer, then each page's) with its place, its path in the site and what is in it, each checked against its block and place.
- Neither throws: a section, site, registry or schema that throws gives `reading-failed` (a `SectionError` for a section, a fault `Problem` for a site).

#### Colour contrast

`contrastRatio(a, b): Result<number, Problem>` gives the WCAG 2.x contrast ratio of two colours in the model's notation: (L1 + 0.05) / (L2 + 0.05), L1 the relative luminance of the lighter, from 1 to 21, in either order and not rounded (WCAG compares the exact ratio: #777777 on white is 4.48, which does not meet 4.5). A value that is not a colour in the model's notation gives a problem whose path is its position (`[0]` or `[1]`); anything that is not text is refused without being read. `passesAA(ratio, use)` says whether a ratio meets level AA for its use (`aaThresholds`): `text` 4.5, `large-text` (at least 18 point, or 14 point bold) 3, `graphics` (the parts of controls and pictures a person needs to see, 1.4.11) 3, each "at least". Anything that is not a finite number, and a use that is not one of the three, give `false`. Both are pure and never throw; the harness (proposing a look) and the checks (reporting one) use them.

## Scope and locality

Each operation reports the nodes it changes: `touches(op, site): Result<NodeRef[], OpError>`. An AI edit run carries a **scope** (a section, a page, or the whole site), and the harness rejects any operation that touches a node outside it with `isWithinScope`. This is how "an edit changes only what was selected" is guaranteed rather than hoped for.

```ts
type SectionPlace = PageId | "header" | "footer";
type NodeRef =
  | { kind: "site" }                                  // the name, the language, and the list of pages (which, and their order)
  | { kind: "brief" }
  | { kind: "brand" }
  | { kind: "page"; pageId: PageId }                   // its address, name, description or list of sections
  | { kind: "section"; sectionId: SectionId; place: SectionPlace }
  | { kind: "asset"; assetId: AssetId }
  | { kind: "fact"; factId: FactId; sectionId: SectionId; place: SectionPlace };
```

- A node reference says where the node lives, so a scope can be checked without knowing the operation: a section and a detail carry their section's place (a page, or a shared slot); a page is itself.
- **The site, the brief, the look and the pictures** are outside every section and page scope. Adding, removing or moving a page changes the site's list of pages, so it touches `site` as well as the page. The pictures belong to no page.
- **What each touches.** `setSiteName` and `setSiteLanguage` the site; `setBrief` the brief; `setBrand` the brand; `addPage` the site, the page and its sections; `removePage` the site, the page, its sections and the details in them; `movePage` the site and the page; `updatePage` the page; `addSection` the page and the new section; `removeSection` its page, the section and its details; `moveSection` on one page that page and the section, **between pages both pages and the section in both places**; `duplicateSection` the page, the copy and the copied details (not the original, which does not change); `setHidden` the section; `replaceShared` the old section, the new one and the old one's details; `addAsset` and `removeAsset` the picture; `flagUnconfirmed` and `confirmFact` the detail. Inside a section, never its page (its list of sections does not change): `setProp` the section and the details that go with the value; `insertItem`, `removeItem` and `moveItem` the section and the details that move with an entry or go with one; `setLayout` with `props` the section and the details whose path no longer leads to a value, without `props` the section and **every detail in it** (which of them go depends on the two layouts, which `touches` does not read: it may list more than changes, never less), and only the section for the layout it already has. Every node is listed once, in a fixed order: the page or site first, then sections, then details in the order the site lists them.
- **An operation naming a node the site does not have** gives the error applying it would give (`unknown-node`, with the node): a page, a section (the five inside a section included), a picture (`removeAsset`), a detail. A malformed operation gives `invalid-op`, and one that cannot be read `fault`. `touches` reads the operation exactly as `applyOp` does (a `ReadOperation` as it was read) and never throws. It does not check what only applying checks (a section's content, positions, the part of a section a path names, limits, ids in use); a scope check runs `touches` and then `applyOp`.

### Scopes

```ts
type Scope =
  | { kind: "site" }
  | { kind: "page"; pageId: PageId }
  | { kind: "section"; sectionId: SectionId }         // a section of a page, or the shared header or footer by its current id
  | { kind: "shared"; slot: "header" | "footer" };    // the shared header or footer by its place

isWithinScope(op: unknown, scope: Scope, site: Site): Result<ScopeAnswer, OpError>
type ScopeAnswer = { within: true } | { within: false; outside: NodeRef[]; message: string };
```

An operation is inside a scope when every node `touches` reports is inside it, so the answer needs nothing but node references (`scope.ts`; `scopeSchema` reads a scope from a request):

- a **site** scope covers every node;
- a **page** scope covers that page (its address, name, description and list of sections), every section whose place is that page, and the details in them;
- a **section** scope covers that section and the details in it, and never its page;
- a **shared** scope covers every section whose place is that slot, and the details in them. Replacing the header gives it a new id, and `replaceShared` touches the old section and the new one, both in the slot, so a scope on the header is decided by place: the editor names a selected header or footer by its place, and a section scope that names the current header's or footer's id is read as its slot. A scope that named the old header by its id after a replacement names a section that is gone.

What a scope lets the AI do beyond changing content, as decided:

- **A section scope** lets it hide or show the section, change its layout, and flag details in it (confirming is the owner's alone, and `applyOp` refuses it for the AI). Removing, moving or copying the section changes its page's list of sections, so it is outside: the person selected the section, not the page around it.
- **A page scope** lets it change the page's name, search description and address (other pages' links lead to a page by id, never by address, so they do not break; giving the home page an address leaves no home page, which the invariants catch), add sections to the page, remove its sections, move them within it and copy them. Moving a section to another page touches that page, so it is outside, as are adding, removing and reordering pages (the site's list of pages) and the shared header and footer (on every page, not only this one).
- **Nothing but the site scope** reaches the site's name and language, the brief, the look or the pictures. An AI working on a section cannot add a picture; the owner adds pictures.

| Operation | Section | Shared slot | Page | Site |
| --- | --- | --- | --- | --- |
| `setSiteName`, `setSiteLanguage`, `setBrief`, `setBrand` | no | no | no | yes |
| `addPage`, `removePage`, `movePage` | no | no | no | yes |
| `updatePage` (name, description, address) | no | no | its page | yes |
| `addSection` | no | no | its page | yes |
| `removeSection`, `duplicateSection` | no | inside, but refused when applied (`shared-section`) | the section's page | yes |
| `moveSection` within a page | no | no | that page | yes |
| `moveSection` to another page | no | no | no | yes |
| `setHidden` | the section | the slot | the section's page | yes |
| `replaceShared` | the slot's current id | the slot | no | yes |
| `addAsset`, `removeAsset` | no | no | no | yes |
| `flagUnconfirmed`, `confirmFact` | the detail's section | the detail's slot | the detail's page | yes |
| `setProp`, `insertItem`, `removeItem`, `moveItem`, `setLayout` | the section | the slot | the section's page | yes |

When an operation is outside, `outside` lists the nodes outside the scope, in the order `touches` gives them, and `message` says so for the owner and the AI's repair loop: "This change reaches beyond the page “Menu”, so it wasn't made. Change only the page “Menu”, or ask for a change to the whole site." An operation that cannot be read, or that names a node the site does not have, gives the error `touches` gives; a scope naming a page or section the site does not have gives `unknown-node` ("The page you selected isn't in your site any more, so nothing was changed. Select a page and try again."), and a value that is not a scope gives `fault`. It checks nothing else: an operation inside its scope may still be refused when applied. It never throws and changes nothing.

## Unconfirmed facts

The AI may need to write a price, an opening hour or a staff name that the brief did not give. When it does, it must flag it:

```ts
type UnconfirmedFact = { id: FactId; sectionId: SectionId; path: Path; reason: string };
```

The editor marks flagged text on the canvas. Editing that text, or pressing **Confirm**, clears the flag. Export warns while any remain. Testimonials and reviews are stricter: the AI may not invent them at all; a testimonials block starts empty with a prompt to the owner.

- **Where a detail may point.** At one value inside a section's content, which must be there when it is flagged: never the whole content (the empty path is refused, `invalid-op`: a detail names the thing to check, such as a price, so the canvas can mark it and the owner knows what to look at; a section the AI wrote all of is flagged value by value), and never a place that already has a detail (`already-flagged`). The same path in another section, and a place inside a flagged value (one entry of a flagged list), are other places.
- **Only the owner clears a flag.** A detail says "the owner has not confirmed this", so `confirmFact` from the AI is refused (`owner-only`). The AI may flag; the inverse of its flag (`confirmFact`) is replayed by undo as the owner.
- **Editing that text clears it, as an operation of its own.** `factsClearedBy(op, site, registry)` returns the `confirmFact` operations for the details an owner's edit clears, given the operation and the site before it, in the order the site lists them, or the error applying would give; it is pure and never throws. `applyTransaction` adds them to an owner's transaction after each edit, computed on the site just before that edit within the transaction (an AI's transaction gets none, and undo and redo, which replay stored operations, get none either), so the stored transaction says everything that happened and replays exactly (see "Transactions and history").
  - An edit **at or above** a detail clears it: `setProp` at the detail's path, or at a group, entry, list or whole content that holds it; `setLayout` with `props` (new content written over the whole section). Only details still there after the edit are listed: one the edit removes (a field switched off, a value replaced by a starting value, a path the new value no longer has) is already gone.
  - An edit **below** a detail (inside its value: one entry of a list flagged as a whole, one key of a flagged link) clears nothing: the rest of the value is still unconfirmed, and the owner can press Confirm. An edit **beside** it clears nothing.
  - Adding, removing or moving entries (beside a flagged entry, or in a flagged list), a layout change that keeps what the layouts share, and every operation outside a section, clear nothing. Every change the operations make to a detail otherwise (moving with its entry, going with its value) is described under "Details to check follow their value".
  - The editor should not send a `setProp` when nothing was changed (a field focused and left as it was): it would clear the flag on that text.

## Versioning

`schemaVersion` starts at 1. Any change to the shape after M1 adds a migration function and a test that loads a saved site from the earlier version. Sites on disk are migrated when read.

- **Where.** `siteMigrations` in `apps/builder/src/server/store/migrations.ts`, keyed by the version each migration upgrades from (`SiteMigration` and `SiteMigrations` are typed in `store.ts`). Empty while 1 is the only version. Each takes the value as read from disk and returns it at the next version; they run in order before `parseSite`. The store is given the table when it is made (the app's own by default; the tests pass a test migration from a made-up version 0).
- **When written back.** A migrated site is what is served at once and is written with the next change (a read writes nothing, unless recovery has to). The site inside a saved version is migrated each time the version is read; a version file is never rewritten.
- **A newer site** (a `schemaVersion` above this builder's), a version holding one, or a store record with a later `format`, is refused in plain words ("…saved by a newer version of the builder, so this one can't open it…"), never downgraded and never treated as damage. A version below the oldest migration, or a migration that fails, makes the site unreadable (a damaged project).
- **Not covered yet:** a change to the shape of an operation would also need the log's lines migrated before they are replayed or undone. No such change exists; the first one adds a migration for transactions beside the one for sites.

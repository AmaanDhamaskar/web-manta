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

Every type is inferred from its Zod schema (`siteSchema`, `pageSchema`, `sectionSchema`, `brandSchema`, `briefSchema`, `assetSchema`, `unconfirmedFactSchema`); there are no hand-written copies. **What is accepted is stored exactly as it was written.** Undo, stored transactions and the browser's working copy depend on it. `parseWith` (which `parseSite` and `createEmptySite` use) and `validateSection` never hand the caller's value to a schema: they parse a private deep copy, compare the result with the untouched original by deep strict equality, and on success return the caller's own value. So validating never changes what the caller holds, whatever a schema does (even one that edits the copy it reads), and what is returned is certainly what was written. When it is accepted, the caller's value has been read exactly twice, once to copy it and once to compare; whatever is checked after that (a section's block, layout and properties) is taken from the validated result, never read from the caller's value again. (A value that fails its schema is looked at once more, without any risk of a throw, to tell a missing field from a wrong one.) A result that differs from the original in any way is refused with the code `changed-by-reading`, and a schema that throws with `reading-failed`: both are faults in the builder, and the message says so ("couldn't be saved… Try again" for something being saved, "couldn't be opened… Reload the page to try again" for a site being opened). Input is expected to be what `JSON.parse` or structured clone produces. Refused as an ordinary problem with its path: array subclasses, sparse arrays and arrays with extra properties; dates, maps, sets, boxed primitives, class instances, functions and any other object that is not a plain object or array; nesting deeper than 256 levels (a value that contains itself included); and an own `__proto__` key, which `JSON.parse` can create and Zod would silently drop. `-0` is refused too, wherever it is, because saving and reloading turns it into `0` (`JSON.parse` can make one, `JSON.stringify` writes it as `0`): in a value that passes its schema it can only be in a number field, so it is that field's problem, named by its label ("“Price” isn't filled in correctly"), reported after the schema's own problems. Every number field of every block gets this without its author doing anything. An object with no prototype is read as a plain object. Own symbol keys and non-enumerable keys are not looked at, and a property defined by a getter is read as its value. None of these functions throws, whatever the input, a schema, a rule's message function or the registry does: a getter or proxy that throws, a rule or a rule's message function that throws, a result that throws when compared, and, for `validateSection`, a registry whose `get()` or block definition throws and options that throw, all give `reading-failed`. A rule's message that is not text counts as no message, and every step of a problem's path is a string or a number. The site's own schemas are built only from checks that leave a value alone (patterns, lengths, bounds, choices); Zod's web-address check trims and strips tabs as it reads, so web addresses refuse spaces and control characters before that check runs.

- **Strict.** Every object rejects a key it does not name. Anything an AI or a damaged file adds is an error, never kept and never dropped silently.
- **Bounded.** Every string and list has an upper limit (`limits` in `schema/limits.ts`): a site name 80 characters, a slug 60, a page title 80, a search description 300, 30 pages, 40 sections a page, 500 pictures, 500 unconfirmed facts, formatted text 5,000 characters. A runaway reply cannot make an unbounded site.
- **Slugs** are `""` for the home page, otherwise lowercase letters and digits in words joined by single hyphens (`cake-orders`).
- **Language** is checked in the common BCP 47 form: two or three lowercase letters, then subtags of 2–8 letters or digits (`en`, `en-GB`, `zh-Hant-TW`).
- **Colours** have one notation, so contrast can be computed from the string directly, every export writes it unchanged (CSS, the Tailwind theme, token JSON), and two equal colours are always the same string. No alpha: contrast against an unknown backdrop is undefined.
- **Fonts.** This package does not know the font list. `FontId` is only a lowercase hyphenated name here; `packages/blocks` owns the list and offers it through `BlockRegistry.fonts()`, so whatever checks a site against a registry can check its fonts too.
- **Assets.** The model keeps what the preview needs to serve a picture, the exports need to copy it, and the checks need to reason about it; never its bytes. The file is stored under the project's `assets/` folder as `assetFileName(asset)`: its hash and the extension for its type (`3f9a…68.jpg`). SVG is not accepted in v0: it can carry script.
- `Section.props` stays `unknown` here, because the site schema cannot know the blocks. `validateSection` checks it through a registry.

`parseSite(value)` parses a whole site (from disk, from a request) and returns the site or its problems in plain language (see "Problems" below). It does not check section properties or anything across nodes; those are the invariants'. Like every value read, a site holding input that cannot be stored as written (a `-0`, a `Map`) is refused even inside a section's properties.

**One way in.** `parseWith`, `parseSite` and `validateSection` are the only ways the package reads a value, and `createEmptySite` builds on them. Each copies the input privately, contains every throw, and compares the result with what was given. The steps they are made of (explaining Zod's issues, comparing two values) are not exported: a caller who ran `safeParse` itself and explained the issues afterwards would read Zod's lazily built error outside any guard, and a rule's message function could throw at them.

What each exported function may throw, exactly:

- `parseWith`, `parseSite`, `validateSection`, `createEmptySite` never throw (above). `getAtPath` and `hasPath` never throw either: a value that throws when read is "not found".
- `createRegistry` throws on a faulty block definition: that is its job, at start-up.
- `choice` throws on a mistake in the choice it is given (below), when the block file is loaded.
- The field readers (`findFieldProblems`, `describeFields`, `describeFieldAt`, `labelAlong`, `readFieldMeta`, `toLabelledJsonSchema`), `field`, `describeTweak` and `layoutOf` read a block author's schema or definition and do not guard against it: a schema whose getter or method throws makes them throw, as a mistake in a definition should, when the blocks are loaded. `createRegistry` reads every layout with `findFieldProblems`, and its starting content with the same read `validateSection` uses, so a schema that throws when read is refused when the registry is made, not met later. Inside `parseWith` and `validateSection` the readers run within the guard.
- `newId` and a ref mapper's `define` throw for a random source that breaks its contract (a number outside [0, 1), or the same id fifty times). A ref mapper's `resolve` walks an operation from the AI before any schema reads it, unguarded: it expects JSON data, and a getter or proxy that throws throws out of it (operations are M1-T02's).
- The id guards (`isPageId`, `kindOfId`…) only ask Zod whether a value is text of a pattern, which runs none of the value's code. `pathsEqual` and `pathStartsWith` compare paths, `assetFileName` formats an asset the caller has already validated, and `seededRandom`, `systemRandom`, `ok` and `fail` take no value to read; none of them is guarded. The fixtures' functions take no input.

### Shared value types

Blocks build their property schemas from these (`linkSchema`, `imageSchema`, `richTextSchema`), so links, images and text behave the same everywhere.

```ts
type Link = {
  label: string;                    // 1–80 characters, not all of them spaces or line breaks
  to:
    | { kind: "page"; pageId: PageId }
    | { kind: "section"; sectionId: SectionId }
    | { kind: "url"; href: string }          // http or https, with a domain name; no spaces or control characters
    | { kind: "phone"; number: string }      // see below: "(0113) 496 0000", "+44 113 496 0000"
    | { kind: "email"; address: string };
};

type Image = {
  assetId?: AssetId;                // absent → a neutral placeholder is shown
  alt: string;                      // "" only for decorative images, and the block must say so
  wanted?: string;                  // what the picture should show, written by the AI for the owner
};

type RichText = string;             // a small Markdown subset: bold, italic, links, lists; up to 5,000 characters
```

A phone number is written the way people write one: an optional leading `+`, then digits, spaces, brackets and hyphens, starting with a digit or `(` and ending with a digit, with 7 to 15 digits in all.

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
- **Pure operations.** An operation that creates a node carries the node's new id (`addPage`, `addSection`, `duplicateSection`, `addAsset`, `flagUnconfirmed`). Applying an operation never makes an id, so the browser's working copy and the server get the same result, and a stored transaction applies again identically.

When the AI adds a node it writes a **temporary reference** where the id would go: `ref:` and a short name of lowercase letters, digits and hyphens (`ref:about-page`). An id never contains a colon, so a reference can never be mistaken for one. The harness keeps one `RefMapper` per run (`createRefMapper(random, taken)`):

- `define(ref, kind)` gives the reference a new id of that kind when an operation creates the node. Defining the same reference twice fails with `duplicate-ref`.
- `resolve(value)` returns a copy of an operation with every reference replaced by its id, however deeply nested (a `Link` target inside a section's properties). Any string that starts with `ref:` is read as a reference: if it is badly written (`ref: a`, `ref:About`, a space or a line break inside) it fails with `malformed-ref`, and if the run has not defined it with `unknown-ref`, each naming the path where it was found. Real ids and all other text pass through untouched. A value nested more than 64 levels deep fails with `too-deep` instead of exhausting the stack, since `resolve` runs before any schema has bounded its input.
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
  defaults: (layout: string) => unknown;     // starting props; they pass that layout's schema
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

- **Each layout has its own props schema.** Layouts of one block may share fields and differ in others; `setLayout` keeps what the two share. A `PropsSchema` is a strict Zod object built only from what `findFieldProblems` accepts (an allow-list, below), so its parse returns a value equal to its input; `createRegistry` refuses a layout that is not. Anything that slips past that check and changes a value is refused at run time by `validateSection`. Starting values come from `defaults(layout)`.
- **Placement** answers one question for everyone: which blocks may be the header, which the footer, and which go on pages. `validateSection` checks it today when given a placement, and `createEmptySite` uses it; it becomes an invariant in M1-T03, and the "add a section" list and the catalogue given to the model will read it too.
- **A tweak** points at a choice field. The inspector shows the tweak's label and that field's labelled choices (`describeTweak(definition, layout, tweak)`), leaves it out in a layout without that field, and applies the choice picked as an ordinary `setProp`.
- `createRegistry({ blocks, fonts })` builds a registry and checks once, at start-up, what can be checked, so that no registry with a faulty definition can exist: types and layout ids well formed and unique, a placement that is one of the three, at least one layout; every layout's schema passes `findFieldProblems` (nothing unlabelled, unbounded or able to change a value); every layout's starting content, `defaults(layout)`, is read exactly as `validateSection` reads a section's properties (a private copy, parsed, compared with what `defaults()` returned), so starting content its own schema rejects, starting content that changes when read, a `-0`, and a rule or a rule's message that throws are all refused here and not when a person first adds the section; tweaks that point at a choice field in at least one layout; fonts listed once. A failure throws, with a message naming the block, the layout and the field (`Block "hero", layout "split": field "items[].title" has no label; …`): it is a mistake in a block definition, not something the owner can fix.

`validateSection(section, registry, { placement? })` checks one section: it is shaped like a section, its block exists, its layout exists on that block, its props pass that layout's schema, and, when `placement` is given, the block may go there. It returns the caller's own section (read as described under Shape: through a private copy, compared with the original), or a `SectionError` with a code (`invalid-section`, `unknown-block`, `unknown-layout`, `wrong-placement`, `invalid-props`, `changed-by-reading`, `reading-failed`), a plain-language message, the path of the first problem (inside the props, for `invalid-props` and a fault in the props) and every problem found. `changed-by-reading` means the props passed their schema but reading them changed them, and `reading-failed` that the schema (or the registry) threw: faults in the block's definition, so the message tells the person the section couldn't be saved, that it is not their doing, and to try again. Checking every section of a site is the invariants' job.

### Labels and help text

Every field in a block schema carries a plain-language label and help text. Those feed three places from one source: the properties panel, the catalogue given to the model, and the wording of validation messages.

- `field(schema, { label, help, multiline? })` returns a labelled copy, so a shared schema (a link, a picture) can carry a different label at every place it is used. It copies only those three keys; the mark of a shared link, picture or formatted text is set by those schemas alone. The mark is only a claim, since a schema inherits it from the one it was copied from, so a schema is taken for a shared link or picture only if it parses with that schema's own fields: an object with the same keys (every own key, symbols included, since Zod 4.6.7 parses a shape's symbol keys too, each enumerable exactly where the shared one's is, since Zod skips a key that is not), each holding the identical schema as a plain value (not a getter, which could answer Zod differently), and the same handling of unknown keys. These are read from the definition Zod parses with (`_zod.def`), not from the writable `.def` beside it. `field(linkSchema, …)`, `.refine()` with a message and `.exactOptional()` keep them, inside a list or a group too. A schema copied from a shared one with other fields (Zod's `clone(…, { parent: true })`), one made with `.extend()`, `.pick()` or `.partial()`, or a custom schema whose parent is a shared one is examined as an ordinary schema. Formatted text is taken as such only if it is text, and its checks are judged like any text's. The label survives `.max()`, `.refine()` and making the field optional, before or after.
- `choice({ left: "Left", centre: "Centre" }, { label, help })` is a choice whose every value has the label a person sees, in that order. JavaScript puts an object's keys that look like whole numbers ("5", "30") first and in number order, and Zod's enum does the same, so such a choice is listed as pairs, which keep the order written: `choice([["30", "Half an hour"], ["5", "Five minutes"]], { label, help })`. The order is kept beside the labels and `describeFields` lists the choices in it. An object with such a key (its order is already lost), a value listed twice and no choices at all throw when the block file is loaded.
- `readFieldMeta(schema)` returns a copy of what is registered on one schema. The registry itself stays inside the package, so nothing outside can relabel a shared schema or wipe the labels. `toLabelledJsonSchema(schema)` gives a schema's JSON Schema with each field's label, help and kind as extra keywords, for the catalogue given to the AI.
- `describeFields(schema)` reads them back: for every field its key, path, label, help, kind (`text`, `longText`, `richText`, `choice` with labelled options, `toggle`, `number`, `link`, `image`, `group`, `list`), whether it is optional, and its limits (lengths, number range, item counts). Groups list their fields; a list describes its item, with paths that start from the item. Links, pictures and formatted text are leaves: a panel edits each as one value. `describeFieldAt(schema, path)` finds one field by a concrete path.
- `findFieldProblems(schema)` is an **allow-list**: a field passes only if it is built from what is known to leave a value as written, and anything else is reported, with a reason naming what was found and what to use instead. A construct a future Zod adds is refused by default. Accepted:
  - text: a `z.string()` with `.max()` (required), `.min()`, `.length()` and `.regex()`;
  - a number with `.min()`, `.max()`, `.int()` and `.step()`/`.multipleOf()`;
  - on/off: a boolean; a choice made with `choice()`, every value labelled;
  - a group: a strict object, its fields under names; a list: an array with `.max()` of at most 100 (as many as a path can address);
  - a layout's whole schema: a group;
  - the shared `linkSchema`, `imageSchema` and `richTextSchema` (with `.max()`), recognised as themselves and not looked inside;
  - `.exactOptional()`, and `.refine()` with a message, on any of these;
  - every field labelled with help text (a list's item needs only a label).

  Refused, among everything else: plain `.optional()` (it can hold an explicit empty value), defaults, null, fallbacks, read-only and required-again wrappers, transforms, rewriting checks (`.trim()`, `.toLowerCase()`…), coercion, string formats (`.url()`, `z.email()`, `z.e164()`: use the shared link value for a web address, email address or phone number, otherwise `.regex()`), custom text formats (`z.stringFormat()`, even one named "regex"), any other kind of text than `z.string()` (as an unknown check is), strict bounds (`.positive()`, `.gt()`, `.lt()`: use `.min()` and `.max()`), `.superRefine()` and bare check functions (their messages cannot be checked: use `.refine()` with a message), a rule with no message, unions, literals, records, any other kind, a field under a symbol key, and any check kind it does not know. Every reason ends with what to use instead. `createRegistry` runs it on every layout.
- The readers follow at most 16 levels of groups and lists, as many as a path can address, and at most 1,000 fields in all (`limits.schemaFields`); that holds for every reader, including the path lookups behind `describeFieldAt`, `labelAlong` and so every message `explainIssues` writes. A schema that nests deeper, refers to itself, or is larger is cut off there: `describeFields` marks the fields past the cut `unsupported`, `findFieldProblems` reports it, and a path lookup stops where it is.

The site schema's own fields are labelled the same way ("Site name", "Page address", "Main colour"), so a problem anywhere in a site can be explained.

### Problems

A failed parse becomes a list of `Problem`s: `{ code, path, message, field? }`. The message says what is wrong and what to do, naming the field by its label in quotes, in sentences that read correctly whatever the label's grammar: "“Heading” is too long. Shorten it to 80 characters or fewer."; "“Pages” is empty. Add at least one." A field without a label of its own is named by the closest labelled field around it ("Something in “Page” isn't filled in correctly. Change it and try again."). A rule's own message is shown as written; a rule that brought none gets the plain "isn't filled in correctly" message instead of Zod's. A bound that leaves out the limit itself is explained without offering it ("Use a number above 0."). The path and a stable code (`missing`, `too-long`, `too-short`, `too-many`, `too-few`, `too-high`, `too-low`, `not-allowed`, `extra`, `rule`, `changed-by-reading`, `reading-failed`) travel beside the message as data, never inside it; no message holds a property name, a code or JSON. For an extra key the path ends with that key. Every step of a path is a string or a number: a symbol in a Zod path becomes its description, and a path a rule built with anything else in it stops before that step, at the closest place that can be named. `parseWith(schema, value, subject, purpose?)` reads as described under Shape and explains; `purpose` is `"save"` (the default) or `"open"`, and decides the words of a fault message. Inside the package, the comparison behind it gives the path of the first difference between two JSON-like values (deep and strict: no coercion, and a key holding `undefined` on one side only is a difference); neither it nor the step that explains Zod's issues is exported (see "One way in").

### Starting a site

```ts
createEmptySite(brief, { name, language, brand, registry, random, header?, footer?, homeTitle? }):
  Result<Site, EmptySiteError>
```

A brief alone cannot make a valid site, so the caller passes the rest. The result has exactly one page, the home page (slug `""`, titled `homeTitle`, default "Home", with no sections); a header and a footer made from their blocks' defaults, by default the first `header` and the first `footer` block in the registry in their first layouts; no pictures and no unconfirmed facts. Every id comes from `random`. Everything it is given is read once, into a private copy (what a block's `defaults()` returned is copied before its section is checked, and the whole site is copied before it is checked), and the copy is what is checked and returned, so a value that reads differently the next time cannot reach the site, and the site shares no object with the brief, the brand or what `defaults()` returned. It never throws: anything the caller passes in that throws (a getter, a block's `defaults()`, the registry) gives `invalid-site` with a `reading-failed` problem. It fails, with a plain message, if the registry has no such block or layout, if what it was given does not make a valid site (a name too long, a language not recognised, a brand with no fonts: each the ordinary problem with its path), or if the brand names a font the registry does not offer (checked on the validated brand).

## Operations

```ts
type Op =
  // site and brand
  | { type: "setSiteName"; name: string }
  | { type: "setBrief"; patch: Partial<Brief> }
  | { type: "setBrand"; patch: DeepPartial<Brand> }
  // pages
  | { type: "addPage"; page: Page; index: number }
  | { type: "removePage"; pageId: PageId }
  | { type: "movePage"; pageId: PageId; index: number }
  | { type: "updatePage"; pageId: PageId; patch: Partial<Pick<Page, "slug" | "title" | "description">> }
  // sections ("where" is a page id or "header" | "footer")
  | { type: "addSection"; where: PageId; section: Section; index: number }
  | { type: "removeSection"; sectionId: SectionId }
  | { type: "moveSection"; sectionId: SectionId; toPage: PageId; index: number }
  | { type: "duplicateSection"; sectionId: SectionId; newSectionId: SectionId }
  | { type: "setLayout"; sectionId: SectionId; layout: string }
  | { type: "setHidden"; sectionId: SectionId; hidden: boolean }
  // properties inside a section
  | { type: "setProp"; sectionId: SectionId; path: Path; value: unknown }
  | { type: "insertItem"; sectionId: SectionId; path: Path; index: number; value: unknown }
  | { type: "removeItem"; sectionId: SectionId; path: Path; index: number }
  | { type: "moveItem"; sectionId: SectionId; path: Path; from: number; to: number }
  // assets and facts
  | { type: "addAsset"; asset: Asset }
  | { type: "removeAsset"; assetId: AssetId }
  | { type: "flagUnconfirmed"; fact: UnconfirmedFact }
  | { type: "confirmFact"; factId: FactId };

type Path = (string | number)[];
```

```ts
applyOp(site, op, registry): Result<{ site: Site; inverse: Op[] }, OpError>
```

- Pure and immutable: the input site is never changed.
- Returns the inverse operations that restore the earlier state exactly.
- Fails with a typed error (`unknown-node`, `invalid-props`, `duplicate-slug`, `brand-locked`, `unknown-layout`…) that carries a plain-language message and, for property errors, the field path.
- `setLayout` keeps every property the new layout shares with the old one.

### Transactions and history

```ts
type Transaction = {
  id: string;
  at: string;                       // ISO time
  actor: "owner" | "ai";
  label: string;                    // "Changed the heading", "Rewrote the About page": shown in history
  summary?: string;                 // for AI turns: what changed and why, in plain words
  ops: Op[];
  inverse: Op[];
  runId?: string;
};
```

- One owner action is one transaction. One AI turn is one transaction, however many operations it holds.
- **Undo** appends a new transaction that applies the inverse; the log is never rewritten. Redo works the same way.
- **Versions** are named snapshots of the whole model. Restoring one is itself a transaction.
- A build that is stopped half-way keeps the operations already applied, as one transaction the owner can undo.

### Invariants

Checked after every transaction; a transaction that breaks one is rejected whole.

- Ids are unique across the site. Slugs are unique; exactly one page has the empty slug.
- Every section's block exists in the registry, its layout exists on that block, and its props pass that layout's schema.
- Every `Link` to a page or section points at one that exists. Removing a page or section that is linked to fails with a message naming the links, unless the same transaction fixes them.
- Every `Image.assetId` exists in `assets`.
- Every `UnconfirmedFact` points at a section and path that exist.

## Scope and locality

Each operation reports the nodes it touches: `touches(op): NodeRef[]`. An AI edit run carries a **scope** (a section, a page, or the whole site), and the harness rejects any operation that touches a node outside it. This is how "an edit changes only what was selected" is guaranteed rather than hoped for. The brand counts as outside every section and page scope.

## Unconfirmed facts

The AI may need to write a price, an opening hour or a staff name that the brief did not give. When it does, it must flag it:

```ts
type UnconfirmedFact = { id: FactId; sectionId: SectionId; path: Path; reason: string };
```

The editor marks flagged text on the canvas. Editing that text, or pressing **Confirm**, clears the flag. Export warns while any remain. Testimonials and reviews are stricter: the AI may not invent them at all; a testimonials block starts empty with a prompt to the owner.

## Versioning

`schemaVersion` starts at 1. Any change to the shape after M1 adds a migration function and a test that loads a saved site from the earlier version. Sites on disk are migrated when read.

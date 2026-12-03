# Architecture

**One Next.js app holds the editor, the live preview and the server routes that call the models. Everything the editor, the AI, the checks and the exports do goes through one typed site model.**

```
                 owner
                   │ types, clicks, drags
        ┌──────────▼───────────┐
        │   apps/builder (UI)  │  chat · canvas · inspector · settings
        └───┬──────────────▲───┘
   operations│              │ run events (stream)
        ┌───▼──────────────┴───┐        ┌──────────────────────┐
        │  server routes       ├───────►│ packages/harness     │──► Anthropic / OpenAI / mock
        │  (apps/builder/api)  │◄───────┤ runs → operations    │
        └───┬──────────────────┘        └──────────────────────┘
            │ validate · apply · record
        ┌───▼──────────────────┐
        │ packages/site-model  │  schema · operations · history     ◄── the source of truth
        └───┬───────┬──────┬───┘
            │       │      │ read only
   ┌────────▼──┐ ┌──▼─────┐ ┌▼────────────────┐
   │ blocks    │ │ checks │ │ exporter        │
   │ (render)  │ │        │ │ React · HTML    │
   └───────────┘ └────────┘ └─────────────────┘
```

## Repository layout

An npm workspace. Package names use the `@builder/` scope.

```
apps/
  builder/                 Next.js 16 app (App Router): the product
    src/app/               routes: home, project workspace, preview, api
    src/editor/            editor state, canvas, chat, inspector, panels
    src/ui/                the builder's own components and tokens
    e2e/                   Playwright tests
packages/
  site-model/              schema, operations, validation, history. Pure TypeScript
  blocks/                  block definitions, React components, CSS, brand → CSS variables
  harness/                 provider-agnostic AI runtime: roles, runs, prompts, evals
  checks/                  quality checks: on the model (pure) and on rendered pages (browser)
  exporter/                site model → React project, static HTML, brand files
tooling/                   lint boundary rules and their tests, typechecked as their own project
scripts/                   repository scripts: the evaluation runner (node) and the session install hook (shell)
tasks/                     the build plan and status board
docs/                      this folder
.data/                     local projects (git-ignored), created at run time
```

## Dependency rules

Enforced by lint (import restrictions) from M0, and checked in review.

| Package | May import | Must not import |
| --- | --- | --- |
| `site-model` | `zod` and nothing else | React, Next.js, Node built-ins, any other package here |
| `blocks` | `site-model`, `zod`; React and React libraries, only in `.tsx` files and `src/components.ts` | Next.js, Node built-ins, `harness`, `checks`, `exporter`, the app |
| `harness` | `site-model`, block **definitions** from `blocks` (block **samples** only in tests), the AI SDK (only under `src/providers/`) | React and React libraries, Next.js, block components, `checks`, `exporter`, the app |
| `checks` | `site-model`, `blocks` (block **samples** only in tests) | `harness`, Next.js, the app |
| `exporter` | `site-model`, `blocks` (block **samples** only in tests), `checks` (model checks only) | `harness`, Next.js, the app |
| `apps/builder` | all packages (block **samples** only in tests, `e2e/`, `playwright.config.ts` and `src/app/dev/blocks/`) | provider SDKs and the AI SDK directly; Playwright, outside `playwright.config.ts` and `e2e/test.ts` |

The lint table in `eslint.config.mjs` mirrors this one; change them together. Workspaces import one another by package name and public entry point only, never by relative path or past a package's `exports`.

In `blocks`, every `.ts` file other than `src/components.ts` is React-free: it may not import React, a React library, or a `.tsx` file. JSX counts as importing React.

Test files (`*.test.ts(x)`) and shared test helpers under `src/testing/**` may also import `vitest` and what their own package's `package.json` lists under `dependencies` or `devDependencies` (so a test of `blocks` reads the font packages' files); a package in neither list is judged as in any other file. That allowance never extends to another workspace, to a provider SDK, or to Playwright. Separately, the tests of `harness`, `checks`, `exporter` and the app may import the block samples (below).

Only `packages/harness/src/providers/**` imports a provider SDK or contains a provider's name.

`site-model` exposes two entry points: `@builder/site-model` (the product code) and `@builder/site-model/fixtures` (two fixture sites and a toy block registry, for tests). Every package that may import the first may import the second; nothing a product bundle loads should.

`blocks` exposes three entry points: `@builder/blocks/definitions` (schemas, layouts, defaults, labels; no React), `@builder/blocks/components` (React and CSS) and `@builder/blocks/samples` (what the block gallery shows and the browser scan checks: every block's samples, longest words included, and the sample brands and pictures; no React). Server code that only needs the catalogue imports the first. The samples are for tests, the browser tests (`apps/builder/e2e/` and `playwright.config.ts`) and the block gallery's pages (`apps/builder/src/app/dev/blocks/`); any other file of `harness`, `checks`, `exporter` or the app that imports them fails lint.

`site-model` does not know the blocks. It defines a `BlockRegistry` interface and takes a registry as an argument wherever it validates section properties; `blocks` supplies the implementation.

## The site model

Defined in `docs/site-model.md`. In short: a `Site` has a brand, shared header and footer, and pages; a page has sections; a section names a block, a layout and that block's properties. Every node has a stable id. Every change is an **operation**; operations are validated, applied immutably, and recorded with their inverse, grouped into **transactions** that undo as one step.

The owner's direct edits and the AI's edits are the same operations. Building a site is a stream of `addPage` and `addSection` operations, which is why the build can stream, stop half-way and be undone.

## Rendering and the canvas

- `SiteRenderer` in `blocks` turns a page of the model into React: the shared header, the page's sections in order and the shared footer, inside a root (`.sb-site`) that carries the brand as CSS custom properties (`--site-*`, from `brandVariables`/`brandToCss`) and the site's language. Every block's CSS reads only those variables. It draws with a catalogue (`siteCatalogue`: the registry and each block's component) and a render context the caller gives: the mode (`"builder"` or `"export"`), the site and the page, and two functions, one for a page's address as a link on another page and one for a picture file's address, since the preview and each export address pages and pictures differently. Each section is checked with `validateSection` as it is drawn; one that does not fit, or whose component throws, is a plain placeholder in the builder and nothing in an export. A hidden section is not drawn. Builder mode gives a picture with a file three functions (`onError`, which hides a file that fails to load and uncovers the panel saying so; `onLoad`, which shows the file again once one loads; and a `ref` that hides a file which had already failed when React drew the picture), so it renders in a client component, as the preview is; export mode gives no function and renders anywhere, a server component and `react-dom/server` included.
- **Styles and fonts reach the page through the caller.** Each block's stylesheet is plain CSS kept as text in its `styles.ts` (a `.css` import is a bundler feature Next.js will not hand over as text); `siteStylesheet(blocks)` joins the base, primitive and block styles. The preview puts it in a `<style>` element; the static export writes it as one file; the React export writes each part as a `.css` file. Shipped fonts are `@fontsource-variable` packages: `fontFiles(ids)` names each file (its package, its path, the name to publish it under) and `fontFaceCss(ids, address)` writes the `@font-face` rules with the caller's address for each, so the preview serves the files from its own origin and the exports copy them (with each package's `LICENSE`) beside the pages. Nothing is fetched from another company's servers. Around the site's root, a whole page needs `<html lang>` (the site's language), the viewport tag, and `documentStylesheet(brand)` before the site's stylesheet: no margin on the body, the brand's variables and background on the document, and a root as tall as the screen. The preview's own root layout and every page an export writes use it. Direction (`dir`) is not set yet; the styles use logical directions so that setting it later mirrors the site.
- The canvas shows each artboard as an **iframe** onto the app's own preview route (`/preview/[projectId]/[pageId]`), one at desktop width and one at mobile width, scaled to fit. Iframes give real responsive behaviour (media queries see the artboard's width) and keep site CSS and builder CSS apart.
- A small **bridge** script runs inside the preview. It reports the position of nodes (each rendered section carries `data-node-id`, its id, and each editable field `data-field`, its path inside the section's properties as JSON, `["menu",0]`, which `decodeFieldPath` reads back), handles hover, selection and in-place text editing, and applies operations pushed from the editor so the preview updates without reloading. Editor affordances drawn inside the preview (selection outline, handles) live in a separate overlay root, never inside the site's own markup.
- The editor and the bridge talk by `postMessage`, with every message validated by a Zod schema on receipt. The preview is same-origin in v0; keeping to messages means it can be sandboxed later, when custom AI-written blocks arrive.
- Exports never include the bridge, the overlay or any `data-` attribute used only for editing.

## State and persistence

- **The server holds the project.** A `ProjectStore` interface (`packages/site-model/src/store.ts`: types and the shapes of the store's records only) with one implementation in v0: files under `<BUILDER_DATA_DIR>/projects/<id>/` (`apps/builder/src/server/store/`; `BUILDER_DATA_DIR` defaults to `.data` at the repository root and is read in one place, `data-dir.ts`).

  ```
  project.json      { format, id, name, createdAt, settings }; name is a copy of the site's, for the list; rebuilt from the folder and the site when it can't be read
  site.json         { format, after, site }: the current site and the id of the last transaction it includes
  history.jsonl     transactions, one per line, append-only (undo is a new transaction that applies an inverse)
  versions/         <versionId>.json: each named version, whole, as createVersion returned it
  assets/           <hash>.<ext>: each picture's file, once per SHA-256 of its bytes, as uploaded; never deleted while the project exists (M1-T12)
                    .<hash>.<ext>.<random>.aside: something that was not a file (a folder) found in a picture's place, moved aside and kept (M1-T13)
  runs.jsonl        one line per AI run: role, provider, model, tokens, duration, outcome (M3)
  history.set-aside.jsonl        lines never confirmed (a torn or unreplayable last line), moved out on opening
  history.damaged-<time>-<random>.jsonl   a whole log set aside because it was damaged; the history restarts from the site
  history.set-aside.untold       empty; there until the person has been told a change was set aside
  history.reset.untold           empty; there until the person has been told the history was reset
  ```

  Beside `projects/`, `trash/` keeps deleted projects (a delete is a move, never a removal) and `tmp/` holds a project while it is being made, so a project appears with all its files or not at all. Single files are written atomically (a temporary file beside it, flushed, then renamed, then the folder flushed). A change is the history's transaction appended to the log (flushed), then the site written atomically, then the answer; on opening, a site behind the log is brought forward with `replayTransaction`, and a last line that is torn or cannot be replayed is set aside (`docs/site-model.md`, "What M1-T04 stores"). Every file is read with a size limit checked before a byte of it is parsed. A failure in one project's own files is that project's entry in the list (rebuilt, or damaged), never the whole list's. Sites are migrated on read by `schemaVersion`. One lock per project, in memory, shared through `globalThis` by every store on the same folder in the process; the projects read stay in memory (at most eight) until the log or the site on disk changes under the store, a write fails, or the project is deleted. One process serves v0: there is no lock between processes. Every store on one data folder in one process shares that memory, so all of them must be made with the same registry, migrations and limits (the app makes one store; a test that wants other settings gives its own memory). Every method resolves to a `Result` whose error (`StoreError`: a code, a message for the person, and the history's own error whole when it refused) a route can pass on; nothing throws for a missing or damaged project. Later stages replace the file store with a database behind the same interface. `apps/builder/src/server/store/index.ts` imports `server-only`, so a client component cannot import the store.

  What a later task can rely on (M1-T14):

  - **Notices about an opening are told from the files.** Before the step that sets a change aside or resets the history, the store writes the matching `.untold` marker; it removes it once the notice has gone out in a successful answer (any method that returns a project view or a change result). An opening that fails after the recovery, a listing that recovered the project, or a restart in between all leave the marker, so the person is told at the next opening. If the removal fails, the person is told again each time the project is next read from disk, until a removal succeeds: told again, never not told. "Told" means returned by the store; a route that drops an answer's notices loses them.
  - **`project.json` is written over only when it was read and found wrong**: missing, not JSON, the wrong shape, or naming another project. When it could not be read just now (an I/O error, too many open files, permissions), is over its 64 KiB limit, or is not a regular file, the project is served with a description rebuilt in memory, nothing is written over the file, and it is read again the next time the project is used. One from a newer builder is refused (listed as damaged with that reason). The rebuilt name always follows the site's name in memory, so a view never shows a stale name. The list reads the description on disk, so it can show the old name after a rename until the description is written again (at the next opening that reads it): when the description couldn't be read at the opening and again at the next use, or when writing it after the rename failed.
  - **What a description that can't be written back costs** (a folder in its place, a disk that refuses writes, or one of the unreadable kinds above): the list opens such a project each time it is not among the eight kept in memory, so with more than eight of them every listing reads all their logs; and the creation time shown is the first change's time or, with no change in the history (empty, or just reset), the time it was opened, which moves at every restart. Nothing is lost; the time is right again once a description can be written.
  - **Anything that is not a regular file where the store reads or appends** (a pipe, a socket, a device, a folder) is refused at once, never waited on: in place of `project.json` the description is rebuilt as above; in place of `site.json` or the log the project can't be opened (still `storage-failed`), and says what is saved for it is damaged and that a version, if one was saved, can be carried on from, which works at once, since only this site's own files are at fault (in the list too, when its description can't be used either); in place of a version, the version is listed as one that couldn't be opened.
  - **Working folders in `tmp/`** left by a create that stopped part-way (never confirmed to anyone) are removed by the next create; those of creates running at that moment are left alone. A new site started from a version is made the same way, its pictures' files copied into the working folder first. A creation that fails without the process stopping removes its working folder at once (best effort), so a failed copy doesn't hold its pictures there until the next creation. A picture's temporary file in a project's `assets/` (a write stopped before its rename) is removed on the project's next opening, with the other temporary files (M1-T12).
  - **No outside writer while the builder runs.** v0 assumes nothing else writes the data folder while the server is running. What is cheap to notice is noticed: a project in memory is read again when its log or its site changes size, time or inode (a `site.json` restored from a backup is then served, and the next change is built on it). A description, a version or anything else changed behind the store's back may be served from memory until the project is dropped from memory or the server restarts; restart the builder after putting files back by hand.

  **What survives a power cut.** Where a folder can be flushed (Linux), a change, an undo, a redo or a version brought back is on the disk before the answer (the log line is flushed, then the site is renamed into place and its folder flushed), and so are a saved version, a new site (the folder it was made in is flushed, renamed into `projects/`, and `projects/` flushed) and a delete (`projects/` and `trash/` flushed). The first time `projects/`, `trash/` or `tmp/` is made, the data folder is flushed too. Where flushing a folder is not supported (`nodeStoreFs` then carries on: Windows), changes still survive through the flushed log line, from which the next opening brings the site forward, except the first change after a history reset, whose log is a new file that only a folder flush makes certain; and a version or a new site that was confirmed can vanish, and a delete can come back. A flush that fails after a rename never turns the answer into a failure, since the rename has happened and the change stands. The flushes the store insists on are those that come before a step that depends on them: the working folder of a new site, before it is renamed into `projects/` (if it fails, nothing was made); the project's folder between moving a damaged log aside and writing a site that follows nothing (if it fails, the opening stops, and is retried, and told, at the next one); and a picture's folder, and the project's folder after `assets/` is first made, before the line that refers to the picture is logged (if it fails, the picture isn't added). Two things only a folder flush makes certain are not insisted on: a notice's marker is a new file, so where folders can't be flushed a power cut just after it is written can lose it, and the person is then not told; and the data folder itself, made the first time it is used, is not flushed in the folder that holds it. Where folders can't be flushed, the picture rule above can't hold either: a power cut can keep a picture's flushed log line and lose its file's new name. The site then has the picture, reading it says its copy is missing or damaged ("…Add the picture again from your computer"), and adding it again writes the file back, since a file is reused only when its bytes match the picture's hash.

  **Pictures (M1-T12).** `addPicture(projectId, { bytes, name })` takes the bytes as uploaded (`Uint8Array`) and never copies them; `readPicture(projectId, hash)` gives them back; `createProjectFromVersion(projectId, versionId)` starts a new site from a version with its pictures. The order of an upload: steps 1 to 3 and the hash in step 4 run before the project's lock is taken, on the bytes alone; the rest of step 4 (the id and the transaction), 5 and 6 run under it:

  1. The size in bytes, against `storeLimits.pictureBytes` (10 MiB), before anything is read from it. A route that takes the picture as its body uses that number as its body limit, checks a declared length before reading and counts while reading, so the bytes are held once.
  2. The type and size from the bytes alone (`apps/builder/src/server/images/`: a small header reader for each of PNG, JPEG, WebP and GIF, every read bounds-checked and every loop bounded; no dependency). Never from the name, an extension or a declared type. SVG drawings are refused (they can carry scripts and links to elsewhere, and exports ship pictures as they are), as are AVIF, HEIC, BMP, TIFF, icons and JPEG XL (the site model's `Asset` names only the four), and the kinds of JPEG the builder does not accept: lossless, arithmetic-coded or hierarchical, or with samples of more than 8 bits (told to save it again as an ordinary JPEG, or as a PNG). A file that starts as one of the four and whose header lies, or that stops before its last part (PNG's `IEND`, JPEG's end marker, GIF's trailer, the RIFF size of a WebP), is refused as damaged. The size stored is the size Chromium shows (other browsers not checked), which is what a renderer reserves space for. Three cases differ from the size in the header: an EXIF orientation of 5 to 8 swaps width and height, read for a JPEG from its first APP1 segment holding EXIF data only (a later one is ignored, even when the first has no orientation; an APP1 segment counts as EXIF, as Chromium counts it, when it starts "Exif\0" with any sixth byte and holds something after those six bytes, so one of "Exif\0\0" alone is skipped), and for a PNG from its first `eXIf` chunk before the image data whose CRC matches (one after the image data, one starting "Exif\0\0", or one whose CRC doesn't match, is ignored; after one with a bad CRC, the next is read as the first, which was not compared with Chromium); the orientation is the first directory's tag 0x0112 as a SHORT with one value, wherever it comes among the directory's entries (a phone puts Make and Model before it), read only from within its own segment or chunk; and a GIF is as large as its logical screen grown to its first frame's right and bottom edges (so a screen of 0 × 0 takes the first frame's size). An extended WebP is refused as damaged when its canvas differs from its still image's size, or when it says it is animated and has no animation chunks: Chromium shows neither. Bytes after a picture's end are kept, as browsers ignore them. **One known difference from Chromium** (M1-T12's review): a JPEG whose EXIF records halved pixel sizes at 144 dots per inch is shown by Chromium at the halved size and stored here at its pixel size (with an orientation of 5 to 8 it compounds: stored 30 × 40, shown 15 × 20). No common real file was found that it affects.
  3. The size in pixels from the header: each side at most 20,000 (the site model's limit) and at most 50 million pixels in all (a browser holds about 200 MB to show that; a 48-megapixel phone photo fits). For a GIF the same limits apply to every frame's right and bottom edges (its position plus its size), whichever frame it is, so no frame asks a decoder for more than a picture may be. A picture whose size shown is within the limits but one of whose later frames is not is refused with words true of it ("…part of it is drawn far outside its edges…"), not as too many pixels.
  4. SHA-256 of the bytes as uploaded (Node's `crypto`); the picture gets a new `ast_…` id (one no picture in the site or the history has), the name the person's file had (its last part, tidied to fit; shown only), and the history makes an `addAsset` transaction, refused (with nothing written) as any other would be, for example past 500 pictures.
  5. The file, written atomically to `assets/<hash>.<ext>` (the extension from the type decided from the bytes), unless a file of that name is already there holding exactly these bytes (its size, then its SHA-256, are checked; one that differs, or that can't be read just now, is written over through a temporary file and a rename, so adding the picture again repairs it; something that is not a file there, such as a folder, is first moved aside to `.<hash>.<ext>.<random>.aside` and kept); then `assets/` is flushed, required, so the file is on the disk before anything refers to it.
  6. The transaction, committed as any change (log line, site, answer). A stop between 5 and 6 leaves a file nothing uses, never a picture without its file.

  The same bytes uploaded twice are one file and two pictures, so either can be removed without the other. Undo of an upload takes the picture out of the site and leaves the file (redo brings the same picture back). **No picture file is deleted while the project exists** (the trash takes the whole folder): a file may be used by the site, a saved version, or an operation undo or redo can reach, and keeping every file is the rule that is safe without tracking those. It costs disk space for pictures removed for good; a later task can collect files that nothing in the site, the versions or the log names. A picture is read back by its hash only when the project's site or its history holds a picture with that hash; the path is built from that picture's own hash and type (checked by the site's schema), never from the text asked for. The file is checked against the picture's size and hash as it is read; a missing or different one is `damaged-picture`, and opening the project works all the same. Pictures are stored byte for byte, so an export carries whatever the person's file held: colour profiles, animation, and metadata, including where a photo was taken.

  Nothing else puts a picture in a site: `applyTransaction` refuses an `addAsset` operation (a fault: the editor never sends one), and undo, redo and bringing back a version add back only pictures the project has had. `createProject` takes the site it is given and brings no files (a new site starts empty); a version's site is started with `createProjectFromVersion`, which copies the file of each of its pictures, checked against its size and hash, into the new project before it appears, or refuses plainly and makes nothing.
- **The project API (M1-T13).** Route handlers under `apps/builder/src/app/api/projects/` over the one store, all through `apps/builder/src/server/http/route.ts`: the same-origin check, one answer shape, one log line per failure, and one catch for anything thrown. Every params object, query and body is checked with Zod before the store is called; a body is limited before it is parsed.

  | Method and address | Does | Success |
  | --- | --- | --- |
  | `GET /api/projects` | every project, newest first | 200, `ProjectSummary[]` |
  | `POST /api/projects` | a new site from `{ name, brief, language?, brand? }` (`createEmptySite`; language `en-GB` and the starting look from `server/blocks.ts` unless given; a whole site can't be posted) | 201, `ProjectView` |
  | `GET /api/projects/:projectId` | the project as it is now | 200, `ProjectView` |
  | `DELETE /api/projects/:projectId` | takes it out of the list, into the trash | 200, `{ id }` |
  | `POST /api/projects/:projectId/transactions` | an owner's change, `{ label, ops, final?, actor?: "owner" }` | 200, `ChangeResult` |
  | `POST /api/projects/:projectId/undo`, `…/redo` | undo, redo; no body, or `{}` | 200, `ChangeResult` |
  | `GET /api/projects/:projectId/versions` | the saved versions, newest first | 200, `VersionList` |
  | `POST /api/projects/:projectId/versions` | saves a version, `{ name }` | 201, `VersionSummary` |
  | `POST /api/projects/:projectId/versions/:versionId/restore` | brings it back; no body, `{}` or `{ final: true }` | 200, `ChangeResult` |
  | `POST /api/projects/:projectId/versions/:versionId/new-project` | a new site from the version, pictures and all (`createProjectFromVersion`); no body, or `{}` | 201, `ProjectView` |
  | `POST /api/projects/:projectId/pictures?name=<file name>` | adds a picture from the raw body (`application/octet-stream` or `image/*`) | 201, `PictureAdded` |
  | `GET /api/projects/:projectId/pictures/:hash.:ext` | the picture's file | 200, its bytes; 304 |
  | anything else under `/api/projects/:projectId/` | | 404, `not-found` |

  **Answers.** A success is the store's value as it is, unwrapped, `notices` included (a notice counts as told once the store returns it, so every route passes it on). A failure is `{ "error": { code, message, problems?, moreProblems?, refusal? } }`: `message` is for the person (the store's own words, or the route's); `problems` (for `invalid-request`) are the site model's `Problem`s (`code`, `path`, `message`, `field`), the first 20, with `moreProblems` counting the rest, and `message` is the first one's. For `refused`, `refusal` is the history's error: its own `code`, `failed` (the operation's place, what it does, and `applyOp`'s error with its problems cut the same way) and `problems` cut to 20 with `moreProblems`, and `input` cut with `moreInput`. A store error's `detail` is never sent; no error carries a file path, a stack, system words, or an id the request did not carry (a refusal names the person's own pages and sections, which the client holds). Every JSON answer is `Cache-Control: no-store` with `X-Content-Type-Options: nosniff`.

  | Status | Codes |
  | --- | --- |
  | 400 | `unreadable-request` (not JSON, not UTF-8, a `Content-Length` that isn't a number, a body cut off), `invalid-request` (params, query or body not what the route takes; a change that claims the AI, carries an id, a time, a summary or a run, or adds a picture) |
  | 403 | `other-origin` |
  | 404 | `unknown-project`, `unknown-version`, `unknown-picture` (also for an id or a file name in the address that isn't one: `..`, a separator, the wrong extension), `not-found` |
  | 405 | `method-not-allowed`, with `Allow` |
  | 409 | `refused`, `history-full`, `damaged-project`, `damaged-version`, `newer-format` |
  | 413 | `too-large` (a body over its limit; a change, version or picture over the store's; also what is saved being too large to open) |
  | 415 | `unsupported-content` (a JSON route sent anything but `application/json`, the upload anything but bytes or a picture type), `unsupported-picture` |
  | 422 | `damaged-picture` |
  | 500 | `fault` ("Something went wrong in the builder, not anything you did…"; also anything thrown in a handler) |
  | 503 | `storage-failed` |

  **Limits, before parsing** (`server/http/body.ts`). A declared `Content-Length` over the limit is refused without reading a byte; a body without one, or sending more than it declared, is counted as it arrives into one buffer and cut off at the limit. A change: 8 MiB (a change can't leave a site over the store's 8 MiB, and an owner's change carries what it adds); a picture: `storeLimits.pictureBytes` (10 MiB), with the store's own message; every other body: 64 KiB. Where a body may be left out (bringing a version back), one with no type is taken only when empty: a declared length other than 0 is refused (`unsupported-content`, 415) before a byte is read, whatever its size, and one with no declared length is refused at its first byte.

  **This machine only.** v0 has no sign-in: the API answers whoever can reach its port. What keeps other machines out is that the server listens on this machine only: `npm run dev` (from the root, which runs the app's script, or in `apps/builder`), the production server's `npm run start --workspace @builder/app` (the root has no `start` script) and the browser tests' server bind to `127.0.0.1` (`--hostname 127.0.0.1` in `apps/builder/package.json` and `apps/builder/playwright.config.ts`). So `http://localhost:3000` answers here and the machine's network address refuses the connection. `apps/builder/src/server/listen.test.ts` guards against accident: a person or an agent, in the ordinary course of work, adding or changing a script, a workspace or the browser tests' server so that the server listens beyond this computer without anyone noticing. It is not a defence against someone set on getting round it, who can edit the test, start a server from code, or hide a command in a file the test doesn't read. It lists, character for character and labelled "starts the server", "runs a script that starts it" or "starts no server": every script of every `package.json` found by walking the repository (every folder, one named `package.json` included, except `node_modules`, `.git` and `.next` at any depth and `.data` at the root only; a linked folder fails the test rather than being followed, and only the root's manifest may have `workspaces`), the root's `workspaces` value, and every `webServer` command of `apps/builder/playwright.config.ts`. One that isn't listed, one whose text has changed and a listed one that is gone each fail, so every new or changed script fails until someone lists it on purpose: **a task that adds or changes a script edits this test.** No rule decides which scripts matter: two versions that read shell and npm forms to decide were each passed by forms they misread (`next` alone is `next dev`; `ne""xt`; `npx next@16.4.6`). As a second line, the listed text is checked against its label: no `-H` in any spelling, every `--hostname` is `127.0.0.1`, each part of a server line that runs Next.js ends on `--hostname 127.0.0.1`, a line labelled otherwise runs Next.js only as `next build`, `next typegen`, `next info` or `next telemetry`, and a line about the server may not use text the shell or npm fills in. What the test doesn't see: a server started from code in any language a script runs (a custom server file, `node x.mjs`, `sh x.sh`, `make`, an inline `node -e`, an encoded pipe); values filled in from outside the list (`config`, the environment, `.npmrc` settings such as `script-shell` or `node-options`); Playwright configuration files other than `apps/builder/playwright.config.ts`, and a `webServer` command that depends on the environment (it is read in the test's own); Next.js's standalone server, which reads `HOSTNAME`, not `--hostname`; the debugger's `--inspect` address; and a line listed with the wrong label beyond what the checks catch. An exported site that carries a `package.json` must be written under the root data folder (`.data`), where the walk doesn't look and npm finds no workspace. Next.js's own default is every network interface (`0.0.0.0`). **Starting the builder any other way, for example `next start -H 0.0.0.0`, `next dev` without the script, or `npm run dev -- -H 0.0.0.0` (the hostname added last wins), gives every site to anyone on the network, to read, change and delete.** No header rule can prevent that: a client on the network can send `Host: localhost`, an `Origin` and a `Sec-Fetch-Site` of its choosing. Next.js 16 documents no way for a route handler to learn the address the server is bound to, so the routes can't refuse to serve when it is a network one; the binding and these words are the guard.

  **Same origin** (`server/origin.ts`), for every request, reads included: it keeps out other websites open in the person's own browser, which sends these headers truthfully. The `Host` must be `localhost`, `127.0.0.1` or `[::1]` on any port, so a page elsewhere that points its own name at this machine (DNS rebinding) is refused. An `Origin`, when sent, must have the `Host`'s host and port (so `localhost:3000` and `127.0.0.1:3000` are each the same origin only as themselves, and another port is another site; `Origin: null` is refused). Without one, a browser's `Sec-Fetch-Site` must be `same-origin` or `none` (an address typed in); `same-site` and `cross-site` are refused, which covers a picture or a link on another site's page. A request with neither (curl, a script) is answered: such a client could forge every header above, so refusing it would protect nothing; the loopback-only address is what limits it to this machine, where it could read the data folder anyway. `X-Forwarded-Host` and `Forwarded` are never read; running behind a proxy, or for other machines, needs a configured list of hosts, which a later task adds. JSON routes refuse any other content type, so a plain HTML form (which can send only `application/x-www-form-urlencoded`, `multipart/form-data` or `text/plain`) can't post even where the origin check would let it.

  **The owner only.** A posted change is always the owner's: the route sets `actor: "owner"` and refuses a body that says otherwise, or that carries what only the store or the AI gives (`id`, `at`, `summary`, `runId`); the AI's changes are made on the server (M3). `final` reaches the store only as an explicit `true` in the body of a change or a restore.

  **Pictures.** The upload is the raw body (bytes held once, as above); the name is the `name` query parameter (UTF-8, percent-encoded, up to 1,000 characters; the store tidies it), which can carry any name where a header could not. The type sent is used for nothing but keeping a web form out. A picture is served by `<hash>.<ext>`: the extension must name the type stored (another is `unknown-picture`), the store reads the file by the bare hash (checking it against its size and hash), and the answer carries the stored `Content-Type`, `ETag: "<hash>"`, `Cache-Control: private, max-age=31536000, immutable`, `X-Content-Type-Options: nosniff`, `Content-Security-Policy: default-src 'none'; sandbox`, and no `Content-Disposition`. `If-None-Match` naming the hash is answered 304 without a body, after the store has read the file: the store has no way to say a project holds a picture without reading it (reading the project's view would use up its notices).

  **Where the store lives in the app.** `server/http/project-store.ts` makes the one store the first time a route asks (`server-only`): the data folder from `resolveDataDir()`, the registry from `server/blocks.ts` (the site model's test registry until M2), the real clock, and a random source from Node's `crypto` (`server/http/random.ts`). Route tests replace that module with `vi.mock` and a store on a temporary folder; nothing a request can reach switches it.

  **The framework's own answers.** A method a route doesn't have gets 405 in the same shape, with `Allow` listing the route's own methods, `HEAD` where it has `GET`, and `OPTIONS`; `OPTIONS` answers 204 with the same `Allow` (each route exports it, since Next.js's own `OPTIONS` would list the 405 stubs too); Next.js answers `HEAD` from `GET`. A few requests never reach a handler and get Next.js's own answer, none of which carries anything of a site: an address with malformed percent-encoding (`/api/projects/%E0%A4%A`, `/pictures/%zz`) gets a plain-text 500 from the production server and an HTML 400 page from `next dev`; `TRACE` gets a 500, which under `next dev` is Next.js's HTML error page, carrying a stack trace and absolute file paths of this computer, and from the production server a plain-text "Internal Server Error" (no web page can send `TRACE`, and the server answers this machine only, so nobody receives those paths who couldn't already read the files they name); and the catch-all's `OPTIONS` is Next.js's own. An unknown address under `/api/projects/:projectId/` gets `not-found` in the same shape (a catch-all route; the named routes match first); one elsewhere gets Next.js's own page. Anything thrown in a handler is caught in `route.ts`, answered `fault`, and logged with the error's kind and stack frames, never its message.

  **The log.** One line per failed request: `[api] <method> <route> <status> <code>` and the store's `detail` in brackets (the step and the system's code, never a path). Never a body, a query or an environment value. That is true of the `[api]` lines only: `next dev` prints its own line for each request, with its address and query, so in the development terminal a picture's file name (the upload's `name`) appears; the production server prints no such line.

- **The editor holds a working copy.** A direct edit is applied to the working copy at once and posted to the server, which validates and records it. If the server rejects it, the editor rolls back and says why.
- **During an AI run** the server applies the operations it accepts and streams them; the editor applies the same operations as they arrive. While a build is running the canvas is read-only apart from **Stop**.
- One person, one browser tab per project in v0. A second tab on the same project is told so and stays read-only.

## The AI harness

Defined in `docs/harness.md`. The app calls `harness.run(input)` and receives a stream of events; it never sees a provider. Keys come from `.env.local` or from Settings (kept in the browser and sent with each request). With no key, the mock provider runs.

## Checks

- **Model checks** are pure functions over the site model: image descriptions, heading order, contrast computed from the brand tokens, link targets, unconfirmed facts. They run after every transaction and cost nothing.
- **Rendered checks** open each page in a headless browser at 390 and 1440 wide and run an automated accessibility scan, plus overflow and tap-target measurements. They run when the owner asks, and before export.
- Every issue names a node id, so the editor can pin it to the element, and may carry a fix expressed as operations.

## Export

Both exports read the model and reuse the block components and CSS; neither involves a model call.

- **React project:** generated source, not a JSON renderer. One readable component per block used, one file per page with the page's content written as JSX props, the brand as a CSS variables file, React Router for navigation, Vite for the build, self-hosted fonts. `site.json` is included for re-import later.
- **Static HTML:** each page rendered to HTML on the server, one stylesheet assembled from the CSS of the blocks used, images and fonts copied. Blocks work without JavaScript wherever HTML can do the job (`<details>` for an FAQ); a block that needs script ships a small plain script of its own.
- **Brand files:** `DESIGN.md`, `tokens.css`, a Tailwind theme file and design-token JSON.
- **`EXPORT-NOTES.md`:** what, if anything, needs a service to work (a form's destination, a booking provider) and how to set it.

## Technology

Versions are pinned at install time in M0; where this table names a major version, check it is still current.

| Concern | Choice | Notes |
| --- | --- | --- |
| Framework | Next.js 16, App Router; React 19; TypeScript, `strict` | Route handlers for the API; Node runtime, not edge |
| Workspace | npm workspaces | npm is preinstalled in the build environment and has the fewest proxy problems |
| Validation | Zod | Schemas are the single source for types, the block catalogue shown to the model, and the properties panel |
| AI | Vercel AI SDK with `@ai-sdk/anthropic` and `@ai-sdk/openai`, behind `packages/harness` | Create providers with an explicit API key. Do not pass bare `provider/model` strings to the SDK: those route through Vercel's gateway, which v0 does not use |
| Builder styling | Tailwind CSS 4, configured in CSS and bound to the UI tokens in `docs/ui-guidelines.md`; its default colours, radii and shadows are removed | The builder's chrome only. Tokens in `apps/builder/src/ui/tokens.css` |
| Site block styling | Plain CSS, classes prefixed `sb-`, values only from `--site-*` variables | No Tailwind in blocks, so exports carry no build-time styling dependency |
| Accessible primitives | Base UI (`@base-ui/react`), the one headless library for dialogs, menus, popovers, tooltips, selects, switches, tabs and toasts | Chosen in M0-T05; reasons in `docs/decisions.md` |
| Motion | CSS transitions on the token curves; `motion` only when a component needs layout or presence animation CSS cannot do (none does yet) | Rules in `docs/ui-guidelines.md` |
| Editor state | Zustand | The working copy, selection, panels |
| Drag and drop | `@dnd-kit` | Layers list and section reorder |
| Icons | Lucide, one size and stroke throughout | Chosen on purpose: the Stageshow kit uses it, so demos and app share one family |
| Fonts | `@fontsource` packages | Self-hosted in the app and copied into exports; no calls to font CDNs at run time |
| Tests | Vitest, Testing Library, Playwright, `@axe-core/playwright` | |
| Zip | `fflate` | |

## Testing strategy

| Layer | What is tested | How |
| --- | --- | --- |
| `site-model` | Every operation and its inverse; invariants; migrations | Unit tests, plus property-based tests: apply random valid operations, undo them all, expect the starting model |
| `blocks` | Every block and layout renders from its default and from fixture data, at both widths, with no accessibility violations | Component tests and a rendered scan |
| `harness` | The run loop, validation and repair, the locality guard, cancellation, key handling, error mapping | Unit tests on the mock provider; recorded provider replies as fixtures; the eval suite |
| `checks` | Each check finds its seeded fault and passes a clean site | Unit tests on fixture sites |
| `exporter` | Output matches snapshots; the React export installs and builds; the HTML export serves and matches the preview | Unit tests, plus slow integration tests tagged `@export` |
| App | The acceptance scenarios in `docs/v0-scope.md` | Playwright on the mock provider. Only `playwright.config.ts` and `e2e/test.ts` import Playwright; every spec takes `test` and `expect` from `e2e/test.ts`, which fails a test on any console or page error |
| Live | S1 to S4 and the eval suite on each provider | Only with `LIVE=1` and keys; never in the default test run |

# M5 · Editing

**Outcome:** the owner changes the site by hand and by asking, on what they have selected, and can always go back.

Every change in this milestone is a transaction through the store. No task may write to the preview's DOM as the source of a change, or keep site state outside the model. All UI rules from M4 apply.

> **From M1's reviews** (see `docs/site-model.md`, Operations and Unconfirmed facts):
> - The inspector edits with the narrowest operation: a text edit is a `setProp` at that field, a list change is `insertItem`, `removeItem` or `moveItem`. A `setProp` that writes a whole list or group clears every "not confirmed" flag inside it, because an owner's edit clears the flags it covers.
> - No `setProp` is sent when nothing changed (it would clear the flag on that text).
> - A number field turns `-0` into `0` before it builds an operation; the site model refuses `-0`.
> - The control that locks the look is called "Keep my look" (`docs/ui-guidelines.md`, section 9); the site model's messages point to it by that name.
> - **From M2-T09's review.** A section's heading is an `h1` when the section leads its page and an `h2` otherwise, so moving, hiding or deleting the lead section changes the element and remounts it: an edit in progress in that heading could lose focus. Editing in place must survive that, or finish the edit first.
> - **From M1-T10 and M1-T11: a change that can't be undone.** On a site that is not whole (read with problems, or whose blocks changed), some fixes are refused with `would-not-undo` unless the owner confirms. Build one confirmation for it: say in plain words that this change can't be undone **and that nothing done before it can be undone afterwards either**, then send the same change again with `final: true` (for bringing back a version, `final` goes in the stamp). Never send `final` without that confirmation, and never for the AI. A whole site never needs it. When the confirmed change replaces a header or footer, or brings back a version, links and pictures that lead nowhere may then show as ordinary problems; let the person drop or re-aim them. To swap a page section that no longer fits for another kind, remove it (with `final`) and add the new one with links that lead somewhere: a new section's links are checked like any other.
> - **"Make this the home page"** sends both address changes in one transaction (the old home page gets an address, the new one the empty address); one at a time is refused.
> - **From M2-T21's review (formatted text and links).** A link in formatted text whose address holds whitespace or a control character, written or as a character reference, is no link: its brackets and address are shown as text, and what is inside them is still read as formatted text. So bold or italic markers inside it are drawn, a link written inside it is a link, and an emphasis marker left open in it can swallow a link that follows (as CommonMark's own rules would; measured by the reviewer on random inputs). Where the address holds a character that cannot be seen, the text on the page looks like a correctly written link. The editor writes links through its own control, with the address checked before it is written, and tells the owner when an address holds a hidden space; it does not rely on the reader to refuse it.

---

### M5-T01 · Selection
Owns: `apps/builder/src/editor/selection/**`, `apps/builder/src/editor/bridge/overlay/**`, additions to the bridge protocol
Depends on: M4
Parallel: no
Read first: `docs/architecture.md` (Rendering and the canvas); `docs/ui-guidelines.md` (Motion: selection follows)
Goal: Point at a thing on the canvas and have the whole editor know what it is.
Deliver:
- Hover and selection of sections and of editable fields inside them, on either artboard, mirrored on the other and in the layers list.
- The outline and its label (the section's plain name) drawn in the preview's overlay root; it travels between targets.
- Keyboard: arrow keys move through sections, Enter goes into a section's fields, Escape goes up a level and finally clears.
- The selection sets the chat's scope and its placeholder ("Change this section…").
- Clicking a link or button inside the preview selects it; it does not navigate.
Accept:
- Playwright: click a section on the phone artboard; it is outlined on both, highlighted in layers, and the chat placeholder changes. Keyboard path covers the same.
- The overlay root is outside the site's markup, and an export-mode render contains nothing from it.
- The outline stays aligned after zoom, resize and a section added above it.
- Screenshots and a filmed sequence of the outline moving.
Not here: editing anything.

### M5-T02 · Text and pictures in place
Owns: `apps/builder/src/editor/inline/**`, bridge additions for text editing, `apps/builder/src/editor/pictures/**`
Depends on: M5-T01
Parallel: yes
Read first: `docs/site-model.md` (Shared value types, Unconfirmed facts)
Goal: Click the words and type; click a picture and change it.
Deliver:
- Double-click or Enter on a text field edits it in place: plain fields as plain text, rich fields with bold, italic, link and list only. Paste is cleaned to that subset. Commit on blur or Cmd/Ctrl-Enter, cancel on Escape; one transaction per commit.
- Picture: replace by upload or drag-and-drop; a description field with one line explaining why it matters; "This picture is decoration" for the decorative case.
- Editing a text flagged as unconfirmed clears the flag in the same transaction.
Accept:
- Playwright (S3, part): edit a heading in place with no API key present; it persists across reload; Undo restores the old text exactly.
- Pasting formatted text from a word processor leaves only the allowed formatting (tested with fixtures).
- An edit that fails validation (text too long for the field's limit) explains the limit and keeps the person's text in the editor.
- Uploading a picture updates both artboards; a non-image is refused with a plain message.
Not here: AI rewriting (M5-T06).

### M5-T03 · Inspector: properties, layouts, tweaks
Owns: `apps/builder/src/editor/inspector/**`
Depends on: M5-T01
Parallel: yes
Read first: `docs/site-model.md` (Blocks and the registry); `docs/ui-guidelines.md` (The workspace, Plain language)
Goal: A panel that explains and changes the selected thing in the owner's words.
Deliver:
- A form generated from the block's schema using its labels and help text: text, long text, number, yes/no, choice, link (with a page picker), picture, and lists of items (add, remove, reorder).
- Layouts as small pictures rendered from the real block at thumbnail size; choosing one applies `setLayout`.
- Tweaks from the block definition as sliders and switches that apply at once with no AI call.
- Rarely needed fields behind one **More options** disclosure.
Accept:
- Every block in the registry produces a working inspector with no hand-written per-block form (a test renders each).
- No field label is a property name (a test compares labels against schema keys).
- Playwright (S3, part): swap a section's layout with no API key; shared content is kept; Undo restores.
- Dragging a tweak slider produces one transaction on release, not one per frame.
- Screenshots for three different blocks at both widths.
Not here: free positioning; AI-generated controls.

### M5-T04 · Section and page actions
Owns: `apps/builder/src/editor/sections/**`, `apps/builder/src/editor/pages/**`, `apps/builder/src/editor/layers/**`
Depends on: M5-T01
Parallel: yes
Read first: `docs/ui-guidelines.md` (Motion)
Goal: Add, move and remove the parts of a site.
Deliver:
- Add a section: an insertion point between sections on the canvas and in layers; a picker showing each section type as a small real rendering with its plain name and one line on what it is for.
- Reorder by drag in the layers list and by Move up / Move down; duplicate; hide; delete (with Undo offered in a toast, no confirmation dialog).
- Pages: add (blank, or "ask the AI to write it" which starts a scoped run), rename, change address, reorder, delete with a warning that names any links pointing to it.
- Neighbours make room when a section moves; nothing pops.
Accept:
- Playwright (S3, part): reorder two sections with no API key, by drag and by keyboard; Undo restores.
- Deleting a page that is linked to explains which links will break and offers to remove them in the same step.
- Reorder by keyboard is announced to a screen reader.
- A filmed reorder shows continuous movement; with reduced motion, no travel.
Not here: drag on the canvas itself beyond the insertion point.

### M5-T05 · History and versions
Owns: `apps/builder/src/editor/history/**`
Depends on: M5-T01
Parallel: yes
Read first: `docs/site-model.md` (Transactions and history)
Goal: Going back is always possible and never frightening.
Deliver:
- Undo and redo in the top bar and by the usual shortcuts, with a tooltip naming what will be undone.
- A history list: each change by its label, who made it (you or the AI), and when; click to go back to that point.
- Versions: save with a name, see them listed, restore one (itself undoable).
Accept:
- Playwright: make five changes of different kinds, go back three from the list, redo one, save a version, make a change, restore the version, undo the restore.
- Shortcuts do not fire while the person is typing in a field.
- After 500 transactions the list still scrolls smoothly (virtualised) and Undo is still instant.
Not here: branches; comparing versions side by side.

### M5-T06 · AI edits, variations, copy actions, unconfirmed facts
Owns: `apps/builder/src/editor/ai/**`, additions to `apps/builder/src/editor/chat/**`
Depends on: M5-T01, M5-T02
Parallel: no
Read first: `docs/harness.md` (Run kinds); `docs/site-model.md` (Scope and locality, Unconfirmed facts); `docs/v0-scope.md` (S2)
Goal: Ask for a change to exactly what is selected.
Deliver:
- Scoped edit runs from the chat with the current selection as scope; the canvas shows where the AI is working.
- **Show me options** on a section: two or three variations side by side on the canvas at reduced size; choose one, or dismiss.
- On selected text: **Shorter**, **Longer**, **Rewrite**, with tone choices drawn from the brand's voice.
- Unconfirmed facts marked on the canvas with a quiet underline and a small label; **Confirm** or edit to clear; a count in the top bar.
Accept:
- Playwright (S2): select a section, ask for a change on the mock; a deep comparison of the site before and after shows differences only inside that section.
- The mock's deliberately out-of-scope reply produces no change outside the section and a plain note that part of the request was not applied.
- Choosing a variation is one transaction; dismissing leaves no trace in history.
- Unconfirmed facts are reachable and confirmable by keyboard.
- *Live, if keys exist:* S2 by hand with five different requests on each provider; attach before-and-after.
Not here: comments, annotations, drawing on the canvas.

### M5-T07 · Brand panel
Owns: `apps/builder/src/editor/brand/**`
Depends on: M5-T01
Parallel: yes
Read first: `docs/site-model.md` (Brand); `packages/blocks/src/brand`
Goal: Change the whole site's look in one place, safely.
Deliver:
- **Look**: presets as cards; colours as named swatches with a picker; font pairings by example text; spacing and corner roundness as simple choices. Every change previews live on the canvas.
- A warning, in place, when a colour choice makes text hard to read, with **Fix it for me** (the nearest passing colour).
- **Lock the look** so the AI cannot change it. **Suggest a look** runs the brand run and shows the result as a preview to accept or discard.
- Hex values behind a small "exact colour" disclosure.
Accept:
- Playwright (S3, part): change the main colour with no API key; both artboards restyle; Undo restores.
- Choosing a failing colour shows the warning; **Fix it for me** produces a passing colour (S5, part).
- With the look locked, a mock AI edit that tries to change the brand does not, and the chat says so plainly.
- Dragging in the colour picker previews continuously and records one transaction on release.
Not here: importing a brand from a URL, logo or file.

---

## Gate M5

**Read yourself:** the bridge protocol as it now stands, end to end; how inline text editing commits; how the inspector derives its form; the scope passed from selection to the run route.

**Run:** `npm run verify`; `npm run e2e`; the locality eval suite.

**Demo, by hand:** scenarios S2 and S3 in full. Then spend ten minutes editing a pack fixture site as an owner would, using only the mouse, then only the keyboard. Write down every moment of hesitation; turn the worst three into fix tasks.

**Check:** search the editor for any place a site change is made without a transaction. There must be none.

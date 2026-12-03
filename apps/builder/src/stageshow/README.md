# Stageshow kit (copied)

The React kit from Benji Taylor's Stageshow skill, copied into the app so its
illustrative surfaces (the home demo, empty states, pack cards) can use it. The
skill itself, with its instructions, references, examples and filming scripts,
is installed at `.claude/skills/stageshow/`.

- **Source:** https://github.com/benjitaylor/skills, folder `stageshow/kit`, commit
  `299140fafd08df55a9c234e610c3f64af3f45531` (skill version 1.1.1), copied on 2026-11-28
  by task M0-T04. The same commit is recorded in `skills-lock.json` at the repository root.
- **Licence:** MIT, `LICENSE` beside this file. `NOTICE.md` is the skill's notice, kept as shipped;
  it also covers material this copy leaves out (`kit/brands/`, `assets/app-icons.ts` and the
  examples' photographs).
- **Use it:** `import { Stage, Window } from "@/stageshow/kit"` from a client component
  (`"use client"`); the kit uses hooks and the DOM. Each part imports its own CSS. The kit
  needs `react`, `react-dom` and `lucide-react` (for `Icon`); nothing else.
- **Example:** `src/app/dev/stageshow/` (one Stage, one Window, mapped to the builder's tokens).

## Left out

Other companies' artwork, which this product does not ship (`docs/ui-guidelines.md`, section 8):

- `kit/brands/` in full: the brand-mark registry (`index.ts`), its SVG marks, their
  `SOURCES.md` and licence files.
- `assets/app-icons.ts` (it lives outside `kit/` in the skill, and nothing here imports it).

To copy the kit again: copy `.claude/skills/stageshow/kit/` over `kit/`, delete `kit/brands/`,
then repeat the changes below and run `npm run verify` and the tests in `kit-changes.test.tsx`.

## Changes made here

The copy is app source, held to the app's TypeScript and ESLint rules. Changes, by reason:

**Removed artwork (3 files).** `index.ts` no longer exports `brandMarks`, `BrandName` or
`BrandAsset`. `parts/BrandMark.tsx` keeps only the caller's own artwork: props are `name`
(required), `src`, `size`, `width`, `tile`, `className`, `style`; the `brand` and `surface`
props went with the registry. With `src` it shows that image; without, the initial tile, as
before. `parts/BrandMark.css` is unchanged (its `data-light-tile` rule is now unused).

**TypeScript (`noUncheckedIndexedAccess`, `exactOptionalPropertyTypes`).** Non-null
assertions on indexes the code already knows are in range (`act.ts`, `chart.tsx`, `ios.tsx`,
`measure.ts`, `motion/Connector.tsx`, `motion/Count.tsx`, `stage.tsx`), one tuple assertion in
`measure.ts`, and `| undefined` added to optional props that callers pass through
(`act.ts` `ActEnv.cursor`, `chart.tsx` `max`, `cursor.tsx` `style`, `motion/Popover.tsx`,
`motion/Swap.tsx`). No runtime change.

**typescript-eslint.** `clock.ts`: `window as any` replaced by a local `VirtualWindow` type,
and two calls typed. `act.ts`: the method wrapper reads methods through a typed record
(`unbound-method`). `stage.tsx`: two promises marked `void`, two ternary statements turned
into `if`/`else`. Unnecessary `as CSSProperties` and `!` removed (`chart.tsx`, `phone.tsx`,
`stage.tsx`), and an unused import (`phone.tsx`). No runtime change.

**React Hooks rules (`react-hooks/refs`, `set-state-in-effect`, `exhaustive-deps`).**
Values the kit read from or wrote to refs during render now do one of two things:

- _Latest-value refs_ (`stage.tsx` layout, state, scale, kind and keys; `motion/Follow.tsx`
  target; `motion/Count.tsx` strip positions; `motion/Swap.tsx` swapping) are written in a
  layout effect declared before every effect that reads them, instead of during render.
- _Held values_ move into state adjusted during render (React's "storing information from
  previous renders" pattern), still decided before the first frame shows:
  `controls/Field.tsx` (a cleared chip's text), `controls/Button.tsx` (icon arriving or
  leaving), `motion/Popover.tsx` and `motion/Collapse.tsx` (contents held through the close),
  `motion/Fly.tsx` (rects fixed at take-off), `messages.tsx` `Bubble` (grew from typing; the
  thread's ready flag read once at mount), `motion/Roll.tsx` (a given side, the no-delay
  hold, the reduced-motion reset), `motion/Swap.tsx` (no fading copy under reduced motion),
  `stage.tsx` (placing restarts on a wide/compact switch).
- `motion/Follow.tsx` and `motion/Roll.tsx` name a dependency expression as a variable.

`kit-changes.test.tsx` pins the documented behaviour of these converted parts: `Field`,
`Button`, `Popover`, `Collapse`, `Fly`, `Bubble`, `Roll` and `Swap` (16 tests). The same
tests were run against the unmodified kit and pass there too. It does not cover the changes
in `stage.tsx` (latest-value refs, the placing reset), `motion/Follow.tsx` or
`motion/Count.tsx`, nor `Swap`'s `swapping` ref. Of those, only the `stage.tsx` changes run
on the `/dev/stageshow` page, and its browser test never switches between the wide and
compact layouts; `Follow`, `Count` and `Swap`'s ref are not checked by anything in this
repository. A review compared all of them with the original kit frame by frame on nine of
the skill's examples (see `docs/decisions.md`); repeat that comparison when updating the kit.

**Lint disables left in place, each with its reason in the comment:**

- `@next/next/no-img-element` in `parts/Avatar.tsx`, `parts/Pin.tsx`, `parts/BrandMark.tsx`:
  a portable kit part showing caller-supplied artwork at a fixed size inside a scaled stage.
- `react-hooks/refs` in `messages.tsx` `Thread` (the FLIP read of positions during render),
  `motion/Expand.tsx` (compares with the last committed state) and `motion/Swap.tsx` (the
  fading copy takes the content last committed). Each is how the part works; state cannot
  carry it.
- `react-hooks/set-state-in-effect` in `motion/Roll.tsx` (the roll starts from a width measured
  after paint), `motion/Connector.tsx` (each new path starts unarrived before paint) and
  `stage.tsx` (the playback effect resets the scene when the stage becomes a still).
- `react-hooks/exhaustive-deps` on one `motion/Roll.tsx` effect (keeps the kit's original
  dependency list on purpose; it leaves out `variant` and `rootWidth`), plus the 11 `eslint-disable-line react-hooks/exhaustive-deps` comments the kit
  ships (`chart.tsx`, `stage.tsx` ×6, `messages.tsx`, `motion/Count.tsx` ×2, `motion/Roll.tsx`),
  kept as the author wrote them.

Each React Hooks change and the BrandMark change carries a comment pointing back here ("This
project's copy"); the mechanical type and lint fixes do not. Prettier does not format this folder (`.prettierignore`); ESLint and TypeScript do
check it.

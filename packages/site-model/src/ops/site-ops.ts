// The site's own settings: its name, its language, the brief and the look.

import { ok } from "../schema/result";
import { refuse } from "./errors";
import { applyPatch, inversePatch } from "./patch";
import type { OpHandler } from "./types";

export const setSiteName: OpHandler<"setSiteName"> = (site, op) =>
  ok({
    site: { ...site, name: op.name },
    inverse: [{ type: "setSiteName", name: site.name }],
  });

export const setSiteLanguage: OpHandler<"setSiteLanguage"> = (site, op) =>
  ok({
    site: { ...site, language: op.language },
    inverse: [{ type: "setSiteLanguage", language: site.language }],
  });

export const setBrief: OpHandler<"setBrief"> = (site, op) =>
  ok({
    site: { ...site, brief: applyPatch(site.brief, op.patch) },
    inverse: [{ type: "setBrief", patch: inversePatch(site.brief, op.patch) }],
  });

const lockedLook =
  "Your look is locked, so the AI didn't change your colours, fonts or style. Turn off “Keep my look” if you want the AI to change them.";

const lockIsTheOwners =
  "Only you can turn “Keep my look” on or off, so the AI didn't change it. Change it yourself in your look's settings if you want to.";

/**
 * Changes the look. The lock is the owner's: anything but the owner's own change
 * is refused while the look is locked, and a change to the lock itself is
 * refused unless the owner made it, whatever the lock says.
 */
export const setBrand: OpHandler<"setBrand"> = (site, op, { actor }) => {
  if (actor !== "owner") {
    if (op.patch.locked !== undefined)
      return refuse("brand-locked", lockIsTheOwners, ["patch", "locked"]);
    if (site.brand.locked) return refuse("brand-locked", lockedLook, ["patch"]);
  }
  return ok({
    site: { ...site, brand: applyPatch(site.brand, op.patch) },
    inverse: [{ type: "setBrand", patch: inversePatch(site.brand, op.patch) }],
  });
};

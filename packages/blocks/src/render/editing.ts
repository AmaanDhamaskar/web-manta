// The attributes the builder's bridge finds nodes by (docs/architecture.md,
// Rendering and the canvas): `data-node-id` on each section's element, holding the
// section's id, and `data-field` on each editable field, holding the field's path
// inside the section's properties (`encodeFieldPath`). Neither is written for an
// export.

import type { Path } from "@builder/site-model";

import { encodeFieldPath } from "../contract/field-path";
import type { RenderContext } from "../contract/types";

/** `{ "data-field": … }` for the field at `path` in the builder; nothing in an export. */
export function editable(
  context: Pick<RenderContext, "mode">,
  path: Path,
): { "data-field"?: string } {
  return context.mode === "builder" ? { "data-field": encodeFieldPath(path) } : {};
}

/** `{ "data-node-id": … }` for a section's element in the builder; nothing in an export. */
export function nodeAttributes(
  context: Pick<RenderContext, "mode">,
  sectionId: string,
): { "data-node-id"?: string } {
  return context.mode === "builder" ? { "data-node-id": sectionId } : {};
}

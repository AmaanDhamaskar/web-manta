// The block registry: the site model's `createRegistry` over the blocks'
// definitions and the font list. The list of definitions is in definitions.ts,
// where every block registers itself with one line.

import { createRegistry, type BlockDefinition, type BlockRegistry } from "@builder/site-model";

import { fontChoices } from "./brand/fonts";

/**
 * Whether a definition is frozen the way `defineBlock` freezes it: the definition,
 * its layouts and each layout, its tweaks and each tweak's path, and its `needs`.
 */
function isFrozenDefinition(definition: BlockDefinition): boolean {
  return (
    Object.isFrozen(definition) &&
    Object.isFrozen(definition.layouts) &&
    definition.layouts.every((layout) => Object.isFrozen(layout)) &&
    Object.isFrozen(definition.tweaks) &&
    definition.tweaks.every((tweak) => Object.isFrozen(tweak) && Object.isFrozen(tweak.path)) &&
    (definition.needs === undefined || Object.isFrozen(definition.needs))
  );
}

/**
 * A registry over `definitions` and every font a brand may name. It throws, when
 * definitions.ts is loaded, on a definition that is not frozen (make it with
 * `defineBlock`) and on anything `createRegistry` refuses: a schema outside the
 * allow-list, starting content or a starting value its schema refuses or that
 * names a page, a section or a picture, and the rest (docs/site-model.md, "Blocks
 * and the registry"). The error names the block, the layout and the field.
 */
export function createBlockRegistry(definitions: readonly BlockDefinition[]): BlockRegistry {
  for (const definition of definitions) {
    if (!isFrozenDefinition(definition)) {
      throw new Error(
        `Block "${definition.type}" is not frozen: make its definition with defineBlock, so nothing can change it after the registry has checked it.`,
      );
    }
  }
  return createRegistry({ blocks: definitions, fonts: fontChoices });
}

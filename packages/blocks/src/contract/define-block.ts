// `defineBlock`: how every block's `definition.ts` makes its definition.

import type { Path, Tweak } from "@builder/site-model";

import type { BlockSpec, TypedBlockDefinition, TypedLayout } from "./types";

/**
 * A block definition from its spec, frozen: the definition, its layouts, its
 * tweaks (and their paths) and its `needs`. `createRegistry` checks a definition
 * once and keeps the object it was given, so nothing may change it afterwards.
 * (The schemas themselves are not frozen: Zod fills in parts of a schema lazily
 * the first time they are read.)
 *
 * The layouts' ids and schemas keep their types (`const`), so the component's
 * content is typed per layout and each layout's starting content is checked
 * against its schema's type here, and against the schema itself by `createRegistry`.
 */
export function defineBlock<const Layouts extends readonly TypedLayout[]>(
  spec: BlockSpec<Layouts>,
): TypedBlockDefinition<Layouts> {
  // A private copy of each layout's starting content, taken now, so changing the
  // spec's objects later changes nothing; each call of `defaults` copies it again.
  // A value that cannot be copied (not plain data) is reported by createRegistry,
  // which calls `defaults` for every layout and names the block and the layout.
  const given = spec.defaults as Readonly<Record<string, unknown>>;
  const defaults = new Map<string, () => unknown>();
  for (const layout of spec.layouts) {
    if (!Object.hasOwn(given, layout.id)) continue;
    try {
      const kept: unknown = structuredClone(given[layout.id]);
      defaults.set(layout.id, () => structuredClone(kept));
    } catch (error) {
      defaults.set(layout.id, () => {
        throw error;
      });
    }
  }
  const layouts = Object.freeze(
    spec.layouts.map((layout) =>
      Object.freeze({ id: layout.id, label: layout.label, schema: layout.schema }),
    ),
  ) as unknown as Layouts;
  const tweaks = Object.freeze(
    (spec.tweaks ?? []).map((tweak) =>
      Object.freeze({
        id: tweak.id,
        label: tweak.label,
        path: Object.freeze([...tweak.path]) as Path,
      } satisfies Tweak),
    ),
  );
  const definition: TypedBlockDefinition<Layouts> = {
    type: spec.type,
    label: spec.label,
    description: spec.description,
    placement: spec.placement,
    layouts,
    // Only a layout's own id, so "toString" or "__proto__" is no layout's defaults.
    defaults: (layout: string) => defaults.get(layout)?.(),
    tweaks,
    ...(spec.needs
      ? { needs: Object.freeze({ service: spec.needs.service, note: spec.needs.note }) }
      : {}),
    ...(spec.structuredData ? { structuredData: spec.structuredData } : {}),
  };
  return Object.freeze(definition);
}

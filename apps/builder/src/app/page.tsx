import { BlockComponentsPlaceholder } from "@builder/blocks/components";
import { blockDefinitionsPlaceholder } from "@builder/blocks/definitions";
import { checksPlaceholder } from "@builder/checks";
import { exporterPlaceholder } from "@builder/exporter";
import { harnessPlaceholder } from "@builder/harness";
import { siteModelPlaceholder } from "@builder/site-model";

// Workspace scaffold (M0-T01): shows one symbol from each package so the wiring is visible.
const placeholders: ReadonlyArray<{ name: string; uses: readonly string[] }> = [
  siteModelPlaceholder,
  blockDefinitionsPlaceholder,
  harnessPlaceholder,
  checksPlaceholder,
  exporterPlaceholder,
];

export default function HomePage() {
  return (
    <main>
      <h1>Website Builder</h1>
      <p>Workspace packages connected:</p>
      <ul>
        {placeholders.map((placeholder) => (
          <li key={placeholder.name} data-package={placeholder.name}>
            {placeholder.name}
            {placeholder.uses.length > 0 ? ` (uses ${placeholder.uses.join(", ")})` : null}
          </li>
        ))}
        <li>
          <BlockComponentsPlaceholder />
        </li>
      </ul>
    </main>
  );
}

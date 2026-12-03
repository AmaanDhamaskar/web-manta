// GET /dev/blocks/fonts/:file: one file of a font shipped with the product,
// from its package, by the name `fontFiles` gives it. The block gallery's frames
// load the site's fonts from here, so a page of the builder never asks another
// company's servers for a font (docs/decisions.md, M2-T07; M2-T05's preview
// serves them the same way).

import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import path from "node:path";

import { allFontFiles, type FontFile } from "@builder/blocks/definitions";

/** Every shipped font's files, by the name each is published under. Nothing else is served. */
const files: ReadonlyMap<string, FontFile> = new Map(
  allFontFiles().map((file) => [file.name, file]),
);

/**
 * Where a package's file is on disk. Resolved from the app's own folder at run
 * time (the server starts there), as Node resolves a package, so a hoisted
 * dependency is found.
 */
function packageFile(file: FontFile): string {
  const resolver = createRequire(
    path.join(/* turbopackIgnore: true */ process.cwd(), "package.json"),
  );
  return path.join(path.dirname(resolver.resolve(`${file.package}/package.json`)), file.path);
}

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ file: string }> },
): Promise<Response> {
  const { file: name } = await params;
  const file = files.get(name);
  if (!file) return new Response("Not found", { status: 404 });
  const data = await readFile(packageFile(file));
  return new Response(new Uint8Array(data.buffer, data.byteOffset, data.byteLength), {
    status: 200,
    headers: {
      "Content-Type": "font/woff2",
      "Cache-Control": "public, max-age=31536000, immutable",
      "X-Content-Type-Options": "nosniff",
    },
  });
}

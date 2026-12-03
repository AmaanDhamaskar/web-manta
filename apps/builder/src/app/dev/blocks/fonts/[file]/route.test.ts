import { allFontFiles } from "@builder/blocks/definitions";
import { describe, expect, it } from "vitest";

import { GET } from "./route";

const get = (file: string) =>
  GET(new Request(`http://127.0.0.1/dev/blocks/fonts/${file}`), {
    params: Promise.resolve({ file }),
  });

describe("GET /dev/blocks/fonts/:file", () => {
  it("serves every shipped font's files from their packages, as fonts to keep", async () => {
    for (const file of allFontFiles()) {
      const response = await get(file.name);
      expect(response.status, file.name).toBe(200);
      expect(response.headers.get("content-type")).toBe("font/woff2");
      expect(response.headers.get("cache-control")).toBe("public, max-age=31536000, immutable");
      const bytes = new Uint8Array(await response.arrayBuffer());
      // A WOFF2 file starts with its signature, "wOF2".
      expect(String.fromCharCode(...bytes.slice(0, 4))).toBe("wOF2");
    }
  });

  it("serves nothing else: not another name, not a path out of the folder", async () => {
    for (const name of ["lora.woff2", "../package.json", "%2e%2e%2fpackage.json", "LICENSE", ""]) {
      expect((await get(name)).status, name).toBe(404);
    }
  });
});

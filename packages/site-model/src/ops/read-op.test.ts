import { describe, expect, it } from "vitest";

import { bakerySite, testRegistry } from "../fixtures";
import { applyOp } from "./apply";
import { contentCarried, readOp } from "./read-op";
import type { Op } from "./schema";

const section = {
  id: "sec_new",
  block: "test-masthead",
  layout: "bar",
  props: { siteTitle: "A", menu: [] },
};

describe("contentCarried", () => {
  it.each<[string, Op, (string | number)[][]]>([
    [
      "addSection",
      { type: "addSection", pageId: "pg_home", section, index: 0 } as Op,
      [["section", "props"]],
    ],
    [
      "replaceShared",
      { type: "replaceShared", slot: "header", section } as Op,
      [["section", "props"]],
    ],
    [
      "addPage",
      {
        type: "addPage",
        page: {
          id: "pg_new",
          slug: "new",
          title: "New",
          description: "",
          sections: [section, { ...section, id: "sec_two" }],
        },
        index: 0,
      } as Op,
      [
        ["page", "sections", 0, "props"],
        ["page", "sections", 1, "props"],
      ],
    ],
    [
      "setProp",
      { type: "setProp", sectionId: "sec_header", path: ["siteTitle"], value: "A" } as Op,
      [["value"]],
    ],
    [
      "setProp with no value",
      { type: "setProp", sectionId: "sec_header", path: ["siteTitle"] } as Op,
      [],
    ],
    [
      "insertItem",
      { type: "insertItem", sectionId: "sec_header", path: ["menu"], index: 0, value: {} } as Op,
      [["value"]],
    ],
    [
      "insertItem with no value",
      { type: "insertItem", sectionId: "sec_header", path: ["menu"], index: 0 } as Op,
      [],
    ],
    [
      "setLayout",
      { type: "setLayout", sectionId: "sec_header", layout: "bar", props: {} } as Op,
      [["props"]],
    ],
    [
      "setLayout with no content",
      { type: "setLayout", sectionId: "sec_header", layout: "bar" } as Op,
      [],
    ],
    ["setSiteName", { type: "setSiteName", name: "A" }, []],
  ])("%s: gives the paths of the content itself", (_, op, paths) => {
    expect(contentCarried(op)).toStrictEqual(paths);
  });
});

describe("readOp", () => {
  it("leaves a -0 in the content an operation writes to its block, and refuses one anywhere else", () => {
    expect(
      readOp({
        type: "setProp",
        sectionId: "sec_menubread",
        path: ["items", 0, "price"],
        value: -0,
      }),
    ).toMatchObject({ ok: true });
    expect(
      readOp({
        type: "setLayout",
        sectionId: "sec_menubread",
        layout: "split",
        props: { price: -0 },
      }),
    ).toMatchObject({ ok: true });
    for (const op of [
      { type: "setProp", sectionId: "sec_menubread", path: ["items", -0, "price"], value: 1 },
      { type: "insertItem", sectionId: "sec_menubread", path: ["items"], index: -0 },
      { type: "moveItem", sectionId: "sec_menubread", path: ["items"], from: 0, to: -0 },
    ]) {
      const result = applyOp(bakerySite, op, testRegistry, "owner");
      expect(result).toMatchObject({ ok: false, error: { code: "invalid-op" } });
      if (!result.ok) {
        expect(result.error.message).toMatch(
          /isn't filled in correctly\. Change it and try again\.$/u,
        );
      }
    }
  });
});

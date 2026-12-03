import { describe, expect, it } from "vitest";

import {
  bakerySite,
  makeBakerySite,
  makeMinimalSite,
  minimalSite,
  testRegistry,
} from "../fixtures";
import { freezeDeep, plainSentenceProblems } from "../ops/test-support";
import type { Site } from "../schema/site";
import { redo, undo } from "./log";
import { parseVersion, type Version } from "./schema";
import { inputOf, stampOf, versionMeta, viaJson } from "./test-support";
import { applyTransaction } from "./transaction";
import { createVersion, restoreVersion } from "./versions";

function after(site: Site, ops: unknown[], actor: "owner" | "ai" = "owner"): Site {
  const result = applyTransaction(site, inputOf(90, actor, ops), testRegistry);
  if (!result.ok) throw new Error(result.error.message);
  return freezeDeep(result.value.site);
}

function versionOf(site: Site, n = 1): Version {
  const version = createVersion(site, versionMeta(n));
  if (!version.ok) throw new Error(version.error.message);
  return version.value;
}

const header = (id: string, title = "Kirkstall Crumb") => ({
  id,
  block: "test-masthead",
  layout: "bar",
  props: { siteTitle: title, menu: [] },
});
const footer = (id: string) => ({
  id,
  block: "test-baseboard",
  layout: "plain",
  props: { note: "Leeds." },
});
const urlLink = (label: string) => ({ label, to: { kind: "url", href: "https://example.com" } });

/** Versions of the bakery that differ from it in every way a site can. */
function bakeryVariants(): [string, Site][] {
  const base = freezeDeep(makeBakerySite());
  return [
    ["the bakery", base],
    [
      "its settings, brief and look changed",
      after(base, [
        { type: "setSiteName", name: "Crumb" },
        { type: "setSiteLanguage", language: "cy" },
        { type: "setBrief", patch: { location: null, audience: null, goals: ["calls"] } },
        {
          type: "setBrand",
          patch: { locked: true, radius: "large", color: { accent: "#123456" } },
        },
      ]),
    ],
    [
      "its pages reordered and their addresses swapped",
      after(base, [
        { type: "movePage", pageId: "pg_contact", index: 0 },
        { type: "updatePage", pageId: "pg_home", patch: { slug: "spare" } },
        { type: "updatePage", pageId: "pg_about", patch: { slug: "", title: "Welcome" } },
        {
          type: "updatePage",
          pageId: "pg_home",
          patch: { slug: "about", description: "Old home." },
        },
        { type: "movePage", pageId: "pg_cakes", index: 4 },
      ]),
    ],
    [
      "a new header, its old id given to a page section",
      after(base, [
        { type: "replaceShared", slot: "header", section: header("sec_newhead") },
        {
          type: "addSection",
          pageId: "pg_about",
          section: { ...viaJson(base.pages[3]?.sections[0]), id: "sec_header" },
          index: 1,
        },
      ]),
    ],
    [
      "the header's and footer's ids swapped",
      after(base, [
        { type: "replaceShared", slot: "header", section: header("sec_stand") },
        { type: "replaceShared", slot: "footer", section: footer("sec_header") },
        { type: "replaceShared", slot: "header", section: header("sec_footer", "Crumb") },
      ]),
    ],
    [
      "sections moved, removed, copied and changed",
      after(base, [
        { type: "moveSection", sectionId: "sec_homebaked", toPageId: "pg_menu", index: 1 },
        { type: "removeSection", sectionId: "sec_homexmas" },
        {
          type: "duplicateSection",
          sectionId: "sec_menubread",
          newSectionId: "sec_copy",
          newFactIds: ["fact_copy"],
        },
        { type: "setProp", sectionId: "sec_aboutstory", path: ["heading"], value: "Our story" },
        { type: "setHidden", sectionId: "sec_footer", hidden: true },
        { type: "setProp", sectionId: "sec_header", path: ["siteTitle"], value: "Crumb" },
      ]),
    ],
    [
      "pictures and details to check changed",
      after(base, [
        { type: "setProp", sectionId: "sec_homehero", path: ["picture"], value: { alt: "" } },
        { type: "removeAsset", assetId: "ast_shopfront" },
        {
          type: "addAsset",
          asset: {
            id: "ast_new",
            hash: "c".repeat(64),
            type: "image/png",
            width: 2,
            height: 2,
            bytes: 9,
            name: "new.png",
          },
        },
        { type: "confirmFact", factId: "fact_loafprice" },
        {
          type: "flagUnconfirmed",
          fact: {
            id: "fact_new",
            sectionId: "sec_header",
            path: ["siteTitle"],
            reason: "A guess.",
          },
        },
      ]),
    ],
    [
      "most pages replaced by new ones",
      after(base, [
        { type: "replaceShared", slot: "header", section: header("sec_head2") },
        {
          type: "setProp",
          sectionId: "sec_homehero",
          path: ["action"],
          value: urlLink("Order a cake"),
        },
        {
          type: "setProp",
          sectionId: "sec_menubread",
          path: ["action"],
          value: urlLink("Order a cake"),
        },
        {
          type: "setProp",
          sectionId: "sec_homebaked",
          path: ["action"],
          value: urlLink("See the menu"),
        },
        { type: "removePage", pageId: "pg_menu" },
        { type: "removePage", pageId: "pg_cakes" },
        {
          type: "addPage",
          page: {
            id: "pg_cakes2",
            slug: "cake-orders",
            title: "Cakes",
            description: "",
            sections: [],
          },
          index: 1,
        },
      ]),
    ],
  ];
}

/** Versions of the minimal site: one where its only page is replaced by another. */
function minimalVariants(): [string, Site][] {
  const base = freezeDeep(makeMinimalSite());
  return [
    ["the minimal site", base],
    [
      "its only page replaced",
      after(base, [
        {
          type: "addPage",
          page: { id: "pg_two", slug: "two", title: "Two", description: "", sections: [] },
          index: 1,
        },
        { type: "updatePage", pageId: "pg_only", patch: { slug: "two-old" } },
        { type: "updatePage", pageId: "pg_two", patch: { slug: "" } },
        { type: "removePage", pageId: "pg_only" },
      ]),
    ],
    [
      "a second page added, holding the first one's section",
      after(base, [
        {
          type: "addPage",
          page: { id: "pg_two", slug: "only", title: "Two", description: "", sections: [] },
          index: 0,
        },
        { type: "moveSection", sectionId: "sec_welcome", toPageId: "pg_two", index: 0 },
      ]),
    ],
  ];
}

describe("versions", () => {
  it("saves the site as it is, with a name and a time, changing nothing", () => {
    const version = createVersion(bakerySite, versionMeta(1, "Before the launch"));
    expect(version).toStrictEqual({
      ok: true,
      value: {
        id: "ver_t1",
        name: "Before the launch",
        at: "2026-11-30T11:00:01.000Z",
        site: bakerySite,
      },
    });
    const unnamed = createVersion(bakerySite, versionMeta(2, " "));
    expect(unnamed).toMatchObject({ ok: false, error: { code: "invalid-transaction" } });
    expect(parseVersion(viaJson(versionOf(bakerySite)))).toMatchObject({ ok: true });
  });

  const pairs = (variants: [string, Site][]) =>
    variants.flatMap(([fromName, from]) =>
      variants
        .filter(([toName]) => toName !== fromName)
        .map(([toName, to]) => [fromName, toName, from, to] as const),
    );

  it.each([...pairs(bakeryVariants()), ...pairs(minimalVariants())])(
    "brings back a version exactly, and undo and redo are exact: from %s to %s",
    (_, __, from, to) => {
      const version = viaJson(versionOf(to));
      const restored = restoreVersion(from, version, testRegistry, stampOf(1));
      if (!restored.ok) throw new Error(restored.error.message);
      expect(restored.value.site).toStrictEqual(to);
      expect(restored.value.transaction).toMatchObject({
        kind: "restore",
        actor: "owner",
        label: "Brought back the version “Version 1”",
        versionId: "ver_t1",
      });
      const log = [viaJson(restored.value.transaction)];
      const undone = undo(restored.value.site, log, testRegistry, stampOf(2));
      if (!undone.ok) throw new Error(undone.error.message);
      expect(undone.value.site).toStrictEqual(from);
      log.push(viaJson(undone.value.transaction));
      const redone = redo(undone.value.site, log, testRegistry, stampOf(3));
      expect(redone.ok && redone.value.site).toStrictEqual(to);
    },
  );

  it("says there is nothing to bring back when the site is the version, and what to do", () => {
    const result = restoreVersion(
      bakerySite,
      versionOf(makeBakerySite()),
      testRegistry,
      stampOf(1),
    );
    expect(result).toMatchObject({ ok: false, error: { code: "no-change" } });
    if (!result.ok) {
      expect(plainSentenceProblems(result.error.message)).toEqual([]);
      expect(result.error.message).toBe(
        "Your site is already the same as the version “Version 1”, so nothing needed bringing back. Choose another version if you were looking for a different one.",
      );
    }
  });

  it("names what the builder gave wrongly in a version, and the person's own name by its field", () => {
    const time = createVersion(bakerySite, { ...versionMeta(1), at: "2026-02-30T10:00:00Z" });
    expect(time).toMatchObject({ ok: false, error: { code: "invalid-transaction" } });
    if (!time.ok) {
      expect(time.error.message).toBe(
        "This version couldn't be saved because the builder gave its time wrongly, not because of anything you did. Your site hasn't changed. Try again.",
      );
    }
    const name = createVersion(bakerySite, versionMeta(2, ""));
    expect(!name.ok && name.error.message).toBe("“Version name” is empty. Write something in it.");
  });

  it("refuses a version of another site, and one that no longer fits today's blocks, changing nothing", () => {
    const other = restoreVersion(bakerySite, versionOf(minimalSite), testRegistry, stampOf(1));
    expect(other).toMatchObject({ ok: false, error: { code: "version-unfit" } });
    if (!other.ok) expect(plainSentenceProblems(other.error.message)).toEqual([]);
    // Saved when a block had a layout it no longer has.
    const old = makeBakerySite();
    const section = old.pages[3]?.sections[0];
    if (section !== undefined) section.layout = "wide";
    const unfit = restoreVersion(bakerySite, versionOf(old), testRegistry, stampOf(2));
    expect(unfit).toMatchObject({
      ok: false,
      error: { code: "version-unfit", problems: [{ code: "unknown-layout" }] },
    });
    if (!unfit.ok) {
      expect(plainSentenceProblems(unfit.error.message)).toEqual([]);
      expect(unfit.error.message).toBe(
        "The version “Version 1” has something that needs fixing that your site today doesn't: a section in a layout the builder doesn't have any more. Your site hasn't changed. Choose another version.",
      );
    }
    const garbled = restoreVersion(bakerySite, { id: "ver_x" } as never, testRegistry, stampOf(3));
    expect(garbled).toMatchObject({ ok: false, error: { code: "version-unfit" } });
  });

  it("brings back a version onto a site with problems, and undo returns to it", () => {
    const broken = makeBakerySite();
    (broken.pages[0]?.sections[0]?.props as Record<string, unknown>).action = {
      label: "Old page",
      to: { kind: "page", pageId: "pg_gone" },
    };
    freezeDeep(broken);
    const restored = restoreVersion(broken, versionOf(bakerySite), testRegistry, stampOf(1));
    if (!restored.ok) throw new Error(restored.error.message);
    expect(restored.value.site).toStrictEqual(bakerySite);
    expect(restored.value.transaction.startedWithProblems).toBe(true);
    const undone = undo(
      restored.value.site,
      [restored.value.transaction],
      testRegistry,
      stampOf(2),
    );
    expect(undone.ok && undone.value.site).toStrictEqual(broken);
  });

  it("never throws, and changes nothing it is given", () => {
    const site = freezeDeep(makeBakerySite());
    const version = freezeDeep(versionOf(bakeryVariants()[5]?.[1] as Site));
    expect(restoreVersion(site, version, testRegistry, stampOf(1)).ok).toBe(true);
    const throwing = new Proxy(version, {
      get() {
        throw new Error("no");
      },
    });
    expect(() => restoreVersion(site, throwing, testRegistry, stampOf(2))).not.toThrow();
    expect(() => createVersion(site, throwing as never)).not.toThrow();
  });
});

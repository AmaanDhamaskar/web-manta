// Compile-time checks: the exported types are the ones inferred from the schemas,
// and one kind of id cannot stand in for another. `npm run typecheck` fails if
// any of these stops holding; the runtime assertions only keep Vitest counting them.

import { describe, expectTypeOf, it } from "vitest";
import type * as z from "zod";

import {
  assetIdSchema,
  assetSchema,
  brandSchema,
  briefSchema,
  imageSchema,
  linkSchema,
  pageIdSchema,
  pageSchema,
  pathSchema,
  richTextSchema,
  sectionIdSchema,
  sectionSchema,
  siteSchema,
  tweakSchema,
  unconfirmedFactSchema,
  type Asset,
  type AssetId,
  type Brand,
  type Brief,
  type Image,
  type Link,
  type Page,
  type PageId,
  type Path,
  type RichText,
  type Section,
  type SectionId,
  type Site,
  type Tweak,
  type UnconfirmedFact,
} from "./index";

describe("exported types", () => {
  it("are the types inferred from the schemas", () => {
    expectTypeOf<Site>().toEqualTypeOf<z.infer<typeof siteSchema>>();
    expectTypeOf<Brief>().toEqualTypeOf<z.infer<typeof briefSchema>>();
    expectTypeOf<Page>().toEqualTypeOf<z.infer<typeof pageSchema>>();
    expectTypeOf<Section>().toEqualTypeOf<z.infer<typeof sectionSchema>>();
    expectTypeOf<Brand>().toEqualTypeOf<z.infer<typeof brandSchema>>();
    expectTypeOf<Asset>().toEqualTypeOf<z.infer<typeof assetSchema>>();
    expectTypeOf<UnconfirmedFact>().toEqualTypeOf<z.infer<typeof unconfirmedFactSchema>>();
    expectTypeOf<Link>().toEqualTypeOf<z.infer<typeof linkSchema>>();
    expectTypeOf<Image>().toEqualTypeOf<z.infer<typeof imageSchema>>();
    expectTypeOf<RichText>().toEqualTypeOf<z.infer<typeof richTextSchema>>();
    expectTypeOf<Path>().toEqualTypeOf<z.infer<typeof pathSchema>>();
    expectTypeOf<Tweak>().toEqualTypeOf<z.infer<typeof tweakSchema>>();
    expectTypeOf<PageId>().toEqualTypeOf<z.infer<typeof pageIdSchema>>();
  });

  it("keep the shapes the document gives", () => {
    expectTypeOf<Site["pages"]>().toEqualTypeOf<Page[]>();
    expectTypeOf<Site["shared"]>().toEqualTypeOf<{ header: Section; footer: Section }>();
    expectTypeOf<Site["assets"]>().toEqualTypeOf<Record<AssetId, Asset>>();
    expectTypeOf<Section["props"]>().toBeUnknown();
    expectTypeOf<Section["hidden"]>().toEqualTypeOf<boolean | undefined>();
    expectTypeOf<Image["assetId"]>().toEqualTypeOf<AssetId | undefined>();
    expectTypeOf<Brand["space"]>().toEqualTypeOf<"tight" | "normal" | "airy">();
    expectTypeOf<Extract<Link["to"], { kind: "page" }>>().toEqualTypeOf<{
      kind: "page";
      pageId: PageId;
    }>();
  });

  it("brand ids, so one kind is not assignable to another or from plain text", () => {
    expectTypeOf<PageId>().toExtend<string>();
    expectTypeOf<PageId>().not.toExtend<SectionId>();
    expectTypeOf<SectionId>().not.toExtend<PageId>();
    expectTypeOf<string>().not.toExtend<PageId>();
    expectTypeOf<z.infer<typeof sectionIdSchema>>().not.toExtend<AssetId>();
    expectTypeOf<z.infer<typeof assetIdSchema>>().toEqualTypeOf<AssetId>();
    // Inside a link too: a section id cannot be a page link's target.
    expectTypeOf<{ kind: "page"; pageId: SectionId }>().not.toExtend<Link["to"]>();
  });
});

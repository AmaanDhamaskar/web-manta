// The address of one block sample on its own (/dev/blocks/sample?…): what the
// browser scan opens, one sample at one width with nothing else on the page, and
// what the gallery's "open on its own" links lead to. The query is read with Zod;
// anything it does not name is "not found", in words for the developer.

import { siteCatalogue } from "@builder/blocks/components";
import { findSample, sampleBrands } from "@builder/blocks/samples";
import * as z from "zod";

const brandIds = sampleBrands.map((entry) => entry.id) as [string, ...string[]];

/** The longest content a query may carry as text, in characters. */
export const contentLimit = 20_000;

/** One value of a query: a single string (a key given twice is refused). */
const one = z.string();

/** The query the sample page reads. */
export const sampleQuerySchema = z
  .strictObject({
    block: one.regex(/^[a-z0-9-]{1,40}$/u),
    layout: one.regex(/^[a-z0-9-]{1,40}$/u),
    /** A sample of the block's catalogue, by id: "full", "longest-wide", "example-a-bakery". */
    sample: one.regex(/^[a-z0-9-]{1,120}$/u).optional(),
    /** Or the content itself, as JSON: what the scan uses for contents of its own. */
    content: one.max(contentLimit).optional(),
    brand: z.enum(brandIds).default("standard"),
    mode: z.enum(["builder", "export"]).default("export"),
  })
  .refine((query) => (query.sample === undefined) !== (query.content === undefined), {
    message: "Give a sample or a content, not both.",
  });

export type SampleQuery = z.infer<typeof sampleQuerySchema>;

/** A sample the page can render: the block, the layout, the content, the brand and the markup. */
export interface ResolvedSample {
  readonly type: string;
  readonly layout: string;
  readonly props: unknown;
  readonly name: string;
  readonly brandId: string;
  readonly mode: "builder" | "export";
}

export type SampleResult =
  | { readonly ok: true; readonly sample: ResolvedSample }
  | { readonly ok: false; readonly reason: string };

const notFound = (reason: string): SampleResult => ({ ok: false, reason });

/**
 * The sample a query names, or why there is none. Never throws: the query comes
 * from the address bar.
 */
export function resolveSampleQuery(
  raw: Record<string, string | string[] | undefined>,
): SampleResult {
  const parsed = sampleQuerySchema.safeParse(raw);
  if (!parsed.success) {
    return notFound(
      `The address does not name a sample: ${parsed.error.issues
        .map((issue) => `${issue.path.join(".") || "query"}: ${issue.message}`)
        .join("; ")}.`,
    );
  }
  const query = parsed.data;
  const block = siteCatalogue.block(query.block);
  if (!block) return notFound(`There is no block "${query.block}".`);
  if (!block.definition.layouts.some((layout) => layout.id === query.layout)) {
    return notFound(`The block "${query.block}" has no layout "${query.layout}".`);
  }
  const base = { type: query.block, layout: query.layout, brandId: query.brand, mode: query.mode };
  if (query.sample !== undefined) {
    const sample = findSample(block, query.layout, query.sample);
    if (!sample) {
      return notFound(
        `The ${query.layout} layout of "${query.block}" has no sample "${query.sample}".`,
      );
    }
    return { ok: true, sample: { ...base, props: sample.props, name: sample.name } };
  }
  try {
    return {
      ok: true,
      sample: {
        ...base,
        props: JSON.parse(query.content ?? "") as unknown,
        name: "Content from the address",
      },
    };
  } catch {
    return notFound("The content in the address is not JSON.");
  }
}

/**
 * An address's query as the page is given it: a key given once is a string, a
 * key given more than once is the list of its values.
 */
export function queryRecord(search: URLSearchParams): Record<string, string | string[]> {
  const record: Record<string, string | string[]> = {};
  for (const key of new Set(search.keys())) {
    const values = search.getAll(key);
    record[key] = values.length === 1 ? (values[0] ?? "") : values;
  }
  return record;
}

/** The address of a sample on its own. */
export function sampleHref(query: {
  block: string;
  layout: string;
  sample: string;
  brand: string;
  mode: "builder" | "export";
}): string {
  const search = new URLSearchParams({
    block: query.block,
    layout: query.layout,
    sample: query.sample,
    brand: query.brand,
    mode: query.mode,
  });
  return `/dev/blocks/sample?${search.toString()}`;
}

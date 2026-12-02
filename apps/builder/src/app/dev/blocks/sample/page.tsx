import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { sampleBrand, sampleBrands } from "@builder/blocks/samples";

import { SampleFrame } from "../sample-frame";
import { resolveSampleQuery } from "../sample-query";
import { SiteSample } from "../site-sample";

export const metadata: Metadata = {
  title: "Block sample",
  robots: { index: false },
};

// A developer page (M2-T07): one block sample, alone, filling the page's width,
// in a frame the builder's styles cannot reach. What the browser scan opens (see
// apps/builder/e2e/block-scan.ts) and the gallery's "open on its own" links lead
// to. The address says which: /dev/blocks/sample?block=header&layout=simple&sample=full&brand=standard&mode=export.
// An address that names no sample answers 404, so a mistake in an address the
// scan opens is reported as one; ./not-found.tsx says what the mistake is.
export default async function BlockSamplePage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const result = resolveSampleQuery(await searchParams);
  // Thrown before anything is streamed (no loading.tsx or Suspense above it), so
  // the response's status is 404, not a 200 with a not-found page in it.
  if (!result.ok) notFound();
  const { sample } = result;
  const brand = (sampleBrand(sample.brandId) ?? sampleBrands[0])?.brand;
  return (
    <main>
      <h1 className="sr-only">
        Block sample: {sample.type}, {sample.layout}, {sample.name}
      </h1>
      <SampleFrame
        type={sample.type}
        layout={sample.layout}
        props={sample.props}
        brandId={sample.brandId}
        mode={sample.mode}
        width="fill"
        title={`${sample.type}, ${sample.layout}: ${sample.name}`}
      />
      {sample.mode === "export" && brand ? (
        // The same sample rendered on the server, hidden: the browser scan checks the
        // frame's markup, drawn in the browser, against it (the header's fold class).
        // Not a <template>: its content would not hydrate.
        <div hidden data-server-markup="">
          <SiteSample
            type={sample.type}
            layout={sample.layout}
            props={sample.props}
            brand={brand}
            mode="export"
          />
        </div>
      ) : null}
    </main>
  );
}

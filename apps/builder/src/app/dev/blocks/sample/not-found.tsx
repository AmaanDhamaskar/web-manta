"use client";

import { useSearchParams } from "next/navigation";

import { queryRecord, resolveSampleQuery } from "../sample-query";

// What /dev/blocks/sample shows when its address names no sample (the page calls
// `notFound()`, and the response is a 404). A not-found page is given no props,
// so it reads the address's query itself and asks the same question the page
// did, to say what is wrong with it.
export default function SampleNotFound() {
  const result = resolveSampleQuery(queryRecord(useSearchParams()));
  return (
    <main className="mx-auto flex max-w-2xl flex-col gap-2 px-4 py-10">
      <h1 className="text-large font-semibold text-fg-strong">Sample not found</h1>
      <p className="text-body text-fg">
        {result.ok ? "The address does not name a sample." : result.reason}
      </p>
    </main>
  );
}

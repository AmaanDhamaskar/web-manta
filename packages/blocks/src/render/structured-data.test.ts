import { createRegistry, field, type Page } from "@builder/site-model";
import { makeBakerySite } from "@builder/site-model/fixtures";
import { describe, expect, it } from "vitest";
import * as z from "zod";

import { defineBlock } from "../contract/define-block";
import type { StructuredData } from "../contract/types";
import { structuredDataFor } from "./structured-data";

// What a block author's hook may get wrong (more of the hook's tests are in
// stylesheet.test.ts): each section's question picks what the hook returns.
describe("the structured-data hook, given a wrong answer", () => {
  const schema = z.strictObject({
    question: field(z.string().min(1).max(80), { label: "Question", help: "What people ask." }),
  });
  const answers: Record<string, () => unknown> = {
    fine: () => ({ "@type": "Question", name: "Fine" }),
    // What an async hook returns.
    promise: () => Promise.resolve({ "@type": "Question", name: "Late" }),
    thenable: () => ({ then: () => undefined, name: "Not yet" }),
    "array by toJSON": () => ({ toJSON: () => [{ "@type": "Question" }] }),
    "text by toJSON": () => ({ toJSON: () => "Question" }),
    "object by toJSON": () => ({ toJSON: () => ({ "@type": "Question", name: "Turned" }) }),
    array: () => [{ "@type": "Question" }],
    date: () => new Date(0),
  };
  const block = defineBlock({
    type: "test-answers",
    label: "Questions",
    description: "A toy block whose structured data is chosen by its question.",
    placement: "page",
    layouts: [{ id: "only", label: "Only", schema }],
    defaults: { only: { question: "fine" } },
    // Each answer is one a hook's type would refuse; the test hands them in on purpose.
    structuredData: ({ props }) => answers[props.question]?.() as StructuredData,
  });
  const registry = createRegistry({ blocks: [block], fonts: [] });
  const site = makeBakerySite();
  const pageAsking = (...questions: string[]): Page => ({
    ...(site.pages[0] as Page),
    sections: questions.map((question, index) => ({
      id: `sec_q${index}` as never,
      block: "test-answers",
      layout: "only",
      props: { question },
    })),
  });

  it("leaves out an async hook's promise, which would be written as {}", () => {
    expect(JSON.stringify(Promise.resolve({}))).toBe("{}");
    expect(structuredDataFor(site, pageAsking("promise", "thenable", "fine"), registry)).toEqual([
      { "@type": "Question", name: "Fine" },
    ]);
  });

  it("leaves out a result whose JSON is not one object: a toJSON that returns an array or text, a date, an array", () => {
    expect(
      structuredDataFor(
        site,
        pageAsking("array by toJSON", "text by toJSON", "date", "array", "object by toJSON"),
        registry,
      ),
    ).toEqual([{ "@type": "Question", name: "Turned" }]);
  });
});

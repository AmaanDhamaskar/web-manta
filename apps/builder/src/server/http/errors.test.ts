// @vitest-environment node
import type { InvariantProblem, StoreError, TransactionError } from "@builder/site-model";
import { describe, expect, it } from "vitest";

import { plainProblems } from "../store/test-support";
import { fromStoreError, listCut, statusOf } from "./errors";
import { routeMessages } from "./messages";

const problem = (index: number): InvariantProblem =>
  ({
    code: "broken-link",
    message: `Problem ${index}.`,
    places: [],
    kind: "site",
  }) as unknown as InvariantProblem;

describe("one error shape", () => {
  it("never sends a store error's detail", () => {
    const error: StoreError = {
      code: "storage-failed",
      message: "Try again.",
      detail: "commit: EACCES",
    };
    expect(fromStoreError(error)).toEqual({ code: "storage-failed", message: "Try again." });
  });

  it("passes a refusal on with its code and operation, its lists cut to 20 with a count of the rest", () => {
    const opProblems = Array.from({ length: 25 }, (_, index) => ({
      code: "not-allowed" as const,
      path: ["ops", index],
      message: `Op problem ${index}.`,
    }));
    const transaction: TransactionError = {
      code: "op-refused",
      message: "Nothing was changed.",
      failed: {
        index: 2,
        does: "removing a page",
        error: {
          code: "unknown-node",
          message: "That page isn't in your site.",
          path: ["pageId"],
          problems: opProblems,
          node: { kind: "page", id: "pg_gone" },
        },
      },
      problems: Array.from({ length: 23 }, (_, index) => problem(index)),
      input: opProblems,
    };
    const sent = fromStoreError({
      code: "refused",
      message: transaction.message,
      transaction,
      detail: "never sent",
    });
    expect(listCut).toBe(20);
    expect(sent.code).toBe("refused");
    expect(sent.message).toBe("Nothing was changed.");
    expect(sent.refusal?.code).toBe("op-refused");
    expect(sent.refusal?.failed).toMatchObject({
      index: 2,
      does: "removing a page",
      error: { code: "unknown-node", path: ["pageId"], moreProblems: 5, node: { id: "pg_gone" } },
    });
    expect(sent.refusal?.failed?.error.problems).toHaveLength(20);
    expect(sent.refusal?.problems).toHaveLength(20);
    expect(sent.refusal?.moreProblems).toBe(3);
    expect(sent.refusal?.input).toHaveLength(20);
    expect(sent.refusal?.moreInput).toBe(5);
    expect(JSON.stringify(sent)).not.toContain("never sent");
  });

  it("has a status for every code, client errors 4xx and the builder's own 5xx", () => {
    const serverSide = new Set(["fault", "storage-failed"]);
    for (const [code, status] of Object.entries(statusOf)) {
      if (serverSide.has(code)) expect(status, code).toBeGreaterThanOrEqual(500);
      else expect(status, code).toBeLessThan(500);
    }
  });

  it("writes the route's own messages for the person", () => {
    for (const message of Object.values(routeMessages)) {
      expect(plainProblems(message), message).toEqual([]);
    }
  });
});

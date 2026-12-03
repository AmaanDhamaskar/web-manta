// lint-as: apps/builder/e2e/fixture.spec.ts
// expect: none
import { expect, test, type Page } from "./test";

export type P = Page;

test("x", () => {
  expect(1).toBe(1);
});

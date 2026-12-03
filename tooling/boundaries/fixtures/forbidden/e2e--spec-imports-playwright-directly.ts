// lint-as: apps/builder/e2e/fixture.spec.ts
// expect: boundaries/restricted-modules:forbidden
import { expect, test } from "@playwright/test";

test("x", () => {
  expect(1).toBe(1);
});

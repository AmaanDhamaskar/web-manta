// lint-as: apps/builder/e2e/helpers.ts
// expect: boundaries/restricted-modules:forbidden
import { test } from "@playwright/test";

export const step = test.step;

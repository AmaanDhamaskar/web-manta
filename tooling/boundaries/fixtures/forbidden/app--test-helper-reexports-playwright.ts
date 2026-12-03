// lint-as: apps/builder/src/testing/pw.ts
// expect: boundaries/restricted-modules:forbidden
// A spec importing this through "@/testing/pw" or "../src/testing/pw" would run
// without the console and page error check of e2e/test.ts.
export { expect, test } from "@playwright/test";

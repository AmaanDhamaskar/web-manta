// lint-as: apps/builder/src/app/home.test.ts
// expect: boundaries/restricted-modules:forbidden
// @playwright/test is in the app's devDependencies, but no test allowance covers it.
import "@playwright/test";

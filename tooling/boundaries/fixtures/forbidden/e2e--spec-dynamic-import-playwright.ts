// lint-as: apps/builder/e2e/fixture.spec.ts
// expect: boundaries/restricted-modules:forbidden
export const load = () => import("@playwright/test");

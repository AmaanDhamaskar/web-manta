// lint-as: packages/harness/src/fixture.ts
// expect: boundaries/restricted-modules:forbidden
export const load = () => import("next/headers");

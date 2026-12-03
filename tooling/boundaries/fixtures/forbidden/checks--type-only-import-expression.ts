// lint-as: packages/checks/src/fixture.ts
// expect: boundaries/restricted-modules:forbidden
export type Server = typeof import("next/server");

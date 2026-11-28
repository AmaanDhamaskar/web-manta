// lint-as: packages/site-model/src/fixture.ts
// expect: boundaries/restricted-modules:forbidden
export const load = () => import(`react`);

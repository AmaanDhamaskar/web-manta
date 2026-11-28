// lint-as: packages/blocks/src/testing/render.ts
// expect: boundaries/restricted-modules:forbidden
// react is in blocks' devDependencies, but a .ts helper stays React-free: React-free tests import it.
import "react";

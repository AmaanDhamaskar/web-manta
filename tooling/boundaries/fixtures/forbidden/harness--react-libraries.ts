// lint-as: packages/harness/src/run.ts
// expect: boundaries/restricted-modules:forbidden boundaries/restricted-modules:forbidden boundaries/restricted-modules:forbidden boundaries/restricted-modules:forbidden boundaries/restricted-modules:forbidden
import "motion/react";
import "@tanstack/react-query";
import "@radix-ui/react-dialog";
import "@react-aria/button";
import type { ReactNode } from "@types/react";

export type Node = ReactNode;

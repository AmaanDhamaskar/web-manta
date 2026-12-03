// lint-as: apps/builder/src/lib/screenshot.ts
// expect: boundaries/restricted-modules:forbidden
import { chromium } from "playwright";

export const browser = chromium;

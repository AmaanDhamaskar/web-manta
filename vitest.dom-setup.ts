// Setup for every Vitest project that runs in a DOM (jsdom): the builder app and
// packages/blocks. Adds the DOM matchers (toBeInTheDocument, toHaveTextContent, …)
// to expect, and unmounts what each test rendered: Testing Library cleans up on
// its own only when test globals are on, and this repository keeps them off.
//
// The tsconfig of each project that uses it includes this file, so the matcher
// types are known to its tests.
import "@testing-library/jest-dom/vitest";

import { cleanup } from "@testing-library/react";
import { afterEach } from "vitest";

afterEach(() => {
  cleanup();
});

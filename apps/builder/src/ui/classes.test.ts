import { describe, expect, it } from "vitest";

import { cx, focusRing } from "./classes";

describe("cx", () => {
  it("joins class names and skips the empty ones", () => {
    expect(cx("a", false, undefined, null, "", "b")).toBe("a b");
  });
});

describe("focusRing", () => {
  it("shows only for keyboard focus, in the focus token", () => {
    expect(focusRing).toContain("focus-visible:outline-focus");
    expect(focusRing).not.toMatch(/(?:^|\s)focus:/u);
  });
});

import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { Badge } from "./Badge";

describe("Badge", () => {
  it("shows its words in the neutral tone unless given a status", () => {
    render(<Badge>Draft</Badge>);
    expect(screen.getByText("Draft").closest("[data-tone]")).toHaveAttribute(
      "data-tone",
      "neutral",
    );
  });

  it.each(["success", "warning", "danger"] as const)("takes the %s status tone", (tone) => {
    render(<Badge tone={tone}>Ready</Badge>);
    const badge = screen.getByText("Ready").closest("[data-tone]");
    expect(badge).toHaveAttribute("data-tone", tone);
    expect(badge?.className).toContain(`bg-${tone}-soft`);
    expect(badge?.className).toContain(`text-${tone}-text`);
  });

  it("is not interactive", () => {
    render(<Badge tone="success">Ready</Badge>);
    expect(screen.queryByRole("button")).toBeNull();
  });
});

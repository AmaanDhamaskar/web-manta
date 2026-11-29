import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { Progress } from "./Progress";

describe("Progress", () => {
  it("says what the work is doing in a polite live region, with no spinner", () => {
    render(<Progress label="Reading your brief" />);
    const status = screen.getByRole("status");
    expect(status).toHaveTextContent("Reading your brief");
    expect(status.querySelector("svg")).toBeNull();
    expect(screen.queryByRole("progressbar")).toBeNull();
  });

  it("changes its words as the work changes, keeping the old words only for their fade", () => {
    const { rerender } = render(<Progress label="Reading your brief" />);
    const first = screen.getByText("Reading your brief");
    expect(first.className).not.toContain("animate");

    rerender(<Progress label="Writing your About page" />);
    const status = screen.getByRole("status");
    const current = screen.getByText("Writing your About page");
    expect(current).not.toHaveAttribute("aria-hidden");
    expect(current.className).toContain("motion-reduce:animate-fade-in");
    const previous = screen.getByText("Reading your brief");
    expect(previous).toHaveAttribute("aria-hidden", "true");
    expect(previous.className).toContain("animate-fade-out");
    expect(status).toContainElement(current);
  });

  it("adds a line for how far along, named by the words", () => {
    render(<Progress label="Building your pages" value={40} />);
    const bar = screen.getByRole("progressbar", { name: "Building your pages" });
    expect(bar).toHaveAttribute("aria-valuenow", "40");
  });
});

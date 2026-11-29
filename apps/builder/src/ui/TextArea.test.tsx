import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";

import { TextArea } from "./TextArea";

describe("TextArea", () => {
  it("is a text area of several lines, tied to its label and help", async () => {
    const user = userEvent.setup();
    render(
      <TextArea
        label="Describe your business"
        help="A few sentences is plenty."
        placeholder="A family café by the harbour"
      />,
    );
    const area = screen.getByRole("textbox", { name: "Describe your business" });
    expect(area.tagName).toBe("TEXTAREA");
    expect(area).toHaveAttribute("rows", "3");
    expect(area).toHaveAccessibleDescription("A few sentences is plenty.");
    expect(area).toHaveAttribute("placeholder", "A family café by the harbour");

    await user.click(area);
    await user.keyboard("We bake bread.{Enter}And cakes.");
    expect(area).toHaveValue("We bake bread.\nAnd cakes.");
  });

  it("marks itself invalid and ties the error to it", () => {
    render(<TextArea label="What should change?" error="Tell the AI what to change." />);
    const area = screen.getByRole("textbox", { name: "What should change?" });
    expect(area).toHaveAttribute("aria-invalid", "true");
    expect(area).toHaveAccessibleDescription("Tell the AI what to change.");
    expect(
      screen.getByText("Tell the AI what to change.").closest("[aria-live='polite']"),
    ).not.toBeNull();
  });
});

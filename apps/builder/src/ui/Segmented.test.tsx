import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { Monitor, Smartphone } from "lucide-react";
import { describe, expect, it, vi } from "vitest";

import { Segmented } from "./Segmented";

const sizes = [
  { value: "desktop", label: "Desktop", icon: Monitor },
  { value: "mobile", label: "Mobile", icon: Smartphone },
] as const;

describe("Segmented", () => {
  it("is a named group of choices with the first chosen unless told otherwise", () => {
    render(<Segmented label="Preview size" options={sizes} />);
    expect(screen.getByRole("radiogroup", { name: "Preview size" })).toBeInTheDocument();
    expect(screen.getByRole("radio", { name: "Desktop" })).toHaveAttribute("aria-checked", "true");
    expect(screen.getByRole("radio", { name: "Mobile" })).toHaveAttribute("aria-checked", "false");
  });

  it("moves the choice with the arrow keys and with a click", async () => {
    const user = userEvent.setup();
    const onValueChange = vi.fn();
    render(
      <Segmented
        label="Font style"
        defaultValue="modern"
        onValueChange={onValueChange}
        options={[
          { value: "classic", label: "Classic" },
          { value: "modern", label: "Modern" },
          { value: "friendly", label: "Friendly" },
        ]}
      />,
    );

    await user.tab();
    expect(screen.getByRole("radio", { name: "Modern" })).toHaveFocus();
    await user.keyboard("{ArrowRight}");
    expect(screen.getByRole("radio", { name: "Friendly" })).toHaveAttribute("aria-checked", "true");
    expect(onValueChange).toHaveBeenLastCalledWith("friendly");

    await user.click(screen.getByRole("radio", { name: "Classic" }));
    expect(screen.getByRole("radio", { name: "Classic" })).toHaveAttribute("aria-checked", "true");
    expect(screen.getByRole("radio", { name: "Friendly" })).toHaveAttribute(
      "aria-checked",
      "false",
    );
    expect(onValueChange).toHaveBeenLastCalledWith("classic");
  });

  it("follows the value it is given", () => {
    const { rerender } = render(<Segmented label="Preview size" options={sizes} value="mobile" />);
    expect(screen.getByRole("radio", { name: "Mobile" })).toHaveAttribute("aria-checked", "true");
    rerender(<Segmented label="Preview size" options={sizes} value="desktop" />);
    expect(screen.getByRole("radio", { name: "Desktop" })).toHaveAttribute("aria-checked", "true");
  });

  it("has one thumb, hidden from assistive technology", () => {
    render(<Segmented label="Preview size" options={sizes} />);
    const group = screen.getByRole("radiogroup", { name: "Preview size" });
    const thumbs = group.querySelectorAll("[data-thumb-part]");
    expect(thumbs).toHaveLength(1);
    expect(thumbs[0]).toHaveAttribute("aria-hidden", "true");
  });
});

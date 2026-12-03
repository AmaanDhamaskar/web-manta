import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { Redo2, Undo2 } from "lucide-react";
import { describe, expect, it, vi } from "vitest";

import { IconButton } from "./IconButton";

describe("IconButton", () => {
  it("is named by its label, shows the label on focus and runs its action", async () => {
    const user = userEvent.setup();
    const onClick = vi.fn();
    render(<IconButton label="Undo" icon={Undo2} onClick={onClick} />);

    const button = screen.getByRole("button", { name: "Undo" });
    expect(button.querySelector("svg")).toHaveAttribute("aria-hidden", "true");
    expect(screen.queryByText("Undo")).toBeNull();

    await user.tab();
    expect(button).toHaveFocus();
    expect(await screen.findByText("Undo")).toBeVisible();

    await user.keyboard("{Enter}");
    expect(onClick).toHaveBeenCalledTimes(1);
  });

  it("shows the label when the pointer rests on it", async () => {
    const user = userEvent.setup();
    render(<IconButton label="More options" icon={Undo2} />);
    await user.hover(screen.getByRole("button", { name: "More options" }));
    expect(await screen.findByText("More options")).toBeVisible();
    await user.unhover(screen.getByRole("button", { name: "More options" }));
    await waitFor(() => expect(screen.queryByText("More options")).toBeNull());
  });

  it("turned off with a reason stays focusable, does nothing and says why", async () => {
    const user = userEvent.setup();
    const onClick = vi.fn();
    render(
      <IconButton
        label="Redo"
        icon={Redo2}
        disabledReason="Nothing to redo yet."
        onClick={onClick}
      />,
    );
    const button = screen.getByRole("button", { name: "Redo" });
    expect(button).toHaveAttribute("aria-disabled", "true");
    expect(button).not.toHaveAttribute("disabled");
    expect(button).toHaveAccessibleDescription("Nothing to redo yet.");

    await user.tab();
    expect(button).toHaveFocus();
    expect(await screen.findByText("Redo")).toBeVisible();
    const reasons = screen.getAllByText("Nothing to redo yet.");
    expect(reasons.filter((element) => !element.closest("[hidden]"))).toHaveLength(1);

    await user.keyboard("{Enter}");
    await user.click(button);
    expect(onClick).not.toHaveBeenCalled();
  });

  it("cannot be used without a label", () => {
    // @ts-expect-error -- an icon alone is not a label, so the props type requires one
    const element = <IconButton icon={Undo2} />;
    expect(element).toBeTruthy();
  });
});

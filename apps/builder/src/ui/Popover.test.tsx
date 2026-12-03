import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { Info } from "lucide-react";
import { renderToString } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { Button } from "./Button";
import { Field } from "./Field";
import { IconButton } from "./IconButton";
import { Popover } from "./Popover";

function linkPopover() {
  render(
    <>
      <p>Outside</p>
      <Popover
        trigger={<Button>Change link</Button>}
        title="Link"
        description="Where people go when they press the button."
      >
        <Field label="Goes to" defaultValue="Find us" />
      </Popover>
    </>,
  );
  return screen.getByRole("button", { name: "Change link" });
}

describe("Popover", () => {
  it("opens from its trigger, named by its title, with focus on its first control", async () => {
    const user = userEvent.setup();
    const trigger = linkPopover();
    expect(trigger).toHaveAttribute("aria-haspopup", "dialog");
    await user.click(trigger);
    const popup = await screen.findByRole("dialog", { name: "Link" });
    expect(popup).toHaveAccessibleDescription("Where people go when they press the button.");
    await waitFor(() => expect(screen.getByRole("textbox", { name: "Goes to" })).toHaveFocus());
  });

  it("closes on Escape and returns focus to the trigger", async () => {
    const user = userEvent.setup();
    const trigger = linkPopover();
    await user.click(trigger);
    await screen.findByRole("dialog");
    await waitFor(() => expect(screen.getByRole("textbox")).toHaveFocus());
    await user.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(trigger).toHaveFocus();
  });

  it("closes on a press outside it", async () => {
    const user = userEvent.setup();
    const trigger = linkPopover();
    await user.click(trigger);
    await screen.findByRole("dialog");
    await user.click(screen.getByText("Outside"));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    // Where focus goes then is checked in a real browser (e2e/ui.spec.ts): jsdom does not move it.
  });

  it("names its trigger and says it opens a popup in the server-rendered HTML", () => {
    const container = document.createElement("div");
    container.innerHTML = renderToString(
      <Popover
        trigger={<IconButton label="What is a picture description?" icon={Info} />}
        title="Picture descriptions"
      >
        <p>Read aloud.</p>
      </Popover>,
    );
    const trigger = container.querySelector("button");
    expect(trigger).toHaveAttribute("aria-label", "What is a picture description?");
    expect(trigger).toHaveAttribute("aria-haspopup", "dialog");
    expect(trigger).toHaveAttribute("aria-expanded", "false");
  });
});

import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";

import { Tooltip } from "./Tooltip";

describe("Tooltip", () => {
  it("works on its own: opens on focus and closes with Escape", async () => {
    const user = userEvent.setup();
    render(
      <Tooltip content="Looks for missing picture descriptions.">
        <button type="button">Check my site</button>
      </Tooltip>,
    );
    expect(screen.queryByText("Looks for missing picture descriptions.")).toBeNull();

    await user.tab();
    expect(screen.getByRole("button", { name: "Check my site" })).toHaveFocus();
    expect(await screen.findByText("Looks for missing picture descriptions.")).toBeVisible();

    await user.keyboard("{Escape}");
    await waitFor(() =>
      expect(screen.queryByText("Looks for missing picture descriptions.")).toBeNull(),
    );
  });

  it("opens when the pointer rests on the element", async () => {
    const user = userEvent.setup();
    render(
      <Tooltip content="Shown in your site’s menu." delay={0}>
        <button type="button">Page name</button>
      </Tooltip>,
    );
    await user.hover(screen.getByRole("button", { name: "Page name" }));
    expect(await screen.findByText("Shown in your site’s menu.")).toBeVisible();
  });
});

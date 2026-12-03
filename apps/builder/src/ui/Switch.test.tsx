import { render, screen } from "@testing-library/react";
import { renderToString } from "react-dom/server";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";

import { Switch } from "./Switch";

describe("Switch", () => {
  it("is a switch named by its words, flipped by Space and by clicking the words", async () => {
    const user = userEvent.setup();
    const onCheckedChange = vi.fn();
    render(<Switch label="Show opening hours" onCheckedChange={onCheckedChange} />);
    const control = screen.getByRole("switch", { name: "Show opening hours" });
    expect(control).toHaveAttribute("aria-checked", "false");

    await user.tab();
    expect(control).toHaveFocus();
    await user.keyboard(" ");
    expect(control).toHaveAttribute("aria-checked", "true");
    expect(onCheckedChange).toHaveBeenLastCalledWith(true);

    await user.click(screen.getByText("Show opening hours"));
    expect(control).toHaveAttribute("aria-checked", "false");
    expect(onCheckedChange).toHaveBeenLastCalledWith(false);
  });

  it("starts on when asked, and can be turned off", () => {
    render(
      <>
        <Switch label="Show a map" defaultChecked />
        <Switch label="Show prices" disabled />
      </>,
    );
    expect(screen.getByRole("switch", { name: "Show a map" })).toHaveAttribute(
      "aria-checked",
      "true",
    );
    expect(screen.getByRole("switch", { name: "Show prices" })).toHaveAttribute(
      "aria-disabled",
      "true",
    );
  });

  it("is named by its label in the server-rendered HTML, before any script runs", () => {
    const html = renderToString(<Switch label="Show opening hours" />);
    const container = document.createElement("div");
    container.innerHTML = html;
    const control = container.querySelector("[role='switch']");
    const labelId = control?.getAttribute("aria-labelledby");
    expect(labelId).toBeTruthy();
    expect(container.querySelector(`[id="${labelId}"]`)).toHaveTextContent("Show opening hours");
  });

  it("keeps one label, and the same name, after hydration", () => {
    render(<Switch label="Show opening hours" />);
    const control = screen.getByRole("switch", { name: "Show opening hours" });
    const ids = control.getAttribute("aria-labelledby")?.split(" ") ?? [];
    expect(ids).toHaveLength(1);
    expect(document.getElementById(ids[0] ?? "")).toHaveTextContent("Show opening hours");
  });
});

import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { Plus } from "lucide-react";
import { renderToString } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

import { IconButton } from "./IconButton";
import { Panel } from "./Panel";

/** Parses server-rendered HTML into a detached element, as a browser would before any script runs. */
function serverMarkup(html: string): HTMLElement {
  const container = document.createElement("div");
  container.innerHTML = html;
  return container;
}

describe("Panel", () => {
  it("shows its title as a heading at the level asked, its body and a tool beside the title", async () => {
    const user = userEvent.setup();
    const onAdd = vi.fn();
    render(
      <Panel
        title="Before you publish"
        headingLevel={2}
        actions={<IconButton label="Add a step" icon={Plus} onClick={onAdd} />}
      >
        <p>Add your opening hours</p>
      </Panel>,
    );
    expect(
      screen.getByRole("heading", { level: 2, name: "Before you publish" }),
    ).toBeInTheDocument();
    expect(screen.getByText("Add your opening hours")).toBeVisible();
    // Not foldable: no control for it
    expect(screen.queryByRole("button", { name: "Before you publish" })).toBeNull();
    await user.click(screen.getByRole("button", { name: "Add a step" }));
    expect(onAdd).toHaveBeenCalledTimes(1);
  });

  it("folds away from its title, by pointer and by keyboard, saying whether it is open", async () => {
    const user = userEvent.setup();
    const onOpenChange = vi.fn();
    render(
      <Panel title="Layout" collapsible onOpenChange={onOpenChange}>
        <p>Pictures beside the words</p>
      </Panel>,
    );
    const heading = screen.getByRole("heading", { level: 3 });
    const control = screen.getByRole("button", { name: "Layout" });
    expect(heading).toContainElement(control);
    expect(control).toHaveAttribute("aria-expanded", "true");
    const body = document.getElementById(control.getAttribute("aria-controls") ?? "");
    expect(body).toHaveTextContent("Pictures beside the words");
    expect(body).toBeVisible();

    await user.click(control);
    expect(control).toHaveAttribute("aria-expanded", "false");
    expect(onOpenChange).toHaveBeenLastCalledWith(false);
    // Folded, the body stays in the page (hidden), so the control still points at it.
    expect(body).toBeInTheDocument();
    expect(body).not.toBeVisible();

    control.focus();
    await user.keyboard("{Enter}");
    expect(control).toHaveAttribute("aria-expanded", "true");
    await user.keyboard(" ");
    expect(control).toHaveAttribute("aria-expanded", "false");
  });

  it("starts folded when asked", () => {
    render(
      <Panel title="More options" collapsible defaultOpen={false}>
        <p>Show a button under the words</p>
      </Panel>,
    );
    expect(screen.getByRole("button", { name: "More options" })).toHaveAttribute(
      "aria-expanded",
      "false",
    );
    expect(screen.getByText("Show a button under the words")).not.toBeVisible();
  });

  it("names its fold control and says whether it is open in the server-rendered HTML", () => {
    const markup = serverMarkup(
      renderToString(
        <>
          <Panel title="Layout" collapsible>
            <p>Open body</p>
          </Panel>
          <Panel title="More options" collapsible defaultOpen={false}>
            <p>Folded body</p>
          </Panel>
        </>,
      ),
    );
    const [open, folded] = Array.from(markup.querySelectorAll("button"));
    expect(open).toHaveTextContent("Layout");
    expect(open).toHaveAttribute("aria-expanded", "true");
    expect(folded).toHaveTextContent("More options");
    expect(folded).toHaveAttribute("aria-expanded", "false");
    // The chevron is decoration, hidden from screen readers.
    expect(open?.querySelector("svg")).toHaveAttribute("aria-hidden", "true");
  });

  it("turns its chevron only when motion is allowed to move, and eases its height only then", () => {
    render(
      <Panel title="Layout" collapsible>
        <p>Body</p>
      </Panel>,
    );
    const control = screen.getByRole("button", { name: "Layout" });
    expect(control.querySelector("svg")?.getAttribute("class")).toContain(
      "motion-reduce:transition-none",
    );
    const body = document.getElementById(control.getAttribute("aria-controls") ?? "");
    expect(body?.className).toContain("motion-safe:transition-[height]");
    expect(body?.className).not.toMatch(/(?:^|\s)transition-\[height\]/u);
  });
});

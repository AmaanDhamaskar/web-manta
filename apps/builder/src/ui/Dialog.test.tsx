import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { Trash2 } from "lucide-react";
import { renderToString } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

import { Button } from "./Button";
import { Dialog } from "./Dialog";
import { Field } from "./Field";
import { IconButton } from "./IconButton";

function serverMarkup(html: string): HTMLElement {
  const container = document.createElement("div");
  container.innerHTML = html;
  return container;
}

function renameDialog(onAction = vi.fn()) {
  render(
    <Dialog
      title="Change page name"
      description="The new name shows in your site’s menu."
      trigger={<Button>Change page name</Button>}
      primaryAction={{ label: "Save name", onAction }}
    >
      <Field label="Name in the menu" defaultValue="About us" />
    </Dialog>,
  );
  return onAction;
}

describe("Dialog", () => {
  it("opens from its trigger, named by its title and described by its description, with focus inside", async () => {
    const user = userEvent.setup();
    renameDialog();
    const trigger = screen.getByRole("button", { name: "Change page name" });
    expect(trigger).toHaveAttribute("aria-haspopup", "dialog");
    await user.click(trigger);

    const dialog = await screen.findByRole("dialog", { name: "Change page name" });
    expect(dialog).toHaveAccessibleDescription("The new name shows in your site’s menu.");
    await waitFor(() =>
      expect(screen.getByRole("textbox", { name: "Name in the menu" })).toHaveFocus(),
    );
    expect(dialog).toHaveAttribute("data-variant", "standard");
    // The close control has a plain name; the cancel button says what it does.
    expect(screen.getByRole("button", { name: "Close" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Cancel" })).toBeInTheDocument();
  });

  it("closes on Escape and returns focus to the trigger", async () => {
    const user = userEvent.setup();
    renameDialog();
    const trigger = screen.getByRole("button", { name: "Change page name" });
    await user.click(trigger);
    await screen.findByRole("dialog");
    await waitFor(() => expect(screen.getByRole("textbox")).toHaveFocus());
    await user.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(trigger).toHaveFocus();
  });

  it("runs its main action and closes", async () => {
    const user = userEvent.setup();
    const onAction = renameDialog();
    await user.click(screen.getByRole("button", { name: "Change page name" }));
    await user.click(await screen.findByRole("button", { name: "Save name" }));
    expect(onAction).toHaveBeenCalledTimes(1);
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  });

  it("closes from the close control and from Cancel without acting", async () => {
    const user = userEvent.setup();
    const onAction = renameDialog();
    const trigger = screen.getByRole("button", { name: "Change page name" });
    for (const name of ["Close", "Cancel"]) {
      await user.click(trigger);
      await user.click(await screen.findByRole("button", { name }));
      await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    }
    expect(onAction).not.toHaveBeenCalled();
  });

  it("without a main action, closes with a single Done button", async () => {
    const user = userEvent.setup();
    render(
      <Dialog title="Picture descriptions" trigger={<Button>About pictures</Button>}>
        <p>Read aloud to people who can’t see the picture.</p>
      </Dialog>,
    );
    await user.click(screen.getByRole("button", { name: "About pictures" }));
    await screen.findByRole("dialog", { name: "Picture descriptions" });
    expect(screen.getByRole("button", { name: "Done" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Cancel" })).toBeNull();
  });

  it("opens from an icon button and returns focus to it", async () => {
    const user = userEvent.setup();
    render(
      <Dialog title="Rename page" trigger={<IconButton label="Rename page" icon={Trash2} />}>
        <p>Body</p>
      </Dialog>,
    );
    const trigger = screen.getByRole("button", { name: "Rename page" });
    await user.click(trigger);
    await screen.findByRole("dialog", { name: "Rename page" });
    await user.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(trigger).toHaveFocus();
  });

  it("can be opened and closed by its caller, with no trigger", async () => {
    const onOpenChange = vi.fn();
    const { rerender } = render(
      <Dialog title="Change page name" open={false} onOpenChange={onOpenChange} />,
    );
    expect(screen.queryByRole("dialog")).toBeNull();
    rerender(<Dialog title="Change page name" open onOpenChange={onOpenChange} />);
    expect(await screen.findByRole("dialog", { name: "Change page name" })).toBeInTheDocument();
    await userEvent.setup().keyboard("{Escape}");
    expect(onOpenChange).toHaveBeenLastCalledWith(false);
  });

  describe("confirming a destructive choice", () => {
    function deleteDialog(onAction = vi.fn()) {
      render(
        <>
          <p>Outside the dialog</p>
          <Dialog
            variant="confirm"
            title="Delete the About us page?"
            description="You can bring it back with Undo."
            trigger={<Button variant="danger">Delete the About us page</Button>}
            cancelLabel="Keep the page"
            primaryAction={{ label: "Delete page", onAction }}
          />
        </>,
      );
      return onAction;
    }

    it("is an alert dialog whose main action is the danger button and says what will happen", async () => {
      const user = userEvent.setup();
      const onAction = deleteDialog();
      await user.click(screen.getByRole("button", { name: "Delete the About us page" }));
      const dialog = await screen.findByRole("alertdialog", { name: "Delete the About us page?" });
      expect(dialog).toHaveAttribute("data-variant", "confirm");
      expect(screen.getByRole("button", { name: "Delete page" })).toHaveAttribute(
        "data-variant",
        "danger",
      );
      // No corner close control: the choice is between the two buttons (or Escape).
      expect(screen.queryByRole("button", { name: "Close" })).toBeNull();
      // Focus starts on the safe choice.
      await waitFor(() =>
        expect(screen.getByRole("button", { name: "Keep the page" })).toHaveFocus(),
      );

      await user.click(screen.getByRole("button", { name: "Delete page" }));
      expect(onAction).toHaveBeenCalledTimes(1);
      await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
    });

    it("is not answered by a press outside it, and Escape keeps the page", async () => {
      const user = userEvent.setup();
      const onAction = deleteDialog();
      const trigger = screen.getByRole("button", { name: "Delete the About us page" });
      await user.click(trigger);
      await screen.findByRole("alertdialog");
      await user.click(document.body);
      expect(screen.getByRole("alertdialog")).toBeInTheDocument();
      await user.keyboard("{Escape}");
      await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
      expect(onAction).not.toHaveBeenCalled();
      expect(trigger).toHaveFocus();
    });
  });

  it("names its trigger and says it opens a dialog in the server-rendered HTML", () => {
    const markup = serverMarkup(
      renderToString(
        <>
          <Dialog title="Change page name" trigger={<Button>Change page name</Button>} />
          <Dialog
            variant="confirm"
            title="Delete the page?"
            trigger={<IconButton label="Delete page" icon={Trash2} />}
            primaryAction={{ label: "Delete page", onAction: () => undefined }}
          />
        </>,
      ),
    );
    const [words, icon] = Array.from(markup.querySelectorAll("button"));
    expect(words).toHaveTextContent("Change page name");
    expect(words).toHaveAttribute("aria-haspopup", "dialog");
    expect(icon).toHaveAttribute("aria-label", "Delete page");
    expect(icon).toHaveAttribute("aria-haspopup", "dialog");
  });

  it("requires a title, and a main action when confirming", () => {
    // @ts-expect-error -- a dialog is named by its title, so the props type requires one
    const untitled = <Dialog trigger={<Button>Open</Button>} />;
    // @ts-expect-error -- a confirming dialog must say what its main action does
    const unconfirmed = <Dialog variant="confirm" title="Delete the page?" />;
    expect([untitled, unconfirmed]).toHaveLength(2);
  });
});

import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";

import { Button } from "./Button";
import { ToastProvider } from "./ToastProvider";
import { toastDuration, useToast, type ToastOptions } from "./use-toast";

function Shows({ options, label }: { options: ToastOptions; label: string }) {
  const toast = useToast();
  return <Button onClick={() => toast.show(options)}>{label}</Button>;
}

function renderWith(...buttons: Array<{ options: ToastOptions; label: string }>) {
  render(
    <ToastProvider>
      {buttons.map((button) => (
        <Shows key={button.label} {...button} />
      ))}
    </ToastProvider>,
  );
}

describe("ToastProvider and useToast", () => {
  it("renders a polite region named Messages before any message, and puts each message in it", async () => {
    const user = userEvent.setup();
    renderWith({ label: "Duplicate page", options: { message: "Page duplicated." } });
    const region = screen.getByRole("region", { name: "Messages" });
    expect(region).toHaveAttribute("aria-live", "polite");
    expect(region).toBeEmptyDOMElement();

    const trigger = screen.getByRole("button", { name: "Duplicate page" });
    await user.click(trigger);
    const message = await within(region).findByRole("dialog", { name: "Page duplicated." });
    expect(message).toHaveTextContent("Page duplicated.");
    // It does not take focus.
    expect(trigger).toHaveFocus();
  });

  it("offers one action, which runs and closes the message", async () => {
    const user = userEvent.setup();
    const onAction = vi.fn();
    renderWith({
      label: "Remove opening hours",
      options: { message: "Opening hours removed.", action: { label: "Undo", onAction } },
    });
    await user.click(screen.getByRole("button", { name: "Remove opening hours" }));
    await screen.findByRole("dialog", { name: "Opening hours removed." });
    await user.click(screen.getByRole("button", { name: "Undo" }));
    expect(onAction).toHaveBeenCalledTimes(1);
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  });

  it("is dismissed by its button and by Escape while focus is in it", async () => {
    const user = userEvent.setup();
    renderWith({ label: "Duplicate page", options: { message: "Page duplicated." } });
    await user.click(screen.getByRole("button", { name: "Duplicate page" }));
    await user.click(await screen.findByRole("button", { name: "Dismiss" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());

    await user.click(screen.getByRole("button", { name: "Duplicate page" }));
    const message = await screen.findByRole("dialog", { name: "Page duplicated." });
    act(() => message.focus());
    await user.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  });

  it("shows one message at a time: a new one closes the one showing, for good", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      const user = userEvent.setup({ advanceTimers: (ms) => vi.advanceTimersByTime(ms) });
      const onAction = vi.fn();
      renderWith(
        {
          label: "First",
          options: { message: "Opening hours removed.", action: { label: "Undo", onAction } },
        },
        { label: "Second", options: { message: "Page duplicated." } },
      );
      await user.click(screen.getByRole("button", { name: "First" }));
      await screen.findByRole("dialog", { name: "Opening hours removed." });
      await user.click(screen.getByRole("button", { name: "Second" }));
      await screen.findByRole("dialog", { name: "Page duplicated." });
      // The older message is gone, not waiting hidden behind the new one ...
      await waitFor(() =>
        expect(screen.queryByText("Opening hours removed.")).not.toBeInTheDocument(),
      );
      expect(screen.queryByRole("button", { name: "Undo" })).toBeNull();
      // ... and it does not come back when the new one closes.
      await user.click(screen.getByRole("button", { name: "Dismiss" }));
      await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
      act(() => {
        vi.advanceTimersByTime(toastDuration.withAction);
      });
      expect(screen.queryByText("Opening hours removed.")).not.toBeInTheDocument();
      expect(onAction).not.toHaveBeenCalled();
    } finally {
      vi.useRealTimers();
    }
  });

  it("keeps a message while the pointer rests on it, then lets it go", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      const user = userEvent.setup({ advanceTimers: (ms) => vi.advanceTimersByTime(ms) });
      renderWith({ label: "Plain", options: { message: "Page duplicated." } });
      await user.click(screen.getByRole("button", { name: "Plain" }));
      const message = await screen.findByRole("dialog", { name: "Page duplicated." });
      await user.hover(message);
      act(() => {
        vi.advanceTimersByTime(toastDuration.plain * 2);
      });
      expect(screen.getByRole("dialog", { name: "Page duplicated." })).toBeInTheDocument();
      await user.unhover(message);
      act(() => {
        vi.advanceTimersByTime(toastDuration.plain + 500);
      });
      await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    } finally {
      vi.useRealTimers();
    }
  });

  it("keeps a message while keyboard focus is on the messages (F6)", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      const user = userEvent.setup({ advanceTimers: (ms) => vi.advanceTimersByTime(ms) });
      renderWith({ label: "Plain", options: { message: "Page duplicated." } });
      await user.click(screen.getByRole("button", { name: "Plain" }));
      await screen.findByRole("dialog", { name: "Page duplicated." });
      await user.keyboard("{F6}");
      expect(screen.getByRole("region", { name: "Messages" })).toHaveFocus();
      act(() => {
        vi.advanceTimersByTime(toastDuration.plain * 2);
      });
      expect(screen.getByRole("dialog", { name: "Page duplicated." })).toBeInTheDocument();
    } finally {
      vi.useRealTimers();
    }
  });

  it("goes away on its own: sooner without an action, later with one", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      const user = userEvent.setup({ advanceTimers: (ms) => vi.advanceTimersByTime(ms) });
      renderWith(
        { label: "Plain", options: { message: "Page duplicated." } },
        {
          label: "With action",
          options: {
            message: "Opening hours removed.",
            action: { label: "Undo", onAction: () => undefined },
          },
        },
      );
      expect(toastDuration.plain).toBeLessThan(toastDuration.withAction);

      await user.click(screen.getByRole("button", { name: "Plain" }));
      await screen.findByRole("dialog", { name: "Page duplicated." });
      act(() => {
        vi.advanceTimersByTime(toastDuration.plain - 500);
      });
      expect(screen.getByRole("dialog", { name: "Page duplicated." })).toBeInTheDocument();
      act(() => {
        vi.advanceTimersByTime(1000);
      });
      await waitFor(() =>
        expect(screen.queryByRole("dialog", { name: "Page duplicated." })).toBeNull(),
      );

      await user.click(screen.getByRole("button", { name: "With action" }));
      await screen.findByRole("dialog", { name: "Opening hours removed." });
      act(() => {
        vi.advanceTimersByTime(toastDuration.plain + 500);
      });
      expect(screen.getByRole("dialog", { name: "Opening hours removed." })).toBeInTheDocument();
      act(() => {
        vi.advanceTimersByTime(toastDuration.withAction - toastDuration.plain);
      });
      await waitFor(() =>
        expect(screen.queryByRole("dialog", { name: "Opening hours removed." })).toBeNull(),
      );
    } finally {
      vi.useRealTimers();
    }
  });

  it("gives every message a time long enough to read and to reach by keyboard", () => {
    expect(toastDuration.plain).toBeGreaterThanOrEqual(5000);
    expect(toastDuration.withAction).toBeGreaterThanOrEqual(10000);
  });
});

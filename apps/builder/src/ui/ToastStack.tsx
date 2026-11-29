"use client";

import { Toast as BaseToast } from "@base-ui/react/toast";
import { X } from "lucide-react";

import { Button } from "./Button";
import { cx, insetFocusRing, popupMotion } from "./classes";
import { IconButton } from "./IconButton";
import type { ToastData } from "./use-toast";

/**
 * The messages on screen, inside the messages region that `ToastProvider`
 * renders. Each one is its words, an optional action and a button that
 * dismisses it; Escape dismisses the one that has focus. A message never
 * takes focus by itself. It fades in place (with a small scale only when
 * motion is allowed); a newer message fades in where it was as it fades out.
 */
export function ToastStack() {
  const { toasts, close } = BaseToast.useToastManager<ToastData>();
  return toasts.map((toast) => {
    const action = toast.data?.action;
    return (
      <BaseToast.Root
        key={toast.id}
        toast={toast}
        // Dismissed by its button or Escape; no swipe, so a message never travels.
        swipeDirection={[]}
        className={cx(
          "absolute inset-x-0 bottom-0 flex items-center gap-2 rounded-lg bg-raised py-2 pr-2 pl-3 shadow-float select-none",
          popupMotion,
          // useToast closes the showing message before adding one, so none is
          // ever limited; if one were, it would stay unseen and out of reach.
          "data-limited:invisible data-limited:opacity-0",
          // Inside the message, on its own raised surface (5.87:1), never over
          // whatever is beneath it (in the workspace, the owner's site).
          insetFocusRing,
        )}
      >
        <BaseToast.Title
          render={<p />}
          className="min-w-0 flex-1 py-1.5 text-body text-fg-strong"
        />
        {action ? (
          <Button
            onClick={() => {
              action.onAction();
              close(toast.id);
            }}
          >
            {action.label}
          </Button>
        ) : null}
        {/* Not Base UI's Toast.Close: it marks itself aria-hidden until the
            message has focus, which leaves a focusable button hidden from
            screen readers. */}
        <IconButton label="Dismiss" icon={X} onClick={() => close(toast.id)} />
      </BaseToast.Root>
    );
  });
}

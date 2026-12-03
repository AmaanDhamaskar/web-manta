"use client";

import { Toast as BaseToast } from "@base-ui/react/toast";
import { useMemo } from "react";

/** A button a message may offer, such as "Undo". */
export interface ToastAction {
  /** What it does, in a word or two: "Undo". */
  label: string;
  /** Runs when pressed; the message then closes. */
  onAction: () => void;
}

/** What a message carries beyond its words. */
export interface ToastData {
  action?: ToastAction;
}

export interface ToastOptions {
  /** What happened, in one or two plain sentences: "Opening hours removed." */
  message: string;
  /**
   * One thing to do about it, such as "Undo". **Never the only way to do
   * it:** the screen it came from must offer the same action, because the
   * message goes away on its own, and a newer message replaces it (and its
   * action) at once.
   */
  action?: ToastAction;
}

/**
 * How long a message stays, in milliseconds, unless the pointer rests on it
 * or keyboard focus is in it (both pause the time, and so does leaving the
 * window). Long enough to read a sentence or two; longer with an action, so
 * it can be reached by keyboard. F6 is the way to the messages by keyboard;
 * closing one by keyboard returns focus to where it was before F6.
 */
export const toastDuration = { plain: 6000, withAction: 10000 } as const;

export interface ToastControls {
  /** Shows a message. The one showing, if any, closes first: one at a time. Returns its id. */
  show: (options: ToastOptions) => string;
  /** Takes a message away early. */
  close: (id: string) => void;
}

/**
 * Shows short messages about something that just happened. Needs a
 * `ToastProvider` above it (the workspace shell mounts one).
 *
 * Say it once (guidelines section 1): a message is for news the screen does
 * not already show, never a second copy of it.
 */
export function useToast(): ToastControls {
  const { add, close } = BaseToast.useToastManager<ToastData>();
  return useMemo(
    () => ({
      show: ({ message, action }: ToastOptions) => {
        // One at a time, for good: the message showing closes first, so
        // nothing waits hidden behind the new one (and focus is never sent to
        // a hidden message when the new one closes). Its action, if it had
        // one, goes with it; the screen offers the same action anyway.
        close();
        return add({
          title: message,
          timeout: action ? toastDuration.withAction : toastDuration.plain,
          priority: "low",
          ...(action ? { data: { action } } : {}),
        });
      },
      close: (id: string) => close(id),
    }),
    [add, close],
  );
}

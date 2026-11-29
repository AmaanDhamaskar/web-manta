"use client";

import { Toast as BaseToast } from "@base-ui/react/toast";
import type { ReactNode } from "react";

import { ToastStack } from "./ToastStack";
import { toastDuration } from "./use-toast";

export interface ToastProviderProps {
  children: ReactNode;
}

/**
 * Lets everything inside it show short messages with `useToast`, and
 * renders where they appear: centred at the bottom of the window, 16px from
 * its edges, one at a time (a new message closes the one showing). Built on
 * Base UI's Toast.
 *
 * The messages sit in a polite live region named "Messages", in the page
 * from hydration on (before any message), so a new message is announced
 * without moving focus. F6 moves keyboard focus to the messages; closing a
 * message by keyboard returns focus to where it was before F6. Do not count
 * on Tab to reach a message (see docs/decisions.md, M0-T07: after F6 has been
 * used once, Tab can skip the messages).
 * The time a message stays pauses while the pointer rests on it, while
 * keyboard focus is in it and while the window is in the background.
 *
 * Mount it once: the workspace shell does, around everything in it.
 */
export function ToastProvider({ children }: ToastProviderProps) {
  return (
    <BaseToast.Provider limit={1} timeout={toastDuration.plain}>
      {children}
      <BaseToast.Portal>
        <BaseToast.Viewport
          aria-label="Messages"
          // No height of its own: each message sits on its bottom edge, so an empty region covers nothing.
          className="fixed inset-x-4 bottom-4 z-60 mx-auto h-0 max-w-96 outline-hidden"
        >
          <ToastStack />
        </BaseToast.Viewport>
      </BaseToast.Portal>
    </BaseToast.Provider>
  );
}

"use client";

import { AlertDialog } from "@base-ui/react/alert-dialog";
import { Dialog as BaseDialog } from "@base-ui/react/dialog";
import { X } from "lucide-react";
import type { ReactElement, ReactNode } from "react";

import { Button } from "./Button";
import { cx, popupMotion } from "./classes";
import { IconButton } from "./IconButton";

export type DialogVariant = "standard" | "confirm";

/** The dialog's main action: it runs, then the dialog closes. */
export interface DialogAction {
  /** What it does, in words: "Rename page", "Delete page". Never "OK". */
  label: string;
  onAction: () => void;
}

interface DialogBaseProps {
  /** What the dialog is about, as a heading: "Rename page". Required: it names the dialog. */
  title: string;
  /** One or two sentences under the title, read out with it. */
  description?: string;
  /** The body: fields, a choice, a short explanation. */
  children?: ReactNode;
  /**
   * The control that opens the dialog: a Button or an IconButton. Focus
   * returns to it when the dialog closes. Leave it out when the dialog is
   * opened from elsewhere (a menu item) with `open` and `onOpenChange`.
   */
  trigger?: ReactElement;
  /** Whether the dialog is open, when the caller holds that state. */
  open?: boolean;
  defaultOpen?: boolean;
  onOpenChange?: (open: boolean) => void;
  /** The words of the button that closes without acting: "Cancel" unless given. */
  cancelLabel?: string;
}

export interface StandardDialogProps extends DialogBaseProps {
  variant?: "standard";
  /** The main action. Without one, the dialog closes with a single "Done" button. */
  primaryAction?: DialogAction;
}

export interface ConfirmDialogProps extends DialogBaseProps {
  /** Asks before a destructive change. Its main action is red and says what will happen. */
  variant: "confirm";
  primaryAction: DialogAction;
}

export type DialogProps = StandardDialogProps | ConfirmDialogProps;

const backdropClasses = cx(
  "fixed inset-0 z-50 bg-scrim",
  "transition-opacity duration-(--ui-duration-fade) ease-arrive data-starting-style:opacity-0 data-ending-style:opacity-0",
);

/** Holds the popup in the middle of the window, 16px clear of its edges at any width. */
const viewportClasses = "fixed inset-0 z-50 flex items-center justify-center p-4";

const popupClasses = cx(
  "relative flex max-h-full w-full max-w-md flex-col gap-5 overflow-y-auto rounded-window bg-raised p-5 shadow-window outline-hidden",
  popupMotion,
);

/**
 * A window over the page that needs an answer before the person goes on.
 * Built on Base UI's Dialog, or its AlertDialog for `variant="confirm"`.
 *
 * - Opening moves focus into the dialog (the first control in it); Tab and
 *   Shift+Tab stay inside while it is open; closing returns focus to the
 *   control that opened it.
 * - Escape, the "Cancel" button and (standard only) the close button in the
 *   corner or a press on the dimmed page dismiss it. A confirming dialog is
 *   not dismissed by a press outside it, so a stray click never answers it.
 * - It fades in place, with a small scale only when motion is allowed.
 */
export function Dialog(props: DialogProps) {
  const {
    title,
    description,
    children,
    trigger,
    open,
    defaultOpen,
    onOpenChange,
    variant = "standard",
    primaryAction,
  } = props;
  const cancelLabel = props.cancelLabel ?? (primaryAction ? "Cancel" : "Done");
  const confirming = variant === "confirm";

  const rootProps = {
    ...(open === undefined ? {} : { open }),
    ...(defaultOpen === undefined ? {} : { defaultOpen }),
    ...(onOpenChange === undefined ? {} : { onOpenChange: (next: boolean) => onOpenChange(next) }),
  };

  // The parts below the root are the same components for both kinds of dialog.
  const content = (
    <BaseDialog.Portal>
      <BaseDialog.Backdrop className={backdropClasses} />
      <BaseDialog.Viewport className={viewportClasses}>
        <BaseDialog.Popup className={popupClasses} data-variant={variant}>
          <div className={cx("flex flex-col gap-1.5", !confirming && "pr-10")}>
            <BaseDialog.Title className="text-large font-semibold text-fg-strong">
              {title}
            </BaseDialog.Title>
            {description ? (
              <BaseDialog.Description className="text-body text-fg">
                {description}
              </BaseDialog.Description>
            ) : null}
          </div>
          {children ? (
            <div className="flex flex-col gap-3 text-body text-fg">{children}</div>
          ) : null}
          <div className="flex flex-wrap justify-end gap-2">
            <BaseDialog.Close render={<Button>{cancelLabel}</Button>} />
            {primaryAction ? (
              <BaseDialog.Close
                render={
                  <Button
                    variant={confirming ? "danger" : "primary"}
                    onClick={() => primaryAction.onAction()}
                  >
                    {primaryAction.label}
                  </Button>
                }
              />
            ) : null}
          </div>
          {confirming ? null : (
            // Last in the tab order, so opening the dialog puts focus on its
            // first real control rather than on this, and shows no hint at once.
            <BaseDialog.Close
              render={<IconButton label="Close" icon={X} className="absolute top-4 right-4" />}
            />
          )}
        </BaseDialog.Popup>
      </BaseDialog.Viewport>
    </BaseDialog.Portal>
  );

  if (confirming) {
    return (
      <AlertDialog.Root {...rootProps}>
        {trigger ? <AlertDialog.Trigger render={trigger} /> : null}
        {content}
      </AlertDialog.Root>
    );
  }
  return (
    <BaseDialog.Root {...rootProps}>
      {trigger ? <BaseDialog.Trigger render={trigger} /> : null}
      {content}
    </BaseDialog.Root>
  );
}

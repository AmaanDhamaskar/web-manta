"use client";

import { PanelLeftClose, PanelLeftOpen, PanelRightClose, PanelRightOpen } from "lucide-react";
import {
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type ReactNode,
} from "react";

import { cx } from "./classes";
import { IconButton } from "./IconButton";
import { ToastProvider } from "./ToastProvider";
import { useMediaQuery } from "./use-media-query";

export interface WorkspaceShellProps {
  /** What the top bar holds between its two column buttons: the site's name, the page, undo, the main action. */
  topBar: ReactNode;
  /** The chat column's content. */
  chat: ReactNode;
  /** The middle: the owner's site. It gets the most room. */
  canvas: ReactNode;
  /** The details column's content: what the selected thing is and its settings. */
  details?: ReactNode;
  /**
   * Whether something is selected, so there are details to show. While
   * false the details column is closed and its button is off and says why.
   */
  showDetails?: boolean;
  /** Why the details button is off while nothing is selected. */
  noDetailsReason?: string;
  /** Whether the chat column starts open. */
  defaultChatOpen?: boolean;
  /** Whether the details column starts open (once something is selected). */
  defaultDetailsOpen?: boolean;
}

/**
 * The window width from which both columns sit beside the site (Tailwind's
 * `xl`, 1280px, a laptop). Below it they become layers over the site, one at a time.
 */
const dockedQuery = "(min-width: 80rem)";

/**
 * The columns' widths when docked, chosen so the site keeps at least 60% of
 * the window (guidelines section 7): 20% and 18% of the window, at most 360px
 * and 320px. At 1440 wide that is 288px and 259px, and the site gets 62%.
 */
const chatWidth = "xl:w-[min(20vw,22.5rem)]";
const detailsWidth = "xl:w-[min(18vw,20rem)]";

/**
 * A column that sits beside the site from `xl`, and is a layer over it below.
 * Each region (the columns, the site) is its own stacking context
 * (`isolate`) and paint container (`contain: paint`), so its content,
 * whatever its z-index or positioning, cannot paint or take presses outside
 * it: the region is the containing block even for `position: fixed`
 * content inside it. Content portalled out of a region (to `<body>`) is
 * outside this; popups opened from a layer must stay portalled.
 */
const columnBase = cx(
  "isolate flex-none overflow-hidden bg-chrome contain-paint",
  // Docked: the width eases open and shut, and the site takes the room. Under
  // reduced motion it changes at once.
  "xl:relative xl:motion-safe:duration-(--ui-duration-move) xl:motion-safe:ease-travel",
  // A layer: full width on a phone, 360px from `sm`, over the site; it fades.
  "max-xl:absolute max-xl:inset-y-0 max-xl:z-20 max-xl:w-full max-xl:shadow-window sm:max-xl:w-90",
  "max-xl:duration-(--ui-duration-fade) max-xl:ease-arrive",
);

/**
 * What a column transitions, docked and as a layer, by whether it is now
 * shown. Opening, visibility changes at once (a transition of visibility
 * would keep the column hidden for its first frame, so a Tab pressed at once
 * would skip it); shutting, visibility flips at the end of the ease or fade.
 */
function columnTransition(docked: boolean, layer: boolean): string {
  return cx(
    docked ? "xl:motion-safe:transition-[width]" : "xl:motion-safe:transition-[width,visibility]",
    layer ? "max-xl:transition-[opacity]" : "max-xl:transition-[opacity,visibility]",
  );
}

/**
 * The workspace: a top bar across the window; under it the chat on the left,
 * the owner's site in the middle and the details of what is selected on the
 * right, each running the full height of the window. It holds no product
 * logic: each region is given to it.
 *
 * - **Columns.** From 1280px wide both columns sit beside the site, which
 *   keeps at least 60% of the width. Each folds away and back from a button
 *   in the top bar that says what it does, exposes whether its column is
 *   open (`aria-expanded`) and names the column it controls
 *   (`aria-controls`). The site takes the room a folded column frees. Below
 *   1280px the columns are layers over the site, one at a time, so the site
 *   keeps the whole width. While a layer is open the site is inert (it cannot
 *   take focus, and screen readers skip it), including any part a narrower
 *   layer leaves uncovered, and a transparent press-catcher over it takes
 *   any press there (mouse or touch), so nothing under it is activated.
 *   Escape in the layer, its button, or a press on the press-catcher shuts
 *   the layer, and focus goes to the layer's button. With no layer open the site is an
 *   ordinary region again. The layer open below 1280px and the columns'
 *   docked state are kept apart, so resizing back restores the docked choice.
 * - **Focus.** A column that hides while holding focus hands focus to its
 *   button; the site, covered by a layer while holding focus, hands focus to
 *   that layer's button. Focus is never left on the page or under a layer.
 * - **Details** appear only while something is selected (`showDetails`).
 * - **Landmarks.** The top bar is the page's banner; the chat is a region
 *   named "Chat"; the site is the main landmark, named "Your site"; the
 *   details are a complementary landmark named "Details".
 * - **Messages.** It mounts the one `ToastProvider`, so anything inside can
 *   call `useToast`.
 * - **Motion.** A docked column's width eases on the travel curve; a layer
 *   fades. Under reduced motion a docked column opens and shuts at once and a
 *   layer only fades.
 */
export function WorkspaceShell({
  topBar,
  chat,
  canvas,
  details,
  showDetails = false,
  noDetailsReason = "Choose something on your site to see its details.",
  defaultChatOpen = true,
  defaultDetailsOpen = true,
}: WorkspaceShellProps) {
  const chatId = useId();
  const detailsId = useId();
  const chatColumn = useRef<HTMLElement>(null);
  const detailsColumn = useRef<HTMLElement>(null);
  const chatButton = useRef<HTMLButtonElement>(null);
  const site = useRef<HTMLElement>(null);
  const detailsButton = useRef<HTMLButtonElement>(null);
  // The server and the first render assume a laptop; the real width follows at once.
  const docked = useMediaQuery(dockedQuery, true);
  // Two separate states: what the person chose for the docked columns, and
  // which layer (if any) is open below the docked width. Using one does not
  // change the other, so resizing back restores what the person had.
  const [chatOpen, setChatOpen] = useState(defaultChatOpen);
  const [detailsOpen, setDetailsOpen] = useState(defaultDetailsOpen);
  const [layer, setLayer] = useState<"chat" | "details" | null>(defaultChatOpen ? "chat" : null);

  // What shows, docked and as layers. Both come from state alone, so the
  // server HTML draws the right thing at any width before any script runs.
  const detailsDocked = showDetails && detailsOpen;
  const chatLayer = layer === "chat";
  const detailsLayer = showDetails && layer === "details";
  const chatShown = docked ? chatOpen : chatLayer;
  const detailsShown = docked ? detailsDocked : detailsLayer;
  // Below the docked width an open layer covers the site, so the site cannot
  // take focus or pointer presses until the layer is shut (WCAG 2.4.11).
  const siteCovered = !docked && (chatLayer || detailsLayer);

  // A column that hides while it holds focus (its button, a resize across the
  // docked width, or nothing being selected any more) hands focus to its
  // button, so focus never drops to the page. This runs before the browser
  // moves focus out of the now-inert column.
  const shown = useRef({ chat: chatShown, details: detailsShown });
  useLayoutEffect(() => {
    const before = shown.current;
    shown.current = { chat: chatShown, details: detailsShown };
    const handBack = (column: HTMLElement | null, button: HTMLButtonElement | null) => {
      if (column?.contains(document.activeElement)) button?.focus();
    };
    if (before.chat && !chatShown) handBack(chatColumn.current, chatButton.current);
    if (before.details && !detailsShown) handBack(detailsColumn.current, detailsButton.current);
  }, [chatShown, detailsShown]);

  // The same when the site becomes covered while it holds focus (a resize
  // below the docked width, a layer opened by a press that did not move focus,
  // details reopening as something is selected): focus goes to the button of
  // the layer that now covers it. The site's frame counts: while focus is in
  // it, the frame element is the page's active element.
  const covered = useRef(siteCovered);
  useLayoutEffect(() => {
    const wasCovered = covered.current;
    covered.current = siteCovered;
    if (wasCovered || !siteCovered) return;
    if (!site.current?.contains(document.activeElement)) return;
    (layer === "details" ? detailsButton : chatButton).current?.focus();
  }, [siteCovered, layer]);

  /** Shuts the open layer and puts focus on its button. */
  const shutLayer = () => {
    const button = layer === "details" ? detailsButton : chatButton;
    setLayer(null);
    button.current?.focus();
  };

  const toggleChat = () => {
    if (docked) setChatOpen(!chatOpen);
    else setLayer(chatLayer ? null : "chat");
  };

  const toggleDetails = () => {
    if (docked) setDetailsOpen(!detailsOpen);
    else setLayer(detailsLayer ? null : "details");
  };

  /** Escape in an open layer shuts it and puts focus on its button. */
  const closeLayerOnEscape = (which: "chat" | "details") => (event: KeyboardEvent<HTMLElement>) => {
    if (docked || event.key !== "Escape" || event.defaultPrevented) return;
    // Only keys pressed in the layer itself, not in a popup opened from it.
    if (!(event.target instanceof Node) || !event.currentTarget.contains(event.target)) return;
    if (layer !== which) return;
    event.preventDefault();
    setLayer(null);
    (which === "chat" ? chatButton : detailsButton).current?.focus();
  };

  return (
    <ToastProvider>
      <div className="flex h-dvh flex-col overflow-hidden bg-canvas">
        <header className="relative z-30 flex h-12 flex-none items-center gap-2 border-b border-line bg-chrome px-2">
          <IconButton
            label={chatShown ? "Hide chat" : "Show chat"}
            icon={chatShown ? PanelLeftClose : PanelLeftOpen}
            ref={chatButton}
            aria-expanded={chatShown}
            aria-controls={chatId}
            onClick={toggleChat}
            data-shell-toggle="chat"
          />
          <div className="flex min-w-0 flex-1 items-center gap-2">{topBar}</div>
          <IconButton
            label={detailsShown ? "Hide details" : "Show details"}
            icon={detailsShown ? PanelRightClose : PanelRightOpen}
            ref={detailsButton}
            aria-expanded={detailsShown}
            aria-controls={detailsId}
            onClick={toggleDetails}
            data-shell-toggle="details"
            {...(showDetails ? {} : { disabledReason: noDetailsReason })}
          />
        </header>
        <div className="relative flex min-h-0 flex-1">
          <section
            ref={chatColumn}
            id={chatId}
            aria-label="Chat"
            inert={!chatShown}
            onKeyDown={closeLayerOnEscape("chat")}
            data-shell-column="chat"
            data-open={chatShown ? "" : undefined}
            className={cx(
              columnBase,
              columnTransition(chatOpen, chatLayer),
              "max-xl:left-0",
              chatOpen ? cx(chatWidth, "xl:border-r xl:border-line") : "xl:invisible xl:w-0",
              chatLayer ? null : "max-xl:invisible max-xl:opacity-0",
            )}
          >
            {/* The content keeps its width while the column eases shut, so its words never rewrap. */}
            <div className={cx("h-full w-full overflow-y-auto", chatWidth)}>{chat}</div>
          </section>
          <main
            ref={site}
            aria-label="Your site"
            inert={siteCovered}
            data-shell-canvas=""
            // Its own stacking context: a z-index in the owner's site (a
            // selection outline, a floating toolbar) stays inside it, under
            // the layers, the press-catcher and the top bar.
            className="relative isolate min-w-0 flex-1 overflow-auto bg-canvas contain-paint"
          >
            {canvas}
          </main>
          {siteCovered ? (
            // The press-catcher: while a layer covers the site, a transparent
            // sheet over the site area (above the site, below the layers and
            // the top bar) takes any press that starts there, with a mouse or
            // with touch. It shuts the layer on click, the last event of a
            // press, so the press and its click both land here and nothing on
            // the site or in its frame is ever activated. Its mousedown does
            // not move focus, so a press that starts here and is released over
            // the layer (no click here) leaves focus where it was and the layer
            // open. It is not a Tab stop and is hidden from screen readers:
            // keyboard and screen-reader users have Escape and the column's
            // button.
            <div
              aria-hidden="true"
              data-shell-press-catcher=""
              className="absolute inset-0 z-10"
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => shutLayer()}
            />
          ) : null}
          <aside
            ref={detailsColumn}
            id={detailsId}
            aria-label="Details"
            inert={!detailsShown}
            onKeyDown={closeLayerOnEscape("details")}
            data-shell-column="details"
            data-open={detailsShown ? "" : undefined}
            className={cx(
              columnBase,
              columnTransition(detailsDocked, detailsLayer),
              "max-xl:right-0",
              detailsDocked
                ? cx(detailsWidth, "xl:border-l xl:border-line")
                : "xl:invisible xl:w-0",
              detailsLayer ? null : "max-xl:invisible max-xl:opacity-0",
            )}
          >
            <div className={cx("h-full w-full overflow-y-auto", detailsWidth)}>{details}</div>
          </aside>
        </div>
      </div>
    </ToastProvider>
  );
}

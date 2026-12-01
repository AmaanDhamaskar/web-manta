// The browser scan every block is checked on (M2-T07), as functions the specs
// call: open one sample alone (/dev/blocks/sample), lay it out at a width, and
// list what is wrong with it, in words a failing test prints. What it checks,
// and why, is in docs/decisions.md (M2-T07, "The browser scan").

import {
  describeViolations,
  scanAccessibility,
  type CDPSession,
  type Frame,
  type Page,
  type TestInfo,
} from "./test";

/** The widths every sample is laid out at: the narrowest phone the product supports, a phone, a tablet, a small laptop and a desktop. */
export const scanWidths = [320, 390, 768, 900, 1440] as const;

/** The screen height every width is scanned at. */
export const scanHeight = 900;

export type Mode = "builder" | "export";

/** What a sample page shows: a sample of the catalogue, or content of the test's own. */
export interface SampleAddress {
  block: string;
  layout: string;
  sample?: string;
  content?: unknown;
  brand: string;
  mode: Mode;
}

/** The address of one sample, alone. */
export function sampleUrl(address: SampleAddress): string {
  const search = new URLSearchParams({ block: address.block, layout: address.layout });
  if (address.sample !== undefined) search.set("sample", address.sample);
  if (address.content !== undefined) search.set("content", JSON.stringify(address.content));
  search.set("brand", address.brand);
  search.set("mode", address.mode);
  return `/dev/blocks/sample?${search.toString()}`;
}

/**
 * Waits for two frames to be drawn in the sample's frame and in the page around
 * it, and for any font the frame's text now needs (a subset first used by text
 * a disclosure has just shown, or a width has just laid out) to have loaded.
 */
export async function settle(page: Page, frame: Frame): Promise<void> {
  const twoFrames = () =>
    new Promise<void>((resolve) => {
      requestAnimationFrame(() => requestAnimationFrame(() => resolve()));
    });
  await frame.evaluate(twoFrames);
  await page.evaluate(twoFrames);
  await frame.evaluate(async () => {
    document.body.getBoundingClientRect();
    await document.fonts.ready;
  });
  await frame.evaluate(twoFrames);
}

/** Opens a sample alone and returns its frame, once its content is drawn in its fonts. */
export async function openSample(page: Page, address: SampleAddress): Promise<Frame> {
  await page.goto(sampleUrl(address));
  const element = await page.waitForSelector('iframe[data-sample-frame][data-ready="true"]');
  const frame = await element.contentFrame();
  if (!frame) throw new Error("The sample has no frame");
  await settle(page, frame);
  return frame;
}

/** Sets the screen's width and waits for the sample to be laid out at it. */
export async function atWidth(page: Page, frame: Frame, width: number): Promise<void> {
  await page.setViewportSize({ width, height: scanHeight });
  await frame.waitForFunction((wanted) => document.documentElement.clientWidth === wanted, width);
  await settle(page, frame);
}

/** Opens (or closes) every disclosure in the sample, as a visitor's press would. */
export async function setDisclosures(frame: Frame, open: boolean): Promise<void> {
  await frame.evaluate((wanted) => {
    for (const details of document.querySelectorAll<HTMLDetailsElement>(".sb-site details")) {
      details.open = wanted;
    }
  }, open);
}

/** Whether the sample has a disclosure whose button is shown (so it can be opened). */
export async function hasDisclosure(frame: Frame): Promise<boolean> {
  return frame.evaluate(() =>
    [...document.querySelectorAll(".sb-site details > summary")].some((summary) =>
      summary.checkVisibility(),
    ),
  );
}

/**
 * What is wrong with the sample's layout as it is drawn now, in the frame:
 * - the page scrolls sideways (the document is wider than the screen);
 * - an element, or a line of text, reaches past the page's edge;
 * - an element with hidden overflow cuts off its content, or content spills out
 *   of the element that holds it;
 * - two controls (links, buttons, menu buttons, form fields) overlap, or the
 *   point at the middle of a control is covered by something else (a press there
 *   would miss it), or a control's middle is off the page;
 * - a control in an open disclosure is not shown.
 * Visually hidden text (`.sb-visually-hidden`) is left out; a control in a closed
 * disclosure is not drawn, so it is left out until the disclosure is opened.
 */
export async function layoutProblems(frame: Frame): Promise<string[]> {
  return frame.evaluate(() => {
    const problems: string[] = [];
    const root = document.querySelector(".sb-site");
    if (!root) return ["the sample's site root is missing"];
    const page = document.documentElement;
    const screen = page.clientWidth;
    const describe = (element: Element): string => {
      const classes = [...element.classList].filter((name) => name.startsWith("sb-")).join(".");
      const words = (element.textContent ?? "").replace(/\s+/gu, " ").trim().slice(0, 24);
      return `${element.tagName.toLowerCase()}${classes ? `.${classes}` : ""}${words ? ` "${words}"` : ""}`;
    };
    const wider = Math.max(page.scrollWidth, document.body.scrollWidth) - screen;
    if (wider > 0) problems.push(`the page scrolls sideways by ${wider}px`);

    const drawn = (element: Element): boolean => {
      if (element.closest(".sb-visually-hidden")) return false;
      if (!element.checkVisibility({ visibilityProperty: true })) return false;
      const box = element.getBoundingClientRect();
      return box.width > 0.5 && box.height > 0.5;
    };
    const elements = [...root.querySelectorAll("*")].filter(drawn);
    for (const element of elements) {
      const box = element.getBoundingClientRect();
      if (box.left < -0.5 || box.right > screen + 0.5) {
        problems.push(
          `${describe(element)} reaches past the page's edge (${Math.round(box.left)} to ${Math.round(box.right)}, the page is ${screen})`,
        );
      }
      const style = getComputedStyle(element);
      if (style.display === "inline" || style.display === "contents") continue;
      const clips = (value: string) => value === "hidden" || value === "clip";
      const across = element.scrollWidth - element.clientWidth;
      const down = element.scrollHeight - element.clientHeight;
      if (clips(style.overflowX) && across > 1) {
        problems.push(`${describe(element)} cuts off its content sideways by ${across}px`);
      } else if (!clips(style.overflowX) && element.clientWidth > 0 && across > 1) {
        problems.push(`${describe(element)}: its content spills out sideways by ${across}px`);
      }
      if (clips(style.overflowY) && down > 1) {
        problems.push(`${describe(element)} cuts off its content by ${down}px`);
      }
    }
    // Lines of text, which can run past an edge their element does not.
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      const parent = node.parentElement;
      if (!parent || !drawn(parent) || !node.textContent?.trim()) continue;
      const range = document.createRange();
      range.selectNodeContents(node);
      for (const line of range.getClientRects()) {
        if (line.width > 0.5 && (line.left < -0.5 || line.right > screen + 0.5)) {
          problems.push(`text in ${describe(parent)} runs past the page's edge`);
          break;
        }
      }
    }

    const controlSelector =
      'a[href], button, summary, input, select, textarea, [tabindex]:not([tabindex="-1"])';
    const controls = elements.filter((element) => element.matches(controlSelector));
    for (const [index, first] of controls.entries()) {
      const a = first.getBoundingClientRect();
      for (const second of controls.slice(index + 1)) {
        if (first.contains(second) || second.contains(first)) continue;
        const b = second.getBoundingClientRect();
        const across = Math.min(a.right, b.right) - Math.max(a.left, b.left);
        const down = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
        if (across > 0.5 && down > 0.5) {
          problems.push(
            `${describe(first)} and ${describe(second)} overlap (${Math.round(across)}×${Math.round(down)}px)`,
          );
        }
      }
    }
    for (const control of controls) {
      const box = control.getBoundingClientRect();
      const x = box.left + box.width / 2;
      const y = box.top + box.height / 2;
      if (x < 0 || x >= screen || y < 0 || y >= window.innerHeight) {
        problems.push(`the middle of ${describe(control)} is off the page`);
        continue;
      }
      const hit = document.elementFromPoint(x, y);
      if (!hit || !(hit === control || control.contains(hit))) {
        problems.push(
          `${describe(control)} is covered at its middle by ${hit ? describe(hit) : "nothing"}`,
        );
      }
    }
    for (const details of root.querySelectorAll<HTMLDetailsElement>("details[open]")) {
      for (const control of details.querySelectorAll(controlSelector)) {
        if (control.parentElement?.closest("details") !== details) continue;
        if (control.matches("summary")) continue;
        if (!drawn(control))
          problems.push(`${describe(control)} is in an open disclosure but not shown`);
      }
    }
    return problems;
  });
}

/** A DOM node as CDP's `DOM.getDocument` gives it, with what the scan reads. */
interface DomNode {
  nodeId: number;
  backendNodeId: number;
  nodeName: string;
  attributes?: string[];
  children?: DomNode[];
  contentDocument?: DomNode;
  frameId?: string;
  pseudoElements?: (DomNode & { pseudoType?: string })[];
}

/** An accessibility node as CDP's `Accessibility.getFullAXTree` gives it. */
interface AxNode {
  nodeId: string;
  ignored: boolean;
  role?: { value?: unknown };
  name?: { value?: unknown };
  childIds?: string[];
  backendDOMNodeId?: number;
}

const attribute = (node: DomNode, name: string): string | undefined => {
  const list = node.attributes ?? [];
  for (let index = 0; index < list.length; index += 2) {
    if (list[index] === name) return list[index + 1];
  }
  return undefined;
};

/** An accessibility node's name, or "" when it has none. */
const axName = (node: AxNode): string =>
  typeof node.name?.value === "string" ? node.name.value : "";

const normal = (text: string): string => text.replace(/\s+/gu, " ").trim();

/** The sample frame's document in CDP's tree of the whole page, with its frame's id. */
async function frameDocument(
  session: CDPSession,
): Promise<{ document: DomNode; frameId: string } | undefined> {
  const { root } = (await session.send("DOM.getDocument", { depth: -1, pierce: true })) as {
    root: DomNode;
  };
  const visit = (node: DomNode): { document: DomNode; frameId: string } | undefined => {
    if (node.nodeName === "IFRAME" && node.contentDocument && node.frameId) {
      if (attribute(node, "data-sample-frame") !== undefined) {
        return { document: node.contentDocument, frameId: node.frameId };
      }
    }
    for (const child of [
      ...(node.children ?? []),
      ...(node.contentDocument ? [node.contentDocument] : []),
    ]) {
      const found = visit(child);
      if (found) return found;
    }
    return undefined;
  };
  return visit(root);
}

/** Every element of a CDP tree, in document order. */
function elementsOf(node: DomNode, into: DomNode[] = []): DomNode[] {
  for (const child of node.children ?? []) {
    into.push(child);
    elementsOf(child, into);
  }
  return into;
}

/** The words a field holds, read from the sample's content by its `data-field` path. */
function fieldWords(props: unknown, encoded: string): string | undefined {
  let path: unknown;
  try {
    path = JSON.parse(encoded);
  } catch {
    return undefined;
  }
  if (!Array.isArray(path)) return undefined;
  let value: unknown = props;
  for (const step of path) {
    if (value === null || typeof value !== "object") return undefined;
    value = (value as Record<string, unknown>)[String(step)];
  }
  if (typeof value === "string") return value;
  if (
    value !== null &&
    typeof value === "object" &&
    typeof (value as { label?: unknown }).label === "string"
  ) {
    return (value as { label: string }).label;
  }
  return undefined;
}

const interactive = (node: DomNode): boolean =>
  (node.nodeName === "A" && attribute(node, "href") !== undefined) ||
  ["SUMMARY", "BUTTON", "INPUT", "SELECT", "TEXTAREA"].includes(node.nodeName);

/**
 * The accessibility tree's names against the fields' words, in builder markup
 * (where each field's element carries its path in `data-field`), read from
 * Chromium's own accessibility tree:
 * - a control (a link, a menu button) is named exactly by the words of the
 *   fields inside it, in order, or has some name when it holds no field's words;
 * - a field's words outside any control are what the tree reads there.
 * Only what is drawn is in the tree; a closed disclosure's links are read when
 * it is opened.
 */
export async function nameProblems(page: Page, props: unknown): Promise<string[]> {
  const session = await page.context().newCDPSession(page);
  try {
    const found = await frameDocument(session);
    if (!found) return ["the sample's frame is not in the page's tree"];
    const { nodes } = (await session.send("Accessibility.getFullAXTree", {
      frameId: found.frameId,
    })) as { nodes: AxNode[] };
    const byDom = new Map<number, AxNode>();
    const byId = new Map<string, AxNode>();
    for (const node of nodes) {
      byId.set(node.nodeId, node);
      if (node.backendDOMNodeId !== undefined) byDom.set(node.backendDOMNodeId, node);
    }
    const textOf = (node: AxNode): string => {
      if (node.role?.value === "InlineTextBox") return "";
      if (node.role?.value === "StaticText" && !node.ignored) return axName(node);
      return (node.childIds ?? [])
        .map((id) => byId.get(id))
        .filter((child): child is AxNode => child !== undefined)
        .map(textOf)
        .join(" ");
    };
    const problems: string[] = [];
    const visit = (node: DomNode, insideControl: boolean) => {
      const field = attribute(node, "data-field");
      const words = field === undefined ? undefined : fieldWords(props, field);
      const ax = byDom.get(node.backendNodeId);
      const shown = ax !== undefined && !ax.ignored;
      if (interactive(node)) {
        if (shown) {
          const expected = elementsOf(node, [node])
            .map((inner) => {
              const path = attribute(inner, "data-field");
              return path === undefined ? undefined : fieldWords(props, path);
            })
            .filter((text): text is string => text !== undefined)
            .join(" ");
          const name = normal(axName(ax));
          if (normal(expected) !== "" && name !== normal(expected)) {
            problems.push(
              `a ${node.nodeName.toLowerCase()} is named "${name}" in the accessibility tree, not by its words "${normal(expected)}"`,
            );
          } else if (name === "") {
            problems.push(`a ${node.nodeName.toLowerCase()} has no name in the accessibility tree`);
          }
        }
      } else if (words !== undefined && !insideControl && shown) {
        const text = normal(textOf(ax));
        if (text !== normal(words)) {
          problems.push(
            `the accessibility tree reads "${text}" where the field holds "${normal(words)}"`,
          );
        }
      }
      for (const child of node.children ?? []) visit(child, insideControl || interactive(node));
    };
    visit(found.document, false);
    return problems;
  } finally {
    await session.detach();
  }
}

/**
 * The menu button's chevron (a summary's `::after`, drawn as a square turned on
 * its corner), read from Chromium's box model, since a pseudo-element has no
 * bounding rectangle a script can read: when it is drawn, its sides must be
 * equal, or its strokes are unequal (the box was squeezed by the words beside it).
 */
export async function chevronProblems(page: Page): Promise<string[]> {
  const session = await page.context().newCDPSession(page);
  try {
    const found = await frameDocument(session);
    if (!found) return ["the sample's frame is not in the page's tree"];
    const problems: string[] = [];
    for (const node of elementsOf(found.document)) {
      if (node.nodeName !== "SUMMARY") continue;
      const after = node.pseudoElements?.find((pseudo) => pseudo.pseudoType === "after");
      if (!after) continue;
      let quad: number[];
      try {
        const { model } = (await session.send("DOM.getBoxModel", {
          backendNodeId: after.backendNodeId,
        })) as { model: { border: number[] } };
        quad = model.border;
      } catch {
        continue; // Not drawn: the summary is hidden at this width.
      }
      const side = (from: number, to: number) =>
        Math.hypot(
          (quad[to * 2] ?? 0) - (quad[from * 2] ?? 0),
          (quad[to * 2 + 1] ?? 0) - (quad[from * 2 + 1] ?? 0),
        );
      const first = side(0, 1);
      const second = side(1, 2);
      if (Math.abs(first - second) > 0.5) {
        problems.push(
          `the menu button's chevron is squeezed: its sides are ${first.toFixed(1)} and ${second.toFixed(1)}px`,
        );
      }
    }
    return problems;
  } finally {
    await session.detach();
  }
}

/** Every rule of the accessibility scan the other browser tests run, over the page and the sample's frame. */
export async function accessibilityProblems(page: Page): Promise<string[]> {
  return describeViolations(await scanAccessibility(page));
}

/** A name for a screenshot file: lowercase letters, digits and hyphens. */
const fileName = (text: string): string => text.toLowerCase().replace(/[^a-z0-9]+/gu, "-");

/**
 * Whether the sample drew its block: its section is there, as the block's own
 * (`.sb-section--<type>`), not the plain placeholder the builder shows for a
 * section its layout refuses (`.sb-placeholder`, a section of its own; a block's
 * own picture placeholders are `.sb-image__placeholder` and do not count), and
 * not nothing, which is what export markup draws for such a section.
 */
export async function drawnProblems(frame: Frame, type: string): Promise<string[]> {
  return frame.evaluate((block) => {
    const root = document.querySelector(".sb-site");
    if (!root) return ["the sample's site root is missing"];
    const sections = [
      ...root.querySelectorAll(":scope > .sb-section, :scope > main > .sb-section"),
    ];
    const placeholder = sections.find((section) => section.classList.contains("sb-placeholder"));
    if (placeholder) {
      const why = (placeholder.querySelector(".sb-placeholder__detail")?.textContent ?? "").trim();
      return [
        `the sample did not draw its "${block}" block: it is not valid for its layout, and the builder shows a placeholder instead${why ? ` ("${why}")` : ""}`,
      ];
    }
    if (!sections.some((section) => section.classList.contains(`sb-section--${block}`))) {
      return [
        `the sample did not draw its "${block}" block: nothing is drawn, which is what export markup does for content its layout does not accept, so the sample is not valid`,
      ];
    }
    return [];
  }, type);
}

/** Every-run scans check accessibility at these widths only; `BLOCK_SCAN=full` at every width. */
export const accessibilityWidths: readonly number[] =
  process.env.BLOCK_SCAN === "full" ? scanWidths : [320, 1440];

/**
 * Scans one sample at every width, with its disclosures closed and then open:
 * that it drew its block, the layout, the names (builder markup), the chevron,
 * and the accessibility scan at `accessibilityWidths` (or the widths given). A
 * state with a problem is photographed into the test's output folder; a clean
 * one is not. Returns every problem, each with the width and state it was
 * found at.
 */
export async function scanSample(
  page: Page,
  testInfo: TestInfo,
  address: SampleAddress,
  props: unknown,
  options: { widths?: readonly number[]; accessibilityAt?: readonly number[] } = {},
): Promise<string[]> {
  const frame = await openSample(page, address);
  const drawn = await drawnProblems(frame, address.block);
  if (drawn.length > 0) return drawn;
  const problems: string[] = [];
  const axeWidths = options.accessibilityAt ?? accessibilityWidths;
  for (const width of options.widths ?? scanWidths) {
    await atWidth(page, frame, width);
    const states = (await hasDisclosure(frame))
      ? (["closed", "open"] as const)
      : (["closed"] as const);
    for (const state of states) {
      await setDisclosures(frame, state === "open");
      await settle(page, frame);
      const found = [
        ...(await layoutProblems(frame)),
        ...(await chevronProblems(page)),
        ...(address.mode === "builder" ? await nameProblems(page, props) : []),
        ...(axeWidths.includes(width) ? await accessibilityProblems(page) : []),
      ];
      problems.push(...found.map((problem) => `${width} wide, ${state}: ${problem}`));
      if (found.length > 0) {
        await page.screenshot({
          path: testInfo.outputPath(
            `${fileName(`${address.brand}-${address.mode}-${width}-${state}`)}.png`,
          ),
          fullPage: true,
        });
      }
    }
    await setDisclosures(frame, false);
  }
  return problems;
}

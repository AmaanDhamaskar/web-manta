"use client";

import { fullSiteStylesheet } from "@builder/blocks/components";
import { documentStylesheet, fontFaceCss, siteFonts } from "@builder/blocks/definitions";
import { sampleBrand, sampleBrands } from "@builder/blocks/samples";
import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from "react";
import { createPortal } from "react-dom";

import { SiteSample } from "./site-sample";

/** Where the gallery serves the shipped fonts' files: the app's own origin. */
export const fontAddress = (name: string): string => `/dev/blocks/fonts/${name}`;

let frameDocumentText: string | undefined;

/**
 * The document every sample frame starts as: a page of its own, so none of the
 * builder's styles (Tailwind's reset, the `--ui-*` tokens) reach the site's
 * blocks, with every shipped font's `@font-face` rules (a browser downloads only
 * the files a page uses) and every block's stylesheet. The brand's own rules
 * (`documentStylesheet`) are added by the frame, so a brand changes without a
 * reload. Marked so the frame can tell it from the empty page an iframe starts with.
 */
export function frameDocument(): string {
  frameDocumentText ??=
    `<!doctype html><html data-sample-frame=""><head><meta charset="utf-8">` +
    `<style data-fonts="">${fontFaceCss(
      siteFonts.map((font) => font.id),
      (file) => fontAddress(file.name),
    )}</style>` +
    `<style data-site="">${fullSiteStylesheet()}</style></head><body></body></html>`;
  return frameDocumentText;
}

export interface SampleFrameProps {
  type: string;
  layout: string;
  props: unknown;
  /** One of `sampleBrands`, by id. */
  brandId: string;
  mode: "builder" | "export";
  /** The frame's own width in pixels (the media queries inside answer to it), or "fill" for the page's width. */
  width: number | "fill";
  /** What the frame is called, for people using a screen reader. */
  title: string;
  /** Told the height of the frame's content whenever it changes. */
  onHeight?: (height: number) => void;
}

const noSubscription = () => () => {};
const inBrowser = () => true;
const onServer = () => false;

/** The bottom of the lowest thing drawn inside the site's root, in pixels from the frame's top. */
function contentBottom(frameDocument: Document): number {
  const root = frameDocument.querySelector(".sb-site");
  if (!root) return 0;
  let bottom = 0;
  // The root itself is at least as tall as the frame (`documentStylesheet`), so
  // what is inside it is measured: open panels included, which stick out below.
  for (const element of root.querySelectorAll("*")) {
    // A closed disclosure's content keeps a box, though nothing of it is drawn.
    if (!element.checkVisibility()) continue;
    const box = element.getBoundingClientRect();
    if (box.width > 0 || box.height > 0) bottom = Math.max(bottom, box.bottom);
  }
  return Math.ceil(bottom + (frameDocument.defaultView?.scrollY ?? 0));
}

/**
 * One block sample in an iframe of its own: the site's markup and styles in a
 * document the builder's styles cannot reach, at its own width. The content is
 * rendered by this client component into the frame's document through a portal,
 * so builder markup keeps its event handlers and a new brand restyles the sample
 * in place, without loading anything again. The frame grows to its content; it
 * is marked `data-ready` once the content is drawn in its fonts.
 */
export function SampleFrame({
  type,
  layout,
  props,
  brandId,
  mode,
  width,
  title,
  onHeight,
}: SampleFrameProps) {
  const frameRef = useRef<HTMLIFrameElement>(null);
  // The frame is drawn only in the browser: a frame in the server's markup could
  // finish loading before React is ready to hear it.
  const mounted = useSyncExternalStore(noSubscription, inBrowser, onServer);
  const [frameDoc, setFrameDoc] = useState<Document | null>(null);
  const [height, setHeight] = useState(0);
  const [ready, setReady] = useState(false);
  const brand = (sampleBrand(brandId) ?? sampleBrands[0])?.brand;

  useEffect(() => {
    const frame = frameRef.current;
    if (!mounted || !frame) return;
    const attach = () => {
      const loaded = frame.contentDocument;
      if (loaded?.body && loaded.documentElement.hasAttribute("data-sample-frame")) {
        setFrameDoc(loaded);
      }
    };
    attach();
    frame.addEventListener("load", attach);
    return () => frame.removeEventListener("load", attach);
  }, [mounted]);

  // Follow the content's height: when it is drawn, resized, a disclosure opens or
  // a font arrives.
  useLayoutEffect(() => {
    const view = frameDoc?.defaultView;
    if (!frameDoc || !view) return;
    let pending = 0;
    const measure = () => {
      view.cancelAnimationFrame(pending);
      pending = view.requestAnimationFrame(() => setHeight(contentBottom(frameDoc)));
    };
    const resizes = new view.ResizeObserver(measure);
    const changes = new view.MutationObserver(measure);
    resizes.observe(frameDoc.documentElement);
    changes.observe(frameDoc.body, { subtree: true, childList: true, attributes: true });
    frameDoc.addEventListener("toggle", measure, true);
    frameDoc.fonts.addEventListener("loadingdone", measure);
    measure();
    let live = true;
    // Laying the content out starts loading the fonts its text needs; the frame
    // is ready once they are in and it has been drawn with them.
    const whenDrawn = async () => {
      contentBottom(frameDoc);
      await frameDoc.fonts.ready;
      await new Promise((resolve) => view.requestAnimationFrame(resolve));
      if (!live) return;
      setHeight(contentBottom(frameDoc));
      setReady(true);
    };
    void whenDrawn();
    return () => {
      live = false;
      view.cancelAnimationFrame(pending);
      resizes.disconnect();
      changes.disconnect();
      frameDoc.removeEventListener("toggle", measure, true);
      frameDoc.fonts.removeEventListener("loadingdone", measure);
    };
  }, [frameDoc]);

  useEffect(() => {
    if (height > 0) onHeight?.(height);
  }, [height, onHeight]);

  if (!mounted) return null;
  return (
    <>
      <iframe
        ref={frameRef}
        title={title}
        srcDoc={frameDocument()}
        data-sample-frame=""
        data-ready={ready ? "true" : undefined}
        className="block border-0"
        style={
          width === "fill"
            ? { width: "100%", minHeight: "100vh", height: Math.max(height, 0) }
            : { width, height: Math.max(height, 1) }
        }
      />
      {frameDoc && brand
        ? createPortal(<style data-brand="">{documentStylesheet(brand)}</style>, frameDoc.head)
        : null}
      {frameDoc && brand
        ? createPortal(
            <SiteSample type={type} layout={layout} props={props} brand={brand} mode={mode} />,
            frameDoc.body,
          )
        : null}
    </>
  );
}

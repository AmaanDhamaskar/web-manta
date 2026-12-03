import type { Image, Path } from "@builder/site-model";
import type { SyntheticEvent } from "react";

import type { RenderContext } from "../contract/types";
import { pictureSource } from "../render/addresses";
import { editable } from "../render/editing";

export interface SiteImageProps {
  picture: Image;
  context: RenderContext;
  /** The picture field's path inside the section's properties, for `data-field`. */
  field: Path;
  className?: string;
  /**
   * Shown as decoration whatever the picture says: not read aloud (`alt=""`). For a
   * picture whose meaning the words beside it already give, such as a logo inside a
   * link that names the business.
   */
  decorative?: boolean;
  /** The shape of the placeholder, width over height, when there is no file to take it from. */
  placeholderRatio?: number;
  /** Load the file at once (the top of the page) instead of when it comes into view. */
  eager?: boolean;
  /**
   * Draw only the builder's note for this picture's file failing to load, in a
   * box of `placeholderRatio` that grows with its words, marked `hidden`: for a
   * picture drawn behind other content, where its own panel could not be read.
   * The block's stylesheet shows the note while the picture's file fails. Nothing
   * in an export, or for a picture with no file.
   */
  failedFileNote?: boolean;
}

/** In the builder, a picture whose file fails to load hides itself, uncovering its panel. */
function hideOnError(event: SyntheticEvent<HTMLImageElement>) {
  event.currentTarget.hidden = true;
}

/** A file that loads (a good one put in place of one that failed) is shown again. */
function showOnLoad(event: SyntheticEvent<HTMLImageElement>) {
  event.currentTarget.hidden = false;
}

/**
 * In the builder, when React first draws or hydrates the picture, a file the
 * browser has finished with and could not draw (`complete`, no width) is hidden,
 * as `hideOnError` does. In markup drawn on the server, a file that failed before
 * the page's scripts ran had its error event before React hydrated the picture,
 * and React does not replay it. A file still loading, or a lazy one not yet asked
 * for, is not `complete`; in Chromium, one that loaded has a width
 * (docs/decisions.md, M2-T16).
 */
function hideIfAlreadyFailed(image: HTMLImageElement | null) {
  if (image?.complete === true && image.naturalWidth === 0) image.hidden = true;
}

/**
 * The picture's description or its note of what it should show, whichever
 * `first` names, else the other; "" when it has neither.
 */
function describe(picture: Image, first: "alt" | "wanted"): string {
  const text = (value: unknown) => (typeof value === "string" ? value.trim() : "");
  const [preferred, other] =
    first === "alt" ? [picture.alt, picture.wanted] : [picture.wanted, picture.alt];
  return text(preferred) !== "" ? text(preferred) : text(other);
}

/** The builder's words for a picture with no file yet: what it should show (or its description). */
function toAddWords(picture: Image): string {
  const described = describe(picture, "wanted");
  return described === "" ? "Picture to add" : `Picture to add: ${described}`;
}

/** The builder's words for a picture whose file failed to load: what happened, what to do, which picture. */
function failedWords(picture: Image): string {
  const described = describe(picture, "alt");
  return described === ""
    ? "This picture didn't load. Add it again."
    : `This picture didn't load. Add it again: ${described}`;
}

/** The builder's panel: its words, read aloud as the picture unless the picture is quiet. */
function panel(words: string, quiet: boolean) {
  return (
    <span
      className="sb-image__placeholder"
      {...(quiet ? { "aria-hidden": true as const } : { role: "img", "aria-label": words })}
    >
      <span className="sb-image__placeholder-words">{words}</span>
    </span>
  );
}

/**
 * A picture. Its file's address comes from the context (the preview and each
 * export serve pictures differently), and its space is reserved from the stored
 * width and height, so the page does not jump when it loads.
 *
 * When the picture cannot be shown (it has no file yet, its file is not among the
 * site's pictures, or the caller says the file cannot be served), the builder
 * shows a plain placeholder with what the picture should show, and an export shows
 * nothing at all: a published site never shows a grey box or a broken picture, and
 * the checks tell the owner before they download. In the builder, a file that fails
 * to load in the browser is hidden under a panel saying so, until a file that
 * loads is put in its place. The hidden file still takes its room, with the panel
 * over it (primitives/styles.ts says how high the box is then); a block may set
 * the box's width (the header's failed logo is 12rem wide, the header's cap,
 * whatever its file).
 */
export function SiteImage({
  picture,
  context,
  field,
  className,
  decorative = false,
  placeholderRatio = 4 / 3,
  eager = false,
  failedFileNote = false,
}: SiteImageProps) {
  const source = pictureSource(picture, context);
  const builder = context.mode === "builder";
  const quiet = decorative || picture.decorative === true;
  const classes = ["sb-image", className].filter(Boolean).join(" ");

  if (failedFileNote) {
    if (!builder || !source) return null;
    return (
      <span
        className={`${classes} sb-image--note`}
        style={{ aspectRatio: String(placeholderRatio) }}
        hidden
        {...editable(context, field)}
      >
        {panel(failedWords(picture), quiet)}
      </span>
    );
  }

  if (!source) {
    if (!builder) return null;
    return (
      <span
        className={`${classes} sb-image--missing`}
        style={{ aspectRatio: String(placeholderRatio) }}
        {...editable(context, field)}
      >
        {panel(toAddWords(picture), quiet)}
      </span>
    );
  }

  return (
    <span className={classes} {...editable(context, field)}>
      <img
        className="sb-image__file"
        src={source.src}
        alt={quiet ? "" : picture.alt}
        width={source.width}
        height={source.height}
        loading={eager ? "eager" : "lazy"}
        decoding="async"
        {...(builder ? { onError: hideOnError, onLoad: showOnLoad, ref: hideIfAlreadyFailed } : {})}
      />
      {builder ? (
        <span className="sb-image__fallback">{panel(failedWords(picture), quiet)}</span>
      ) : null}
    </span>
  );
}

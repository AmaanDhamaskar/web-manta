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
}

/** In the builder, a picture whose file fails to load hides itself, uncovering the placeholder. */
function hideOnError(event: SyntheticEvent<HTMLImageElement>) {
  event.currentTarget.hidden = true;
}

/**
 * The words of a placeholder, for the owner: what the picture should show (or,
 * for a picture whose file failed, its description).
 */
function placeholderWords(picture: Image): string {
  const wanted = typeof picture.wanted === "string" ? picture.wanted.trim() : "";
  const described =
    wanted !== "" ? wanted : typeof picture.alt === "string" ? picture.alt.trim() : "";
  return described === "" ? "Picture to add" : `Picture to add: ${described}`;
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
 * to load in the browser uncovers the same placeholder.
 */
export function SiteImage({
  picture,
  context,
  field,
  className,
  decorative = false,
  placeholderRatio = 4 / 3,
  eager = false,
}: SiteImageProps) {
  const source = pictureSource(picture, context);
  const builder = context.mode === "builder";
  const quiet = decorative || picture.decorative === true;
  const classes = ["sb-image", className].filter(Boolean).join(" ");
  const words = placeholderWords(picture);
  const placeholder = builder ? (
    <span
      className="sb-image__placeholder"
      {...(quiet ? { "aria-hidden": true as const } : { role: "img", "aria-label": words })}
    >
      <span className="sb-image__placeholder-words">{words}</span>
    </span>
  ) : null;

  if (!source) {
    if (!builder) return null;
    return (
      <span
        className={`${classes} sb-image--missing`}
        style={{ aspectRatio: String(placeholderRatio) }}
        {...editable(context, field)}
      >
        {placeholder}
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
        {...(builder ? { onError: hideOnError } : {})}
      />
      {builder ? (
        <span
          className="sb-image__fallback"
          style={{ aspectRatio: `${source.width} / ${source.height}` }}
        >
          {placeholder}
        </span>
      ) : null}
    </span>
  );
}

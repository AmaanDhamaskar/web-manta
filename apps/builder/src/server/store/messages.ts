// The store's words for the person: what happened, then what to do. No ids,
// no paths, no system words, and only the vocabulary of docs/ui-guidelines.md
// section 9. What the system said goes in `detail`, for the server's log.

import type {
  StoreError,
  StoreErrorCode,
  StoreNotice,
  TransactionError,
} from "@builder/site-model";

const carryOnFromVersion = "If you saved a version of it, you can carry on from that.";

/**
 * For a site that couldn't be tidied, because a write failed: a cause that
 * passes, or one that doesn't (a damaged disk, or a place that refuses
 * changes, where a new site from a version can't be written either until it is
 * put right).
 */
const ifWritingKeepsFailing =
  "If it keeps happening, restart the builder. If that doesn't help, the place it keeps your sites may be damaged or locked against changes; once that's put right, if you saved a version of this site, you can carry on from that.";

/**
 * For a site that couldn't be read, where the store can't tell whether the
 * cause is in this site's own files (a new site from a version works now) or
 * in the place it keeps every site (it works once that is put right): the
 * steps in the order that is true for both.
 */
const ifReadingKeepsFailing =
  "If it keeps happening, restart the builder. If that doesn't help, and if you saved a version of this site, you can carry on from that; if that doesn't work either, the place it keeps your sites may be damaged or locked, and needs putting right first.";

export const messages = {
  unknownProject:
    "This site couldn't be found. It may have been deleted. Go back to your sites and choose it again.",
  unknownVersion:
    "That saved version couldn't be found. It may have been removed. Choose a version from the list.",
  damagedProject: `This site couldn't be opened, because what's saved for it is damaged. Nothing was changed. ${carryOnFromVersion}`,
  damagedVersion:
    "This saved version couldn't be opened, because it's damaged. Your site hasn't changed. Choose another version.",
  projectTooLarge: `This site couldn't be opened, because what's saved for it is larger than the builder can open. Nothing was changed. ${carryOnFromVersion}`,
  versionTooLarge:
    "This saved version is larger than the builder can open. Your site hasn't changed. Choose another version.",
  changeTooLarge:
    "This change is too big to save in one go. Nothing was changed. Make it in smaller steps.",
  newerProject:
    "This site was saved by a newer version of the builder, so this one can't open it. Nothing was changed. Open it with the newer builder.",
  newerVersion:
    "This saved version was made by a newer version of the builder, so this one can't open it. Your site hasn't changed. Choose another version.",
  historyFull:
    "This change wasn't saved, because this site's history of changes is full. Nothing was changed. Save a version, then start a new site from it to carry on with a fresh history.",
  readFailed:
    "The builder couldn't read where it keeps your sites just now. Nothing was changed. Try again in a moment.",
  writeFailed:
    "This couldn't be saved, because the builder couldn't write to where it keeps your sites. Reload the page to see your site as it's saved, then try again.",
  openWriteFailed: `This site couldn't be opened just now, because the builder couldn't finish tidying what's saved for it. Nothing you made was lost. Try again in a moment. ${ifWritingKeepsFailing}`,
  projectUnreadable: `This site couldn't be read just now. Nothing was changed. Try again in a moment. ${ifReadingKeepsFailing}`,
  deleteFailed:
    "This site couldn't be deleted just now, because the builder couldn't change where it keeps your sites. Nothing was changed. Try again in a moment.",
  createFailed:
    "A new site couldn't be made, because the builder couldn't write to where it keeps your sites. Try again in a moment.",
  fault:
    "Something went wrong in the builder, not anything you did. Nothing was changed. Try again.",
  notAPicture:
    "This couldn't be added, because it isn't a picture the builder can use. Nothing was changed. Choose a photo or picture saved as JPEG, PNG, WebP or GIF.",
  pictureDrawing:
    "This picture couldn't be added, because it's a drawing saved as SVG, which the builder can't use. Nothing was changed. Save it as a PNG picture, then add it again.",
  pictureOtherFormat:
    "This picture couldn't be added, because it's saved in a format the builder can't use. Nothing was changed. Save it as JPEG or PNG, then add it again.",
  pictureJpegKind:
    "This picture couldn't be added, because it's a JPEG saved in a way the builder doesn't accept. Nothing was changed. Save it again as an ordinary JPEG, or as a PNG, then add it again.",
  pictureDamaged:
    "This picture couldn't be added, because it's damaged or wasn't copied in full. Nothing was changed. Check that it opens on your computer, then add it again.",
  unknownPicture:
    "This picture couldn't be found in this site. It may have been removed. Reload the page to see your site as it's saved.",
  pictureFrameTooLarge:
    "This picture couldn't be added, because part of it is drawn far outside its edges, further than the builder can take. Nothing was changed. Open it in a program that edits pictures, save it again, then add it again.",
  pictureLost:
    "This picture couldn't be shown, because the copy the builder keeps of it is missing or damaged. Your site hasn't changed. Add the picture again from your computer.",
  versionPictureLost:
    "A new site couldn't be made from this version, because the copy the builder keeps of a picture in it is missing or damaged. Nothing was changed. Choose another version.",
} as const;

const wholeNumber = new Intl.NumberFormat("en-GB", { maximumFractionDigits: 0 });
const oneDecimal = new Intl.NumberFormat("en-GB", { maximumFractionDigits: 1 });

/** A picture over the store's limit in bytes, said in megabytes as people know them from their computers. */
export function pictureTooBig(limit: number): string {
  const megabytes = oneDecimal.format(limit / (1024 * 1024));
  return `This picture is too big to add: a picture can be up to ${megabytes} MB. Nothing was changed. Save a smaller copy of it, then add it again.`;
}

/** A picture over the store's limit in pixels: on one side, or in all. */
export function pictureTooManyPixels(side: number, pixels: number): string {
  const millions = oneDecimal.format(pixels / 1_000_000);
  return `This picture has too many pixels to add: a picture can be up to ${wholeNumber.format(side)} pixels wide or tall, and ${millions} million pixels in all. Nothing was changed. Save a smaller copy of it, then add it again.`;
}

export const notices = {
  changeSetAside: {
    code: "change-set-aside",
    message:
      "The last change wasn't saved, because the builder stopped before it finished. Your site is as it was before that change.",
  },
  historyReset: {
    code: "history-reset",
    message:
      "Part of this site's history of changes was damaged, so changes made before now can't be undone. Your site itself hasn't changed, and any versions you saved are still there.",
  },
  historyLong: {
    code: "history-long",
    message:
      "This site's history of changes is nearly full. Save a version soon: once it's full, you'll carry on from a version in a new site.",
  },
} as const satisfies Record<string, StoreNotice>;

export function versionsUnreadable(count: number): StoreNotice {
  return {
    code: "version-unreadable",
    message:
      count === 1
        ? "One saved version couldn't be opened, so it isn't listed. Your site and your other versions are fine."
        : `${count} saved versions couldn't be opened, so they aren't listed. Your site and your other versions are fine.`,
  };
}

export function storeError(code: StoreErrorCode, message: string, detail?: string): StoreError {
  return detail === undefined ? { code, message } : { code, message, detail };
}

/** A refusal by the history, passed on whole. */
export function refused(error: TransactionError): StoreError {
  return { code: "refused", message: error.message, transaction: error };
}

/** The system's own words for an error, for the server's log: its code and the step, never its path. */
export function detailOf(step: string, error: unknown): string {
  const code =
    typeof error === "object" && error !== null && "code" in error && typeof error.code === "string"
      ? error.code
      : error instanceof Error
        ? error.name
        : typeof error;
  return `${step}: ${code}`;
}

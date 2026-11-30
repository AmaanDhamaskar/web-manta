// What each route takes, as Zod schemas built from the site model's own (so a
// problem names the field in the person's words), and the readers of a route's
// params and query. Everything is checked here before the store is called.

import {
  assetTypes,
  field,
  historyLimits,
  projectIdSchema,
  siteSchema,
  transactionMetaSchema,
  versionIdSchema,
  versionNameSchema,
  type AssetType,
  type ProjectId,
  type VersionId,
} from "@builder/site-model";
import * as z from "zod";

import { messages as storeMessages } from "../store/messages";
import { bodyLimits, checked, readJsonBody, type JsonRead } from "./body";
import type { ApiError } from "./errors";
import { routeMessages } from "./messages";

// ---------------------------------------------------------------------------
// Params: an id that isn't one is not found, before any path is built from it
// ---------------------------------------------------------------------------

const projectParams = z.strictObject({ projectId: projectIdSchema });
const versionParams = z.strictObject({ projectId: projectIdSchema, versionId: versionIdSchema });

const unknownProject: ApiError = { code: "unknown-project", message: storeMessages.unknownProject };
const unknownVersion: ApiError = { code: "unknown-version", message: storeMessages.unknownVersion };
const unknownPicture: ApiError = { code: "unknown-picture", message: storeMessages.unknownPicture };

export type ParamsRead<T> = { ok: true; value: T } | { ok: false; error: ApiError };

export function projectParam(params: unknown): ParamsRead<ProjectId> {
  const read = projectParams.safeParse(params);
  return read.success
    ? { ok: true, value: read.data.projectId }
    : { ok: false, error: unknownProject };
}

export function versionParam(
  params: unknown,
): ParamsRead<{ projectId: ProjectId; versionId: VersionId }> {
  const project = projectParam(
    typeof params === "object" && params !== null && "projectId" in params
      ? { projectId: params.projectId }
      : params,
  );
  if (!project.ok) return project;
  const read = versionParams.safeParse(params);
  return read.success ? { ok: true, value: read.data } : { ok: false, error: unknownVersion };
}

const extensionTypes = new Map<string, AssetType>(
  Object.entries(assetTypes).map(([type, extension]) => [extension, type as AssetType]),
);

const pictureParams = z.strictObject({
  projectId: projectIdSchema,
  file: z.string().regex(/^[0-9a-f]{64}\.(?:jpg|png|webp|gif)$/u),
});

/** A picture's address, `<hash>.<ext>`: the hash, and the type its extension names. */
export function pictureParam(
  params: unknown,
): ParamsRead<{ projectId: ProjectId; hash: string; type: AssetType }> {
  const project = projectParam(
    typeof params === "object" && params !== null && "projectId" in params
      ? { projectId: params.projectId }
      : params,
  );
  if (!project.ok) return project;
  const read = pictureParams.safeParse(params);
  if (!read.success) return { ok: false, error: unknownPicture };
  const [hash = "", extension = ""] = read.data.file.split(".");
  const type = extensionTypes.get(extension);
  if (type === undefined) return { ok: false, error: unknownPicture };
  return { ok: true, value: { projectId: read.data.projectId, hash, type } };
}

// ---------------------------------------------------------------------------
// Queries: each key once; a route that takes none takes none
// ---------------------------------------------------------------------------

/** The query as an object; a key given twice becomes a list, which no schema here takes. */
function queryObject(url: string): Record<string, string | string[]> {
  const query: Record<string, string | string[]> = {};
  for (const [key, text] of new URL(url).searchParams) {
    const before = Object.hasOwn(query, key) ? query[key] : undefined;
    query[key] =
      before === undefined ? text : [...(Array.isArray(before) ? before : [before]), text];
  }
  return query;
}

/**
 * The query checked against `schema`. A key the route doesn't take is told in
 * words about the address, whatever the route (the site model's words for an
 * extra key name "this change" or "this site", which a query isn't); a value
 * the route does take keeps its field's own words ("“File name” is too long…").
 */
export function readQuery<T extends z.ZodType>(url: string, schema: T): JsonRead<z.output<T>> {
  const read = checked(schema, queryObject(url), "change");
  if (read.ok) return read;
  const problems = (read.error.problems ?? []).map((problem) =>
    problem.field === undefined ? { ...problem, message: routeMessages.addressExtra } : problem,
  );
  const message = problems[0]?.message ?? routeMessages.addressExtra;
  return { ok: false, error: { ...read.error, message, problems } };
}

/** A route that takes no query. */
export const noQuery = z.strictObject({});

/** The longest picture name taken in the query; the store tidies it further to what a site holds. */
export const pictureNameLength = 1000;

export const pictureQuery = z.strictObject({
  name: field(z.string().min(1).max(pictureNameLength), {
    label: "File name",
    help: "The name of the picture file on your computer.",
  }).exactOptional(),
});

// ---------------------------------------------------------------------------
// Bodies
// ---------------------------------------------------------------------------

/**
 * A new site: its name and the person's brief, with a language ("en-GB" unless
 * given) and a look (the starting look unless given). The route builds the site
 * with `createEmptySite`; a whole site can't be posted, so no site with pictures
 * whose files the project doesn't have can be made this way.
 */
export const newProjectBody = z.strictObject({
  name: siteSchema.shape.name,
  language: siteSchema.shape.language.exactOptional(),
  brief: siteSchema.shape.brief,
  brand: siteSchema.shape.brand.exactOptional(),
});

/** Always the owner: the AI's changes are made on the server (M3), never posted. */
const ownerOnly = z.custom<"owner">((value) => value === "owner", {
  message: routeMessages.changeOnlyOwner,
});

/**
 * A change, as the owner made it: a label and its operations, and `final` only
 * when the owner confirmed it can't be undone. The id and time are the store's;
 * a summary and a run are the AI's; none of them may be sent. The operations
 * are read by the history, one by one, with its own words for each.
 */
export const changeBody = z.strictObject({
  actor: ownerOnly.exactOptional(),
  label: transactionMetaSchema.shape.label,
  ops: field(z.array(z.unknown()).max(historyLimits.ops), {
    label: "Changes",
    help: "The changes this step makes, in order.",
  }),
  final: transactionMetaSchema.shape.final,
});

export const newVersionBody = z.strictObject({ name: versionNameSchema });

/** Bringing a version back: `final` only when the owner confirmed it can't be undone. */
export const restoreBody = z.strictObject({ final: transactionMetaSchema.shape.final });

/** Undo and redo take nothing. */
export const emptyBody = z.strictObject({});

/** A body that may be left out, or be `{}` as JSON, and nothing else (undo, redo, delete). */
export function emptyBodyOrNothing(request: Request): Promise<JsonRead<Record<string, never>>> {
  return readJsonBody(request, emptyBody, {
    limit: bodyLimits.small,
    tooLarge: routeMessages.requestTooLarge,
    optional: true,
    subject: "change",
  });
}

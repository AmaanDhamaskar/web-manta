// POST /api/projects/:projectId/undo: undoes the last change in effect, as a new transaction in the history.

import { projectStore } from "@/server/http/project-store";
import { emptyBodyOrNothing, noQuery, projectParam, readQuery } from "@/server/http/requests";
import { failed, fromResult, notAllowed, options, route } from "@/server/http/route";

const path = "/api/projects/[projectId]/undo";

export const POST = route(`POST ${path}`, async (request, params) => {
  const id = projectParam(params);
  if (!id.ok) return failed(id.error);
  const query = readQuery(request.url, noQuery);
  if (!query.ok) return failed(query.error);
  const body = await emptyBodyOrNothing(request);
  if (!body.ok) return failed(body.error);
  return fromResult(await projectStore().undo(id.value));
});

const allowed = ["POST"];
export const OPTIONS = options(allowed);
export const GET = notAllowed(path, allowed);
export const PUT = notAllowed(path, allowed);
export const PATCH = notAllowed(path, allowed);
export const DELETE = notAllowed(path, allowed);

// GET /api/projects/:projectId: the project as it is now, with what undo and redo would do.
// DELETE /api/projects/:projectId: takes it out of the list (the store keeps it in its trash).

import { projectStore } from "@/server/http/project-store";
import { emptyBodyOrNothing, noQuery, projectParam, readQuery } from "@/server/http/requests";
import { failed, fromResult, notAllowed, options, route } from "@/server/http/route";

const path = "/api/projects/[projectId]";

export const GET = route(`GET ${path}`, async (request, params) => {
  const id = projectParam(params);
  if (!id.ok) return failed(id.error);
  const query = readQuery(request.url, noQuery);
  if (!query.ok) return failed(query.error);
  return fromResult(await projectStore().readProject(id.value));
});

export const DELETE = route(`DELETE ${path}`, async (request, params) => {
  const id = projectParam(params);
  if (!id.ok) return failed(id.error);
  const query = readQuery(request.url, noQuery);
  if (!query.ok) return failed(query.error);
  const body = await emptyBodyOrNothing(request);
  if (!body.ok) return failed(body.error);
  return fromResult(await projectStore().deleteProject(id.value));
});

const allowed = ["GET", "DELETE"];
export const OPTIONS = options(allowed);
export const POST = notAllowed(path, allowed);
export const PUT = notAllowed(path, allowed);
export const PATCH = notAllowed(path, allowed);

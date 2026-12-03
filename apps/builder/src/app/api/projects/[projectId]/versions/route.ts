// GET /api/projects/:projectId/versions: the saved versions, newest first.
// POST /api/projects/:projectId/versions: saves the site as it is now, under the person's name for it.

import { bodyLimits, readJsonBody } from "@/server/http/body";
import { routeMessages } from "@/server/http/messages";
import { projectStore } from "@/server/http/project-store";
import { newVersionBody, noQuery, projectParam, readQuery } from "@/server/http/requests";
import { failed, fromResult, notAllowed, options, route } from "@/server/http/route";

const path = "/api/projects/[projectId]/versions";

export const GET = route(`GET ${path}`, async (request, params) => {
  const id = projectParam(params);
  if (!id.ok) return failed(id.error);
  const query = readQuery(request.url, noQuery);
  if (!query.ok) return failed(query.error);
  return fromResult(await projectStore().listVersions(id.value));
});

export const POST = route(`POST ${path}`, async (request, params) => {
  const id = projectParam(params);
  if (!id.ok) return failed(id.error);
  const query = readQuery(request.url, noQuery);
  if (!query.ok) return failed(query.error);
  const body = await readJsonBody(request, newVersionBody, {
    limit: bodyLimits.small,
    tooLarge: routeMessages.requestTooLarge,
    subject: "change",
  });
  if (!body.ok) return failed(body.error);
  return fromResult(await projectStore().createVersion(id.value, { name: body.value.name }), 201);
});

const allowed = ["GET", "POST"];
export const OPTIONS = options(allowed);
export const PUT = notAllowed(path, allowed);
export const PATCH = notAllowed(path, allowed);
export const DELETE = notAllowed(path, allowed);

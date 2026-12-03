// POST /api/projects/:projectId/versions/:versionId/restore: brings the version
// back, as a transaction in the history; `final` only when the request says so.

import { bodyLimits, readJsonBody } from "@/server/http/body";
import { routeMessages } from "@/server/http/messages";
import { projectStore } from "@/server/http/project-store";
import { noQuery, readQuery, restoreBody, versionParam } from "@/server/http/requests";
import { failed, fromResult, notAllowed, options, route } from "@/server/http/route";

const path = "/api/projects/[projectId]/versions/[versionId]/restore";

export const POST = route(`POST ${path}`, async (request, params) => {
  const ids = versionParam(params);
  if (!ids.ok) return failed(ids.error);
  const query = readQuery(request.url, noQuery);
  if (!query.ok) return failed(query.error);
  const body = await readJsonBody(request, restoreBody, {
    limit: bodyLimits.small,
    tooLarge: routeMessages.requestTooLarge,
    optional: true,
    subject: "change",
  });
  if (!body.ok) return failed(body.error);
  const { projectId, versionId } = ids.value;
  const input = body.value.final === true ? { final: true as const } : {};
  return fromResult(await projectStore().restoreVersion(projectId, versionId, input));
});

const allowed = ["POST"];
export const OPTIONS = options(allowed);
export const GET = notAllowed(path, allowed);
export const PUT = notAllowed(path, allowed);
export const PATCH = notAllowed(path, allowed);
export const DELETE = notAllowed(path, allowed);

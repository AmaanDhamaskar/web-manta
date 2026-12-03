// POST /api/projects/:projectId/versions/:versionId/new-project: a new site
// holding the version's site, with a fresh history and its pictures' files
// copied across. The way on from a full history or a damaged site, which the
// store's messages point to.

import { projectStore } from "@/server/http/project-store";
import { emptyBodyOrNothing, noQuery, readQuery, versionParam } from "@/server/http/requests";
import { failed, fromResult, notAllowed, options, route } from "@/server/http/route";

const path = "/api/projects/[projectId]/versions/[versionId]/new-project";

export const POST = route(`POST ${path}`, async (request, params) => {
  const ids = versionParam(params);
  if (!ids.ok) return failed(ids.error);
  const query = readQuery(request.url, noQuery);
  if (!query.ok) return failed(query.error);
  const body = await emptyBodyOrNothing(request);
  if (!body.ok) return failed(body.error);
  const { projectId, versionId } = ids.value;
  return fromResult(await projectStore().createProjectFromVersion(projectId, versionId), 201);
});

const allowed = ["POST"];
export const OPTIONS = options(allowed);
export const GET = notAllowed(path, allowed);
export const PUT = notAllowed(path, allowed);
export const PATCH = notAllowed(path, allowed);
export const DELETE = notAllowed(path, allowed);

// POST /api/projects/:projectId/transactions: a change the owner made, applied and recorded.

import { bodyLimits, readJsonBody } from "@/server/http/body";
import { routeMessages } from "@/server/http/messages";
import { projectStore } from "@/server/http/project-store";
import { changeBody, noQuery, projectParam, readQuery } from "@/server/http/requests";
import { failed, fromResult, notAllowed, options, route } from "@/server/http/route";
import { messages as storeMessages } from "@/server/store/messages";

const path = "/api/projects/[projectId]/transactions";

const addsPicture = (op: unknown): boolean =>
  typeof op === "object" && op !== null && "type" in op && op.type === "addAsset";

export const POST = route(`POST ${path}`, async (request, params) => {
  const id = projectParam(params);
  if (!id.ok) return failed(id.error);
  const query = readQuery(request.url, noQuery);
  if (!query.ok) return failed(query.error);
  const body = await readJsonBody(request, changeBody, {
    limit: bodyLimits.change,
    tooLarge: storeMessages.changeTooLarge,
    subject: "change",
  });
  if (!body.ok) return failed(body.error);
  const { label, ops, final } = body.value;
  // A picture comes in through the picture route only, which stores its file first.
  if (ops.some(addsPicture)) {
    return failed({ code: "invalid-request", message: routeMessages.pictureNotAChange });
  }
  // The owner's, always; `final` only when the request says so.
  const change =
    final === true
      ? { actor: "owner" as const, label, ops, final }
      : { actor: "owner" as const, label, ops };
  return fromResult(await projectStore().applyTransaction(id.value, change));
});

const allowed = ["POST"];
export const OPTIONS = options(allowed);
export const GET = notAllowed(path, allowed);
export const PUT = notAllowed(path, allowed);
export const PATCH = notAllowed(path, allowed);
export const DELETE = notAllowed(path, allowed);

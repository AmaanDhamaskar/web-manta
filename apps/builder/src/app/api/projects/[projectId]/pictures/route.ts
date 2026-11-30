// POST /api/projects/:projectId/pictures?name=<the file's name>: adds a picture
// from the request's body, its bytes exactly as on the person's computer. The
// type and size are read from the bytes; the name is only shown.

import { readBody } from "@/server/http/body";
import { routeMessages } from "@/server/http/messages";
import { projectStore } from "@/server/http/project-store";
import { pictureQuery, projectParam, readQuery } from "@/server/http/requests";
import { failed, fromResult, notAllowed, options, route } from "@/server/http/route";
import { storeLimits } from "@/server/store";
import { pictureTooBig } from "@/server/store/messages";

const path = "/api/projects/[projectId]/pictures";

/**
 * The upload is sent as raw bytes: `application/octet-stream` or a picture's
 * own type. The type sent is not used to decide anything; it only keeps a web
 * form (which can send only its own three types) from posting here.
 */
function saysBytes(headers: Headers): boolean {
  const media = (headers.get("content-type") ?? "").split(";")[0]?.trim().toLowerCase() ?? "";
  return media === "application/octet-stream" || /^image\/[a-z0-9.+-]+$/u.test(media);
}

export const POST = route(`POST ${path}`, async (request, params) => {
  const id = projectParam(params);
  if (!id.ok) return failed(id.error);
  const query = readQuery(request.url, pictureQuery);
  if (!query.ok) return failed(query.error);
  if (!saysBytes(request.headers)) {
    await request.body?.cancel().catch(() => undefined);
    return failed({ code: "unsupported-content", message: routeMessages.unsupportedContent });
  }
  // The store's own limit, before and while reading: the bytes are held once.
  const read = await readBody(request, storeLimits.pictureBytes);
  if (!read.ok) {
    return failed(
      read.reason === "too-large"
        ? { code: "too-large", message: pictureTooBig(storeLimits.pictureBytes) }
        : { code: "unreadable-request", message: routeMessages.unreadable },
    );
  }
  const added = await projectStore().addPicture(id.value, {
    bytes: read.bytes,
    name: query.value.name ?? "",
  });
  return fromResult(added, 201);
});

const allowed = ["POST"];
export const OPTIONS = options(allowed);
export const GET = notAllowed(path, allowed);
export const PUT = notAllowed(path, allowed);
export const PATCH = notAllowed(path, allowed);
export const DELETE = notAllowed(path, allowed);

// GET /api/projects/:projectId/pictures/:hash.:ext: a picture's file, byte for
// byte as uploaded, with the type decided from its bytes then. The address
// names the picture by its hash, so the answer never changes: it is cached for
// good, and a browser that has it is answered 304.

import { messages as storeMessages } from "@/server/store/messages";
import { projectStore } from "@/server/http/project-store";
import { noQuery, pictureParam, readQuery } from "@/server/http/requests";
import { failed, fromResult, notAllowed, options, route } from "@/server/http/route";

const path = "/api/projects/[projectId]/pictures/[file]";

/** Whether `If-None-Match` names this picture (or anything, `*`): weak tags compare equal, as the header allows. */
function alreadyHas(headers: Headers, etag: string): boolean {
  const given = headers.get("if-none-match");
  if (given === null) return false;
  return given
    .split(",")
    .map((tag) => tag.trim().replace(/^W\//u, ""))
    .some((tag) => tag === "*" || tag === etag);
}

export const GET = route(`GET ${path}`, async (request, params) => {
  const picture = pictureParam(params);
  if (!picture.ok) return failed(picture.error);
  const query = readQuery(request.url, noQuery);
  if (!query.ok) return failed(query.error);
  const { projectId, hash, type } = picture.value;
  // Read, and checked against its size and hash, even for a 304: the store
  // has no way to say a project holds a picture without reading it (and
  // opening the project's view would use up its notices).
  const read = await projectStore().readPicture(projectId, hash);
  if (!read.ok) return fromResult(read);
  // The extension must name the type the picture was stored as: any other is not found.
  if (read.value.type !== type) {
    return failed({ code: "unknown-picture", message: storeMessages.unknownPicture });
  }
  const etag = `"${read.value.hash}"`;
  const headers = {
    ETag: etag,
    "Cache-Control": "private, max-age=31536000, immutable",
    "X-Content-Type-Options": "nosniff",
    "Content-Security-Policy": "default-src 'none'; sandbox",
  };
  if (alreadyHas(request.headers, etag)) {
    return { kind: "response", response: new Response(null, { status: 304, headers }) };
  }
  const { data } = read.value;
  // A view of the bytes read, not a copy. They were read into a Buffer of
  // their own (never a shared one), which the Response body type needs said.
  const body = new Uint8Array(data.buffer as ArrayBuffer, data.byteOffset, data.byteLength);
  return {
    kind: "response",
    response: new Response(body, {
      status: 200,
      headers: { ...headers, "Content-Type": type, "Content-Length": String(read.value.bytes) },
    }),
  };
});

const allowed = ["GET"];
export const OPTIONS = options(allowed);
export const POST = notAllowed(path, allowed);
export const PUT = notAllowed(path, allowed);
export const PATCH = notAllowed(path, allowed);
export const DELETE = notAllowed(path, allowed);

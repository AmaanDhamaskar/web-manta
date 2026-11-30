// Any other address under /api/projects/:projectId/: not found, in the API's
// own error shape rather than Next.js's page. The routes beside it (static
// segments) are matched before this one.

import { routeMessages } from "@/server/http/messages";
import { failed, route } from "@/server/http/route";

const path = "/api/projects/[projectId]/[...rest]";

const notFound = (method: string) =>
  route(`${method} ${path}`, () =>
    Promise.resolve(failed({ code: "not-found", message: routeMessages.notFound })),
  );

export const GET = notFound("GET");
export const POST = notFound("POST");
export const PUT = notFound("PUT");
export const PATCH = notFound("PATCH");
export const DELETE = notFound("DELETE");

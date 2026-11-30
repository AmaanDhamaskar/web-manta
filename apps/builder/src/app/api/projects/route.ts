// GET /api/projects: every project, newest first.
// POST /api/projects: a new site from the person's brief (docs/architecture.md, "The project API").

import { createEmptySite } from "@builder/site-model";

import { blockRegistry, startingBrand } from "@/server/blocks";
import { bodyLimits, readJsonBody } from "@/server/http/body";
import { cut } from "@/server/http/errors";
import { routeMessages } from "@/server/http/messages";
import { projectStore } from "@/server/http/project-store";
import { cryptoRandom } from "@/server/http/random";
import { newProjectBody, noQuery, readQuery } from "@/server/http/requests";
import { failed, fromResult, notAllowed, options, route } from "@/server/http/route";

const path = "/api/projects";

/** The language a new site is written in when none is given. */
const defaultLanguage = "en-GB";

export const GET = route(`GET ${path}`, async (request) => {
  const query = readQuery(request.url, noQuery);
  if (!query.ok) return failed(query.error);
  return fromResult(await projectStore().listProjects());
});

export const POST = route(`POST ${path}`, async (request) => {
  const query = readQuery(request.url, noQuery);
  if (!query.ok) return failed(query.error);
  const body = await readJsonBody(request, newProjectBody, {
    limit: bodyLimits.small,
    tooLarge: routeMessages.requestTooLarge,
    subject: "site",
  });
  if (!body.ok) return failed(body.error);
  const { name, language, brief, brand } = body.value;
  const site = createEmptySite(brief, {
    name,
    language: language ?? defaultLanguage,
    brand: brand ?? startingBrand(),
    registry: blockRegistry(),
    random: cryptoRandom,
  });
  if (!site.ok) {
    const problems = cut(site.error.problems);
    return failed({
      code: "invalid-request",
      message: site.error.message,
      problems: problems.kept,
      moreProblems: problems.more,
    });
  }
  return fromResult(await projectStore().createProject({ site: site.value }), 201);
});

const allowed = ["GET", "POST"];
export const OPTIONS = options(allowed);
export const PUT = notAllowed(path, allowed);
export const PATCH = notAllowed(path, allowed);
export const DELETE = notAllowed(path, allowed);

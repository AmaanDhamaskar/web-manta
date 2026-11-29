import { parseWith, type Problem } from "./problems";
import type { Result } from "./result";
import { siteSchema, type Site } from "./site";

/**
 * Parses a whole site (from disk, or from a request) against the site schema,
 * or returns its problems in plain language. Section properties are not checked
 * here: that needs a registry (`validateSection`). The value is read as a site
 * being opened, so a fault is explained in those words.
 */
export const parseSite = (value: unknown): Result<Site, Problem[]> =>
  parseWith(siteSchema, value, "site", "open");

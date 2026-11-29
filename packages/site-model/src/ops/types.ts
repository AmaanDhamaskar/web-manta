import type { BlockRegistry } from "../registry";
import type { Result } from "../schema/result";
import type { Site } from "../schema/site";
import type { OpError } from "./errors";
import type { Actor, Op, OpOf, OpType } from "./schema";

/** What an operation is applied with. */
export interface OpContext {
  registry: BlockRegistry;
  actor: Actor;
}

/** A new site, and the operations that, applied to it in order, give back the site before. */
export interface Applied {
  site: Site;
  inverse: Op[];
}

export type OpResult = Result<Applied, OpError>;

/**
 * Applies one type of operation to a trusted site. The operation has been read
 * (`readOp`); the handler checks it against the site and returns a new site,
 * never changing the one given.
 */
export type OpHandler<T extends OpType> = (site: Site, op: OpOf<T>, context: OpContext) => OpResult;

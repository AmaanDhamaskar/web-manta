// One shape for every error the project API answers with (docs/architecture.md,
// "The project API"): `{ "error": { code, message, … } }`, the message written
// for the person. A store error is passed on with its code and message; its
// `detail` is for the server's log and never leaves here. A refusal by the
// history is passed on with its own code, the operation it names, and its lists
// cut to `listCut` entries with a count of the rest. No file path, stack, system
// text or id the client did not send is put in an error.

import type {
  FailedOp,
  InvariantProblem,
  OpError,
  Problem,
  StoreError,
  StoreErrorCode,
  TransactionError,
  TransactionErrorCode,
} from "@builder/site-model";

/** The route's own codes, beside the store's. */
export type RouteErrorCode =
  /** The body isn't JSON, isn't UTF-8, or its declared length can't be read. */
  | "unreadable-request"
  /** The params, the query or the body read, but are not what the route takes (`problems`). */
  | "invalid-request"
  /** A JSON route was sent something else (a form, say), or the upload something not a picture's bytes. */
  | "unsupported-content"
  /** The request came from another site (`server/origin.ts`). */
  | "other-origin"
  /** The route doesn't do that method. */
  | "method-not-allowed"
  /** No route has that address under `/api/projects`. */
  | "not-found";

export type ApiErrorCode = StoreErrorCode | RouteErrorCode;

/** How many entries of a list an error carries; the rest are counted. */
export const listCut = 20;

/** The HTTP status of each code. One status per code, whichever route answers it. */
export const statusOf: Readonly<Record<ApiErrorCode, number>> = {
  "unreadable-request": 400,
  "invalid-request": 400,
  "other-origin": 403,
  "unknown-project": 404,
  "unknown-version": 404,
  "unknown-picture": 404,
  "not-found": 404,
  "method-not-allowed": 405,
  "damaged-project": 409,
  "damaged-version": 409,
  "newer-format": 409,
  "history-full": 409,
  refused: 409,
  "too-large": 413,
  "unsupported-content": 415,
  "unsupported-picture": 415,
  "damaged-picture": 422,
  fault: 500,
  "storage-failed": 503,
};

/** A problem with what was sent: where, what is wrong, and the field's label. */
export type SentProblem = Pick<Problem, "code" | "path" | "message" | "field">;

/** `applyOp`'s error, its problems cut. */
export interface CutOpError extends Omit<OpError, "problems"> {
  problems: SentProblem[];
  moreProblems: number;
}

/** The history's refusal: its own code, the operation it names, and its lists cut. */
export interface Refusal {
  code: TransactionErrorCode;
  failed?: Omit<FailedOp, "error"> & { error: CutOpError };
  problems: InvariantProblem[];
  moreProblems: number;
  input?: SentProblem[];
  moreInput?: number;
}

export interface ApiError {
  code: ApiErrorCode;
  /** For the person: what happened, then what to do. */
  message: string;
  /** For `invalid-request`: what is wrong with what was sent. */
  problems?: SentProblem[];
  moreProblems?: number;
  /** For `refused`: the history's own error. */
  refusal?: Refusal;
}

export interface ApiErrorBody {
  error: ApiError;
}

/** The first `listCut` entries, and how many more there are. */
export function cut<T>(list: readonly T[]): { kept: T[]; more: number } {
  return { kept: list.slice(0, listCut), more: Math.max(0, list.length - listCut) };
}

/** Only the parts of a problem a client is given (a problem is plain data; this keeps it so). */
const sentProblem = (problem: Problem): SentProblem => {
  const kept: SentProblem = { code: problem.code, path: problem.path, message: problem.message };
  if (problem.field !== undefined) kept.field = problem.field;
  return kept;
};

/** Problems found in what was sent, as `invalid-request`: the first one's message, then all of them cut. */
export function invalidRequest(problems: readonly Problem[], fallback: string): ApiError {
  const { kept, more } = cut(problems.map(sentProblem));
  return {
    code: "invalid-request",
    message: problems[0]?.message ?? fallback,
    problems: kept,
    moreProblems: more,
  };
}

function cutOpError(error: OpError): CutOpError {
  const { kept, more } = cut(error.problems.map(sentProblem));
  const result: CutOpError = {
    code: error.code,
    message: error.message,
    path: error.path,
    problems: kept,
    moreProblems: more,
  };
  if (error.field !== undefined) result.field = error.field;
  if (error.node !== undefined) result.node = { kind: error.node.kind, id: error.node.id };
  return result;
}

function refusalOf(error: TransactionError): Refusal {
  const problems = cut(error.problems);
  const refusal: Refusal = {
    code: error.code,
    problems: problems.kept,
    moreProblems: problems.more,
  };
  if (error.failed !== undefined) {
    refusal.failed = {
      index: error.failed.index,
      does: error.failed.does,
      error: cutOpError(error.failed.error),
    };
  }
  if (error.input !== undefined) {
    const input = cut(error.input.map(sentProblem));
    refusal.input = input.kept;
    refusal.moreInput = input.more;
  }
  return refusal;
}

/** A store error as the client is given it: its code and message, and a refusal's error cut; never `detail`. */
export function fromStoreError(error: StoreError): ApiError {
  const sent: ApiError = { code: error.code, message: error.message };
  if (error.code === "refused" && error.transaction !== undefined) {
    sent.refusal = refusalOf(error.transaction);
  }
  return sent;
}

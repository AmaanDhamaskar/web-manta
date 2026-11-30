/**
 * Placeholder from the workspace scaffold (M0-T01). It proves the package can be
 * imported by name; M1 replaces it with the schema, operations and history.
 */
export const siteModelPlaceholder = {
  name: "@builder/site-model",
  uses: [],
} as const;

// Ids and temporary references
export {
  assetIdSchema,
  createRefMapper,
  factIdSchema,
  generatedIdLength,
  idPrefixes,
  idSchemas,
  isAssetId,
  isFactId,
  isIdOf,
  isPageId,
  isSectionId,
  isSiteId,
  isTempRef,
  kindOfId,
  newId,
  pageIdSchema,
  sectionIdSchema,
  seededRandom,
  siteIdSchema,
  systemRandom,
  tempRefSchema,
  transactionIdSchema,
  versionIdSchema,
} from "./ids";
export type {
  AnyId,
  AssetId,
  FactId,
  IdKind,
  IdOf,
  PageId,
  RandomSource,
  RefError,
  RefErrorCode,
  RefMapper,
  SectionId,
  SiteId,
  TakenIds,
  TempRef,
  TransactionId,
  VersionId,
} from "./ids";

// Results and plain-language problems
export { fail, ok } from "./schema/result";
export type { Result } from "./schema/result";
// The only ways in to accepting a value: parseWith, parseSite and validateSection
// (createEmptySite builds on them). Each of the three reads a private copy,
// contains every throw, and compares the result with what was given; the steps
// they are built from (explaining Zod's issues, comparing values) are not offered
// on their own. isSafeLinkAddress and isMissingDescription (below) read a value
// only to answer a question about it: they accept nothing, neither copy nor
// compare, and never throw.
export { parseWith } from "./schema/problems";
export type { Problem, ProblemCode, Purpose, Subject } from "./schema/problems";

// The site
export { limits } from "./schema/limits";
export {
  blockTypeSchema,
  languageSchema,
  layoutIdSchema,
  pageSchema,
  sectionSchema,
  siteSchema,
  slugSchema,
  unconfirmedFactSchema,
} from "./schema/site";
export type { Page, Section, Site, UnconfirmedFact } from "./schema/site";
export { parseSite } from "./schema/parse-site";
export { briefSchema } from "./schema/brief";
export type { Brief } from "./schema/brief";
export { brandColorsSchema, brandSchema, colorSchema, fontIdSchema } from "./schema/brand";
export type { Brand, BrandColors, Color, FontId } from "./schema/brand";
export { assetFileName, assetSchema, assetTypeSchema, assetTypes } from "./schema/asset";
export type { Asset, AssetType } from "./schema/asset";
export { imageSchema, isMissingDescription, linkSchema, richTextSchema } from "./schema/values";
export { emailAddressSchema, isSafeLinkAddress, webAddressSchema } from "./schema/addresses";
export type { EmailAddress, WebAddress } from "./schema/addresses";
export type { Image, Link, LinkTarget, RichText } from "./schema/values";
export {
  getAtPath,
  hasPath,
  pathSchema,
  pathSegmentSchema,
  pathStartsWith,
  pathsEqual,
} from "./schema/path";
export type { Path, PathLookup, PathSegment } from "./schema/path";
export { createEmptySite } from "./schema/empty-site";
export type { EmptySiteError, EmptySiteErrorCode, EmptySiteOptions } from "./schema/empty-site";

// Labels and help text on fields
export { choice, field, readFieldMeta, toLabelledJsonSchema } from "./schema/labels";
export type { ChoicePairs, FieldMeta, FieldOptions, FieldText, ValueKind } from "./schema/labels";
export {
  describeFieldAt,
  describeFields,
  findFieldProblems,
  labelAlong,
  startingValueAt,
} from "./schema/fields";
export type { FieldDescription, FieldKind, FieldProblem } from "./schema/fields";

// Operations: the only way to change a site. `applyOp` returns a new site and the
// operations that undo it; `touches` says which nodes an operation changes;
// `factsClearedBy` lists the details to check an owner's edit clears.
export { applyOp } from "./ops/apply";
export { factsClearedBy } from "./ops/clears";
export { touches } from "./ops/touches";
// Read an operation once, for a scope check and for applying it.
export { readOperation } from "./ops/read-op";
export type { ReadOperation } from "./ops/read-op";
export type { NodeRef } from "./ops/touches";
export type { SectionPlace } from "./ops/locate";
export type { Applied } from "./ops/types";
export type { OpError, OpErrorCode, OpErrorNode } from "./ops/errors";
export {
  actorSchema,
  addAssetOpSchema,
  addPageOpSchema,
  addSectionOpSchema,
  brandPatchSchema,
  briefPatchSchema,
  confirmFactOpSchema,
  duplicateSectionOpSchema,
  flagUnconfirmedOpSchema,
  insertItemOpSchema,
  moveItemOpSchema,
  movePageOpSchema,
  moveSectionOpSchema,
  opSchema,
  opTypes,
  opVariants,
  pagePatchSchema,
  removeAssetOpSchema,
  removeItemOpSchema,
  removePageOpSchema,
  removeSectionOpSchema,
  replaceSharedOpSchema,
  setBrandOpSchema,
  setBriefOpSchema,
  setHiddenOpSchema,
  setLayoutOpSchema,
  setPropOpSchema,
  setSiteLanguageOpSchema,
  setSiteNameOpSchema,
  sharedSlotSchema,
  updatePageOpSchema,
} from "./ops/schema";
export type {
  Actor,
  BrandPatch,
  BriefPatch,
  Op,
  OpOf,
  OpType,
  PagePatch,
  SharedSlot,
} from "./ops/schema";

// Whether a site is whole (`checkInvariants`), what is in a section (the walker:
// every link, picture, bare address and piece of formatted text, found from the
// block's schema), whether a change stays inside what was selected
// (`isWithinScope`), and the contrast between two colours.
export { checkInvariants, maxInvariantProblems } from "./invariants";
export type { InvariantCode, InvariantPlace, InvariantProblem } from "./invariants";
export { walkSection, walkSite } from "./walk";
export type {
  Found,
  FoundEmailAddress,
  FoundLink,
  FoundPicture,
  FoundText,
  FoundWebAddress,
  SectionContents,
} from "./walk";
export { isWithinScope, scopeSchema } from "./scope";
export type { Scope, ScopeAnswer } from "./scope";
export { aaThresholds, contrastRatio, passesAA } from "./color";
export type { ContrastUse } from "./color";

// Transactions and history: all of a transaction's operations or none, checked
// whole at the end; undo and redo as new transactions in a log that is never
// rewritten; a transaction made one operation at a time (an AI turn), which can
// be stopped and keeps what was whole; named versions, brought back by ordinary
// operations.
export { applyTransaction } from "./history/transaction";
export { addOperation, closeTransaction, openTransaction, stopTransaction } from "./history/open";
export type { Added, OpenTransaction, Stopped } from "./history/open";
export { historyCursor, redo, replayTransaction, undo } from "./history/log";
export type { CursorStep, HistoryCursor } from "./history/log";
export { createVersion, restoreVersion } from "./history/versions";
export {
  historyLimits,
  isoTimeSchema,
  parseTransaction,
  parseVersion,
  restoreStampSchema,
  stampSchema,
  transactionKindSchema,
  transactionMetaSchema,
  transactionSchema,
  versionMetaSchema,
  versionNameSchema,
  versionSchema,
} from "./history/schema";
export type {
  RestoreStamp,
  Stamp,
  Transaction,
  TransactionInput,
  TransactionKind,
  TransactionMeta,
  Version,
  VersionMeta,
} from "./history/schema";
export type { FailedOp, TransactionError, TransactionErrorCode } from "./history/errors";

// The project store: the interface the server keeps projects behind, and the
// shapes of its own records. Types and schemas only; the file implementation is
// the app's (apps/builder/src/server/store).
export {
  isProjectId,
  projectIdSchema,
  projectRecordSchema,
  siteRecordSchema,
  storeFormat,
} from "./store";
export type {
  ChangeInput,
  ChangeResult,
  NewPicture,
  NewProject,
  NewVersion,
  PictureAdded,
  PictureFile,
  ProjectId,
  ProjectRecord,
  ProjectStore,
  ProjectSummary,
  ProjectView,
  RestoreInput,
  SiteMigration,
  SiteMigrations,
  StoreError,
  StoreErrorCode,
  StoreNotice,
  StoreNoticeCode,
  VersionList,
  VersionSummary,
} from "./store";

// Blocks and the registry
export {
  createRegistry,
  describeTweak,
  fontChoiceSchema,
  layoutOf,
  placementSchema,
  tweakSchema,
  validateSection,
} from "./registry";
export type {
  BlockDefinition,
  BlockLayout,
  BlockRegistry,
  FontChoice,
  Placement,
  PropsSchema,
  SectionError,
  SectionErrorCode,
  Tweak,
  TweakControl,
} from "./registry";

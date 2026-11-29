/**
 * Upper bounds on what a site may hold, so a runaway AI reply or a damaged file
 * cannot make an unbounded site. Lengths are in characters.
 */
export const limits = {
  siteName: 80,
  language: 35,
  briefDescription: 4000,
  briefField: 200,
  briefGoals: 10,
  briefGoal: 80,
  voiceTone: 200,
  voiceAvoid: 20,
  voiceAvoidItem: 80,
  pages: 30,
  slug: 60,
  pageTitle: 80,
  pageDescription: 300,
  sectionsPerPage: 40,
  blockType: 40,
  layoutId: 40,
  assets: 500,
  assetName: 200,
  assetDimension: 20000,
  assetBytes: 20 * 1024 * 1024,
  unconfirmed: 500,
  factReason: 300,
  linkLabel: 80,
  url: 2000,
  phone: 30,
  email: 254,
  imageAlt: 300,
  imageWanted: 300,
  richText: 5000,
  /** Positions in any one list inside a section, and the largest list position in a path. */
  listItems: 100,
  pathDepth: 16,
  /**
   * Fields the schema readers visit in one schema, nested ones included. A block
   * needs far fewer; a schema that refers to itself several times would otherwise
   * grow exponentially within the depth limit.
   */
  schemaFields: 1000,
} as const;

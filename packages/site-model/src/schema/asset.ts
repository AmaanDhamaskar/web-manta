// What the site keeps about an uploaded picture. The file itself is stored by the
// project store under assets/, named by its content hash; the model holds no bytes.

import * as z from "zod";

import { assetIdSchema } from "../ids";
import { field } from "./labels";
import { limits } from "./limits";

/** The picture formats a site accepts, and the file extension each is stored with. */
export const assetTypes = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
  "image/gif": "gif",
} as const;

export const assetTypeSchema = z.enum(
  Object.keys(assetTypes) as [keyof typeof assetTypes, ...(keyof typeof assetTypes)[]],
);
export type AssetType = z.infer<typeof assetTypeSchema>;

const dimension = z.int().min(1).max(limits.assetDimension);

export const assetSchema = z.strictObject({
  id: assetIdSchema,
  /** SHA-256 of the file's bytes, as 64 lowercase hexadecimal digits. */
  hash: z.string().regex(/^[0-9a-f]{64}$/u),
  /** The file's format, read from its content when it was uploaded. */
  type: assetTypeSchema,
  /** Size in pixels. */
  width: dimension,
  height: dimension,
  /** Size of the file. */
  bytes: z.int().min(1).max(limits.assetBytes),
  /** The file's name when it was uploaded, shown to the owner ("shop-front.jpg"). */
  name: field(z.string().min(1).max(limits.assetName), {
    label: "File name",
    help: "The name of the picture file on your computer when you added it.",
  }),
});

export type Asset = z.infer<typeof assetSchema>;

/** The file name an asset is stored and exported under: its hash and its extension. */
export const assetFileName = (asset: Pick<Asset, "hash" | "type">): string =>
  `${asset.hash}.${assetTypes[asset.type]}`;

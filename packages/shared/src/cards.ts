import { z } from "zod";
import { effectGraphV1Schema } from "./ir";
import { cardCategorySchema, cardTierSchema, elementSchema } from "./types";
import { vfxPresetV1Schema } from "./vfx";

export const CARD_STATUSES = ["draft", "published", "archived"] as const;
export const cardStatusSchema = z.enum(CARD_STATUSES);
export type CardStatus = z.infer<typeof cardStatusSchema>;

export const cardSummarySchema = z.object({
  id: z.string().min(1),
  authorId: z.string().nullable(),
  isOfficial: z.boolean(),
  name: z.string().min(1),
  description: z.string(),
  category: cardCategorySchema,
  element: elementSchema,
  tier: cardTierSchema,
  status: cardStatusSchema,
  costMp: z.number().int().min(0),
  price: z.number().int().min(0),
  drawWeight: z.number().int().min(1).max(100),
  imageAssetId: z.string().nullable(),
  imageUrl: z.string().nullable().optional(),
  imageCardId: z.string().nullable().optional(),
  currentRevisionId: z.string().nullable(),
  currentRevisionNo: z.number().int().min(1),
  balanceScore: z.number().nullable(),
  effectGraph: effectGraphV1Schema,
  vfxPreset: vfxPresetV1Schema.nullable(),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type CardSummary = z.infer<typeof cardSummarySchema>;

export const cardRevisionSchema = z.object({
  id: z.string().min(1),
  cardId: z.string().min(1),
  revisionNo: z.number().int().min(1),
  irVersion: z.number().int().min(1),
  effectGraph: effectGraphV1Schema,
  vfxPreset: vfxPresetV1Schema.nullable(),
  balanceReport: z.unknown(),
  createdBy: z.string().nullable(),
  createdAt: z.string(),
});
export type CardRevision = z.infer<typeof cardRevisionSchema>;

export const createCardInputSchema = z.object({
  name: z.string().min(1).max(80),
  description: z.string().max(400).default(""),
  category: cardCategorySchema,
  element: elementSchema,
  costMp: z.number().int().min(0).default(0),
  price: z.number().int().min(0).max(99).optional(),
  drawWeight: z.number().int().min(1).max(100).optional(),
  imageAssetId: z.string().nullable().optional(),
  imageCardId: z.string().nullable().optional(),
  status: cardStatusSchema.default("draft"),
  effectGraph: effectGraphV1Schema,
  vfxPreset: vfxPresetV1Schema.nullable().optional(),
});
export type CreateCardInput = z.infer<typeof createCardInputSchema>;

export const updateCardInputSchema = z.object({
  name: z.string().min(1).max(80).optional(),
  description: z.string().max(400).optional(),
  category: cardCategorySchema.optional(),
  element: elementSchema.optional(),
  costMp: z.number().int().min(0).optional(),
  price: z.number().int().min(0).optional(),
  drawWeight: z.number().int().min(1).max(100).optional(),
  imageAssetId: z.string().nullable().optional(),
  imageCardId: z.string().nullable().optional(),
  status: cardStatusSchema.optional(),
  effectGraph: effectGraphV1Schema.optional(),
  vfxPreset: vfxPresetV1Schema.nullable().optional(),
});
export type UpdateCardInput = z.infer<typeof updateCardInputSchema>;

export const assetRecordSchema = z.object({
  id: z.string().min(1),
  ownerId: z.string().min(1),
  kind: z.enum(["card_image", "avatar"]),
  objectKey: z.string().min(1),
  mimeType: z.string().min(1),
  width: z.number().int().min(1),
  height: z.number().int().min(1),
  byteSize: z.number().int().min(1),
  sha256: z.string().min(1),
  createdAt: z.string(),
});
export type AssetRecord = z.infer<typeof assetRecordSchema>;

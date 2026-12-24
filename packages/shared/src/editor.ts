import { z } from "zod";
import { effectGraphV1Schema } from "./ir";
import { cardCategorySchema, cardTierSchema, elementSchema } from "./types";
import { vfxPresetV1Schema } from "./vfx";

export const SIMULATE_MODES = ["1v1", "4p"] as const;
export const simulateModeSchema = z.enum(SIMULATE_MODES);
export type SimulateMode = z.infer<typeof simulateModeSchema>;

export const candidateCardSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  description: z.string().default(""),
  category: cardCategorySchema,
  element: elementSchema,
  tier: cardTierSchema.optional(),
  costMp: z.number().int().min(0).default(0),
  costGold: z.number().int().min(0).default(0),
  drawWeight: z.number().int().min(1).max(100).optional(),
  effectGraph: effectGraphV1Schema,
  vfxPreset: vfxPresetV1Schema.nullable().optional(),
});
export type CandidateCard = z.infer<typeof candidateCardSchema>;

export const simulateCardRequestSchema = z.object({
  candidateCard: candidateCardSchema,
  mode: simulateModeSchema.default("1v1"),
  trials: z.number().int().min(1).max(200).default(100),
  seed: z.number().int().optional(),
});
export type SimulateCardRequest = z.infer<typeof simulateCardRequestSchema>;

export const simulateCardResponseSchema = z.object({
  trials: z.number().int().min(1),
  mode: simulateModeSchema,
  avgDamageDealt: z.number(),
  procRateObserved: z.number(),
  winRate: z.number(),
  sampleLogs: z.array(z.string()),
});
export type SimulateCardResponse = z.infer<typeof simulateCardResponseSchema>;

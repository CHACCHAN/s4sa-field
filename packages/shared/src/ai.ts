import { z } from "zod";
import { simulateCardResponseSchema } from "./editor";
import { effectGraphV1Schema } from "./ir";
import { cardCategorySchema, elementSchema } from "./types";
import { vfxPresetV1Schema } from "./vfx";

export const cardPatchProposalSchema = z.object({
  name: z.string().min(1).max(80).optional(),
  description: z.string().max(400).optional(),
  category: cardCategorySchema.optional(),
  element: elementSchema.optional(),
  costMp: z.number().int().min(0).optional(),
  costGold: z.number().int().min(0).optional(),
  effectGraph: effectGraphV1Schema.optional(),
  vfxPreset: vfxPresetV1Schema.nullable().optional(),
  summary: z.string(),
});
export type CardPatchProposal = z.infer<typeof cardPatchProposalSchema>;

export const aiChatMessageSchema = z.object({
  role: z.enum(["user", "assistant", "system"]),
  content: z.string(),
});
export type AiChatMessage = z.infer<typeof aiChatMessageSchema>;

export const aiSseEventSchema = z.discriminatedUnion("type", [
  z.object({
    type: z.literal("token"),
    text: z.string(),
  }),
  z.object({
    type: z.literal("tool_call"),
    name: z.string(),
    args: z.unknown().optional(),
    callId: z.string().optional(),
  }),
  z.object({
    type: z.literal("tool_result"),
    name: z.string(),
    result: z.unknown().optional(),
    callId: z.string().optional(),
  }),
  z.object({
    type: z.literal("proposal"),
    proposal: cardPatchProposalSchema,
    balanceReport: z.unknown().optional(),
    simulation: simulateCardResponseSchema.optional(),
  }),
  z.object({
    type: z.literal("error"),
    code: z.string(),
    message: z.string(),
  }),
  z.object({
    type: z.literal("done"),
    message: z.string().optional(),
  }),
]);
export type AiSseEvent = z.infer<typeof aiSseEventSchema>;

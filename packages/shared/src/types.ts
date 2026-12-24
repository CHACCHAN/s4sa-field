import { z } from "zod";

export const ELEMENTS = ["none", "fire", "water", "wood", "earth", "light", "dark"] as const;
export const elementSchema = z.enum(ELEMENTS);
export type Element = z.infer<typeof elementSchema>;

export const CARD_CATEGORIES = ["weapon", "armor", "miracle", "item", "trade", "status"] as const;
export const cardCategorySchema = z.enum(CARD_CATEGORIES);
export type CardCategory = z.infer<typeof cardCategorySchema>;

export const CARD_TIERS = ["standard", "exception"] as const;
export const cardTierSchema = z.enum(CARD_TIERS);
export type CardTier = z.infer<typeof cardTierSchema>;

export const USER_ROLES = ["player", "admin"] as const;
export const userRoleSchema = z.enum(USER_ROLES);
export type UserRole = z.infer<typeof userRoleSchema>;

export const apiErrorSchema = z.object({
  error: z.object({
    code: z.string(),
    message: z.string(),
    details: z.unknown().optional(),
  }),
});
export type ApiError = z.infer<typeof apiErrorSchema>;

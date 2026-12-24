import { z } from "zod";
import { userRoleSchema } from "./types";

export const sessionPermissionsSchema = z.object({
  canPlayPractice: z.boolean(),
  canPlayOnline: z.boolean(),
  canViewTournaments: z.boolean(),
  canParticipateTournaments: z.boolean(),
  canUseEditor: z.boolean(),
  canUploadAssets: z.boolean(),
});
export type SessionPermissions = z.infer<typeof sessionPermissionsSchema>;

export const guestSessionUserSchema = z.object({
  kind: z.literal("guest"),
  id: z.string(),
  displayName: z.string(),
  role: z.literal("guest"),
  permissions: sessionPermissionsSchema,
  expiresAt: z.string(),
});
export type GuestSessionUser = z.infer<typeof guestSessionUserSchema>;

export const registeredSessionUserSchema = z.object({
  kind: z.literal("registered"),
  id: z.string(),
  authentikSub: z.string(),
  displayName: z.string(),
  avatarAssetId: z.string().nullable(),
  role: userRoleSchema,
  permissions: sessionPermissionsSchema,
});
export type RegisteredSessionUser = z.infer<typeof registeredSessionUserSchema>;

export const sessionUserSchema = z.discriminatedUnion("kind", [
  guestSessionUserSchema,
  registeredSessionUserSchema,
]);
export type SessionUser = z.infer<typeof sessionUserSchema>;

export const authMeResponseSchema = z.object({
  authenticated: z.boolean(),
  user: sessionUserSchema.nullable(),
});
export type AuthMeResponse = z.infer<typeof authMeResponseSchema>;

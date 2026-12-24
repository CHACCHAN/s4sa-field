import { z } from "zod";
import { roomStatusSchema } from "./ws";

export const ROOM_MODES = ["ffa", "team"] as const;
export const roomModeSchema = z.enum(ROOM_MODES);
export type RoomMode = z.infer<typeof roomModeSchema>;

export const roomMemberSchema = z.object({
  playerId: z.string().min(1),
  displayName: z.string().min(1),
  kind: z.enum(["guest", "registered"]),
  teamId: z.string().nullable().optional(),
  ready: z.boolean(),
  isHost: z.boolean(),
  joinedAt: z.string(),
});
export type RoomMember = z.infer<typeof roomMemberSchema>;

export const roomSettingsSchema = z.object({
  mode: roomModeSchema,
  maxPlayers: z.number().int().min(2).max(8),
  allowExceptionCards: z.boolean(),
  rulesetId: z.string().optional(),
  customCardIds: z.array(z.string()).optional(),
});
export type RoomSettings = z.infer<typeof roomSettingsSchema>;

export const roomViewSchema = z.object({
  roomId: z.string().min(1),
  hostPlayerId: z.string().min(1),
  status: roomStatusSchema,
  version: z.number().int().min(0),
  matchId: z.string().nullable(),
  settings: roomSettingsSchema,
  members: z.array(roomMemberSchema),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type RoomView = z.infer<typeof roomViewSchema>;

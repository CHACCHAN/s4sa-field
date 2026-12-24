import { z } from "zod";

export const ROOM_STATUSES = ["waiting", "starting", "playing", "closed"] as const;
export const roomStatusSchema = z.enum(ROOM_STATUSES);
export type RoomStatus = z.infer<typeof roomStatusSchema>;

export const MATCH_PHASES = [
  "turn_start",
  "action_select",
  "target_resolve",
  "defense_prompt",
  "resolution",
  "turn_end",
  "finished",
] as const;
export const matchPhaseSchema = z.enum(MATCH_PHASES);
export type MatchPhase = z.infer<typeof matchPhaseSchema>;

export const TOURNAMENT_STATUSES = ["open", "running", "finished"] as const;
export const tournamentStatusSchema = z.enum(TOURNAMENT_STATUSES);
export type TournamentStatus = z.infer<typeof tournamentStatusSchema>;

export const wsRoomUpdatedSignalSchema = z.object({
  type: z.literal("room.updated"),
  roomId: z.string(),
  version: z.number(),
  status: roomStatusSchema,
  timestamp: z.string(),
});

export const wsMatchUpdatedSignalSchema = z.object({
  type: z.literal("match.updated"),
  matchId: z.string(),
  version: z.number(),
  lastEventSeq: z.number(),
  phase: matchPhaseSchema,
  timestamp: z.string(),
});

export const wsTournamentUpdatedSignalSchema = z.object({
  type: z.literal("tournament.updated"),
  tournamentId: z.string(),
  version: z.number(),
  status: tournamentStatusSchema,
  timestamp: z.string(),
});

export const wsPongSignalSchema = z.object({
  type: z.literal("pong"),
  timestamp: z.string(),
});

export const wsSignalSchema = z.discriminatedUnion("type", [
  wsRoomUpdatedSignalSchema,
  wsMatchUpdatedSignalSchema,
  wsTournamentUpdatedSignalSchema,
  wsPongSignalSchema,
]);
export type WsSignal = z.infer<typeof wsSignalSchema>;

export const wsClientMessageSchema = z.object({
  type: z.literal("ping"),
});
export type WsClientMessage = z.infer<typeof wsClientMessageSchema>;

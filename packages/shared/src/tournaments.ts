import { z } from "zod";
import { tournamentStatusSchema } from "./ws";

export const TOURNAMENT_FORMATS = ["single_elimination", "round_robin"] as const;
export const tournamentFormatSchema = z.enum(TOURNAMENT_FORMATS);
export type TournamentFormat = z.infer<typeof tournamentFormatSchema>;

export const tournamentSummarySchema = z.object({
  id: z.string().min(1),
  hostUserId: z.string().min(1),
  hostDisplayName: z.string().optional(),
  name: z.string().min(1),
  format: tournamentFormatSchema,
  status: tournamentStatusSchema,
  rulesetId: z.string().nullable(),
  maxParticipants: z.number().int().min(2),
  participantCount: z.number().int().min(0),
  startsAt: z.string().nullable(),
  finishedAt: z.string().nullable(),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type TournamentSummary = z.infer<typeof tournamentSummarySchema>;

export const tournamentParticipantSchema = z.object({
  tournamentId: z.string().min(1),
  userId: z.string().min(1),
  displayName: z.string().min(1),
  seed: z.number().int().nullable(),
  finalRank: z.number().int().nullable(),
  joinedAt: z.string(),
});
export type TournamentParticipant = z.infer<typeof tournamentParticipantSchema>;

export const tournamentMatchSchema = z.object({
  id: z.string().min(1),
  tournamentId: z.string().min(1),
  roundNo: z.number().int().min(1),
  slotNo: z.number().int().min(0),
  playerAId: z.string().nullable(),
  playerADisplayName: z.string().nullable().optional(),
  playerBId: z.string().nullable(),
  playerBDisplayName: z.string().nullable().optional(),
  winnerUserId: z.string().nullable(),
  matchRefId: z.string().nullable(),
  status: z.enum(["pending", "ready", "playing", "finished", "bye"]),
  nextMatchId: z.string().nullable().optional(),
});
export type TournamentMatch = z.infer<typeof tournamentMatchSchema>;

export const tournamentDetailSchema = tournamentSummarySchema.extend({
  participants: z.array(tournamentParticipantSchema),
  matches: z.array(tournamentMatchSchema),
});
export type TournamentDetail = z.infer<typeof tournamentDetailSchema>;

export const rankingEntrySchema = z.object({
  userId: z.string().min(1),
  displayName: z.string().min(1),
  avatarAssetId: z.string().nullable().optional(),
  season: z.string().min(1),
  rating: z.number(),
  wins: z.number().int().min(0),
  losses: z.number().int().min(0),
  draws: z.number().int().min(0),
  tournamentWins: z.number().int().min(0),
  rank: z.number().int().min(1).optional(),
  updatedAt: z.string(),
});
export type RankingEntry = z.infer<typeof rankingEntrySchema>;

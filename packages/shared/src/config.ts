import { z } from "zod";

export const publicConfigSchema = z.object({
  appBaseUrl: z.string(),
  auth: z.object({
    authentikEnabled: z.boolean(),
    devMockEnabled: z.boolean(),
    guestSessionTtlSec: z.number(),
  }),
  ai: z.object({
    enabled: z.boolean(),
    devMockEnabled: z.boolean(),
    rateLimitPerMin: z.number(),
  }),
  game: z.object({
    defaultHp: z.number(),
    maxHpCap: z.number(),
    defaultMp: z.number(),
    maxMpCap: z.number(),
    defaultGold: z.number(),
    initialHandSize: z.number(),
    maxHandSize: z.number(),
    turnDraw: z.number(),
    turnIncome: z.number(),
    maxPlayers: z.number(),
    turnTimeoutSec: z.number(),
    defenseTimeoutSec: z.number(),
    engineMaxSteps: z.number(),
    engineMaxChainDepth: z.number(),
  }),
  balance: z.object({
    standardHpRatioCap: z.number(),
    maxStandardPower: z.number(),
    exceptionMaxProcRate: z.number(),
    exceptionMinCost: z.number(),
    exceptionMaxDrawWeight: z.number(),
  }),
  upload: z.object({
    maxBytes: z.number(),
    maxDimension: z.number(),
  }),
  ws: z.object({
    heartbeatIntervalMs: z.number(),
    idleTimeoutMs: z.number(),
  }),
});

export type PublicConfig = z.infer<typeof publicConfigSchema>;

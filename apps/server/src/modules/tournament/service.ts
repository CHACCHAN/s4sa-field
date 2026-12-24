import { randomUUID } from "node:crypto";
import type {
  RankingEntry,
  SessionUser,
  TournamentDetail,
  TournamentFormat,
  TournamentSummary,
  WsSignal,
} from "@s4sa-field/shared";
import { type Logger, serializeError } from "../../infra/logger";
import { type SignalBus, tournamentSignalChannel } from "../../infra/ws-hub";
import type { MatchService } from "../match";
import type { TournamentMatchRowData, TournamentRepository } from "./repository";

export class TournamentError extends Error {
  constructor(
    public readonly status: 400 | 403 | 404 | 409,
    public readonly code: string,
    message: string,
  ) {
    super(message);
    this.name = "TournamentError";
  }
}

export function getCurrentSeason(now = new Date()): string {
  const year = now.getUTCFullYear();
  const quarter = Math.floor(now.getUTCMonth() / 3) + 1;
  return `${year}-Q${quarter}`;
}

export interface TournamentServiceDeps {
  repository: TournamentRepository;
  matchService: MatchService;
  logger: Logger;
  signalBus?: SignalBus;
}

function nextPowerOfTwo(n: number): number {
  let p = 1;
  while (p < n) {
    p *= 2;
  }
  return p;
}

export class TournamentService {
  private readonly versions = new Map<string, number>();

  constructor(private readonly deps: TournamentServiceDeps) {}

  private nextVersion(tournamentId: string): number {
    const next = (this.versions.get(tournamentId) ?? 0) + 1;
    this.versions.set(tournamentId, next);
    return next;
  }

  private async publishUpdated(detail: TournamentDetail): Promise<void> {
    if (!this.deps.signalBus) {
      return;
    }
    const signal: WsSignal = {
      type: "tournament.updated",
      tournamentId: detail.id,
      version: this.nextVersion(detail.id),
      status: detail.status,
      timestamp: new Date().toISOString(),
    };
    try {
      await this.deps.signalBus.publish(tournamentSignalChannel(detail.id), signal);
    } catch (err) {
      this.deps.logger.warn("Failed to publish tournament.updated signal", {
        tournamentId: detail.id,
        error: serializeError(err),
      });
    }
  }

  async listTournaments(): Promise<TournamentSummary[]> {
    return this.deps.repository.listTournaments();
  }

  async getTournament(id: string): Promise<TournamentDetail> {
    const detail = await this.deps.repository.getTournamentDetail(id);
    if (!detail) {
      throw new TournamentError(404, "TOURNAMENT_NOT_FOUND", "Tournament not found");
    }
    return detail;
  }

  async listRankings(season = "all"): Promise<RankingEntry[]> {
    return this.deps.repository.listRankings(season.trim() || "all");
  }

  async createTournament(
    host: SessionUser,
    input: {
      name: string;
      format: TournamentFormat;
      maxParticipants: number;
      rulesetId?: string;
    },
  ): Promise<TournamentDetail> {
    const name = input.name.trim();
    if (name.length === 0 || name.length > 64) {
      throw new TournamentError(400, "INVALID_NAME", "Tournament name must be 1-64 characters");
    }
    const maxParticipants = Math.max(2, Math.min(32, Math.floor(input.maxParticipants)));
    const rulesetId = input.rulesetId ?? (await this.deps.repository.ensureDefaultRulesetId());

    const created = await this.deps.repository.createTournament({
      hostUserId: host.id,
      rulesetId,
      name,
      format: input.format,
      maxParticipants,
    });
    await this.deps.repository.addParticipant(created.id, host.id, host.displayName);

    const detail = await this.getTournament(created.id);
    await this.publishUpdated(detail);
    return detail;
  }

  async joinTournament(user: SessionUser, tournamentId: string): Promise<TournamentDetail> {
    const detail = await this.getTournament(tournamentId);
    if (detail.status !== "open") {
      throw new TournamentError(409, "TOURNAMENT_NOT_OPEN", "Tournament is not accepting entries");
    }
    if (detail.participants.some((p) => p.userId === user.id)) {
      return detail;
    }
    if (detail.participants.length >= detail.maxParticipants) {
      throw new TournamentError(409, "TOURNAMENT_FULL", "Tournament is full");
    }

    await this.deps.repository.addParticipant(tournamentId, user.id, user.displayName);
    const updated = await this.getTournament(tournamentId);
    await this.publishUpdated(updated);
    return updated;
  }

  async startTournament(actor: SessionUser, tournamentId: string): Promise<TournamentDetail> {
    const detail = await this.getTournament(tournamentId);
    if (detail.hostUserId !== actor.id && actor.role !== "admin") {
      throw new TournamentError(403, "HOST_ONLY", "Only the tournament host can start");
    }
    if (detail.status !== "open") {
      throw new TournamentError(409, "TOURNAMENT_ALREADY_STARTED", "Tournament already started");
    }
    if (detail.participants.length < 2) {
      throw new TournamentError(400, "NOT_ENOUGH_PLAYERS", "At least 2 players are required");
    }

    const seeded = [...detail.participants];
    for (let i = 0; i < seeded.length; i++) {
      const p = seeded[i];
      if (p) {
        await this.deps.repository.updateParticipantSeed(tournamentId, p.userId, i + 1);
      }
    }

    const matchesToCreate: TournamentMatchRowData[] = [];

    if (detail.format === "single_elimination") {
      const bracketSize = nextPowerOfTwo(seeded.length);
      const totalRounds = Math.log2(bracketSize);

      // Build all rounds upfront
      const rounds: TournamentMatchRowData[][] = [];
      for (let roundNo = 1; roundNo <= totalRounds; roundNo++) {
        const matchCount = bracketSize / 2 ** roundNo;
        const roundMatches: TournamentMatchRowData[] = [];
        for (let slotNo = 0; slotNo < matchCount; slotNo++) {
          roundMatches.push({
            id: randomUUID(),
            tournamentId,
            roundNo,
            slotNo,
            playerAId: null,
            playerBId: null,
            winnerUserId: null,
            matchRefId: null,
            status: "pending",
          });
        }
        rounds.push(roundMatches);
      }

      // Populate Round 1 with participants and BYEs
      const round1 = rounds[0] ?? [];
      for (let slot = 0; slot < round1.length; slot++) {
        const match = round1[slot];
        if (!match) continue;
        const playerA = seeded[slot]?.userId ?? null;
        const playerB = seeded[bracketSize - 1 - slot]?.userId ?? null;
        match.playerAId = playerA;
        match.playerBId = playerB;

        if (playerA && playerB) {
          match.status = "ready";
        } else if (playerA || playerB) {
          const byeWinner = playerA ?? playerB;
          match.winnerUserId = byeWinner;
          match.status = "bye";
          const nextMatch = rounds[1]?.[Math.floor(slot / 2)];
          if (nextMatch && byeWinner) {
            if (slot % 2 === 0) {
              nextMatch.playerAId = byeWinner;
            } else {
              nextMatch.playerBId = byeWinner;
            }
          }
        }
      }

      // Mark round 2 matches ready if both players filled via BYEs
      const round2 = rounds[1];
      if (round2) {
        for (const match of round2) {
          if (match.playerAId && match.playerBId && match.status === "pending") {
            match.status = "ready";
          }
        }
      }

      for (const round of rounds) {
        matchesToCreate.push(...round);
      }
    } else {
      // Round Robin (circle method / pairwise)
      let roundNo = 1;
      const players = seeded.map((p) => p.userId);
      const list: Array<string | null> =
        players.length % 2 === 0 ? [...players] : [...players, null];
      const n = list.length;
      const numRounds = n - 1;

      for (let r = 0; r < numRounds; r++) {
        let slotNo = 0;
        for (let i = 0; i < n / 2; i++) {
          const pA = list[i] ?? null;
          const pB = list[n - 1 - i] ?? null;
          if (!pA || !pB) {
            continue;
          }
          matchesToCreate.push({
            id: randomUUID(),
            tournamentId,
            roundNo,
            slotNo,
            playerAId: pA,
            playerBId: pB,
            winnerUserId: null,
            matchRefId: null,
            status: "ready",
          });
          slotNo += 1;
        }
        // Rotate all except index 0
        const last = list.pop();
        if (last !== undefined) {
          list.splice(1, 0, last);
        }
        roundNo += 1;
      }
    }

    await this.deps.repository.createMatches(matchesToCreate);
    await this.deps.repository.updateTournamentStatus(tournamentId, "running", {
      startedAt: new Date(),
    });

    const updated = await this.getTournament(tournamentId);
    await this.publishUpdated(updated);
    return updated;
  }

  async startTournamentMatch(
    actor: SessionUser,
    tournamentId: string,
    tournamentMatchId: string,
  ): Promise<{ matchId: string; tournament: TournamentDetail }> {
    const detail = await this.getTournament(tournamentId);
    const match = detail.matches.find((m) => m.id === tournamentMatchId);
    if (!match) {
      throw new TournamentError(404, "MATCH_NOT_FOUND", "Tournament match not found");
    }
    const isHostOrAdmin = detail.hostUserId === actor.id || actor.role === "admin";
    const isParticipant = match.playerAId === actor.id || match.playerBId === actor.id;
    if (!isHostOrAdmin && !isParticipant) {
      throw new TournamentError(403, "FORBIDDEN", "Only participants or host can start this match");
    }
    if (match.matchRefId && match.status === "playing") {
      return { matchId: match.matchRefId, tournament: detail };
    }
    if (!match.playerAId || !match.playerBId) {
      throw new TournamentError(400, "PLAYERS_NOT_DECIDED", "Both players are required to start");
    }
    if (match.status === "finished" || match.status === "bye") {
      throw new TournamentError(409, "MATCH_ALREADY_FINISHED", "Match is already finished");
    }

    const nameA =
      detail.participants.find((p) => p.userId === match.playerAId)?.displayName ?? "Player A";
    const nameB =
      detail.participants.find((p) => p.userId === match.playerBId)?.displayName ?? "Player B";

    const started = await this.deps.matchService.startOnlineMatch({
      mode: "tournament",
      players: [
        { id: match.playerAId, name: nameA, isCpu: false, element: "none" },
        { id: match.playerBId, name: nameB, isCpu: false, element: "none" },
      ],
      tournamentContext: {
        tournamentId,
        tournamentMatchId,
      },
    });

    await this.deps.repository.updateMatch(tournamentMatchId, {
      matchRefId: started.matchId,
      status: "playing",
    });

    const updated = await this.getTournament(tournamentId);
    await this.publishUpdated(updated);
    return { matchId: started.matchId, tournament: updated };
  }

  async reportMatchResult(
    actor: SessionUser | null,
    tournamentId: string,
    tournamentMatchId: string,
    winnerUserId: string | null,
  ): Promise<TournamentDetail> {
    const detail = await this.getTournament(tournamentId);
    const match = detail.matches.find((m) => m.id === tournamentMatchId);
    if (!match) {
      throw new TournamentError(404, "MATCH_NOT_FOUND", "Tournament match not found");
    }

    if (actor) {
      const isHostOrAdmin = detail.hostUserId === actor.id || actor.role === "admin";
      const isParticipant = match.playerAId === actor.id || match.playerBId === actor.id;
      if (!isHostOrAdmin && !isParticipant) {
        throw new TournamentError(403, "FORBIDDEN", "Not allowed to report this match result");
      }
    }

    if (match.status === "finished" || match.status === "bye") {
      return detail;
    }
    if (!match.playerAId || !match.playerBId) {
      throw new TournamentError(400, "PLAYERS_NOT_DECIDED", "Both players are required");
    }
    if (
      winnerUserId !== null &&
      winnerUserId !== match.playerAId &&
      winnerUserId !== match.playerBId
    ) {
      throw new TournamentError(400, "INVALID_WINNER", "Winner must be one of the match players");
    }
    if (detail.format === "single_elimination" && winnerUserId === null) {
      throw new TournamentError(
        400,
        "DRAW_NOT_ALLOWED",
        "Single elimination matches require a winner",
      );
    }

    await this.deps.repository.updateMatch(tournamentMatchId, {
      winnerUserId,
      status: "finished",
    });

    // Update rankings for both "all" and current quarter season
    const seasons = ["all", getCurrentSeason()];
    for (const season of seasons) {
      await this.deps.repository.applyMatchRanking({
        season,
        playerAId: match.playerAId,
        playerBId: match.playerBId,
        winnerUserId,
      });
    }

    if (detail.format === "single_elimination" && winnerUserId) {
      const loserId = winnerUserId === match.playerAId ? match.playerBId : match.playerAId;
      const maxRound = Math.max(...detail.matches.map((m) => m.roundNo));

      if (match.roundNo === maxRound) {
        // Finals finished!
        await this.deps.repository.updateParticipantRank(tournamentId, winnerUserId, {
          finalRank: 1,
        });
        await this.deps.repository.updateParticipantRank(tournamentId, loserId, {
          eliminatedRound: match.roundNo,
          finalRank: 2,
        });
        for (const season of seasons) {
          await this.deps.repository.incrementTournamentWin(season, winnerUserId);
        }
        await this.deps.repository.updateTournamentStatus(tournamentId, "finished", {
          finishedAt: new Date(),
        });
      } else {
        const eliminatedRank = 2 ** (maxRound - match.roundNo) + 1;
        await this.deps.repository.updateParticipantRank(tournamentId, loserId, {
          eliminatedRound: match.roundNo,
          finalRank: eliminatedRank,
        });

        const nextSlot = Math.floor(match.slotNo / 2);
        const nextMatch = detail.matches.find(
          (m) => m.roundNo === match.roundNo + 1 && m.slotNo === nextSlot,
        );
        if (nextMatch) {
          const isTop = match.slotNo % 2 === 0;
          const nextA = isTop ? winnerUserId : nextMatch.playerAId;
          const nextB = isTop ? nextMatch.playerBId : winnerUserId;
          await this.deps.repository.updateMatch(nextMatch.id, {
            playerAId: nextA,
            playerBId: nextB,
            status: nextA && nextB ? "ready" : "pending",
          });
        }
      }
    } else if (detail.format === "round_robin") {
      const refreshed = await this.getTournament(tournamentId);
      const allDone = refreshed.matches.every((m) => m.status === "finished" || m.status === "bye");
      if (allDone) {
        const scores = new Map<string, number>();
        for (const p of refreshed.participants) {
          scores.set(p.userId, 0);
        }
        for (const m of refreshed.matches) {
          if (m.status !== "finished") continue;
          if (m.winnerUserId) {
            scores.set(m.winnerUserId, (scores.get(m.winnerUserId) ?? 0) + 3);
          } else if (m.playerAId && m.playerBId) {
            scores.set(m.playerAId, (scores.get(m.playerAId) ?? 0) + 1);
            scores.set(m.playerBId, (scores.get(m.playerBId) ?? 0) + 1);
          }
        }
        const sorted = [...refreshed.participants].sort(
          (a, b) => (scores.get(b.userId) ?? 0) - (scores.get(a.userId) ?? 0),
        );
        for (let i = 0; i < sorted.length; i++) {
          const p = sorted[i];
          if (p) {
            await this.deps.repository.updateParticipantRank(tournamentId, p.userId, {
              finalRank: i + 1,
            });
          }
        }
        const champion = sorted[0];
        if (champion) {
          for (const season of seasons) {
            await this.deps.repository.incrementTournamentWin(season, champion.userId);
          }
        }
        await this.deps.repository.updateTournamentStatus(tournamentId, "finished", {
          finishedAt: new Date(),
        });
      }
    }

    const updated = await this.getTournament(tournamentId);
    await this.publishUpdated(updated);
    return updated;
  }

  async handleLinkedMatchFinished(
    tournamentId: string,
    tournamentMatchId: string,
    winnerUserId: string | null,
  ): Promise<void> {
    try {
      await this.reportMatchResult(null, tournamentId, tournamentMatchId, winnerUserId);
    } catch (err) {
      this.deps.logger.warn("Failed to auto-report linked tournament match", {
        tournamentId,
        tournamentMatchId,
        error: serializeError(err),
      });
    }
  }
}

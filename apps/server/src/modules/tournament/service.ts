import { randomUUID } from "node:crypto";
import type {
  RankingEntry,
  SessionUser,
  TournamentDetail,
  TournamentFormat,
  TournamentSummary,
  WsSignal,
} from "@s4sa-field/shared";
import { InMemoryLock, type KeyedLock } from "../../infra/lock";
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
  /** サーバーを複数並べるときは、必ず共有の鍵を渡す */
  lock?: KeyedLock;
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

  private readonly lock: KeyedLock;

  constructor(private readonly deps: TournamentServiceDeps) {
    this.lock = deps.lock ?? new InMemoryLock();
    deps.matchService.setOnMatchFinished(async ({ tournamentContext, state }) => {
      if (tournamentContext) {
        const { tournamentId, tournamentMatchId } = tournamentContext;
        await this.handleLinkedMatchFinished(tournamentId, tournamentMatchId, state.winnerId);
      }
    });
  }

  private withTournamentLock<T>(tournamentId: string, fn: () => Promise<T>): Promise<T> {
    return this.lock.run(`tournament:${tournamentId}`, fn);
  }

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

  async getTournament(
    id: string,
    repository: TournamentRepository = this.deps.repository,
  ): Promise<TournamentDetail> {
    const detail = await repository.getTournamentDetail(id);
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
    return this.withTournamentLock(tournamentId, () => this.join(user, tournamentId));
  }

  private async join(user: SessionUser, tournamentId: string): Promise<TournamentDetail> {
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
    return this.withTournamentLock(tournamentId, () => this.start(actor, tournamentId));
  }

  private async start(actor: SessionUser, tournamentId: string): Promise<TournamentDetail> {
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

    const seeded = detail.participants;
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

    await this.deps.repository.transaction(async (repository) => {
      for (const [i, participant] of seeded.entries()) {
        await repository.updateParticipantSeed(tournamentId, participant.userId, i + 1);
      }
      await repository.createMatches(matchesToCreate);
      await repository.updateTournamentStatus(tournamentId, "running", { startedAt: new Date() });
    });

    const updated = await this.getTournament(tournamentId);
    await this.publishUpdated(updated);
    return updated;
  }

  /** 試合を始める。もう始まっていれば、その対戦へ案内する。 */
  async startTournamentMatch(
    actor: SessionUser,
    tournamentId: string,
    tournamentMatchId: string,
  ): Promise<{ matchId: string; tournament: TournamentDetail }> {
    return this.withTournamentLock(tournamentId, () =>
      this.startMatch(actor, tournamentId, tournamentMatchId),
    );
  }

  private async startMatch(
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
      const progress = await this.deps.matchService.getProgress(match.matchRefId);
      if (progress.status === "playing") {
        return { matchId: match.matchRefId, tournament: detail };
      }
      if (progress.status === "finished") {
        // 終わったときに記録しそこねていたら、ここで記す
        const tournament = await this.recordResult(
          tournamentId,
          tournamentMatchId,
          progress.winnerId,
        );
        return { matchId: match.matchRefId, tournament };
      }
      // 対戦の記録が残っていないので、このまま新しく始め直す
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

  /** 終わった試合の結果を大会に記す。結果は対戦そのものからだけ受け取り、自己申告はさせない。 */
  private async recordResult(
    tournamentId: string,
    tournamentMatchId: string,
    winnerUserId: string | null,
  ): Promise<TournamentDetail> {
    // 途中で失敗したまま残ると大会が先へ進めなくなるので、ひとまとまりで書く
    const updated = await this.deps.repository.transaction(async (repository) => {
      await this.applyResult(repository, tournamentId, tournamentMatchId, winnerUserId);
      return this.getTournament(tournamentId, repository);
    });
    await this.publishUpdated(updated);
    return updated;
  }

  private async applyResult(
    repository: TournamentRepository,
    tournamentId: string,
    tournamentMatchId: string,
    winnerUserId: string | null,
  ): Promise<void> {
    const detail = await this.getTournament(tournamentId, repository);
    const match = detail.matches.find((m) => m.id === tournamentMatchId);
    if (!match) {
      throw new TournamentError(404, "MATCH_NOT_FOUND", "Tournament match not found");
    }

    if (match.status === "finished" || match.status === "bye") {
      return;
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
      // 勝ち抜きでは、引き分けたらもう一度戦う
      await repository.updateMatch(tournamentMatchId, {
        matchRefId: null,
        status: "ready",
      });
      return;
    }

    await repository.updateMatch(tournamentMatchId, {
      winnerUserId,
      status: "finished",
    });

    // Update rankings for both "all" and current quarter season
    const seasons = ["all", getCurrentSeason()];
    for (const season of seasons) {
      await repository.applyMatchRanking({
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
        await repository.updateParticipantRank(tournamentId, winnerUserId, {
          finalRank: 1,
        });
        await repository.updateParticipantRank(tournamentId, loserId, {
          eliminatedRound: match.roundNo,
          finalRank: 2,
        });
        for (const season of seasons) {
          await repository.incrementTournamentWin(season, winnerUserId);
        }
        await repository.updateTournamentStatus(tournamentId, "finished", {
          finishedAt: new Date(),
        });
      } else {
        const eliminatedRank = 2 ** (maxRound - match.roundNo) + 1;
        await repository.updateParticipantRank(tournamentId, loserId, {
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
          await repository.updateMatch(nextMatch.id, {
            playerAId: nextA,
            playerBId: nextB,
            status: nextA && nextB ? "ready" : "pending",
          });
        }
      }
    } else if (detail.format === "round_robin") {
      const refreshed = await this.getTournament(tournamentId, repository);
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
            await repository.updateParticipantRank(tournamentId, p.userId, {
              finalRank: i + 1,
            });
          }
        }
        const champion = sorted[0];
        if (champion) {
          for (const season of seasons) {
            await repository.incrementTournamentWin(season, champion.userId);
          }
        }
        await repository.updateTournamentStatus(tournamentId, "finished", {
          finishedAt: new Date(),
        });
      }
    }
  }

  async handleLinkedMatchFinished(
    tournamentId: string,
    tournamentMatchId: string,
    winnerUserId: string | null,
  ): Promise<void> {
    try {
      await this.withTournamentLock(tournamentId, () =>
        this.recordResult(tournamentId, tournamentMatchId, winnerUserId),
      );
    } catch (err) {
      this.deps.logger.warn("Failed to record tournament match result", {
        tournamentId,
        tournamentMatchId,
        error: serializeError(err),
      });
    }
  }
}

import { randomUUID } from "node:crypto";
import type {
  RankingEntry,
  TournamentDetail,
  TournamentFormat,
  TournamentMatch,
  TournamentParticipant,
  TournamentStatus,
  TournamentSummary,
} from "@s4sa-field/shared";
import type { Prisma } from "../../generated/prisma/client";
import type { Database } from "../../infra/db";

export interface TournamentMatchRowData {
  id: string;
  tournamentId: string;
  roundNo: number;
  slotNo: number;
  playerAId: string | null;
  playerBId: string | null;
  winnerUserId: string | null;
  matchRefId: string | null;
  status: "pending" | "ready" | "playing" | "finished" | "bye";
}

export interface TournamentRepository {
  /** `fn` の書き込みをひとまとまりにする。途中で失敗したら、どれも残さない。 */
  transaction<T>(fn: (repository: TournamentRepository) => Promise<T>): Promise<T>;
  ensureDefaultRulesetId(): Promise<string>;
  listTournaments(): Promise<TournamentSummary[]>;
  getTournamentDetail(id: string): Promise<TournamentDetail | null>;
  createTournament(input: {
    hostUserId: string;
    rulesetId: string;
    name: string;
    format: TournamentFormat;
    maxParticipants: number;
  }): Promise<TournamentDetail>;
  addParticipant(tournamentId: string, userId: string, displayName: string): Promise<void>;
  updateTournamentStatus(
    id: string,
    status: TournamentStatus,
    timestamps?: { startedAt?: Date | null; finishedAt?: Date | null },
  ): Promise<void>;
  updateParticipantSeed(tournamentId: string, userId: string, seed: number): Promise<void>;
  updateParticipantRank(
    tournamentId: string,
    userId: string,
    patch: { eliminatedRound?: number | null; finalRank?: number | null },
  ): Promise<void>;
  createMatches(matches: TournamentMatchRowData[]): Promise<void>;
  updateMatch(
    matchId: string,
    patch: {
      playerAId?: string | null;
      playerBId?: string | null;
      winnerUserId?: string | null;
      matchRefId?: string | null;
      status?: TournamentMatchRowData["status"];
    },
  ): Promise<void>;
  listRankings(season: string): Promise<RankingEntry[]>;
  applyMatchRanking(input: {
    season: string;
    playerAId: string;
    playerBId: string;
    winnerUserId: string | null;
    kFactor?: number;
  }): Promise<void>;
  incrementTournamentWin(season: string, userId: string): Promise<void>;
}

const DEFAULT_RULESET_NAME = "公式スタンダード";
const DEFAULT_RATING = 1500;

function computeElo(ratingA: number, ratingB: number, scoreA: number, kFactor = 32) {
  const expectedA = 1 / (1 + 10 ** ((ratingB - ratingA) / 400));
  const expectedB = 1 - expectedA;
  return {
    nextA: Math.round(ratingA + kFactor * (scoreA - expectedA)),
    nextB: Math.round(ratingB + kFactor * (1 - scoreA - expectedB)),
  };
}

function normalizeFormat(raw: string): TournamentFormat {
  return raw === "round_robin" ? "round_robin" : "single_elimination";
}

function normalizeStatus(raw: string): TournamentStatus {
  if (raw === "running" || raw === "finished") {
    return raw;
  }
  return "open";
}

function normalizeMatchStatus(raw: string): TournamentMatch["status"] {
  if (raw === "ready" || raw === "playing" || raw === "finished" || raw === "bye") {
    return raw;
  }
  return "pending";
}

function attachNextMatchIds(
  format: TournamentFormat,
  matches: TournamentMatch[],
): TournamentMatch[] {
  if (format !== "single_elimination") {
    return matches;
  }
  const byRoundSlot = new Map<string, string>();
  for (const m of matches) {
    byRoundSlot.set(`${m.roundNo}:${m.slotNo}`, m.id);
  }
  return matches.map((m) => ({
    ...m,
    nextMatchId: byRoundSlot.get(`${m.roundNo + 1}:${Math.floor(m.slotNo / 2)}`) ?? null,
  }));
}

function extractPair(playerIds: unknown): { playerAId: string | null; playerBId: string | null } {
  if (!Array.isArray(playerIds)) {
    return { playerAId: null, playerBId: null };
  }
  const a = typeof playerIds[0] === "string" ? playerIds[0] : null;
  const b = typeof playerIds[1] === "string" ? playerIds[1] : null;
  return { playerAId: a, playerBId: b };
}

export class PrismaTournamentRepository implements TournamentRepository {
  constructor(private readonly db: Database | Prisma.TransactionClient) {}

  async transaction<T>(fn: (repository: TournamentRepository) => Promise<T>): Promise<T> {
    if (!("$transaction" in this.db)) {
      return fn(this);
    }
    return this.db.$transaction((tx) => fn(new PrismaTournamentRepository(tx)));
  }

  async ensureDefaultRulesetId(): Promise<string> {
    const existing = await this.db.ruleset.findFirst({
      where: { isOfficial: true, name: DEFAULT_RULESET_NAME },
      select: { id: true },
    });
    if (existing) {
      return existing.id;
    }
    const created = await this.db.ruleset.create({
      data: {
        name: DEFAULT_RULESET_NAME,
        isOfficial: true,
        config: {} as Prisma.InputJsonValue,
      },
      select: { id: true },
    });
    return created.id;
  }

  async listTournaments(): Promise<TournamentSummary[]> {
    const rows = await this.db.tournament.findMany({
      include: {
        host: { select: { displayName: true } },
        _count: { select: { participants: true } },
      },
      orderBy: { createdAt: "desc" },
    });

    return rows.map((row) => {
      const updated = row.finishedAt ?? row.startedAt ?? row.createdAt;
      return {
        id: row.id,
        hostUserId: row.hostId,
        hostDisplayName: row.host.displayName,
        name: row.name,
        format: normalizeFormat(row.format),
        status: normalizeStatus(row.status),
        rulesetId: row.rulesetId,
        maxParticipants: row.maxPlayers,
        participantCount: row._count.participants,
        startsAt: row.startedAt ? row.startedAt.toISOString() : null,
        finishedAt: row.finishedAt ? row.finishedAt.toISOString() : null,
        createdAt: row.createdAt.toISOString(),
        updatedAt: updated.toISOString(),
      };
    });
  }

  async getTournamentDetail(id: string): Promise<TournamentDetail | null> {
    const row = await this.db.tournament.findUnique({
      where: { id },
      include: {
        host: { select: { displayName: true } },
        participants: {
          include: { user: { select: { displayName: true } } },
          orderBy: [{ seed: "asc" }, { joinedAt: "asc" }],
        },
        matches: {
          orderBy: [{ roundNo: "asc" }, { bracketSlot: "asc" }],
        },
      },
    });
    if (!row) {
      return null;
    }

    const nameByUser = new Map<string, string>();
    for (const p of row.participants) {
      nameByUser.set(p.userId, p.user.displayName);
    }

    const format = normalizeFormat(row.format);
    const participants: TournamentParticipant[] = row.participants.map((p) => ({
      tournamentId: p.tournamentId,
      userId: p.userId,
      displayName: p.user.displayName,
      seed: p.seed,
      finalRank: p.finalRank,
      joinedAt: p.joinedAt.toISOString(),
    }));

    const rawMatches: TournamentMatch[] = row.matches.map((m) => {
      const { playerAId, playerBId } = extractPair(m.playerIds);
      return {
        id: m.id,
        tournamentId: m.tournamentId,
        roundNo: m.roundNo,
        slotNo: m.bracketSlot,
        playerAId,
        playerADisplayName: playerAId ? (nameByUser.get(playerAId) ?? null) : null,
        playerBId,
        playerBDisplayName: playerBId ? (nameByUser.get(playerBId) ?? null) : null,
        winnerUserId: m.winnerId,
        matchRefId: m.matchRefId,
        status: normalizeMatchStatus(m.status),
      };
    });

    const matches = attachNextMatchIds(format, rawMatches);
    const updated = row.finishedAt ?? row.startedAt ?? row.createdAt;

    return {
      id: row.id,
      hostUserId: row.hostId,
      hostDisplayName: row.host.displayName,
      name: row.name,
      format,
      status: normalizeStatus(row.status),
      rulesetId: row.rulesetId,
      maxParticipants: row.maxPlayers,
      participantCount: participants.length,
      startsAt: row.startedAt ? row.startedAt.toISOString() : null,
      finishedAt: row.finishedAt ? row.finishedAt.toISOString() : null,
      createdAt: row.createdAt.toISOString(),
      updatedAt: updated.toISOString(),
      participants,
      matches,
    };
  }

  async createTournament(input: {
    hostUserId: string;
    rulesetId: string;
    name: string;
    format: TournamentFormat;
    maxParticipants: number;
  }): Promise<TournamentDetail> {
    const created = await this.db.tournament.create({
      data: {
        hostId: input.hostUserId,
        rulesetId: input.rulesetId,
        name: input.name,
        format: input.format,
        maxPlayers: input.maxParticipants,
        status: "open",
      },
      select: { id: true },
    });
    const detail = await this.getTournamentDetail(created.id);
    if (!detail) {
      throw new Error("Failed to load created tournament");
    }
    return detail;
  }

  async addParticipant(tournamentId: string, userId: string, _displayName: string): Promise<void> {
    await this.db.tournamentParticipant.upsert({
      where: {
        tournamentId_userId: { tournamentId, userId },
      },
      create: { tournamentId, userId },
      update: {},
    });
  }

  async updateTournamentStatus(
    id: string,
    status: TournamentStatus,
    timestamps?: { startedAt?: Date | null; finishedAt?: Date | null },
  ): Promise<void> {
    await this.db.tournament.update({
      where: { id },
      data: {
        status,
        ...(timestamps?.startedAt !== undefined ? { startedAt: timestamps.startedAt } : {}),
        ...(timestamps?.finishedAt !== undefined ? { finishedAt: timestamps.finishedAt } : {}),
      },
    });
  }

  async updateParticipantSeed(tournamentId: string, userId: string, seed: number): Promise<void> {
    await this.db.tournamentParticipant.update({
      where: { tournamentId_userId: { tournamentId, userId } },
      data: { seed },
    });
  }

  async updateParticipantRank(
    tournamentId: string,
    userId: string,
    patch: { eliminatedRound?: number | null; finalRank?: number | null },
  ): Promise<void> {
    await this.db.tournamentParticipant.update({
      where: { tournamentId_userId: { tournamentId, userId } },
      data: {
        ...(patch.eliminatedRound !== undefined ? { eliminatedRound: patch.eliminatedRound } : {}),
        ...(patch.finalRank !== undefined ? { finalRank: patch.finalRank } : {}),
      },
    });
  }

  async createMatches(matches: TournamentMatchRowData[]): Promise<void> {
    if (matches.length === 0) {
      return;
    }
    await this.db.tournamentMatch.createMany({
      data: matches.map((m) => ({
        id: m.id,
        tournamentId: m.tournamentId,
        roundNo: m.roundNo,
        bracketSlot: m.slotNo,
        matchRefId: m.matchRefId,
        playerIds: [m.playerAId, m.playerBId] as Prisma.InputJsonValue,
        winnerId: m.winnerUserId,
        status: m.status,
      })),
    });
  }

  async updateMatch(
    matchId: string,
    patch: {
      playerAId?: string | null;
      playerBId?: string | null;
      winnerUserId?: string | null;
      matchRefId?: string | null;
      status?: TournamentMatchRowData["status"];
    },
  ): Promise<void> {
    const existing = await this.db.tournamentMatch.findUnique({ where: { id: matchId } });
    if (!existing) {
      return;
    }
    const pair = extractPair(existing.playerIds);
    const nextA = patch.playerAId !== undefined ? patch.playerAId : pair.playerAId;
    const nextB = patch.playerBId !== undefined ? patch.playerBId : pair.playerBId;

    await this.db.tournamentMatch.update({
      where: { id: matchId },
      data: {
        playerIds: [nextA, nextB] as Prisma.InputJsonValue,
        ...(patch.winnerUserId !== undefined ? { winnerId: patch.winnerUserId } : {}),
        ...(patch.matchRefId !== undefined ? { matchRefId: patch.matchRefId } : {}),
        ...(patch.status !== undefined ? { status: patch.status } : {}),
      },
    });
  }

  async listRankings(season: string): Promise<RankingEntry[]> {
    const rows = await this.db.ranking.findMany({
      where: { season },
      include: {
        user: { select: { displayName: true, avatarAssetId: true } },
      },
      orderBy: [{ rating: "desc" }, { wins: "desc" }, { tournamentWins: "desc" }],
    });

    return rows.map((row, idx) => ({
      userId: row.userId,
      displayName: row.user.displayName,
      avatarAssetId: row.user.avatarAssetId,
      season: row.season,
      rating: row.rating,
      wins: row.wins,
      losses: row.losses,
      draws: row.draws,
      tournamentWins: row.tournamentWins,
      rank: idx + 1,
      updatedAt: row.updatedAt.toISOString(),
    }));
  }

  async applyMatchRanking(input: {
    season: string;
    playerAId: string;
    playerBId: string;
    winnerUserId: string | null;
    kFactor?: number;
  }): Promise<void> {
    const load = (userId: string) =>
      this.db.ranking.upsert({
        where: { userId_season: { userId, season: input.season } },
        create: { userId, season: input.season, rating: DEFAULT_RATING },
        update: {},
      });
    const rowA = await load(input.playerAId);
    const rowB = await load(input.playerBId);

    const scoreA =
      input.winnerUserId === null ? 0.5 : input.winnerUserId === input.playerAId ? 1 : 0;
    const { nextA, nextB } = computeElo(rowA.rating, rowB.rating, scoreA, input.kFactor ?? 32);

    const save = (userId: string, rating: number, score: number) =>
      this.db.ranking.update({
        where: { userId_season: { userId, season: input.season } },
        data: {
          rating,
          wins: score === 1 ? { increment: 1 } : undefined,
          losses: score === 0 ? { increment: 1 } : undefined,
          draws: score === 0.5 ? { increment: 1 } : undefined,
        },
      });
    await save(input.playerAId, nextA, scoreA);
    await save(input.playerBId, nextB, 1 - scoreA);
  }

  async incrementTournamentWin(season: string, userId: string): Promise<void> {
    await this.db.ranking.upsert({
      where: { userId_season: { userId, season } },
      create: { userId, season, rating: DEFAULT_RATING, tournamentWins: 1 },
      update: { tournamentWins: { increment: 1 } },
    });
  }
}

export class InMemoryTournamentRepository implements TournamentRepository {
  private readonly defaultRulesetId = randomUUID();
  private readonly tournaments = new Map<string, TournamentSummary>();
  private readonly participants = new Map<string, TournamentParticipant[]>();
  private readonly matches = new Map<string, TournamentMatchRowData[]>();
  private readonly rankings = new Map<string, RankingEntry>();
  private readonly userNames = new Map<string, string>();

  async transaction<T>(fn: (repository: TournamentRepository) => Promise<T>): Promise<T> {
    return fn(this);
  }

  setDisplayName(userId: string, displayName: string): void {
    this.userNames.set(userId, displayName);
  }

  async ensureDefaultRulesetId(): Promise<string> {
    return this.defaultRulesetId;
  }

  async listTournaments(): Promise<TournamentSummary[]> {
    return Array.from(this.tournaments.values()).sort((a, b) =>
      b.createdAt.localeCompare(a.createdAt),
    );
  }

  async getTournamentDetail(id: string): Promise<TournamentDetail | null> {
    const summary = this.tournaments.get(id);
    if (!summary) {
      return null;
    }
    const participants = [...(this.participants.get(id) ?? [])].sort((a, b) => {
      if (a.seed !== null && b.seed !== null) {
        return a.seed - b.seed;
      }
      return a.joinedAt.localeCompare(b.joinedAt);
    });
    const rawMatches = [...(this.matches.get(id) ?? [])]
      .sort((a, b) => a.roundNo - b.roundNo || a.slotNo - b.slotNo)
      .map(
        (m): TournamentMatch => ({
          ...m,
          playerADisplayName: m.playerAId ? (this.userNames.get(m.playerAId) ?? m.playerAId) : null,
          playerBDisplayName: m.playerBId ? (this.userNames.get(m.playerBId) ?? m.playerBId) : null,
        }),
      );
    return {
      ...summary,
      participantCount: participants.length,
      participants,
      matches: attachNextMatchIds(summary.format, rawMatches),
    };
  }

  async createTournament(input: {
    hostUserId: string;
    rulesetId: string;
    name: string;
    format: TournamentFormat;
    maxParticipants: number;
  }): Promise<TournamentDetail> {
    const now = new Date().toISOString();
    const id = randomUUID();
    const summary: TournamentSummary = {
      id,
      hostUserId: input.hostUserId,
      hostDisplayName: this.userNames.get(input.hostUserId) ?? input.hostUserId,
      name: input.name,
      format: input.format,
      status: "open",
      rulesetId: input.rulesetId,
      maxParticipants: input.maxParticipants,
      participantCount: 0,
      startsAt: null,
      finishedAt: null,
      createdAt: now,
      updatedAt: now,
    };
    this.tournaments.set(id, summary);
    this.participants.set(id, []);
    this.matches.set(id, []);
    const detail = await this.getTournamentDetail(id);
    if (!detail) {
      throw new Error("Failed to create in-memory tournament");
    }
    return detail;
  }

  async addParticipant(tournamentId: string, userId: string, displayName: string): Promise<void> {
    this.userNames.set(userId, displayName);
    const list = this.participants.get(tournamentId) ?? [];
    if (list.some((p) => p.userId === userId)) {
      return;
    }
    list.push({
      tournamentId,
      userId,
      displayName,
      seed: null,
      finalRank: null,
      joinedAt: new Date().toISOString(),
    });
    this.participants.set(tournamentId, list);
    const summary = this.tournaments.get(tournamentId);
    if (summary) {
      summary.participantCount = list.length;
      summary.updatedAt = new Date().toISOString();
    }
  }

  async updateTournamentStatus(
    id: string,
    status: TournamentStatus,
    timestamps?: { startedAt?: Date | null; finishedAt?: Date | null },
  ): Promise<void> {
    const summary = this.tournaments.get(id);
    if (!summary) {
      return;
    }
    summary.status = status;
    if (timestamps?.startedAt !== undefined) {
      summary.startsAt = timestamps.startedAt ? timestamps.startedAt.toISOString() : null;
    }
    if (timestamps?.finishedAt !== undefined) {
      summary.finishedAt = timestamps.finishedAt ? timestamps.finishedAt.toISOString() : null;
    }
    summary.updatedAt = new Date().toISOString();
  }

  async updateParticipantSeed(tournamentId: string, userId: string, seed: number): Promise<void> {
    const p = this.participants.get(tournamentId)?.find((entry) => entry.userId === userId);
    if (p) {
      p.seed = seed;
    }
  }

  async updateParticipantRank(
    tournamentId: string,
    userId: string,
    patch: { eliminatedRound?: number | null; finalRank?: number | null },
  ): Promise<void> {
    const p = this.participants.get(tournamentId)?.find((entry) => entry.userId === userId);
    if (p && patch.finalRank !== undefined) {
      p.finalRank = patch.finalRank;
    }
  }

  async createMatches(matches: TournamentMatchRowData[]): Promise<void> {
    for (const m of matches) {
      const list = this.matches.get(m.tournamentId) ?? [];
      list.push({ ...m });
      this.matches.set(m.tournamentId, list);
    }
  }

  async updateMatch(
    matchId: string,
    patch: {
      playerAId?: string | null;
      playerBId?: string | null;
      winnerUserId?: string | null;
      matchRefId?: string | null;
      status?: TournamentMatchRowData["status"];
    },
  ): Promise<void> {
    for (const list of this.matches.values()) {
      const match = list.find((m) => m.id === matchId);
      if (!match) {
        continue;
      }
      if (patch.playerAId !== undefined) match.playerAId = patch.playerAId;
      if (patch.playerBId !== undefined) match.playerBId = patch.playerBId;
      if (patch.winnerUserId !== undefined) match.winnerUserId = patch.winnerUserId;
      if (patch.matchRefId !== undefined) match.matchRefId = patch.matchRefId;
      if (patch.status !== undefined) match.status = patch.status;
      return;
    }
  }

  async listRankings(season: string): Promise<RankingEntry[]> {
    const rows = Array.from(this.rankings.values())
      .filter((r) => r.season === season)
      .sort(
        (a, b) => b.rating - a.rating || b.wins - a.wins || b.tournamentWins - a.tournamentWins,
      );
    return rows.map((r, idx) => ({ ...r, rank: idx + 1 }));
  }

  private getOrCreateRanking(season: string, userId: string): RankingEntry {
    const key = `${season}:${userId}`;
    let entry = this.rankings.get(key);
    if (!entry) {
      entry = {
        userId,
        displayName: this.userNames.get(userId) ?? userId,
        avatarAssetId: null,
        season,
        rating: DEFAULT_RATING,
        wins: 0,
        losses: 0,
        draws: 0,
        tournamentWins: 0,
        updatedAt: new Date().toISOString(),
      };
      this.rankings.set(key, entry);
    }
    return entry;
  }

  async applyMatchRanking(input: {
    season: string;
    playerAId: string;
    playerBId: string;
    winnerUserId: string | null;
    kFactor?: number;
  }): Promise<void> {
    const a = this.getOrCreateRanking(input.season, input.playerAId);
    const b = this.getOrCreateRanking(input.season, input.playerBId);
    const scoreA =
      input.winnerUserId === null ? 0.5 : input.winnerUserId === input.playerAId ? 1 : 0;
    const { nextA, nextB } = computeElo(a.rating, b.rating, scoreA, input.kFactor ?? 32);

    a.rating = nextA;
    b.rating = nextB;
    if (scoreA === 1) {
      a.wins += 1;
      b.losses += 1;
    } else if (scoreA === 0) {
      a.losses += 1;
      b.wins += 1;
    } else {
      a.draws += 1;
      b.draws += 1;
    }
    const now = new Date().toISOString();
    a.updatedAt = now;
    b.updatedAt = now;
  }

  async incrementTournamentWin(season: string, userId: string): Promise<void> {
    const entry = this.getOrCreateRanking(season, userId);
    entry.tournamentWins += 1;
    entry.updatedAt = new Date().toISOString();
  }
}

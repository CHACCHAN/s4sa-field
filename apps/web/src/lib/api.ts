import type {
  AiChatMessage,
  AiSseEvent,
  ApiError,
  AssetRecord,
  AuthMeResponse,
  BalanceReport,
  BattleEvent,
  CardCategory,
  CardDefinition,
  CardRevision,
  CardSummary,
  CpuProfile,
  CreateCardInput,
  EffectGraphV1,
  Element,
  EventHook,
  MaskedMatchView,
  PublicConfig,
  RankingEntry,
  RoomMode,
  RoomView,
  SimulateCardRequest,
  SimulateCardResponse,
  StatusDefinition,
  TournamentDetail,
  TournamentFormat,
  TournamentSummary,
  UpdateCardInput,
  VfxEmitter,
  VfxPresetV1,
  VfxTemplateKey,
} from "@s4sa-field/shared";
import { aiSseEventSchema } from "@s4sa-field/shared";

export class ApiRequestError extends Error {
  readonly status: number;
  readonly code: string;
  readonly details?: unknown;

  constructor(status: number, code: string, message: string, details?: unknown) {
    super(message);
    this.name = "ApiRequestError";
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

export interface TournamentsResponse {
  items: TournamentSummary[];
}

export interface RankingsResponse {
  season: string;
  seasons?: string[];
  items: RankingEntry[];
}

export interface EditorCatalogResponse {
  irVersion: number;
  vfxVersion: number;
  eventHooks?: readonly EventHook[];
  nodeCatalog?: readonly unknown[];
  vfxEmitters?: readonly VfxEmitter[];
  vfxTemplates?: Record<VfxTemplateKey, VfxPresetV1>;
  officialStatuses?: StatusDefinition[];
  nodeCategories?: Array<{ id: string; label: string; phase: number }>;
  vfxCategories?: Array<{ id: string; label: string; phase: number }>;
  balance?: PublicConfig["balance"];
  [key: string]: unknown;
}

export interface ValidateEditorPayload {
  effectGraph: EffectGraphV1;
  vfxPreset?: VfxPresetV1 | null;
}

export interface ValidateEditorResponse {
  valid: boolean;
  errors?: Array<{ path?: string; message: string; code?: string }>;
  graphValid?: boolean;
  vfxValid?: boolean;
  [key: string]: unknown;
}

export interface EvaluateBalancePayload {
  effectGraph: EffectGraphV1;
  category: CardCategory;
  costMp?: number;
  costGold?: number;
  drawWeight?: number;
  element?: Element;
}

export interface UploadAssetResponse {
  asset: AssetRecord;
  url: string;
}

export interface AiChatRequest {
  messages: AiChatMessage[];
  currentCard?: {
    id?: string;
    name?: string;
    description?: string;
    category?: CardCategory;
    element?: Element;
    costMp?: number;
    costGold?: number;
    effectGraph?: EffectGraphV1;
    vfxPreset?: VfxPresetV1 | null;
  };
  mode?: "1v1" | "4p";
}

export interface MatchResponse {
  view: MaskedMatchView;
  events: BattleEvent[];
  turnDeadlineAt?: string | null;
}

export interface StartPracticeMatchInput {
  playerCount?: 2 | 4;
  cpuProfile?: CpuProfile;
  allowExceptionCards?: boolean;
  customCardIds?: string[];
  seed?: number;
}

export type MatchActionCommandInput =
  | {
      type: "play_card";
      cardIndex: number;
      targetPlayerId?: string;
    }
  | {
      type: "pray";
    }
  | {
      type: "exchange";
      direction: "mp_to_gold" | "gold_to_mp";
      amount: number;
    }
  | {
      type: "surrender";
    };

export interface CardsCatalogResponse {
  cards: CardDefinition[];
  customCards?: CardSummary[];
  statuses: StatusDefinition[];
}

export interface CreateRoomInput {
  passphrase: string;
  mode?: RoomMode;
  maxPlayers?: number;
  allowExceptionCards?: boolean;
  rulesetId?: string;
  customCardIds?: string[];
}

export interface JoinRoomInput {
  passphrase: string;
}

export interface UpdateRoomInput {
  mode?: RoomMode;
  maxPlayers?: number;
  allowExceptionCards?: boolean;
  rulesetId?: string;
  customCardIds?: string[];
  teamId?: string | null;
}

export interface RoomStartResponse {
  room: RoomView;
  match: MatchResponse;
}

export interface CreateTournamentInput {
  name: string;
  format: TournamentFormat;
  maxParticipants: number;
  rulesetId?: string;
}

export interface TournamentMatchStartResponse {
  tournament: TournamentDetail;
  match: MatchResponse;
}

function isApiErrorBody(value: unknown): value is ApiError {
  if (typeof value !== "object" || value === null || !("error" in value)) {
    return false;
  }
  const err = (value as { error?: unknown }).error;
  return (
    typeof err === "object" &&
    err !== null &&
    typeof (err as { code?: unknown }).code === "string" &&
    typeof (err as { message?: unknown }).message === "string"
  );
}

function createIdempotencyKey(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  return `${Date.now()}-${Math.random().toString(36).slice(2)}`;
}

async function requestJson<T>(path: string, init: RequestInit = {}): Promise<T> {
  const headers = new Headers(init.headers);
  const isFormData = typeof FormData !== "undefined" && init.body instanceof FormData;
  if (init.body !== undefined && !isFormData && !headers.has("Content-Type")) {
    headers.set("Content-Type", "application/json");
  }
  headers.set("Accept", "application/json");

  const response = await fetch(path, {
    ...init,
    headers,
    credentials: "include",
  });

  let payload: unknown = null;
  const contentType = response.headers.get("content-type") ?? "";
  if (contentType.includes("application/json")) {
    try {
      payload = await response.json();
    } catch {
      payload = null;
    }
  }

  if (!response.ok) {
    if (isApiErrorBody(payload)) {
      throw new ApiRequestError(
        response.status,
        payload.error.code,
        payload.error.message,
        payload.error.details,
      );
    }
    throw new ApiRequestError(
      response.status,
      `HTTP_${response.status}`,
      `リクエストに失敗しました (HTTP ${response.status})`,
    );
  }

  return payload as T;
}

export const api = {
  // Config & Auth
  getPublicConfig(): Promise<PublicConfig> {
    return requestJson<PublicConfig>("/api/config/public");
  },

  getAuthMe(): Promise<AuthMeResponse> {
    return requestJson<AuthMeResponse>("/api/auth/me");
  },

  loginAsGuest(displayName?: string): Promise<AuthMeResponse> {
    const trimmed = displayName?.trim();
    return requestJson<AuthMeResponse>("/api/auth/guest", {
      method: "POST",
      body: JSON.stringify(trimmed ? { displayName: trimmed } : {}),
    });
  },

  loginAsDevUser(displayName?: string): Promise<AuthMeResponse> {
    const trimmed = displayName?.trim();
    return requestJson<AuthMeResponse>("/api/auth/dev-login", {
      method: "POST",
      body: JSON.stringify(trimmed ? { displayName: trimmed } : {}),
    });
  },

  updateDisplayName(displayName: string): Promise<AuthMeResponse> {
    return requestJson<AuthMeResponse>("/api/auth/profile", {
      method: "PATCH",
      body: JSON.stringify({ displayName: displayName.trim() }),
    });
  },

  logout(): Promise<{ ok: boolean }> {
    return requestJson<{ ok: boolean }>("/api/auth/logout", {
      method: "POST",
    });
  },

  // Cards (Phase 2 & 4)
  async getCards(): Promise<CardsCatalogResponse> {
    const res = await requestJson<{
      cards: Array<CardDefinition & Partial<CardSummary> & { isOfficial?: boolean }>;
      customCards?: CardSummary[];
      statuses: StatusDefinition[];
    }>("/api/cards");
    const derivedCustom = Array.isArray(res.customCards)
      ? res.customCards
      : res.cards.filter((c): c is CardDefinition & CardSummary => c.isOfficial === false);
    return {
      cards: res.cards,
      customCards: derivedCustom,
      statuses: res.statuses,
    };
  },

  getCard(cardId: string): Promise<{ card: CardSummary }> {
    return requestJson<{ card: CardSummary }>(`/api/cards/${encodeURIComponent(cardId)}`);
  },

  createCard(input: CreateCardInput): Promise<{ card: CardSummary; revision?: CardRevision }> {
    return requestJson<{ card: CardSummary; revision?: CardRevision }>("/api/cards", {
      method: "POST",
      body: JSON.stringify(input),
    });
  },

  updateCard(
    cardId: string,
    input: UpdateCardInput,
  ): Promise<{ card: CardSummary; revision?: CardRevision }> {
    return requestJson<{ card: CardSummary; revision?: CardRevision }>(
      `/api/cards/${encodeURIComponent(cardId)}`,
      {
        method: "PATCH",
        body: JSON.stringify(input),
      },
    );
  },

  async getCardRevisions(cardId: string): Promise<{ items: CardRevision[] }> {
    const res = await requestJson<{ items?: CardRevision[]; revisions?: CardRevision[] }>(
      `/api/cards/${encodeURIComponent(cardId)}/revisions`,
    );
    return { items: res.items ?? res.revisions ?? [] };
  },

  // Editor (Phase 4)
  getEditorCatalog(): Promise<EditorCatalogResponse> {
    return requestJson<EditorCatalogResponse>("/api/editor/catalog");
  },

  async validateEffectGraph(payload: ValidateEditorPayload): Promise<ValidateEditorResponse> {
    const res = await requestJson<
      ValidateEditorResponse & {
        ir?: { ok: boolean; errors?: unknown[] };
        vfx?: { ok: boolean; issues?: unknown[] } | null;
      }
    >("/api/editor/validate", {
      method: "POST",
      body: JSON.stringify(payload),
    });

    const normalizedErrors: Array<{ path?: string; message: string; code?: string }> = [];
    if (Array.isArray(res.errors)) {
      normalizedErrors.push(...res.errors);
    }
    if (res.ir && !res.ir.ok && Array.isArray(res.ir.errors)) {
      for (const item of res.ir.errors) {
        if (typeof item === "string") {
          normalizedErrors.push({ message: item });
        } else if (typeof item === "object" && item !== null) {
          const rec = item as { path?: unknown; message?: unknown; code?: unknown };
          normalizedErrors.push({
            path: typeof rec.path === "string" ? rec.path : undefined,
            message: typeof rec.message === "string" ? rec.message : JSON.stringify(item),
            code: typeof rec.code === "string" ? rec.code : undefined,
          });
        }
      }
    }
    if (res.vfx && !res.vfx.ok && Array.isArray(res.vfx.issues)) {
      for (const issue of res.vfx.issues) {
        if (typeof issue === "object" && issue !== null) {
          const rec = issue as { path?: unknown; message?: unknown; code?: unknown };
          const pathStr = Array.isArray(rec.path)
            ? `vfx.${rec.path.map(String).join(".")}`
            : typeof rec.path === "string"
              ? rec.path
              : "vfx";
          normalizedErrors.push({
            path: pathStr,
            message: typeof rec.message === "string" ? rec.message : JSON.stringify(issue),
            code: typeof rec.code === "string" ? rec.code : undefined,
          });
        }
      }
    }

    return {
      ...res,
      graphValid: res.graphValid ?? res.ir?.ok ?? res.valid,
      vfxValid: res.vfxValid ?? (res.vfx ? res.vfx.ok : true),
      errors: normalizedErrors,
    };
  },

  evaluateCardBalance(payload: EvaluateBalancePayload): Promise<BalanceReport> {
    return requestJson<BalanceReport>("/api/editor/evaluate-balance", {
      method: "POST",
      body: JSON.stringify(payload),
    });
  },

  simulateCard(payload: SimulateCardRequest): Promise<SimulateCardResponse> {
    return requestJson<SimulateCardResponse>("/api/editor/simulate", {
      method: "POST",
      body: JSON.stringify(payload),
    });
  },

  // Assets (Phase 4)
  uploadAsset(
    file: File,
    kind: "card_image" | "avatar" = "card_image",
  ): Promise<UploadAssetResponse> {
    const formData = new FormData();
    formData.append("file", file);
    formData.append("kind", kind);
    return requestJson<UploadAssetResponse>("/api/assets/upload", {
      method: "POST",
      body: formData,
    });
  },

  // AI Assistant SSE (Phase 4)
  async streamAiChat(
    payload: AiChatRequest,
    onEvent: (event: AiSseEvent) => void,
    signal?: AbortSignal,
  ): Promise<void> {
    const response = await fetch("/api/ai/chat", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Accept: "text/event-stream",
      },
      credentials: "include",
      body: JSON.stringify(payload),
      signal,
    });

    if (!response.ok) {
      let errPayload: unknown = null;
      try {
        errPayload = await response.json();
      } catch {
        errPayload = null;
      }
      if (isApiErrorBody(errPayload)) {
        throw new ApiRequestError(
          response.status,
          errPayload.error.code,
          errPayload.error.message,
          errPayload.error.details,
        );
      }
      throw new ApiRequestError(
        response.status,
        `HTTP_${response.status}`,
        `AI リクエストに失敗しました (HTTP ${response.status})`,
      );
    }

    const reader = response.body?.getReader();
    if (!reader) {
      throw new ApiRequestError(500, "NO_STREAM", "SSE ストリームを取得できませんでした");
    }

    const decoder = new TextDecoder();
    let buffer = "";

    const flushFrame = (frame: string) => {
      const dataLines = frame
        .split(/\r?\n/)
        .filter((line) => line.startsWith("data:"))
        .map((line) => line.slice(5).trim());
      if (dataLines.length === 0) return;
      const rawJson = dataLines.join("\n");
      if (rawJson === "[DONE]") return;
      try {
        const parsed = JSON.parse(rawJson) as unknown;
        const checked = aiSseEventSchema.safeParse(parsed);
        if (checked.success) {
          onEvent(checked.data);
        }
      } catch {
        // Ignore non-JSON SSE comments or keepalives
      }
    };

    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const parts = buffer.split(/\r?\n\r?\n/);
        buffer = parts.pop() ?? "";
        for (const part of parts) {
          flushFrame(part);
        }
      }
      if (buffer.trim().length > 0) {
        flushFrame(buffer);
      }
    } finally {
      reader.releaseLock();
    }
  },

  // Matches (Phase 2 & 3)
  startPracticeMatch(input: StartPracticeMatchInput = {}): Promise<MatchResponse> {
    return requestJson<MatchResponse>("/api/matches/practice", {
      method: "POST",
      body: JSON.stringify(input),
    });
  },

  getMatchState(matchId: string, sinceEventSeq = 0): Promise<MatchResponse> {
    const qs = `?sinceEventSeq=${encodeURIComponent(String(sinceEventSeq))}`;
    return requestJson<MatchResponse>(`/api/matches/${encodeURIComponent(matchId)}/state${qs}`);
  },

  submitMatchAction(
    matchId: string,
    expectedVersion: number,
    command: MatchActionCommandInput,
  ): Promise<MatchResponse> {
    return requestJson<MatchResponse>(`/api/matches/${encodeURIComponent(matchId)}/actions`, {
      method: "POST",
      headers: {
        "Idempotency-Key": createIdempotencyKey(),
      },
      body: JSON.stringify({ expectedVersion, command }),
    });
  },

  submitMatchDefense(
    matchId: string,
    expectedVersion: number,
    cardIndex?: number,
  ): Promise<MatchResponse> {
    return requestJson<MatchResponse>(`/api/matches/${encodeURIComponent(matchId)}/defenses`, {
      method: "POST",
      headers: {
        "Idempotency-Key": createIdempotencyKey(),
      },
      body: JSON.stringify(
        cardIndex === undefined ? { expectedVersion } : { expectedVersion, cardIndex },
      ),
    });
  },

  leaveMatch(matchId: string): Promise<MatchResponse> {
    return requestJson<MatchResponse>(`/api/matches/${encodeURIComponent(matchId)}/leave`, {
      method: "POST",
    });
  },

  // Online Rooms (Phase 3)
  async createRoom(input: CreateRoomInput): Promise<{ room: RoomView }> {
    const res = await requestJson<RoomView | { room: RoomView }>("/api/rooms", {
      method: "POST",
      body: JSON.stringify(input),
    });
    return "room" in res ? res : { room: res };
  },

  async joinRoom(input: JoinRoomInput): Promise<{ room: RoomView }> {
    const res = await requestJson<RoomView | { room: RoomView }>("/api/rooms/join", {
      method: "POST",
      body: JSON.stringify(input),
    });
    return "room" in res ? res : { room: res };
  },

  async getRoom(roomId: string): Promise<{ room: RoomView }> {
    const res = await requestJson<RoomView | { room: RoomView }>(
      `/api/rooms/${encodeURIComponent(roomId)}`,
    );
    return "room" in res ? res : { room: res };
  },

  async updateRoom(roomId: string, input: UpdateRoomInput): Promise<{ room: RoomView }> {
    const res = await requestJson<RoomView | { room: RoomView }>(
      `/api/rooms/${encodeURIComponent(roomId)}`,
      {
        method: "PATCH",
        body: JSON.stringify(input),
      },
    );
    return "room" in res ? res : { room: res };
  },

  async toggleRoomReady(roomId: string, ready?: boolean): Promise<{ room: RoomView }> {
    const res = await requestJson<RoomView | { room: RoomView }>(
      `/api/rooms/${encodeURIComponent(roomId)}/ready`,
      {
        method: "POST",
        body: JSON.stringify(ready === undefined ? {} : { ready }),
      },
    );
    return "room" in res ? res : { room: res };
  },

  async startRoomMatch(roomId: string): Promise<RoomStartResponse> {
    const res = await requestJson<RoomView | RoomStartResponse>(
      `/api/rooms/${encodeURIComponent(roomId)}/start`,
      {
        method: "POST",
      },
    );
    if ("match" in res && "room" in res) {
      return res;
    }
    const room = res as RoomView;
    if (!room.matchId) {
      throw new ApiRequestError(500, "MISSING_MATCH_ID", "開始したマッチIDを取得できませんでした");
    }
    const match = await api.getMatchState(room.matchId, 0);
    return { room, match };
  },

  leaveRoom(roomId: string): Promise<{ ok: boolean; room?: RoomView | null }> {
    return requestJson<{ ok: boolean; room?: RoomView | null }>(
      `/api/rooms/${encodeURIComponent(roomId)}/leave`,
      {
        method: "POST",
      },
    );
  },

  // Tournaments & Rankings (Phase 5)
  getTournaments(): Promise<TournamentsResponse> {
    return requestJson<TournamentsResponse>("/api/tournaments");
  },

  async getTournament(tournamentId: string): Promise<{ tournament: TournamentDetail }> {
    const res = await requestJson<TournamentDetail | { tournament: TournamentDetail }>(
      `/api/tournaments/${encodeURIComponent(tournamentId)}`,
    );
    return "tournament" in res ? res : { tournament: res };
  },

  async createTournament(input: CreateTournamentInput): Promise<{ tournament: TournamentDetail }> {
    const res = await requestJson<TournamentDetail | { tournament: TournamentDetail }>(
      "/api/tournaments",
      {
        method: "POST",
        body: JSON.stringify(input),
      },
    );
    return "tournament" in res ? res : { tournament: res };
  },

  async joinTournament(tournamentId: string): Promise<{ tournament: TournamentDetail }> {
    const res = await requestJson<TournamentDetail | { tournament: TournamentDetail }>(
      `/api/tournaments/${encodeURIComponent(tournamentId)}/join`,
      {
        method: "POST",
      },
    );
    return "tournament" in res ? res : { tournament: res };
  },

  async startTournament(tournamentId: string): Promise<{ tournament: TournamentDetail }> {
    const res = await requestJson<TournamentDetail | { tournament: TournamentDetail }>(
      `/api/tournaments/${encodeURIComponent(tournamentId)}/start`,
      {
        method: "POST",
      },
    );
    return "tournament" in res ? res : { tournament: res };
  },

  async startTournamentMatch(
    tournamentId: string,
    tournamentMatchId: string,
  ): Promise<TournamentMatchStartResponse> {
    const res = await requestJson<
      { matchId: string; tournament: TournamentDetail } | TournamentMatchStartResponse
    >(
      `/api/tournaments/${encodeURIComponent(tournamentId)}/matches/${encodeURIComponent(tournamentMatchId)}/start`,
      {
        method: "POST",
      },
    );
    if ("match" in res) {
      return res;
    }
    const match = await api.getMatchState(res.matchId, 0);
    return { tournament: res.tournament, match };
  },

  async reportTournamentMatch(
    tournamentId: string,
    tournamentMatchId: string,
    winnerUserId?: string | null,
  ): Promise<{ tournament: TournamentDetail }> {
    const res = await requestJson<TournamentDetail | { tournament: TournamentDetail }>(
      `/api/tournaments/${encodeURIComponent(tournamentId)}/matches/${encodeURIComponent(tournamentMatchId)}/report`,
      {
        method: "POST",
        body: JSON.stringify({ winnerUserId: winnerUserId ?? null }),
      },
    );
    return "tournament" in res ? res : { tournament: res };
  },

  getRankings(season = "all"): Promise<RankingsResponse> {
    return requestJson<RankingsResponse>(`/api/rankings?season=${encodeURIComponent(season)}`);
  },
};

export type { TournamentSummary };

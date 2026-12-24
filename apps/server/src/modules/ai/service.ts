import { randomUUID } from "node:crypto";
import {
  type AiChatMessage,
  type AiSseEvent,
  aiSseEventSchema,
  type BalanceReport,
  type CardCategory,
  type CardPatchProposal,
  cardPatchProposalSchema,
  type EffectGraphV1,
  type Element,
  IR_VERSION,
  type SimulateCardResponse,
  VFX_TEMPLATES,
  type VfxPresetV1,
  validateEffectGraph,
  vfxPresetV1Schema,
} from "@s4sa-field/shared";
import type Redis from "ioredis";
import type { Env } from "../../config/env";
import { type Logger, serializeError } from "../../infra/logger";
import type { EditorService } from "../editor";

export interface RateLimitResult {
  allowed: boolean;
  remaining: number;
  resetAtSec: number;
}

export interface AiRateLimiter {
  consume(userId: string, limitPerMin: number): Promise<RateLimitResult>;
}

export class RedisAiRateLimiter implements AiRateLimiter {
  constructor(private readonly redis: Redis) {}

  async consume(userId: string, limitPerMin: number): Promise<RateLimitResult> {
    const nowSec = Math.floor(Date.now() / 1000);
    const epochMinute = Math.floor(nowSec / 60);
    const resetAtSec = (epochMinute + 1) * 60;
    const key = `ai:rate:${userId}:${epochMinute}`;

    const count = await this.redis.incr(key);
    if (count === 1) {
      await this.redis.expire(key, 120);
    }

    return {
      allowed: count <= limitPerMin,
      remaining: Math.max(0, limitPerMin - count),
      resetAtSec,
    };
  }
}

export class InMemoryAiRateLimiter implements AiRateLimiter {
  private readonly counters = new Map<string, number>();

  async consume(userId: string, limitPerMin: number): Promise<RateLimitResult> {
    const nowSec = Math.floor(Date.now() / 1000);
    const epochMinute = Math.floor(nowSec / 60);
    const resetAtSec = (epochMinute + 1) * 60;
    const key = `ai:rate:${userId}:${epochMinute}`;

    const count = (this.counters.get(key) ?? 0) + 1;
    this.counters.set(key, count);

    return {
      allowed: count <= limitPerMin,
      remaining: Math.max(0, limitPerMin - count),
      resetAtSec,
    };
  }
}

export class AiError extends Error {
  constructor(
    public readonly status: 400 | 429 | 502 | 503,
    public readonly code: string,
    message: string,
  ) {
    super(message);
    this.name = "AiError";
  }
}

export interface CurrentCardContext {
  id?: string;
  name?: string;
  description?: string;
  category?: CardCategory;
  element?: Element;
  costMp?: number;
  costGold?: number;
  drawWeight?: number;
  effectGraph?: EffectGraphV1;
  vfxPreset?: VfxPresetV1 | null;
}

export interface AiChatRequest {
  userId: string;
  messages: AiChatMessage[];
  currentCard?: CurrentCardContext;
}

export interface AiServiceDeps {
  env: Env;
  editorService: EditorService;
  rateLimiter: AiRateLimiter;
  logger: Logger;
  fetchFn?: typeof fetch;
}

interface OpenAiToolCall {
  id: string;
  type: "function";
  function: {
    name: string;
    arguments: string;
  };
}

interface OpenAiMessage {
  role: "system" | "user" | "assistant" | "tool";
  content: string | null;
  tool_calls?: OpenAiToolCall[];
  tool_call_id?: string;
}

interface OpenAiChatResponse {
  choices?: Array<{
    message?: {
      role?: string;
      content?: string | null;
      tool_calls?: OpenAiToolCall[];
    };
  }>;
}

const MAX_TOOL_TURNS = 6;

const OPENAI_TOOLS = [
  {
    type: "function",
    function: {
      name: "get_editor_catalog",
      description:
        "Returns available EffectGraphV1 node types, event hooks, VFX emitters, official statuses, and balance guardrail limits.",
      parameters: {
        type: "object",
        properties: {},
      },
    },
  },
  {
    type: "function",
    function: {
      name: "evaluate_balance",
      description:
        "Evaluates a card effect graph with the shared S4SA Field balance engine (80% HP cap, NetPower, tier classification, recommended cost & drawWeight).",
      parameters: {
        type: "object",
        required: ["effectGraph"],
        properties: {
          effectGraph: { type: "object", description: "EffectGraphV1 JSON object" },
          costMp: { type: "integer", minimum: 0 },
          costGold: { type: "integer", minimum: 0 },
          drawWeight: { type: "integer", minimum: 1, maximum: 100 },
          category: {
            type: "string",
            enum: ["weapon", "armor", "miracle", "item", "status"],
          },
        },
      },
    },
  },
  {
    type: "function",
    function: {
      name: "simulate_card",
      description:
        "Runs deterministic headless CPU-assisted trial matches with the candidate card in 1v1 or 4p mode.",
      parameters: {
        type: "object",
        required: ["candidateCard"],
        properties: {
          candidateCard: { type: "object", description: "Candidate card definition" },
          mode: { type: "string", enum: ["1v1", "4p"] },
          trials: { type: "integer", minimum: 1, maximum: 200 },
          seed: { type: "integer" },
        },
      },
    },
  },
  {
    type: "function",
    function: {
      name: "propose_card_patch",
      description:
        "Validates and proposes a patch to the user's current card (metadata, EffectGraphV1, and/or VfxPresetV1). The user must explicitly click Apply.",
      parameters: {
        type: "object",
        required: ["summary"],
        properties: {
          name: { type: "string" },
          description: { type: "string" },
          category: {
            type: "string",
            enum: ["weapon", "armor", "miracle", "item", "status"],
          },
          element: {
            type: "string",
            enum: ["none", "fire", "water", "wood", "earth", "light", "dark"],
          },
          costMp: { type: "integer", minimum: 0 },
          costGold: { type: "integer", minimum: 0 },
          effectGraph: { type: "object" },
          vfxPreset: { type: ["object", "null"] },
          summary: { type: "string" },
        },
      },
    },
  },
] as const;

const SYSTEM_PROMPT = [
  "You are the S4SA Field Card Design AI Assistant embedded in the visual node-graph editor.",
  "Cards use EffectGraphV1 JSON (no arbitrary code/eval) and VfxPresetV1 JSON (max 3 layers).",
  "Always use get_editor_catalog if you need valid node types or balance caps.",
  "Always run evaluate_balance before proposing a card patch, and optionally simulate_card to verify performance.",
  "Submit final card changes via propose_card_patch so the user can review the diff, balance report, and VFX preview before applying.",
  "Respond concisely in Japanese.",
].join("\n");

function resolveChatCompletionsUrl(baseUrl: string): string {
  const trimmed = baseUrl.replace(/\/+$/, "");
  if (trimmed.endsWith("/v1")) {
    return `${trimmed}/chat/completions`;
  }
  return `${trimmed}/v1/chat/completions`;
}

function buildMockProposalFromPrompt(prompt: string): {
  proposal: CardPatchProposal;
  reply: string;
} {
  const lower = prompt.toLowerCase();

  if (
    prompt.includes("即死") ||
    prompt.includes("例外") ||
    prompt.includes("ロマン") ||
    prompt.includes("昇天") ||
    lower.includes("instant")
  ) {
    const effectGraph: EffectGraphV1 = {
      irVersion: IR_VERSION,
      id: "ai_mock_ascension_lance",
      nodes: [
        { id: "t1", type: "trigger.on_event", params: { event: "action.declared" } },
        { id: "sel", type: "target.select", params: { mode: "selected" } },
        { id: "ch", type: "cond.chance", params: { probability: 0.15 } },
        { id: "kill", type: "action.instant_defeat", params: { bypassDefense: false } },
        {
          id: "dmg",
          type: "action.deal_damage",
          params: { amount: 6, element: "light", kind: "flat" },
        },
        { id: "vfx", type: "vfx.emit", params: { presetRef: "self" } },
      ],
      edges: [
        { from: "t1", fromPort: "flow", to: "ch", toPort: "flow" },
        { from: "ch", fromPort: "true", to: "kill", toPort: "flow" },
        { from: "ch", fromPort: "false", to: "dmg", toPort: "flow" },
        { from: "sel", fromPort: "target", to: "kill", toPort: "target" },
        { from: "sel", fromPort: "target", to: "dmg", toPort: "target" },
        { from: "kill", fromPort: "flow", to: "vfx", toPort: "flow" },
        { from: "dmg", fromPort: "flow", to: "vfx", toPort: "flow" },
      ],
    };
    return {
      proposal: {
        name: "昇天の審判槍",
        description: "15%で即死を与える例外枠ロマン兵器。外れても光属性6ダメージ。",
        category: "miracle",
        element: "light",
        costMp: 14,
        costGold: 0,
        effectGraph,
        vfxPreset: VFX_TEMPLATES.exception,
        summary: "例外枠（発動率15% / MP14 / 出現重み低）の即死ロマンカードを生成しました。",
      },
      reply:
        "ご要望に合わせて例外枠（tier: exception）の即死ロマンカード「昇天の審判槍」を設計しました。発動率15%・消費MP14でバランス制約を満たし、外れ時にも最低限の光属性ダメージが入ります。差分と試運転結果を確認して「エディタに反映」を押してください。",
    };
  }

  if (
    prompt.includes("回復") ||
    prompt.includes("ヒール") ||
    prompt.includes("治癒") ||
    lower.includes("heal")
  ) {
    const effectGraph: EffectGraphV1 = {
      irVersion: IR_VERSION,
      id: "ai_mock_spring_blessing",
      nodes: [
        { id: "t1", type: "trigger.on_event", params: { event: "action.declared" } },
        { id: "sel", type: "target.select", params: { mode: "self" } },
        { id: "heal", type: "action.heal", params: { amount: 14, kind: "flat" } },
        { id: "vfx", type: "vfx.emit", params: { presetRef: "self" } },
      ],
      edges: [
        { from: "t1", fromPort: "flow", to: "heal", toPort: "flow" },
        { from: "sel", fromPort: "target", to: "heal", toPort: "target" },
        { from: "heal", fromPort: "flow", to: "vfx", toPort: "flow" },
      ],
    };
    return {
      proposal: {
        name: "清泉の祝福",
        description: "自身のHPを14回復する奇跡カード。",
        category: "miracle",
        element: "water",
        costMp: 5,
        costGold: 0,
        effectGraph,
        vfxPreset: VFX_TEMPLATES.heal,
        summary: "MP5でHP14回復する通常枠の回復カードを作成しました。",
      },
      reply:
        "通常枠の回復カード「清泉の祝福」を作成しました。バランス評価とシミュレーションを確認したうえで、問題なければエディタに反映してください。",
    };
  }

  if (prompt.includes("挑発") || prompt.includes("かばう") || lower.includes("taunt")) {
    const effectGraph: EffectGraphV1 = {
      irVersion: IR_VERSION,
      id: "ai_mock_iron_vow",
      nodes: [
        { id: "t1", type: "trigger.on_event", params: { event: "action.declared" } },
        { id: "sel", type: "target.select", params: { mode: "self" } },
        {
          id: "st",
          type: "status.apply",
          params: { statusId: "taunt_redirect", turns: 2 },
        },
        { id: "vfx", type: "vfx.emit", params: { presetRef: "self" } },
      ],
      edges: [
        { from: "t1", fromPort: "flow", to: "st", toPort: "flow" },
        { from: "sel", fromPort: "target", to: "st", toPort: "target" },
        { from: "st", fromPort: "flow", to: "vfx", toPort: "flow" },
      ],
    };
    return {
      proposal: {
        name: "守護者の咆哮",
        description: "2ターンの間、単体攻撃を自身へ引きつける（挑発/かばう）。",
        category: "miracle",
        element: "earth",
        costMp: 3,
        costGold: 0,
        effectGraph,
        vfxPreset: VFX_TEMPLATES.taunt,
        summary: "集団戦・チーム戦向けの挑発（taunt_redirect）付与カードを作成しました。",
      },
      reply:
        "集団戦・チーム戦で味方を守れる挑発カード「守護者の咆哮」を生成しました。taunt_redirectを2ターン付与し、専用VFXも設定しています。",
    };
  }

  if (
    prompt.includes("隠密") ||
    prompt.includes("ステルス") ||
    prompt.includes("隠れ") ||
    lower.includes("stealth")
  ) {
    const effectGraph: EffectGraphV1 = {
      irVersion: IR_VERSION,
      id: "ai_mock_shadow_veil",
      nodes: [
        { id: "t1", type: "trigger.on_event", params: { event: "action.declared" } },
        { id: "sel", type: "target.select", params: { mode: "self" } },
        {
          id: "st",
          type: "status.apply",
          params: { statusId: "stealth_untargetable", turns: 2 },
        },
        { id: "vfx", type: "vfx.emit", params: { presetRef: "self" } },
      ],
      edges: [
        { from: "t1", fromPort: "flow", to: "st", toPort: "flow" },
        { from: "sel", fromPort: "target", to: "st", toPort: "target" },
        { from: "st", fromPort: "flow", to: "vfx", toPort: "flow" },
      ],
    };
    return {
      proposal: {
        name: "夜霧の帳",
        description: "2ターンの間、単体攻撃の対象候補から外れる（隠密）。",
        category: "miracle",
        element: "dark",
        costMp: 4,
        costGold: 0,
        effectGraph,
        vfxPreset: VFX_TEMPLATES.stealth,
        summary: "集団戦向けの隠密（stealth_untargetable）付与カードを作成しました。",
      },
      reply:
        "単体攻撃から身を隠す隠密カード「夜霧の帳」を設計しました。バランス評価とVFXプレビューをご確認のうえ反映してください。",
    };
  }

  if (prompt.includes("水") || lower.includes("water")) {
    const effectGraph: EffectGraphV1 = {
      irVersion: IR_VERSION,
      id: "ai_mock_tidal_spear",
      nodes: [
        { id: "t1", type: "trigger.on_event", params: { event: "action.declared" } },
        { id: "sel", type: "target.select", params: { mode: "selected" } },
        {
          id: "dmg",
          type: "action.deal_damage",
          params: { amount: 10, element: "water", kind: "flat" },
        },
        { id: "ch", type: "cond.chance", params: { probability: 0.35 } },
        { id: "st", type: "status.apply", params: { statusId: "cold", turns: 2 } },
        { id: "vfx", type: "vfx.emit", params: { presetRef: "self" } },
      ],
      edges: [
        { from: "t1", fromPort: "flow", to: "dmg", toPort: "flow" },
        { from: "sel", fromPort: "target", to: "dmg", toPort: "target" },
        { from: "dmg", fromPort: "flow", to: "vfx", toPort: "flow" },
        { from: "vfx", fromPort: "flow", to: "ch", toPort: "flow" },
        { from: "ch", fromPort: "true", to: "st", toPort: "flow" },
        { from: "sel", fromPort: "target", to: "st", toPort: "target" },
      ],
    };
    return {
      proposal: {
        name: "氷潮の槍",
        description: "水属性10ダメージを与え、35%で風邪（2ターン）を付与する。",
        category: "weapon",
        element: "water",
        costMp: 4,
        costGold: 0,
        effectGraph,
        vfxPreset: VFX_TEMPLATES.water,
        summary: "水属性10ダメージ＋35%で風邪付与の通常枠武器を作成しました。",
      },
      reply:
        "水属性の攻撃カード「氷潮の槍」を設計しました。35%の確率で風邪を付与し、通常枠バランス上限内に収まっています。",
    };
  }

  // Default / 火
  const effectGraph: EffectGraphV1 = {
    irVersion: IR_VERSION,
    id: "ai_mock_ember_blade",
    nodes: [
      { id: "t1", type: "trigger.on_event", params: { event: "action.declared" } },
      { id: "sel", type: "target.select", params: { mode: "selected" } },
      {
        id: "dmg",
        type: "action.deal_damage",
        params: { amount: 10, element: "fire", kind: "flat" },
      },
      { id: "vfx", type: "vfx.emit", params: { presetRef: "self" } },
      { id: "ch", type: "cond.chance", params: { probability: 0.3 } },
      { id: "st", type: "status.apply", params: { statusId: "poison", turns: 2 } },
    ],
    edges: [
      { from: "t1", fromPort: "flow", to: "dmg", toPort: "flow" },
      { from: "sel", fromPort: "target", to: "dmg", toPort: "target" },
      { from: "dmg", fromPort: "flow", to: "vfx", toPort: "flow" },
      { from: "vfx", fromPort: "flow", to: "ch", toPort: "flow" },
      { from: "ch", fromPort: "true", to: "st", toPort: "flow" },
      { from: "sel", fromPort: "target", to: "st", toPort: "target" },
    ],
  };
  return {
    proposal: {
      name: "紅蓮の魔剣",
      description: "火属性10ダメージを与え、30%で毒（2ターン）を付与する。",
      category: "weapon",
      element: "fire",
      costMp: 4,
      costGold: 0,
      effectGraph,
      vfxPreset: VFX_TEMPLATES.fire,
      summary: "火属性10ダメージ＋30%毒付与の通常枠武器を作成しました。",
    },
    reply:
      "火属性の武器カード「紅蓮の魔剣」を設計しました。バランス評価と仮想試運転を実行済みです。問題なければ「エディタに反映」を押して適用してください。",
  };
}

export class AiService {
  private readonly fetchFn: typeof fetch;

  constructor(private readonly deps: AiServiceDeps) {
    this.fetchFn = deps.fetchFn ?? fetch;
  }

  async checkRateLimit(userId: string): Promise<RateLimitResult> {
    return this.deps.rateLimiter.consume(userId, this.deps.env.AI_RATE_LIMIT_PER_MIN);
  }

  private executeTool(
    name: string,
    rawArgs: Record<string, unknown>,
    currentCard?: CurrentCardContext,
  ): {
    result: unknown;
    proposalEvent?: Extract<AiSseEvent, { type: "proposal" }>;
    lastBalance?: BalanceReport;
    lastSimulation?: SimulateCardResponse;
  } {
    const { editorService } = this.deps;

    switch (name) {
      case "get_editor_catalog": {
        const catalog = editorService.getCatalog();
        return {
          result: {
            irVersion: catalog.irVersion,
            vfxVersion: catalog.vfxVersion,
            balance: catalog.balance,
            eventHooks: catalog.eventHooks,
            nodeTypes: catalog.nodeCatalog.map((n) => ({
              type: n.type,
              category: n.category,
              label: n.label,
              exceptionOnly: n.exceptionOnly ?? false,
            })),
            vfxEmitters: catalog.vfxEmitters,
            vfxTemplateKeys: Object.keys(catalog.vfxTemplates),
            officialStatuses: catalog.officialStatuses.map((s) => ({
              id: s.id,
              name: s.name,
              description: s.description,
            })),
          },
        };
      }

      case "evaluate_balance": {
        const report = editorService.evaluateBalance({
          effectGraph: rawArgs.effectGraph ?? currentCard?.effectGraph,
          costMp: typeof rawArgs.costMp === "number" ? rawArgs.costMp : (currentCard?.costMp ?? 0),
          costGold:
            typeof rawArgs.costGold === "number" ? rawArgs.costGold : (currentCard?.costGold ?? 0),
          drawWeight:
            typeof rawArgs.drawWeight === "number" ? rawArgs.drawWeight : currentCard?.drawWeight,
          category:
            typeof rawArgs.category === "string"
              ? (rawArgs.category as CardCategory)
              : (currentCard?.category ?? "weapon"),
        });
        return { result: report, lastBalance: report };
      }

      case "simulate_card": {
        const candidateRaw =
          rawArgs.candidateCard && typeof rawArgs.candidateCard === "object"
            ? (rawArgs.candidateCard as Record<string, unknown>)
            : {};
        const mode = rawArgs.mode === "4p" ? "4p" : "1v1";
        const trialsRaw = typeof rawArgs.trials === "number" ? Math.round(rawArgs.trials) : 50;
        const trials = Math.max(1, Math.min(200, trialsRaw));
        const seed = typeof rawArgs.seed === "number" ? Math.floor(rawArgs.seed) : undefined;

        const simulation = editorService.simulate({
          candidateCard: {
            id:
              typeof candidateRaw.id === "string"
                ? candidateRaw.id
                : (currentCard?.id ?? "ai-card"),
            name:
              typeof candidateRaw.name === "string"
                ? candidateRaw.name
                : (currentCard?.name ?? "AI試作カード"),
            description:
              typeof candidateRaw.description === "string"
                ? candidateRaw.description
                : (currentCard?.description ?? ""),
            category:
              typeof candidateRaw.category === "string"
                ? (candidateRaw.category as CardCategory)
                : (currentCard?.category ?? "weapon"),
            element:
              typeof candidateRaw.element === "string"
                ? (candidateRaw.element as Element)
                : (currentCard?.element ?? "none"),
            costMp:
              typeof candidateRaw.costMp === "number"
                ? candidateRaw.costMp
                : (currentCard?.costMp ?? 0),
            costGold:
              typeof candidateRaw.costGold === "number"
                ? candidateRaw.costGold
                : (currentCard?.costGold ?? 0),
            drawWeight:
              typeof candidateRaw.drawWeight === "number"
                ? candidateRaw.drawWeight
                : currentCard?.drawWeight,
            effectGraph: candidateRaw.effectGraph ?? currentCard?.effectGraph,
            vfxPreset:
              candidateRaw.vfxPreset !== undefined
                ? candidateRaw.vfxPreset
                : currentCard?.vfxPreset,
          },
          mode,
          trials,
          seed,
        });
        return { result: simulation, lastSimulation: simulation };
      }

      case "propose_card_patch": {
        const parsed = cardPatchProposalSchema.safeParse(rawArgs);
        if (!parsed.success) {
          return {
            result: {
              ok: false,
              errors: parsed.error.issues,
            },
          };
        }
        const proposal = parsed.data;
        const effectiveGraph = proposal.effectGraph ?? currentCard?.effectGraph;
        const effectiveVfx =
          proposal.vfxPreset !== undefined ? proposal.vfxPreset : currentCard?.vfxPreset;

        if (effectiveGraph) {
          const irCheck = validateEffectGraph(effectiveGraph);
          if (!irCheck.ok) {
            return {
              result: {
                ok: false,
                errors: irCheck.errors,
              },
            };
          }
        }
        if (effectiveVfx !== undefined && effectiveVfx !== null) {
          const vfxCheck = vfxPresetV1Schema.safeParse(effectiveVfx);
          if (!vfxCheck.success) {
            return {
              result: {
                ok: false,
                errors: vfxCheck.error.issues,
              },
            };
          }
        }

        const balanceReport = effectiveGraph
          ? editorService.evaluateBalance({
              effectGraph: effectiveGraph,
              costMp: proposal.costMp ?? currentCard?.costMp ?? 0,
              costGold: proposal.costGold ?? currentCard?.costGold ?? 0,
              category: proposal.category ?? currentCard?.category ?? "weapon",
            })
          : undefined;

        const proposalEvent: Extract<AiSseEvent, { type: "proposal" }> = {
          type: "proposal",
          proposal,
          ...(balanceReport ? { balanceReport } : {}),
        };
        return {
          result: {
            ok: true,
            proposal,
            balanceReport,
          },
          proposalEvent,
        };
      }

      default:
        return {
          result: { ok: false, error: `Unknown tool: ${name}` },
        };
    }
  }

  private async runMockStream(
    request: AiChatRequest,
    emit: (event: AiSseEvent) => void,
  ): Promise<void> {
    const lastUserMessage = [...request.messages].reverse().find((m) => m.role === "user");
    const prompt = lastUserMessage?.content ?? "";
    const { proposal, reply } = buildMockProposalFromPrompt(prompt);

    // Tool 1: get_editor_catalog
    const catalogCallId = `call_${randomUUID().slice(0, 8)}`;
    emit({ type: "tool_call", name: "get_editor_catalog", args: {}, callId: catalogCallId });
    const catalogExec = this.executeTool("get_editor_catalog", {}, request.currentCard);
    emit({
      type: "tool_result",
      name: "get_editor_catalog",
      result: catalogExec.result,
      callId: catalogCallId,
    });

    // Tool 2: evaluate_balance
    const balanceCallId = `call_${randomUUID().slice(0, 8)}`;
    const balanceArgs = {
      effectGraph: proposal.effectGraph,
      costMp: proposal.costMp ?? 0,
      costGold: proposal.costGold ?? 0,
      category: proposal.category ?? "weapon",
    };
    emit({
      type: "tool_call",
      name: "evaluate_balance",
      args: balanceArgs,
      callId: balanceCallId,
    });
    const balanceExec = this.executeTool("evaluate_balance", balanceArgs, request.currentCard);
    emit({
      type: "tool_result",
      name: "evaluate_balance",
      result: balanceExec.result,
      callId: balanceCallId,
    });

    // Tool 3: simulate_card
    const simCallId = `call_${randomUUID().slice(0, 8)}`;
    const simArgs = {
      candidateCard: {
        id: "mock-candidate",
        name: proposal.name ?? "試作カード",
        description: proposal.description ?? "",
        category: proposal.category ?? "weapon",
        element: proposal.element ?? "none",
        costMp: proposal.costMp ?? 0,
        costGold: proposal.costGold ?? 0,
        effectGraph: proposal.effectGraph,
        vfxPreset: proposal.vfxPreset,
      },
      mode: "1v1" as const,
      trials: 30,
      seed: 42,
    };
    emit({ type: "tool_call", name: "simulate_card", args: simArgs, callId: simCallId });
    const simExec = this.executeTool("simulate_card", simArgs, request.currentCard);
    emit({
      type: "tool_result",
      name: "simulate_card",
      result: simExec.result,
      callId: simCallId,
    });

    // Tool 4: propose_card_patch
    const patchCallId = `call_${randomUUID().slice(0, 8)}`;
    emit({
      type: "tool_call",
      name: "propose_card_patch",
      args: proposal,
      callId: patchCallId,
    });
    const patchExec = this.executeTool(
      "propose_card_patch",
      proposal as unknown as Record<string, unknown>,
      request.currentCard,
    );
    emit({
      type: "tool_result",
      name: "propose_card_patch",
      result: patchExec.result,
      callId: patchCallId,
    });

    if (patchExec.proposalEvent) {
      emit({
        ...patchExec.proposalEvent,
        balanceReport: balanceExec.lastBalance,
        simulation: simExec.lastSimulation,
      });
    }

    // Stream assistant explanation tokens
    const chunkSize = 24;
    for (let i = 0; i < reply.length; i += chunkSize) {
      emit({ type: "token", text: reply.slice(i, i + chunkSize) });
    }
    emit({ type: "done" });
  }

  private async runLiteLlmStream(
    request: AiChatRequest,
    emit: (event: AiSseEvent) => void,
  ): Promise<void> {
    const { env, logger } = this.deps;
    if (!env.LITELLM_BASE_URL || !env.LITELLM_API_KEY || !env.LITELLM_MODEL) {
      emit({
        type: "error",
        code: "AI_NOT_CONFIGURED",
        message: "LiteLLM is not configured",
      });
      emit({ type: "done" });
      return;
    }

    const endpoint = resolveChatCompletionsUrl(env.LITELLM_BASE_URL);
    const conversation: OpenAiMessage[] = [{ role: "system", content: SYSTEM_PROMPT }];
    if (request.currentCard) {
      conversation.push({
        role: "system",
        content: `Current editor card context:\n${JSON.stringify(request.currentCard)}`,
      });
    }
    for (const msg of request.messages) {
      conversation.push({ role: msg.role, content: msg.content });
    }

    let lastBalance: BalanceReport | undefined;
    let lastSimulation: SimulateCardResponse | undefined;

    for (let turn = 0; turn < MAX_TOOL_TURNS; turn++) {
      const response = await this.fetchFn(endpoint, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${env.LITELLM_API_KEY}`,
        },
        body: JSON.stringify({
          model: env.LITELLM_MODEL,
          messages: conversation,
          tools: OPENAI_TOOLS,
          tool_choice: "auto",
          max_tokens: env.LITELLM_MAX_TOKENS,
        }),
        signal: AbortSignal.timeout(env.LITELLM_TIMEOUT_MS),
      });

      if (!response.ok) {
        const bodyText = await response.text().catch(() => "");
        logger.warn("LiteLLM API returned error", {
          status: response.status,
          body: bodyText.slice(0, 500),
        });
        emit({
          type: "error",
          code: "AI_UPSTREAM_ERROR",
          message: `AI provider returned HTTP ${response.status}`,
        });
        emit({ type: "done" });
        return;
      }

      const data = (await response.json()) as OpenAiChatResponse;
      const assistantMsg = data.choices?.[0]?.message;
      if (!assistantMsg) {
        emit({
          type: "error",
          code: "AI_EMPTY_RESPONSE",
          message: "AI provider returned an empty response",
        });
        emit({ type: "done" });
        return;
      }

      const toolCalls = assistantMsg.tool_calls ?? [];
      if (toolCalls.length === 0) {
        const content = assistantMsg.content ?? "";
        if (content.length > 0) {
          emit({ type: "token", text: content });
        }
        emit({ type: "done" });
        return;
      }

      conversation.push({
        role: "assistant",
        content: assistantMsg.content ?? null,
        tool_calls: toolCalls,
      });

      for (const call of toolCalls) {
        const toolName = call.function.name;
        let parsedArgs: Record<string, unknown> = {};
        try {
          const parsed = JSON.parse(call.function.arguments || "{}");
          if (parsed && typeof parsed === "object") {
            parsedArgs = parsed as Record<string, unknown>;
          }
        } catch {
          parsedArgs = {};
        }

        emit({
          type: "tool_call",
          name: toolName,
          args: parsedArgs,
          callId: call.id,
        });

        let execResult: ReturnType<AiService["executeTool"]>;
        try {
          execResult = this.executeTool(toolName, parsedArgs, request.currentCard);
        } catch (err) {
          execResult = {
            result: {
              ok: false,
              error: err instanceof Error ? err.message : "Tool execution failed",
            },
          };
        }

        if (execResult.lastBalance) {
          lastBalance = execResult.lastBalance;
        }
        if (execResult.lastSimulation) {
          lastSimulation = execResult.lastSimulation;
        }

        emit({
          type: "tool_result",
          name: toolName,
          result: execResult.result,
          callId: call.id,
        });

        if (execResult.proposalEvent) {
          emit({
            ...execResult.proposalEvent,
            ...(lastBalance && !execResult.proposalEvent.balanceReport
              ? { balanceReport: lastBalance }
              : {}),
            ...(lastSimulation ? { simulation: lastSimulation } : {}),
          });
        }

        conversation.push({
          role: "tool",
          tool_call_id: call.id,
          content: JSON.stringify(execResult.result),
        });
      }
    }

    emit({
      type: "error",
      code: "AI_MAX_TURNS_EXCEEDED",
      message: "AI assistant exceeded maximum tool-call turns",
    });
    emit({ type: "done" });
  }

  createChatStream(request: AiChatRequest): ReadableStream<Uint8Array> {
    const encoder = new TextEncoder();
    const useMock = this.deps.env.AI_DEV_MOCK_ENABLED && this.deps.env.NODE_ENV !== "production";

    return new ReadableStream<Uint8Array>({
      start: async (controller) => {
        const emit = (rawEvent: AiSseEvent) => {
          const validated = aiSseEventSchema.safeParse(rawEvent);
          const payload = validated.success ? validated.data : rawEvent;
          const chunk = `event: ${payload.type}\ndata: ${JSON.stringify(payload)}\n\n`;
          controller.enqueue(encoder.encode(chunk));
        };

        try {
          if (useMock) {
            await this.runMockStream(request, emit);
          } else {
            await this.runLiteLlmStream(request, emit);
          }
        } catch (err) {
          this.deps.logger.error("AI chat stream failed", { error: serializeError(err) });
          emit({
            type: "error",
            code: "AI_STREAM_ERROR",
            message: err instanceof Error ? err.message : "Unexpected AI error",
          });
          emit({ type: "done" });
        } finally {
          controller.close();
        }
      },
    });
  }
}

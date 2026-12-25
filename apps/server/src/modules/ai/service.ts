import { randomUUID } from "node:crypto";
import {
  type AiChatMessage,
  type AiSseEvent,
  aiSseEventSchema,
  type BalanceReport,
  type CardCategory,
  cardPatchProposalSchema,
  type EffectGraphV1,
  type Element,
  type SimulateCardResponse,
  type VfxPresetV1,
  validateEffectGraph,
  vfxPresetV1Schema,
} from "@s4sa-field/shared";
import type Redis from "ioredis";
import type { Env } from "../../config/env";
import { type Logger, serializeError } from "../../infra/logger";
import type { EditorService } from "../editor";
import { mockProposal } from "./mock";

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
  price?: number;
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
        "Evaluates a card effect graph with the shared S4SA Field balance engine (80% HP cap, NetPower, tier classification, recommended MP, price & drawWeight).",
      parameters: {
        type: "object",
        required: ["effectGraph"],
        properties: {
          effectGraph: { type: "object", description: "EffectGraphV1 JSON object" },
          costMp: { type: "integer", minimum: 0 },
          price: { type: "integer", minimum: 1 },
          drawWeight: { type: "integer", minimum: 1, maximum: 100 },
          category: {
            type: "string",
            enum: ["weapon", "armor", "miracle", "item"],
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
            enum: ["weapon", "armor", "miracle", "item"],
          },
          element: {
            type: "string",
            enum: ["none", "fire", "water", "wood", "earth", "light", "dark"],
          },
          costMp: { type: "integer", minimum: 0 },
          price: { type: "integer", minimum: 1 },
          effectGraph: { type: "object" },
          vfxPreset: { type: ["object", "null"] },
          summary: { type: "string" },
        },
      },
    },
  },
] as const;

const SYSTEM_PROMPT = [
  "You help players of S4SA Field design a card inside its card workshop. Reply in plain, short Japanese without technical terms.",
  "The game: every player starts with 40 HP and 9 cards, and wins by bringing the others to 0. On their turn a player uses one weapon, item, or miracle; every used card is replaced at the end of the turn. Weapons, armor and items are free. Only miracles cost MP, and they stay in hand. Every card has a price (¥) used only for trading.",
  "Attacks are blocked by armor of the matching element: fire by water, water by fire, wood by earth, earth by wood, none by anything. Light attacks cannot be blocked by armor. Dark attacks defeat the target if any damage gets through. A weapon damage node with plus=true can be stacked on another weapon. Stacking adds all damage of the card, so give every attack in one card the same plus. A card has one aim per turn: if any attack or harmful status targets all_enemies, every attack and harmful status of that card hits everyone, so wire them all to the same target. hitRate below 1 is used for attacks that target everyone.",
  "A finished card goes into everyone's deck, so keep it fun for both sides: one clear idea per card, a short evocative Japanese name, and a one-sentence description that states exactly what happens.",
  "Effects are EffectGraphV1 JSON and visuals are VfxPresetV1 JSON (at most 3 layers). Call get_editor_catalog when unsure which parts exist.",
  "Call evaluate_balance before proposing. Use simulate_card when the card is unusual.",
  "Always hand over the card with propose_card_patch. The player decides whether to use it.",
].join("\n");

function resolveChatCompletionsUrl(baseUrl: string): string {
  const trimmed = baseUrl.replace(/\/+$/, "");
  if (trimmed.endsWith("/v1")) {
    return `${trimmed}/chat/completions`;
  }
  return `${trimmed}/v1/chat/completions`;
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
          costMp: typeof rawArgs.costMp === "number" ? rawArgs.costMp : currentCard?.costMp,
          price: typeof rawArgs.price === "number" ? rawArgs.price : currentCard?.price,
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
              typeof candidateRaw.costMp === "number" ? candidateRaw.costMp : currentCard?.costMp,
            price: typeof candidateRaw.price === "number" ? candidateRaw.price : currentCard?.price,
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
              costMp: proposal.costMp ?? currentCard?.costMp,
              price: proposal.price ?? currentCard?.price,
              category: proposal.category ?? currentCard?.category ?? "weapon",
              element: proposal.element ?? currentCard?.element,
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
    const { proposal, reply } = mockProposal(prompt);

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
      costMp: proposal.costMp,
      price: proposal.price,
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
        costMp: proposal.costMp,
        price: proposal.price,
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
    abandoned: AbortSignal,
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
        signal: AbortSignal.any([abandoned, AbortSignal.timeout(env.LITELLM_TIMEOUT_MS)]),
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

    // 途中で画面が閉じられたら、続きを頼まない
    const abandoned = new AbortController();

    return new ReadableStream<Uint8Array>({
      cancel: () => abandoned.abort(),
      start: async (controller) => {
        const emit = (rawEvent: AiSseEvent) => {
          if (abandoned.signal.aborted) {
            return;
          }
          const validated = aiSseEventSchema.safeParse(rawEvent);
          const payload = validated.success ? validated.data : rawEvent;
          const chunk = `event: ${payload.type}\ndata: ${JSON.stringify(payload)}\n\n`;
          controller.enqueue(encoder.encode(chunk));
        };

        try {
          if (useMock) {
            await this.runMockStream(request, emit);
          } else {
            await this.runLiteLlmStream(request, emit, abandoned.signal);
          }
        } catch (err) {
          if (abandoned.signal.aborted) {
            return;
          }
          this.deps.logger.error("AI chat stream failed", { error: serializeError(err) });
          emit({
            type: "error",
            code: "AI_STREAM_ERROR",
            message: err instanceof Error ? err.message : "Unexpected AI error",
          });
          emit({ type: "done" });
        } finally {
          if (!abandoned.signal.aborted) {
            controller.close();
          }
        }
      },
    });
  }
}

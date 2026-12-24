import {
  type BalanceConfig,
  type BalanceReport,
  type CardCategory,
  type CardDefinition,
  createOfficialRegistry,
  type EffectGraphV1,
  type EffectRegistry,
  EVENT_HOOKS,
  evaluateCardBalance,
  IR_VERSION,
  type MatchConfig,
  NODE_CATALOG,
  OFFICIAL_STATUSES,
  type SimulateCardResponse,
  simulateCardTrials,
  VFX_EMITTERS,
  VFX_TEMPLATES,
  VFX_VERSION,
  type VfxPresetV1,
  validateEffectGraph,
  vfxPresetV1Schema,
} from "@s4sa-field/shared";
import type { Env } from "../../config/env";
import { buildPublicConfig } from "../../config/public-config";
import { buildBalanceConfigFromEnv, inferCardMechanics } from "../card";

export class EditorError extends Error {
  constructor(
    public readonly status: 400 | 422,
    public readonly code: string,
    message: string,
    public readonly details?: unknown,
  ) {
    super(message);
    this.name = "EditorError";
  }
}

export interface EditorServiceDeps {
  env: Env;
  registry?: EffectRegistry;
}

export interface ValidateCardAssetsResult {
  valid: boolean;
  ir: ReturnType<typeof validateEffectGraph>;
  vfx: { ok: true; preset: VfxPresetV1 } | { ok: false; issues: unknown[] } | null;
}

export class EditorService {
  private readonly balanceConfig: BalanceConfig;
  private readonly registry: EffectRegistry;

  constructor(private readonly deps: EditorServiceDeps) {
    this.balanceConfig = buildBalanceConfigFromEnv(deps.env);
    this.registry = deps.registry ?? createOfficialRegistry();
  }

  getCatalog() {
    const publicConfig = buildPublicConfig(this.deps.env);
    return {
      irVersion: IR_VERSION,
      vfxVersion: VFX_VERSION,
      balance: publicConfig.balance,
      eventHooks: EVENT_HOOKS,
      nodeCatalog: NODE_CATALOG,
      vfxEmitters: VFX_EMITTERS,
      vfxTemplates: VFX_TEMPLATES,
      officialStatuses: OFFICIAL_STATUSES,
    };
  }

  validateAssets(input: { effectGraph?: unknown; vfxPreset?: unknown }): ValidateCardAssetsResult {
    const ir = validateEffectGraph(input.effectGraph);
    let vfx: ValidateCardAssetsResult["vfx"] = null;

    if (input.vfxPreset !== undefined && input.vfxPreset !== null) {
      const parsedVfx = vfxPresetV1Schema.safeParse(input.vfxPreset);
      if (parsedVfx.success) {
        vfx = { ok: true, preset: parsedVfx.data };
      } else {
        vfx = { ok: false, issues: parsedVfx.error.issues };
      }
    }

    return {
      valid: ir.ok && (vfx === null || vfx.ok),
      ir,
      vfx,
    };
  }

  evaluateBalance(input: {
    effectGraph?: unknown;
    costMp?: number;
    costGold?: number;
    drawWeight?: number;
    category?: CardCategory;
  }): BalanceReport {
    return evaluateCardBalance(
      {
        effectGraph: input.effectGraph as EffectGraphV1,
        costMp: input.costMp ?? 0,
        costGold: input.costGold ?? 0,
        drawWeight: input.drawWeight,
        category: input.category ?? "weapon",
      },
      this.balanceConfig,
    );
  }

  private buildMatchConfig(): MatchConfig {
    const { env } = this.deps;
    return {
      defaultHp: env.GAME_DEFAULT_HP,
      maxHpCap: env.GAME_MAX_HP_CAP,
      defaultMp: env.GAME_DEFAULT_MP,
      maxMpCap: env.GAME_MAX_MP_CAP,
      defaultGold: env.GAME_DEFAULT_GOLD,
      initialHandSize: env.GAME_INITIAL_HAND_SIZE,
      maxHandSize: env.GAME_MAX_HAND_SIZE,
      allowExceptionCards: true,
      engineMaxSteps: env.GAME_ENGINE_MAX_STEPS,
      engineMaxChainDepth: env.GAME_ENGINE_MAX_CHAIN_DEPTH,
    };
  }

  simulate(input: {
    candidateCard: {
      id?: string;
      name?: string;
      description?: string;
      category?: CardCategory;
      element?: CardDefinition["element"];
      costMp?: number;
      costGold?: number;
      drawWeight?: number;
      tier?: CardDefinition["tier"];
      targetScope?: CardDefinition["targetScope"];
      isAttack?: boolean;
      isDefense?: boolean;
      effectGraph: unknown;
      vfxPreset?: unknown;
    };
    mode: "1v1" | "4p";
    trials: number;
    seed?: number;
  }): SimulateCardResponse {
    const irResult = validateEffectGraph(input.candidateCard.effectGraph);
    if (!irResult.ok) {
      throw new EditorError(400, "INVALID_EFFECT_GRAPH", "Candidate card effectGraph is invalid", {
        errors: irResult.errors,
      });
    }

    const element = input.candidateCard.element ?? "none";
    let vfxPreset: VfxPresetV1;
    if (input.candidateCard.vfxPreset === undefined || input.candidateCard.vfxPreset === null) {
      vfxPreset = VFX_TEMPLATES[element];
    } else {
      const vfxResult = vfxPresetV1Schema.safeParse(input.candidateCard.vfxPreset);
      if (!vfxResult.success) {
        throw new EditorError(400, "INVALID_VFX_PRESET", "Candidate card vfxPreset is invalid", {
          issues: vfxResult.error.issues,
        });
      }
      vfxPreset = vfxResult.data;
    }

    const rawCategory = input.candidateCard.category ?? "weapon";
    if (rawCategory === "status") {
      throw new EditorError(
        400,
        "UNSIMULATABLE_CATEGORY",
        "Status definitions cannot be simulated directly as playable cards",
      );
    }

    const costMp = input.candidateCard.costMp ?? 0;
    const costGold = input.candidateCard.costGold ?? 0;
    const balance = evaluateCardBalance(
      {
        effectGraph: irResult.graph,
        costMp,
        costGold,
        drawWeight: input.candidateCard.drawWeight,
        category: rawCategory,
      },
      this.balanceConfig,
    );

    const mechanics = inferCardMechanics(irResult.graph, rawCategory);
    const candidateCard: CardDefinition = {
      id: input.candidateCard.id ?? "editor-candidate-card",
      name: input.candidateCard.name ?? "試作カード",
      description: input.candidateCard.description ?? "",
      category: rawCategory,
      element,
      tier: input.candidateCard.tier ?? balance.tier,
      costMp,
      costGold,
      drawWeight: input.candidateCard.drawWeight ?? balance.recommendedDrawWeight,
      targetScope: input.candidateCard.targetScope ?? mechanics.targetScope,
      isAttack: input.candidateCard.isAttack ?? mechanics.isAttack,
      isDefense: input.candidateCard.isDefense ?? mechanics.isDefense,
      effectGraph: irResult.graph,
      vfxPreset,
      tags: ["custom"],
    };

    const config = this.buildMatchConfig();
    return simulateCardTrials({
      candidateCard,
      registry: this.registry,
      config,
      trials: input.trials,
      mode: input.mode,
      seed: input.seed,
    });
  }
}

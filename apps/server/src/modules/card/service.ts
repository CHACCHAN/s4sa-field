import {
  type BalanceConfig,
  type BalanceReport,
  type CardCategory,
  type CardDefinition,
  type CardStatus,
  type EffectGraphV1,
  type Element,
  evaluateCardBalance,
  OFFICIAL_CARDS,
  OFFICIAL_STATUSES,
  type SessionUser,
  type StatusDefinition,
  type TargetScope,
  type VfxPresetV1,
  validateEffectGraph,
  vfxPresetV1Schema,
} from "@s4sa-field/shared";
import type { Env } from "../../config/env";
import type { CardRecord, CardRepository, CardRevisionRecord } from "./repository";

export class CardError extends Error {
  constructor(
    public readonly status: 400 | 401 | 403 | 404 | 409,
    public readonly code: string,
    message: string,
    public readonly details?: unknown,
  ) {
    super(message);
    this.name = "CardError";
  }
}

export interface CreateCardInput {
  name: string;
  description?: string;
  category: CardCategory;
  element?: Element;
  costMp?: number;
  costGold?: number;
  drawWeight?: number;
  imageAssetId?: string | null;
  status?: CardStatus;
  effectGraph?: unknown;
  vfxPreset?: unknown;
}

export interface UpdateCardInput {
  name?: string;
  description?: string;
  category?: CardCategory;
  element?: Element;
  costMp?: number;
  costGold?: number;
  drawWeight?: number;
  imageAssetId?: string | null;
  status?: CardStatus;
  effectGraph?: unknown;
  vfxPreset?: unknown;
}

export interface CardApiItem {
  id: string;
  authorId: string | null;
  isOfficial: boolean;
  name: string;
  description: string;
  category: CardCategory;
  element: Element;
  tier: "standard" | "exception";
  costMp: number;
  costGold: number;
  drawWeight: number;
  balanceScore: number;
  imageAssetId: string | null;
  imageUrl: string | null;
  currentRevisionId: string | null;
  revisionNo: number;
  currentRevisionNo: number;
  status: CardStatus;
  targetScope: TargetScope;
  isAttack?: boolean;
  isDefense?: boolean;
  tags?: readonly string[];
  effectGraph: EffectGraphV1;
  vfxPreset: VfxPresetV1;
  balanceReport: BalanceReport | null;
  createdAt?: string;
  updatedAt?: string;
}

export interface CardServiceDeps {
  env: Env;
  repository: CardRepository;
}

export function buildBalanceConfigFromEnv(env: Env): BalanceConfig {
  return {
    baseMaxHp: env.GAME_DEFAULT_HP,
    standardHpRatioCap: env.BALANCE_STANDARD_HP_RATIO_CAP,
    maxStandardPower: env.BALANCE_MAX_STANDARD_POWER,
    exceptionMaxProcRate: env.BALANCE_EXCEPTION_MAX_PROC_RATE,
    exceptionMinCost: env.BALANCE_EXCEPTION_MIN_COST,
    exceptionMaxDrawWeight: env.BALANCE_EXCEPTION_MAX_DRAW_WEIGHT,
  };
}

export function inferCardMechanics(
  effectGraph: EffectGraphV1,
  category: CardCategory,
): { targetScope: TargetScope; isAttack: boolean; isDefense: boolean } {
  let hasAttackEffect = false;
  let hasDefenseEffect = false;
  let targetScope: TargetScope = category === "armor" ? "self" : "none";

  for (const node of effectGraph.nodes) {
    if (node.type === "target.select") {
      if (node.params.mode === "all_enemies" || node.params.mode === "all_alive") {
        targetScope = "aoe";
      } else if (node.params.mode === "self") {
        targetScope = "self";
      } else {
        targetScope = "single";
      }
    }
    if (node.type === "action.deal_damage" && !node.params.selfDamage) {
      hasAttackEffect = true;
    }
    if (node.type === "action.instant_defeat") {
      hasAttackEffect = true;
    }
    if (
      node.type === "action.mitigate" ||
      node.type === "action.reflect" ||
      node.type === "action.negate"
    ) {
      hasDefenseEffect = true;
    }
  }

  if (category === "armor") {
    return { targetScope: "self", isAttack: false, isDefense: true };
  }

  if (targetScope === "none" && hasAttackEffect) {
    targetScope = "single";
  }

  return {
    targetScope,
    isAttack: hasAttackEffect,
    isDefense: hasDefenseEffect,
  };
}

function toCardApiItemFromDb(
  card: CardRecord,
  revision: CardRevisionRecord | null,
): CardApiItem | null {
  if (!revision) {
    return null;
  }
  const mechanics = inferCardMechanics(revision.effectGraph, card.category);
  return {
    id: card.id,
    authorId: card.authorId,
    isOfficial: card.isOfficial,
    name: card.name,
    description: card.description,
    category: card.category,
    element: card.element,
    tier: card.tier,
    costMp: card.costMp,
    costGold: card.costGold,
    drawWeight: card.drawWeight,
    balanceScore: card.balanceScore,
    imageAssetId: card.imageAssetId,
    imageUrl: card.imageAssetId ? `/api/assets/${card.imageAssetId}` : null,
    currentRevisionId: card.currentRevisionId,
    revisionNo: revision.revisionNo,
    currentRevisionNo: revision.revisionNo,
    status: card.status,
    targetScope: mechanics.targetScope,
    isAttack: mechanics.isAttack,
    isDefense: mechanics.isDefense,
    effectGraph: revision.effectGraph,
    vfxPreset: revision.vfxPreset,
    balanceReport: revision.balanceReport,
    createdAt: card.createdAt,
    updatedAt: card.updatedAt,
  };
}

function toCardApiItemFromOfficial(
  card: CardDefinition,
  balanceConfig: BalanceConfig,
): CardApiItem {
  const balanceReport = evaluateCardBalance(
    {
      effectGraph: card.effectGraph,
      costMp: card.costMp,
      costGold: card.costGold,
      drawWeight: card.drawWeight,
      category: card.category,
    },
    balanceConfig,
  );
  return {
    id: card.id,
    authorId: null,
    isOfficial: true,
    name: card.name,
    description: card.description,
    category: card.category,
    element: card.element,
    tier: card.tier,
    costMp: card.costMp,
    costGold: card.costGold,
    drawWeight: card.drawWeight,
    balanceScore: balanceReport.netPower,
    imageAssetId: null,
    imageUrl: null,
    currentRevisionId: null,
    revisionNo: 1,
    currentRevisionNo: 1,
    status: "published",
    targetScope: card.targetScope,
    isAttack: card.isAttack,
    isDefense: card.isDefense,
    tags: card.tags,
    effectGraph: card.effectGraph,
    vfxPreset: card.vfxPreset,
    balanceReport,
  };
}

export class CardService {
  private readonly officialById = new Map<string, CardDefinition>();
  private readonly balanceConfig: BalanceConfig;

  constructor(private readonly deps: CardServiceDeps) {
    this.balanceConfig = buildBalanceConfigFromEnv(deps.env);
    for (const card of OFFICIAL_CARDS) {
      this.officialById.set(card.id, card);
    }
  }

  private validateAndEvaluate(input: {
    effectGraph: unknown;
    vfxPreset: unknown;
    costMp: number;
    costGold: number;
    drawWeight?: number;
    category: CardCategory;
  }): {
    effectGraph: EffectGraphV1;
    vfxPreset: VfxPresetV1;
    balanceReport: BalanceReport;
  } {
    const irResult = validateEffectGraph(input.effectGraph);
    if (!irResult.ok) {
      throw new CardError(400, "INVALID_EFFECT_GRAPH", "Effect graph validation failed", {
        errors: irResult.errors,
      });
    }

    const vfxResult = vfxPresetV1Schema.safeParse(input.vfxPreset);
    if (!vfxResult.success) {
      throw new CardError(400, "INVALID_VFX_PRESET", "VFX preset validation failed", {
        issues: vfxResult.error.issues,
      });
    }

    const balanceReport = evaluateCardBalance(
      {
        effectGraph: irResult.graph,
        costMp: input.costMp,
        costGold: input.costGold,
        drawWeight: input.drawWeight,
        category: input.category,
      },
      this.balanceConfig,
    );

    if (!balanceReport.valid) {
      throw new CardError(
        400,
        "BALANCE_CONSTRAINT_VIOLATION",
        "Card violates balance constraints",
        {
          report: balanceReport,
          violations: balanceReport.violations,
        },
      );
    }

    return {
      effectGraph: irResult.graph,
      vfxPreset: vfxResult.data,
      balanceReport,
    };
  }

  private assertCanViewCard(card: CardRecord, viewer: SessionUser | null): void {
    if (card.status === "published") {
      return;
    }
    if (!viewer) {
      throw new CardError(403, "CARD_FORBIDDEN", "You do not have permission to view this card");
    }
    if (card.authorId !== viewer.id && viewer.role !== "admin") {
      throw new CardError(403, "CARD_FORBIDDEN", "You do not have permission to view this card");
    }
  }

  async listCards(viewer: SessionUser | null): Promise<{
    cards: CardApiItem[];
    statuses: readonly StatusDefinition[];
  }> {
    const officialItems = OFFICIAL_CARDS.map((card) =>
      toCardApiItemFromOfficial(card, this.balanceConfig),
    );
    const dbRows = await this.deps.repository.listVisibleCards(viewer?.id ?? null);
    const customItems: CardApiItem[] = [];
    for (const row of dbRows) {
      const item = toCardApiItemFromDb(row.card, row.currentRevision);
      if (item) {
        customItems.push(item);
      }
    }

    return {
      cards: [...officialItems, ...customItems],
      statuses: OFFICIAL_STATUSES,
    };
  }

  async getCard(
    id: string,
    viewer: SessionUser | null,
  ): Promise<{ card: CardApiItem; revisions: CardRevisionRecord[] }> {
    const official = this.officialById.get(id);
    if (official) {
      const item = toCardApiItemFromOfficial(official, this.balanceConfig);
      return {
        card: item,
        revisions: [],
      };
    }

    const found = await this.deps.repository.findCardById(id);
    if (!found) {
      throw new CardError(404, "CARD_NOT_FOUND", "Card not found");
    }
    this.assertCanViewCard(found.card, viewer);

    const item = toCardApiItemFromDb(found.card, found.currentRevision);
    if (!item) {
      throw new CardError(404, "CARD_REVISION_NOT_FOUND", "Card revision not found");
    }
    const revisions = await this.deps.repository.listRevisions(id);
    return { card: item, revisions };
  }

  async createCard(
    user: SessionUser,
    input: CreateCardInput,
  ): Promise<{ card: CardApiItem; revision: CardRevisionRecord }> {
    const costMp = input.costMp ?? 0;
    const costGold = input.costGold ?? 0;

    const { effectGraph, vfxPreset, balanceReport } = this.validateAndEvaluate({
      effectGraph: input.effectGraph,
      vfxPreset: input.vfxPreset,
      costMp,
      costGold,
      drawWeight: input.drawWeight,
      category: input.category,
    });

    const created = await this.deps.repository.createCardWithRevision({
      authorId: user.id,
      name: input.name.trim(),
      description: (input.description ?? "").trim(),
      category: input.category,
      element: input.element ?? "none",
      tier: balanceReport.tier,
      costMp,
      costGold,
      drawWeight: input.drawWeight ?? balanceReport.recommendedDrawWeight,
      balanceScore: balanceReport.netPower,
      imageAssetId: input.imageAssetId ?? null,
      status: input.status ?? "draft",
      effectGraph,
      vfxPreset,
      balanceReport,
    });

    const item = toCardApiItemFromDb(created.card, created.revision);
    if (!item) {
      throw new CardError(404, "CARD_REVISION_NOT_FOUND", "Failed to build created card");
    }
    return { card: item, revision: created.revision };
  }

  async updateCard(
    user: SessionUser,
    cardId: string,
    input: UpdateCardInput,
  ): Promise<{ card: CardApiItem; revision: CardRevisionRecord }> {
    if (this.officialById.has(cardId)) {
      throw new CardError(403, "OFFICIAL_CARD_READONLY", "Official cards cannot be modified");
    }

    const existing = await this.deps.repository.findCardById(cardId);
    if (!existing) {
      throw new CardError(404, "CARD_NOT_FOUND", "Card not found");
    }
    if (existing.card.isOfficial) {
      throw new CardError(403, "OFFICIAL_CARD_READONLY", "Official cards cannot be modified");
    }
    if (existing.card.authorId !== user.id && user.role !== "admin") {
      throw new CardError(403, "CARD_FORBIDDEN", "Only the owner or an admin can edit this card");
    }
    if (!existing.currentRevision) {
      throw new CardError(404, "CARD_REVISION_NOT_FOUND", "Card has no current revision");
    }

    const nextName = input.name !== undefined ? input.name.trim() : existing.card.name;
    const nextDescription =
      input.description !== undefined ? input.description.trim() : existing.card.description;
    const nextCategory = input.category ?? existing.card.category;
    const nextElement = input.element ?? existing.card.element;
    const nextCostMp = input.costMp ?? existing.card.costMp;
    const nextCostGold = input.costGold ?? existing.card.costGold;
    const nextStatus = input.status ?? existing.card.status;
    const nextImageAssetId =
      input.imageAssetId !== undefined ? input.imageAssetId : existing.card.imageAssetId;
    const nextDrawWeightInput = input.drawWeight !== undefined ? input.drawWeight : undefined;
    const nextEffectGraphRaw =
      input.effectGraph !== undefined ? input.effectGraph : existing.currentRevision.effectGraph;
    const nextVfxPresetRaw =
      input.vfxPreset !== undefined ? input.vfxPreset : existing.currentRevision.vfxPreset;

    const { effectGraph, vfxPreset, balanceReport } = this.validateAndEvaluate({
      effectGraph: nextEffectGraphRaw,
      vfxPreset: nextVfxPresetRaw,
      costMp: nextCostMp,
      costGold: nextCostGold,
      drawWeight: nextDrawWeightInput,
      category: nextCategory,
    });

    const updated = await this.deps.repository.updateCardWithNewRevision({
      cardId,
      updatedBy: user.id,
      name: nextName,
      description: nextDescription,
      category: nextCategory,
      element: nextElement,
      tier: balanceReport.tier,
      costMp: nextCostMp,
      costGold: nextCostGold,
      drawWeight: input.drawWeight ?? balanceReport.recommendedDrawWeight,
      balanceScore: balanceReport.netPower,
      imageAssetId: nextImageAssetId,
      status: nextStatus,
      effectGraph,
      vfxPreset,
      balanceReport,
    });

    if (!updated) {
      throw new CardError(404, "CARD_NOT_FOUND", "Card not found");
    }

    const item = toCardApiItemFromDb(updated.card, updated.revision);
    if (!item) {
      throw new CardError(404, "CARD_REVISION_NOT_FOUND", "Failed to build updated card");
    }
    return { card: item, revision: updated.revision };
  }

  async getCardRevisions(
    cardId: string,
    viewer: SessionUser | null,
  ): Promise<{ cardId: string; revisions: CardRevisionRecord[] }> {
    const official = this.officialById.get(cardId);
    if (official) {
      const balanceReport = evaluateCardBalance(
        {
          effectGraph: official.effectGraph,
          costMp: official.costMp,
          costGold: official.costGold,
          drawWeight: official.drawWeight,
          category: official.category,
        },
        this.balanceConfig,
      );
      return {
        cardId,
        revisions: [
          {
            id: `${official.id}-rev-1`,
            cardId: official.id,
            revisionNo: 1,
            irVersion: official.effectGraph.irVersion,
            effectGraph: official.effectGraph,
            vfxPreset: official.vfxPreset,
            balanceReport,
            createdBy: null,
            createdAt: new Date(0).toISOString(),
          },
        ],
      };
    }

    const found = await this.deps.repository.findCardById(cardId);
    if (!found) {
      throw new CardError(404, "CARD_NOT_FOUND", "Card not found");
    }
    this.assertCanViewCard(found.card, viewer);

    const revisions = await this.deps.repository.listRevisions(cardId);
    return { cardId, revisions };
  }

  /**
   * Loads playable custom CardDefinition entries from DB for Practice/Online matches.
   * Includes published cards and drafts authored by `userId`.
   */
  async getCardsForMatch(userId: string | null, cardIds: string[]): Promise<CardDefinition[]> {
    const uniqueIds = [...new Set(cardIds.filter((id) => id.trim().length > 0))];
    if (uniqueIds.length === 0) {
      return [];
    }

    const customIds: string[] = [];
    for (const id of uniqueIds) {
      if (!this.officialById.has(id)) {
        customIds.push(id);
      }
    }

    if (customIds.length === 0) {
      return [];
    }

    const rows = await this.deps.repository.findCardsByIds(customIds);
    const definitions: CardDefinition[] = [];

    for (const row of rows) {
      const { card, currentRevision } = row;
      if (!currentRevision) {
        continue;
      }
      if (card.category === "status") {
        continue;
      }
      const isVisible =
        card.status === "published" ||
        (userId !== null && card.authorId === userId && card.status !== "archived");
      if (!isVisible) {
        continue;
      }

      const irCheck = validateEffectGraph(currentRevision.effectGraph);
      const vfxCheck = vfxPresetV1Schema.safeParse(currentRevision.vfxPreset);
      if (!irCheck.ok || !vfxCheck.success) {
        continue;
      }

      const mechanics = inferCardMechanics(irCheck.graph, card.category);
      definitions.push({
        id: card.id,
        name: card.name,
        description: card.description,
        category: card.category,
        element: card.element,
        tier: card.tier,
        costMp: card.costMp,
        costGold: card.costGold,
        drawWeight: card.drawWeight,
        targetScope: mechanics.targetScope,
        isAttack: mechanics.isAttack,
        isDefense: mechanics.isDefense,
        effectGraph: irCheck.graph,
        vfxPreset: vfxCheck.data,
        tags: ["custom"],
      });
    }

    return definitions;
  }
}

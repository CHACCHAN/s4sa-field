import {
  type BalanceConfig,
  type BalanceReport,
  buildCard,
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
import type {
  CardRecord,
  CardRepository,
  CardRevisionRecord,
  CardWithRevision,
} from "./repository";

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
  price?: number;
  drawWeight?: number;
  imageAssetId?: string | null;
  /** 絵を借りる標準カードの id */
  imageCardId?: string | null;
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
  price?: number;
  drawWeight?: number;
  imageAssetId?: string | null;
  /** 絵を借りる標準カードの id */
  imageCardId?: string | null;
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
  price: number;
  drawWeight: number;
  balanceScore: number;
  imageAssetId: string | null;
  imageUrl: string | null;
  imageCardId: string | null;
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
    exceptionMinMp: env.BALANCE_EXCEPTION_MIN_MP,
    exceptionMaxDrawWeight: env.BALANCE_EXCEPTION_MAX_DRAW_WEIGHT,
  };
}

/** 工房でつくられたカードを、同梱のカードと同じ `buildCard` に通して対戦用カードにする。 */
function toCardDefinition(card: CardRecord, revision: CardRevisionRecord): CardDefinition | null {
  if (card.category === "status") {
    return null;
  }
  return buildCard({
    id: card.id,
    name: card.name,
    description: card.description,
    category: card.category,
    element: card.element,
    tier: card.tier,
    costMp: card.costMp,
    price: card.price,
    drawWeight: card.drawWeight,
    effectGraph: revision.effectGraph,
    vfxPreset: revision.vfxPreset,
    imageUrl: card.imageAssetId ? `/api/assets/${card.imageAssetId}` : null,
    imageCardId: card.imageCardId,
  });
}

interface CardApiMeta {
  authorId: string | null;
  isOfficial: boolean;
  balanceScore: number;
  imageAssetId: string | null;
  currentRevisionId: string | null;
  revisionNo: number;
  status: CardStatus;
  balanceReport: BalanceReport | null;
  createdAt?: string;
  updatedAt?: string;
}

/** 標準・自作を問わず、API に返すカードは必ずここで組み立てる。 */
function toCardApiItem(definition: CardDefinition, meta: CardApiMeta): CardApiItem {
  return {
    ...definition,
    ...meta,
    imageUrl: definition.imageUrl ?? null,
    imageCardId: definition.imageCardId ?? null,
    currentRevisionNo: meta.revisionNo,
  };
}

function toCardApiItemFromDb(
  card: CardRecord,
  revision: CardRevisionRecord | null,
): CardApiItem | null {
  const definition = revision ? toCardDefinition(card, revision) : null;
  if (!revision || !definition) {
    return null;
  }
  return toCardApiItem(definition, {
    authorId: card.authorId,
    // 工房でつくったカードは、公開した時点で公式カードになる
    isOfficial: card.isOfficial || card.status === "published",
    balanceScore: card.balanceScore,
    imageAssetId: card.imageAssetId,
    currentRevisionId: card.currentRevisionId,
    revisionNo: revision.revisionNo,
    status: card.status,
    balanceReport: revision.balanceReport,
    createdAt: card.createdAt,
    updatedAt: card.updatedAt,
  });
}

function toCardApiItemFromOfficial(
  card: CardDefinition,
  balanceConfig: BalanceConfig,
): CardApiItem {
  const balanceReport = evaluateCardBalance(card, balanceConfig);
  return toCardApiItem(card, {
    authorId: null,
    isOfficial: true,
    balanceScore: balanceReport.netPower,
    imageAssetId: null,
    currentRevisionId: null,
    revisionNo: 1,
    status: "published",
    balanceReport,
  });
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
    costMp?: number;
    price?: number;
    drawWeight?: number;
    category: CardCategory;
    element: Element;
  }): {
    effectGraph: EffectGraphV1;
    vfxPreset: VfxPresetV1;
    balanceReport: BalanceReport;
  } {
    if (input.category === "status" || input.category === "trade") {
      throw new CardError(
        400,
        "UNSUPPORTED_CATEGORY",
        "Statuses and trades cannot be saved as created cards",
      );
    }

    const irResult = validateEffectGraph(input.effectGraph);
    if (!irResult.ok) {
      throw new CardError(400, "INVALID_EFFECT_GRAPH", "Effect graph validation failed", {
        errors: irResult.errors,
      });
    }
    if (irResult.graph.nodes.some((node) => node.type === "action.trade")) {
      throw new CardError(400, "INVALID_EFFECT_GRAPH", "Created cards cannot contain trades");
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
        price: input.price,
        drawWeight: input.drawWeight,
        category: input.category,
        element: input.element,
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

  /** 絵を借りられるのは、絵を同梱している標準カードからだけ */
  private checkBorrowedArt(cardId: string | null | undefined): string | null {
    if (!cardId) return null;
    if (!this.officialById.has(cardId)) {
      throw new CardError(
        400,
        "UNKNOWN_CARD_ART",
        "The card to borrow the picture from is unknown",
      );
    }
    return cardId;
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
    const createdItems: CardApiItem[] = [];
    for (const row of dbRows) {
      const item = toCardApiItemFromDb(row.card, row.currentRevision);
      if (item) {
        createdItems.push(item);
      }
    }

    return {
      cards: [...officialItems, ...createdItems],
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
    const element = input.element ?? "none";
    const { effectGraph, vfxPreset, balanceReport } = this.validateAndEvaluate({
      effectGraph: input.effectGraph,
      vfxPreset: input.vfxPreset,
      costMp: input.costMp,
      price: input.price,
      drawWeight: input.drawWeight,
      category: input.category,
      element,
    });

    const created = await this.deps.repository.createCardWithRevision({
      authorId: user.id,
      name: input.name.trim(),
      description: (input.description ?? "").trim(),
      category: input.category,
      element,
      tier: balanceReport.tier,
      costMp: balanceReport.costMp,
      price: balanceReport.price,
      drawWeight: input.drawWeight ?? balanceReport.recommendedDrawWeight,
      balanceScore: balanceReport.netPower,
      imageAssetId: input.imageAssetId ?? null,
      imageCardId: this.checkBorrowedArt(input.imageCardId),
      status: input.status ?? "published",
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

  /** 直したり消したりできるのは、作者と管理者だけ。同梱のカードはだれにも変えられない */
  private async findOwnCard(user: SessionUser, cardId: string): Promise<CardWithRevision> {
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
      throw new CardError(403, "CARD_FORBIDDEN", "Only the owner or an admin can change this card");
    }
    return existing;
  }

  /** 始まっている対戦は開始時のカードを控えているので、消しても変わらない */
  async deleteCard(user: SessionUser, cardId: string): Promise<void> {
    await this.findOwnCard(user, cardId);
    if (!(await this.deps.repository.deleteCard(cardId))) {
      throw new CardError(404, "CARD_NOT_FOUND", "Card not found");
    }
  }

  async updateCard(
    user: SessionUser,
    cardId: string,
    input: UpdateCardInput,
  ): Promise<{ card: CardApiItem; revision: CardRevisionRecord }> {
    const existing = await this.findOwnCard(user, cardId);
    if (!existing.currentRevision) {
      throw new CardError(404, "CARD_REVISION_NOT_FOUND", "Card has no current revision");
    }

    const nextName = input.name !== undefined ? input.name.trim() : existing.card.name;
    const nextDescription =
      input.description !== undefined ? input.description.trim() : existing.card.description;
    const nextCategory = input.category ?? existing.card.category;
    const nextElement = input.element ?? existing.card.element;
    const nextCostMp = input.costMp ?? existing.card.costMp;
    const nextPrice = input.price ?? existing.card.price;
    const nextStatus = input.status ?? existing.card.status;
    const nextImageAssetId =
      input.imageAssetId !== undefined ? input.imageAssetId : existing.card.imageAssetId;
    // 借りた元のカードがあとで無くなっていても、そのまま保存しなおせるようにする
    const nextImageCardId =
      input.imageCardId === undefined || input.imageCardId === existing.card.imageCardId
        ? existing.card.imageCardId
        : this.checkBorrowedArt(input.imageCardId);
    const nextDrawWeightInput = input.drawWeight !== undefined ? input.drawWeight : undefined;
    const nextEffectGraphRaw =
      input.effectGraph !== undefined ? input.effectGraph : existing.currentRevision.effectGraph;
    const nextVfxPresetRaw =
      input.vfxPreset !== undefined ? input.vfxPreset : existing.currentRevision.vfxPreset;

    const { effectGraph, vfxPreset, balanceReport } = this.validateAndEvaluate({
      effectGraph: nextEffectGraphRaw,
      vfxPreset: nextVfxPresetRaw,
      costMp: nextCostMp,
      price: nextPrice,
      drawWeight: nextDrawWeightInput,
      category: nextCategory,
      element: nextElement,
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
      price: nextPrice,
      drawWeight: input.drawWeight ?? balanceReport.recommendedDrawWeight,
      balanceScore: balanceReport.netPower,
      imageAssetId: nextImageAssetId,
      imageCardId: nextImageCardId,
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
      const balanceReport = evaluateCardBalance(official, this.balanceConfig);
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

  /** 工房でつくられ、公式カードになっているカードをすべて対戦用に組み立てる。 */
  async getCardsForMatch(): Promise<CardDefinition[]> {
    const rows = await this.deps.repository.listVisibleCards(null);
    return rows.flatMap(({ card, currentRevision }) => {
      if (!currentRevision) return [];
      const irCheck = validateEffectGraph(currentRevision.effectGraph);
      const vfxCheck = vfxPresetV1Schema.safeParse(currentRevision.vfxPreset);
      if (!irCheck.ok || !vfxCheck.success) return [];
      const definition = toCardDefinition(card, {
        ...currentRevision,
        effectGraph: irCheck.graph,
        vfxPreset: vfxCheck.data,
      });
      return definition ? [definition] : [];
    });
  }
}

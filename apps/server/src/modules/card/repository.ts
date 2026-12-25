import { randomUUID } from "node:crypto";
import type {
  BalanceReport,
  CardCategory,
  CardStatus,
  CardTier,
  EffectGraphV1,
  Element,
  VfxPresetV1,
} from "@s4sa-field/shared";
import type {
  Prisma,
  Card as PrismaCard,
  CardRevision as PrismaCardRevision,
} from "../../generated/prisma/client";
import type { Database } from "../../infra/db";

export interface CardRecord {
  id: string;
  authorId: string | null;
  isOfficial: boolean;
  name: string;
  description: string;
  category: CardCategory;
  element: Element;
  tier: CardTier;
  costMp: number;
  price: number;
  drawWeight: number;
  balanceScore: number;
  imageAssetId: string | null;
  imageCardId: string | null;
  currentRevisionId: string | null;
  status: CardStatus;
  createdAt: string;
  updatedAt: string;
}

export interface CardRevisionRecord {
  id: string;
  cardId: string;
  revisionNo: number;
  irVersion: number;
  effectGraph: EffectGraphV1;
  vfxPreset: VfxPresetV1;
  balanceReport: BalanceReport;
  createdBy: string | null;
  createdAt: string;
}

export interface CardWithRevision {
  card: CardRecord;
  currentRevision: CardRevisionRecord | null;
}

export interface CreateCardRepoInput {
  authorId: string;
  name: string;
  description: string;
  category: CardCategory;
  element: Element;
  tier: CardTier;
  costMp: number;
  price: number;
  drawWeight: number;
  balanceScore: number;
  imageAssetId: string | null;
  imageCardId: string | null;
  status: CardStatus;
  effectGraph: EffectGraphV1;
  vfxPreset: VfxPresetV1;
  balanceReport: BalanceReport;
}

export interface UpdateCardRepoInput {
  cardId: string;
  updatedBy: string;
  name: string;
  description: string;
  category: CardCategory;
  element: Element;
  tier: CardTier;
  costMp: number;
  price: number;
  drawWeight: number;
  balanceScore: number;
  imageAssetId: string | null;
  imageCardId: string | null;
  status: CardStatus;
  effectGraph: EffectGraphV1;
  vfxPreset: VfxPresetV1;
  balanceReport: BalanceReport;
}

export interface CardRepository {
  listVisibleCards(viewerUserId: string | null): Promise<CardWithRevision[]>;
  findCardById(id: string): Promise<CardWithRevision | null>;
  findCardsByIds(ids: string[]): Promise<CardWithRevision[]>;
  listRevisions(cardId: string): Promise<CardRevisionRecord[]>;
  createCardWithRevision(input: CreateCardRepoInput): Promise<{
    card: CardRecord;
    revision: CardRevisionRecord;
  }>;
  updateCardWithNewRevision(input: UpdateCardRepoInput): Promise<{
    card: CardRecord;
    revision: CardRevisionRecord;
  } | null>;
  /** カードを、直してきた記録ごと消す。もう無ければ false */
  deleteCard(cardId: string): Promise<boolean>;
}

const CARD_CATEGORY_SET = new Set<string>(["weapon", "armor", "miracle", "item", "status"]);
const ELEMENT_SET = new Set<string>(["none", "fire", "water", "wood", "earth", "light", "dark"]);
const CARD_TIER_SET = new Set<string>(["standard", "exception"]);
const CARD_STATUS_SET = new Set<string>(["draft", "published", "archived"]);

function decimalToNumber(value: unknown): number {
  if (typeof value === "number") {
    return value;
  }
  if (typeof value === "string") {
    const parsed = Number.parseFloat(value);
    return Number.isFinite(parsed) ? parsed : 0;
  }
  if (value && typeof value === "object" && "toNumber" in value) {
    const fn = (value as { toNumber?: unknown }).toNumber;
    if (typeof fn === "function") {
      return fn.call(value) as number;
    }
  }
  return 0;
}

function toCardRecord(row: PrismaCard): CardRecord {
  const category = CARD_CATEGORY_SET.has(row.category) ? (row.category as CardCategory) : "weapon";
  const element = ELEMENT_SET.has(row.element) ? (row.element as Element) : "none";
  const tier = CARD_TIER_SET.has(row.tier) ? (row.tier as CardTier) : "standard";
  const status = CARD_STATUS_SET.has(row.status) ? (row.status as CardStatus) : "draft";

  return {
    id: row.id,
    authorId: row.authorId ?? null,
    isOfficial: row.isOfficial,
    name: row.name,
    description: row.description,
    category,
    element,
    tier,
    costMp: row.costMp,
    price: row.price,
    drawWeight: row.drawWeight,
    balanceScore: decimalToNumber(row.balanceScore),
    imageAssetId: row.imageAssetId ?? null,
    imageCardId: row.imageCardId ?? null,
    currentRevisionId: row.currentRevisionId ?? null,
    status,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

function toRevisionRecord(row: PrismaCardRevision): CardRevisionRecord {
  return {
    id: row.id,
    cardId: row.cardId,
    revisionNo: row.revisionNo,
    irVersion: row.irVersion,
    effectGraph: row.effectGraph as unknown as EffectGraphV1,
    vfxPreset: row.vfxPreset as unknown as VfxPresetV1,
    balanceReport: row.balanceReport as unknown as BalanceReport,
    createdBy: row.createdBy ?? null,
    createdAt: row.createdAt.toISOString(),
  };
}

function isUuid(value: string): boolean {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value);
}

export class PrismaCardRepository implements CardRepository {
  constructor(private readonly db: Database) {}

  async listVisibleCards(viewerUserId: string | null): Promise<CardWithRevision[]> {
    const rows = await this.db.card.findMany({
      where: viewerUserId
        ? {
            OR: [{ status: "published" }, { authorId: viewerUserId, status: { not: "archived" } }],
          }
        : { status: "published" },
      include: { currentRevision: true },
      orderBy: { updatedAt: "desc" },
    });

    return rows.map((row) => ({
      card: toCardRecord(row),
      currentRevision: row.currentRevision ? toRevisionRecord(row.currentRevision) : null,
    }));
  }

  async findCardById(id: string): Promise<CardWithRevision | null> {
    if (!isUuid(id)) {
      return null;
    }
    const row = await this.db.card.findUnique({
      where: { id },
      include: { currentRevision: true },
    });
    if (!row) {
      return null;
    }
    return {
      card: toCardRecord(row),
      currentRevision: row.currentRevision ? toRevisionRecord(row.currentRevision) : null,
    };
  }

  async findCardsByIds(ids: string[]): Promise<CardWithRevision[]> {
    const validIds = ids.filter(isUuid);
    if (validIds.length === 0) {
      return [];
    }
    const rows = await this.db.card.findMany({
      where: { id: { in: validIds } },
      include: { currentRevision: true },
    });
    return rows.map((row) => ({
      card: toCardRecord(row),
      currentRevision: row.currentRevision ? toRevisionRecord(row.currentRevision) : null,
    }));
  }

  async listRevisions(cardId: string): Promise<CardRevisionRecord[]> {
    if (!isUuid(cardId)) {
      return [];
    }
    const rows = await this.db.cardRevision.findMany({
      where: { cardId },
      orderBy: { revisionNo: "desc" },
    });
    return rows.map(toRevisionRecord);
  }

  async createCardWithRevision(input: CreateCardRepoInput): Promise<{
    card: CardRecord;
    revision: CardRevisionRecord;
  }> {
    return this.db.$transaction(async (tx) => {
      const createdCard = await tx.card.create({
        data: {
          authorId: input.authorId,
          isOfficial: false,
          name: input.name,
          description: input.description,
          category: input.category,
          element: input.element,
          tier: input.tier,
          costMp: input.costMp,
          price: input.price,
          drawWeight: input.drawWeight,
          balanceScore: input.balanceScore.toFixed(2),
          imageAssetId: input.imageAssetId,
          imageCardId: input.imageCardId,
          status: input.status,
        },
      });

      const createdRevision = await tx.cardRevision.create({
        data: {
          cardId: createdCard.id,
          revisionNo: 1,
          irVersion: input.effectGraph.irVersion,
          effectGraph: input.effectGraph as unknown as Prisma.InputJsonValue,
          vfxPreset: input.vfxPreset as unknown as Prisma.InputJsonValue,
          balanceReport: input.balanceReport as unknown as Prisma.InputJsonValue,
          createdBy: input.authorId,
        },
      });

      const updatedCard = await tx.card.update({
        where: { id: createdCard.id },
        data: {
          currentRevisionId: createdRevision.id,
        },
      });

      return {
        card: toCardRecord(updatedCard),
        revision: toRevisionRecord(createdRevision),
      };
    });
  }

  async updateCardWithNewRevision(input: UpdateCardRepoInput): Promise<{
    card: CardRecord;
    revision: CardRevisionRecord;
  } | null> {
    if (!isUuid(input.cardId)) {
      return null;
    }

    return this.db.$transaction(async (tx) => {
      const existing = await tx.card.findUnique({ where: { id: input.cardId } });
      if (!existing) {
        return null;
      }

      const lastRevision = await tx.cardRevision.findFirst({
        where: { cardId: input.cardId },
        orderBy: { revisionNo: "desc" },
        select: { revisionNo: true },
      });
      const nextRevisionNo = (lastRevision?.revisionNo ?? 0) + 1;

      const createdRevision = await tx.cardRevision.create({
        data: {
          cardId: input.cardId,
          revisionNo: nextRevisionNo,
          irVersion: input.effectGraph.irVersion,
          effectGraph: input.effectGraph as unknown as Prisma.InputJsonValue,
          vfxPreset: input.vfxPreset as unknown as Prisma.InputJsonValue,
          balanceReport: input.balanceReport as unknown as Prisma.InputJsonValue,
          createdBy: input.updatedBy,
        },
      });

      const updatedCard = await tx.card.update({
        where: { id: input.cardId },
        data: {
          name: input.name,
          description: input.description,
          category: input.category,
          element: input.element,
          tier: input.tier,
          costMp: input.costMp,
          price: input.price,
          drawWeight: input.drawWeight,
          balanceScore: input.balanceScore.toFixed(2),
          imageAssetId: input.imageAssetId,
          imageCardId: input.imageCardId,
          status: input.status,
          currentRevisionId: createdRevision.id,
          updatedAt: new Date(),
        },
      });

      return {
        card: toCardRecord(updatedCard),
        revision: toRevisionRecord(createdRevision),
      };
    });
  }

  async deleteCard(cardId: string): Promise<boolean> {
    if (!isUuid(cardId)) {
      return false;
    }
    const { count } = await this.db.card.deleteMany({ where: { id: cardId } });
    return count > 0;
  }
}

export class InMemoryCardRepository implements CardRepository {
  readonly cards = new Map<string, CardRecord>();
  readonly revisions = new Map<string, CardRevisionRecord[]>();

  async deleteCard(cardId: string): Promise<boolean> {
    this.revisions.delete(cardId);
    return this.cards.delete(cardId);
  }

  async listVisibleCards(viewerUserId: string | null): Promise<CardWithRevision[]> {
    const items: CardWithRevision[] = [];
    for (const card of this.cards.values()) {
      const visible =
        card.status === "published" ||
        (viewerUserId !== null && card.authorId === viewerUserId && card.status !== "archived");
      if (!visible) {
        continue;
      }
      const cardRevs = this.revisions.get(card.id) ?? [];
      const currentRevision =
        cardRevs.find((r) => r.id === card.currentRevisionId) ?? cardRevs[0] ?? null;
      items.push({
        card: { ...card },
        currentRevision: currentRevision ? { ...currentRevision } : null,
      });
    }
    items.sort((a, b) => b.card.updatedAt.localeCompare(a.card.updatedAt));
    return items;
  }

  async findCardById(id: string): Promise<CardWithRevision | null> {
    const card = this.cards.get(id);
    if (!card) {
      return null;
    }
    const cardRevs = this.revisions.get(id) ?? [];
    const currentRevision =
      cardRevs.find((r) => r.id === card.currentRevisionId) ?? cardRevs[0] ?? null;
    return {
      card: { ...card },
      currentRevision: currentRevision ? { ...currentRevision } : null,
    };
  }

  async findCardsByIds(ids: string[]): Promise<CardWithRevision[]> {
    const result: CardWithRevision[] = [];
    for (const id of ids) {
      const item = await this.findCardById(id);
      if (item) {
        result.push(item);
      }
    }
    return result;
  }

  async listRevisions(cardId: string): Promise<CardRevisionRecord[]> {
    const list = this.revisions.get(cardId) ?? [];
    return [...list].sort((a, b) => b.revisionNo - a.revisionNo).map((r) => ({ ...r }));
  }

  async createCardWithRevision(input: CreateCardRepoInput): Promise<{
    card: CardRecord;
    revision: CardRevisionRecord;
  }> {
    const now = new Date().toISOString();
    const cardId = randomUUID();
    const revisionId = randomUUID();

    const revision: CardRevisionRecord = {
      id: revisionId,
      cardId,
      revisionNo: 1,
      irVersion: input.effectGraph.irVersion,
      effectGraph: structuredClone(input.effectGraph),
      vfxPreset: structuredClone(input.vfxPreset),
      balanceReport: structuredClone(input.balanceReport),
      createdBy: input.authorId,
      createdAt: now,
    };

    const card: CardRecord = {
      id: cardId,
      authorId: input.authorId,
      isOfficial: false,
      name: input.name,
      description: input.description,
      category: input.category,
      element: input.element,
      tier: input.tier,
      costMp: input.costMp,
      price: input.price,
      drawWeight: input.drawWeight,
      balanceScore: Math.round(input.balanceScore * 100) / 100,
      imageAssetId: input.imageAssetId,
      imageCardId: input.imageCardId,
      currentRevisionId: revisionId,
      status: input.status,
      createdAt: now,
      updatedAt: now,
    };

    this.cards.set(cardId, card);
    this.revisions.set(cardId, [revision]);

    return { card: { ...card }, revision: { ...revision } };
  }

  async updateCardWithNewRevision(input: UpdateCardRepoInput): Promise<{
    card: CardRecord;
    revision: CardRevisionRecord;
  } | null> {
    const existing = this.cards.get(input.cardId);
    if (!existing) {
      return null;
    }

    const list = this.revisions.get(input.cardId) ?? [];
    const maxNo = list.reduce((max, r) => Math.max(max, r.revisionNo), 0);
    const now = new Date().toISOString();
    const revisionId = randomUUID();

    const revision: CardRevisionRecord = {
      id: revisionId,
      cardId: input.cardId,
      revisionNo: maxNo + 1,
      irVersion: input.effectGraph.irVersion,
      effectGraph: structuredClone(input.effectGraph),
      vfxPreset: structuredClone(input.vfxPreset),
      balanceReport: structuredClone(input.balanceReport),
      createdBy: input.updatedBy,
      createdAt: now,
    };

    const updated: CardRecord = {
      ...existing,
      name: input.name,
      description: input.description,
      category: input.category,
      element: input.element,
      tier: input.tier,
      costMp: input.costMp,
      price: input.price,
      drawWeight: input.drawWeight,
      balanceScore: Math.round(input.balanceScore * 100) / 100,
      imageAssetId: input.imageAssetId,
      imageCardId: input.imageCardId,
      status: input.status,
      currentRevisionId: revisionId,
      updatedAt: now,
    };

    this.cards.set(input.cardId, updated);
    this.revisions.set(input.cardId, [revision, ...list]);

    return { card: { ...updated }, revision: { ...revision } };
  }
}

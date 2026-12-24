import type {
  CardCategory,
  CardDefinition,
  CardPatchProposal,
  CardSummary,
  CardTier,
  EffectGraphV1,
  Element,
  NodeCatalogCategory,
  PortType,
  VfxPresetV1,
} from "@s4sa-field/shared";
import { buildCard, IR_VERSION, OFFICIAL_CARDS, VFX_TEMPLATES } from "@s4sa-field/shared";
import { CATEGORY_LABELS, ELEMENT_META } from "../battle/labels";

export type EditableCardCategory = Exclude<CardCategory, "status" | "trade">;
/** 工房でつくれる種類に直す。取引は標準カードだけのもの */
function editableCategory(category: CardCategory): EditableCardCategory {
  return category === "status" || category === "trade" ? "item" : category;
}

export type EditableCardStatus = "draft" | "published" | "archived";

export interface EditorCardDraft {
  /** Database card UUID once saved; null for unsaved new drafts */
  persistedId: string | null;
  /** Local/graph identifier used inside effectGraph.id */
  graphId: string;
  revision: number;
  status: EditableCardStatus;
  name: string;
  description: string;
  category: EditableCardCategory;
  element: Element;
  costMp: number;
  price: number;
  drawWeight: number;
  imageAssetId: string | null;
  imageUrl: string | null;
  effectGraph: EffectGraphV1;
  vfxPreset: VfxPresetV1;
}

export interface EditorHistoryState {
  past: EditorCardDraft[];
  present: EditorCardDraft;
  future: EditorCardDraft[];
}

export const MAX_UNDO_HISTORY = 50;

export interface CardPatchProposalData {
  name?: string;
  description?: string;
  category?: EditableCardCategory;
  element?: Element;
  costMp?: number;
  price?: number;
  drawWeight?: number;
  effectGraph?: EffectGraphV1;
  vfxPreset?: VfxPresetV1;
  summary: string;
}

export interface ProposalDiffItem {
  field: string;
  label: string;
  before: string;
  after: string;
}

export interface NodeCategoryVisual {
  label: string;
  /** 部品の見出しと、一覧の印に使う色 */
  color: string;
}

export const NODE_CATEGORY_META: Record<NodeCatalogCategory, NodeCategoryVisual> = {
  trigger: { label: "きっかけ", color: "var(--color-ink)" },
  condition: { label: "条件", color: "var(--color-elem-water)" },
  logic: { label: "判定", color: "var(--color-elem-dark)" },
  math: { label: "計算", color: "var(--color-gold)" },
  target: { label: "対象", color: "var(--color-elem-wood)" },
  action: { label: "効果", color: "var(--color-elem-fire)" },
  status: { label: "病・災い・加護", color: "var(--color-blood)" },
  vfx: { label: "演出", color: "var(--color-elem-light)" },
};

export const NODE_CATEGORY_ORDER: readonly NodeCatalogCategory[] = [
  "trigger",
  "target",
  "action",
  "status",
  "condition",
  "logic",
  "math",
  "vfx",
];

export const PORT_TYPE_META: Record<PortType, { label: string; color: string }> = {
  flow: { label: "流れ", color: "var(--color-ink)" },
  number: { label: "数", color: "var(--color-elem-water)" },
  boolean: { label: "判定", color: "var(--color-elem-dark)" },
  target: { label: "対象", color: "var(--color-elem-wood)" },
  element: { label: "属性", color: "var(--color-elem-fire)" },
};

const PORT_NAME_LABELS = new Map<string, string>([
  ["flow", "流れ"],
  ["true", "はい"],
  ["false", "いいえ"],
  ["then", "はい"],
  ["else", "いいえ"],
  ["result", "判定"],
  ["condition", "判定"],
  ["target", "対象"],
  ["amount", "量"],
  ["element", "属性"],
  ["left", "左"],
  ["right", "右"],
  ["value", "答え"],
]);

export function portLabel(name: string): string {
  return PORT_NAME_LABELS.get(name) ?? name.toUpperCase();
}

export function createStarterDraft(): EditorCardDraft {
  const graphId = `custom_${Math.random().toString(36).slice(2, 8)}`;
  return {
    persistedId: null,
    graphId,
    revision: 0,
    status: "draft",
    name: "名もなきカード",
    description: "火の8ダメージを与える。",
    category: "weapon",
    element: "fire",
    costMp: 0,
    price: 12,
    drawWeight: 69,
    imageAssetId: null,
    imageUrl: null,
    effectGraph: {
      irVersion: IR_VERSION,
      id: graphId,
      nodes: [
        {
          id: "t1",
          type: "trigger.on_event",
          position: { x: 40, y: 120 },
          params: { event: "action.declared" },
        },
        {
          id: "sel1",
          type: "target.select",
          position: { x: 40, y: 260 },
          params: { mode: "selected" },
        },
        {
          id: "dmg1",
          type: "action.deal_damage",
          position: { x: 340, y: 160 },
          params: { amount: 8, element: "fire", kind: "flat" },
        },
        {
          id: "vfx1",
          type: "vfx.emit",
          position: { x: 640, y: 160 },
          params: { presetRef: "self" },
        },
      ],
      edges: [
        { id: "e1", from: "t1", fromPort: "flow", to: "dmg1", toPort: "flow" },
        { id: "e2", from: "sel1", fromPort: "target", to: "dmg1", toPort: "target" },
        { id: "e3", from: "dmg1", fromPort: "flow", to: "vfx1", toPort: "flow" },
      ],
    },
    vfxPreset: structuredClone(VFX_TEMPLATES.fire),
  };
}

export function cardDefinitionToDraft(
  card: CardDefinition,
  options?: {
    persistedId?: string | null;
    revision?: number;
    status?: EditableCardStatus;
    imageAssetId?: string | null;
    imageUrl?: string | null;
  },
): EditorCardDraft {
  const graphId =
    options?.persistedId !== null && options?.persistedId !== undefined
      ? card.effectGraph.id
      : `custom_${card.id}_${Math.random().toString(36).slice(2, 6)}`;
  return {
    persistedId: options?.persistedId ?? null,
    graphId,
    revision: options?.revision ?? 0,
    status: options?.status ?? "draft",
    name: card.name,
    description: card.description,
    category: editableCategory(card.category),
    element: card.element,
    costMp: card.costMp,
    price: card.price,
    drawWeight: card.drawWeight,
    imageAssetId: options?.imageAssetId ?? null,
    imageUrl: options?.imageUrl ?? null,
    effectGraph: {
      ...structuredClone(card.effectGraph),
      id: graphId,
    },
    vfxPreset: structuredClone(card.vfxPreset),
  };
}

export function cardSummaryToDraft(card: CardSummary): EditorCardDraft {
  return {
    persistedId: card.id,
    graphId: card.effectGraph.id,
    revision: card.currentRevisionNo,
    status: card.status,
    name: card.name,
    description: card.description,
    category: editableCategory(card.category),
    element: card.element,
    costMp: card.costMp,
    price: card.price,
    drawWeight: card.drawWeight,
    imageAssetId: card.imageAssetId,
    imageUrl: card.imageAssetId ? `/api/assets/${encodeURIComponent(card.imageAssetId)}` : null,
    effectGraph: structuredClone(card.effectGraph),
    vfxPreset: card.vfxPreset
      ? structuredClone(card.vfxPreset)
      : structuredClone(VFX_TEMPLATES.none),
  };
}

export function normalizeAiProposal(proposal: CardPatchProposal): CardPatchProposalData {
  return {
    name: proposal.name,
    description: proposal.description,
    category: proposal.category && editableCategory(proposal.category),
    element: proposal.element,
    costMp: proposal.costMp,
    price: proposal.price,
    effectGraph: proposal.effectGraph,
    vfxPreset: proposal.vfxPreset ?? undefined,
    summary: proposal.summary,
  };
}

/** ひな形に使える標準カード。取引は工房ではつくれない */
export function getOfficialCardTemplates(): readonly CardDefinition[] {
  return OFFICIAL_CARDS.filter((card) => !card.trade);
}

export function draftToCandidateCard(
  draft: EditorCardDraft,
  tier: CardTier = "standard",
): CardDefinition {
  return buildCard({
    id: draft.persistedId ?? draft.graphId,
    name: draft.name.trim() || "名もなきカード",
    description: draft.description,
    category: draft.category,
    element: draft.element,
    tier,
    costMp: draft.costMp,
    price: draft.price,
    drawWeight: draft.drawWeight,
    effectGraph: {
      ...draft.effectGraph,
      id: draft.graphId,
    },
    vfxPreset: draft.vfxPreset,
    imageUrl: draft.imageUrl,
  });
}

export function applyProposalToDraft(
  current: EditorCardDraft,
  proposal: CardPatchProposalData,
): EditorCardDraft {
  const nextGraph = proposal.effectGraph
    ? {
        ...structuredClone(proposal.effectGraph),
        id: current.graphId,
      }
    : current.effectGraph;

  return {
    ...current,
    name: proposal.name ?? current.name,
    description: proposal.description ?? current.description,
    category: proposal.category ?? current.category,
    element: proposal.element ?? current.element,
    costMp: proposal.costMp ?? current.costMp,
    price: proposal.price ?? current.price,
    drawWeight: proposal.drawWeight ?? current.drawWeight,
    effectGraph: nextGraph,
    vfxPreset: proposal.vfxPreset ? structuredClone(proposal.vfxPreset) : current.vfxPreset,
  };
}

export function computeProposalDiff(
  current: EditorCardDraft,
  proposal: CardPatchProposalData,
): ProposalDiffItem[] {
  const diffs: ProposalDiffItem[] = [];

  if (proposal.name !== undefined && proposal.name !== current.name) {
    diffs.push({ field: "name", label: "カード名", before: current.name, after: proposal.name });
  }
  if (proposal.description !== undefined && proposal.description !== current.description) {
    diffs.push({
      field: "description",
      label: "説明",
      before: current.description || "なし",
      after: proposal.description,
    });
  }
  if (proposal.category !== undefined && proposal.category !== current.category) {
    diffs.push({
      field: "category",
      label: "種類",
      before: CATEGORY_LABELS[current.category],
      after: CATEGORY_LABELS[proposal.category],
    });
  }
  if (proposal.element !== undefined && proposal.element !== current.element) {
    diffs.push({
      field: "element",
      label: "属性",
      before: ELEMENT_META[current.element].label,
      after: ELEMENT_META[proposal.element].label,
    });
  }
  if (proposal.costMp !== undefined && proposal.costMp !== current.costMp) {
    diffs.push({
      field: "costMp",
      label: "MP",
      before: String(current.costMp),
      after: String(proposal.costMp),
    });
  }
  if (proposal.price !== undefined && proposal.price !== current.price) {
    diffs.push({
      field: "price",
      label: "値段",
      before: String(current.price),
      after: String(proposal.price),
    });
  }
  if (proposal.effectGraph) {
    const beforeNodes = current.effectGraph.nodes.length;
    const afterNodes = proposal.effectGraph.nodes.length;
    diffs.push({
      field: "effectGraph",
      label: "効果",
      before: `部品${beforeNodes}個`,
      after: `部品${afterNodes}個`,
    });
  }
  if (proposal.vfxPreset) {
    diffs.push({
      field: "vfxPreset",
      label: "演出",
      before: `${current.vfxPreset.layers.length}層`,
      after: `${proposal.vfxPreset.layers.length}層`,
    });
  }

  return diffs;
}

export function pushHistory(
  history: EditorHistoryState,
  nextDraft: EditorCardDraft,
): EditorHistoryState {
  const past = [...history.past, history.present];
  if (past.length > MAX_UNDO_HISTORY) {
    past.shift();
  }
  return {
    past,
    present: nextDraft,
    future: [],
  };
}

export function undoHistory(history: EditorHistoryState): EditorHistoryState {
  if (history.past.length === 0) return history;
  const previous = history.past[history.past.length - 1];
  if (!previous) return history;
  return {
    past: history.past.slice(0, -1),
    present: previous,
    future: [history.present, ...history.future].slice(0, MAX_UNDO_HISTORY),
  };
}

export function redoHistory(history: EditorHistoryState): EditorHistoryState {
  if (history.future.length === 0) return history;
  const next = history.future[0];
  if (!next) return history;
  return {
    past: [...history.past, history.present].slice(-MAX_UNDO_HISTORY),
    present: next,
    future: history.future.slice(1),
  };
}

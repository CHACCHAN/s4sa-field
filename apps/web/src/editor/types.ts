import type {
  CardCategory,
  CardDefinition,
  CardPatchProposal,
  CardSummary,
  CardTier,
  EffectGraphV1,
  Element,
  NodeCatalogCategory,
  TargetScope,
  VfxPresetV1,
} from "@s4sa-field/shared";
import { IR_VERSION, OFFICIAL_CARDS, VFX_TEMPLATES } from "@s4sa-field/shared";

export type EditableCardCategory = Exclude<CardCategory, "status">;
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
  costGold: number;
  drawWeight: number;
  targetScope: TargetScope;
  isAttack: boolean;
  isDefense: boolean;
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
  costGold?: number;
  drawWeight?: number;
  targetScope?: TargetScope;
  isAttack?: boolean;
  isDefense?: boolean;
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
  id: NodeCatalogCategory;
  label: string;
  headerBg: string;
  border: string;
  borderSelected: string;
  badgeText: string;
  accentDot: string;
}

export const NODE_CATEGORY_META: Record<NodeCatalogCategory, NodeCategoryVisual> = {
  trigger: {
    id: "trigger",
    label: "トリガー",
    headerBg: "bg-amber-500/20",
    border: "border-amber-400/45",
    borderSelected: "border-amber-300 ring-2 ring-amber-400/40",
    badgeText: "text-amber-200",
    accentDot: "bg-amber-400",
  },
  condition: {
    id: "condition",
    label: "条件",
    headerBg: "bg-sky-500/20",
    border: "border-sky-400/45",
    borderSelected: "border-sky-300 ring-2 ring-sky-400/40",
    badgeText: "text-sky-200",
    accentDot: "bg-sky-400",
  },
  logic: {
    id: "logic",
    label: "論理",
    headerBg: "bg-violet-500/20",
    border: "border-violet-400/45",
    borderSelected: "border-violet-300 ring-2 ring-violet-400/40",
    badgeText: "text-violet-200",
    accentDot: "bg-violet-400",
  },
  math: {
    id: "math",
    label: "演算",
    headerBg: "bg-cyan-500/20",
    border: "border-cyan-400/45",
    borderSelected: "border-cyan-300 ring-2 ring-cyan-400/40",
    badgeText: "text-cyan-200",
    accentDot: "bg-cyan-400",
  },
  target: {
    id: "target",
    label: "対象",
    headerBg: "bg-teal-500/20",
    border: "border-teal-400/45",
    borderSelected: "border-teal-300 ring-2 ring-teal-400/40",
    badgeText: "text-teal-200",
    accentDot: "bg-teal-400",
  },
  action: {
    id: "action",
    label: "アクション",
    headerBg: "bg-rose-500/20",
    border: "border-rose-400/45",
    borderSelected: "border-rose-300 ring-2 ring-rose-400/40",
    badgeText: "text-rose-200",
    accentDot: "bg-rose-400",
  },
  status: {
    id: "status",
    label: "状態異常",
    headerBg: "bg-purple-500/20",
    border: "border-purple-400/45",
    borderSelected: "border-purple-300 ring-2 ring-purple-400/40",
    badgeText: "text-purple-200",
    accentDot: "bg-purple-400",
  },
  vfx: {
    id: "vfx",
    label: "VFX",
    headerBg: "bg-pink-500/20",
    border: "border-pink-400/45",
    borderSelected: "border-pink-300 ring-2 ring-pink-400/40",
    badgeText: "text-pink-200",
    accentDot: "bg-pink-400",
  },
};

export const NODE_CATEGORY_ORDER: readonly NodeCatalogCategory[] = [
  "trigger",
  "condition",
  "logic",
  "math",
  "target",
  "action",
  "status",
  "vfx",
] as const;

export const PORT_TYPE_COLOR: Record<string, string> = {
  flow: "#fbbf24",
  number: "#38bdf8",
  boolean: "#a78bfa",
  target: "#2dd4bf",
  element: "#fb923c",
};

export const TARGET_SCOPE_LABELS: Record<TargetScope, string> = {
  single: "単体",
  aoe: "全体",
  self: "自身",
  none: "なし",
};

export function inferTargetScopeFromGraph(
  graph: EffectGraphV1,
  fallback: TargetScope = "single",
): TargetScope {
  for (const node of graph.nodes) {
    if (node.type === "target.select") {
      const mode = node.params.mode;
      if (mode === "all_enemies" || mode === "all_alive") return "aoe";
      if (mode === "self") return "self";
      if (mode === "selected" || mode === "random_enemy" || mode === "attacker") return "single";
    }
  }
  return fallback;
}

export function createStarterDraft(): EditorCardDraft {
  const graphId = `custom_${Math.random().toString(36).slice(2, 8)}`;
  return {
    persistedId: null,
    graphId,
    revision: 0,
    status: "draft",
    name: "新規カスタムカード",
    description: "敵単体に炎ダメージを与え、VFXを再生する。",
    category: "weapon",
    element: "fire",
    costMp: 2,
    costGold: 0,
    drawWeight: 68,
    targetScope: "single",
    isAttack: true,
    isDefense: false,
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
    category: card.category,
    element: card.element,
    costMp: card.costMp,
    costGold: card.costGold,
    drawWeight: card.drawWeight,
    targetScope: card.targetScope,
    isAttack: card.isAttack ?? card.category === "weapon",
    isDefense: card.isDefense ?? card.category === "armor",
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
  const category: EditableCardCategory = card.category === "status" ? "item" : card.category;
  return {
    persistedId: card.id,
    graphId: card.effectGraph.id,
    revision: card.currentRevisionNo,
    status: card.status,
    name: card.name,
    description: card.description,
    category,
    element: card.element,
    costMp: card.costMp,
    costGold: card.costGold,
    drawWeight: card.drawWeight,
    targetScope: inferTargetScopeFromGraph(card.effectGraph, "single"),
    isAttack: category === "weapon",
    isDefense: category === "armor",
    imageAssetId: card.imageAssetId,
    imageUrl: card.imageAssetId ? `/api/assets/${encodeURIComponent(card.imageAssetId)}` : null,
    effectGraph: structuredClone(card.effectGraph),
    vfxPreset: card.vfxPreset
      ? structuredClone(card.vfxPreset)
      : structuredClone(VFX_TEMPLATES.none),
  };
}

export function normalizeAiProposal(proposal: CardPatchProposal): CardPatchProposalData {
  const category =
    proposal.category && proposal.category !== "status" ? proposal.category : undefined;
  return {
    name: proposal.name,
    description: proposal.description,
    category,
    element: proposal.element,
    costMp: proposal.costMp,
    costGold: proposal.costGold,
    effectGraph: proposal.effectGraph,
    vfxPreset: proposal.vfxPreset ?? undefined,
    summary: proposal.summary,
  };
}

export function getOfficialCardTemplates(): readonly CardDefinition[] {
  return OFFICIAL_CARDS;
}

export function draftToCandidateCard(
  draft: EditorCardDraft,
  tier: CardTier = "standard",
): CardDefinition {
  return {
    id: draft.persistedId ?? draft.graphId,
    name: draft.name.trim() || "無題カード",
    description: draft.description,
    category: draft.category,
    element: draft.element,
    tier,
    costMp: draft.costMp,
    costGold: draft.costGold,
    drawWeight: draft.drawWeight,
    targetScope: draft.targetScope,
    isAttack: draft.isAttack,
    isDefense: draft.isDefense,
    effectGraph: {
      ...draft.effectGraph,
      id: draft.graphId,
    },
    vfxPreset: draft.vfxPreset,
  };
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

  const nextCategory = proposal.category ?? current.category;
  return {
    ...current,
    name: proposal.name ?? current.name,
    description: proposal.description ?? current.description,
    category: nextCategory,
    element: proposal.element ?? current.element,
    costMp: proposal.costMp ?? current.costMp,
    costGold: proposal.costGold ?? current.costGold,
    drawWeight: proposal.drawWeight ?? current.drawWeight,
    targetScope:
      proposal.targetScope ??
      (proposal.effectGraph
        ? inferTargetScopeFromGraph(nextGraph, current.targetScope)
        : current.targetScope),
    isAttack:
      proposal.isAttack ?? (proposal.category ? nextCategory === "weapon" : current.isAttack),
    isDefense:
      proposal.isDefense ?? (proposal.category ? nextCategory === "armor" : current.isDefense),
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
      label: "説明文",
      before: current.description || "(空)",
      after: proposal.description,
    });
  }
  if (proposal.category !== undefined && proposal.category !== current.category) {
    diffs.push({
      field: "category",
      label: "カテゴリ",
      before: current.category,
      after: proposal.category,
    });
  }
  if (proposal.element !== undefined && proposal.element !== current.element) {
    diffs.push({
      field: "element",
      label: "属性",
      before: current.element,
      after: proposal.element,
    });
  }
  if (proposal.costMp !== undefined && proposal.costMp !== current.costMp) {
    diffs.push({
      field: "costMp",
      label: "MPコスト",
      before: String(current.costMp),
      after: String(proposal.costMp),
    });
  }
  if (proposal.costGold !== undefined && proposal.costGold !== current.costGold) {
    diffs.push({
      field: "costGold",
      label: "¥コスト",
      before: String(current.costGold),
      after: String(proposal.costGold),
    });
  }
  if (proposal.effectGraph) {
    const beforeNodes = current.effectGraph.nodes.length;
    const afterNodes = proposal.effectGraph.nodes.length;
    const beforeEdges = current.effectGraph.edges.length;
    const afterEdges = proposal.effectGraph.edges.length;
    diffs.push({
      field: "effectGraph",
      label: "ノードグラフ IR",
      before: `${beforeNodes} ノード / ${beforeEdges} エッジ`,
      after: `${afterNodes} ノード / ${afterEdges} エッジ`,
    });
  }
  if (proposal.vfxPreset) {
    diffs.push({
      field: "vfxPreset",
      label: "VFX 演出",
      before: `${current.vfxPreset.layers.length} レイヤー / ${current.vfxPreset.durationMs}ms`,
      after: `${proposal.vfxPreset.layers.length} レイヤー / ${proposal.vfxPreset.durationMs}ms`,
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

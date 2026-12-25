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
import { changeCategory } from "./partOps";

export type EditableCardCategory = Exclude<CardCategory, "status" | "trade">;
/** 工房でつくれる種類に直す。取引は標準カードだけのもの */
function editableCategory(category: CardCategory): EditableCardCategory {
  return category === "status" || category === "trade" ? "item" : category;
}

export type EditableCardStatus = "draft" | "published" | "archived";

/** カードのうち、種類によって形が変わるところ */
export type CardEffect = Pick<
  EditorCardDraft,
  "category" | "element" | "description" | "effectGraph"
>;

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
  /** 絵を借りている標準カードの id */
  imageCardId: string | null;
  effectGraph: EffectGraphV1;
  vfxPreset: VfxPresetV1;
  /** 防具のときの効果と、ほかの種類のときの効果。種類を戻したときに使う。保存はしない */
  sides?: { armor: CardEffect; other: CardEffect };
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
    imageCardId: null,
    effectGraph: {
      irVersion: IR_VERSION,
      id: graphId,
      nodes: [
        {
          id: "t1",
          type: "trigger.on_event",
          params: { event: "action.declared" },
        },
        {
          id: "sel1",
          type: "target.select",
          params: { mode: "selected" },
        },
        {
          id: "dmg1",
          type: "action.deal_damage",
          params: { amount: 8, element: "fire", kind: "flat" },
        },
        {
          id: "vfx1",
          type: "vfx.emit",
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
  card: CardDefinition & Pick<Partial<CardSummary>, "imageAssetId">,
): EditorCardDraft {
  const graphId = `custom_${card.id}_${Math.random().toString(36).slice(2, 6)}`;
  return {
    persistedId: null,
    graphId,
    revision: 0,
    status: "draft",
    name: card.name,
    description: card.description,
    category: editableCategory(card.category),
    element: card.element,
    costMp: card.costMp,
    price: card.price,
    drawWeight: card.drawWeight,
    ...pictureOf(card),
    effectGraph: {
      ...structuredClone(card.effectGraph),
      id: graphId,
    },
    vfxPreset: structuredClone(card.vfxPreset),
  };
}

const STANDARD_IDS = new Set(OFFICIAL_CARDS.map((card) => card.id));

/** カードの絵。標準カードなら、その同梱の絵を借りる。 */
export function pictureOf(
  card: Pick<Partial<CardSummary>, "imageAssetId" | "imageCardId"> & { id: string },
): Pick<EditorCardDraft, "imageAssetId" | "imageUrl" | "imageCardId"> {
  const { id, imageAssetId = null, imageCardId = null } = card;
  return {
    imageAssetId,
    imageUrl: imageAssetId ? `/api/assets/${encodeURIComponent(imageAssetId)}` : null,
    imageCardId: imageCardId ?? (STANDARD_IDS.has(id) ? id : null),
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
    ...pictureOf(card),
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
    imageCardId: draft.imageCardId,
  });
}

export function applyProposalToDraft(
  current: EditorCardDraft,
  proposal: CardPatchProposalData,
): EditorCardDraft {
  const category = proposal.category ?? current.category;
  const base: EditorCardDraft = proposal.effectGraph
    ? {
        ...current,
        category,
        effectGraph: { ...structuredClone(proposal.effectGraph), id: current.graphId },
        sides: undefined,
      }
    : changeCategory(current, category);

  return {
    ...base,
    name: proposal.name ?? current.name,
    description: proposal.description ?? base.description,
    element: proposal.element ?? current.element,
    costMp: proposal.costMp ?? current.costMp,
    price: proposal.price ?? current.price,
    drawWeight: proposal.drawWeight ?? current.drawWeight,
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

/** 戻すのはカードの中身だけ。どのカードとして保存してあるかは、いまのものを引き継ぐ。 */
function keepSaved(
  draft: EditorCardDraft,
  { persistedId, graphId, revision, status }: EditorCardDraft,
): EditorCardDraft {
  return { ...draft, persistedId, graphId, revision, status };
}

export function undoHistory(history: EditorHistoryState): EditorHistoryState {
  if (history.past.length === 0) return history;
  const previous = history.past[history.past.length - 1];
  if (!previous) return history;
  return {
    past: history.past.slice(0, -1),
    present: keepSaved(previous, history.present),
    future: [history.present, ...history.future].slice(0, MAX_UNDO_HISTORY),
  };
}

export function redoHistory(history: EditorHistoryState): EditorHistoryState {
  if (history.future.length === 0) return history;
  const next = history.future[0];
  if (!next) return history;
  return {
    past: [...history.past, history.present].slice(-MAX_UNDO_HISTORY),
    present: keepSaved(next, history.present),
    future: history.future.slice(1),
  };
}

import type {
  BalanceReport,
  CardDefinition,
  CardSummary,
  EffectGraphV1,
  VfxPresetV1,
} from "@s4sa-field/shared";
import {
  ArrowLeft,
  Gauge,
  LayoutGrid,
  MessagesSquare,
  Redo2,
  SquareStack,
  Swords,
  Undo2,
  WandSparkles,
} from "lucide-react";
import {
  type MouseEvent,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { type QueuedVfxEvent, VfxCanvas } from "../battle/VfxCanvas";
import { LoginActions } from "../components/LoginActions";
import { Hero, ScenePlate } from "../components/sheet";
import { Button, Toast, type ToastMessage } from "../components/ui";
import { useApp } from "../context/AppContext";
import { AiAssistantPane } from "../editor/AiAssistantPane";
import { adviceOf } from "../editor/advice";
import { CardDetails } from "../editor/CardDetails";
import { CardPicker } from "../editor/CardPicker";
import { EditorCanvas } from "../editor/EditorCanvas";
import { EditorSheet } from "../editor/EditorSheet";
import { getCatalogEntry } from "../editor/flowConverter";
import { arrange, prepareGraph } from "../editor/layout";
import { NodeParamEditor } from "../editor/NodeParamEditor";
import { applyFix, changeCategory, setStacking, stackingOf, updatePart } from "../editor/partOps";
import type { RadialItem } from "../editor/RadialMenu";
import { StrengthPane } from "../editor/StrengthPane";
import { TrialPane } from "../editor/TrialPane";
import {
  applyProposalToDraft,
  type CardPatchProposalData,
  cardDefinitionToDraft,
  cardSummaryToDraft,
  createStarterDraft,
  draftToCandidateCard,
  type EditableCardCategory,
  type EditableCardStatus,
  type EditorCardDraft,
  type EditorHistoryState,
  getOfficialCardTemplates,
  pictureOf,
  pushHistory,
  redoHistory,
  undoHistory,
} from "../editor/types";
import { useBalanceReport, useWiringError } from "../editor/useBalanceReport";
import { VfxPane } from "../editor/VfxPane";
import { api, type EditorCatalogResponse } from "../lib/api";
import { describeError } from "../lib/errors";
import { useLeaveGuard } from "../lib/leaveGuard";
import { useDeleteCard } from "../lib/useDeleteCard";

/** 引き出しに出しているもの。部品はその名前で表す */
type Panel =
  { kind: "card" | "strength" | "vfx" | "trial" | "ai" | "picker" } | { kind: "part"; id: string };

const PORTRAIT = "(orientation: portrait)";

/** 縦長の画面か。流れを上から下へ並べる */
function usePortrait(): boolean {
  const [portrait, setPortrait] = useState(() => window.matchMedia(PORTRAIT).matches);
  useEffect(() => {
    const query = window.matchMedia(PORTRAIT);
    const update = () => setPortrait(query.matches);
    query.addEventListener("change", update);
    return () => query.removeEventListener("change", update);
  }, []);
  return portrait;
}

const prepared = (draft: EditorCardDraft, vertical: boolean): EditorCardDraft => ({
  ...draft,
  effectGraph: prepareGraph(draft.effectGraph, vertical),
});

/** 工房。画面いっぱいの台にカードと効果を広げ、押したものの中身だけを引き出しに出す。 */
export function EditorPage() {
  const { publicConfig, authLoading, isRegistered, user, navigate, setFullScreen } = useApp();
  const vertical = usePortrait();

  const [catalog, setCatalog] = useState<EditorCatalogResponse | null>(null);
  const [myCards, setMyCards] = useState<CardSummary[]>([]);
  const [officialTemplates, setOfficialTemplates] = useState<readonly CardDefinition[]>(() =>
    getOfficialCardTemplates(),
  );
  const [history, setHistory] = useState<EditorHistoryState>(() => ({
    past: [],
    present: prepared(createStarterDraft(), vertical),
    future: [],
  }));
  /** 並べ直すたびに増やし、台に全体を見せ直させる */
  const [arranged, setArranged] = useState(0);
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const [toast, setToast] = useState<ToastMessage | null>(null);
  const { deleting, deleteCard } = useDeleteCard((text) => setToast({ kind: "error", text }));
  /** 押して合わせた目安。MPも値段も台に出ていないので、お知らせを消す前に、合ったことを少しだけ見せる */
  const [matched, setMatched] = useState<string | null>(null);
  useEffect(() => {
    if (!matched) return;
    const timer = window.setTimeout(() => setMatched(null), 1800);
    return () => window.clearTimeout(timer);
  }, [matched]);
  /** 最後にお知らせを押した時刻 */
  const answeredAt = useRef(0);

  const [panel, setPanel] = useState<Panel | null>(null);
  const [aiOpened, setAiOpened] = useState(false);
  const [vfxEvents, setVfxEvents] = useState<QueuedVfxEvent[]>([]);
  const vfxSeqRef = useRef(0);

  // ログイン前の案内では、ふつうのページとして見せる
  useLayoutEffect(() => {
    setFullScreen(isRegistered);
    return () => setFullScreen(false);
  }, [isRegistered, setFullScreen]);

  const draft = history.present;
  const latestDraft = useRef(draft);
  latestDraft.current = draft;
  useLeaveGuard(dirty ? "保存していない変更があります。捨てて移動しますか？" : null);
  const { report: balanceReport, error: balanceError } = useBalanceReport(draft, isRegistered);
  const wiringError = useWiringError(draft.effectGraph, isRegistered);

  // 端末の向きが変わったら、流れの向きも合わせる
  const verticalRef = useRef(vertical);
  useEffect(() => {
    if (verticalRef.current === vertical) return;
    verticalRef.current = vertical;
    setHistory((prev) => ({ ...prev, present: prepared(prev.present, vertical) }));
    setArranged((n) => n + 1);
  }, [vertical]);

  const commitDraft = useCallback((updater: (prev: EditorCardDraft) => EditorCardDraft) => {
    setHistory((prev) => {
      const next = updater(prev.present);
      // 何も変わらないときに、「元に戻す」の回数を増やさない
      return next === prev.present ? prev : pushHistory(prev, next);
    });
    setDirty(true);
  }, []);

  const loadEditorData = useCallback(async () => {
    if (!isRegistered) return;
    try {
      const [catRes, cardsRes] = await Promise.all([
        api.getEditorCatalog(),
        api.getCards().catch(() => null),
      ]);
      setCatalog(catRes);
      if (cardsRes) {
        setMyCards(cardsRes.cards.filter((c) => c.authorId === user?.id));
        if (cardsRes.cards && cardsRes.cards.length > 0) {
          setOfficialTemplates(
            cardsRes.cards.filter((c) => c.isOfficial && c.category !== "trade"),
          );
        }
      }
    } catch (err) {
      setToast({
        kind: "error",
        text: describeError(err, "カードを読み込めませんでした。ページを読み込み直してください。"),
      });
    }
  }, [isRegistered, user?.id]);

  useEffect(() => {
    if (isRegistered) {
      void loadEditorData();
    } else {
      setCatalog(null);
      setMyCards([]);
    }
  }, [isRegistered, loadEditorData]);

  const handleUndo = useCallback(() => {
    setHistory((prev) => {
      if (prev.past.length === 0) return prev;
      return undoHistory(prev);
    });
    setDirty(true);
  }, []);

  const handleRedo = useCallback(() => {
    setHistory((prev) => {
      if (prev.future.length === 0) return prev;
      return redoHistory(prev);
    });
    setDirty(true);
  }, []);

  // Keyboard shortcuts: Ctrl+Z / Ctrl+Shift+Z / Ctrl+Y
  useEffect(() => {
    if (!isRegistered) return;
    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") {
        return;
      }
      const mod = e.ctrlKey || e.metaKey;
      if (!mod) return;
      if (e.key.toLowerCase() === "z") {
        e.preventDefault();
        if (e.shiftKey) {
          handleRedo();
        } else {
          handleUndo();
        }
      } else if (e.key.toLowerCase() === "y") {
        e.preventDefault();
        handleRedo();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [isRegistered, handleUndo, handleRedo]);

  const handleApplyRecommended = useCallback(
    (report: BalanceReport) => {
      commitDraft((prev) => ({
        ...prev,
        costMp: Math.max(prev.costMp, report.recommendedMp),
        price: report.recommendedPrice,
        drawWeight: report.recommendedDrawWeight,
      }));
    },
    [commitDraft],
  );

  const replaceDraft = (next: EditorCardDraft, isDirty = false) => {
    setHistory({ past: [], present: prepared(next, vertical), future: [] });
    setDirty(isDirty);
    setPanel(null);
    setArranged((n) => n + 1);
  };

  /** 台のカードを入れ替える。直しかけなら、捨ててよいかをたしかめる */
  const openDraft = (next: EditorCardDraft, isDirty = false) => {
    if (dirty && !window.confirm("保存していない変更があります。捨てて別のカードを開きますか？")) {
      return;
    }
    replaceDraft(next, isDirty);
  };

  /** 作ったカードを消し、台を新しいカードに戻す */
  const handleDelete = async () => {
    const id = draft.persistedId;
    if (!id) return;
    // 名前を直しかけでも、消えるのは保存してあるカードなので、その名前でたしかめる
    const name = myCards.find((c) => c.id === id)?.name ?? draft.name;
    if (!(await deleteCard(id, name))) return;
    setMyCards((prev) => prev.filter((c) => c.id !== id));
    setOfficialTemplates((prev) => prev.filter((c) => c.id !== id));
    replaceDraft(createStarterDraft());
    setToast({ kind: "success", text: `「${name}」を削除しました。` });
  };

  const handleApplyProposal = (proposal: CardPatchProposalData) => {
    commitDraft((prev) => prepared(applyProposalToDraft(prev, proposal), vertical));
    setArranged((n) => n + 1);
  };

  const handleCategory = (category: EditableCardCategory) => {
    const next = changeCategory(draft, category);
    commitDraft(() => prepared(next, vertical));
    // 効果がそのままなら、見ているところを動かさない
    if (next.effectGraph === draft.effectGraph) return;
    setArranged((n) => n + 1);
    if (category === "armor") {
      setToast({ kind: "success", text: "防具として使える形に直しました。" });
    }
  };

  const rearrange = () => {
    const tidy = (graph: EffectGraphV1) => arrange(graph, vertical);
    commitDraft((prev) => ({ ...prev, effectGraph: tidy(prev.effectGraph) }));
    setArranged((n) => n + 1);
  };

  /** 台の上で演出を流す */
  const playVfx = (preset: VfxPresetV1, label?: string) => {
    vfxSeqRef.current += 1;
    const event: QueuedVfxEvent = {
      seq: vfxSeqRef.current,
      preset: structuredClone(preset),
      sourceNorm: { x: 0.2, y: 0.32 },
      targetNorm: { x: 0.55, y: 0.24 },
      label,
    };
    setVfxEvents((prev) => [...prev.slice(-8), event]);
  };

  const handleSave = useCallback(
    async (overrideStatus?: EditableCardStatus) => {
      const targetStatus = overrideStatus ?? draft.status;
      if (!draft.name.trim()) {
        setToast({ kind: "error", text: "カード名を入力してください。" });
        return;
      }
      setSaving(true);
      try {
        const payload = {
          name: draft.name.trim(),
          description: draft.description,
          category: draft.category,
          element: draft.element,
          costMp: draft.costMp,
          price: draft.price,
          drawWeight: draft.drawWeight,
          imageAssetId: draft.imageAssetId,
          imageCardId: draft.imageCardId,
          status: targetStatus,
          effectGraph: {
            ...draft.effectGraph,
            id: draft.graphId,
          },
          vfxPreset: draft.vfxPreset,
        };

        const res = draft.persistedId
          ? await api.updateCard(draft.persistedId, payload)
          : await api.createCard(payload);

        const savedCard = res.card;
        /** 返事を待つ間に直されていなければ、いまの中身は保存されている */
        const unchanged = latestDraft.current === draft;
        setMyCards((prev) => {
          const exists = prev.some((c) => c.id === savedCard.id);
          if (exists) {
            return prev.map((c) => (c.id === savedCard.id ? savedCard : c));
          }
          return [savedCard, ...prev];
        });
        setHistory((prev) => ({
          ...prev,
          present: {
            ...prev.present,
            persistedId: savedCard.id,
            graphId: savedCard.effectGraph.id,
            revision: savedCard.currentRevisionNo,
            status: savedCard.status,
            ...(unchanged ? pictureOf(savedCard) : {}),
          },
        }));
        if (unchanged) setDirty(false);
        setToast({
          kind: "success",
          text:
            targetStatus === "published"
              ? draft.persistedId && draft.status === "published"
                ? `「${savedCard.name}」の変更を反映しました。次の対戦から変わります。`
                : `「${savedCard.name}」が公式カードになりました。次の対戦から全員の山札に入ります。`
              : `「${savedCard.name}」を山札から外しました。カードは残っています。`,
        });
      } catch (err) {
        setToast({
          kind: "error",
          text: describeError(err, "保存できませんでした。もう一度お試しください。"),
        });
      } finally {
        setSaving(false);
      }
    },
    [draft],
  );

  const card = useMemo(
    () => draftToCandidateCard(draft, balanceReport?.tier ?? "standard"),
    [draft, balanceReport?.tier],
  );

  if (authLoading) {
    return <p className="py-20 text-center text-sm text-ink-faint">読み込んでいます…</p>;
  }

  if (!isRegistered) {
    return (
      <Hero
        title="工房"
        art={<ScenePlate name="workshop" className="aspect-[3/4] lg:aspect-[4/5]" />}
      >
        <p className="mb-3 text-[15px] text-ink-soft">カードをつくるにはログインが必要です。</p>
        <LoginActions returnTo="/editor" />
      </Hero>
    );
  }

  const inDeck = draft.persistedId !== null && draft.status === "published";
  const openPart =
    panel?.kind === "part"
      ? draft.effectGraph.nodes.find((node) => node.id === panel.id)
      : undefined;

  const broken = wiringError ?? balanceError;
  const tooStrong = broken ? null : balanceReport?.violations.find((v) => v.severity === "error");
  const blocked = broken ?? tooStrong?.message;
  // 目安は、引き出しをしまっている間だけ見せる
  const advice = blocked || panel || !balanceReport ? null : adviceOf(draft, balanceReport);
  const notice = blocked ?? advice?.message;
  const fix = (tooStrong ?? advice)?.fix;
  const shown = notice
    ? { text: fix?.reason ?? notice, action: fix?.action }
    : matched && !panel
      ? { text: matched, action: "合わせました" }
      : null;
  /** お知らせを押したとき。線のつなぎ方のほかは、その場で直す */
  const answerNotice = ({ timeStamp }: MouseEvent) => {
    // 続けて2度押したときに、入れかわりに出た次のお知らせまで押したことにしない
    const isRepeat = timeStamp - answeredAt.current < 600;
    answeredAt.current = timeStamp;
    if (isRepeat) return;
    if (!fix) {
      setPanel({ kind: "strength" });
      return;
    }
    const { category, removes, isForOne, chances, guard } = fix;
    const isReshaped = Boolean(category ?? removes ?? isForOne ?? chances ?? guard);
    commitDraft((prev) => {
      const next = applyFix(prev, fix);
      return isReshaped && next !== prev ? prepared(next, vertical) : next;
    });
    if (isReshaped) {
      // どんなカードになったかを、台いっぱいに見せる
      setPanel(null);
      setArranged((n) => n + 1);
    } else if (!blocked) setMatched(fix.reason);
  };

  const show = (kind: Exclude<Panel["kind"], "part">) => () => {
    if (kind === "ai") setAiOpened(true);
    setPanel({ kind });
  };
  const tools: RadialItem[] = [
    { key: "picker", label: "別のカード", icon: SquareStack, onSelect: show("picker") },
    { key: "trial", label: "試し撃ち", icon: Swords, onSelect: show("trial") },
    { key: "strength", label: "強さ", icon: Gauge, onSelect: show("strength") },
    { key: "vfx", label: "演出", icon: WandSparkles, onSelect: show("vfx") },
    ...(publicConfig?.ai.enabled
      ? [{ key: "ai", label: "助手", icon: MessagesSquare, onSelect: show("ai") }]
      : []),
    { key: "arrange", label: "並べ直す", icon: LayoutGrid, onSelect: rearrange },
    {
      key: "undo",
      label: "元に戻す",
      icon: Undo2,
      disabled: history.past.length === 0,
      onSelect: handleUndo,
    },
    {
      key: "redo",
      label: "やり直す",
      icon: Redo2,
      disabled: history.future.length === 0,
      onSelect: handleRedo,
    },
  ];
  const closePanel = () => setPanel(null);

  return (
    <div className="fixed inset-0 overflow-hidden bg-paper">
      <h1 className="sr-only">工房</h1>
      <EditorCanvas
        draft={draft}
        card={card}
        vertical={vertical}
        layoutKey={`${draft.graphId}:${arranged}`}
        openId={panel?.kind === "part" ? panel.id : panel?.kind === "card" ? "card" : null}
        sheetOpen={panel !== null}
        tools={tools}
        onChange={(next) => commitDraft(() => next)}
        onOpen={(id) =>
          setPanel(id === null ? null : id === "card" ? { kind: "card" } : { kind: "part", id })
        }
      />

      <div className="pointer-events-none absolute inset-x-0 top-0 z-30 flex items-center gap-x-3 gap-y-2 p-2 max-sm:flex-wrap sm:p-3 [&_button]:pointer-events-auto">
        <Button
          variant="quiet"
          className="mr-auto shrink-0 bg-paper !px-3"
          onClick={() => {
            if (!dirty || window.confirm("保存していない変更があります。捨てて戻りますか？")) {
              navigate("/");
            }
          }}
        >
          <ArrowLeft className="h-5 w-5" />
          戻る
        </Button>
        {/* 狭い画面では、ボタンの下の段に回す */}
        <div
          role="status"
          className="max-sm:order-last max-sm:w-full max-sm:text-right sm:self-stretch"
        >
          {shown ? (
            <button
              type="button"
              disabled={!notice}
              onClick={answerNotice}
              className={`group inline-flex h-full min-h-10 border bg-paper text-balance text-left text-[13px] leading-tight [word-break:auto-phrase] ${blocked ? "border-blood text-blood" : "border-gold text-gold"}`}
            >
              <span className={`self-center px-3 py-1 ${shown.action ? "shrink-0" : ""}`}>
                {shown.text}
              </span>
              {shown.action ? (
                // 「合わせました」に変わっても、幅を動かさない
                <span
                  className={`flex items-center px-3 py-1 transition-colors ${blocked ? "bg-ink text-paper group-hover:bg-ink-soft" : "min-w-26 justify-center border-gold border-l text-ink group-hover:bg-paper-edge"}`}
                >
                  {shown.action}
                </span>
              ) : null}
            </button>
          ) : null}
        </div>
        {/* 押せないときの薄いボタンに、台の部品が透けないようにする */}
        <div className="shrink-0 bg-paper">
          <Button
            variant="primary"
            disabled={saving || deleting || Boolean(blocked) || (inDeck && !dirty)}
            onClick={() => void handleSave("published")}
          >
            {saving
              ? "保存しています…"
              : inDeck
                ? "変更を反映する"
                : draft.persistedId
                  ? "山札に入れる"
                  : "カードをつくる"}
          </Button>
        </div>
      </div>

      {openPart ? (
        <EditorSheet title={getCatalogEntry(openPart.type)?.label ?? "部品"} onClose={closePanel}>
          <NodeParamEditor
            node={openPart}
            stacking={stackingOf(draft, openPart)}
            catalogEntry={getCatalogEntry(openPart.type)}
            onChange={(node) => commitDraft((prev) => updatePart(prev, node))}
            onStack={(on) => commitDraft((prev) => setStacking(prev, on))}
          />
        </EditorSheet>
      ) : null}
      {panel?.kind === "card" ? (
        <EditorSheet title="カード" onClose={closePanel}>
          <CardDetails
            draft={draft}
            uploadLimitBytes={publicConfig?.upload.maxBytes}
            saving={saving || deleting}
            onChange={commitDraft}
            onChangeCategory={handleCategory}
            onRemoveFromDeck={inDeck ? () => void handleSave("draft") : undefined}
            onDelete={draft.persistedId ? () => void handleDelete() : undefined}
            onError={(text) => setToast({ kind: "error", text })}
          />
        </EditorSheet>
      ) : null}
      {panel?.kind === "strength" ? (
        <EditorSheet title="強さの目安" onClose={closePanel}>
          <StrengthPane
            draft={draft}
            maxPower={(catalog?.balance ?? publicConfig?.balance)?.maxStandardPower}
            report={balanceReport}
            error={balanceError}
            onApplyRecommended={handleApplyRecommended}
          />
        </EditorSheet>
      ) : null}
      {panel?.kind === "vfx" ? (
        <EditorSheet title="演出" onClose={closePanel}>
          <VfxPane
            draft={draft}
            onVfxChange={(vfxPreset) => commitDraft((prev) => ({ ...prev, vfxPreset }))}
            onPlay={playVfx}
          />
        </EditorSheet>
      ) : null}
      {panel?.kind === "trial" ? (
        <EditorSheet title="試し撃ち" onClose={closePanel}>
          <TrialPane draft={draft} tier={balanceReport?.tier ?? "standard"} />
        </EditorSheet>
      ) : null}
      {panel?.kind === "picker" ? (
        <EditorSheet title="別のカード" onClose={closePanel}>
          <CardPicker
            myCards={myCards}
            officialCards={officialTemplates}
            onNew={() => openDraft(createStarterDraft())}
            onOpen={(mine) => openDraft(cardSummaryToDraft(mine))}
            onCopy={(official) => openDraft(cardDefinitionToDraft(official), true)}
          />
        </EditorSheet>
      ) : null}
      {aiOpened ? (
        // 閉じても、相談の続きを残しておく
        <EditorSheet title="助手" hidden={panel?.kind !== "ai"} onClose={closePanel}>
          <div className="h-[24rem] sm:h-[calc(100dvh-10rem)]">
            <AiAssistantPane
              draft={draft}
              publicConfig={publicConfig}
              onApplyProposal={handleApplyProposal}
              onPreviewVfx={playVfx}
            />
          </div>
        </EditorSheet>
      ) : null}

      <Toast message={toast} onChange={setToast} />
      <div className="pointer-events-none absolute inset-0 z-30">
        <VfxCanvas events={vfxEvents} />
      </div>
    </div>
  );
}

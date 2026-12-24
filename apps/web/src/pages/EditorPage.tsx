import type {
  CardDefinition,
  CardSummary,
  EffectGraphV1,
  NodeCatalogEntry,
  StatusDefinition,
  VfxPresetV1,
} from "@s4sa-field/shared";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { QueuedVfxEvent } from "../battle/VfxCanvas";
import { SceneArt } from "../components/emblems";
import { LoginActions } from "../components/LoginActions";
import { Notice, Segmented } from "../components/ui";
import { useApp } from "../context/AppContext";
import { AiAssistantPane } from "../editor/AiAssistantPane";
import { BalanceVfxSimPane } from "../editor/BalanceVfxSimPane";
import { CardSheet } from "../editor/CardSheet";
import { type EditorMode, EditorTopBar } from "../editor/EditorTopBar";
import { NodeGraphEditor } from "../editor/NodeGraphEditor";
import { SimpleCardForm } from "../editor/SimpleCardForm";
import {
  applyProposalToDraft,
  type CardPatchProposalData,
  cardDefinitionToDraft,
  cardSummaryToDraft,
  createStarterDraft,
  type EditableCardStatus,
  type EditorCardDraft,
  type EditorHistoryState,
  getOfficialCardTemplates,
  pushHistory,
  redoHistory,
  undoHistory,
} from "../editor/types";
import { useBalanceReport } from "../editor/useBalanceReport";
import { api, type EditorCatalogResponse } from "../lib/api";
import { sceneArtUrl } from "../lib/art";
import { describeError } from "../lib/errors";

type SidePane = "balance" | "ai";
type MobilePane = "card" | "graph" | SidePane;

export function EditorPage() {
  const { publicConfig, authLoading, isRegistered, user } = useApp();

  const [catalog, setCatalog] = useState<EditorCatalogResponse | null>(null);
  const [myCards, setMyCards] = useState<CardSummary[]>([]);
  const [officialTemplates, setOfficialTemplates] = useState<readonly CardDefinition[]>(() =>
    getOfficialCardTemplates(),
  );
  const [statuses, setStatuses] = useState<readonly StatusDefinition[]>([]);

  const [history, setHistory] = useState<EditorHistoryState>(() => ({
    past: [],
    present: createStarterDraft(),
    future: [],
  }));
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const [toast, setToast] = useState<{ kind: "success" | "error"; text: string } | null>(null);

  const [externalVfxEvent, setExternalVfxEvent] = useState<QueuedVfxEvent | null>(null);
  const externalVfxSeqRef = useRef(10000);
  const [mobilePane, setMobilePane] = useState<MobilePane>("card");
  const [sidePane, setSidePane] = useState<SidePane>("balance");

  const [mode, setMode] = useState<EditorMode>("simple");

  const draft = history.present;
  const { report: balanceReport, error: balanceError } = useBalanceReport(draft, isRegistered);

  const commitDraft = useCallback((updater: (prev: EditorCardDraft) => EditorCardDraft) => {
    setHistory((prev) => pushHistory(prev, updater(prev.present)));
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
      if (catRes.officialStatuses && catRes.officialStatuses.length > 0) {
        setStatuses(catRes.officialStatuses);
      }
      if (cardsRes) {
        setMyCards(cardsRes.cards.filter((c) => c.authorId === user?.id));
        if (cardsRes.cards && cardsRes.cards.length > 0) {
          setOfficialTemplates(cardsRes.cards.filter((c) => c.isOfficial));
        }
        if (cardsRes.statuses && cardsRes.statuses.length > 0) {
          setStatuses(cardsRes.statuses);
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

  // Auto-dismiss success toast
  useEffect(() => {
    if (toast?.kind !== "success") return;
    const t = window.setTimeout(() => setToast(null), 4000);
    return () => window.clearTimeout(t);
  }, [toast]);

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

  const handleMetaChange = useCallback(
    (patch: Partial<EditorCardDraft>) => {
      commitDraft((prev) => ({ ...prev, ...patch }));
    },
    [commitDraft],
  );

  const handleGraphChange = useCallback(
    (nextGraph: EffectGraphV1) => {
      commitDraft((prev) => ({
        ...prev,
        effectGraph: nextGraph,
      }));
    },
    [commitDraft],
  );

  const handleVfxChange = useCallback(
    (nextVfx: VfxPresetV1) => {
      commitDraft((prev) => ({
        ...prev,
        vfxPreset: nextVfx,
      }));
    },
    [commitDraft],
  );

  const handleApplyRecommendedCost = useCallback(
    (minCost: number, drawWeight: number) => {
      commitDraft((prev) => {
        const nextCostMp = Math.max(0, minCost - prev.costGold);
        return {
          ...prev,
          costMp: nextCostMp,
          drawWeight: Math.max(1, Math.min(100, Math.round(drawWeight))),
        };
      });
      setToast({
        kind: "success",
        text: "コストと引きやすさを目安に合わせました。",
      });
    },
    [commitDraft],
  );

  const handleNewCard = useCallback(() => {
    setHistory({
      past: [],
      present: createStarterDraft(),
      future: [],
    });
    setDirty(false);
  }, []);

  const handleSelectMyCard = useCallback((card: CardSummary) => {
    setHistory({
      past: [],
      present: cardSummaryToDraft(card),
      future: [],
    });
    setDirty(false);
  }, []);

  const handleSelectTemplate = useCallback((card: CardDefinition) => {
    setHistory({
      past: [],
      present: cardDefinitionToDraft(card, { persistedId: null, revision: 0, status: "draft" }),
      future: [],
    });
    setDirty(true);
    setToast({
      kind: "success",
      text: `「${card.name}」を写しました。元のカードは変わりません。`,
    });
  }, []);

  const handleApplyProposal = useCallback(
    (proposal: CardPatchProposalData) => {
      commitDraft((prev) => applyProposalToDraft(prev, proposal));
      setToast({
        kind: "success",
        text: "助手の案を使いました。「元に戻す」で取り消せます。",
      });
    },
    [commitDraft],
  );

  const handlePreviewVfx = useCallback((preset: VfxPresetV1, label?: string) => {
    externalVfxSeqRef.current += 1;
    setExternalVfxEvent({
      seq: externalVfxSeqRef.current,
      preset: structuredClone(preset),
      sourceNorm: { x: 0.18, y: 0.72 },
      targetNorm: { x: 0.62, y: 0.42 },
      label,
    });
    setMobilePane("balance");
    setSidePane("balance");
  }, []);

  const handleUploadSuccess = useCallback(
    (assetId: string, url: string) => {
      commitDraft((prev) => ({
        ...prev,
        imageAssetId: assetId,
        imageUrl: url,
      }));
      setToast({ kind: "success", text: "絵を入れました。カードをつくると確定します。" });
    },
    [commitDraft],
  );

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
          costGold: draft.costGold,
          drawWeight: draft.drawWeight,
          imageAssetId: draft.imageAssetId,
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
            imageAssetId: savedCard.imageAssetId,
            imageUrl: savedCard.imageAssetId
              ? `/api/assets/${encodeURIComponent(savedCard.imageAssetId)}`
              : prev.present.imageUrl,
          },
        }));
        setDirty(false);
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

  const catalogEntries = useMemo(() => {
    const raw = catalog?.nodeCatalog;
    if (Array.isArray(raw) && raw.length > 0) {
      return raw as readonly NodeCatalogEntry[];
    }
    return undefined;
  }, [catalog]);

  if (authLoading) {
    return <p className="py-20 text-center text-sm text-ink-faint">読み込んでいます…</p>;
  }

  if (!isRegistered) {
    return (
      <div className="grid items-center gap-12 py-8 md:grid-cols-[1fr_20rem] md:py-14">
        <div>
          <h1 className="font-serif text-[34px] leading-tight font-medium sm:text-[44px]">工房</h1>
          <p className="mt-4 max-w-md leading-relaxed text-ink-soft">
            効果、絵、演出まで、自分だけのカードをつくる場所です。言葉で相談すれば、助手が下ごしらえをします。
          </p>
          <p className="mt-6 mb-3 text-sm">使うにはログインが必要です。</p>
          <LoginActions returnTo="/editor" />
        </div>
        <SceneArt
          src={sceneArtUrl("workshop")}
          className="arch mx-auto aspect-[3/4] w-full max-w-80"
        />
      </div>
    );
  }

  const paneClass = (pane: MobilePane) => (mobilePane === pane ? "" : "hidden xl:block");
  const sideClass = (pane: SidePane) =>
    `${mobilePane === pane ? "block" : "hidden"} ${sidePane === pane ? "xl:block" : "xl:hidden"}`;

  return (
    <>
      <EditorTopBar
        mode={mode}
        onModeChange={setMode}
        draft={draft}
        myCards={myCards}
        officialTemplates={officialTemplates}
        canUndo={history.past.length > 0}
        canRedo={history.future.length > 0}
        saving={saving}
        dirty={dirty}
        onNewCard={handleNewCard}
        onSelectMyCard={handleSelectMyCard}
        onSelectTemplate={handleSelectTemplate}
        onUndo={handleUndo}
        onRedo={handleRedo}
        onSave={(status) => void handleSave(status)}
      />

      {toast ? (
        <Notice tone={toast.kind} onDismiss={() => setToast(null)} className="mb-5">
          {toast.text}
        </Notice>
      ) : null}

      {mode === "simple" ? (
        <SimpleCardForm
          draft={draft}
          balanceReport={balanceReport}
          balanceError={balanceError}
          uploadLimitBytes={publicConfig?.upload.maxBytes}
          publicConfig={publicConfig}
          onChange={commitDraft}
          onApplyRecommendedCost={handleApplyRecommendedCost}
          onApplyProposal={handleApplyProposal}
          onUploadSuccess={handleUploadSuccess}
          onError={(text) => setToast({ kind: "error", text })}
        />
      ) : (
        <>
          <div className="mb-5 flex xl:hidden">
            <Segmented<MobilePane>
              label="編集する場所"
              size="sm"
              value={mobilePane}
              options={[
                { value: "card", label: "カード" },
                { value: "graph", label: "効果" },
                { value: "balance", label: "強さと演出" },
                { value: "ai", label: "助手" },
              ]}
              onChange={setMobilePane}
            />
          </div>

          <div className="gap-8 xl:grid xl:grid-cols-[15rem_1fr_20rem]">
            <div className={paneClass("card")}>
              <CardSheet
                draft={draft}
                tier={balanceReport?.tier ?? "standard"}
                uploadLimitBytes={publicConfig?.upload.maxBytes}
                onMetaChange={handleMetaChange}
                onUploadSuccess={handleUploadSuccess}
                onError={(text) => setToast({ kind: "error", text })}
              />
            </div>

            <div
              className={`h-[44rem] xl:h-[calc(100vh-13rem)] xl:min-h-[40rem] ${paneClass("graph")}`}
            >
              {/* 別のカードを開いたときと、隠れた状態から表示されたときに描き直して全体を収める */}
              <NodeGraphEditor
                key={`${draft.graphId}:${mobilePane === "graph"}`}
                graph={draft.effectGraph}
                catalogEntries={catalogEntries}
                statuses={statuses}
                onGraphChange={handleGraphChange}
              />
            </div>

            <div className="xl:h-[calc(100vh-13rem)] xl:min-h-[40rem] xl:overflow-y-auto xl:pr-1">
              <div className="mb-5 hidden xl:flex">
                <Segmented<SidePane>
                  label="右側に出すもの"
                  size="sm"
                  value={sidePane}
                  options={[
                    { value: "balance", label: "強さと演出" },
                    { value: "ai", label: "助手" },
                  ]}
                  onChange={setSidePane}
                />
              </div>
              <div className={sideClass("balance")}>
                <BalanceVfxSimPane
                  draft={draft}
                  balanceConfig={catalog?.balance ?? publicConfig?.balance}
                  externalVfxEvent={externalVfxEvent}
                  onVfxChange={handleVfxChange}
                  onApplyRecommendedCost={handleApplyRecommendedCost}
                  balanceReport={balanceReport}
                  balanceError={balanceError}
                />
              </div>
              <div className={`h-[calc(100%-4rem)] ${sideClass("ai")}`}>
                <AiAssistantPane
                  draft={draft}
                  publicConfig={publicConfig}
                  onApplyProposal={handleApplyProposal}
                  onPreviewVfx={handlePreviewVfx}
                />
              </div>
            </div>
          </div>
        </>
      )}
    </>
  );
}

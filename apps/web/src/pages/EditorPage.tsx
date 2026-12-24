import type {
  BalanceReport,
  CardDefinition,
  CardSummary,
  EffectGraphV1,
  NodeCatalogEntry,
  StatusDefinition,
  VfxPresetV1,
} from "@s4sa-field/shared";
import {
  AlertCircle,
  Bot,
  CheckCircle2,
  Gauge,
  GitBranch,
  ImagePlus,
  Lock,
  Shield,
  Sparkles,
  X,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { QueuedVfxEvent } from "../battle/VfxCanvas";
import { Panel, StatusBadge } from "../components/StatusBadge";
import { useApp } from "../context/AppContext";
import { AiAssistantPane } from "../editor/AiAssistantPane";
import { BalanceVfxSimPane } from "../editor/BalanceVfxSimPane";
import { EditorTopBar } from "../editor/EditorTopBar";
import { NodeGraphEditor } from "../editor/NodeGraphEditor";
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
import { ApiRequestError, api, type EditorCatalogResponse } from "../lib/api";

type MobilePane = "graph" | "balance" | "ai";

export function EditorPage() {
  const {
    publicConfig,
    authLoading,
    authBusy,
    isGuest,
    isRegistered,
    loginWithAuthentik,
    loginAsDevUser,
  } = useApp();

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

  const [latestBalance, setLatestBalance] = useState<BalanceReport | null>(null);
  const [externalVfxEvent, setExternalVfxEvent] = useState<QueuedVfxEvent | null>(null);
  const externalVfxSeqRef = useRef(10000);
  const [mobilePane, setMobilePane] = useState<MobilePane>("graph");

  const draft = history.present;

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
        if (cardsRes.customCards) {
          setMyCards(cardsRes.customCards);
        }
        if (cardsRes.cards && cardsRes.cards.length > 0) {
          setOfficialTemplates(cardsRes.cards);
        }
        if (cardsRes.statuses && cardsRes.statuses.length > 0) {
          setStatuses(cardsRes.statuses);
        }
      }
    } catch (err) {
      const message =
        err instanceof ApiRequestError
          ? `${err.message} (${err.code})`
          : err instanceof Error
            ? err.message
            : "エディタデータの取得に失敗しました";
      setToast({ kind: "error", text: message });
    }
  }, [isRegistered]);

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
      commitDraft((prev) => {
        const next = { ...prev, ...patch };
        if (patch.category) {
          next.isAttack = patch.category === "weapon";
          next.isDefense = patch.category === "armor";
        }
        return next;
      });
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
        text: `推奨コスト (${minCost}) / drawWeight (${drawWeight}) を適用しました。`,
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
    setToast({ kind: "success", text: "新規カードを作成しました。" });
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
      text: `公式テンプレート「${card.name}」を読み込みました（別名で保存可能）。`,
    });
  }, []);

  const handleApplyProposal = useCallback(
    (proposal: CardPatchProposalData) => {
      commitDraft((prev) => applyProposalToDraft(prev, proposal));
      setToast({
        kind: "success",
        text: "AI の提案をエディタに反映しました（Undo で元に戻せます）。",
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
  }, []);

  const handleUploadSuccess = useCallback(
    (assetId: string, url: string) => {
      commitDraft((prev) => ({
        ...prev,
        imageAssetId: assetId,
        imageUrl: url,
      }));
      setToast({ kind: "success", text: "画像を WebP 変換して保存しました。" });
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
          text: `「${savedCard.name}」を${targetStatus === "published" ? "公開" : "下書き"}保存しました (rev.${savedCard.currentRevisionNo})。`,
        });
      } catch (err) {
        const msg =
          err instanceof ApiRequestError
            ? `${err.message} (${err.code})`
            : err instanceof Error
              ? err.message
              : "保存に失敗しました";
        setToast({ kind: "error", text: msg });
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
    return (
      <Panel className="p-8 text-center text-xs text-slate-400">
        セッション権限を確認しています...
      </Panel>
    );
  }

  // Authentik-only lock screen for unauthenticated or guest users
  if (!isRegistered) {
    return (
      <Panel highlight className="tactical-grid mx-auto max-w-2xl p-7 sm:p-10">
        <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-2xl border border-amber-400/40 bg-amber-500/15 text-amber-300 shadow-lg shadow-amber-950/40">
          <Lock className="h-8 w-8" />
        </div>

        <div className="mt-5 text-center">
          <StatusBadge tone="amber">Authentik 登録ユーザー限定</StatusBadge>
          <h2 className="mt-3 text-2xl font-bold text-slate-50">
            カードエディタはロックされています
          </h2>
          <p className="mt-2.5 text-sm leading-relaxed text-slate-300">
            {isGuest ? "現在ゲストセッションで接続中です。" : "現在ログインしていません。"}
            以下の機能を利用し、データを PostgreSQL / SeaweedFS に永続化するには Authentik
            アカウントでのログインが必要です。
          </p>
        </div>

        <div className="mt-6 grid gap-3 sm:grid-cols-3">
          <div className="rounded-xl border border-slate-800 bg-[#141b28]/80 p-3.5 text-left">
            <GitBranch className="h-5 w-5 text-amber-300" />
            <div className="mt-2 text-xs font-bold text-slate-100">ノードエディタ</div>
            <p className="mt-1 text-[11px] text-slate-400">
              レッドストーン風配線でカード効果 IR を視覚設計
            </p>
          </div>
          <div className="rounded-xl border border-slate-800 bg-[#141b28]/80 p-3.5 text-left">
            <Bot className="h-5 w-5 text-sky-300" />
            <div className="mt-2 text-xs font-bold text-slate-100">AI エージェント</div>
            <p className="mt-1 text-[11px] text-slate-400">
              LiteLLM と対話しながらバランス調整・差分適用
            </p>
          </div>
          <div className="rounded-xl border border-slate-800 bg-[#141b28]/80 p-3.5 text-left">
            <ImagePlus className="h-5 w-5 text-emerald-300" />
            <div className="mt-2 text-xs font-bold text-slate-100">画像アップロード</div>
            <p className="mt-1 text-[11px] text-slate-400">
              WebP 変換・メタ除去後に SeaweedFS へ安全に保存
            </p>
          </div>
        </div>

        <div className="mt-7 flex flex-col justify-center gap-3 sm:flex-row">
          <button
            type="button"
            disabled={authBusy}
            onClick={() => loginWithAuthentik("/editor")}
            className="inline-flex items-center justify-center gap-2 rounded-xl bg-amber-500 px-6 py-3 text-sm font-bold text-slate-950 shadow-lg shadow-amber-500/20 transition hover:bg-amber-400 disabled:opacity-50"
          >
            <Shield className="h-4 w-4" />
            <span>Authentik でログイン</span>
          </button>

          {publicConfig?.auth.devMockEnabled ? (
            <button
              type="button"
              disabled={authBusy}
              onClick={() => void loginAsDevUser()}
              className="inline-flex items-center justify-center gap-2 rounded-xl border border-violet-400/40 bg-violet-500/15 px-5 py-3 text-sm font-semibold text-violet-200 transition hover:bg-violet-500/25 disabled:opacity-50"
            >
              <Sparkles className="h-4 w-4" />
              <span>Dev Mock 登録ログイン</span>
            </button>
          ) : null}
        </div>
      </Panel>
    );
  }

  const balanceConfig = catalog?.balance ?? publicConfig?.balance;

  return (
    <div className="space-y-3">
      {/* Status Toast */}
      {toast ? (
        <div
          className={`flex items-center justify-between gap-2 rounded-xl border px-3.5 py-2 text-xs ${
            toast.kind === "success"
              ? "border-emerald-500/40 bg-emerald-950/50 text-emerald-200"
              : "border-rose-500/40 bg-rose-950/50 text-rose-200"
          }`}
        >
          <div className="flex items-center gap-2">
            {toast.kind === "success" ? (
              <CheckCircle2 className="h-4 w-4 shrink-0" />
            ) : (
              <AlertCircle className="h-4 w-4 shrink-0" />
            )}
            <span>{toast.text}</span>
          </div>
          <button
            type="button"
            onClick={() => setToast(null)}
            className="opacity-70 hover:opacity-100"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      ) : null}

      {/* Top Bar */}
      <EditorTopBar
        draft={draft}
        myCards={myCards}
        officialTemplates={officialTemplates}
        publicConfig={publicConfig}
        canUndo={history.past.length > 0}
        canRedo={history.future.length > 0}
        undoCount={history.past.length}
        redoCount={history.future.length}
        saving={saving}
        dirty={dirty}
        onMetaChange={handleMetaChange}
        onNewCard={handleNewCard}
        onSelectMyCard={handleSelectMyCard}
        onSelectTemplate={handleSelectTemplate}
        onUndo={handleUndo}
        onRedo={handleRedo}
        onSave={(status) => void handleSave(status)}
        onUploadSuccess={handleUploadSuccess}
        onError={(text) => setToast({ kind: "error", text })}
      />

      {/* Mobile Pane Switcher */}
      <div className="flex items-center gap-1 rounded-xl border border-slate-800 bg-[#0f141e] p-1 xl:hidden">
        {(
          [
            { id: "graph", label: "ノード", icon: GitBranch },
            { id: "balance", label: "バランス/VFX/試運転", icon: Gauge },
            { id: "ai", label: "AI", icon: Bot },
          ] as const
        ).map((tab) => {
          const Icon = tab.icon;
          const active = mobilePane === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setMobilePane(tab.id)}
              className={`inline-flex flex-1 items-center justify-center gap-1.5 rounded-lg py-2 text-xs font-semibold transition ${
                active ? "bg-amber-500/20 text-amber-200" : "text-slate-400"
              }`}
            >
              <Icon className="h-3.5 w-3.5" />
              <span>{tab.label}</span>
            </button>
          );
        })}
      </div>

      {/* Live Tier Info Bar (optional quick summary) */}
      {latestBalance ? (
        <div className="flex flex-wrap items-center gap-2 px-1 text-[11px] text-slate-400">
          <StatusBadge tone={latestBalance.tier === "exception" ? "violet" : "emerald"}>
            {latestBalance.tier === "exception" ? "例外ロマン枠" : "通常枠"}
          </StatusBadge>
          <span>
            NetPower: <span className="font-mono text-slate-200">{latestBalance.netPower}</span>
          </span>
          <span>
            推奨コスト:{" "}
            <span className="font-mono text-amber-300">{latestBalance.recommendedMinCost}</span>
          </span>
          <span>
            drawWeight:{" "}
            <span className="font-mono text-slate-200">{latestBalance.effectiveDrawWeight}</span>
          </span>
          {catalog ? (
            <span className="ml-auto font-mono text-[10px] text-slate-500">
              IR v{catalog.irVersion} / VFX v{catalog.vfxVersion}
            </span>
          ) : null}
        </div>
      ) : null}

      {/* 3-Pane Workspace */}
      <div className="grid gap-3 xl:h-[calc(100vh-290px)] xl:min-h-[620px] xl:grid-cols-12">
        {/* Pane 1: @xyflow/react Node Graph Editor */}
        <div
          className={`min-h-0 xl:col-span-6 xl:block ${
            mobilePane === "graph" ? "block" : "hidden"
          }`}
        >
          <NodeGraphEditor
            graph={draft.effectGraph}
            catalogEntries={catalogEntries}
            statuses={statuses}
            onGraphChange={handleGraphChange}
          />
        </div>

        {/* Pane 2: Balance Meter + VFX Layer Editor + 100-trial Simulation */}
        <div
          className={`min-h-0 xl:col-span-3 xl:block ${
            mobilePane === "balance" ? "block" : "hidden"
          }`}
        >
          <BalanceVfxSimPane
            draft={draft}
            balanceConfig={balanceConfig}
            externalVfxEvent={externalVfxEvent}
            onVfxChange={handleVfxChange}
            onApplyRecommendedCost={handleApplyRecommendedCost}
            onBalanceChange={setLatestBalance}
          />
        </div>

        {/* Pane 3: AI Assistant SSE Chat */}
        <div
          className={`min-h-0 xl:col-span-3 xl:block ${mobilePane === "ai" ? "block" : "hidden"}`}
        >
          <AiAssistantPane
            draft={draft}
            publicConfig={publicConfig}
            onApplyProposal={handleApplyProposal}
            onPreviewVfx={handlePreviewVfx}
          />
        </div>
      </div>
    </div>
  );
}

import type {
  AiChatMessage,
  BalanceReport,
  PublicConfig,
  SimulateCardResponse,
  VfxPresetV1,
} from "@s4sa-field/shared";
import { evaluateCardBalance } from "@s4sa-field/shared";
import {
  AlertCircle,
  Bot,
  Check,
  Loader2,
  Play,
  Send,
  Sparkles,
  Square,
  Wrench,
} from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { StatusBadge } from "../components/StatusBadge";
import { api } from "../lib/api";
import {
  applyProposalToDraft,
  type CardPatchProposalData,
  computeProposalDiff,
  type EditorCardDraft,
  normalizeAiProposal,
} from "./types";

interface ToolTraceItem {
  id: string;
  name: string;
  status: "running" | "done";
  resultSummary?: string;
}

interface UiChatEntry {
  id: string;
  role: "user" | "assistant";
  text: string;
  tools: ToolTraceItem[];
  proposal?: CardPatchProposalData;
  proposalBalance?: BalanceReport | null;
  proposalSim?: SimulateCardResponse;
  applied?: boolean;
  error?: string;
}

const STARTER_PROMPTS = [
  "火属性で30%毒付与する武器に調整して",
  "4人戦向けの挑発サポートカードを作って",
  "低確率で即死する例外枠のロマン弓を提案して",
  "VFXをもっと派手なビーム+衝撃波にして",
];

function formatToolLabel(name: string): string {
  switch (name) {
    case "get_editor_catalog":
      return "カタログ参照";
    case "propose_card_patch":
      return "差分パッチ生成";
    case "evaluate_balance":
      return "バランス評価";
    case "simulate_card":
      return "試運転シミュレーション";
    default:
      return name;
  }
}

export function AiAssistantPane({
  draft,
  publicConfig,
  onApplyProposal,
  onPreviewVfx,
}: {
  draft: EditorCardDraft;
  publicConfig: PublicConfig | null;
  onApplyProposal: (proposal: CardPatchProposalData) => void;
  onPreviewVfx: (preset: VfxPresetV1, label?: string) => void;
}) {
  const [entries, setEntries] = useState<UiChatEntry[]>([]);
  const [input, setInput] = useState("");
  const [streaming, setStreaming] = useState(false);
  const [chatMode, setChatMode] = useState<"1v1" | "4p">("1v1");
  const abortRef = useRef<AbortController | null>(null);
  const scrollRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    // Scroll to bottom when messages or streaming state change
    void entries.length;
    void streaming;
    if (scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    }
  }, [entries, streaming]);

  useEffect(() => {
    return () => {
      abortRef.current?.abort();
    };
  }, []);

  const computeClientBalancePreview = (
    proposal: CardPatchProposalData,
    serverBalance: unknown,
  ): BalanceReport | null => {
    if (
      typeof serverBalance === "object" &&
      serverBalance !== null &&
      "tier" in serverBalance &&
      "netPower" in serverBalance
    ) {
      return serverBalance as BalanceReport;
    }
    if (!publicConfig) return null;
    try {
      const merged = applyProposalToDraft(draft, proposal);
      return evaluateCardBalance(
        {
          effectGraph: merged.effectGraph,
          costMp: merged.costMp,
          costGold: merged.costGold,
          drawWeight: merged.drawWeight,
          category: merged.category,
        },
        {
          baseMaxHp: publicConfig.game.defaultHp,
          standardHpRatioCap: publicConfig.balance.standardHpRatioCap,
          maxStandardPower: publicConfig.balance.maxStandardPower,
          exceptionMaxProcRate: publicConfig.balance.exceptionMaxProcRate,
          exceptionMinCost: publicConfig.balance.exceptionMinCost,
          exceptionMaxDrawWeight: publicConfig.balance.exceptionMaxDrawWeight,
        },
      );
    } catch {
      return null;
    }
  };

  const sendMessage = async (promptText?: string) => {
    const text = (promptText ?? input).trim();
    if (!text || streaming) return;

    const userEntry: UiChatEntry = {
      id: `u_${Date.now()}`,
      role: "user",
      text,
      tools: [],
    };
    const assistantId = `a_${Date.now() + 1}`;
    const assistantEntry: UiChatEntry = {
      id: assistantId,
      role: "assistant",
      text: "",
      tools: [],
    };

    const historyMessages: AiChatMessage[] = [
      ...entries.map((e) => ({ role: e.role, content: e.text })),
      { role: "user", content: text },
    ];

    setEntries((prev) => [...prev, userEntry, assistantEntry]);
    if (!promptText) setInput("");
    setStreaming(true);

    const controller = new AbortController();
    abortRef.current = controller;

    try {
      await api.streamAiChat(
        {
          messages: historyMessages,
          mode: chatMode,
          currentCard: {
            id: draft.persistedId ?? draft.graphId,
            name: draft.name,
            description: draft.description,
            category: draft.category,
            element: draft.element,
            costMp: draft.costMp,
            costGold: draft.costGold,
            effectGraph: draft.effectGraph,
            vfxPreset: draft.vfxPreset,
          },
        },
        (event) => {
          setEntries((prev) =>
            prev.map((item) => {
              if (item.id !== assistantId) return item;
              if (event.type === "token") {
                return { ...item, text: item.text + event.text };
              }
              if (event.type === "tool_call") {
                const traceId = event.callId ?? `${event.name}_${item.tools.length}`;
                return {
                  ...item,
                  tools: [...item.tools, { id: traceId, name: event.name, status: "running" }],
                };
              }
              if (event.type === "tool_result") {
                const idx = item.tools.findIndex(
                  (t) =>
                    (event.callId && t.id === event.callId) ||
                    (t.name === event.name && t.status === "running"),
                );
                const summary =
                  event.result !== undefined ? JSON.stringify(event.result).slice(0, 140) : "完了";
                if (idx === -1) {
                  return {
                    ...item,
                    tools: [
                      ...item.tools,
                      {
                        id: event.callId ?? `${event.name}_res`,
                        name: event.name,
                        status: "done",
                        resultSummary: summary,
                      },
                    ],
                  };
                }
                const nextTools = [...item.tools];
                const existingTool = nextTools[idx];
                if (existingTool) {
                  nextTools[idx] = {
                    ...existingTool,
                    status: "done",
                    resultSummary: summary,
                  };
                }
                return { ...item, tools: nextTools };
              }
              if (event.type === "proposal") {
                const normalized = normalizeAiProposal(event.proposal);
                return {
                  ...item,
                  proposal: normalized,
                  proposalBalance: computeClientBalancePreview(normalized, event.balanceReport),
                  proposalSim: event.simulation,
                };
              }
              if (event.type === "error") {
                return { ...item, error: `${event.message} (${event.code})` };
              }
              return item;
            }),
          );
        },
        controller.signal,
      );
    } catch (err) {
      if ((err as { name?: string })?.name === "AbortError") {
        return;
      }
      setEntries((prev) =>
        prev.map((item) =>
          item.id === assistantId
            ? {
                ...item,
                error: err instanceof Error ? err.message : "AI 通信に失敗しました",
              }
            : item,
        ),
      );
    } finally {
      setStreaming(false);
      abortRef.current = null;
    }
  };

  const handleApply = (entryId: string, proposal: CardPatchProposalData) => {
    onApplyProposal(proposal);
    setEntries((prev) =>
      prev.map((item) => (item.id === entryId ? { ...item, applied: true } : item)),
    );
  };

  const aiEnabled = publicConfig?.ai.enabled ?? false;
  const aiMock = publicConfig?.ai.devMockEnabled ?? false;

  return (
    <div className="flex h-full min-h-[560px] flex-col overflow-hidden rounded-2xl border border-slate-800/90 bg-[#0f141e]/95 shadow-lg shadow-black/25">
      {/* Header */}
      <div className="flex items-center justify-between gap-2 border-b border-slate-800 bg-[#141b28]/90 px-3 py-2">
        <div className="flex items-center gap-2">
          <Bot className="h-4 w-4 text-sky-300" />
          <h3 className="text-xs font-bold text-slate-100">AI アシスタント</h3>
          <StatusBadge tone={aiEnabled ? (aiMock ? "violet" : "cyan") : "slate"}>
            {aiEnabled ? (aiMock ? "Mock" : "LiteLLM") : "Offline"}
          </StatusBadge>
        </div>

        <div className="flex rounded-md border border-slate-700 bg-[#090c12] p-0.5 text-[10px]">
          {(["1v1", "4p"] as const).map((m) => (
            <button
              key={m}
              type="button"
              onClick={() => setChatMode(m)}
              className={`rounded px-1.5 py-0.5 font-mono transition ${
                chatMode === m ? "bg-sky-500/25 text-sky-200" : "text-slate-400"
              }`}
            >
              {m}
            </button>
          ))}
        </div>
      </div>

      {/* Messages Feed */}
      <div ref={scrollRef} className="flex-1 space-y-3 overflow-y-auto p-3 text-xs">
        {entries.length === 0 ? (
          <div className="space-y-3">
            <div className="rounded-xl border border-slate-800 bg-[#141b28]/70 p-3 text-[11px] leading-relaxed text-slate-300">
              <div className="mb-1 flex items-center gap-1.5 font-bold text-sky-200">
                <Sparkles className="h-3.5 w-3.5" />
                <span>カード設計・バランス調整・VFX生成</span>
              </div>
              AI は直接エディタを上書きしません。差分提案カードを確認し、
              <span className="font-semibold text-amber-200">「エディタに反映」</span>
              を押すと適用されます（1クリックで Undo 可能）。
            </div>

            <div className="space-y-1.5">
              <div className="text-[10px] font-semibold text-slate-500">クイック指示</div>
              {STARTER_PROMPTS.map((prompt) => (
                <button
                  key={prompt}
                  type="button"
                  disabled={!aiEnabled || streaming}
                  onClick={() => void sendMessage(prompt)}
                  className="block w-full rounded-lg border border-slate-800 bg-[#0b0f17] px-2.5 py-2 text-left text-[11px] text-slate-300 transition hover:border-sky-400/50 hover:text-sky-200 disabled:opacity-50"
                >
                  {prompt}
                </button>
              ))}
            </div>
          </div>
        ) : (
          entries.map((entry) => {
            if (entry.role === "user") {
              return (
                <div key={entry.id} className="flex justify-end">
                  <div className="max-w-[88%] rounded-2xl rounded-br-sm border border-amber-400/30 bg-amber-500/15 px-3 py-2 text-[11px] leading-relaxed text-amber-50">
                    {entry.text}
                  </div>
                </div>
              );
            }

            const diffs = entry.proposal ? computeProposalDiff(draft, entry.proposal) : [];

            return (
              <div key={entry.id} className="space-y-2">
                {/* Tool-call progress chips */}
                {entry.tools.length > 0 ? (
                  <div className="flex flex-wrap gap-1">
                    {entry.tools.map((tool) => (
                      <span
                        key={tool.id}
                        title={tool.resultSummary}
                        className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-mono ${
                          tool.status === "running"
                            ? "border-sky-400/40 bg-sky-500/15 text-sky-200"
                            : "border-emerald-400/35 bg-emerald-500/15 text-emerald-200"
                        }`}
                      >
                        {tool.status === "running" ? (
                          <Loader2 className="h-2.5 w-2.5 animate-spin" />
                        ) : (
                          <Wrench className="h-2.5 w-2.5" />
                        )}
                        <span>{formatToolLabel(tool.name)}</span>
                      </span>
                    ))}
                  </div>
                ) : null}

                {/* Assistant streaming text */}
                {entry.text ? (
                  <div className="whitespace-pre-wrap rounded-2xl rounded-bl-sm border border-slate-800 bg-[#141b28]/90 px-3 py-2 text-[11px] leading-relaxed text-slate-200">
                    {entry.text}
                  </div>
                ) : streaming && !entry.error && !entry.proposal ? (
                  <div className="inline-flex items-center gap-1.5 rounded-xl border border-slate-800 bg-[#141b28]/70 px-3 py-1.5 text-[11px] text-slate-400">
                    <Loader2 className="h-3 w-3 animate-spin text-sky-300" />
                    <span>思考中...</span>
                  </div>
                ) : null}

                {/* Error */}
                {entry.error ? (
                  <div className="flex items-start gap-1.5 rounded-xl border border-rose-500/35 bg-rose-950/40 px-2.5 py-2 text-[11px] text-rose-200">
                    <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                    <span>{entry.error}</span>
                  </div>
                ) : null}

                {/* Structured Proposal Card */}
                {entry.proposal ? (
                  <div className="rounded-xl border border-sky-400/40 bg-[#0b1322]/95 p-3 shadow-md">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[11px] font-bold text-sky-200">変更提案</span>
                      {entry.proposalBalance ? (
                        <StatusBadge
                          tone={entry.proposalBalance.tier === "exception" ? "violet" : "emerald"}
                        >
                          {entry.proposalBalance.tier === "exception" ? "例外枠" : "通常枠"} · NP{" "}
                          {entry.proposalBalance.netPower}
                        </StatusBadge>
                      ) : null}
                    </div>

                    <p className="mt-1.5 text-[11px] leading-relaxed text-slate-200">
                      {entry.proposal.summary}
                    </p>

                    {diffs.length > 0 ? (
                      <div className="mt-2 space-y-1 rounded-lg border border-slate-800 bg-[#090c12]/80 p-2 text-[10px]">
                        {diffs.map((d) => (
                          <div key={d.field} className="flex items-center justify-between gap-2">
                            <span className="shrink-0 text-slate-400">{d.label}</span>
                            <span className="truncate font-mono text-slate-200">
                              <span className="text-slate-500 line-through">{d.before}</span>
                              <span className="mx-1 text-slate-500">→</span>
                              <span className="text-emerald-300">{d.after}</span>
                            </span>
                          </div>
                        ))}
                      </div>
                    ) : null}

                    {entry.proposalSim ? (
                      <div className="mt-2 flex items-center justify-between rounded-lg border border-slate-800 bg-[#141b28]/70 px-2 py-1 text-[10px] font-mono text-slate-300">
                        <span>与ダメ {entry.proposalSim.avgDamageDealt.toFixed(1)}</span>
                        <span>発動 {Math.round(entry.proposalSim.procRateObserved * 100)}%</span>
                        <span>勝率 {Math.round(entry.proposalSim.winRate * 100)}%</span>
                      </div>
                    ) : null}

                    <div className="mt-2.5 flex gap-1.5">
                      {entry.proposal.vfxPreset ? (
                        <button
                          type="button"
                          onClick={() =>
                            entry.proposal?.vfxPreset &&
                            onPreviewVfx(entry.proposal.vfxPreset, entry.proposal.name ?? "提案VFX")
                          }
                          className="inline-flex items-center justify-center gap-1 rounded-lg border border-pink-400/40 bg-pink-500/15 px-2.5 py-1.5 text-[11px] font-semibold text-pink-200 transition hover:bg-pink-500/25"
                        >
                          <Play className="h-3 w-3" />
                          <span>VFX</span>
                        </button>
                      ) : null}

                      <button
                        type="button"
                        onClick={() => entry.proposal && handleApply(entry.id, entry.proposal)}
                        className={`inline-flex flex-1 items-center justify-center gap-1 rounded-lg px-3 py-1.5 text-[11px] font-bold transition ${
                          entry.applied
                            ? "border border-emerald-400/40 bg-emerald-500/20 text-emerald-200"
                            : "bg-amber-500 text-slate-950 hover:bg-amber-400"
                        }`}
                      >
                        <Check className="h-3.5 w-3.5" />
                        <span>{entry.applied ? "反映済み (再適用)" : "エディタに反映"}</span>
                      </button>
                    </div>
                  </div>
                ) : null}
              </div>
            );
          })
        )}
      </div>

      {/* Input Composer */}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void sendMessage();
        }}
        className="border-t border-slate-800 bg-[#141b28]/90 p-2.5"
      >
        <div className="mb-1.5 flex items-center justify-between text-[10px] text-slate-500">
          <span>レート上限: {publicConfig ? `${publicConfig.ai.rateLimitPerMin} 回/分` : "—"}</span>
          <span>SSE ストリーミング</span>
        </div>
        <div className="flex gap-1.5">
          <textarea
            rows={2}
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey) {
                e.preventDefault();
                void sendMessage();
              }
            }}
            placeholder={aiEnabled ? "効果やVFXの指示を入力..." : "AI エージェントがオフラインです"}
            disabled={!aiEnabled}
            className="min-h-[44px] flex-1 resize-none rounded-xl border border-slate-700 bg-[#090c12] px-2.5 py-2 text-[11px] text-slate-100 outline-none transition focus:border-sky-400/70 disabled:opacity-50"
          />
          {streaming ? (
            <button
              type="button"
              onClick={() => abortRef.current?.abort()}
              className="inline-flex shrink-0 items-center justify-center rounded-xl border border-rose-400/40 bg-rose-500/20 px-3 text-rose-200 transition hover:bg-rose-500/30"
              title="生成を停止"
            >
              <Square className="h-4 w-4" />
            </button>
          ) : (
            <button
              type="submit"
              disabled={!aiEnabled || !input.trim()}
              className="inline-flex shrink-0 items-center justify-center rounded-xl bg-sky-500 px-3 text-slate-950 transition hover:bg-sky-400 disabled:opacity-40"
              title="送信"
            >
              <Send className="h-4 w-4" />
            </button>
          )}
        </div>
      </form>
    </div>
  );
}

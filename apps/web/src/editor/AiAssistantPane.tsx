import type {
  AiChatMessage,
  BalanceReport,
  PublicConfig,
  SimulateCardResponse,
  VfxPresetV1,
} from "@s4sa-field/shared";
import { evaluateCardBalance } from "@s4sa-field/shared";
import { useEffect, useRef, useState } from "react";
import { HandCard } from "../cards/HandCard";
import { Button, EmptyState, INPUT_CLASS, Notice } from "../components/ui";
import { ApiRequestError, api } from "../lib/api";
import { describeError } from "../lib/errors";
import { formatPercent } from "../lib/format";
import {
  applyProposalToDraft,
  type CardPatchProposalData,
  computeProposalDiff,
  draftToCandidateCard,
  type EditorCardDraft,
  normalizeAiProposal,
} from "./types";

interface ToolTraceItem {
  id: string;
  name: string;
  status: "running" | "done";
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
  "風邪をひかせる水の武器にして",
  "4人戦で仲間をかばう挑発のカードを作って",
  "めったに当たらない即死の弓を考えて",
  "演出をもっと派手にして",
];

const TOOL_LABELS: Record<string, string> = {
  get_editor_catalog: "使える部品を調べる",
  propose_card_patch: "変更案をまとめる",
  evaluate_balance: "強さを測る",
  simulate_card: "試し撃ちする",
};

/** 一度に送れる発言の数。古いものから落とす */
const MAX_MESSAGES = 40;

export function AiAssistantPane({
  draft,
  publicConfig,
  onApplyProposal,
  onPreviewVfx,
}: {
  draft: EditorCardDraft;
  publicConfig: PublicConfig | null;
  onApplyProposal: (proposal: CardPatchProposalData) => void;
  /** 演出を映す場所が画面にあるときだけ渡す */
  onPreviewVfx?: (preset: VfxPresetV1, label?: string) => void;
}) {
  const [entries, setEntries] = useState<UiChatEntry[]>([]);
  const [input, setInput] = useState("");
  const [streaming, setStreaming] = useState(false);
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
          price: merged.price,
          drawWeight: merged.drawWeight,
          category: merged.category,
          element: merged.element,
        },
        {
          baseMaxHp: publicConfig.game.defaultHp,
          standardHpRatioCap: publicConfig.balance.standardHpRatioCap,
          maxStandardPower: publicConfig.balance.maxStandardPower,
          exceptionMaxProcRate: publicConfig.balance.exceptionMaxProcRate,
          exceptionMinMp: publicConfig.balance.exceptionMinMp,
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
      ...entries
        .filter((e) => e.text.trim())
        .slice(1 - MAX_MESSAGES)
        .map((e) => ({ role: e.role, content: e.text })),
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
          currentCard: {
            id: draft.persistedId ?? draft.graphId,
            name: draft.name,
            description: draft.description,
            category: draft.category,
            element: draft.element,
            costMp: draft.costMp,
            price: draft.price,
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
                if (idx === -1) {
                  return {
                    ...item,
                    tools: [
                      ...item.tools,
                      {
                        id: event.callId ?? `${event.name}_res`,
                        name: event.name,
                        status: "done",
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
                return {
                  ...item,
                  error: describeError(
                    new ApiRequestError(500, event.code, event.message),
                    "返事を受け取れませんでした。もう一度送ってください。",
                  ),
                };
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
                error: describeError(err, "返事を受け取れませんでした。もう一度送ってください。"),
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

  return (
    <div className="flex h-full min-h-[480px] flex-col">
      <h2 className="mb-3 font-serif text-2xl">助手に相談</h2>

      {!aiEnabled ? (
        <EmptyState>このサーバーでは助手（AI）が設定されていません。</EmptyState>
      ) : (
        <>
          <div ref={scrollRef} className="min-h-0 flex-1 space-y-4 overflow-y-auto text-sm">
            {entries.length === 0 ? (
              <>
                <p className="leading-relaxed text-ink-soft">
                  作りたいカードを言葉で伝えると、効果や演出の案を出します。カードは「この案を使う」を押すまで変わりません。
                </p>
                <ul>
                  {STARTER_PROMPTS.map((prompt) => (
                    <li key={prompt}>
                      <button
                        type="button"
                        disabled={streaming}
                        onClick={() => void sendMessage(prompt)}
                        className="w-full border-t border-rule py-2.5 text-left hover:text-gold"
                      >
                        {prompt}
                      </button>
                    </li>
                  ))}
                </ul>
              </>
            ) : (
              entries.map((entry) => {
                if (entry.role === "user") {
                  return (
                    <p key={entry.id} className="ml-8 bg-paper-edge px-4 py-2.5">
                      {entry.text}
                    </p>
                  );
                }
                const { proposal } = entry;
                const diffs = proposal ? computeProposalDiff(draft, proposal) : [];
                const runningTool = entry.tools.find((tool) => tool.status === "running");
                const waiting = streaming && !entry.text && !entry.error && !proposal;

                return (
                  <div key={entry.id} className="space-y-3">
                    {entry.text ? (
                      <p className="leading-relaxed whitespace-pre-wrap">{entry.text}</p>
                    ) : null}
                    {runningTool || waiting ? (
                      <p className="text-ink-faint">
                        {runningTool ? (TOOL_LABELS[runningTool.name] ?? "作業中") : "考えています"}
                        …
                      </p>
                    ) : null}
                    {entry.error ? <Notice tone="error">{entry.error}</Notice> : null}
                    {proposal ? (
                      <div className="border border-ink/20 bg-field p-4">
                        <div className="flex items-center gap-4">
                          <div className="w-28 shrink-0">
                            <HandCard
                              card={draftToCandidateCard(
                                applyProposalToDraft(draft, proposal),
                                entry.proposalBalance?.tier ?? "standard",
                              )}
                            />
                          </div>
                          <div className="min-w-0">
                            <p className="leading-relaxed">{proposal.summary}</p>
                            {entry.proposalSim ? (
                              <p className="mt-2 text-[13px] text-ink-soft">
                                試し撃ちの勝率 {formatPercent(entry.proposalSim.winRate)}
                              </p>
                            ) : null}
                          </div>
                        </div>
                        {diffs.length > 0 ? (
                          <details className="mt-3 text-[13px]">
                            <summary className="cursor-pointer text-ink-soft">変わるところ</summary>
                            <dl className="mt-2">
                              {diffs.map((d) => (
                                <div key={d.field} className="border-t border-rule py-1.5">
                                  <dt className="text-ink-faint">{d.label}</dt>
                                  <dd>
                                    <span className="text-ink-faint line-through">{d.before}</span>
                                    <span className="ml-2">{d.after}</span>
                                  </dd>
                                </div>
                              ))}
                            </dl>
                          </details>
                        ) : null}
                        <div className="mt-3 flex gap-2">
                          <Button
                            size="sm"
                            variant={entry.applied ? "secondary" : "primary"}
                            className="flex-1"
                            onClick={() => handleApply(entry.id, proposal)}
                          >
                            {entry.applied ? "もう一度使う" : "この案を使う"}
                          </Button>
                          {proposal.vfxPreset && onPreviewVfx ? (
                            <Button
                              size="sm"
                              onClick={() =>
                                proposal.vfxPreset &&
                                onPreviewVfx(proposal.vfxPreset, proposal.name ?? draft.name)
                              }
                            >
                              演出を見る
                            </Button>
                          ) : null}
                        </div>
                      </div>
                    ) : null}
                  </div>
                );
              })
            )}
          </div>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              void sendMessage();
            }}
            className="mt-3 flex items-end gap-2"
          >
            <textarea
              rows={2}
              aria-label="助手への相談"
              value={input}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
                  e.preventDefault();
                  void sendMessage();
                }
              }}
              placeholder="例: 水の盾がほしい"
              className={`${INPUT_CLASS} resize-none`}
            />
            {streaming ? (
              <Button onClick={() => abortRef.current?.abort()}>止める</Button>
            ) : (
              <Button type="submit" variant="primary" disabled={!input.trim()}>
                送る
              </Button>
            )}
          </form>
        </>
      )}
    </div>
  );
}

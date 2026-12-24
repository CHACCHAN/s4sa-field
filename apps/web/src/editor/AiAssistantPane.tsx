import type {
  AiChatMessage,
  BalanceReport,
  PublicConfig,
  SimulateCardResponse,
  VfxPresetV1,
} from "@s4sa-field/shared";
import { evaluateCardBalance } from "@s4sa-field/shared";
import { useEffect, useRef, useState } from "react";
import { Button, EmptyState, INPUT_CLASS, Notice, Segmented } from "../components/ui";
import { ApiRequestError, api } from "../lib/api";
import { describeError } from "../lib/errors";
import { formatPercent } from "../lib/format";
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
  "30%の確率で毒にする火の武器にして",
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
      <div className="mb-3 flex items-center justify-between gap-2">
        <h2 className="font-serif text-xl font-medium">助手に相談</h2>
        <Segmented
          label="想定する人数"
          size="sm"
          value={chatMode}
          options={[
            { value: "1v1", label: "2人戦" },
            { value: "4p", label: "4人戦" },
          ]}
          onChange={setChatMode}
        />
      </div>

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
                        className="w-full border-t border-rule py-2.5 text-left hover:text-clay-deep"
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
                    <p key={entry.id} className="ml-8 rounded-lg bg-paper-edge px-3.5 py-2.5">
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
                      <div className="rounded-lg border border-ink/35 bg-white p-4">
                        <p className="leading-relaxed">{proposal.summary}</p>
                        <dl className="mt-3 text-[13px]">
                          {diffs.map((d) => (
                            <div key={d.field} className="border-t border-rule py-1.5">
                              <dt className="text-ink-faint">{d.label}</dt>
                              <dd>
                                <span className="text-ink-faint line-through">{d.before}</span>
                                <span className="ml-2 font-medium">{d.after}</span>
                              </dd>
                            </div>
                          ))}
                          {entry.proposalBalance ? (
                            <div className="flex justify-between border-t border-rule py-1.5">
                              <dt className="text-ink-faint">強さの目安</dt>
                              <dd className="font-medium">
                                {entry.proposalBalance.netPower}
                                {entry.proposalBalance.tier === "exception" ? "（例外枠）" : ""}
                              </dd>
                            </div>
                          ) : null}
                          {entry.proposalSim ? (
                            <div className="flex justify-between border-t border-rule py-1.5">
                              <dt className="text-ink-faint">試し撃ちの勝率</dt>
                              <dd className="font-medium">
                                {formatPercent(entry.proposalSim.winRate)}
                              </dd>
                            </div>
                          ) : null}
                        </dl>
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
              placeholder="どんなカードにしたいですか"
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

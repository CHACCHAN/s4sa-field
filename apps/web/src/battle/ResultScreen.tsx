import type { MaskedMatchView } from "@s4sa-field/shared";
import { SceneArt } from "../components/emblems";
import { Button } from "../components/ui";
import { sceneArt } from "../lib/art";
import { formatTeamLabel } from "./labels";
import { didViewerWin } from "./playback";

/** 決着。画面いっぱいに結果だけを見せる。 */
export function ResultScreen({
  view,
  backLabel,
  onRestart,
  onBack,
}: {
  view: MaskedMatchView;
  backLabel: string;
  onRestart?: () => void;
  onBack: () => void;
}) {
  const won = didViewerWin(view);
  const winner = view.players.find((p) => p.id === view.winnerId);
  const winnerName = view.winnerTeamId
    ? won
      ? "あなたのチーム"
      : formatTeamLabel(view.winnerTeamId)
    : winner?.id === view.viewerPlayerId
      ? "あなた"
      : winner?.name;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="match-result"
      className="on-night fixed inset-0 z-50 flex flex-col items-center justify-center gap-6 overflow-y-auto bg-night p-6 text-center short:flex-row short:gap-10 short:text-left"
    >
      <SceneArt
        art={sceneArt(won ? "victory" : "defeat")}
        phoneWidth={270}
        className="arch card-reveal aspect-[4/5] h-[min(40dvh,26rem)] shrink-0 short:h-[72dvh]"
      />
      <div>
        <h2
          id="match-result"
          className="font-serif text-6xl font-medium sm:text-8xl short:text-5xl"
        >
          {won ? "勝利" : winnerName ? "敗北" : "引き分け"}
        </h2>
        <p className="mt-4 text-ink-soft sm:text-lg">
          {winnerName
            ? `${winnerName}が、${view.turn}ターンで制しました。`
            : `${view.turn}ターンで、全員が倒れました。`}
        </p>
        <div className="mt-8 flex flex-wrap justify-center gap-3 short:mt-5 short:justify-start">
          {onRestart ? (
            <Button variant="primary" size="lg" onClick={onRestart}>
              もう一度戦う
            </Button>
          ) : null}
          <Button size="lg" variant={onRestart ? "quiet" : "primary"} onClick={onBack}>
            {backLabel}
          </Button>
        </div>
      </div>
    </div>
  );
}

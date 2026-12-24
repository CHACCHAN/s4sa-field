import type { TournamentDetail, TournamentMatch } from "@s4sa-field/shared";
import { Button, EmptyState } from "../components/ui";

const STATUS_LABELS: Record<TournamentMatch["status"], string> = {
  pending: "対戦者待ち",
  ready: "開始できます",
  playing: "対戦中",
  finished: "終了",
  bye: "不戦勝",
};

interface Standing {
  userId: string;
  name: string;
  wins: number;
  losses: number;
}

function computeStandings(tournament: TournamentDetail): Standing[] {
  const rows = new Map<string, Standing>(
    tournament.participants.map((p) => [
      p.userId,
      { userId: p.userId, name: p.displayName, wins: 0, losses: 0 },
    ]),
  );
  for (const match of tournament.matches) {
    if (match.status !== "finished" || !match.winnerUserId) continue;
    for (const playerId of [match.playerAId, match.playerBId]) {
      const row = playerId ? rows.get(playerId) : undefined;
      if (!row) continue;
      if (match.winnerUserId === playerId) row.wins += 1;
      else row.losses += 1;
    }
  }
  return [...rows.values()].sort((a, b) => b.wins - a.wins || a.losses - b.losses);
}

export function BracketView({
  tournament,
  viewerUserId,
  isHost,
  busy,
  onStartMatch,
  onJoinMatch,
}: {
  tournament: TournamentDetail;
  viewerUserId: string | null;
  isHost: boolean;
  busy: boolean;
  onStartMatch: (matchId: string) => void;
  onJoinMatch: (matchRefId: string) => void;
}) {
  if (tournament.matches.length === 0) {
    return <EmptyState>主催者が大会を始めると、ここに対戦表が出ます。</EmptyState>;
  }

  const rounds = [...new Set(tournament.matches.map((m) => m.roundNo))]
    .sort((a, b) => a - b)
    .map((roundNo) => ({
      roundNo,
      matches: tournament.matches.filter((m) => m.roundNo === roundNo),
    }));

  const playerName = (userId: string | null, displayName?: string | null) =>
    displayName ?? tournament.participants.find((p) => p.userId === userId)?.displayName ?? "未定";

  const renderMatch = (match: TournamentMatch) => {
    const isParticipant =
      viewerUserId !== null &&
      (match.playerAId === viewerUserId || match.playerBId === viewerUserId);
    const canStart = match.status === "ready" && (isParticipant || isHost);
    const joinRef = match.status === "playing" && isParticipant ? match.matchRefId : null;
    const sides = [
      { id: match.playerAId, name: playerName(match.playerAId, match.playerADisplayName) },
      {
        id: match.playerBId,
        name:
          match.status === "bye" && !match.playerBId
            ? "—"
            : playerName(match.playerBId, match.playerBDisplayName),
      },
    ];

    return (
      <li key={match.id} className="overflow-hidden rounded-2xl bg-paper-deep">
        {sides.map((side, i) => {
          const won = side.id !== null && match.winnerUserId === side.id;
          return (
            <div
              key={side.id ?? `empty-${i === 0 ? "a" : "b"}`}
              className={`flex justify-between gap-3 px-4 py-3 font-serif text-lg ${i === 0 ? "border-b border-rule" : ""} ${
                won ? "font-semibold" : match.winnerUserId ? "text-ink-faint" : ""
              }`}
            >
              <span className="truncate">{side.name}</span>
              {won ? (
                <span className="shrink-0 font-sans text-sm font-medium text-clay-deep">勝ち</span>
              ) : null}
            </div>
          );
        })}
        <div className="flex min-h-11 items-center justify-between gap-2 bg-paper-edge/60 px-4 py-2 text-sm text-ink-soft">
          {STATUS_LABELS[match.status]}
          {joinRef ? (
            <Button
              size="sm"
              variant="primary"
              disabled={busy}
              onClick={() => onJoinMatch(joinRef)}
            >
              試合に入る
            </Button>
          ) : canStart ? (
            <Button
              size="sm"
              variant="primary"
              disabled={busy}
              onClick={() => onStartMatch(match.id)}
            >
              試合をはじめる
            </Button>
          ) : null}
        </div>
      </li>
    );
  };

  if (tournament.format === "round_robin") {
    return (
      <div className="grid gap-10 lg:grid-cols-[18rem_1fr]">
        <table className="h-fit w-full text-left text-sm">
          <thead className="border-b border-ink/40 text-ink-faint">
            <tr>
              <th className="py-2 font-normal">順位</th>
              <th className="py-2 font-normal">名前</th>
              <th className="py-2 text-right font-normal">勝</th>
              <th className="py-2 text-right font-normal">敗</th>
            </tr>
          </thead>
          <tbody>
            {computeStandings(tournament).map((row, index) => (
              <tr key={row.userId} className="border-b border-rule">
                <td className="numerals py-2 text-lg">{index + 1}</td>
                <td className="py-2 font-medium">{row.name}</td>
                <td className="numerals py-2 text-right text-lg">{row.wins}</td>
                <td className="numerals py-2 text-right text-lg">{row.losses}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <div className="space-y-6">
          {rounds.map(({ roundNo, matches }) => (
            <div key={roundNo}>
              <h3 className="mb-2 font-serif text-lg font-medium">第{roundNo}節</h3>
              <ul className="grid gap-3 sm:grid-cols-2">{matches.map(renderMatch)}</ul>
            </div>
          ))}
        </div>
      </div>
    );
  }

  return (
    <div className="flex gap-8 overflow-x-auto pb-2">
      {rounds.map(({ roundNo, matches }) => (
        <div key={roundNo} className="flex min-w-60 flex-1 flex-col">
          <h3 className="mb-3 font-serif text-xl font-medium">
            {roundNo === rounds.length && matches.length === 1 ? "決勝" : `第${roundNo}回戦`}
          </h3>
          <ul className="flex flex-1 flex-col justify-around gap-4">{matches.map(renderMatch)}</ul>
        </div>
      ))}
    </div>
  );
}

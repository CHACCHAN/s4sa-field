import type { SessionUser, TournamentDetail } from "@s4sa-field/shared";
import { ArrowLeft } from "lucide-react";
import type { ReactNode } from "react";
import { LoginActions } from "../components/LoginActions";
import { Portrait } from "../components/Portrait";
import { Hero, ScenePlate } from "../components/sheet";
import { Button, Section } from "../components/ui";
import { BracketView } from "./BracketView";
import { FORMAT_LABELS, TOURNAMENT_STATUS_LABELS } from "./labels";

/** 1 つの大会。始まるまでは参加者、始まったら対戦表だけを見せる。 */
export function TournamentView({
  tournament,
  user,
  canEnter,
  busy,
  notice,
  onBack,
  onJoin,
  onStart,
  onEnterMatch,
}: {
  tournament: TournamentDetail;
  user: SessionUser | null;
  /** 大会に出られるアカウントか */
  canEnter: boolean;
  busy: boolean;
  notice: ReactNode;
  onBack: () => void;
  onJoin: () => void;
  onStart: () => void;
  onEnterMatch: (tournamentMatchId: string) => void;
}) {
  const { participants, maxParticipants, status } = tournament;
  const isOpen = status === "open";
  const isHost = Boolean(user && tournament.hostUserId === user.id);
  const alreadyJoined = Boolean(user && participants.some((p) => p.userId === user.id));
  const canStart = isHost && isOpen && participants.length >= 2;
  const champion = participants.find((p) => p.finalRank === 1);

  // 自分の出番は、対戦表を探さなくても、いちばん上から入れる
  const mine = tournament.matches.filter(
    (match) => user && (match.playerAId === user.id || match.playerBId === user.id),
  );
  const next =
    mine.find((match) => match.status === "playing") ??
    mine.find((match) => match.status === "ready");

  const guide = !isOpen
    ? null
    : isHost
      ? canStart
        ? "そろったら「大会をはじめる」を押してください。"
        : "2人以上集まると始められます。"
      : alreadyJoined
        ? "主催者が始めるのを待っています。"
        : canEnter
          ? null
          : "参加するにはログインが必要です。";

  return (
    <>
      <Hero
        title={tournament.name}
        lead={
          champion
            ? `優勝 ${champion.displayName}`
            : `${TOURNAMENT_STATUS_LABELS[status]}・${FORMAT_LABELS[tournament.format]}・${participants.length}/${maxParticipants}人`
        }
        art={
          champion ? (
            <Portrait name={champion.displayName} className="aspect-[3/4] lg:aspect-[4/5]" />
          ) : (
            <ScenePlate name="tournament" className="aspect-[3/4] lg:aspect-[4/5]" />
          )
        }
      >
        <div className="flex flex-wrap items-center gap-3">
          {isOpen && canEnter && !alreadyJoined && participants.length < maxParticipants ? (
            <Button variant="primary" size="lg" disabled={busy} onClick={onJoin}>
              参加する
            </Button>
          ) : null}
          {canStart ? (
            <Button variant="primary" size="lg" disabled={busy} onClick={onStart}>
              大会をはじめる
            </Button>
          ) : null}
          {next ? (
            <Button
              variant="primary"
              size="lg"
              disabled={busy}
              onClick={() => onEnterMatch(next.id)}
            >
              {next.status === "playing" ? "自分の試合に入る" : "自分の試合をはじめる"}
            </Button>
          ) : null}
          {isOpen && !canEnter ? <LoginActions returnTo="/tournaments" /> : null}
          <Button size="lg" onClick={onBack}>
            <ArrowLeft className="h-4 w-4" />
            一覧へ戻る
          </Button>
        </div>
        {guide ? <p className="mt-4 text-[15px] text-ink-soft">{guide}</p> : null}
      </Hero>

      {notice}

      {isOpen ? (
        <Section title="参加者">
          <ul className="grid grid-cols-3 gap-4 sm:grid-cols-5 sm:gap-6 lg:grid-cols-8">
            {participants.map((p) => (
              <li key={p.userId} className="min-w-0 text-center">
                <Portrait name={p.displayName} className="aspect-[3/4]" />
                <span className="mt-2.5 block truncate font-serif text-lg">{p.displayName}</span>
              </li>
            ))}
          </ul>
        </Section>
      ) : (
        <Section title="対戦表">
          <BracketView
            tournament={tournament}
            viewerUserId={user?.id ?? null}
            isHost={isHost}
            busy={busy}
            onEnterMatch={onEnterMatch}
          />
        </Section>
      )}
    </>
  );
}

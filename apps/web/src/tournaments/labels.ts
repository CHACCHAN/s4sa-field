import type { TournamentFormat, TournamentSummary } from "@s4sa-field/shared";

export const FORMAT_LABELS: Record<TournamentFormat, string> = {
  single_elimination: "勝ち抜き",
  round_robin: "総当たり",
};

export const TOURNAMENT_STATUS_LABELS: Record<TournamentSummary["status"], string> = {
  open: "参加受付中",
  running: "開催中",
  finished: "終了",
};

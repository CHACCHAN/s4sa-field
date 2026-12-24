import { type ComponentProps, lazy, Suspense } from "react";

/* 対戦画面は大きいので、対戦を始めるときまで読み込まない。先に読んでおくこともできる。 */

export const preloadBattleArena = () => import("./BattleArena");

const Arena = lazy(async () => ({ default: (await preloadBattleArena()).BattleArena }));

export function BattleArena(props: ComponentProps<typeof Arena>) {
  return (
    <Suspense fallback={<div className="min-h-dvh bg-paper" />}>
      <Arena {...props} />
    </Suspense>
  );
}

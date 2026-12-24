import type { StandardCardSource } from "../../catalog";
import { VFX_TEMPLATES } from "../../vfx";
import { gambleGraph, inCategory } from "./graphs";

/** 標準カード: 例外枠。めったに授からず、めったに決まらない、桁ちがいの奇跡。 */
export const EXCEPTIONS: readonly StandardCardSource[] = inCategory("miracle", [
  {
    id: "card_ascension_bow",
    name: "熾天使の弓",
    description: "15%で相手を倒す。外れると光の4ダメージ。",
    element: "light",
    effectGraph: gambleGraph(0.15, { defeat: true }, 4, "light"),
    vfxPreset: VFX_TEMPLATES.exception,
  },
  {
    id: "card_eclipse_nova",
    name: "日蝕ノヴァ",
    description: "18%で火の36ダメージ。外れると火の5ダメージ。",
    element: "fire",
    effectGraph: gambleGraph(0.18, { damage: 36 }, 5, "fire"),
    vfxPreset: VFX_TEMPLATES.exception,
  },
  {
    id: "card_divine_verdict",
    name: "天罰の雷霆",
    description: "20%で相手を倒す。外れると光の3ダメージ。",
    element: "light",
    effectGraph: gambleGraph(0.2, { defeat: true }, 3, "light"),
    vfxPreset: VFX_TEMPLATES.exception,
  },
]);

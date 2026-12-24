import type { CardDefinition } from "../engine/types";
import { type DamageKind, IR_VERSION } from "../ir";
import type { Element } from "../types";
import { VFX_TEMPLATES } from "../vfx";

function weaponGraph(
  id: string,
  element: Element,
  amount: number,
  kind: DamageKind = "flat",
  extra?: {
    statusId?: string;
    statusChance?: number;
    statusTurns?: number;
    selfDamage?: number;
    selfHeal?: number;
  },
) {
  const nodes: CardDefinition["effectGraph"]["nodes"] = [
    { id: "t1", type: "trigger.on_event", params: { event: "action.declared" } },
    { id: "sel", type: "target.select", params: { mode: "selected" } },
    { id: "dmg", type: "action.deal_damage", params: { amount, element, kind } },
    { id: "vfx", type: "vfx.emit", params: { presetRef: "self" } },
  ];
  const edges: CardDefinition["effectGraph"]["edges"] = [
    { from: "t1", fromPort: "flow", to: "dmg", toPort: "flow" },
    { from: "sel", fromPort: "target", to: "dmg", toPort: "target" },
    { from: "dmg", fromPort: "flow", to: "vfx", toPort: "flow" },
  ];

  let lastFlow = "vfx";

  if (extra?.statusId && extra.statusChance !== undefined && extra.statusTurns) {
    nodes.push(
      { id: "ch", type: "cond.chance", params: { probability: extra.statusChance } },
      {
        id: "st",
        type: "status.apply",
        params: { statusId: extra.statusId, turns: extra.statusTurns },
      },
    );
    edges.push(
      { from: lastFlow, fromPort: "flow", to: "ch", toPort: "flow" },
      { from: "ch", fromPort: "true", to: "st", toPort: "flow" },
      { from: "sel", fromPort: "target", to: "st", toPort: "target" },
    );
    lastFlow = "ch";
  }

  if (extra?.selfDamage && extra.selfDamage > 0) {
    nodes.push(
      { id: "selfT", type: "target.select", params: { mode: "self" } },
      {
        id: "sdmg",
        type: "action.deal_damage",
        params: { amount: extra.selfDamage, element, kind: "flat", selfDamage: true },
      },
    );
    edges.push(
      { from: lastFlow, fromPort: "flow", to: "sdmg", toPort: "flow" },
      { from: "selfT", fromPort: "target", to: "sdmg", toPort: "target" },
    );
  }

  if (extra?.selfHeal && extra.selfHeal > 0) {
    nodes.push(
      { id: "selfT", type: "target.select", params: { mode: "self" } },
      { id: "sh", type: "action.heal", params: { amount: extra.selfHeal, kind: "flat" } },
    );
    edges.push(
      { from: lastFlow, fromPort: "flow", to: "sh", toPort: "flow" },
      { from: "selfT", fromPort: "target", to: "sh", toPort: "target" },
    );
  }

  return { irVersion: IR_VERSION, id, nodes, edges };
}

function aoeDamageGraph(id: string, element: Element, amount: number, kind: DamageKind = "flat") {
  return {
    irVersion: IR_VERSION,
    id,
    nodes: [
      {
        id: "t1",
        type: "trigger.on_event" as const,
        params: { event: "action.declared" as const },
      },
      { id: "sel", type: "target.select" as const, params: { mode: "all_enemies" as const } },
      { id: "dmg", type: "action.deal_damage" as const, params: { amount, element, kind } },
      { id: "vfx", type: "vfx.emit" as const, params: { presetRef: "self" } },
    ],
    edges: [
      { from: "t1", fromPort: "flow", to: "dmg", toPort: "flow" },
      { from: "sel", fromPort: "target", to: "dmg", toPort: "target" },
      { from: "dmg", fromPort: "flow", to: "vfx", toPort: "flow" },
    ],
  };
}

function armorGraph(
  id: string,
  opts: {
    amount?: number;
    ratio?: number;
    elements?: Element[];
    reflect?: number;
    negateChance?: number;
  },
) {
  const nodes: CardDefinition["effectGraph"]["nodes"] = [
    { id: "t1", type: "trigger.on_event", params: { event: "defense.resolve" } },
  ];
  const edges: CardDefinition["effectGraph"]["edges"] = [];
  let prev = "t1";

  if (opts.amount !== undefined || opts.ratio !== undefined) {
    nodes.push({
      id: "mit",
      type: "action.mitigate",
      params: {
        ...(opts.amount !== undefined ? { amount: opts.amount } : {}),
        ...(opts.ratio !== undefined ? { ratio: opts.ratio } : {}),
        ...(opts.elements ? { elements: opts.elements } : {}),
      },
    });
    edges.push({ from: prev, fromPort: "flow", to: "mit", toPort: "flow" });
    prev = "mit";
  }

  if (opts.reflect !== undefined) {
    nodes.push({
      id: "ref",
      type: "action.reflect",
      params: {
        ratio: opts.reflect,
        ...(opts.elements ? { elements: opts.elements } : {}),
      },
    });
    edges.push({ from: prev, fromPort: "flow", to: "ref", toPort: "flow" });
    prev = "ref";
  }

  if (opts.negateChance !== undefined) {
    nodes.push({
      id: "neg",
      type: "action.negate",
      params: {
        chance: opts.negateChance,
        ...(opts.elements ? { elements: opts.elements } : {}),
      },
    });
    edges.push({ from: prev, fromPort: "flow", to: "neg", toPort: "flow" });
    prev = "neg";
  }

  nodes.push({ id: "vfx", type: "vfx.emit", params: { presetRef: "self" } });
  edges.push({ from: prev, fromPort: "flow", to: "vfx", toPort: "flow" });

  return { irVersion: IR_VERSION, id, nodes, edges };
}

function selfStatusGraph(id: string, statusId: string, turns: number) {
  return {
    irVersion: IR_VERSION,
    id,
    nodes: [
      {
        id: "t1",
        type: "trigger.on_event" as const,
        params: { event: "action.declared" as const },
      },
      { id: "sel", type: "target.select" as const, params: { mode: "self" as const } },
      { id: "st", type: "status.apply" as const, params: { statusId, turns } },
      { id: "vfx", type: "vfx.emit" as const, params: { presetRef: "self" } },
    ],
    edges: [
      { from: "t1", fromPort: "flow", to: "st", toPort: "flow" },
      { from: "sel", fromPort: "target", to: "st", toPort: "target" },
      { from: "st", fromPort: "flow", to: "vfx", toPort: "flow" },
    ],
  };
}

function enemyStatusGraph(id: string, statusId: string, turns: number) {
  return {
    irVersion: IR_VERSION,
    id,
    nodes: [
      {
        id: "t1",
        type: "trigger.on_event" as const,
        params: { event: "action.declared" as const },
      },
      { id: "sel", type: "target.select" as const, params: { mode: "selected" as const } },
      { id: "st", type: "status.apply" as const, params: { statusId, turns } },
      { id: "vfx", type: "vfx.emit" as const, params: { presetRef: "self" } },
    ],
    edges: [
      { from: "t1", fromPort: "flow", to: "st", toPort: "flow" },
      { from: "sel", fromPort: "target", to: "st", toPort: "target" },
      { from: "st", fromPort: "flow", to: "vfx", toPort: "flow" },
    ],
  };
}

function selfHealGraph(id: string, amount: number) {
  return {
    irVersion: IR_VERSION,
    id,
    nodes: [
      {
        id: "t1",
        type: "trigger.on_event" as const,
        params: { event: "action.declared" as const },
      },
      { id: "sel", type: "target.select" as const, params: { mode: "self" as const } },
      {
        id: "h",
        type: "action.heal" as const,
        params: { amount, kind: "flat" as const },
      },
      { id: "vfx", type: "vfx.emit" as const, params: { presetRef: "self" } },
    ],
    edges: [
      { from: "t1", fromPort: "flow", to: "h", toPort: "flow" },
      { from: "sel", fromPort: "target", to: "h", toPort: "target" },
      { from: "h", fromPort: "flow", to: "vfx", toPort: "flow" },
    ],
  };
}

function instantDefeatExceptionGraph(
  id: string,
  probability: number,
  fallbackDamage: number,
  element: Element,
) {
  return {
    irVersion: IR_VERSION,
    id,
    nodes: [
      {
        id: "t1",
        type: "trigger.on_event" as const,
        params: { event: "action.declared" as const },
      },
      { id: "sel", type: "target.select" as const, params: { mode: "selected" as const } },
      { id: "ch", type: "cond.chance" as const, params: { probability } },
      {
        id: "ko",
        type: "action.instant_defeat" as const,
        params: { bypassDefense: false },
      },
      {
        id: "fb",
        type: "action.deal_damage" as const,
        params: { amount: fallbackDamage, element, kind: "flat" as const },
      },
      { id: "vfx", type: "vfx.emit" as const, params: { presetRef: "self" } },
    ],
    edges: [
      { from: "t1", fromPort: "flow", to: "ch", toPort: "flow" },
      { from: "ch", fromPort: "true", to: "ko", toPort: "flow" },
      { from: "ch", fromPort: "false", to: "fb", toPort: "flow" },
      { from: "sel", fromPort: "target", to: "ko", toPort: "target" },
      { from: "sel", fromPort: "target", to: "fb", toPort: "target" },
      { from: "ko", fromPort: "flow", to: "vfx", toPort: "flow" },
      { from: "fb", fromPort: "flow", to: "vfx", toPort: "flow" },
    ],
  };
}

/**
 * 36 official cards (12 weapons, 8 armors, 8 miracles, 5 items, 3 exception cards).
 * All built on 100% EffectGraphV1 + VfxPresetV1.
 */
export const OFFICIAL_CARDS: readonly CardDefinition[] = [
  // ===================== 12 WEAPONS =====================
  {
    id: "card_iron_sword",
    name: "鉄の剣",
    description: "無属性の6ダメージを与える。",
    category: "weapon",
    element: "none",
    tier: "standard",
    costMp: 0,
    costGold: 0,
    drawWeight: 81,
    targetScope: "single",
    isAttack: true,
    effectGraph: weaponGraph("card_iron_sword", "none", 6),
    vfxPreset: VFX_TEMPLATES.none,
  },
  {
    id: "card_fire_blade",
    name: "紅蓮の刃",
    description: "火属性の10ダメージ。30%で毒（2ターン）を付与。",
    category: "weapon",
    element: "fire",
    tier: "standard",
    costMp: 3,
    costGold: 3,
    drawWeight: 63,
    targetScope: "single",
    isAttack: true,
    effectGraph: weaponGraph("card_fire_blade", "fire", 10, "flat", {
      statusId: "poison",
      statusChance: 0.3,
      statusTurns: 2,
    }),
    vfxPreset: VFX_TEMPLATES.fire,
  },
  {
    id: "card_aqua_lance",
    name: "蒼水の槍",
    description: "水属性の9ダメージ。30%で風邪（2ターン）を付与。",
    category: "weapon",
    element: "water",
    tier: "standard",
    costMp: 3,
    costGold: 2,
    drawWeight: 65,
    targetScope: "single",
    isAttack: true,
    effectGraph: weaponGraph("card_aqua_lance", "water", 9, "flat", {
      statusId: "cold",
      statusChance: 0.3,
      statusTurns: 2,
    }),
    vfxPreset: VFX_TEMPLATES.water,
  },
  {
    id: "card_gale_whip",
    name: "翠風の鞭",
    description: "木属性の8ダメージ。35%で霧（2ターン）を付与。",
    category: "weapon",
    element: "wood",
    tier: "standard",
    costMp: 2,
    costGold: 2,
    drawWeight: 68,
    targetScope: "single",
    isAttack: true,
    effectGraph: weaponGraph("card_gale_whip", "wood", 8, "flat", {
      statusId: "fog",
      statusChance: 0.35,
      statusTurns: 2,
    }),
    vfxPreset: VFX_TEMPLATES.wood,
  },
  {
    id: "card_terra_hammer",
    name: "大地の槌",
    description: "土属性の13ダメージを与える。",
    category: "weapon",
    element: "earth",
    tier: "standard",
    costMp: 4,
    costGold: 3,
    drawWeight: 58,
    targetScope: "single",
    isAttack: true,
    effectGraph: weaponGraph("card_terra_hammer", "earth", 13),
    vfxPreset: VFX_TEMPLATES.earth,
  },
  {
    id: "card_holy_rapier",
    name: "聖光のレイピア",
    description: "防御を貫通する光属性の9ダメージ。",
    category: "weapon",
    element: "light",
    tier: "standard",
    costMp: 4,
    costGold: 3,
    drawWeight: 60,
    targetScope: "single",
    isAttack: true,
    effectGraph: weaponGraph("card_holy_rapier", "light", 9, "pierce"),
    vfxPreset: VFX_TEMPLATES.light,
  },
  {
    id: "card_shadow_dagger",
    name: "闇影の短剣",
    description: "闇属性の8ダメージ。30%で閃光（1ターン）を付与。",
    category: "weapon",
    element: "dark",
    tier: "standard",
    costMp: 2,
    costGold: 2,
    drawWeight: 71,
    targetScope: "single",
    isAttack: true,
    effectGraph: weaponGraph("card_shadow_dagger", "dark", 8, "flat", {
      statusId: "flash",
      statusChance: 0.3,
      statusTurns: 1,
    }),
    vfxPreset: VFX_TEMPLATES.dark,
  },
  {
    id: "card_cursed_axe",
    name: "呪いの戦斧",
    description: "闇属性の16ダメージ。反動で自身に4ダメージ。",
    category: "weapon",
    element: "dark",
    tier: "standard",
    costMp: 4,
    costGold: 3,
    drawWeight: 59,
    targetScope: "single",
    isAttack: true,
    effectGraph: weaponGraph("card_cursed_axe", "dark", 16, "flat", { selfDamage: 4 }),
    vfxPreset: VFX_TEMPLATES.dark,
  },
  {
    id: "card_frost_bow",
    name: "氷結の弓",
    description: "防御を貫通する水属性の7ダメージ。",
    category: "weapon",
    element: "water",
    tier: "standard",
    costMp: 3,
    costGold: 1,
    drawWeight: 69,
    targetScope: "single",
    isAttack: true,
    effectGraph: weaponGraph("card_frost_bow", "water", 7, "pierce"),
    vfxPreset: VFX_TEMPLATES.water,
  },
  {
    id: "card_blaze_spear",
    name: "炎熱の槍",
    description: "火属性の14ダメージ。反動で自身に2ダメージ。",
    category: "weapon",
    element: "fire",
    tier: "standard",
    costMp: 4,
    costGold: 3,
    drawWeight: 60,
    targetScope: "single",
    isAttack: true,
    effectGraph: weaponGraph("card_blaze_spear", "fire", 14, "flat", { selfDamage: 2 }),
    vfxPreset: VFX_TEMPLATES.fire,
  },
  {
    id: "card_wood_staff",
    name: "樹精の杖",
    description: "木属性の6ダメージを与え、自身のHPを4回復。",
    category: "weapon",
    element: "wood",
    tier: "standard",
    costMp: 3,
    costGold: 2,
    drawWeight: 69,
    targetScope: "single",
    isAttack: true,
    effectGraph: weaponGraph("card_wood_staff", "wood", 6, "flat", { selfHeal: 4 }),
    vfxPreset: VFX_TEMPLATES.wood,
  },
  {
    id: "card_dawn_halberd",
    name: "黎明のハルバード",
    description: "光属性の15ダメージを与える。",
    category: "weapon",
    element: "light",
    tier: "standard",
    costMp: 5,
    costGold: 4,
    drawWeight: 52,
    targetScope: "single",
    isAttack: true,
    effectGraph: weaponGraph("card_dawn_halberd", "light", 15),
    vfxPreset: VFX_TEMPLATES.light,
  },

  // ===================== 8 ARMORS =====================
  {
    id: "card_wooden_shield",
    name: "木の盾",
    description: "ダメージを5軽減する。",
    category: "armor",
    element: "wood",
    tier: "standard",
    costMp: 0,
    costGold: 0,
    drawWeight: 90,
    targetScope: "self",
    isDefense: true,
    effectGraph: armorGraph("card_wooden_shield", { amount: 5 }),
    vfxPreset: VFX_TEMPLATES.shield,
  },
  {
    id: "card_iron_armor",
    name: "鉄の鎧",
    description: "ダメージを8軽減する。",
    category: "armor",
    element: "none",
    tier: "standard",
    costMp: 0,
    costGold: 2,
    drawWeight: 85,
    targetScope: "self",
    isDefense: true,
    effectGraph: armorGraph("card_iron_armor", { amount: 8 }),
    vfxPreset: VFX_TEMPLATES.shield,
  },
  {
    id: "card_fire_ward",
    name: "水紋の護り",
    description: "火・水属性ダメージを6軽減＋50%カット。",
    category: "armor",
    element: "water",
    tier: "standard",
    costMp: 2,
    costGold: 2,
    drawWeight: 73,
    targetScope: "self",
    isDefense: true,
    effectGraph: armorGraph("card_fire_ward", {
      amount: 6,
      ratio: 0.5,
      elements: ["fire", "water"],
    }),
    vfxPreset: VFX_TEMPLATES.water,
  },
  {
    id: "card_earth_aegis",
    name: "岩盤の盾",
    description: "受けるダメージを50%軽減する。",
    category: "armor",
    element: "earth",
    tier: "standard",
    costMp: 2,
    costGold: 3,
    drawWeight: 69,
    targetScope: "self",
    isDefense: true,
    effectGraph: armorGraph("card_earth_aegis", { ratio: 0.5 }),
    vfxPreset: VFX_TEMPLATES.earth,
  },
  {
    id: "card_light_barrier",
    name: "光の結界",
    description: "ダメージを4軽減＋30%カット。",
    category: "armor",
    element: "light",
    tier: "standard",
    costMp: 2,
    costGold: 2,
    drawWeight: 69,
    targetScope: "self",
    isDefense: true,
    effectGraph: armorGraph("card_light_barrier", { amount: 4, ratio: 0.3 }),
    vfxPreset: VFX_TEMPLATES.light,
  },
  {
    id: "card_mirror_cloak",
    name: "鏡の羽衣",
    description: "攻撃をそのまま攻撃者へ反射する。",
    category: "armor",
    element: "none",
    tier: "standard",
    costMp: 4,
    costGold: 2,
    drawWeight: 81,
    targetScope: "self",
    isDefense: true,
    effectGraph: armorGraph("card_mirror_cloak", { reflect: 1 }),
    vfxPreset: VFX_TEMPLATES.shield,
  },
  {
    id: "card_deflect_buckler",
    name: "弾きの円盾",
    description: "攻撃を完全に弾いて無効化する。",
    category: "armor",
    element: "light",
    tier: "standard",
    costMp: 3,
    costGold: 2,
    drawWeight: 84,
    targetScope: "self",
    isDefense: true,
    effectGraph: armorGraph("card_deflect_buckler", { negateChance: 1 }),
    vfxPreset: VFX_TEMPLATES.shield,
  },
  {
    id: "card_shadow_veil",
    name: "闇の帳",
    description: "70%で弾く。外れても4ダメージ軽減。",
    category: "armor",
    element: "dark",
    tier: "standard",
    costMp: 2,
    costGold: 1,
    drawWeight: 81,
    targetScope: "self",
    isDefense: true,
    effectGraph: armorGraph("card_shadow_veil", { amount: 4, negateChance: 0.7 }),
    vfxPreset: VFX_TEMPLATES.dark,
  },

  // ===================== 8 MIRACLES =====================
  {
    id: "card_flare_storm",
    name: "フレアストーム",
    description: "敵全員に火属性の7ダメージ（隠密貫通）。",
    category: "miracle",
    element: "fire",
    tier: "standard",
    costMp: 5,
    costGold: 2,
    drawWeight: 60,
    targetScope: "aoe",
    isAttack: true,
    effectGraph: aoeDamageGraph("card_flare_storm", "fire", 7),
    vfxPreset: VFX_TEMPLATES.fire,
  },
  {
    id: "card_tidal_wave",
    name: "タイダルウェーブ",
    description: "敵全員に水属性の6ダメージ（隠密貫通）。",
    category: "miracle",
    element: "water",
    tier: "standard",
    costMp: 4,
    costGold: 2,
    drawWeight: 65,
    targetScope: "aoe",
    isAttack: true,
    effectGraph: aoeDamageGraph("card_tidal_wave", "water", 6),
    vfxPreset: VFX_TEMPLATES.water,
  },
  {
    id: "card_healing_rain",
    name: "癒しの雨",
    description: "自身のHPを14回復する。",
    category: "miracle",
    element: "wood",
    tier: "standard",
    costMp: 4,
    costGold: 2,
    drawWeight: 60,
    targetScope: "self",
    effectGraph: selfHealGraph("card_healing_rain", 14),
    vfxPreset: VFX_TEMPLATES.heal,
  },
  {
    id: "card_taunt_banner",
    name: "挑発の旗印",
    description: "2ターンの間、単体攻撃をすべて自身へ引き寄せる。",
    category: "miracle",
    element: "earth",
    tier: "standard",
    costMp: 2,
    costGold: 1,
    drawWeight: 81,
    targetScope: "self",
    effectGraph: selfStatusGraph("card_taunt_banner", "taunt_redirect", 2),
    vfxPreset: VFX_TEMPLATES.taunt,
  },
  {
    id: "card_stealth_mist",
    name: "隠密の煙幕",
    description: "2ターンの間、単体攻撃の対象にならない。",
    category: "miracle",
    element: "dark",
    tier: "standard",
    costMp: 2,
    costGold: 2,
    drawWeight: 81,
    targetScope: "self",
    effectGraph: selfStatusGraph("card_stealth_mist", "stealth_untargetable", 2),
    vfxPreset: VFX_TEMPLATES.stealth,
  },
  {
    id: "card_soul_link",
    name: "生命の共有",
    description: "2ターンの間、受けるダメージを生存者全員で分散する。",
    category: "miracle",
    element: "light",
    tier: "standard",
    costMp: 2,
    costGold: 2,
    drawWeight: 81,
    targetScope: "self",
    effectGraph: selfStatusGraph("card_soul_link", "damage_split", 2),
    vfxPreset: VFX_TEMPLATES.split,
  },
  {
    id: "card_hell_curse",
    name: "地獄病の呪い",
    description: "対象に地獄病（2ターン）を付与。回復をダメージに反転する。",
    category: "miracle",
    element: "dark",
    tier: "standard",
    costMp: 4,
    costGold: 2,
    drawWeight: 71,
    targetScope: "single",
    effectGraph: enemyStatusGraph("card_hell_curse", "hell_disease", 2),
    vfxPreset: VFX_TEMPLATES.status,
  },
  {
    id: "card_solar_burst",
    name: "ソーラーバースト",
    description: "防御を貫通する光属性の12ダメージ。",
    category: "miracle",
    element: "light",
    tier: "standard",
    costMp: 7,
    costGold: 4,
    drawWeight: 46,
    targetScope: "single",
    isAttack: true,
    effectGraph: weaponGraph("card_solar_burst", "light", 12, "pierce"),
    vfxPreset: VFX_TEMPLATES.light,
  },

  // ===================== 5 ITEMS =====================
  {
    id: "card_potion",
    name: "回復薬",
    description: "自身のHPを10回復する。",
    category: "item",
    element: "none",
    tier: "standard",
    costMp: 0,
    costGold: 3,
    drawWeight: 71,
    targetScope: "self",
    effectGraph: selfHealGraph("card_potion", 10),
    vfxPreset: VFX_TEMPLATES.heal,
  },
  {
    id: "card_ether",
    name: "魔力水",
    description: "自身のMPを8回復する。",
    category: "item",
    element: "water",
    tier: "standard",
    costMp: 0,
    costGold: 4,
    drawWeight: 80,
    targetScope: "self",
    effectGraph: {
      irVersion: IR_VERSION,
      id: "card_ether",
      nodes: [
        { id: "t1", type: "trigger.on_event", params: { event: "action.declared" } },
        { id: "sel", type: "target.select", params: { mode: "self" } },
        { id: "res", type: "action.resource", params: { resource: "mp", amount: 8 } },
        { id: "vfx", type: "vfx.emit", params: { presetRef: "self" } },
      ],
      edges: [
        { from: "t1", fromPort: "flow", to: "res", toPort: "flow" },
        { from: "sel", fromPort: "target", to: "res", toPort: "target" },
        { from: "res", fromPort: "flow", to: "vfx", toPort: "flow" },
      ],
    },
    vfxPreset: VFX_TEMPLATES.water,
  },
  {
    id: "card_gold_bag",
    name: "金貨袋",
    description: "所持金を¥12増やす。",
    category: "item",
    element: "earth",
    tier: "standard",
    costMp: 2,
    costGold: 0,
    drawWeight: 85,
    targetScope: "self",
    effectGraph: {
      irVersion: IR_VERSION,
      id: "card_gold_bag",
      nodes: [
        { id: "t1", type: "trigger.on_event", params: { event: "action.declared" } },
        { id: "sel", type: "target.select", params: { mode: "self" } },
        { id: "res", type: "action.resource", params: { resource: "gold", amount: 12 } },
        { id: "vfx", type: "vfx.emit", params: { presetRef: "self" } },
      ],
      edges: [
        { from: "t1", fromPort: "flow", to: "res", toPort: "flow" },
        { from: "sel", fromPort: "target", to: "res", toPort: "target" },
        { from: "res", fromPort: "flow", to: "vfx", toPort: "flow" },
      ],
    },
    vfxPreset: VFX_TEMPLATES.earth,
  },
  {
    id: "card_scout_scroll",
    name: "偵察の巻物",
    description: "カードを2枚引く。",
    category: "item",
    element: "wood",
    tier: "standard",
    costMp: 1,
    costGold: 2,
    drawWeight: 84,
    targetScope: "self",
    effectGraph: {
      irVersion: IR_VERSION,
      id: "card_scout_scroll",
      nodes: [
        { id: "t1", type: "trigger.on_event", params: { event: "action.declared" } },
        { id: "sel", type: "target.select", params: { mode: "self" } },
        { id: "dr", type: "action.draw", params: { count: 2 } },
        { id: "vfx", type: "vfx.emit", params: { presetRef: "self" } },
      ],
      edges: [
        { from: "t1", fromPort: "flow", to: "dr", toPort: "flow" },
        { from: "sel", fromPort: "target", to: "dr", toPort: "target" },
        { from: "dr", fromPort: "flow", to: "vfx", toPort: "flow" },
      ],
    },
    vfxPreset: VFX_TEMPLATES.wood,
  },
  {
    id: "card_panacea",
    name: "万能薬",
    description: "自身の不利な状態異常をすべて解除し、HPを5回復。",
    category: "item",
    element: "light",
    tier: "standard",
    costMp: 1,
    costGold: 3,
    drawWeight: 73,
    targetScope: "self",
    effectGraph: {
      irVersion: IR_VERSION,
      id: "card_panacea",
      nodes: [
        { id: "t1", type: "trigger.on_event", params: { event: "action.declared" } },
        { id: "sel", type: "target.select", params: { mode: "self" } },
        {
          id: "rm",
          type: "status.remove",
          params: { statusId: "poison", mode: "all_negative" },
        },
        { id: "h", type: "action.heal", params: { amount: 5, kind: "flat" } },
        { id: "vfx", type: "vfx.emit", params: { presetRef: "self" } },
      ],
      edges: [
        { from: "t1", fromPort: "flow", to: "rm", toPort: "flow" },
        { from: "sel", fromPort: "target", to: "rm", toPort: "target" },
        { from: "rm", fromPort: "flow", to: "h", toPort: "flow" },
        { from: "sel", fromPort: "target", to: "h", toPort: "target" },
        { from: "h", fromPort: "flow", to: "vfx", toPort: "flow" },
      ],
    },
    vfxPreset: VFX_TEMPLATES.heal,
  },

  // ===================== 3 EXCEPTION CARDS =====================
  {
    id: "card_ascension_bow",
    name: "昇天弓",
    description: "【例外枠】15%で即死付与。外れた場合は光属性4ダメージ。",
    category: "miracle",
    element: "light",
    tier: "exception",
    costMp: 8,
    costGold: 6,
    drawWeight: 6,
    targetScope: "single",
    isAttack: true,
    effectGraph: instantDefeatExceptionGraph("card_ascension_bow", 0.15, 4, "light"),
    vfxPreset: VFX_TEMPLATES.exception,
  },
  {
    id: "card_eclipse_nova",
    name: "日蝕ノヴァ",
    description: "【例外枠】18%で闇属性36ダメージ（上限超過）。外れた場合は5ダメージ。",
    category: "miracle",
    element: "dark",
    tier: "exception",
    costMp: 8,
    costGold: 5,
    drawWeight: 8,
    targetScope: "single",
    isAttack: true,
    effectGraph: {
      irVersion: IR_VERSION,
      id: "card_eclipse_nova",
      nodes: [
        { id: "t1", type: "trigger.on_event", params: { event: "action.declared" } },
        { id: "sel", type: "target.select", params: { mode: "selected" } },
        { id: "ch", type: "cond.chance", params: { probability: 0.18 } },
        {
          id: "big",
          type: "action.deal_damage",
          params: { amount: 36, element: "dark", kind: "flat" },
        },
        {
          id: "fb",
          type: "action.deal_damage",
          params: { amount: 5, element: "dark", kind: "flat" },
        },
        { id: "vfx", type: "vfx.emit", params: { presetRef: "self" } },
      ],
      edges: [
        { from: "t1", fromPort: "flow", to: "ch", toPort: "flow" },
        { from: "ch", fromPort: "true", to: "big", toPort: "flow" },
        { from: "ch", fromPort: "false", to: "fb", toPort: "flow" },
        { from: "sel", fromPort: "target", to: "big", toPort: "target" },
        { from: "sel", fromPort: "target", to: "fb", toPort: "target" },
        { from: "big", fromPort: "flow", to: "vfx", toPort: "flow" },
        { from: "fb", fromPort: "flow", to: "vfx", toPort: "flow" },
      ],
    },
    vfxPreset: VFX_TEMPLATES.exception,
  },
  {
    id: "card_divine_verdict",
    name: "神罰の宣告",
    description: "【例外枠】15%で即死付与。外れた場合は光属性6ダメージ。",
    category: "miracle",
    element: "light",
    tier: "exception",
    costMp: 9,
    costGold: 6,
    drawWeight: 5,
    targetScope: "single",
    isAttack: true,
    effectGraph: instantDefeatExceptionGraph("card_divine_verdict", 0.15, 6, "light"),
    vfxPreset: VFX_TEMPLATES.exception,
  },
] as const;

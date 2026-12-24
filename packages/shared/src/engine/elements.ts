import type { Element } from "../types";

export const ELEMENT_ADVANTAGE_MULTIPLIER = 1.25;
export const ELEMENT_DISADVANTAGE_MULTIPLIER = 0.8;
export const LIGHT_DARK_MULTIPLIER = 1.3;
export const NEUTRAL_MULTIPLIER = 1.0;

/**
 * 7-element advantage matrix per docs/02 Sec 1.2:
 * - fire > wood > earth > water > fire (x1.25 / x0.8)
 * - light <-> dark (mutual x1.3)
 * - none or matching elements (x1.0)
 */
const CYCLE_STRONG_AGAINST: Partial<Record<Element, Element>> = {
  fire: "wood",
  wood: "earth",
  earth: "water",
  water: "fire",
};

/**
 * Computes elemental damage multiplier for an attack element against a defender/defense element.
 */
export function getElementMultiplier(attackElement: Element, targetElement: Element): number {
  if (attackElement === "none" || targetElement === "none") {
    return NEUTRAL_MULTIPLIER;
  }
  if (
    (attackElement === "light" && targetElement === "dark") ||
    (attackElement === "dark" && targetElement === "light")
  ) {
    return LIGHT_DARK_MULTIPLIER;
  }
  if (CYCLE_STRONG_AGAINST[attackElement] === targetElement) {
    return ELEMENT_ADVANTAGE_MULTIPLIER;
  }
  if (CYCLE_STRONG_AGAINST[targetElement] === attackElement) {
    return ELEMENT_DISADVANTAGE_MULTIPLIER;
  }
  return NEUTRAL_MULTIPLIER;
}

/**
 * Computes whether a defense element effectively counters/resists an attack element.
 */
export function doesDefenseCounter(attackElement: Element, defenseElement: Element): boolean {
  if (defenseElement === "none" || attackElement === "none") {
    return false;
  }
  if (defenseElement === attackElement) {
    return true;
  }
  if (CYCLE_STRONG_AGAINST[defenseElement] === attackElement) {
    return true;
  }
  if (
    (attackElement === "light" && defenseElement === "dark") ||
    (attackElement === "dark" && defenseElement === "light")
  ) {
    return true;
  }
  return false;
}

export const ELEMENT_LABELS_JA: Record<Element, string> = {
  none: "無",
  fire: "火",
  water: "水",
  wood: "木",
  earth: "土",
  light: "光",
  dark: "闇",
};

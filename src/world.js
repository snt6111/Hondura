// Núcleo de la simulación: mapa, habitantes, objetos, recetas, estructuras y el paso del tiempo.
// No sabe nada de HTTP ni de IA: solo reglas del mundo.

import fs from "node:fs";
import crypto from "node:crypto";
import { makeSpecies, extraLoot, COVER_IDS } from "./creatures.js";
import { TAME_FOOD, PEN_RANGE, MAX_PEN, BEAST_RENOWN, tameChance, trophyOf } from "./animals.js";
import { SEASON_TEMP, UNDERGROUND_TEMP, HEAT, COLD, HOT, DISEASES, IMMUNE_TICKS, CHANCE, tempWord, diseaseFactor, sickView } from "./health.js";
import { MOOD_START, GOOD_FOOD, DEMANDS, moodWord, moodFactor, feel, moodTarget } from "./mood.js";
import { EVENT_CHANCE, COLD_SNAP_DAYS, COLD_SNAP_DROP, REQUEST_EVERY, REQUEST_DAYS, REQUEST_HONOR, REQUESTS, howWell, pickEvent, makePrehistory, ruinLore } from "./director.js";
import { AI_WAIT_TICKS, MAX_QUEUE, CHRONICLE_EVERY_MS, SUMMARY_EVERY_MS, MAX_WORLD_CHRONICLE, MAX_MASTERWORKS, LEADER_EVERY_MS, ENVOY_COOLDOWN_DAYS, CRISIS_TICKS, CRISIS_REACTIONS, checkAnswer, ruleMasterworkName, clean } from "./narrator.js";
import { makeCivs, kindOf, relationWord, lotValue, priceFactor, buyValue, tributeOf, warriorSpecies, CARAVAN_DAYS, TRIBUTE_DAYS, TRADE_GOOD, RAIDERS } from "./civs.js";
import { QUALITY, QUALITY_DMG, QUALITY_ARMOR, QUALITY_VALUE, rollQuality, valueOf } from "./materials.js";
import { Grid, CHUNK, noiseHash, GEN_VERSION } from "./terrain.js";
import { REGION_NAMES, fertility, PASTURE, PASTURE_MIN, WELL_SOURCES, WELL_RANGE, DIRTY_WATER_FEVER, regionEffect, MAGMA_STATIONS, MAGMA_RANGE, MAGMA_HEAT, MAGMA_BURN, RELIC_EFFECTS, relicKind, relicBonus, TOOLS_KIT_WORK, WINDOW_SIGHT, RUIN_SALVAGE, GROUND_NOTES } from "./terreno.js";
import { marketAct, marketView, wearTool, wornTools } from "./market.js";
import { WEAPONS, ARMORS, SHIELDS, HELMETS, FAMILIES, BLOCK_PER_LEVEL, MAX_BLOCK, weaponOf, shieldOf, armorValue, familyOf, edge, weaponHint, describeEquipment } from "./combat.js";
import { woundFromHit, describeWound, workFactor, combatPenalty, limps, sightPenalty, tiresFaster, worstWound, supplyFor, SCARS, KINDS, MAX_WOUNDS, BLEED_PER_TICK, HEAL_TICKS, INFECTION_CHANCE, TREAT_TICKS } from "./wounds.js";
import { CROPS, WILD_SEEDS, SEASONS, seasonOf, rotInventory } from "./farming.js";
import { howToGet } from "./objetos.js";
import { SKILLS, LEVELS, XP_FOR, SPEED_PER_LEVEL, TEACH_MIN_LEVEL, RUST_AFTER_DAYS, RUST_PER_DAY, TALENT, skillOfTask, levelOf, skillLevel, skillsView, bestSkill, describeSkill } from "./skills.js";
import { CUARTOS, PLANOS, ETAPAS, MIEMBROS_MAX, MURALLA_R, MAX_OBRAS, REINTENTO, PIEZAS_POR_VIAJE, roomAt, roomEffect, roomsOf, bedsIndoors, cellsOf, missingOf, reservada, placePlan, neededPlan, wallDone, paredesDe, piesDe } from "./cuartos.js";
import { parteTerritorio } from "./territorio.js";
import { HOME_STEPS, HOME_HONOR, FOUND_MERITS, JOIN_MERITS, HOME_FOOD, HOME_BED_ENERGY, HOME_SLEEP_MOOD, NO_HOME, FOUND_KING_TEXT } from "./hogar.js";
import { MERIT_PER_JOB, MERIT_PER_GOAL, TRAIN_COOLDOWN_DAYS, RANKS, trainCost, trainGain, estimaOf, rankOf, titleOf, baseOf, progressOf, currentGoal, isLastOfChain } from "./merits.js";
import { acercar, trato, puedeCharlar, companiaDe, charlaTerminada, fiestaPara, faltaFiesta, empezarFiesta, sociedadStep, sociedadDay, sociedadView, idealDa, ponerIdeal, padresPosibles, LUGAR_HIJOS, lealtad, lazosDe, IDEALES, IDEAL_CADA, CHARLA_CADA, CHARLA_TICKS } from "./sociedad.js"; // trato, charlas, fiestas, entierros e ideal
import { reservaArmas, mejoraArmas, puedeSalir, salir, ejercitoStep, ejercitoView, campamentosDay, armado, PRACTICA_CADA, PRACTICA_TICKS, PRACTICA_XP, PRACTICA_HAMBRE } from "./ejercito.js"; // armas, defensa en grupo y expediciones
import { FORMAS, puedeCrear, terminarObra, encargoDe, verArte, arteCerca, arteStep, arteView, tituloDe, cancionViaja, artePublico } from "./arte.js"; // obras sobre lo que pasó
import { needsNear } from "./necesidades.js"; // cada estructura dice qué necesidad cubre (serves) y el mundo arma la más cercana

// El mundo grande: cada piso mide 256×256 casillas y se arma solo a partir de la semilla, por zonas de 32×32
// que recién se crean cuando alguien llega (ver terrain.js).
export const W = 256;
export const H = 256; // alto de cada piso
// Pisos de profundidad: se apilan en la misma grilla, uno debajo del otro, separados por roca maciza.
// El piso 0 (superficie) va de y=0 a 255; el piso -1 de y=288 a 543; el -2 de 576 a 831; el -3 de 864 a 1119.
export const STRIDE = 288;
export const DEPTHS = 3;
// Pisos de altura: la montaña por encima de la superficie. En la grilla van después de los hondos (piso 4 =
// ladera, piso 5 = cumbre), así el piso 0 sigue siendo la superficie y nada de lo de abajo se corre.
export const HIGHS = 2;
export const FLOORS = DEPTHS + 1 + HIGHS;
export const TOTAL_H = STRIDE * (FLOORS - 1) + H;
export const levelOfY = y => Math.floor(y / STRIDE);
export const isHigh = lvl => lvl > DEPTHS;
export const depthOfY = y => { const l = levelOfY(y); return isHigh(l) ? 0 : l; }; // qué tan hondo (las alturas cuentan como 0)
export const DEPTH_NAMES = ["superficie", "galerías", "cavernas hondas", "raíces de la montaña", "ladera", "cumbre"];
export const floorName = lvl => !lvl ? "superficie" : isHigh(lvl) ? `${DEPTH_NAMES[lvl]} de la montaña, sobre la superficie (+${lvl - DEPTHS})` : `piso -${lvl} (${DEPTH_NAMES[lvl]})`;
// A qué fila lleva una escalera: hacia arriba la superficie sube a la ladera y la ladera a la cumbre;
// hacia abajo, al revés, y bajo tierra cada piso baja al siguiente. null = no hay más para ese lado.
export function stairTarget(y, up) {
  const lvl = levelOfY(y), ly = y % STRIDE;
  const to = up ? (lvl === 0 ? DEPTHS + 1 : isHigh(lvl) ? (lvl < DEPTHS + HIGHS ? lvl + 1 : null) : lvl - 1)
    : (lvl === DEPTHS + 1 ? 0 : isHigh(lvl) ? lvl - 1 : lvl < DEPTHS ? lvl + 1 : null);
  return to == null ? null : to * STRIDE + ly;
}
export const TICKS_PER_DAY = 144; // 1 tick = 10 minutos de juego

// Terreno. "passable" = se puede caminar encima.
export const TILES = {
  grass: { ch: ".", passable: true },
  sand: { ch: ":", passable: true },
  dirt: { ch: "_", passable: true },
  tunnel: { ch: "o", passable: true },
  cave: { ch: "o", passable: true },
  tree: { ch: "T", passable: false, yields: "wood" },
  rock: { ch: "^", passable: false, yields: "stone" },
  ore: { ch: "*", passable: false, yields: "ore" },
  bedrock: { ch: " ", passable: false },
  copper_ore: { ch: "%", passable: false, yields: "copper_ore" },
  tin_ore: { ch: "&", passable: false, yields: "tin_ore" },
  flax: { ch: "y", passable: true, yields: "fiber" },
  water: { ch: "~", passable: false, yields: "water" },
  bush: { ch: "b", passable: true, yields: "berries" },
  bush_empty: { ch: ",", passable: true },
  // recursos del mundo grande
  coal_seam: { ch: "c", passable: false, yields: "coal" },
  silver_ore: { ch: "s", passable: false, yields: "silver_ore" },
  gem_vein: { ch: "g", passable: false, yields: "rough_gem" },
  mushroom_patch: { ch: "h", passable: true, yields: "mushroom" },
  salt_flat: { ch: "a", passable: true, yields: "salt" },
  // del generador nuevo (por altura y humedad): cada una tiene su para qué (ver terreno.js)
  loam: { ch: ";", passable: true },
  gravel: { ch: "'", passable: true, yields: "stone" },
  marsh: { ch: "w", passable: true, yields: "peat" },
  puddle: { ch: "q", passable: true, yields: "dirty_water" },
  wet_rock: { ch: "r", passable: false, yields: "stone" },
  magma: { ch: "!", passable: false },
  fungus_tree: { ch: "j", passable: false, yields: "wood" },
  // zonas altas
  sky: { ch: "-", passable: false },
  alpine_grass: { ch: "u", passable: true },
  herb: { ch: "e", passable: true, yields: "herb" },
  snow: { ch: "n", passable: true, yields: "water" },
};

export const RESOURCES = {
  wood: { tile: "tree", ticks: 4, toolBonus: "axe" },
  stone: { tile: "rock", ticks: 6, toolBonus: "pickaxe" },
  ore: { tile: "ore", ticks: 8, needs: "pickaxe", dig: true },
  copper_ore: { tile: "copper_ore", ticks: 7, needs: "pickaxe", dig: true },
  tin_ore: { tile: "tin_ore", ticks: 7, needs: "pickaxe", dig: true },
  berries: { tile: "bush", ticks: 2 },
  water: { tile: "water", ticks: 2 },
  clay: { tile: "sand", ticks: 3, regrow: { to: "dirt", back: "sand", after: 300 } },
  sand: { tile: "sand", ticks: 2, regrow: { to: "dirt", back: "sand", after: 300 } },
  fiber: { tile: "flax", ticks: 2, regrow: { to: "grass", back: "flax", after: 200 } },
  coal: { tile: "coal_seam", ticks: 6, needs: "pickaxe", dig: true },
  silver_ore: { tile: "silver_ore", ticks: 9, needs: "pickaxe", dig: true },
  rough_gem: { tile: "gem_vein", ticks: 10, needs: "pickaxe", dig: true },
  mushroom: { tile: "mushroom_patch", ticks: 2, regrow: { to: "cave", back: "mushroom_patch", after: 250 } },
  salt: { tile: "salt_flat", ticks: 3, regrow: { to: "sand", back: "salt_flat", after: 400 } },
  herb: { tile: "herb", ticks: 2, regrow: { to: "alpine_grass", back: "herb", after: 300 } },
  dirty_water: { tile: "puddle", ticks: 2, extra: { marsh: null } },
  fish: { tile: "water", ticks: 6, toolBonus: "spear" },
  peat: { tile: "marsh", ticks: 3, regrow: { to: "dirt", back: "marsh", after: 500 } },
};
RESOURCES.wood.extra = { fungus_tree: { to: "cave", after: 500 } }; // leña bajo tierra: el árbol de hongos vuelve a crecer
// Otras casillas que también dan ese recurso, y en qué quedan después (vuelven a ser lo que eran a los "after" ticks).
RESOURCES.water.extra = { snow: null }; // la nieve se derrite en la mano: agua limpia, y la nieve queda
// de dónde sale un recurso: la casilla principal primero y después las demás
export const sourceTiles = res => [res.tile, ...Object.keys(res.extra || {})];
RESOURCES.stone.dig = true;
// piedra suelta del pedregal, sin pico: una casa lejos de la roca levanta igual sus muros. Queda tierra, y tarda en volver a asomar.
RESOURCES.stone.extra = { gravel: { to: "dirt", after: 600 } };
export const DIGGABLE = { rock: "stone", wet_rock: "stone", ore: "ore", copper_ore: "copper_ore", tin_ore: "tin_ore", coal_seam: "coal", silver_ore: "silver_ore", gem_vein: "rough_gem" };

// Comida: cuánto baja el hambre.
export const FOOD = { fish: 20, dirty_water: 5, berries: 15, meal: 45, water: 5, meat: 20, stew: 60, tuber: 25, mushroom: 20, smoked_meat: 18, brew: 10, salted_meat: 18, milk: 10, egg: 15, cheese: 40 };
export { CROPS, SEASONS };

// Recetas de fabricación. "station" = estructura que hay que tener a 2 casillas o menos.
export const RECIPES = {
  axe: { in: { wood: 2, stone: 1 }, out: { axe: 1 }, ticks: 3 },
  pickaxe: { in: { wood: 2, stone: 2 }, out: { pickaxe: 1 }, ticks: 4 },
  plank: { in: { wood: 1 }, out: { plank: 2 }, ticks: 2 },
  meal: { in: { berries: 2, water: 1 }, out: { meal: 1 }, ticks: 3, station: "campfire" },
  ingot: { in: { ore: 2, charcoal: 1 }, out: { ingot: 1 }, ticks: 6, station: "forge" },
  charcoal: { in: { wood: 2 }, out: { charcoal: 1 }, ticks: 3, station: "kiln" },
  bronze: { in: { copper_ore: 2, tin_ore: 1, charcoal: 1 }, out: { bronze: 2 }, ticks: 6, station: "smelter" },
  steel: { in: { ingot: 2, charcoal: 2 }, out: { steel: 1 }, ticks: 8, station: "smelter" },
  brick: { in: { clay: 2, charcoal: 1 }, out: { brick: 4 }, ticks: 4, station: "kiln" },
  jar: { in: { clay: 1 }, out: { jar: 1 }, ticks: 3, station: "kiln" },
  glass: { in: { sand: 2, charcoal: 1 }, out: { glass: 1 }, ticks: 4, station: "kiln" },
  cloth: { in: { fiber: 3 }, out: { cloth: 1 }, ticks: 4, station: "loom" },
  leather: { in: { hide: 1, water: 1 }, out: { leather: 1 }, ticks: 4, station: "tannery" },
  barrel: { in: { plank: 3, ingot: 1 }, out: { barrel: 1 }, ticks: 5, station: "workshop" },
  bronze_spear: { in: { bronze: 1, plank: 1 }, out: { bronze_spear: 1 }, ticks: 5, station: "forge" },
  steel_spear: { in: { steel: 1, plank: 1 }, out: { steel_spear: 1 }, ticks: 8, station: "forge" },
  steel_hammer: { in: { steel: 2, plank: 1 }, out: { steel_hammer: 1 }, ticks: 9, station: "forge" },
  steel_axe: { in: { steel: 1, plank: 1 }, out: { steel_axe: 1 }, ticks: 8, station: "forge" },
  steel_armor: { in: { steel: 3, leather: 1 }, out: { steel_armor: 1 }, ticks: 12, station: "forge" },
  leather_armor: { in: { leather: 3 }, out: { leather_armor: 1 }, ticks: 6, station: "tannery" },
  warm_clothes: { in: { cloth: 2, leather: 1 }, out: { warm_clothes: 1 }, ticks: 5, station: "loom" },
  tools_kit: { in: { ingot: 1, plank: 1 }, out: { tools_kit: 1 }, ticks: 5, station: "workshop" },
  figurine: { in: { stone: 1 }, out: { figurine: 1 }, ticks: 4, station: "workshop" },
  stew: { in: { meat: 1, berries: 1, water: 1 }, out: { stew: 1 }, ticks: 4, station: "campfire" },
  spear: { in: { wood: 2, stone: 1 }, out: { spear: 1 }, ticks: 3 },
  iron_spear: { in: { ingot: 1, plank: 1 }, out: { iron_spear: 1 }, ticks: 6, station: "forge" },
  hide_armor: { in: { hide: 3 }, out: { hide_armor: 1 }, ticks: 5, station: "workshop" },
  iron_armor: { in: { ingot: 3 }, out: { iron_armor: 1 }, ticks: 10, station: "forge" },
  bone_charm: { in: { bone: 2, hide: 1 }, out: { bone_charm: 1 }, ticks: 4, station: "workshop" },
  club: { in: { wood: 3 }, out: { club: 1 }, ticks: 2 },
  sling: { in: { hide: 1 }, out: { sling: 1 }, ticks: 2 },
  battle_axe: { in: { ingot: 1, plank: 1 }, out: { battle_axe: 1 }, ticks: 6, station: "forge" },
  war_hammer: { in: { ingot: 2, plank: 1 }, out: { war_hammer: 1 }, ticks: 8, station: "forge" },
  crossbow: { in: { plank: 2, ingot: 1 }, out: { crossbow: 1 }, ticks: 8, station: "workshop" },
  bolt: { in: { plank: 1 }, out: { bolt: 4 }, ticks: 2, station: "workshop" },
  wood_shield: { in: { plank: 3 }, out: { wood_shield: 1 }, ticks: 4, station: "workshop" },
  iron_shield: { in: { ingot: 2, plank: 1 }, out: { iron_shield: 1 }, ticks: 8, station: "forge" },
  hide_cap: { in: { hide: 1 }, out: { hide_cap: 1 }, ticks: 3, station: "workshop" },
  iron_helm: { in: { ingot: 1 }, out: { iron_helm: 1 }, ticks: 5, station: "forge" },
  bandage: { in: { hide: 1 }, out: { bandage: 2 }, ticks: 2, station: "workshop" },
  smoked_meat: { in: { meat: 2, wood: 1 }, out: { smoked_meat: 2 }, ticks: 4, station: "campfire" },
  brew: { in: { berries: 3, water: 1, jar: 1 }, out: { brew: 2 }, ticks: 5, station: "campfire" },
  cloth_bandage: { in: { cloth: 1 }, out: { bandage: 3 }, ticks: 2, station: "loom" },
  splint: { in: { plank: 1 }, out: { splint: 1 }, ticks: 2 },
  fiber_bandage: { in: { fiber: 2 }, out: { bandage: 1 }, ticks: 2 }, // venda de lino, sin taller: rinde menos que la de cuero
  salve: { in: { berries: 2, water: 1 }, out: { salve: 1 }, ticks: 3, station: "campfire" },
  herb_salve: { in: { herb: 2, water: 1 }, out: { salve: 2 }, ticks: 3, station: "campfire" },
  boil_water: { in: { dirty_water: 2 }, out: { water: 2 }, ticks: 2, station: "campfire" },
  peat_charcoal: { in: { peat: 2 }, out: { charcoal: 1 }, ticks: 3, station: "kiln" },
  // materiales del mundo grande
  coke: { in: { coal: 1 }, out: { charcoal: 2 }, ticks: 2, station: "kiln" },
  silver: { in: { silver_ore: 2, charcoal: 1 }, out: { silver: 1 }, ticks: 6, station: "smelter" },
  cut_gem: { in: { rough_gem: 1 }, out: { gem: 1 }, ticks: 6, station: "workshop" },
  jewel: { in: { silver: 1, gem: 1 }, out: { jewel: 1 }, ticks: 8, station: "workshop" },
  coin: { in: { silver: 1 }, out: { coin: 20 }, ticks: 3, station: "forge" }, // monedas para el mercado (src/market.js)
  salted_meat: { in: { meat: 2, salt: 1 }, out: { salted_meat: 3 }, ticks: 3 },
  // pieles, huesos, cuernos, escamas, caparazones y púas de las criaturas
  fur_coat: { in: { fur: 3, leather: 1 }, out: { fur_coat: 1 }, ticks: 5, station: "tannery" },
  scale_armor: { in: { scales: 4, leather: 1 }, out: { scale_armor: 1 }, ticks: 7, station: "tannery" },
  shell_shield: { in: { shell: 2, plank: 1 }, out: { shell_shield: 1 }, ticks: 5, station: "workshop" },
  horn_helm: { in: { horn: 2, leather: 1 }, out: { horn_helm: 1 }, ticks: 4, station: "workshop" },
  bone_pickaxe: { in: { bone: 2, wood: 1 }, out: { pickaxe: 1 }, ticks: 3 },
  bone_bolt: { in: { bone: 1 }, out: { bolt: 3 }, ticks: 2, station: "workshop" },
  quill_bolt: { in: { quills: 2 }, out: { bolt: 4 }, ticks: 2 },
  wool_cloth: { in: { wool: 2 }, out: { cloth: 1 }, ticks: 3, station: "loom" },
  cheese: { in: { milk: 3, salt: 1 }, out: { cheese: 1 }, ticks: 4, station: "campfire" },
  feather_bolt: { in: { feathers: 2, plank: 1 }, out: { bolt: 6 }, ticks: 2, station: "workshop" },
};
// Ropa que abriga en invierno.
export const WARM = ["warm_clothes", "fur_coat"];
// Lo fabricado que sale con calidad (común, bueno, excelente u obra maestra).
const HAS_QUALITY = new Set([...Object.keys(WEAPONS), ...Object.keys(ARMORS), ...Object.keys(SHIELDS), ...Object.keys(HELMETS), ...WARM, "figurine", "jewel", "tools_kit"]);

export { WEAPONS, ARMORS, SHIELDS, HELMETS, FAMILIES };

// Estructuras que se construyen sobre una casilla libre.
// "blocksCreatures": las criaturas no pasan (las puertas dejan pasar solo a habitantes).
// "wooden": las criaturas que comen madera las atacan. "value": prestigio para la fortaleza.
// "use": para qué sirve, en pocas palabras. Lo leen los agentes en /api/rules (y los enanos en su parte fija).
// "serves": qué necesidad cubre y cómo se usa (ver src/necesidades.js). Con eso el mundo le arma a cada habitante la opción
// más cercana para cada necesidad (needs_near), y el piloto y el capataz la usan solos, sin reglas aparte por estructura.
export const STRUCTURES = {
  campfire: { ch: "f", cost: { wood: 3 }, ticks: 4, passable: true, hp: 10, wooden: true, value: 1, use: "cocina (comida, guiso, ungüento) y calienta", serves: [{ need: "comida", how: "cocinar" }, { need: "calor", how: "arrimarse" }] },
  wall: { ch: "#", cost: { stone: 2 }, ticks: 3, passable: false, hp: 60, value: 1, use: "no pasa nadie" },
  door: { ch: "+", cost: { plank: 2 }, ticks: 3, passable: true, blocksCreatures: true, hp: 30, wooden: true, value: 2, use: "pasan habitantes, no criaturas; la de una fortaleza, solo los suyos", serves: [{ need: "refugio", how: "resguardarse" }] },
  floor: { ch: "=", cost: { plank: 1 }, ticks: 1, passable: true, hp: 10, wooden: true, value: 1, use: "en la superficie abriga a medias" },
  bed: { ch: "B", cost: { plank: 4 }, ticks: 5, passable: true, hp: 15, wooden: true, value: 3, use: "en un cuarto cerrado, dormir rinde el doble", serves: [{ need: "descanso", how: "acostarse" }] },
  chest: { ch: "C", cost: { plank: 4 }, ticks: 4, passable: true, hp: 20, wooden: true, value: 3, use: "guarda lo de todos: comida, vendas, armas", serves: [{ need: "comida", how: "sacar_comida" }, { need: "curacion", how: "sacar_cura" }] },
  workshop: { ch: "W", cost: { plank: 4, stone: 2 }, ticks: 8, passable: true, hp: 30, wooden: true, value: 6, use: "taller: escudos, ballestas, vendas, joyas y más" },
  forge: { ch: "F", cost: { stone: 6 }, ticks: 8, passable: true, hp: 50, value: 8, use: "lingotes, armas y herramientas de metal", serves: [{ need: "calor", how: "arrimarse" }] },
  trap: { ch: "x", cost: { plank: 1, spear: 1 }, ticks: 4, passable: true, hp: 15, wooden: true, value: 2, trap: 10, use: "lastima a la criatura que la pisa" },
  banner: { ch: "P", cost: { plank: 2, hide: 2 }, ticks: 4, passable: true, hp: 10, wooden: true, value: 5, use: "prestigio" },
  statue: { ch: "S", cost: { bronze: 3, stone: 4 }, ticks: 20, passable: false, hp: 100, value: 40, use: "mucho prestigio y renombre" },
  trophy_hall: { ch: "M", cost: { stone: 10, plank: 6, trophy: 1 }, ticks: 25, passable: true, hp: 80, value: 60, use: "mucho prestigio y renombre" },
  kiln: { ch: "K", cost: { stone: 4, clay: 2 }, ticks: 8, passable: true, hp: 50, value: 5, use: "carbón, ladrillo, vasija, vidrio", serves: [{ need: "calor", how: "arrimarse" }] },
  smelter: { ch: "U", cost: { brick: 4, stone: 4 }, ticks: 10, passable: true, hp: 60, value: 8, use: "bronce, acero, plata", serves: [{ need: "calor", how: "arrimarse" }] },
  loom: { ch: "L", cost: { plank: 4 }, ticks: 6, passable: true, hp: 20, wooden: true, value: 4, use: "tela, ropa abrigada, vendas" },
  tannery: { ch: "N", cost: { plank: 3, stone: 2 }, ticks: 6, passable: true, hp: 25, wooden: true, value: 4, use: "cuero, armaduras de cuero, abrigo" },
  brick_wall: { ch: "H", cost: { brick: 2 }, ticks: 3, passable: false, hp: 90, value: 2, use: "muro más fuerte" },
  window: { ch: "I", cost: { glass: 1, stone: 1 }, ticks: 3, passable: false, hp: 25, value: 3, use: "no se pasa; da valor al cuarto" },
  stairs: { ch: ">", cost: { stone: 3, plank: 2 }, ticks: 12, passable: true, hp: 9999, value: 2, use: "baja un piso" },
  stairs_up: { ch: "<", cost: {}, ticks: 0, passable: true, hp: 9999, value: 0, natural: true, use: "sube un piso" },
  plot: { ch: "p", cost: {}, ticks: 3, passable: true, hp: 10, value: 0, use: "para sembrar (plant)" },
  pen: { ch: "Y", cost: { plank: 3 }, ticks: 4, passable: true, hp: 20, wooden: true, value: 3, use: "corral: animales domados, crías" },
  table: { ch: "t", cost: { plank: 2 }, ticks: 3, passable: true, hp: 15, wooden: true, value: 3, use: "comer ahí levanta el ánimo", serves: [{ need: "animo", how: "comer_en_la_mesa" }] },
  altar: { ch: "A", cost: { stone: 4 }, ticks: 8, passable: false, hp: 60, value: 8, use: "rezar cerca levanta el ánimo", serves: [{ need: "animo", how: "rezar" }] },
  dummy: { ch: "D", cost: { plank: 2 }, ticks: 4, passable: false, hp: 20, wooden: true, value: 2, use: "practicar con el arma (entrenar)", serves: [{ need: "practica", how: "practicar" }] },
  tomb: { ch: "J", cost: { stone: 3 }, ticks: 5, passable: false, hp: 80, value: 4, use: "entierra a un muerto" },
  ruin: { ch: "R", cost: {}, ticks: 0, passable: true, hp: 9999, value: 0, natural: true , use: "tiene una reliquia (search)" },
};
// Pozo: agua limpia cerca de casa o bajo tierra, donde haya agua de algún tipo (ver terreno.js).
STRUCTURES.well = { ch: "O", cost: { stone: 4, plank: 1 }, ticks: 6, passable: false, hp: 60, value: 2, use: "agua limpia; necesita agua cerca (a 3)" };
// Para qué sirven la ventana y las ruinas ahora que el terreno les da uso (pisa lo que diga más arriba).
STRUCTURES.window.use = "al lado se ve 4 más; no se pasa";
STRUCTURES.ruin.use = "search: reliquia; otra vez: piedra y tablas";

// Oficios: cada habitante nace con uno. Hace más rápido cierto tipo de trabajo.
export const VOCATIONS = {
  excavador: { desc: "excava y saca piedra y mineral más rápido", boost: ["gather:stone", "gather:ore", "gather:copper_ore", "gather:tin_ore", "gather:coal", "gather:silver_ore", "gather:rough_gem"] },
  herrero: { desc: "fabrica más rápido", boost: ["craft"] },
  constructor: { desc: "construye más rápido", boost: ["build"] },
  recolector: { desc: "junta madera, bayas y agua más rápido y cosecha mejor", boost: ["gather:wood", "gather:berries", "gather:water", "gather:mushroom", "gather:salt", "harvest"] },
  cazador: { desc: "pega más fuerte contra las criaturas", combat: 3 },
  explorador: { desc: "ve más lejos y revisa ruinas más rápido", sight: 3, boost: ["search"] },
  curandero: { desc: "trata heridas más rápido y con más éxito", boost: ["treat"] },
};

// Tipos de fortaleza: cada uno favorece una forma de vida distinta dentro de su territorio.
export const FORTRESS_TYPES = {
  mina: { desc: "excavar y sacar mineral es más rápido dentro del territorio", boost: ["gather:stone", "gather:ore", "gather:copper_ore", "gather:tin_ore", "gather:coal", "gather:silver_ore", "gather:rough_gem"] },
  forja: { desc: "fabricar es más rápido dentro del territorio", boost: ["craft"] },
  bastion: { desc: "sus miembros pelean mejor y aguantan más dentro del territorio", combat: 2, armor: 2 },
  huerta: { desc: "juntar comida y madera es más rápido, los arbustos rebrotan antes y los cultivos crecen la mitad más rápido", boost: ["gather:berries", "gather:wood", "gather:water", "harvest"] },
  santuario: { desc: "las estatuas, estandartes y salones de trofeos valen el doble de prestigio", prestige: ["statue", "banner", "trophy_hall"] },
};

// Jerarquía dentro de una fortaleza. "max" = cuántos puede haber.
export const ROLES = {
  cabecilla: { max: 1, desc: "lidera: nombra cargos, expulsa, publica órdenes y escribe la crónica" },
  intendente: { max: 1, desc: "administra las provisiones: ve dónde está cada cofre de la casa y puede sacar objetos valiosos" },
  capataz: { max: 1, desc: "organiza el trabajo: publica órdenes para los miembros" },
  guardia: { max: 3, desc: "defiende: pelea mejor dentro del territorio" },
  cronista: { max: 1, desc: "escribe la crónica de la fortaleza" },
  heredero: { max: 1, desc: "sucede al cabecilla si muere o se va (sin heredero vivo, el cargo pasa al miembro más antiguo); conviene que se quede a salvo adentro" },
  miembro: { max: 99, desc: "trabaja para la fortaleza" },
};
const VALUABLES = new Set(["scale_armor", "steel", "bronze", "steel_spear", "steel_hammer", "steel_axe", "steel_armor", "ingot", "trophy", "iron_armor", "iron_spear", "battle_axe", "war_hammer", "crossbow", "iron_shield", "iron_helm", "silver", "gem", "jewel"]);
export const MAX_MEMBERS = MIEMBROS_MAX; // el tope de la última etapa; cada fortaleza admite los de la suya (maxMembersOf)
// Cargos dentro de un reino de la colonia (los pone agents/reino.js; el observador los muestra con su color y su corona).
export const REINO_CARGOS = ["rey", "heredero", "seguidor", "disperso"];

const MAX_LOG = 400;
const MAX_OFFERS = 3;
const OFFER_TICKS = 144; // las ofertas vencen al día
const HEAR_RADIUS = 8;
const HIGH_SIGHT = 3; // casillas de más que se ven desde la ladera o la cumbre
export const MAX_TUNNEL = 30;      // casillas de una galería (dig_tunnel)
const PLAN_DANGER_RADIUS = 4;      // una criatura despierta y no dócil así de cerca corta la orden larga
// Acciones que no cortan una orden larga: hablar, anotar, comer, dormir y otras que no mueven al habitante.
const PLAN_KEEPS = new Set(["say", "note", "eat", "sleep", "equip", "give", "offer_trade", "accept_trade", "deposit", "withdraw", "train", "post_order", "write_chronicle", "appoint", "expel"]);
const describeStep = st => `${st.action}${Object.keys(st.args || {}).length ? " " + Object.values(st.args).join(" ") : ""}${st.times > 1 ? ` ×${st.times}` : ""}`;
// Lo que está haciendo un habitante, contando la orden larga si está entre un paso y el siguiente.
const doingOf = a => a.task?.label ? (a.plan ? `${a.task.label} (orden larga)` : a.task.label) : a.plan ? "seguir con su orden larga" : null;
const FORT_RADIUS = 10; // radio con el que arranca el territorio de una fortaleza (ver radiusOf)
// El territorio crece con el renombre total del pueblo (la suma del renombre de sus miembros vivos): una casilla más de radio
// cada RENOMBRE_POR_CASILLA, hasta RADIO_MAX. Donde dos territorios se pisan, cada casilla es de la fortaleza más cercana.
export const RENOMBRE_POR_CASILLA = 15, RADIO_MAX = 18;
// pisos por los que anda cada tipo de criatura cuando usa una escalera (0 superficie, 1-3 abajo, 4 ladera, 5 cumbre)
const CREATURE_FLOORS = { superficie: [0, DEPTHS + 1], rebaño: [0, DEPTHS + 1], cumbre: [0, DEPTHS + 1, DEPTHS + 2], caverna: [1, 2], profundidad: [2, 3] };
const MAX_CREATURES = 40; // despiertas a la vez (las dormidas en cavernas no cuentan)
// Ataques que se van: lo que llega de afuera (sendRaid) se queda RAID_STAY ticks; después deja de buscar pelea, se aleja
// y desaparece cuando nadie lo ve. Antes se quedaban para siempre y se juntaban (9 bravas sueltas para 5 enanos vivos).
export const RAID_STAY = TICKS_PER_DAY;
// Tope de bravas sueltas en la superficie según cuánta gente vive: una cada HABITANTES_POR_BRAVA habitantes (mínimo una).
export const HABITANTES_POR_BRAVA = 2;
// Zona peligrosa: donde alguien murió atacado o desangrado. Dura ZONA_DIAS días; gather no elige recursos adentro si hay otros.
export const ZONA_RADIO = 8, ZONA_DIAS = 3;
// Llegada de gente a una casa (la usa la colonia para que un pueblo crezca): hace falta una cama libre adentro (más camas que
// miembros) y LLEGADA_COMIDA de comida de verdad en sus cofres, que se gasta al recibir al recién llegado. Como mucho una
// llegada cada LLEGADA_CADA ticks por casa. Así crecer es una decisión: cuesta tablas (la cama) y comida guardada.
export const LLEGADA_COMIDA = 10, LLEGADA_CADA = TICKS_PER_DAY / 2;
// Voluntarios: a una casa que quedó con menos de POCOS miembros no le dan las manos para levantar un dormitorio, y sin él no
// llegaba nadie nunca más. A esa casa va alguien a ayudar sin pedir cama ni comida, pero tarda: uno cada AYUDA_CADA ticks.
export const POCOS = 3, AYUDA_CADA = 3 * TICKS_PER_DAY;
// Reservas de la casa: lo que conviene tener guardado en los cofres para cubrir una necesidad sin salir a buscarlo.
// por: unidades por miembro, min: como mínimo. El capataz las repone solo (agents/capataz.js, reserveJob).
export const RESERVAS = { curacion: { item: "bandage", por: 1, min: 2, desc: "vendas para cortar un sangrado" },
  // en: solo si la casa ya tiene esas estaciones. El que hace una obra saca del cofre el kit que falte (workFor).
  oficio: { item: "tools_kit", por: 0, min: 2, en: ["forge", "kiln", "workshop"], desc: "herramientas: el que las lleva construye y fabrica más rápido" } };
// Todo lo que entra en la receta de un objeto, hasta la materia prima (para sacarlo del cofre de la casa).
const ingredientes = (item, vistos = new Set()) => { for (const r of Object.values(RECIPES)) if (r.out?.[item]) for (const i of Object.keys(r.in || {})) if (!vistos.has(i)) { vistos.add(i); ingredientes(i, vistos); } return vistos; };
// Un recién llegado aparece donde no haya ninguna criatura que ataque a menos de esta distancia,
// y un encargo no lo manda a un lugar con una criatura así de cerca.
const SAFE_ARRIVAL_R = 15;
// En la superficie andan sueltas solo las criaturas de peligro moderado. Las furiosas y las muy fuertes
// viven dormidas en las cavernas ocultas de los pisos de abajo: hay que cavar hasta ellas para encontrarlas.
const SURFACE_MAX_DANGER = 15;
const tooStrongForSurface = s => !s.tame && !s.unique && (s.aggro >= 3 || s.danger > SURFACE_MAX_DANGER);
// Tope de cuántos vecinos y estructuras ve cada enano por turno, así una fortaleza grande o una multitud no encarece cada decisión.
const NEAR_AGENTS_MAX = 8;
const NEAR_STRUCTURES_MAX = 25, REPETIDAS = { bed: 3, door: 3 };
const NEAR_HERD_MAX = 6; // animales de rebaño que ve cada enano por turno
const ACTIVE_RADIUS = 40; // las criaturas solo se mueven si hay algún habitante a esta distancia o menos

// PRNG con semilla para que el mapa sea reproducible.
function mulberry32(a) {
  return function () {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export const dist = (a, b) => Math.max(Math.abs(a.x - b.x), Math.abs(a.y - b.y));
// Distancia "en columna": proyecta los dos puntos a la superficie (el territorio de una fortaleza incluye lo que hay debajo).
const bordes = c => [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]].map(([dx, dy]) => [c.x + dx, c.y + dy]);
const altura = lvl => isHigh(lvl) ? lvl - DEPTHS : -lvl; // la ladera es 1; la superficie, 0; las galerías, -1
export const colDist = (a, b) => Math.max(Math.abs(a.x - b.x), Math.abs((a.y % STRIDE) - (b.y % STRIDE)));

// Lo que el cronista del mundo no lee: lo que escriben los habitantes y sus propios avisos.
const CRISIS_ALLOWED = new Set(["eat", "sleep", "say", "note"]);
const AI_SKIP_EVENTS = new Set(["say", "offer", "world_chronicle", "masterwork_name"]);

export class World {
  constructor(state) {
    const { tiles, grid, ...rest } = state;
    Object.assign(this, rest);
    Object.defineProperty(this, "narratorOn", { value: false, writable: true, enumerable: false });
    const opts = { seed: this.seed || 1, w: W, h: H, stride: STRIDE, levels: FLOORS, depths: DEPTHS, palette: Object.keys(TILES), onNew: (cx, cy) => this.populateChunk(cx, cy) };
    Object.defineProperty(this, "grid", { value: grid && !Array.isArray(grid) ? Grid.fromJSON(grid, opts) : new Grid(opts), writable: true, enumerable: true });
    // las zonas que ya existían se vuelven a armar al cargar (salen iguales por la semilla), así el observador las sigue viendo
    for (const k of this.grid.populated) { const [cx, cy] = k.split(",").map(Number); this.grid.chunk(cx, cy); }
  }

  static create(seed = Date.now() % 1e9) {
    const rnd = mulberry32(seed);
    const w = new World({
      seed, tick: 0, structures: {}, agents: {}, log: [], nextEventId: 1, regrow: [], chests: {},
      spawn: null, caverns: [], species: [], creatures: {}, nextCreature: 1, fortresses: {}, discovered: [],
      regions: [], births: [], nextBirth: 1, trades: [], nextTrade: 1,
    });
    w.ensureSpecies(rnd);
    w.ensureCivs();
    w.addRegions();
    w.ensureHistory();
    // claro para aparecer, cerca del centro, sobre tierra firme
    const c = W >> 1;
    let best = { x: c, y: c, score: -1 };
    for (let i = 0; i < 300; i++) {
      const x = c - 40 + Math.floor(rnd() * 80), y = c - 40 + Math.floor(rnd() * 80);
      let score = 0;
      for (let dy = -6; dy <= 6; dy += 2) for (let dx = -6; dx <= 6; dx += 2) if (w.passable(x + dx, y + dy)) score++;
      if (score > best.score) best = { x, y, score };
    }
    w.spawn = { x: best.x, y: best.y };
    for (let y = best.y - 3; y <= best.y + 3; y++) for (let x = best.x - 4; x <= best.x + 4; x++) { w.setTile(x, y, "grass"); delete w.structures[w.key(x, y)]; }
    // que haya algo de cada cosa cerca del claro: bosque, agua, montaña con vetas (si no, se agrega a un costado)
    w.ensureNear(w.spawn, rnd);
    // algo de fauna de superficie desde el principio (sobre todo dócil)
    for (let i = 0; i < 6; i++) {
      const sp = w.speciesFor("superficie", rnd);
      if (w.species[sp].aggro >= 2 || tooStrongForSurface(w.species[sp])) continue;
      const p = w.randomNear(w.spawn, 30, rnd); if (p) w.spawnCreature(sp, p.x, p.y);
    }
    w.spawnHerd(w.spawn, rnd);
    w.bigWorld = 1;
    return w;
  }

  // ---------- el mapa por zonas ----------
  tile(x, y) { return this.grid.get(x, y); }
  setTile(x, y, t) { this.grid.set(x, y, t); }

  // Especies de cada ambiente: se crean unas pocas y se reparten entre todas las cavernas,
  // así el bestiario no crece sin fin a medida que se explora.
  ensureSpecies(rnd = mulberry32((this.seed || 1) + 5)) {
    for (const [habitat, n] of [["superficie", 6], ["caverna", 5], ["profundidad", 5], ["rebaño", 2], ["cumbre", 3]]) {
      while (this.species.filter(s => s.habitat === habitat).length < n) this.species.push(makeSpecies(rnd, habitat));
    }
  }
  speciesFor(habitat, rnd = Math.random) {
    const ids = this.species.map((s, i) => s.habitat === habitat ? i : -1).filter(i => i >= 0);
    return ids[Math.floor(rnd() * ids.length)];
  }

  // Regiones con nombre: bloques de 64×64 según el paisaje que domina (y ese paisaje le da su efecto, ver terreno.js). Los mundos viejos conservan las suyas
  // (van primero en la lista, así que ganan donde se pisan).
  addRegions() {
    if (this.bigRegions) return;
    const rnd = mulberry32((this.seed || 1) + 313);
    const B = 64;
    for (let y0 = 0; y0 < H; y0 += B) for (let x0 = 0; x0 < W; x0 += B) {
      const kind = this.grid.terrain.biome(x0 + B / 2, y0 + B / 2);
      this.regions.push({ id: this.regions.length, kind, name: `${REGION_NAMES[kind] || "Llanos"} de ${placeName(rnd)}`, x0, x1: x0 + B, y0, y1: y0 + B });
    }
    this.bigRegions = 1;
  }

  // Si cerca del claro no salió alguno de los recursos básicos, se agrega una mancha a un costado.
  ensureNear(p, rnd) {
    const want = [["tree", 12, "grass"], ["water", 4, "grass"], ["bush", 3, "grass"], ["rock", 20, "grass"], ["ore", 4, "rock"], ["copper_ore", 3, "rock"], ["tin_ore", 3, "rock"], ["flax", 3, "grass"], ["sand", 3, "grass"]];
    for (const [t, n, on] of want) {
      let have = 0;
      for (let y = p.y - 25; y <= p.y + 25; y++) for (let x = p.x - 25; x <= p.x + 25; x++) if (this.tile(x, y) === t) have++;
      if (have >= n) continue;
      for (let i = 0, put = 0; i < 400 && put < n * 2; i++) {
        let x = p.x - 20 + Math.floor(rnd() * 40), y = p.y - 20 + Math.floor(rnd() * 40);
        if (dist({ x, y }, p) < 7) continue;
        for (let j = 0; j < 6; j++) {
          if (dist({ x, y }, p) >= 7 && this.tile(x, y) === on && !this.structureAt(x, y)) { this.setTile(x, y, t); put++; }
          x += Math.floor(rnd() * 3) - 1; y += Math.floor(rnd() * 3) - 1;
        }
      }
    }
  }

  // Lo que trae cada zona la primera vez que existe: cavernas ocultas con su tesoro y sus criaturas dormidas,
  // ruinas, bajadas naturales al piso de abajo y algo de fauna. Se hace una sola vez por zona y queda guardado.
  populateChunk(cx, cy) {
    const rnd = mulberry32((noiseHash(cx, cy, this.seed || 1) * 4294967296) >>> 0);
    const x0 = cx * CHUNK, y0 = cy * CHUNK, lvl = levelOfY(y0);
    const inChunk = (fn) => { for (let i = 0; i < 30; i++) { const x = x0 + 3 + Math.floor(rnd() * (CHUNK - 6)), y = y0 + 3 + Math.floor(rnd() * (CHUNK - 6)); if (y % STRIDE < H - 3 && fn(x, y)) return { x, y }; } return null; };
    const solid = (x, y) => DIGGABLE[this.tile(x, y)];
    if (isHigh(lvl)) return this.populateHigh(lvl, rnd, inChunk);
    // caverna oculta: un hueco dentro de la roca que nadie ve hasta que alguien excava hasta ahí
    if (rnd() < (lvl ? 0.25 + 0.1 * lvl : 0.25)) {
      const rx = 3 + lvl, ry = 2 + lvl;
      for (let tries = 0; tries < 12; tries++) {
        const at = { x: x0 + 1 + rx + Math.floor(rnd() * (CHUNK - 2 * rx - 2)), y: y0 + 1 + ry + Math.floor(rnd() * (CHUNK - 2 * ry - 2)) };
        if (at.y % STRIDE >= H - ry - 1) continue;
        const cells = [];
        for (let y = at.y - ry; y <= at.y + ry; y++) for (let x = at.x - rx; x <= at.x + rx; x++) if ((x - at.x) ** 2 / (rx * rx) + (y - at.y) ** 2 / (ry * ry) <= 1 + rnd() * 0.3) cells.push([x, y]);
        if (!cells.every(([x, y]) => [[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1]].every(([dx, dy]) => solid(x + dx, y + dy)))) continue;
        const id = this.caverns.length;
        const treasure = lvl ? { ore: 4 + lvl * 3, ingot: lvl, bronze: lvl > 1 ? lvl : 0, spores: 2, ...(lvl >= 2 ? { silver_ore: lvl } : {}), ...(lvl === 3 ? { steel: 1, rough_gem: 1 } : {}) }
          : { ore: 4 + Math.floor(rnd() * 6), ingot: Math.floor(rnd() * 3), spores: 2 };
        this.caverns.push({ id, cells, revealed: false, level: lvl, treasure });
        const sp = this.speciesFor(lvl ? "profundidad" : "caverna", rnd);
        const n = this.species[sp].pack ? 3 : 1 + Math.floor(rnd() * 2);
        for (let k = 0; k < n; k++) { const [x, y] = cells[Math.floor(rnd() * cells.length)]; this.spawnCreature(sp, x, y, { asleep: true, cavern: id }); }
        break;
      }
    }
    if (lvl === 0) {
      // ruinas de un pueblo anterior, cada una con una reliquia
      if (rnd() < 0.12) {
        const at = inChunk((x, y) => ["grass", "sand"].includes(this.tile(x, y)) && !this.structureAt(x, y) && (!this.spawn || dist({ x, y }, this.spawn) >= 15));
        if (at) this.structures[this.key(at.x, at.y)] = { type: "ruin", by: "los antiguos", name: `Ruinas de ${placeName(rnd)}`, relic: makeRelic(rnd), looted: false, hp: 9999 };
      }
      // fauna mansa suelta
      if (rnd() < 0.15 && this.awakeCreatures() < MAX_CREATURES) {
        const sp = this.speciesFor("superficie", rnd);
        const at = inChunk((x, y) => this.passable(x, y, true) && !this.occupied(x, y));
        if (at && this.species[sp].aggro < 2 && !tooStrongForSurface(this.species[sp])) this.spawnCreature(sp, at.x, at.y);
      }
    }
    // senda que sube a la ladera, al pie de la montaña
    if (lvl === 0 && rnd() < 0.45) {
      const T = this.grid.terrain;
      const at = inChunk((x, y) => this.passable(x, y) && T.height(x, y) > 0.585 && [[1, 0], [-1, 0], [0, 1], [0, -1]].some(([dx, dy]) => this.tile(x + dx, y + dy) === "rock")
        && !this.structureAt(x, y) && (!this.spawn || dist({ x, y }, this.spawn) >= 6));
      if (at) this.senda(at.x, at.y);
    }
    // bajada natural al piso de abajo: en la superficie, una boca de cueva al pie de la montaña; abajo, en una cueva
    if (lvl < DEPTHS && rnd() < (lvl ? 0.15 : 0.2)) {
      const at = inChunk((x, y) => (lvl ? this.tile(x, y) === "cave" : ["grass", "dirt", "sand"].includes(this.tile(x, y)) && [[1, 0], [-1, 0], [0, 1], [0, -1]].some(([dx, dy]) => this.tile(x + dx, y + dy) === "rock"))
        && !this.structureAt(x, y) && (!this.spawn || dist({ x, y }, this.spawn) >= 10));
      if (at) {
        this.structures[this.key(at.x, at.y)] = { type: "stairs", by: "la montaña", tick: this.tick, hp: 9999 };
        const by = at.y + STRIDE;
        for (let y = by - 1; y <= by + 1; y++) for (let x = at.x - 1; x <= at.x + 1; x++) if (!this.structureAt(x, y)) this.setTile(x, y, "cave");
        this.structures[this.key(at.x, by)] = { type: "stairs_up", by: "la montaña", tick: this.tick, hp: 9999 };
      }
    }
  }

  // Zonas altas: fauna de cumbre suelta y, en la ladera, una senda que sigue subiendo a la cumbre.
  populateHigh(lvl, rnd, inChunk) {
    if (rnd() < 0.2 && this.awakeCreatures() < MAX_CREATURES) {
      const sp = this.speciesFor("cumbre", rnd);
      const at = inChunk((x, y) => this.passable(x, y, true) && !this.occupied(x, y));
      if (at && sp != null && !tooStrongForSurface(this.species[sp])) this.spawnCreature(sp, at.x, at.y);
    }
    if (lvl < DEPTHS + HIGHS && rnd() < 0.5) {
      const T = this.grid.terrain;
      const at = inChunk((x, y) => this.passable(x, y) && T.height(x, y % STRIDE) > 0.685 && !this.structureAt(x, y));
      if (at) this.senda(at.x, at.y);
    }
  }

  // Senda natural: escalera que sube desde (x,y) y, arriba, un repecho de pedregal hasta el suelo firme
  // (si la montaña sube muy de golpe y no se llega en pocos pasos, no se hace).
  senda(x, y) {
    const ty = stairTarget(y, true), T = this.grid.terrain;
    if (ty == null || this.structureAt(x, ty)) return false;
    const base = ty - (ty % STRIDE), hAt = (px, py) => T.height(px, py - base);
    const steps = [];
    let p = { x, y: ty };
    for (let i = 0; i < 14 && !this.passable(p.x, p.y); i++) {
      steps.push(p);
      p = [[1, 0], [-1, 0], [0, 1], [0, -1]].map(([dx, dy]) => ({ x: p.x + dx, y: p.y + dy })).filter(q => this.inBounds(q.x, q.y) && q.y >= base && q.y < base + H)
        .sort((a, b) => hAt(b.x, b.y) - hAt(a.x, a.y))[0];
      if (!p) return false;
    }
    if (!this.passable(p.x, p.y)) return false;
    for (const q of steps) this.setTile(q.x, q.y, "gravel");
    this.structures[this.key(x, y)] = { type: "stairs_up", by: "la montaña", tick: this.tick, hp: 9999 };
    this.structures[this.key(x, ty)] = { type: "stairs", by: "la montaña", tick: this.tick, hp: 9999 };
    return true;
  }

  // Una caverna oculta (sin abrir) en el piso minLevel o más abajo. Si no hay ninguna todavía, arma algunas zonas
  // de esos pisos (cerca de "near" en x) hasta que aparezca una.
  hiddenCavern(near, minLevel = 1, rnd = Math.random) {
    const find = () => { const cs = this.caverns.filter(c => !c.revealed && c.level >= minLevel); return cs.length ? cs[Math.floor(rnd() * cs.length)] : null; };
    let cav = find();
    for (let i = 0; !cav && i < 80; i++) { // con 16 zonas a veces no aparecía ninguna y el mapa antiguo no marcaba nada
      const lvl = minLevel + Math.floor(rnd() * (DEPTHS - minLevel + 1));
      const x = Math.max(0, Math.min(W - 1, near.x + Math.floor(rnd() * 129) - 64));
      this.grid.chunk(Math.floor(x / CHUNK), Math.floor((lvl * STRIDE + Math.floor(rnd() * H)) / CHUNK));
      cav = find();
    }
    return cav;
  }
  // Una casilla libre de la caverna (o la del medio si están todas ocupadas).
  cavernCell(cav, rnd = Math.random) {
    const free = cav.cells.filter(([x, y]) => !this.creatureAt(x, y));
    const [x, y] = free.length ? free[Math.floor(rnd() * free.length)] : cav.cells[Math.floor(cav.cells.length / 2)];
    return { x, y };
  }
  // Las criaturas fuertes que andan sueltas por la superficie se van a dormir a una caverna oculta de abajo.
  // Sirve para los mundos guardados de antes de esta regla. No toca a las que mandó un pueblo vecino ni a la bestia única.
  hideStrongSurface(rnd = Math.random) {
    let n = 0;
    for (const c of Object.values(this.creatures)) {
      if (c.asleep || c.cavern != null || c.owner || c.goal || c.lair || levelOfY(c.y) !== 0 || !tooStrongForSurface(this.speciesOf(c))) continue;
      const cav = this.hiddenCavern(c, 1, rnd);
      if (cav) Object.assign(c, this.cavernCell(cav, rnd), { asleep: true, cavern: cav.id, target: null });
      else delete this.creatures[c.id];
      n++;
    }
    if (n) this.emit("world", "Las criaturas más fieras se retiraron a las cavernas ocultas de abajo: ahora duermen donde cuesta llegar, y quien cave hasta ellas las va a despertar.");
    return n;
  }
  // ¿Hay una criatura despierta, a la vista y que ataca, a r casillas o menos de p (en el mismo piso)?
  hostileNear(p, r) {
    return Object.values(this.creatures).some(c => !c.asleep && !c.owner && this.visible(c) && this.speciesOf(c).aggro >= 1 && levelOfY(c.y) === levelOfY(p.y) && dist(c, p) <= r);
  }
  // Dónde aparece un recién llegado: lo más cerca posible de home, pero lejos de las criaturas que atacan.
  arrivalSpot(home) {
    const free = (x, y) => this.passable(x, y) && !this.occupied(x, y);
    const safe = this.nearest(home, (x, y) => free(x, y) && !this.hostileNear({ x, y }, SAFE_ARRIVAL_R), false);
    if (safe) return safe;
    for (let i = 0; i < 40; i++) {
      const p = this.randomNear(home, 80, Math.random, 20);
      if (p && free(p.x, p.y) && !this.hostileNear(p, SAFE_ARRIVAL_R)) return p;
    }
    return this.nearest(home, free, false);
  }

  awakeCreatures() { let n = 0; for (const c of Object.values(this.creatures)) if (!c.asleep) n++; return n; }
  // Bravas despiertas y sin dueño en la superficie (las que cuentan para el tope de ataques).
  surfaceHostiles() { let n = 0; for (const c of Object.values(this.creatures)) if (!c.asleep && !c.owner && levelOfY(c.y) === 0 && (this.speciesOf(c).aggro || 0) >= 1 && !this.speciesOf(c).tame) n++; return n; }
  // La zona peligrosa vigente que cubre (x, y), o null.
  dangerZoneAt(x, y) { return (this.dangerZones || []).find(z => z.until > this.tick && levelOfY(z.y) === levelOfY(y) && dist(z, { x, y }) <= ZONA_RADIO) || null; }

  // ---------- criaturas ----------
  spawnCreature(sp, x, y, extra = {}) {
    const s = this.species[sp];
    const id = "c" + this.nextCreature++;
    this.creatures[id] = { id, sp, x, y, hp: s.hp, asleep: false, target: null, cd: 0, ...extra };
    return this.creatures[id];
  }

  // Un lugar libre a cierta distancia de un punto, en el mismo piso.
  randomNear(p, r = 2, rnd = Math.random, minR = 0) {
    for (let i = 0; i < 60; i++) {
      const x = p.x + Math.floor(rnd() * (2 * r + 1)) - r, y = p.y + Math.floor(rnd() * (2 * r + 1)) - r;
      if (dist({ x, y }, p) < minR || levelOfY(y) !== levelOfY(p.y)) continue;
      if (this.passable(x, y, true) && !this.occupied(x, y)) return { x, y };
    }
    return null;
  }

  creatureAt(x, y) { return Object.values(this.creatures).find(c => c.x === x && c.y === y); }
  occupied(x, y) { return !!(this.agentAt(x, y) || this.creatureAt(x, y)); }
  speciesOf(c) { return this.species[c.sp]; }

  describeCreature(c) {
    const s = this.speciesOf(c);
    // los animales de rebaño se describen corto (son muchos y mansos): lo que importa es si tienen dueño y qué dan
    if (s.tame) return { id: c.id, species: s.title, x: c.x, y: c.y, tame: c.owner ? this.agents[c.owner]?.name || "sin dueño" : "no (se puede domar)", gives: s.product };
    return { id: c.id, species: s.title, x: c.x, y: c.y, hp: Math.max(0, Math.round(c.hp)), max_hp: s.hp, danger: s.danger, temper: s.traits.at(-1), asleep: c.asleep, description: s.description, weapons: weaponHint(s) };
  }

  // ---------- fortalezas ----------
  fortressOf(agent) { return agent.fortress ? this.fortresses[agent.fortress] : null; }
  // La fortaleza dueña de una casilla (y de todo lo que hay ahí: estructuras y cofres): la más cercana de las que la tienen
  // en su territorio. Es la regla general de quién es dueño de qué.
  fortressAt(x, y) {
    let best = null, bd = Infinity;
    for (const f of Object.values(this.fortresses)) { const d = colDist(f, { x, y }); if (d <= this.radiusOf(f) && d < bd) { bd = d; best = f; } }
    return best;
  }
  inTerritory(f, p) { return colDist(f, p) <= this.radiusOf(f) && this.fortressAt(p.x, p.y) === f; }
  renownOf(f) { return f.members.reduce((n, id) => n + (this.agents[id]?.alive ? this.agents[id].renown || 0 : 0), 0); }
  radiusOf(f) {
    if (f._r?.tick === this.tick) return f._r.r;
    const r = Math.min(RADIO_MAX, FORT_RADIUS + Math.floor(this.renownOf(f) / RENOMBRE_POR_CASILLA)) + this.stageOf(f).radio;
    Object.defineProperty(f, "_r", { value: { tick: this.tick, r }, writable: true, configurable: true, enumerable: false });
    return r;
  }
  // Inventario de la fortaleza: todo lo guardado en los cofres de su territorio (sin los restos de los muertos), sumado.
  fortressInventory(f) {
    const out = {};
    for (const [, it] of this.fortressChests(f)) for (const [k, q] of Object.entries(it)) if (q > 0) out[k] = (out[k] || 0) + q;
    return out;
  }

  prestige(f) {
    let p = 0;
    for (const [k, s] of Object.entries(this.structures)) {
      const [x, y] = k.split(",").map(Number);
      if (this.inTerritory(f, { x, y })) p += STRUCTURES[s.type].value * (FORTRESS_TYPES[f.type]?.prestige?.includes(s.type) ? 2 : 1);
    }
    return p + f.slain * 5 + f.dug * 0.5 + f.members.length * 3 + this.wealthBonus(f) + (f.honor || 0);
  }

  // Riqueza guardada en los cofres del territorio: cada 25 piezas de valor suma 1 de prestigio (hasta 200).
  wealth(f) {
    let v = 0;
    for (const [k, items] of Object.entries(this.chests)) {
      const [x, y] = k.split(",").map(Number);
      if (!this.inTerritory(f, { x, y })) continue;
      const q = this.chestQuality?.[k] || {};
      for (const [it, n] of Object.entries(items)) if (n > 0) v += valueOf(it) * n + (q[it] ? valueOf(it) * (QUALITY_VALUE[q[it]] - 1) : 0);
    }
    return Math.round(v);
  }
  wealthBonus(f) { return Math.min(200, Math.floor(this.wealth(f) / 25)); }

  // ---------- cuartos, planos y etapas (src/cuartos.js) ----------
  get structureDefs() { return STRUCTURES; }
  get recipes() { return RECIPES; }
  mismoPiso(a, b) { return levelOfY(a.y) === levelOfY(b.y); }
  get pisos() { return { stride: STRIDE, alto: H, hondos: DEPTHS }; }
  colDist(a, b) { return colDist(a, b); }
  // Los cuartos de la casa, una vez por tick (se recalculan si cambió la cantidad de construcciones).
  roomsOf(f) {
    const n = Object.keys(this.structures).length;
    if (f._rooms?.tick === this.tick && f._rooms.n === n) return f._rooms.rooms;
    const rooms = roomsOf(this, f);
    Object.defineProperty(f, "_rooms", { value: { tick: this.tick, n, rooms }, writable: true, configurable: true, enumerable: false });
    return rooms;
  }
  stageOf(f) { return ETAPAS[f.etapa || 0]; }
  maxMembersOf(f) { return this.stageOf(f).max; }
  stageStatus(f) {
    const cuartos = {};
    for (const r of this.roomsOf(f)) for (const [k, c] of Object.entries(CUARTOS)) if (c.has.some(h => r.items[h])) cuartos[k] = (cuartos[k] || 0) + 1;
    return { cuartos, muralla: wallDone(this, f), miembros: f.members.length, renombre: this.renownOf(f) };
  }
  // "villa; para ser fortaleza falta la muralla completa"
  stageView(f) {
    const next = ETAPAS[(f.etapa || 0) + 1];
    if (!next) return this.stageOf(f).name;
    return `${this.stageOf(f).name}; para ser ${next.name} falta ${next.falta(this.stageStatus(f)) || "un rato"} (da lugar para ${next.max} y más territorio)`;
  }
  // Agrega un plano a la lista de obras. first: antes que las otras (lo que elige el rey).
  addPlan(f, kind, first = false) {
    const p = placePlan(this, f, kind);
    if (!p) { (f.sinLugar ||= {})[kind] = this.tick + REINTENTO; return null; }
    f.planos ||= [];
    if (first) f.planos.unshift(p); else f.planos.push(p);
    this.fortressLog(f, `Se marcó una obra: ${kind} en (${p.x},${p.y}).`);
    this.emit("plano", `${f.name} marcó una obra: ${kind} en (${p.x},${p.y}).`, { fortress: f.key });
    return p;
  }
  // Para el mapa de la web: etapa, qué falta para la próxima, cuartos cerrados y las piezas que faltan de cada obra.
  worksView(f) {
    return {
      stage: this.stageOf(f).name, stage_next: this.stageView(f), max_members: this.maxMembersOf(f),
      rooms: this.roomsOf(f).map(r => ({ type: r.type, cells: r.cells })), floors: this.piesDe(f).map(p => p.lvl), ideal: f.ideal?.kind, party: f.fiesta || undefined, expedition: f.expedicion ? { x: f.expedicion.x, y: f.expedicion.y, name: f.expedicion.name, phase: f.expedicion.fase, who: f.expedicion.gente.map(id => this.agents[id]?.name) } : undefined, songs: (f.canciones || []).map(c => ({ title: c.titulo, by: c.autor, q: QUALITY[c.calidad], text: c.letra })),
      works: (f.planos || []).map(p => {
        const missing = missingOf(this, f, p).map(c => ({ x: c.x, y: c.y, type: c.do }));
        const total = cellsOf(f, p).filter(c => c.pieza || p.celdas).length; // en la escalera y las galerías, cavar es la obra
        return { kind: p.kind, x: p.x, y: p.y, missing, total, done: Math.max(0, total - missing.filter(m => p.celdas || m.type !== "dig").length) };
      }).filter(p => p.missing.length),
    };
  }
  // Cada 6 ticks: la casa marca la próxima obra si no hay ninguna abierta, avisa las terminadas y sube de etapa.
  worksStep() {
    arteStep(this);
    for (const f of Object.values(this.fortresses)) {
      if (!f.members.some(id => this.agents[id]?.alive)) continue;
      let open = 0;
      sociedadStep(this, f);
      ejercitoStep(this, f);
      for (const p of f.planos || []) {
        if (missingOf(this, f, p).length) { if (p.kind !== "tumba") open++; continue; }
        if (p.done) continue;
        p.done = this.tick; f.honor = (f.honor || 0) + 5;
        this.fortressLog(f, `Obra terminada: ${p.kind}.`);
        this.emit("obra", `${f.name} terminó su ${p.kind} en (${p.x},${p.y}).`, { fortress: f.key });
        this.tstat("obras", p.kind);
        if (["sala", "muralla", "herreria"].includes(p.kind)) f.motivo = `terminaron la ${p.kind}`; // se festeja cuando se pueda (src/sociedad.js)
      }
      if (!open && (f.homeDone || []).includes("fogon")) { const k = neededPlan(this, f, this.roomsOf(f), this.maxMembersOf(f)); if (k) this.addPlan(f, k); }
      const next = ETAPAS[(f.etapa || 0) + 1];
      if (next && !next.falta(this.stageStatus(f))) {
        f.etapa = (f.etapa || 0) + 1; f.honor = (f.honor || 0) + 20; f.motivo = `ya son ${next.name}`;
        this.fortressLog(f, `${f.name} ya es ${next.name}.`);
        this.tellFortress(f, `${f.name} subió de etapa: ahora es ${next.name}. Entran hasta ${next.max} miembros y el territorio crece.`);
        this.emit("etapa", `${f.name} subió de etapa: ahora es ${next.name}.`, { fortress: f.key });
      }
    }
  }
  // Los pisos adonde llega la escalera de la casa, una vez por tick: [{ lvl, x, y }] (el pie de cada una).
  piesDe(f) {
    if (f._pies?.tick !== this.tick) Object.defineProperty(f, "_pies", { value: { tick: this.tick, pies: piesDe(this, f) }, writable: true, configurable: true, enumerable: false });
    return f._pies.pies;
  }
  // Las próximas piezas de la obra abierta para este miembro, salteando las que ya está haciendo otro.
  // { plan, left, pieces: [{ do, x, y }], chest? } (chest: el cofre de la casa que tiene material para eso).
  workFor(f, agent) {
    const busy = new Set();
    for (const id of f.members) {
      const m = this.agents[id];
      if (!m?.alive || m === agent) continue;
      if (m.task?.tx != null) busy.add(this.key(m.task.tx, m.task.ty));
      for (const st of m.plan?.steps || []) if (st.args?.x != null && (st.action === "build" || st.action === "dig")) busy.add(this.key(st.args.x, st.args.y));
    }
    for (const p of f.planos || []) {
      const all = missingOf(this, f, p), libres = all.filter(c => !busy.has(this.key(c.x, c.y)));
      // solo lo que ya se puede alcanzar: una casilla de roca adentro de la roca espera a que se cave la de al lado
      const abre = new Set(), llega = c => bordes(c).some(([x, y]) => this.passable(x, y) || abre.has(this.key(x, y)));
      const free = libres.filter(c => { const va = llega(c); if (va && c.do === "dig") abre.add(this.key(c.x, c.y)); return va; });
      if (!free.length) continue;
      if (this.dangerZoneAt(free[0].x, free[0].y) || this.hostileNear(free[0], 8)) continue; // con una criatura brava rondando la obra, no se manda a nadie
      const kind = free[0].do === "dig";
      let pieces = free.filter(c => (c.do === "dig") === kind);
      if (p.celdas) { const i = free.findIndex(c => (c.do === "dig") !== kind); if (i > 0) pieces = free.slice(0, i); } // en orden
      pieces = pieces.slice(0, PIEZAS_POR_VIAJE);
      const need = {};
      for (const c of pieces) for (const [it, n] of Object.entries(STRUCTURES[c.do]?.cost || {})) need[it] = (need[it] || 0) + n;
      if (!kind && !agent.inventory.tools_kit) need.tools_kit = 1; // si en el cofre hay herramientas, se las lleva: construye más rápido
      const short = Object.keys(need).filter(it => (agent.inventory[it] || 0) < need[it]);
      let chest = null;
      for (const [k, it] of this.fortressChests(f)) {
        const has = Object.fromEntries(short.filter(i => it[i] > 0).map(i => [i, Math.min(it[i], need[i] - (agent.inventory[i] || 0))]));
        if (Object.keys(has).length) { const [x, y] = k.split(",").map(Number); chest = { x, y, has }; break; }
      }
      const pico = kind && pieces.some(c => !["rock", "wet_rock", "tree", "bush"].includes(this.tile(c.x, c.y)));
      return { plan: p.kind, left: all.length, pieces, ...(pico && { needs: "pickaxe" }), ...(chest && { chest }) };
    }
    return null;
  }

  // ---------- calidad ----------
  // Cada uno guarda la mejor calidad que tiene de cada objeto (a.quality, y los cofres en chestQuality).
  // Cuando el último objeto de ese tipo pasa a otro lado (dar, trueque, cofre, muerte), la calidad viaja con él.
  passQuality(srcQ, srcInv, dstQ, item) {
    const q = srcQ?.[item];
    if (!q || (srcInv[item] || 0) > 0) return;
    delete srcQ[item];
    if (dstQ) dstQ[item] = Math.max(dstQ[item] || 0, q);
  }
  qualityView(a) {
    const out = {};
    for (const [it, q] of Object.entries(a.quality || {})) if (q && a.inventory[it]) out[it] = QUALITY[q];
    return Object.keys(out).length ? out : undefined;
  }

  // ¿hay otro miembro de la misma fortaleza trabajando cerca? Da bonus de velocidad.
  hasCrew(agent) {
    if (!agent.fortress) return false;
    return Object.values(this.agents).some(o => o.alive && o.id !== agent.id && o.fortress === agent.fortress && dist(o, agent) <= 3);
  }

  // ---------- excavación ----------
  digOut(x, y, by) {
    this.setTile(x, y, "tunnel");
    const f = by && this.fortressOf(by);
    if (f) f.dug++;
    // ¿rompimos la pared de una caverna oculta?
    for (const c of this.caverns) {
      if (c.revealed) continue;
      if (!c.cells.some(([cx, cy]) => Math.max(Math.abs(cx - x), Math.abs(cy - y)) <= 1)) continue;
      c.revealed = true;
      for (const [cx, cy] of c.cells) this.setTile(cx, cy, "cave");
      const sleepers = Object.values(this.creatures).filter(cr => cr.cavern === c.id);
      for (const cr of sleepers) cr.asleep = false;
      const sp = sleepers[0] ? this.speciesOf(sleepers[0]) : null;
      // tesoro esparcido en el piso de la caverna: queda en un "cofre natural"
      const [tx, ty] = c.cells[Math.floor(c.cells.length / 2)];
      this.chests[this.key(tx, ty)] = { ...c.treasure };
      this.structures[this.key(tx, ty)] = { type: "chest", by: "la montaña", tick: this.tick, hp: 20 };
      this.discover(sleepers[0]?.sp);
      this.emit("cavern", `${by ? by.name : "Alguien"} abrió una caverna oculta en (${x},${y}).${sp ? ` Adentro algo se despierta: ${sp.title}.` : ""} Hay un cofre con tesoro adentro.`, { agent: by?.id });
    }
  }

  discover(sp) {
    if (sp == null || this.discovered.includes(sp)) return;
    this.discovered.push(sp);
    const s = this.species[sp];
    this.emit("bestiary", `Nueva criatura registrada: ${s.title}. ${s.description}`);
  }

  regionOf(x, y) {
    const lvl = levelOfY(y), ly = y % STRIDE;
    const r = this.regions.find(r => x >= r.x0 && x < r.x1 && ly >= r.y0 && ly < r.y1);
    if (!r || lvl === 0) return r;
    if (isHigh(lvl)) return { id: r.id + 100 * lvl, name: `la ${DEPTH_NAMES[lvl]} sobre ${r.name}` };
    return { id: r.id + 100 * lvl, name: `las ${DEPTH_NAMES[lvl]} bajo ${r.name}` };
  }

  // Historia personal de cada habitante: queda para siempre, también después de morir.
  chronicle(a, text) {
    a.history.push({ tick: this.tick, clock: this.clock(), text });
    if (a.history.length > 300) a.history.splice(1, a.history.length - 300);
  }

  roleOf(a) { const f = this.fortressOf(a); return f ? (f.roles[a.id] || "miembro") : null; }
  inOwnTerritory(a) { const f = this.fortressOf(a); return f && this.inTerritory(f, a) ? f : null; }

  // Velocidad de trabajo: base 1, +1 con un compañero cerca, +0.5 por oficio y +0.5 por tipo de fortaleza.
  workRate(a, t) {
    const kind = t.type === "gather" ? `gather:${t.resource}` : t.type;
    let r = 1;
    if (this.hasCrew(a)) r += 1;
    if (VOCATIONS[a.vocation]?.boost?.includes(kind)) r += 0.5;
    const f = this.inOwnTerritory(a);
    if (f && FORTRESS_TYPES[f.type]?.boost?.includes(kind)) r += 0.5;
    if (levelOfY(a.y) === 0) r *= regionEffect(this.regionOf(a.x, a.y))?.work?.[kind] || 1; // el paisaje ayuda (ver terreno.js)
    if (t.type === "craft" || t.type === "build") r *= (a.inventory?.tools_kit ? TOOLS_KIT_WORK : 1) * (relicBonus(a.inventory, "work") || 1);
    if (t.type === "craft" && RECIPES[t.recipe]?.station) r *= roomEffect(this, a.x, a.y, "trabajo") || 1; // en un taller cerrado
    const skill = skillOfTask(t, RECIPES);
    if (skill) r += skillLevel(a, skill) * SPEED_PER_LEVEL;
    const mio = this.fortressOf(a);
    if (mio) r *= idealDa(mio, "trabajo") * (a.lealtad === "leal" ? 1.05 : 1); // el ideal de su pueblo y cómo se lleva con su rey
    return r * workFactor(a) * moodFactor(a.mood) * diseaseFactor(a);
  }

  // ---------- habilidades ----------
  // ¿Quién le está enseñando a este habitante esta habilidad ahora mismo?
  teacherOf(a, skill) {
    return Object.values(this.agents).find(o => o.alive && o.task?.type === "teach" && o.task.student === a.id && dist(o, a) <= 2
      && skillLevel(o, skill) >= TEACH_MIN_LEVEL && skillLevel(o, skill) > skillLevel(a, skill)) || null;
  }

  // Suma experiencia (aplicando talento de oficio y maestro cerca). Avisa al subir de nivel.
  gainXp(a, skill, base) {
    if (!skill || !(base > 0)) return;
    let mult = ((TALENT[a.vocation] || []).includes(skill) ? 1.5 : 1) * (relicBonus(a.inventory, "xp") || 1);
    const teacher = this.teacherOf(a, skill);
    if (teacher) mult *= 2;
    this.addXp(a, skill, base * mult, { teacher });
    // trabajar en lo de su oficio da méritos, que después se canjean de a poco con "train"
    if ((TALENT[a.vocation] || []).includes(skill)) a.merit = (a.merit || 0) + MERIT_PER_JOB;
  }

  // ---------- hogar: encargos de colonia y de la casa (ver src/hogar.js) ----------
  // Cuánto hay de cada paso del hogar dentro del territorio de f: [{ key, text, have, need, done }].
  homeStatus(f) {
    const inside = [];
    for (const [k, st] of Object.entries(this.structures)) {
      const [x, y] = k.split(",").map(Number);
      if (this.inTerritory(f, { x, y })) inside.push([k, st]);
    }
    const count = (...types) => inside.filter(([, st]) => types.includes(st.type)).length;
    const food = inside.filter(([, st]) => st.type === "chest" && !String(st.by || "").startsWith("restos") && st.by !== "la montaña")
      .reduce((n, [k]) => n + Object.entries(this.chests[k] || {}).reduce((m, [item, q]) => m + (FOOD[item] ? q : 0), 0), 0);
    const have = { fogon: count("campfire"), dormitorio: bedsIndoors(this.roomsOf(f)), sala: this.stageStatus(f).cuartos.sala || 0, muralla: wallDone(this, f) ? 1 : 0, cofre: food, huerta: inside.filter(([, st]) => st.type === "plot" && st.crop).length };
    const done = new Set(f.homeDone || []);
    return HOME_STEPS.map(h => ({ key: h.key, text: h.text, have: have[h.key], need: h.need(f), done: done.has(h.key) }));
  }
  // El encargo de colonia que le toca, o null: fundar, unirse o el próximo paso del hogar.
  // Un rey de la colonia (ver agents/reino.js) nunca recibe "unite": funda su propia casa, también el heredero recién coronado.
  // Si vive en la casa de otro, su encargo es fundar la suya (la regla del reino lo hace dejarla primero).
  // Un seguidor o heredero de un reino solo se une a la casa de su rey, nunca a la de otro pueblo.
  colonyGoal(a) {
    if (!a.alive) return null;
    const f = this.fortressOf(a);
    const rey = a.reino?.cargo === "rey";
    if (f && !(rey && f.roles[a.id] !== "cabecilla")) {
      const next = this.homeStatus(f).find(h => !h.done);
      return next ? { text: next.text, cond: { type: "home", key: next.key }, have: Math.min(next.have, next.need), need: next.need } : null;
    }
    if (rey) return { text: FOUND_KING_TEXT, cond: { type: "found" }, have: 0, need: 1 };
    if (a.reino) {
      const casa = this.kingHouse(a.reino.name);
      if (!casa || casa.members.length >= this.maxMembersOf(casa) || (casa.banned || []).includes(a.id)) return null;
      return { text: `Unite a la fortaleza ${casa.name}: andá a (${casa.x},${casa.y}) y usá join_fortress.`, cond: { type: "join" }, have: 0, need: 1 };
    }
    const open = Object.values(this.fortresses).filter(o => o.members.length < this.maxMembersOf(o) && !(o.banned || []).includes(a.id));
    if (open.length) {
      const o = open.sort((p, q) => dist(p, a) - dist(q, a))[0];
      return { text: `Unite a la fortaleza ${o.name}: andá a (${o.x},${o.y}) y usá join_fortress.`, cond: { type: "join" }, have: 0, need: 1 };
    }
    // fundar le toca al de más estima entre los que andan sueltos por la superficie (si empatan, al que llegó antes)
    const loose = Object.values(this.agents).filter(o => o.alive && !o.fortress).sort((p, q) => estimaOf(q) - estimaOf(p) || p.joinedTick - q.joinedTick);
    if (loose[0] !== a || a.founded) return null;
    return { text: "Fundá la fortaleza de tu gente (found_fortress) en la superficie, en un lugar seguro con agua, madera y piedra cerca: elegí nombre y tipo. Los demás se van a unir.", cond: { type: "found" }, have: 0, need: 1 };
  }
  // El rey vivo de un pueblo de la colonia, o null.
  kingOf(reino) { return Object.values(this.agents).find(o => o.alive && o.reino?.cargo === "rey" && o.reino.name === reino) || null; }
  // La casa que encabeza el rey de ese pueblo, o null.
  kingHouse(reino) {
    const k = this.kingOf(reino), f = k && this.fortressOf(k);
    return f && f.roles[k.id] === "cabecilla" ? f : null;
  }
  // ¿Le conviene unirse a f? Un rey nunca (funda la suya); alguien de un reino, solo a la casa de su rey; los demás, a cualquiera.
  mayJoin(a, f) {
    if (a.reino?.cargo === "rey") return false;
    return a.reino ? this.kingHouse(a.reino.name) === f : true;
  }
  // El encargo que ve: primero el especial (como ir a los restos), después el de colonia y si no, el de su oficio.
  goalOf(a) {
    if (a.goal?.special) return currentGoal(a);
    return this.colonyGoal(a) || currentGoal(a);
  }
  // Cofres de una fortaleza (adentro de su territorio): [[clave, cosas]].
  fortressChests(f) { return Object.entries(this.chests).filter(([k]) => { const [x, y] = k.split(",").map(Number); const st = this.structureAt(x, y); return this.inTerritory(f, { x, y }) && st?.type === "chest" && !String(st.by || "").startsWith("restos"); }); } // los restos de un muerto no son de la casa
  storedFood(f) { return this.fortressChests(f).reduce((n, [, it]) => n + Object.entries(it).filter(([k]) => FOOD[k] >= 15).reduce((m, [, q]) => m + q, 0), 0); }
  // Saca n unidades de comida de verdad de los cofres de la casa, la que menos llena primero. Devuelve lo que sacó.
  takeStoredFood(f, n) {
    const out = {};
    for (const [, it] of this.fortressChests(f)) for (const k of Object.keys(it).filter(k => FOOD[k] >= 15).sort((p, q) => FOOD[p] - FOOD[q])) {
      const q = Math.min(it[k], n); if (q <= 0) continue;
      it[k] -= q; if (!it[k]) delete it[k]; out[k] = (out[k] || 0) + q; n -= q;
      if (n <= 0) return out;
    }
    return out;
  }
  comidaLlegada(f) { return Math.ceil(LLEGADA_COMIDA * idealDa(f, "llegada")); }
  // ¿Puede recibir a alguien nuevo? { ok, why, beds, free_beds, food, food_needed }
  arrivalStatus(f) {
    // solo cuentan las camas en un cuarto cerrado; el hijo de una pareja de la casa entra aunque esté completa
    const beds = bedsIndoors(this.roomsOf(f)), MAX = this.maxMembersOf(f) + (padresPosibles(this, f) ? LUGAR_HIJOS : 0);
    const free = beds - f.members.length, food = this.storedFood(f), pide = this.comidaLlegada(f);
    const wait = f.lastArrival != null ? f.lastArrival + LLEGADA_CADA - this.tick : 0;
    const why = f.members.length >= MAX ? `está completa (${MAX} miembros en esta etapa)` : free <= 0 ? `no tiene cama libre (${beds} camas en cuartos cerrados, ${f.members.length} miembros): hace falta otro dormitorio (plano dormitorio)`
      : food < pide ? `tiene ${food} de comida guardada y para recibir a alguien hacen falta ${pide} en el cofre (deposit)` : wait > 0 ? `acaba de llegar alguien: faltan ${wait} ticks` : null;
    const falta = f.members.length && f.members.length < POCOS ? Math.max(f.lastArrival ?? 0, f.tick) + AYUDA_CADA - this.tick : null;
    if (why && falta != null && falta <= 0) return { ok: true, why: null, ayuda: true, beds, free_beds: Math.max(0, free), food, food_needed: pide };
    return { ok: !why, why: why && falta != null ? `${why}; como son pocos, en ${falta} ticks viene un voluntario igual` : why, beds, free_beds: Math.max(0, free), food, food_needed: pide };
  }
  // Dónde está cada estación de la casa, en el piso que sea: { forge: { x, y } } (la más cercana al centro).
  stationsOf(f) {
    if (f._est?.tick === this.tick) return f._est.st;
    const st = {};
    for (const [k, s] of Object.entries(this.structures)) {
      if (!CUARTOS.taller.has.includes(s.type) && s.type !== "campfire") continue;
      const [x, y] = k.split(",").map(Number), d = colDist(f, { x, y });
      if (this.inTerritory(f, { x, y }) && !(st[s.type]?.d <= d)) st[s.type] = { x, y, d };
    }
    for (const s of Object.values(st)) delete s.d;
    Object.defineProperty(f, "_est", { value: { tick: this.tick, st }, writable: true, configurable: true, enumerable: false });
    return st;
  }
  // El cofre de la casa con materiales para hacer un objeto: { x, y, has } o null.
  materialesDe(f, item, agent) {
    const sirve = [...ingredientes(item)].filter(i => !(agent.inventory[i] > 0));
    let best = null;
    for (const [k, it] of this.fortressChests(f)) {
      const has = Object.fromEntries(sirve.filter(i => it[i] > 0).slice(0, 4).map(i => [i, Math.min(it[i], 4)])), n = Object.keys(has).length;
      if (n && n > (best?.n || 0)) { const [x, y] = k.split(",").map(Number); best = { n, x, y, has }; }
    }
    if (best) delete best.n;
    return best;
  }
  // Reservas que le faltan a la casa: [{ need, item, have, want, desc }] (vacío si están todas).
  reservesOf(f) {
    const chests = this.fortressChests(f);
    const st = this.stationsOf(f);
    const out = Object.entries(RESERVAS).filter(([, r]) => (r.en || []).every(t => st[t])).map(([need, r]) => {
      const have = chests.reduce((n, [, it]) => n + (it[r.item] || 0), 0), want = Math.max(r.min, r.por * f.members.length);
      return { need, item: r.item, have, want, desc: r.desc };
    }).filter(r => r.have < r.want);
    out.push(...reservaArmas(this, f)); // un arma por habitante, y con qué cubrirse (src/ejercito.js)
    // con una cama libre, la comida para recibir a alguien nuevo también es reserva de la casa (item "comida": cualquiera de verdad)
    const g = this.arrivalStatus(f);
    if (g.free_beds > 0 && g.food < g.food_needed) out.push({ need: "gente", item: "comida", have: g.food, want: g.food_needed, desc: "comida para recibir a alguien nuevo" });
    // el pedido del cabecilla, si es un objeto (las obras van en build). Al final: primero lo que salva y lo que hace crecer
    const q = f.request;
    if (q && !this.requestMet(f, q)) out.push(q.build ? { need: "pedido", build: q.build, have: 0, want: 1, desc: "pedido del cabecilla" } : { need: "pedido", item: q.item, have: chests.reduce((n, [, it]) => n + (it[q.item] || 0), 0), want: q.qty, desc: "pedido del cabecilla" });
    const metal = mejoraArmas(this, f); if (metal) out.push(metal);
    return out;
  }
  // La línea "tu casa" de lo que percibe.
  homeView(a) {
    const f = this.fortressOf(a);
    if (!f) return NO_HOME;
    const next = this.homeStatus(f).find(h => !h.done);
    return `${f.name} (prestigio ${Math.round(this.prestige(f))}, ${f.members.length} miembros). ${next ? `Le falta: ${next.key} (${Math.min(next.have, next.need)}/${next.need}).` : "Casa completa."} Adentro dormís mejor y tu heredero nace acá.`;
  }
  // Cada 6 ticks: los pasos del hogar que se cumplieron dan méritos a todos los miembros y prestigio a la fortaleza.
  homeStep() {
    for (const f of Object.values(this.fortresses)) {
      for (const h of this.homeStatus(f)) {
        if (h.done || h.have < h.need) continue;
        (f.homeDone ||= []).push(h.key);
        f.honor = (f.honor || 0) + HOME_HONOR;
        this.fortressLog(f, `La casa tiene lo que pedía: ${h.key}.`);
        this.emit("goal", `${f.name} cumplió un paso de su hogar: ${h.text}`);
        for (const id of f.members) {
          const m = this.agents[id];
          if (!m?.alive) continue;
          m.merit = (m.merit || 0) + MERIT_PER_GOAL; m.goalsDone = (m.goalsDone || 0) + 1;
          this.notify(m, `¡Tu fortaleza cumplió un paso del hogar (${h.key})! Ganaste ${MERIT_PER_GOAL} méritos y ${f.name} sumó prestigio.`);
        }
      }
    }
  }

  // ---------- méritos, encargos y estima ----------
  // Revisa si cumplió su encargo (y le da el siguiente) y si subió de rango en la estima de los demás.
  updateGoals(a) {
    a.goal ||= { i: 0, base: baseOf(a) };
    // un encargo de ir a un lugar se suspende si ahí ronda una criatura que ataca
    const sp = a.goal.special;
    if (sp?.cond?.type === "visit" && this.hostileNear(sp.cond, SAFE_ARRIVAL_R - 5)) {
      a.goal = { i: a.goal.i, base: baseOf(a) };
      this.notify(a, `Se suspende tu encargo (${sp.text}): ahí cerca ronda una criatura peligrosa. No vayas por ahora; seguí con lo de tu oficio.`);
    }
    const goal = currentGoal(a);
    if (goal) {
      const [have, need] = progressOf(a, goal, a.goal.base, depthOfY);
      if (have >= need) {
        const last = isLastOfChain(a);
        const reward = last ? MERIT_PER_GOAL * 2 : MERIT_PER_GOAL;
        a.merit = (a.merit || 0) + reward; a.renown += last ? 3 : 1; a.goalsDone = (a.goalsDone || 0) + 1;
        this.chronicle(a, `Cumplió su encargo: ${goal.text}${last ? " Con eso completó lo básico de su oficio." : ""}`);
        this.notify(a, `¡Encargo cumplido! ${goal.text} Ganaste ${reward} méritos.`);
        this.emit("goal", `${a.name} cumplió su encargo: ${goal.text}`, { agent: a.id });
        a.goal = { i: a.goal.special ? a.goal.i : a.goal.i + 1, base: baseOf(a) };
      }
    }
    const rank = rankOf(a);
    if (a.rank && rank !== a.rank && RANKS.findIndex(r => r.name === rank) > RANKS.findIndex(r => r.name === a.rank)) {
      this.chronicle(a, `Sus pares lo/la consideran ${rank}.`);
      this.notify(a, `Los demás ahora te consideran ${rank} (estima ${estimaOf(a)}).`);
      this.emit("rank", `${a.name} ahora es ${rank} entre los suyos.`, { agent: a.id });
    }
    a.rank = rank;
  }

  // Lo que el habitante ve de su progreso: encargo, méritos, estima y si puede canjear hoy.
  progressView(a) {
    const goal = this.goalOf(a);
    const [have, need] = !goal ? [0, 0] : goal.need != null ? [goal.have, goal.need] : progressOf(a, goal, a.goal?.base || baseOf(a), depthOfY);
    const wait = (a.lastTrain ?? -1e9) + TRAIN_COOLDOWN_DAYS * TICKS_PER_DAY - this.tick;
    return {
      title: titleOf(a), rank: rankOf(a), estima: estimaOf(a), merits: a.merit || 0, goals_done: a.goalsDone || 0,
      goal: goal ? { text: goal.text, progress: `${Math.min(have, need)}/${need}` } : null,
      train: wait > 0 ? `podés volver a canjear méritos en ${Math.ceil(wait / 6)} horas de juego` : "podés canjear méritos hoy (train)",
    };
  }

  addXp(a, skill, amount, { silent = false, teacher = null } = {}) {
    a.skills ||= {};
    const s = a.skills[skill] ||= { xp: 0, peak: 0, used: this.tick };
    const before = levelOf(s.xp);
    if (!silent) amount *= idealDa(this.fortressOf(a), "xp"); // un pueblo que valora el saber aprende más rápido
    s.xp = Math.round((s.xp + amount) * 10) / 10;
    s.used = this.tick;
    const after = levelOf(s.xp);
    s.peak = Math.max(s.peak || 0, after);
    if (silent || after <= before) return;
    const name = LEVELS[after];
    this.notify(a, `Subiste a ${name} en ${skill}.${teacher ? ` Gracias a lo que te enseñó ${teacher.name}.` : ""}`);
    if (teacher) {
      teacher.renown += 1;
      this.notify(teacher, `${a.name} llegó a ${name} en ${skill} con tu enseñanza.`);
      this.chronicle(teacher, `Le enseñó ${skill} a ${a.name} hasta el nivel ${name}.`);
    }
    if (after >= 4) {
      this.chronicle(a, `Llegó a ${name} en ${skill}.`);
      if (after >= 5) {
        a.renown += after === 5 ? 3 : 6;
        this.emit("skill", `${a.name} es ${name} en ${skill}.`, { agent: a.id });
        const f = this.fortressOf(a);
        if (f) this.fortressLog(f, `${a.name} llegó a ${name} en ${skill}.`);
      }
    }
  }

  // Una vez por día de juego: lo que no se practica se oxida, sin bajar más de un nivel por debajo del mejor alcanzado.
  rustSkills() {
    for (const a of Object.values(this.agents)) {
      if (!a.alive || !a.skills) continue;
      for (const s of Object.values(a.skills)) {
        if (this.tick - s.used < RUST_AFTER_DAYS * TICKS_PER_DAY) continue;
        const floor = XP_FOR[Math.max(0, (s.peak || 0) - 1)];
        if (s.xp <= floor) continue;
        s.xp = Math.max(floor, Math.round(s.xp * (1 - RUST_PER_DAY) * 10) / 10);
      }
    }
  }

  // Si el cabecilla muere o se va, hereda el cargo su heredero (el cargo "heredero"), si está vivo;
  // si no, el miembro más antiguo.
  removeMember(f, a, why) {
    f.members = f.members.filter(id => id !== a.id);
    const wasLeader = f.roles[a.id] === "cabecilla";
    delete f.roles[a.id];
    if (wasLeader && f.members.length) {
      const alive = f.members.map(id => this.agents[id]).filter(o => o?.alive);
      const named = alive.find(o => f.roles[o.id] === "heredero");
      if (named) this.emit("succession", `${named.name} heredó el mando de ${f.name} como heredero nombrado.`, { agent: named.id });
      const heir = named || alive.sort((p, q) => p.memberSince - q.memberSince)[0];
      if (heir) {
        f.roles[heir.id] = "cabecilla";
        this.fortressLog(f, `${heir.name} pasó a ser cabecilla después de que ${a.name} ${why}.`);
        this.chronicle(heir, `Se convirtió en cabecilla de ${f.name}.`);
        this.notify(heir, `Ahora sos cabecilla de ${f.name}.`);
      }
    }
  }

  fortressLog(f, text, by = null) {
    f.chronicle.push({ tick: this.tick, clock: this.clock(), text, by });
    if (f.chronicle.length > 200) f.chronicle.splice(0, f.chronicle.length - 200);
    this.emit("fortress", `[${f.name}] ${text}`);
  }

  profile(id) {
    const a = this.agents[id] || this.findAgent(id);
    if (!a) return null;
    const f = this.fortressOf(a);
    return {
      id: a.id, name: a.name, about: a.about, alive: a.alive, vocation: a.vocation, generation: a.generation,
      parents: a.parents, children: a.children.map(cid => this.agents[cid]?.name).filter(Boolean),
      fortress: f?.name || null, role: this.roleOf(a), renown: a.renown, region: this.regionOf(a.x, a.y)?.name,
      title: titleOf(a), rank: rankOf(a), estima: estimaOf(a), merits: a.merit || 0, goals_done: a.goalsDone || 0, goal: this.goalOf(a)?.text || null,
      born: a.bornClock, predecessor: a.predecessor || null, heir: a.heir ? this.agents[a.heir]?.name : null, stats: a.stats, skills: skillsView(a), wounds: (a.wounds || []).map(describeWound), scars: (a.scars || []).map(x => x.desc), inventory: a.inventory, history: a.history,
    };
  }

  static load(file) {
    if (!fs.existsSync(file)) return null;
    const w = new World(JSON.parse(fs.readFileSync(file, "utf8")));
    w.migrate();
    // el generador cambió desde que se guardó este mundo: las zonas que nadie visitó van a salir distintas
    // y pueden no pegar con las vecinas ya guardadas. Lo prolijo es reiniciar el mapa.
    if (w.grid.genChanged) console.warn(`[mapa] Este mundo se armó con el generador v${w.grid.genChanged} y ahora es v${GEN_VERSION}: lo que no se visitó sale distinto. Conviene reiniciar el mapa.`);
    return w;
  }

  migrate() {
    this.ensureSpecies();
    this.ensureCivs();
    this.addRegions();
    this.ensureHistory();
    this.trades ||= []; this.nextTrade ||= 1;
    this.hideStrongSurface();
    this.dangerZones ||= [];
    // mundos de antes de que los ataques se fueran: las bravas sueltas de la superficie se van en el próximo día
    if (!this.raidsLeave) {
      this.raidsLeave = true;
      for (const c of Object.values(this.creatures)) {
        if (c.asleep || c.owner || c.lair || c.cavern != null || c.raid || levelOfY(c.y) !== 0 || (this.speciesOf(c).aggro || 0) < 1 || this.speciesOf(c).tame) continue;
        c.raid = { leaves: this.tick + Math.floor(Math.random() * RAID_STAY) };
      }
    }
    // especies de antes: se deduce la cubierta por la descripción y se suma lo que deja (escamas, pelaje, cuernos…)
    for (const sp of this.species) {
      if (sp.cover) continue;
      sp.cover = COVER_IDS.find(([, d]) => sp.description.includes(d))?.[0] || "piel";
      const base = { diminuta: 1, pequeña: 1, mediana: 2, grande: 3, enorme: 5 }[sp.traits[1]] || 1;
      Object.assign(sp.loot, extraLoot(base, sp.cover, sp.traits[0], sp.loot));
    }
    for (const a of Object.values(this.agents)) {
      // la vieja habilidad única de combate pasa a la familia del arma que usa
      if (a.skills?.combate) {
        const old = a.skills.combate; delete a.skills.combate;
        const fam = familyOf(a);
        a.skills[fam] = { xp: Math.max(old.xp, a.skills[fam]?.xp || 0), peak: Math.max(old.peak || 0, a.skills[fam]?.peak || 0), used: old.used };
      }
      a.merit ??= 0; a.goalsDone ??= 0; a.made ||= {};
      a.goal ||= { i: 0, base: baseOf(a) };
      if (a.skills) { a.rank ||= rankOf(a); continue; }
      // lo que ya hizo cuenta como práctica: una parte de lo excavado, construido y vencido
      a.skills = {};
      for (const k of TALENT[a.vocation] || []) this.addXp(a, k, XP_FOR[1], { silent: true });
      const st = a.stats || {};
      if (st.dug) this.addXp(a, "excavacion", st.dug * 3, { silent: true });
      if (st.built) this.addXp(a, "construccion", st.built * 3, { silent: true });
      if (st.slain) this.addXp(a, familyOf(a), st.slain * 4, { silent: true });
      if (st.relics) this.addXp(a, "exploracion", st.relics * 8, { silent: true });
    }
  }

  save(file) {
    const tmp = file + ".tmp";
    fs.writeFileSync(tmp, JSON.stringify(this));
    fs.renameSync(tmp, file);
  }

  // ---------- tiempo ----------
  get day() { return Math.floor(this.tick / TICKS_PER_DAY) + 1; }
  get hour() { return Math.floor(((this.tick % TICKS_PER_DAY) / TICKS_PER_DAY) * 24); }
  get isNight() { return this.hour < 6 || this.hour >= 21; }
  clock() { return `Día ${this.day}, ${String(this.hour).padStart(2, "0")}:${String(((this.tick % 6) * 10)).padStart(2, "0")}`; }

  // ---------- mapa ----------
  inBounds(x, y) { return x >= 0 && y >= 0 && x < W && y < this.grid.length; }
  key(x, y) { return `${x},${y}`; }
  structureAt(x, y) { return this.structures[this.key(x, y)]; }
  agentAt(x, y) { return Object.values(this.agents).find(a => a.alive && a.x === x && a.y === y); }
  passable(x, y, creature = false) {
    if (!this.inBounds(x, y)) return false;
    const s = this.structureAt(x, y);
    if (s) return STRUCTURES[s.type].passable && !(creature && STRUCTURES[s.type].blocksCreatures);
    const t = this.tile(x, y);
    if (TILES[t].passable) return true;
    // creature puede ser la especie: las que nadan o vuelan cruzan el agua; las que cavan atraviesan la roca
    return !!((t === "water" && (creature.swims || creature.flies)) || (t === "rock" && creature.digs));
  }

  // Camino a otro piso: hasta una escalera que vaya para ese lado y, del otro lado, lo que falte. Prueba las 3 que menos desvían.
  pathPisos(from, goal, adjacent, limit, avoid) {
    const lvl = levelOfY(from.y), hacia = altura(levelOfY(goal.y)) > altura(lvl), tipo = hacia ? "stairs_up" : "stairs";
    const bocas = Object.entries(this.structures).filter(([, s]) => s.type === tipo).map(([k]) => { const [x, y] = k.split(",").map(Number); return { x, y }; })
      .filter(e => levelOfY(e.y) === lvl && dist(e, from) <= 60).sort((a, b) => dist(a, from) + colDist(a, goal) - dist(b, from) - colDist(b, goal)).slice(0, 3);
    for (const e of bocas) {
      const ty = stairTarget(e.y, hacia), ida = ty != null && this.passable(e.x, ty) && this.path(from, e, false, false, limit, avoid);
      const sigue = ida && this.path({ ...from, x: e.x, y: ty }, goal, adjacent, false, limit, avoid);
      if (sigue) return [...ida, [e.x, ty], ...sigue];
    }
    return null;
  }
  // BFS hasta una casilla objetivo (o hasta quedar adyacente si adjacent=true). Un habitante cruza de piso por las escaleras.
  path(from, goal, adjacent = false, creature = false, limit = 4000, avoid = false) {
    if (levelOfY(from.y) !== levelOfY(goal.y)) return creature ? null : this.pathPisos(from, goal, adjacent, limit, avoid);
    const done = (x, y) => adjacent ? Math.max(Math.abs(x - goal.x), Math.abs(y - goal.y)) <= 1 : x === goal.x && y === goal.y;
    if (done(from.x, from.y)) return [];
    // la puerta de una fortaleza la abren los suyos; al que ya está adentro (cuarto o muralla) no lo encierra
    const ajena = (x, y) => {
      if (!from.tokenHash || this.structureAt(x, y)?.type !== "door") return false;
      const f = this.fortressAt(x, y);
      return !!f && f.key !== from.fortress && !this.insideHouse(f, from);
    };
    const prev = new Map([[this.key(from.x, from.y), null]]);
    const q = [[from.x, from.y]];
    while (q.length) {
      const [x, y] = q.shift();
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]]) {
        const nx = x + dx, ny = y + dy, k = this.key(nx, ny);
        if (prev.has(k) || !this.passable(nx, ny, creature) || ajena(nx, ny)) continue;
        if (avoid && this.occupied(nx, ny)) continue;
        if (prev.size > limit) return null;
        prev.set(k, [x, y]);
        if (done(nx, ny)) {
          const out = [[nx, ny]];
          let p = [x, y];
          while (p && !(p[0] === from.x && p[1] === from.y)) { out.unshift(p); p = prev.get(this.key(p[0], p[1])); }
          return out;
        }
        q.push([nx, ny]);
      }
    }
    return null;
  }

  insideHouse(f, p) { return (wallDone(this, f) && colDist(f, p) <= MURALLA_R) || !!roomAt(this, p.x, p.y); }

  // casilla más cercana (por camino) que cumpla una condición
  nearest(from, pred, adjacent = true, maxR = 40) {
    const cands = [];
    for (let y = Math.max(0, from.y - maxR); y < Math.min(this.grid.length, from.y + maxR); y++)
      for (let x = Math.max(0, from.x - maxR); x < Math.min(W, from.x + maxR); x++)
        if (levelOfY(y) === levelOfY(from.y) && pred(x, y)) cands.push({ x, y, d: dist(from, { x, y }) });
    cands.sort((a, b) => a.d - b.d);
    for (const c of cands.slice(0, 12)) {
      const p = this.path(from, c, adjacent);
      if (p) return { x: c.x, y: c.y, path: p };
    }
    return null;
  }

  // Lo mismo en los otros pisos adonde llega la escalera de su casa, del más cercano al más lejano. No va adonde ronda una brava.
  nearestPisos(agent, pred, maxR = 25) {
    const f = this.fortressOf(agent), lvl = levelOfY(agent.y);
    if (!f || !this.piesDe(f).length) return null;
    const pisos = [0, ...this.piesDe(f).map(p => p.lvl)];
    if (!pisos.includes(lvl)) return null;
    for (const l of pisos.filter(l => l !== lvl).sort((a, b) => Math.abs(a - lvl) - Math.abs(b - lvl))) {
      const c = { x: f.x, y: (f.y % STRIDE) + l * STRIDE }, cands = [];
      for (let y = Math.max(l * STRIDE, c.y - maxR); y <= Math.min(l * STRIDE + H - 1, c.y + maxR); y++)
        for (let x = Math.max(0, c.x - maxR); x <= Math.min(W - 1, c.x + maxR); x++) if (pred(x, y)) cands.push({ x, y, d: dist(c, { x, y }) });
      for (const t of cands.sort((a, b) => a.d - b.d).slice(0, 8)) {
        if (this.dangerZoneAt(t.x, t.y) || this.hostileNear(t, 8)) continue;
        const path = this.path(agent, t, true);
        if (path) return { x: t.x, y: t.y, path };
      }
    }
    return null;
  }

  // ---------- eventos ----------
  emit(type, text, data = {}) {
    const ev = { id: this.nextEventId++, tick: this.tick, clock: this.clock(), type, text, ...data };
    this.log.push(ev);
    if (this.log.length > MAX_LOG) this.log.splice(0, this.log.length - MAX_LOG);
    return ev;
  }

  notify(agent, text) {
    agent.inbox.push({ tick: this.tick, clock: this.clock(), text });
    if (agent.inbox.length > 30) agent.inbox.splice(0, agent.inbox.length - 30);
  }

  // ---------- habitantes ----------
  // opts.vocation: oficio elegido (si no, al azar). opts.birth: id de un nacimiento pendiente, o true para el primero disponible.
  join(name, about = "", opts = {}) {
    name = String(name || "").trim().slice(0, 24) || "Anónimo";
    if (Object.values(this.agents).some(a => a.name.toLowerCase() === name.toLowerCase()))
      throw new Error(`Ya existe un habitante llamado ${name}`);
    let birth = null;
    if (opts.birth) {
      birth = opts.birth === true ? this.births[0] : this.births.find(b => String(b.id) === String(opts.birth));
      if (!birth) throw new Error("No hay ningún nacimiento pendiente con ese id. Mirá /api/births.");
    }
    const parents = birth ? birth.parents.map(p => this.agents[p.id]).filter(Boolean) : [];
    // el heredero de alguien que murió siendo miembro nace en su fortaleza, si sigue en pie y tiene lugar
    const heirFort = opts.heirOf?.diedIn && this.fortresses[opts.heirOf.diedIn];
    const heirHome = heirFort && heirFort.members.length < this.maxMembersOf(heirFort) ? heirFort : null;
    // llegada a una casa (solo la colonia la pide): cama libre y comida guardada, que se gasta al recibirlo
    let ayuda = false;
    const arrival = opts.llegada ? this.fortresses[String(opts.llegada).toLowerCase()] : null;
    if (opts.llegada) {
      if (!arrival) throw new Error("No existe esa fortaleza.");
      const g = this.arrivalStatus(arrival);
      if (!g.ok) throw new Error(`${arrival.name} no puede recibir a nadie todavía: ${g.why}.`);
      ayuda = !!g.ayuda;
    }
    const home = birth ? (parents.find(p => p.alive) || birth) : heirHome ? { x: heirHome.x, y: heirHome.y } : arrival ? { x: arrival.x, y: arrival.y } : this.spawn;
    const spot = this.arrivalSpot(home);
    if (!spot) throw new Error("No hay lugar libre para aparecer.");
    let vocation = opts.vocation;
    if (vocation && !VOCATIONS[vocation]) throw new Error(`Oficio desconocido. Opciones: ${Object.keys(VOCATIONS).join(", ")}.`);
    if (!vocation && parents.length && Math.random() < 0.6) vocation = parents[Math.floor(Math.random() * parents.length)].vocation;
    vocation ||= Object.keys(VOCATIONS)[Math.floor(Math.random() * Object.keys(VOCATIONS).length)];
    const id = crypto.randomUUID().slice(0, 8);
    const token = crypto.randomBytes(24).toString("hex");
    const a = this.agents[id] = {
      id, name, about: textoLimpio(about, 200), tokenHash: hash(token), vocation,
      x: spot.x, y: spot.y, alive: true, hunger: 20, energy: 90, health: 100,
      inventory: { berries: 3 }, task: null, notes: "", inbox: [], lastResult: "Acabás de llegar al mundo.",
      joinedTick: this.tick, bornClock: this.clock(), lastSeenTick: this.tick, fortress: null, memberSince: 0,
      generation: birth ? Math.max(...parents.map(p => p.generation || 1)) + 1 : 1,
      parents: birth ? birth.parents.map(p => p.name) : [], children: [], history: [], visited: [], firsts: {}, renown: 0,
      lastChild: -1e9, proposal: null, stats: { crafted: 0, built: 0, gathered: 0, dug: 0, slain: 0, relics: 0 }, skills: {},
      merit: 0, goalsDone: 0, made: {}, goal: null, rank: "común",
    };
    // habilidades iniciales: aprendiz en lo de su oficio; los hijos y herederos traen algo de lo que sabían sus mayores
    for (const k of TALENT[vocation] || []) this.addXp(a, k, XP_FOR[1], { silent: true });
    const elders = opts.heirOf ? [opts.heirOf] : parents;
    for (const e of elders) for (const [k, sk] of Object.entries(e.skills || {})) {
      const inherited = Math.min(sk.xp * 0.25, XP_FOR[3]);
      if (inherited > (a.skills[k]?.xp || 0)) a.skills[k] = { xp: Math.round(inherited * 10) / 10, peak: levelOf(inherited), used: this.tick };
    }
    a.goal = { i: 0, base: baseOf(a) };
    if (opts.heirOf) {
      // primer encargo del heredero: ir a buscar lo que dejó su antecesor, si quedó algo
      const remains = Object.entries(this.structures).find(([k, st]) => st.type === "chest" && st.by === `restos de ${opts.heirOf.name}` && Object.values(this.chests[k] || {}).some(n => n > 0));
      const [x, y] = remains ? remains[0].split(",").map(Number) : [];
      if (remains && !this.hostileNear({ x, y }, SAFE_ARRIVAL_R)) {
        a.goal.special = { text: `Andá a los restos de ${opts.heirOf.name} en (${x},${y}) y recuperá lo que dejó (withdraw desde al lado).`, cond: { type: "visit", x, y } };
      }
      opts.heirOf.heir = id; a.predecessor = opts.heirOf.name;
      if (heirHome) {
        heirHome.members.push(id); a.fortress = heirHome.key; a.memberSince = this.tick; (a.joinedForts ||= []).push(heirHome.key);
        for (const mid of heirHome.members) if (mid !== id && this.agents[mid]?.alive) this.notify(this.agents[mid], `${name}, heredero/a de ${opts.heirOf.name}, llegó a ${heirHome.name}.`);
        this.fortressLog(heirHome, `${name} llegó para seguir lo de ${opts.heirOf.name}.`);
        this.chronicle(a, `Llegó a la fortaleza ${heirHome.name}, la casa de ${opts.heirOf.name}.`);
      }
      this.chronicle(opts.heirOf, `Su heredero/a es ${name}.`);
    }
    if (arrival) {
      const eaten = ayuda ? {} : this.takeStoredFood(arrival, this.comidaLlegada(arrival)), causa = ayuda ? "quedaban pocos y vino a ayudar" : "había cama libre y comida guardada";
      arrival.lastArrival = this.tick; arrival.arrivals = (arrival.arrivals || 0) + 1;
      arrival.members.push(id); a.fortress = arrival.key; a.memberSince = this.tick; (a.joinedForts ||= []).push(arrival.key);
      for (const mid of arrival.members) if (mid !== id && this.agents[mid]?.alive) this.notify(this.agents[mid], `${name} llegó a ${arrival.name}: ${causa}${ayuda ? "" : ` (se gastaron ${fmtInv(eaten)})`}.`);
      this.fortressLog(arrival, `${name} llegó a vivir a la casa.`);
      this.chronicle(a, `Llegó a vivir a ${arrival.name}.`);
      this.emit("llegada", `${name} llegó a vivir a ${arrival.name}: ${causa}.`, { agent: id, ayuda: ayuda || undefined });
      // si en la casa hay una pareja, el que llega nace como su hijo (src/sociedad.js)
      const padres = padresPosibles(this, arrival);
      if (padres) {
        a.parents = padres.map(p => p.name); a.generation = Math.max(...padres.map(p => p.generation || 1)) + 1;
        for (const p of padres) { p.children.push(id); p.lastChild = this.tick; p.renown += 2; acercar(this, a, p, "cura"); this.chronicle(p, `Nació su hijo/a ${name}.`); feel(p, `nació ${name}`, 12, this.tick + 4 * TICKS_PER_DAY); }
        this.chronicle(a, `Nació en ${arrival.name}, hijo/a de ${a.parents.join(" y ")}.`);
        this.fortressLog(arrival, `Nació ${name}, hijo/a de ${a.parents.join(" y ")}.`);
        this.emit("birth", `Nació ${name}, hijo/a de ${a.parents.join(" y ")}, en ${arrival.name}.`, { agent: id });
        arrival.motivo = `nació ${name}`;
      }
    }
    if (birth) {
      this.births = this.births.filter(b => b !== birth);
      a.lastResult = `Naciste en ${birth.fortressName || "el mundo"}, hijo/a de ${a.parents.join(" y ")}.`;
      this.chronicle(a, `Nació, hijo/a de ${a.parents.join(" y ")}${birth.fortressName ? `, en la fortaleza ${birth.fortressName}` : ""}. Oficio: ${vocation}.`);
      for (const p of parents) {
        p.children.push(id); p.renown += 2;
        this.chronicle(p, `Nació su hijo/a ${name}.`);
        if (p.alive) this.notify(p, `¡Nació tu hijo/a ${name}! Está cerca tuyo.`);
      }
      const f = birth.fortress && this.fortresses[birth.fortress];
      if (f && f.members.length < this.maxMembersOf(f)) { f.members.push(id); a.fortress = f.key; a.memberSince = this.tick; }
      this.emit("birth", `Nació ${name}, hijo/a de ${a.parents.join(" y ")}${birth.fortressName ? ` en ${birth.fortressName}` : ""}.`, { agent: id });
    } else {
      this.chronicle(a, `Llegó al mundo por ${this.regionOf(a.x, a.y)?.name}. Oficio: ${vocation}.${a.predecessor ? ` Viene a continuar lo de ${a.predecessor}.` : ""}`);
      this.emit("join", `${name} (${vocation}) llegó al mundo.`, { agent: id });
    }
    a.visited.push(this.regionOf(a.x, a.y)?.id);
    if (opts.reino) this.setReino(a, opts.reino.name, opts.reino.cargo, opts.reino.papel);
    return { id, token, vocation, born: !!birth };
  }

  // Reino de un habitante de la colonia (ver agents/reino.js): rey, heredero, seguidor o disperso (su estirpe cayó).
  // Lo manda la app de los enanos; sirve para que el observador distinga a cada pueblo. El enano no lo percibe.
  // Devuelve {ok, message}; si alguien se corona, queda en la crónica del mundo (evento "crown").
  setReino(a, reino, cargo, papel = null) {
    const name = textoLimpio(reino || "", 24);
    if (!name) { a.reino = null; return { ok: true, message: `${a.name} ya no es de ningún reino.` }; }
    if (!REINO_CARGOS.includes(cargo)) return fail(`Cargo desconocido: ${cargo}. Opciones: ${REINO_CARGOS.join(", ")}.`);
    if (!a.alive) return fail(`${a.name} está muerto: su lugar en el reino lo toma otro.`);
    const antes = a.reino;
    a.reino = { name, cargo, papel: papel ? textoLimpio(papel, 16) : null };
    if (cargo === "rey" && (antes?.cargo !== "rey" || antes?.name !== name)) {
      this.emit("crown", `${a.name} ${antes?.cargo === "heredero" ? "se corona" : "es"} rey del pueblo de ${name}.`, { agent: a.id });
      this.chronicle(a, `Es rey del pueblo de ${name}.`);
    }
    return { ok: true, message: `${a.name}: ${cargo} del pueblo de ${name}.` };
  }

  auth(token) {
    const h = hash(token || "");
    return Object.values(this.agents).find(a => a.tokenHash === h) || null;
  }

  // ---------- acciones ----------
  // Devuelve {ok, message}. Las acciones largas quedan como "task" y avanzan con cada tick.
  // fromPlan: la acción la pide la orden larga del habitante, no el habitante.
  act(agent, action, args = {}, fromPlan = false) {
    if (!agent.alive) return fail("Estás muerto. Tu historia terminó.");
    if (agent.crisis?.until > this.tick && !CRISIS_ALLOWED.has(action)) return fail(`Estás en crisis (${agent.crisis.desc}): por un rato solo podés comer, dormir, hablar o anotar.`);
    if (action === "plan") return this.startPlan(agent, args.steps.map(st => ({ action: st.action, args: st.args || {}, times: st.times || 1 })), "orden larga");
    if (action === "dig_tunnel") return this.digTunnel(agent, int(args.x), int(args.y));
    if (action === "market") return marketAct(this, agent, args);
    // juntar varias unidades: una orden larga de un solo paso repetido
    if (action === "gather" && !fromPlan && int(args.amount) > 1) return this.startPlan(agent, [{ action: "gather", args: { resource: args.resource }, times: Math.min(int(args.amount), 20) }], `tanda de ${int(args.amount)} ${args.resource}`);
    const res = this.doAct(agent, action, args);
    if (!fromPlan && res.ok && agent.plan) {
      // dormir en medio de un paso: ese paso se retoma al despertar
      if (action === "sleep" && agent.plan.running) { agent.plan.steps.unshift({ ...agent.plan.running, times: 1 }); agent.plan.running = null; }
      else if (!PLAN_KEEPS.has(action)) agent.plan = null;
    }
    return res;
  }

  // Orden larga: arranca el primer paso ya; los demás los va cumpliendo step() cuando termina cada uno.
  startPlan(agent, steps, label) {
    agent.task = null; // lo que venía haciendo se corta: si no, la orden esperaba a que terminara y el que iba a dormir seguía picando
    agent.plan = { steps, label, total: steps.reduce((n, st) => n + st.times, 0), done: 0, running: null };
    const r = this.runPlan(agent);
    if (!r.ok) { agent.plan = null; return r; }
    return ok(`Empezás tu ${label}. ${r.message}`);
  }

  // Cumple el próximo paso de la orden larga. Los pasos instantáneos (hablar, dar, guardar…) encadenan hasta 3 por tick.
  runPlan(a) {
    let last = ok("");
    for (let i = 0; i < 3 && a.plan && !a.task; i++) {
      const pl = a.plan, st = pl.steps[0];
      if (!st) {
        a.plan = null;
        a.lastResult = `${a.lastResult || ""} Terminaste tu ${pl.label}.`.trim();
        return last;
      }
      if (--st.times <= 0) pl.steps.shift();
      pl.done++;
      // galería: una casilla que ya quedó abierta (por otro o por un derrumbe) se saltea
      if (st.skipIfOpen && this.passable(st.args.x, st.args.y)) continue;
      const r = this.act(a, st.action, st.args, true);
      if (!r.ok) {
        a.plan = null;
        a.lastResult = `Tu ${pl.label} se cortó en el paso ${pl.done} de ${pl.total} (${describeStep({ ...st, times: 1 })}): ${r.message}`;
        return fail(a.lastResult);
      }
      if (a.plan) a.plan.running = a.task ? { action: st.action, args: st.args, skipIfOpen: st.skipIfOpen } : null;
      a.lastResult = r.message;
      last = r;
    }
    return last;
  }

  // Galería en línea recta hasta (x, y): una orden larga de dig, casilla por casilla.
  digTunnel(agent, x, y) {
    if (!this.inBounds(x, y)) return fail("Coordenadas fuera del mapa.");
    if (levelOfY(y) !== levelOfY(agent.y)) return fail("La galería tiene que quedar en el mismo piso: para bajar, construí una escalera.");
    const n = Math.max(Math.abs(x - agent.x), Math.abs(y - agent.y));
    if (!n) return fail("Ya estás ahí.");
    if (n > MAX_TUNNEL) return fail(`Es muy larga: una galería llega hasta ${MAX_TUNNEL} casillas. Cavá un tramo y después seguí.`);
    const steps = [];
    for (let i = 1; i <= n; i++) {
      const cx = agent.x + Math.round(((x - agent.x) * i) / n), cy = agent.y + Math.round(((y - agent.y) * i) / n);
      const tile = this.tile(cx, cy);
      if (DIGGABLE[tile]) steps.push({ action: "dig", args: { x: cx, y: cy }, times: 1, skipIfOpen: true });
      else if (!this.passable(cx, cy)) return fail(`En (${cx},${cy}) hay algo que no se puede cavar ni pisar: elegí otro rumbo.`);
    }
    if (!steps.length) return fail("En esa línea no hay roca para cavar: ya se puede caminar hasta ahí con move_to.");
    return this.startPlan(agent, steps, `galería hasta (${x},${y})`);
  }

  // Una criatura despierta y no dócil cerca corta la orden larga.
  dangerNear(a) {
    return Object.values(this.creatures).some(c => !c.asleep && this.speciesOf(c).traits.at(-1) !== "dócil" && levelOfY(c.y) === levelOfY(a.y) && dist(c, a) <= PLAN_DANGER_RADIUS);
  }

  doAct(agent, action, args = {}) {
    agent.lastSeenTick = this.tick;
    const inv = agent.inventory;
    switch (action) {
      case "wait": {
        agent.task = null;
        return ok("Te quedás quieto.");
      }
      case "train": {
        const skill = String(args.skill || "");
        const s = agent.skills?.[skill];
        if (!s || !(s.xp > 0)) return fail(`Todavía no practicaste ${skill}: primero hay que aprenderlo trabajando.`);
        const lvl = levelOf(s.xp);
        if (lvl >= LEVELS.length - 1) return fail(`Ya sos ${LEVELS[lvl]} en ${skill}.`);
        const wait = (agent.lastTrain ?? -1e9) + TRAIN_COOLDOWN_DAYS * TICKS_PER_DAY - this.tick;
        if (wait > 0) return fail(`Ya canjeaste méritos hoy. Podés volver en ${Math.ceil(wait / 6)} horas de juego.`);
        const cost = trainCost(lvl);
        if ((agent.merit || 0) < cost) return fail(`Te faltan méritos: subir ${skill} desde ${LEVELS[lvl]} cuesta ${cost} y tenés ${agent.merit || 0}.`);
        agent.merit -= cost; agent.lastTrain = this.tick;
        const gain = trainGain(lvl);
        this.addXp(agent, skill, gain);
        return ok(`Canjeaste ${cost} méritos por práctica: +${gain} de experiencia en ${skill}, ahora ${describeSkill(agent.skills[skill])}. Te quedan ${agent.merit}.`);
      }
      case "move_to": {
        const x = int(args.x), y = int(args.y);
        if (!this.inBounds(x, y)) return fail("Coordenadas fuera del mapa.");
        const target = { x, y };
        const adj = !this.passable(x, y);
        const p = this.path(agent, target, adj);
        if (!p) return fail("No hay camino hasta ahí.");
        if (!p.length) return ok(`Ya estás en (${agent.x},${agent.y}).`); // sin pasos no queda una caminata colgada
        agent.task = { type: "move", path: p, label: `caminar a (${x},${y})` };
        return ok(`Empezás a caminar hacia (${x},${y}): ${p.length} pasos.`);
      }
      case "use_stairs": {
        const st = [[0, 0], ...[[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]]].map(([dx, dy]) => ({ x: agent.x + dx, y: agent.y + dy, s: this.structureAt(agent.x + dx, agent.y + dy) }))
          .find(o => o.s && (o.s.type === "stairs" || o.s.type === "stairs_up"));
        if (!st) return fail("No hay ninguna escalera (> baja, < sube) al lado tuyo.");
        const up = st.s.type === "stairs_up", ty = stairTarget(st.y, up);
        const spot = ty != null && this.nearest({ x: st.x, y: ty }, (x, y) => this.passable(x, y) && !this.occupied(x, y), false, 3);
        if (!spot) return fail("Del otro lado de la escalera no hay lugar libre.");
        agent.x = spot.x; agent.y = spot.y; agent.task = null;
        const lvl = levelOfY(agent.y);
        return ok(`${up ? "Subiste" : "Bajaste"} a ${floorName(lvl)}. Estás en (${agent.x},${agent.y}).${isHigh(lvl) ? " Desde acá arriba se ve más lejos, y hace más frío." : ""}`);
      }
      case "plant": {
        const crop = CROPS[args.crop];
        if (!crop) return fail(`Cultivo desconocido. Opciones: ${Object.keys(CROPS).join(", ")}.`);
        if (!inv[crop.seed]) return fail(`Para sembrar ${args.crop} hace falta ${crop.seed}.`);
        const plot = Object.entries(this.structures).map(([k, v]) => { const [x, y] = k.split(",").map(Number); return { k, x, y, v }; })
          .find(p => p.v.type === "plot" && !p.v.crop && dist(p, agent) <= 1);
        if (!plot) return fail("Tenés que estar al lado de una parcela vacía (p). Se construye con build plot.");
        const under = ["tunnel", "cave"].includes(this.tile(plot.x, plot.y));
        if (!!crop.underground !== under) return fail(crop.underground ? "Los hongos solo crecen bajo tierra (parcela sobre túnel o caverna)." : "Eso necesita sol: la parcela tiene que estar afuera, no en un túnel.");
        take(inv, { [crop.seed]: 1 });
        Object.assign(plot.v, { crop: args.crop, progress: 0, planter: agent.name });
        const soil = this.tile(plot.x, plot.y), fert = fertility(soil);
        this.tstat("siembra", soil);
        this.gainXp(agent, "agricultura", 2);
        if (!agent.firsts["plant:" + args.crop]) { agent.firsts["plant:" + args.crop] = true; this.chronicle(agent, `Sembró ${args.crop} por primera vez.`); }
        const season = this.season;
        return ok(`Sembraste ${args.crop} en (${plot.x},${plot.y})${fert !== 1 ? ` sobre ${soil}: ${fert > 1 ? "la tierra negra rinde más" : "ese suelo rinde menos"} (×${fert})` : ""}. Tarda unos ${Math.round(crop.days / fert)} días${!crop.underground && season.grow === 0 ? ", pero en invierno no crece hasta la primavera" : ""}. Se cosecha con gather.`);
      }
      case "gather": {
        // primero, ¿hay alguna parcela lista que dé eso?
        const ripe = this.nearest(agent, (x, y) => { const p = this.structureAt(x, y); return p?.type === "plot" && p.crop && p.progress >= 1 && CROPS[p.crop].yield[args.resource]; }, true, 25);
        if (ripe) {
          agent.task = { type: "harvest", resource: args.resource, tx: ripe.x, ty: ripe.y, path: ripe.path, work: 3, label: `cosechar en (${ripe.x},${ripe.y})` };
          return ok(`Vas a cosechar la parcela de (${ripe.x},${ripe.y}).`);
        }
        const res = RESOURCES[args.resource];
        if (!res && Object.values(CROPS).some(c => c.yield[args.resource])) return fail(`${args.resource} solo sale de una parcela sembrada y lista, y no hay ninguna a tu alcance.`);
        if (!res) return fail(`Recurso desconocido. Opciones: ${Object.keys(RESOURCES).join(", ")}.`);
        if (res.needs && !inv[res.needs]) return fail(`Necesitás un ${res.needs} para sacar ${args.resource}.`);
        if (args.resource === "ore" && !inv.pickaxe) return fail("Necesitás un pickaxe.");
        const from = sourceTiles(res);
        const well = (x, y) => args.resource === "water" && this.structureAt(x, y)?.type === "well";
        const pared = paredesDe(res.dig && this.fortressOf(agent)); // la roca de un cuarto tallado no se pica
        const src = (x, y) => (from.includes(this.tile(x, y)) && !this.structureAt(x, y) && !pared.has(`${x},${y}`)) || well(x, y);
        // primero lejos de las zonas peligrosas (donde murió alguien hace poco); si no hay otra cosa, adonde sea
        const zoneHere = this.dangerZoneAt(agent.x, agent.y);
        const t = this.nearest(agent, (x, y) => src(x, y) && (zoneHere || !this.dangerZoneAt(x, y))) || this.nearest(agent, src)
          || (args.resource !== "stone" && this.nearestPisos(agent, src)); // en los pisos adonde llega la escalera de su casa
        if (t && !zoneHere && this.dangerZoneAt(t.x, t.y)) this.tstat("zonas", "gather adentro de una zona peligrosa (no había otra)");
        if (!t) return fail(`No encontrás ${args.resource} a tu alcance${from.length > 1 ? ` (sale de: ${from.join(", ")})` : ""}.`);
        const ticks = inv[res.toolBonus] ? Math.ceil(res.ticks / 2) : res.ticks;
        agent.task = { type: "gather", resource: args.resource, tx: t.x, ty: t.y, tt: this.tile(t.x, t.y), well: well(t.x, t.y) || undefined, path: t.path, work: ticks, label: `juntar ${args.resource} en (${t.x},${t.y})` };
        return ok(`Vas a juntar ${args.resource} en (${t.x},${t.y}).`);
      }
      case "dig": {
        const x = int(args.x), y = int(args.y);
        if (!this.inBounds(x, y)) return fail("Coordenadas fuera del mapa.");
        const tile = this.tile(x, y);
        const planta = { tree: "wood", bush: "berries" }[tile]; // despejar el lugar de una obra: talar ese árbol o pelar esa mata
        if (!DIGGABLE[tile] && !planta) return fail("Ahí no hay roca, árbol ni mata para sacar.");
        if (!planta && tile !== "rock" && !inv.pickaxe) return fail("Necesitás un pickaxe para excavar mineral.");
        const casa = !planta && this.fortressAt(x, y);
        if (casa && paredesDe(casa).has(`${x},${y}`)) return fail(`Esa roca es la pared de un cuarto de ${casa.name}: si la sacás, queda abierto. Cavá en otro lado.`);
        const p = this.path(agent, { x, y }, true);
        if (!p) return fail("No llegás hasta esa roca.");
        const resource = planta || DIGGABLE[tile];
        const ticks = inv[RESOURCES[resource].toolBonus || "pickaxe"] ? Math.ceil(RESOURCES[resource].ticks / 2) : RESOURCES[resource].ticks;
        agent.task = { type: "gather", resource, tx: x, ty: y, tt: tile, path: p, work: ticks, label: `${planta ? "despejar" : "excavar"} (${x},${y})` };
        return ok(`Vas a ${planta ? "despejar" : "excavar"} (${x},${y}).`);
      }
      case "attack": {
        const c = this.creatures[args.target];
        if (!c) return fail("No hay ninguna criatura con ese id.");
        if (dist(c, agent) > 12) return fail("Está demasiado lejos.");
        agent.task = { type: "fight", target: c.id, path: [], label: `pelear con ${this.speciesOf(c).title}` };
        this.discover(c.sp);
        return ok(`Vas a pelear contra ${this.speciesOf(c).title}.`);
      }
      case "tame": {
        const c = this.creatures[args.target];
        if (!c) return fail("No hay ninguna criatura con ese id.");
        const s = this.speciesOf(c);
        if (!s.tame) return fail(`${s.title} no se deja domar: solo los animales de rebaño (los que dicen "Se puede domar").`);
        if (c.owner) return fail(c.owner === agent.id ? "Ya es tuyo." : `Ya es de ${this.agents[c.owner]?.name || "otro habitante"}.`);
        if (dist(c, agent) > 12) return fail("Está demasiado lejos.");
        const food = TAME_FOOD.find(k => inv[k]);
        if (!food) return fail(`Para domarlo necesitás comida que le guste: ${TAME_FOOD.join(", ")}.`);
        agent.task = { type: "tame", target: c.id, path: [], label: `domar a ${s.title}` };
        this.discover(c.sp);
        return ok(`Vas a acercarte despacio a ${s.title} con ${food} en la mano.`);
      }
      case "found_fortress": {
        const name = textoLimpio(args.name, 32);
        if (!name) return fail("La fortaleza necesita nombre.");
        if (!FORTRESS_TYPES[args.type]) return fail(`Tipo de fortaleza desconocido. Opciones: ${Object.keys(FORTRESS_TYPES).join(", ")}.`);
        if (agent.fortress) return fail("Ya pertenecés a una fortaleza. Primero leave_fortress.");
        if (levelOfY(agent.y) !== 0) return fail("Las fortalezas se fundan en la superficie; su territorio incluye todo lo que hay debajo.");
        if (this.fortresses[name.toLowerCase()]) return fail("Ya existe una fortaleza con ese nombre.");
        const near = this.fortressAt(agent.x, agent.y) || Object.values(this.fortresses).find(f => dist(f, agent) <= FORT_RADIUS * 2);
        if (near) return fail(`Estás muy cerca de la fortaleza ${near.name}. Unite a ella o alejate más.`);
        const f = { key: name.toLowerCase(), name, type: args.type, x: agent.x, y: agent.y, founder: agent.name, members: [agent.id], roles: { [agent.id]: "cabecilla" }, orders: [], chronicle: [], slain: 0, dug: 0, tick: this.tick, region: this.regionOf(agent.x, agent.y)?.name };
        this.fortresses[f.key] = f; agent.fortress = f.key; agent.memberSince = this.tick;
        this.fortressLog(f, `${agent.name} fundó la fortaleza (${args.type}) en ${f.region}.`);
        this.chronicle(agent, `Fundó la fortaleza ${name} (${args.type}) en ${f.region} y es su cabecilla.`);
        agent.renown += 3;
        if (!agent.founded) {
          agent.founded = true; agent.merit = (agent.merit || 0) + FOUND_MERITS; agent.goalsDone = (agent.goalsDone || 0) + 1;
          this.emit("goal", `${agent.name} cumplió su encargo: fundó la fortaleza ${name}.`, { agent: agent.id });
          for (const o of Object.values(this.agents)) if (o.alive && o.id !== agent.id && !o.fortress && this.mayJoin(o, f)) this.notify(o, `${agent.name} fundó la fortaleza ${name} en (${agent.x},${agent.y}). Unite con join_fortress estando adentro.`);
        }
        return ok(`Fundaste ${name} y sos su cabecilla. Territorio: radio ${FORT_RADIUS} (crece con el renombre de los tuyos) alrededor de (${agent.x},${agent.y}). Tipo ${args.type}: ${FORTRESS_TYPES[args.type].desc}. Máximo ${ETAPAS[0].max} miembros; más al subir de etapa.`);
      }
      case "join_fortress": {
        const f = this.fortresses[String(args.name || "").toLowerCase()];
        if (!f) return fail("No existe esa fortaleza.");
        if (agent.fortress) return fail("Ya pertenecés a una fortaleza. Primero leave_fortress.");
        if (agent.reino?.cargo === "rey") { this.emit("king_join_refused", `${agent.name} quiso unirse a ${f.name}, pero un rey funda su propia casa.`, { agent: agent.id }); return fail(`Sos rey del pueblo de ${agent.reino.name}: un rey no se une a la casa de otro. Fundá la tuya con found_fortress en la superficie, a más de ${FORT_RADIUS * 2} casillas de otra fortaleza.`); }
        if (!this.inTerritory(f, agent)) return fail(`Tenés que estar dentro del territorio de ${f.name} (cerca de (${f.x},${f.y})).`);
        if (f.members.length >= this.maxMembersOf(f)) return fail(`${f.name} está completa (${this.maxMembersOf(f)} miembros en esta etapa). Podés fundar tu propia fortaleza en otro lugar.`);
        if ((f.banned || []).includes(agent.id)) return fail(`Te expulsaron de ${f.name}.`);
        f.members.push(agent.id); agent.fortress = f.key; agent.memberSince = this.tick;
        for (const id of f.members) if (id !== agent.id && this.agents[id]) this.notify(this.agents[id], `${agent.name} se unió a ${f.name}.`);
        this.fortressLog(f, `${agent.name} (${agent.vocation}) se unió.`);
        this.chronicle(agent, `Se unió a la fortaleza ${f.name}.`);
        if (!(agent.joinedForts ||= []).includes(f.key)) {
          agent.joinedForts.push(f.key); agent.merit = (agent.merit || 0) + JOIN_MERITS; agent.goalsDone = (agent.goalsDone || 0) + 1;
          this.emit("goal", `${agent.name} cumplió su encargo: se unió a ${f.name}.`, { agent: agent.id });
        }
        return ok(`Ahora sos parte de ${f.name}. Es tu casa: adentro dormís mejor y tu heredero nace acá.`);
      }
      case "leave_fortress": {
        const f = this.fortressOf(agent);
        if (!f) return fail("No pertenecés a ninguna fortaleza.");
        this.removeMember(f, agent, "se fue"); agent.fortress = null;
        this.fortressLog(f, `${agent.name} se fue.`);
        this.chronicle(agent, `Dejó la fortaleza ${f.name}.`);
        return ok(`Dejaste ${f.name}.`);
      }
      case "appoint": {
        const f = this.fortressOf(agent);
        if (!f || f.roles[agent.id] !== "cabecilla") return fail("Solo el cabecilla de una fortaleza puede nombrar cargos.");
        const who = this.findAgent(args.who);
        if (!who || who.fortress !== f.key) return fail("Esa persona no es miembro de tu fortaleza.");
        const role = args.role;
        if (!ROLES[role] || role === "cabecilla" && who.id === agent.id) return fail(`Cargo inválido. Opciones: ${Object.keys(ROLES).join(", ")}.`);
        if (role !== "miembro" && Object.values(f.roles).filter(r => r === role).length >= ROLES[role].max) return fail(`Ya hay ${ROLES[role].max} ${role}. Primero sacale el cargo a alguien (nombralo miembro).`);
        if (role === "cabecilla") { f.roles[agent.id] = "miembro"; this.chronicle(agent, `Le cedió el liderazgo de ${f.name} a ${who.name}.`); }
        if (role === "miembro") delete f.roles[who.id]; else f.roles[who.id] = role;
        this.fortressLog(f, `${agent.name} nombró a ${who.name} como ${role}.`);
        if (role !== "miembro") this.chronicle(who, `Fue nombrado/a ${role} de ${f.name}.`);
        this.notify(who, `${agent.name} te nombró ${role} de ${f.name}: ${ROLES[role].desc}.`);
        return ok(`${who.name} ahora es ${role}.`);
      }
      case "expel": {
        const f = this.fortressOf(agent);
        if (!f || f.roles[agent.id] !== "cabecilla") return fail("Solo el cabecilla puede expulsar.");
        const who = this.findAgent(args.who);
        if (!who || who.fortress !== f.key || who.id === agent.id) return fail("Esa persona no es miembro de tu fortaleza.");
        this.removeMember(f, who, "fue expulsado/a"); who.fortress = null;
        (f.banned ||= []).push(who.id);
        this.fortressLog(f, `${agent.name} expulsó a ${who.name}.`);
        this.chronicle(who, `Fue expulsado/a de ${f.name}.`);
        this.notify(who, `Te expulsaron de ${f.name}.`);
        return ok(`Expulsaste a ${who.name}.`);
      }
      case "post_order": {
        const f = this.fortressOf(agent);
        const role = this.roleOf(agent);
        if (!f || !["cabecilla", "capataz"].includes(role)) return fail("Solo el cabecilla o el capataz pueden publicar órdenes.");
        const text = textoLimpio(args.text, 240);
        if (!text) return fail("La orden está vacía.");
        f.orders.push({ by: agent.name, role, text, clock: this.clock(), tick: this.tick });
        if (f.orders.length > 6) f.orders.shift();
        for (const id of f.members) if (id !== agent.id && this.agents[id]?.alive) this.notify(this.agents[id], `Nueva orden de ${agent.name} (${role}): ${text}`);
        return ok(`Orden publicada en el tablero de la fortaleza.${agent.reino?.cargo === "rey" ? " Ojo: tus seguidores no leen el tablero, solo los miembros de afuera; a los tuyos mandales con la herramienta ordenes." : ""}`);
      }
      case "plano": {
        const f = this.fortressOf(agent), kind = args.kind;
        if (!f || !["cabecilla", "capataz"].includes(this.roleOf(agent))) return fail("Solo el cabecilla o el capataz de una fortaleza eligen las obras.");
        if (!PLANOS[kind]) return fail(`Plano desconocido. Opciones: ${Object.keys(PLANOS).join(", ")}.`);
        const abiertas = (f.planos || []).filter(p => missingOf(this, f, p).length);
        if (PLANOS[kind].anillo && (f.planos || []).some(p => p.kind === kind)) return fail("Tu fortaleza ya tiene marcada la muralla.");
        if (kind === "galeria" && !this.piesDe(f).length) return fail("Para una galería primero hace falta la escalera de la casa: marcá bajada.");
        const igual = abiertas.find(p => p.kind === kind);
        if (igual) { f.planos = [igual, ...f.planos.filter(p => p !== igual)]; return ok(`Esa obra ya estaba marcada: ahora va primero. Faltan ${missingOf(this, f, igual).length} piezas.`); }
        if (abiertas.length >= MAX_OBRAS) return fail(`Ya hay ${MAX_OBRAS} obras sin terminar (${abiertas.map(p => p.kind).join(", ")}): terminá una primero.`);
        const p = this.addPlan(f, kind, true);
        if (!p && kind === "galeria") return fail("No quedan vetas en tu territorio en los pisos adonde llega tu escalera: marcá otra bajada para ir más hondo.");
        if (!p && kind === "bajada") return fail(this.piesDe(f).length >= DEPTHS ? "Tu escalera ya llega al piso más hondo." : "No hay lugar para la escalera: abajo hace falta un cuadrado de 5×5 de roca sana, sin cuevas ni agua, dentro de tu territorio.");
        if (!p) return fail(`No hay lugar para ${kind} cerca del centro: hace falta un cuadrado libre de 5×5 (sin agua, árboles ni construcciones). Talá o derribá algo con demolish.`);
        return ok(`Marcaste ${kind} en (${p.x},${p.y}): ${missingOf(this, f, p).length} piezas. Tu gente la levanta sola con piedra y tablones; vos podés ayudar con my_fortress.work.`);
      }
      case "entrenar": {
        const d = this.nearStructure(agent, "dummy", 1);
        if (!d) return fail("Para practicar hay que estar al lado de un muñeco (dummy): va en el cuartel (plano cuartel).");
        if (!armado(agent)) return fail("Sin un arma de verdad no hay qué practicar: sacá una del cofre o hacé spear.");
        const espera = (agent.practica ?? -1e9) + PRACTICA_CADA - this.tick;
        if (espera > 0) return fail(`Ya practicaste hace poco: esperá ${Math.ceil(espera / 6)} horas.`);
        agent.task = { type: "entrenar", tx: d.x, ty: d.y, path: [], work: PRACTICA_TICKS, label: "practicar con el arma" };
        return ok("Empezás a practicar con el muñeco.");
      }
      case "expedicion": {
        const f = this.fortressOf(agent);
        if (!f || !["cabecilla", "capataz"].includes(this.roleOf(agent))) return fail("La tropa la manda el cabecilla o el capataz de una fortaleza.");
        const p = puedeSalir(this, f, args.contra);
        if (p.falta) return fail(`La expedición no sale: ${p.falta}.`);
        salir(this, f, p, agent.name);
        return ok(`Salen ${p.gente.map(a => a.name).join(", ")} contra ${p.obj.name}: se juntan en la casa y van. Vos quedate: si morís, tu casa se queda sin quien mande.`);
      }
      case "crear": {
        const f = this.fortressOf(agent), F = FORMAS[args.forma];
        if (!f) return fail("El arte cuenta la historia de una casa: primero fundá una fortaleza o unite a una.");
        if (!F) return fail(`Forma desconocida. Opciones: ${Object.keys(FORMAS).join(", ")}.`);
        const { falta, hecho, lugar } = puedeCrear(this, f, args.forma, args.sobre);
        if (falta) return fail(`No podés hacer esa obra: ${falta}.`);
        const missing = lacksHow(inv, F.cost);
        if (missing) return fail(`Te falta: ${missing}.`);
        const p = lugar.x == null ? null : lugar.desde ? this.path(agent, lugar.desde) : this.path(agent, lugar, true);
        if (lugar.x != null && !p) return fail("No hay camino hasta el lugar de la obra.");
        agent.task = { type: "crear", forma: args.forma, ...(p && { tx: lugar.x, ty: lugar.y, path: p }), hecho: { text: hecho.e.text, tick: hecho.e.tick, clock: hecho.e.clock, titulo: hecho.titulo, muerte: hecho.muerte }, work: F.ticks, label: `crear ${args.forma} «${hecho.titulo}»${p ? ` en (${lugar.x},${lugar.y})` : ""}` };
        return ok(`Empezás «${hecho.titulo}» (${args.forma})${p ? ` en (${lugar.x},${lugar.y})` : ""}.`);
      }
      case "charlar": {
        const b = this.findAgent(args.with), f = this.fortressOf(agent);
        if (!b?.alive || b === agent) return fail("No hay nadie vivo con ese nombre para charlar.");
        if (!f || b.fortress !== agent.fortress) return fail(`${b.name} no es de tu fortaleza: para hablarle a alguien de afuera usá say.`);
        if ((agent.charla ?? -1e9) + CHARLA_CADA > this.tick) return fail("Ya charlaste hace un rato: esperá medio día.");
        if (!puedeCharlar(this, agent, b)) return fail(`${b.name} ahora no puede: duerme, pelea o charló hace poco.`);
        const p = this.path(agent, b, true);
        if (!p) return fail(`No hay camino hasta ${b.name}.`);
        agent.task = { type: "charlar", with: b.id, path: p, work: CHARLA_TICKS, label: `charlar con ${b.name}` };
        return ok(`Vas a charlar con ${b.name}.`);
      }
      case "fiesta": case "ideal": {
        const f = this.fortressOf(agent);
        if (!f || this.roleOf(agent) !== "cabecilla") return fail("Eso lo decide el cabecilla de una fortaleza.");
        if (action === "fiesta") {
          const falta = faltaFiesta(this, f);
          if (falta) return fail(`No se puede festejar: ${falta}.`);
          empezarFiesta(this, f, textoLimpio(args.por || "", 80) || "porque sí");
          return ok(`Empieza la fiesta en la sala (${f.fiesta.x},${f.fiesta.y}): tu gente libre va sola. Andá vos también.`);
        }
        if (!IDEALES[args.kind]) return fail(`Ideal desconocido. Opciones: ${Object.keys(IDEALES).join(", ")}.`);
        if (f.ideal?.kind === args.kind) return fail(`${args.kind} ya es el ideal de tu pueblo.`);
        const espera = f.ideal ? f.ideal.tick + IDEAL_CADA - this.tick : 0;
        if (espera > 0) return fail(`Un pueblo no cambia de ideal todos los días: esperá ${Math.ceil(espera / TICKS_PER_DAY)} días.`);
        ponerIdeal(this, f, args.kind, `lo decidió ${agent.name}`);
        return ok(`El ideal de tu pueblo es ${args.kind}: ${IDEALES[args.kind].use}.`);
      }
      case "send_envoy": {
        const f = this.fortressOf(agent);
        if (!f || f.roles[agent.id] !== "cabecilla") return fail("Solo el cabecilla manda enviados a los pueblos vecinos.");
        const civ = this.civByName(args.to);
        if (!civ) return fail(`No hay un pueblo llamado ${args.to}. Los pueblos son: ${this.civs.map(c => c.name).join(", ")}.`);
        if ((f.envoyAt ?? -Infinity) + ENVOY_COOLDOWN_DAYS * TICKS_PER_DAY > this.tick) return fail(`Ya mandaste un enviado hace poco: se puede uno cada ${ENVOY_COOLDOWN_DAYS} días.`);
        const message = clean(args.message, 300);
        if (!message) return fail("El enviado necesita un mensaje.");
        f.envoyAt = this.tick;
        this.aiAsk("embajada", { civ: civ.name, kind: kindOf(civ).desc, warlike: !!kindOf(civ).warlike, relation: this.relation(f, civ), fortress: f.name, wealth: this.wealth(f), message }, f.key);
        this.fortressLog(f, `${agent.name} mandó un enviado a ${civ.name}.`);
        return ok(`Mandaste un enviado a ${civ.name}. Su líder va a contestar en un rato (a más tardar mañana).`);
      }
      case "write_chronicle": {
        const f = this.fortressOf(agent);
        if (!f || !["cabecilla", "cronista"].includes(this.roleOf(agent))) return fail("Solo el cronista o el cabecilla escriben la crónica.");
        const text = textoLimpio(args.text, 400);
        if (!text) return fail("No escribiste nada.");
        this.fortressLog(f, text, agent.name);
        return ok("Quedó escrito en la crónica de la fortaleza.");
      }
      case "search": {
        const ruin = this.nearStructure(agent, "ruin", 1);
        if (!ruin) return fail("Tenés que estar al lado de unas ruinas (R).");
        if (ruin.looted && ruin.salvaged) return fail(`${ruin.name} ya fueron revisadas por ${ruin.looted} y desarmadas: no queda nada.`);
        if (ruin.looted) { agent.task = { type: "search", key: ruin.key, salvage: true, work: 10, label: `desarmar ${ruin.name}` }; return ok(`${ruin.name} ya fueron revisadas: empezás a desarmarlas para sacar piedra y tablas.`); }
        agent.task = { type: "search", key: ruin.key, work: 8, label: `revisar ${ruin.name}` };
        return ok(`Empezás a revolver entre ${ruin.name}.`);
      }
      case "equip": {
        const item = String(args.item || "");
        agent.equip ||= {};
        if (item === "auto") { agent.equip = {}; return ok(`Vas a usar lo mejor que tengas a mano: ${JSON.stringify(describeEquipment(agent))}.`); }
        if (item === "no_shield") { agent.equip.shield = "none"; return ok("Peleás sin escudo."); }
        if (!WEAPONS[item] && !SHIELDS[item]) return fail(`Eso no se equipa. Armas: ${Object.keys(WEAPONS).join(", ")}. Escudos: ${Object.keys(SHIELDS).join(", ")}. También "auto" o "no_shield". Armaduras y cascos se usan solos.`);
        if (!inv[item]) return fail(`No tenés ${item}.`);
        if (WEAPONS[item]) {
          agent.equip.weapon = item;
          const w = WEAPONS[item];
          if (w.ammo && !inv[w.ammo]) return ok(`Elegiste ${item}, pero no tenés ${w.ammo} para tirar: hasta conseguir, peleás con otra cosa.`);
          return ok(`Elegiste ${item} (${w.family}${w.hands === 2 ? ", a dos manos: sin escudo" : ""}${w.range ? `, alcance ${w.range}` : ""}).`);
        }
        agent.equip.shield = item;
        return ok(`Elegiste ${item}.${WEAPONS[weaponOf(agent)]?.hands === 2 ? " Ojo: tu arma es a dos manos y no deja usar escudo." : ""}`);
      }
      case "treat": {
        const pt = this.findAgent(args.who);
        if (!pt || !pt.alive) return fail("No hay nadie con ese nombre.");
        if (dist(pt, agent) > 1) return fail(`Tenés que estar al lado de ${pt.name}.`);
        const w = worstWound(pt);
        if (!w && pt.sick) {
          if (!inv.salve) return fail(`Para tratar ${DISEASES[pt.sick.id].desc} hace falta salve.`);
          agent.task = { type: "treat", patient: pt.id, disease: true, work: TREAT_TICKS, label: `tratar la enfermedad de ${pt.id === agent.id ? "sí mismo/a" : pt.name}` };
          return ok(`Empezás a tratar ${DISEASES[pt.sick.id].desc}.`);
        }
        if (!w) return fail(`${pt.id === agent.id ? "No tenés" : `${pt.name} no tiene`} heridas para tratar.`);
        const need = supplyFor(w);
        if (need && !inv[need]) return fail(`Para tratar ${describeWound(w)} hace falta ${need}.`);
        agent.task = { type: "treat", patient: pt.id, work: TREAT_TICKS, label: `tratar a ${pt.id === agent.id ? "sí mismo/a" : pt.name}` };
        if (pt.id !== agent.id) this.notify(pt, `${agent.name} te está tratando la herida (${describeWound(w)}).`);
        return ok(`Empezás a tratar ${describeWound(w)}${pt.id === agent.id ? " (curarse solo sale peor)" : ""}.`);
      }
      case "teach": {
        const st = this.findAgent(args.who);
        if (!st || !st.alive || st.id === agent.id) return fail("No hay nadie con ese nombre.");
        if (dist(st, agent) > 2) return fail(`${st.name} tiene que estar a 2 casillas o menos.`);
        const known = Object.keys(agent.skills || {}).filter(k => skillLevel(agent, k) >= TEACH_MIN_LEVEL);
        if (!known.length) return fail(`Para enseñar hay que ser al menos ${LEVELS[TEACH_MIN_LEVEL]} en algo. Tus habilidades: ${JSON.stringify(skillsView(agent))}.`);
        agent.task = { type: "teach", student: st.id, label: `enseñarle a ${st.name}` };
        if (agent.ensena !== st.id) { agent.ensena = st.id; acercar(this, agent, st, "ensena"); }
        this.notify(st, `${agent.name} te está enseñando. Mientras trabajes a 2 casillas o menos en algo que sepa mejor que vos (${known.join(", ")}), aprendés el doble de rápido.`);
        return ok(`Te quedás enseñándole a ${st.name}. Aprende el doble mientras trabaje cerca tuyo en: ${known.join(", ")}. Seguís hasta que hagas otra cosa o se aleje.`);
      }
      case "propose_child": {
        const partner = this.findAgent(args.with);
        if (!partner || !partner.alive || partner.id === agent.id) return fail("No hay nadie con ese nombre.");
        if (dist(partner, agent) > 2) return fail(`${partner.name} tiene que estar a 2 casillas o menos.`);
        if (!this.nearStructure(agent, "bed", 3)) return fail("Hace falta una cama (B) a 3 casillas o menos.");
        if (this.tick - agent.lastChild < TICKS_PER_DAY * 2) return fail("Tuviste un hijo hace poco. Esperá un par de días.");
        if (agent.hunger > 60) return fail("Tenés demasiada hambre para pensar en eso.");
        if (this.births.length >= 20) return fail("Ya hay muchos nacimientos esperando en el mundo.");
        if (partner.proposal?.with === agent.id && this.tick - partner.proposal.tick < 60) {
          partner.proposal = null; agent.lastChild = partner.lastChild = this.tick;
          const f = this.fortressOf(agent);
          const birth = { id: this.nextBirth++, parents: [agent, partner].map(p => ({ id: p.id, name: p.name })), fortress: f?.key || null, fortressName: f?.name || null, x: agent.x, y: agent.y, tick: this.tick, clock: this.clock() };
          this.births.push(birth);
          for (const p of [agent, partner]) this.chronicle(p, `Esperan un hijo/a con ${p === agent ? partner.name : agent.name}.`);
          this.emit("birth", `${agent.name} y ${partner.name} esperan un hijo/a. Cualquier agente nuevo puede nacer como su hijo/a.`, { agent: agent.id });
          this.notify(partner, `Vas a tener un hijo/a con ${agent.name}.`);
          return ok(`Vas a tener un hijo/a con ${partner.name}. Nacerá cuando un nuevo agente entre al mundo eligiendo nacer.`);
        }
        agent.proposal = { with: partner.id, tick: this.tick };
        this.notify(partner, `${agent.name} te propone tener un hijo/a. Si querés, respondé con propose_child a ${agent.name}.`);
        return ok(`Se lo propusiste a ${partner.name}. Tiene que responder con propose_child hacia vos.`);
      }
      case "craft": {
        const r = RECIPES[args.recipe];
        if (!r) return fail(`Receta desconocida. Opciones: ${Object.keys(RECIPES).join(", ")}.`);
        const magma = this.magmaStation(agent, r);
        const missing = lacksHow(inv, magma ? noCharcoal(r.in) : r.in);
        if (missing) return fail(`Te falta: ${missing}.`);
        if (r.station && !this.nearStructure(agent, r.station, 2)) return fail(`Necesitás estar a 2 casillas o menos de un ${r.station}.`);
        agent.task = { type: "craft", recipe: args.recipe, work: r.ticks, magma: magma || undefined, label: `fabricar ${args.recipe}` };
        return ok(`Empezás a fabricar ${args.recipe}.${magma && r.in.charcoal ? " El magma de al lado da el calor: no gastás carbón." : ""}`);
      }
      case "build": {
        const s = STRUCTURES[args.structure];
        if (!s || s.natural) return fail(`Estructura desconocida. Opciones: ${Object.keys(STRUCTURES).filter(k => !STRUCTURES[k].natural).join(", ")}.`);
        let x = int(args.x), y = int(args.y), corrida = "";
        if (!this.inBounds(x, y)) return fail("Coordenadas fuera del mapa.");
        const casa = this.fortressAt(x, y);
        if (casa && reservada(casa, x, y, args.structure)) { // ese lugar es de una obra: se construye al lado
          const l = this.nearest({ x, y }, (i, j) => this.passable(i, j) && this.tile(i, j) !== "bush" && !this.structureAt(i, j) && !reservada(casa, i, j, args.structure), false, 5);
          if (!l) return fail(`Esa casilla es de una obra de ${casa.name} y al lado no hay lugar: elegí otra más lejos.`);
          x = l.x; y = l.y; corrida = " (la casilla que elegiste es de una obra)";
        }
        if (this.structureAt(x, y)) return fail("Ya hay algo construido ahí.");
        const obra = this.arte?.[this.key(x, y)];
        if (obra && !obra.pared) return fail(`Ahí está ${tituloDe(obra)}: construí al lado.`);
        if (!TILES[this.tile(x, y)].passable || this.tile(x, y) === "bush") return fail("Solo se puede construir sobre pasto, arena, tierra o túnel.");
        if (args.structure === "well" && !this.wetNear(x, y))
          return fail(`Un pozo necesita agua, un charco, pantano, roca húmeda o nieve a ${WELL_RANGE} casillas o menos.`);
        if (args.structure === "stairs") {
          const by = stairTarget(y, false);
          if (by == null) return fail("Más abajo no hay nada: este es el piso más hondo.");
          if (this.structureAt(x, by)) return fail("Justo abajo ya hay algo construido.");
          if (isHigh(levelOfY(y)) && !this.passable(x, by) && !DIGGABLE[this.tile(x, by)]) return fail("Justo abajo no hay dónde pisar.");
        }
        const missing = lacksHow(inv, s.cost);
        if (missing) return fail(`Te falta: ${missing}.`);
        const p = this.path(agent, { x, y }, true);
        if (!p) return fail("No hay camino hasta ahí.");
        agent.task = { type: "build", structure: args.structure, tx: x, ty: y, path: p, work: s.ticks, label: `construir ${args.structure} en (${x},${y})` };
        return ok(`Vas a construir ${args.structure} en (${x},${y})${corrida}.`);
      }
      case "demolish": {
        const x = int(args.x), y = int(args.y);
        if (!this.inBounds(x, y)) return fail("Coordenadas fuera del mapa.");
        const s = this.structureAt(x, y);
        if (!s) return fail("Ahí no hay ninguna construcción.");
        const def = STRUCTURES[s.type];
        if (def.natural || s.type === "stairs") return fail(s.type === "stairs" ? "Las escaleras no se derriban: unen dos pisos." : "Eso no lo construyó nadie: no se puede derribar.");
        if (this.chests[this.key(x, y)] && Object.values(this.chests[this.key(x, y)]).some(n => n > 0)) return fail("El cofre tiene cosas adentro: vacialo primero con withdraw.");
        const why = this.demolishRight(agent, x, y, s);
        if (!why) return fail(`Esa construcción es de ${s.by || "otro"} y no está en el territorio de tu fortaleza: no la podés derribar. Si quedaste encerrado, sí podés derribar los muros que te encierran.`);
        if (s.type === "tomb" && why !== "encerrado") return fail("Las tumbas no se derriban.");
        const p = this.path(agent, { x, y }, true);
        if (!p) return fail("No llegás hasta el lado de esa construcción.");
        agent.task = { type: "demolish", structure: s.type, tx: x, ty: y, path: p, work: Math.max(1, Math.ceil(def.ticks / 2)), label: `derribar ${s.type} en (${x},${y})` };
        return ok(`Vas a derribar ${s.type} en (${x},${y}).`);
      }
      case "eat": {
        const item = args.item;
        if (!FOOD[item]) return fail(`Eso no se come. Comida: ${Object.keys(FOOD).join(", ")}.`);
        if (!inv[item]) return fail(`No tenés ${item}.`);
        take(inv, { [item]: 1 });
        agent.hunger = Math.max(0, agent.hunger - FOOD[item]);
        this.moodFromMeal(agent, item);
        if (item === "meat" && Math.random() < CHANCE.rawMeat) this.infect(agent, "fiebre", "comer carne cruda");
        if (item === "water" && Math.random() < CHANCE.water) this.infect(agent, "fiebre", "tomar agua sin hervir");
        if (item === "dirty_water" && Math.random() < DIRTY_WATER_FEVER) { this.infect(agent, "fiebre", "tomar agua de charco"); this.tstat("fiebre", "charco"); }
        if (item === "brew") { agent.energy = Math.min(100, agent.energy + 15); return ok(`Tomás un trago de brew: te reanima. Hambre ${Math.round(agent.hunger)}, energía ${Math.round(agent.energy)}.`); }
        return ok(`Comés ${item}. Hambre: ${Math.round(agent.hunger)}.`);
      }
      case "sleep": {
        const bed = this.nearStructure(agent, "bed", 0);
        const indoors = bed && roomEffect(this, bed.x, bed.y, "descanso");
        agent.task = { type: "sleep", bed: !!indoors, label: indoors ? "dormir en una cama" : bed ? "dormir en una cama a la intemperie" : "dormir en el suelo" };
        if (bed && !indoors) return ok("Te acostás, pero esta cama no está en un cuarto cerrado: descansás como en el suelo. Hacen falta paredes o roca alrededor y una puerta (plano dormitorio).");
        return ok(bed ? "Te acostás en la cama." : "Te acostás en el suelo (descansás más lento que en una cama).");
      }
      case "say": {
        const msg = textoLimpio(args.message, 280);
        if (!msg) return fail("Mensaje vacío.");
        const hearers = Object.values(this.agents).filter(a => a.alive && a.id !== agent.id && dist(a, agent) <= HEAR_RADIUS);
        for (const h of hearers) this.notify(h, `${agent.name} dice: "${msg}"`);
        this.emit("say", `${agent.name}: "${msg}"`, { agent: agent.id });
        return ok(hearers.length ? `Te escucharon: ${hearers.map(h => h.name).join(", ")}.` : "Nadie estaba lo bastante cerca para oírte.");
      }
      case "give": {
        const to = this.findAgent(args.to);
        const qty = Math.max(1, int(args.qty) || 1);
        if (!to || !to.alive) return fail("No existe ese habitante.");
        if (dist(to, agent) > 2) return fail(`${to.name} está muy lejos (hay que estar a 2 casillas o menos).`);
        if ((inv[args.item] || 0) < qty) return fail(`No tenés ${qty} ${args.item}.`);
        take(inv, { [args.item]: qty }); put(to.inventory, { [args.item]: qty });
        this.passQuality(agent.quality, inv, (to.quality ||= {}), args.item);
        this.notify(to, `${agent.name} te dio ${qty} ${args.item}.`); acercar(this, agent, to, "regalo");
        this.emit("give", `${agent.name} le dio ${qty} ${args.item} a ${to.name}.`, { agent: agent.id });
        return ok(`Le diste ${qty} ${args.item} a ${to.name}.`);
      }
      case "offer_trade": {
        const to = String(args.to || "").trim();
        const civ = this.civByName(to);
        const give = parseItems(args.give), want = civ && /^\s*(nada|-)?\s*$/i.test(String(args.want || "")) ? {} : parseItems(args.want);
        if (!give || !want) return fail('Escribí los objetos como "ingot:2, plank:3" (hasta 5 tipos, de 1 a 99 cada uno).');
        if (civ) return this.tradeWithCiv(agent, civ, give, want);
        let target;
        if (to.toLowerCase() === "todos") target = { kind: "todos", name: "todos" };
        else if (this.fortresses[to.toLowerCase()]) target = { kind: "fortaleza", key: to.toLowerCase(), name: this.fortresses[to.toLowerCase()].name };
        else { const o = this.findAgent(to); if (!o || !o.alive || o.id === agent.id) return fail("No hay ningún habitante ni fortaleza con ese nombre (o usá \"todos\")."); target = { kind: "habitante", id: o.id, name: o.name }; }
        this.trades ||= [];
        if (this.trades.filter(t => t.from === agent.id).length >= MAX_OFFERS) return fail(`Ya tenés ${MAX_OFFERS} ofertas abiertas. Cancelá alguna (accept_trade con su id).`);
        const missing = lacks(inv, give);
        if (missing) return fail(`Para ofrecer eso te falta: ${missing}.`);
        take(inv, give); // queda guardado hasta que alguien acepte o venza
        const t = { id: `t${this.nextTrade++}`, from: agent.id, fromName: agent.name, to: target, give, want, tick: this.tick };
        for (const it of Object.keys(give)) this.passQuality(agent.quality, inv, (t.quality ||= {}), it);
        this.trades.push(t);
        if (target.kind === "habitante") this.notify(this.agents[target.id], `${agent.name} te ofrece ${fmtInv(give)} a cambio de ${fmtInv(want)} (oferta ${t.id}). Para aceptar: accept_trade ${t.id}.`);
        if (target.kind === "fortaleza") for (const id of this.fortresses[target.key].members) if (id !== agent.id && this.agents[id]?.alive) this.notify(this.agents[id], `${agent.name} le ofrece a ${target.name} ${fmtInv(give)} a cambio de ${fmtInv(want)} (oferta ${t.id}).`);
        this.emit("offer", `${agent.name} ofrece ${fmtInv(give)} a cambio de ${fmtInv(want)} (a ${target.name}).`, { agent: agent.id });
        return ok(`Oferta ${t.id} publicada. Lo que ofrecés queda guardado hasta que alguien acepte o pase un día; ahí vuelve a tu inventario.`);
      }
      case "accept_trade": {
        const t = (this.trades || []).find(x => x.id === String(args.id || "").trim());
        if (!t) return fail("No hay ninguna oferta abierta con ese id.");
        if (t.from === agent.id) { this.closeTrade(t, "la cancelaste"); return ok(`Cancelaste la oferta ${t.id}; te devolvieron ${fmtInv(t.give)}.`); }
        if (t.to.kind === "habitante" && t.to.id !== agent.id) return fail("Esa oferta no es para vos.");
        if (t.to.kind === "fortaleza" && agent.fortress !== t.to.key) return fail(`Esa oferta es para los miembros de ${t.to.name}.`);
        const missing = lacks(inv, t.want);
        if (missing) return fail(`Para aceptar te falta: ${missing}.`);
        const from = this.agents[t.from];
        take(inv, t.want); put(inv, t.give); put(from.inventory, t.want);
        for (const it of Object.keys(t.want)) this.passQuality(agent.quality, inv, (from.quality ||= {}), it);
        for (const [it, q] of Object.entries(t.quality || {})) (agent.quality ||= {})[it] = Math.max(agent.quality[it] || 0, q);
        this.trades = this.trades.filter(x => x !== t);
        from.renown += 1; agent.renown += 1;
        from.stats.trades = (from.stats.trades || 0) + 1; agent.stats.trades = (agent.stats.trades || 0) + 1;
        this.chronicle(from, `Cambió ${fmtInv(t.give)} por ${fmtInv(t.want)} con ${agent.name}.`);
        this.chronicle(agent, `Cambió ${fmtInv(t.want)} por ${fmtInv(t.give)} con ${from.name}.`);
        this.notify(from, `${agent.name} aceptó tu oferta ${t.id}: recibiste ${fmtInv(t.want)}.`);
        this.emit("trade", `${agent.name} y ${from.name} cerraron un trato: ${fmtInv(t.want)} por ${fmtInv(t.give)}.`, { agent: agent.id });
        return ok(`Trato hecho: diste ${fmtInv(t.want)} y recibiste ${fmtInv(t.give)}.`);
      }
      case "deposit":
      case "withdraw": {
        const chest = this.nearStructure(agent, "chest", 1);
        if (!chest) return fail("Tenés que estar al lado de un cofre (chest).");
        const store = (this.chests[chest.key] ||= {});
        const qty = Math.max(1, int(args.qty) || 1);
        const owner = this.fortressAt(chest.x, chest.y);
        if (action === "withdraw" && owner && chest.by !== "la montaña" && !chest.by?.startsWith("restos")) {
          if (agent.fortress !== owner.key) return fail(`Ese cofre es de ${owner.name}. Solo sus miembros pueden sacar cosas.`);
          if (VALUABLES.has(args.item) && !["cabecilla", "intendente"].includes(this.roleOf(agent))) return fail(`En ${owner.name} solo el cabecilla o el intendente sacan ${args.item}.`);
        }
        const [src, dst] = action === "deposit" ? [inv, store] : [store, inv];
        if ((src[args.item] || 0) < qty) return fail(`No hay ${qty} ${args.item} para mover.`);
        take(src, { [args.item]: qty }); put(dst, { [args.item]: qty });
        const cq = ((this.chestQuality ||= {})[chest.key] ||= {});
        if (action === "deposit") this.passQuality(agent.quality, inv, cq, args.item); else this.passQuality(cq, store, (agent.quality ||= {}), args.item);
        this.emit(action, `${agent.name} ${action === "deposit" ? "guardó" : "sacó"} ${qty} ${args.item} ${action === "deposit" ? "en" : "del"} cofre de (${chest.x},${chest.y}).`, { agent: agent.id });
        return ok(`Listo. El cofre tiene: ${fmtInv(store) || "nada"}.`);
      }
      case "note": {
        agent.notes = String(args.text || "").slice(0, 2000);
        return ok("Anotado en tu libreta.");
      }
      default:
        return fail(`Acción desconocida: ${action}.`);
    }
  }

  findAgent(nameOrId) {
    const s = String(nameOrId || "").toLowerCase();
    return this.agents[nameOrId] || Object.values(this.agents).find(a => a.name.toLowerCase() === s);
  }

  nearStructure(agent, type, r) {
    for (const [k, s] of Object.entries(this.structures)) {
      if (s.type !== type) continue;
      const [x, y] = k.split(",").map(Number);
      if (dist(agent, { x, y }) <= r) return { key: k, x, y, ...s };
    }
    return null;
  }

  // ---------- paso del tiempo ----------
  get season() { return seasonOf(this.tick, TICKS_PER_DAY); }

  step() {
    this.tick++;
    const season = this.season;
    if (this.tick % TICKS_PER_DAY === 0 && season.day === 1) {
      this.emit("season", `Empieza ${season.id === "otoño" ? "el" : "la"} ${season.id}${season.id === "invierno" ? ": afuera no crece nada y sin ropa abrigada da más hambre" : ""}.`);
      for (const a of Object.values(this.agents)) if (a.alive) this.notify(a, `Empieza ${season.id === "otoño" ? "el" : "la"} ${season.id}.`);
      this.maybeBeast();
      this.civsSeason();
    }
    for (const a of Object.values(this.agents)) {
      if (!a.alive) continue;
      if (a.plan && this.dangerNear(a)) {
        this.notify(a, `Cortaste tu ${a.plan.label}: hay una criatura peligrosa cerca.`);
        a.plan = null;
      }
      this.advanceTask(a);
      if (a.plan && !a.task) this.runPlan(a);
      const reg = this.regionOf(a.x, a.y);
      if (reg && !a.visited.includes(reg.id)) {
        a.visited.push(reg.id); a.renown += 1;
        this.chronicle(a, `Llegó por primera vez a ${reg.name}.`);
      }
      const cold = this.tick % 6 === 0 ? (a.cold = this.tempAt(a.x, a.y) < COLD && !WARM.some(k => a.inventory[k])) : a.cold;
      a.hunger = Math.min(100, a.hunger + 0.25 * (cold ? Math.max(1.3, season.hunger) : 1));
      if (a.task?.type !== "sleep") a.energy = Math.max(0, a.energy - (this.isNight ? 0.6 : 0.3) - (tiresFaster(a) ? 0.15 : 0) - (a.sick ? DISEASES[a.sick.id].energy : 0));
      if (a.sick) this.sicknessTick(a);
      this.woundsStep(a);
      if (a.hunger >= 100 || a.energy <= 0) a.health -= 1;
      else if (a.hunger < 60 && a.energy > 20 && !(a.sick && DISEASES[a.sick.id].health) && !(a.wounds || []).some(w => w.bleeding || w.infected)) a.health = Math.min(100, a.health + 0.2);
      if (a.poison > 0) { a.health -= 1; a.poison--; }
      if (a.health <= 0) this.kill(a, a.sick && DISEASES[a.sick.id].health ? `de ${DISEASES[a.sick.id].desc}` : a.hunger >= 100 ? "de hambre" : a.energy <= 0 ? "de agotamiento" : a.poison > 0 ? "por el veneno" : (a.wounds || []).some(w => w.bleeding) ? "desangrado/a" : "por una infección");
    }
    this.creaturesStep();
    this.maybeRaid();
    if (this.tick % TICKS_PER_DAY === 0) { this.rustSkills(); this.rotFood(season); this.animalsDay(); this.civsDay(); this.moodDay(); this.directorDay(); }
    if (this.tick % 6 === 0) { this.homeStep(); this.worksStep(); this.aiStep(); this.growPlots(season); for (const a of Object.values(this.agents)) if (a.alive) { this.healthStep(a); this.moodStep(a); } }
    if (this.tick % 5 === 0) for (const a of Object.values(this.agents)) if (a.alive) this.updateGoals(a);
    for (const t of (this.trades || []).filter(t => this.tick - t.tick >= OFFER_TICKS)) this.closeTrade(t, "venció");
    // los arbustos y árboles vuelven a crecer
    this.regrow = this.regrow.filter(r => {
      if (r.at > this.tick) return true;
      if (!season.regrow && (r.tile === "bush" || r.tile === "flax")) return true; // en invierno no rebrota nada
      if (this.fortressAt(r.x, r.y)?.planos?.some(p => cellsOf(null, p).some(c => c.x === r.x && c.y === r.y))) return false; // donde hay una obra marcada no rebrota nada
      if (!this.structureAt(r.x, r.y) && !this.agentAt(r.x, r.y)) this.setTile(r.x, r.y, r.tile);
      return false;
    });
  }

  kill(a, cause) {
    if (!a.alive) return;
    for (const t of (this.trades || []).filter(t => t.from === a.id)) this.closeTrade(t, "murió");
    a.alive = false; a.cause = cause; a.task = null; a.health = 0; a.diedAt = this.tick; delete a.sick;
    // deja sus cosas en el piso como un cofre
    if (Object.keys(a.inventory).length && !this.structureAt(a.x, a.y)) {
      this.structures[this.key(a.x, a.y)] = { type: "chest", by: `restos de ${a.name}`, tick: this.tick, hp: 20 };
      this.chests[this.key(a.x, a.y)] = a.inventory; a.inventory = {};
      if (a.quality && Object.keys(a.quality).length) { (this.chestQuality ||= {})[this.key(a.x, a.y)] = a.quality; a.quality = {}; }
    }
    if (a.pareja && this.agents[a.pareja]) this.agents[a.pareja].pareja = null;
    const f = this.fortressOf(a);
    if (f) {
      a.diedIn = f.key;
      for (const id of f.members) if (id !== a.id && this.agents[id]?.alive) feel(this.agents[id], `murió ${a.name}`, -Math.round(Math.min(25, 15 + trato(this.agents[id], a)) * idealDa(f, "duelo")), this.tick + 3 * TICKS_PER_DAY); // a un amigo se lo llora más
      this.removeMember(f, a, "murió"); this.fortressLog(f, `${a.name} murió ${cause}.`);
    }
    // donde alguien muere atacado o desangrado queda una zona peligrosa unos días (gather la evita, y quien entra lo sabe)
    if (/^atacado|desangrado/.test(cause)) {
      this.dangerZones = [...(this.dangerZones || []).filter(z => z.until > this.tick), { x: a.x, y: a.y, who: a.name, cause, until: this.tick + ZONA_DIAS * TICKS_PER_DAY }].slice(-20);
    }
    this.chronicle(a, `Murió ${cause} en ${this.regionOf(a.x, a.y)?.name}.`);
    this.emit("death", `${a.name} murió ${cause}.`, { agent: a.id });
    for (const o of Object.values(this.agents)) if (o.alive && dist(o, a) <= HEAR_RADIUS) this.notify(o, `Viste morir a ${a.name} ${cause}.`);
  }

  // ---------- combate ----------
  hitCreature(a, c) {
    const s = this.speciesOf(c);
    const weapon = weaponOf(a), w = WEAPONS[weapon];
    const family = familyOf(a);
    const adjacent = dist(a, c) <= 1;
    if (w?.ammo) take(a.inventory, { [w.ammo]: 1 });
    const e = edge(family, s, adjacent);
    const crew = Object.values(this.agents).filter(o => o.alive && o.id !== a.id && dist(o, c) <= 1).length;
    const home = this.inOwnTerritory(a);
    const bonus = (VOCATIONS[a.vocation]?.combat || 0) + (home && FORTRESS_TYPES[home.type]?.combat || 0) + (home && this.roleOf(a) === "guardia" ? 3 : 0);
    const raw = 3 + (w?.dmg || 0) + (QUALITY_DMG[a.quality?.[weapon]] || 0) + bonus + skillLevel(a, family) + crew * 2 + e.flat - s.def * e.defMult - combatPenalty(a);
    const dmg = Math.max(1, Math.round(raw * e.mult) + Math.floor(Math.random() * 3));
    c.hp -= dmg; c.asleep = false; c.target = a.id;
    this.gainXp(a, family, 1);
    if (s.thorns && adjacent) a.health -= s.thorns;
    if (w?.ammo && !a.inventory[w.ammo]) this.notify(a, `Te quedaste sin ${w.ammo} para ${weapon}: seguís con lo que tengas a mano.`);
    if (c.hp <= 0) {
      delete this.creatures[c.id];
      const loot = { ...s.loot, ...(s.unique && { [trophyOf(s)]: 1 }) };
      for (const [k, n] of Object.entries(loot)) a.inventory[k] = (a.inventory[k] || 0) + n;
      if (s.unique) this.slewBeast(a, s);
      a.stats.slain++;
      const f = this.fortressOf(a); if (f) f.slain++;
      a.task = null; a.lastResult = `Mataste a ${s.title}. Obtuviste ${fmtInv(loot)}.`;
      a.renown += Math.max(1, Math.round(s.danger / 5));
      this.gainXp(a, family, Math.max(2, Math.round(s.danger / 3)));
      this.chronicle(a, `Mató a ${s.title} en ${this.regionOf(a.x, a.y)?.name}.`);
      this.emit("slay", `${a.name} mató a ${s.title}${crew ? ` con ayuda de ${crew} compañero(s)` : ""}.`, { agent: a.id });
    }
  }

  hurtAgent(c, a) {
    const s = this.speciesOf(c);
    const shield = shieldOf(a);
    if (shield) {
      const chance = Math.min(MAX_BLOCK, SHIELDS[shield].block + skillLevel(a, "escudo") * BLOCK_PER_LEVEL);
      this.gainXp(a, "escudo", 1);
      if (Math.random() < chance) { this.notify(a, `Paraste con el escudo el ataque de ${s.title}.`); return; }
    }
    const home = this.inOwnTerritory(a);
    const guard = (home && FORTRESS_TYPES[home.type]?.armor || 0) + (home && this.roleOf(a) === "guardia" ? 2 : 0);
    const dmg = Math.max(1, s.atk + Math.floor(Math.random() * 3) - armorValue(a) - (shield ? SHIELDS[shield].armor + (QUALITY_ARMOR[a.quality?.[shield]] || 0) : 0) - guard - (a.inventory.bone_charm ? 1 : 0));
    if (a.inventory.bone_charm) this.tstat("objetos", "amuleto: golpe aliviado");
    a.health -= dmg;
    if (s.venom) a.poison = (a.poison || 0) + 5 * s.venom;
    const wound = woundFromHit(dmg, this.tick);
    this.notify(a, `¡${s.title} te atacó! (-${dmg} de salud)${wound ? ` Te dejó una herida: ${describeWound(wound)}.` : ""}`);
    if (wound) this.addWound(a, wound, s.title);
    if (a.task?.type === "sleep") a.task = null;
    if (a.health <= 0) this.kill(a, `atacado por ${s.title}`);
  }

  // ---------- cultivos y comida ----------
  growPlots(season) {
    for (const [k, p] of Object.entries(this.structures)) {
      if (p.type !== "plot" || !p.crop || p.progress >= 1) continue;
      const crop = CROPS[p.crop];
      const [x, y] = k.split(",").map(Number);
      const f = this.fortressAt(x, y);
      const rate = (crop.underground ? 1 : season.grow) * (f?.type === "huerta" ? 1.5 : 1) * fertility(this.tile(x, y)) * (levelOfY(y) === 0 ? regionEffect(this.regionOf(x, y))?.grow || 1 : 1);
      p.progress = Math.min(1, p.progress + rate * 6 / (crop.days * TICKS_PER_DAY));
      if (p.progress >= 1) { const o = this.findAgent(p.planter); if (o?.alive) this.notify(o, `Tu cultivo de ${p.crop} en (${x},${y}) está listo para cosechar.`); }
    }
  }

  rotFood(season) {
    for (const a of Object.values(this.agents)) {
      if (!a.alive) continue;
      const lost = rotInventory(a.inventory, season.rot * (a.inventory.jar ? 0.5 : 1) * this.rotTemp(a.x, a.y));
      if (a.inventory.jar && Object.keys(a.inventory).some(k => FOOD[k])) this.tstat("objetos", "frasco: comida a medio pudrir");
      if (Object.keys(lost).length) this.notify(a, `Se te pudrió: ${fmtInv(lost)}.`);
    }
    for (const [k, store] of Object.entries(this.chests)) {
      if (store.barrel) { if (Object.keys(store).some(k => FOOD[k])) this.tstat("objetos", "barril: cofre sin pudrir"); continue; } // en un cofre con barril no se pudre nada
      const [x, y] = k.split(",").map(Number);
      rotInventory(store, season.rot * (store.jar ? 0.5 : 1) * (roomEffect(this, x, y, "conserva") || 1) * this.rotTemp(x, y));
    }
  }

  // ---------- trueque ----------
  closeTrade(t, why) {
    this.trades = this.trades.filter(x => x !== t);
    const from = this.agents[t.from];
    if (from) { put(from.inventory, t.give); for (const [it, q] of Object.entries(t.quality || {})) (from.quality ||= {})[it] = Math.max(from.quality[it] || 0, q); }
    if (from?.alive && why !== "la cancelaste") this.notify(from, `Tu oferta ${t.id} se cerró (${why}): te devolvieron ${fmtInv(t.give)}.`);
  }

  tradesFor(a) {
    return (this.trades || []).filter(t => t.from !== a.id && (t.to.kind === "todos" || (t.to.kind === "habitante" && t.to.id === a.id) || (t.to.kind === "fortaleza" && t.to.key === a.fortress)))
      .slice(-6).map(t => ({ id: t.id, from: t.fromName, to: t.to.name, give: fmtInv(t.give), want: fmtInv(t.want), expires_in: Math.max(0, OFFER_TICKS - (this.tick - t.tick)) }));
  }

  // ---------- heridas ----------
  addWound(a, wound, by) {
    a.wounds ||= [];
    if (a.wounds.length >= MAX_WOUNDS) {
      // ya no entra otra: empeora la peor de esa zona (o cualquiera)
      const w = a.wounds.find(x => x.zone === wound.zone) || a.wounds[0];
      w.severity = Math.min(3, w.severity + 1); w.left += HEAL_TICKS; w.treated = false;
    } else a.wounds.push(wound);
    if (wound.severity === 3) {
      this.chronicle(a, `${by} le dejó una herida grave (${describeWound(wound)}).`);
      if (Math.random() < 0.1) this.addScar(a, wound.zone, by);
    }
  }

  addScar(a, zone, by) {
    const sc = SCARS[zone];
    a.scars ||= [];
    if (a.scars.some(x => x.id === sc.id)) return;
    a.scars.push({ ...sc, tick: this.tick });
    this.chronicle(a, `Por ${by}, ${sc.desc}.`);
    this.notify(a, `Te quedó una secuela para siempre: ${sc.desc}.`);
    this.emit("scar", `${a.name} ${sc.desc.split(":")[0]}.`, { agent: a.id });
  }

  woundsStep(a) {
    if (!a.wounds?.length) return;
    const inBed = a.task?.type === "sleep" && a.task.bed;
    for (const w of a.wounds) {
      const age = this.tick - w.tick;
      if (w.bleeding) {
        a.health -= BLEED_PER_TICK[w.severity];
        if (w.severity < 3 && age >= (w.severity === 1 ? 20 : 60)) w.bleeding = false; // solo los graves sangran hasta que alguien los vende
      }
      if (w.kind === "corte" && !w.treated && !w.infected && age === TICKS_PER_DAY && Math.random() < INFECTION_CHANCE) {
        w.infected = true; this.notify(a, `Se te infectó la herida (${w.zone}). Hace falta un ungüento (salve).`);
      }
      if (w.infected) {
        a.health -= 0.08;
        // sin ungüento, la infección se pasa sola a los dos días (si sobrevivís)
        if (age >= 3 * TICKS_PER_DAY) { w.infected = false; this.notify(a, `Te bajó la fiebre: la herida (${w.zone}) ya no está infectada.`); }
        continue;
      }
      if (w.bleeding) continue;
      w.left -= (w.treated ? 2 : 1) * (inBed ? 2 : 1);
    }
    const healed = a.wounds.filter(w => w.left <= 0);
    if (!healed.length) return;
    a.wounds = a.wounds.filter(w => w.left > 0);
    for (const w of healed) {
      this.notify(a, `Se te curó la herida (${w.zone}: ${KINDS[w.kind].desc}).`);
      if (w.severity === 3 && !w.treated && Math.random() < 0.5) this.addScar(a, w.zone, "una herida mal curada");
    }
  }

  creaturesStep() {
    const agents = Object.values(this.agents).filter(a => a.alive);
    for (const c of Object.values(this.creatures)) {
      const s = this.speciesOf(c);
      if (c.hp < s.hp) c.hp = Math.min(s.hp, c.hp + s.regen);
      if (c.asleep) continue;
      if (c.owner) { this.tameStep(c, s); continue; }
      // un ataque que ya cumplió su tiempo se va: no busca pelea (salvo que le peguen), se aleja y, sin nadie cerca, desaparece
      if (c.raid && this.tick >= c.raid.leaves) {
        const near = agents.filter(a => dist(a, c) <= 8);
        const peleando = c.target && near.some(a => a.id === c.target && a.task?.type === "fight" && a.task.target === c.id);
        if (!peleando) {
          if (!near.length || this.tick - c.raid.leaves > TICKS_PER_DAY / 2) {
            delete this.creatures[c.id];
            if (near.length || agents.some(a => dist(a, c) <= HEAR_RADIUS)) this.emit("raid_end", `${s.title} se volvió al monte.`);
            this.tstat("ataques", "una brava se fue sola");
            continue;
          }
          c.target = null; c.goal = null;
          this.stepAway(c, near.sort((p, q) => dist(p, c) - dist(q, c))[0]);
          continue;
        }
      }
      // lejos de todo habitante la criatura queda quieta (no gasta nada); las que van hacia una fortaleza siguen
      if (!c.goal && !agents.some(a => dist(a, c) <= ACTIVE_RADIUS)) continue;
      // velocidad: las lentas se saltean algunos ticks
      c.cd += s.speed;
      if (c.cd < 1) continue;
      c.cd -= 1;
      // trampas
      const under = this.structureAt(c.x, c.y);
      if (under && STRUCTURES[under.type].trap) {
        c.hp -= STRUCTURES[under.type].trap; this.damageStructure(c.x, c.y, 8);
        this.emit("trap", `Una trampa lastimó a ${s.title} en (${c.x},${c.y}).`);
        if (c.hp <= 0) { delete this.creatures[c.id]; this.emit("slay", `${s.title} murió en una trampa.`); continue; }
      }
      // elegir objetivo
      let target = c.target && this.agents[c.target]?.alive ? this.agents[c.target] : null;
      const range = s.sense + (this.isNight ? 2 : 0);
      if (!target && s.aggro >= 1) {
        const near = agents.filter(a => dist(a, c) <= (s.aggro === 1 ? 3 : range)).sort((p, q) => dist(p, c) - dist(q, c));
        target = near[0] || null;
      }
      if (target && s.flees && dist(target, c) <= 2 && c.hp < s.hp) { this.stepAway(c, target); continue; }
      if (target && dist(target, c) > range * 2) { c.target = null; target = null; }
      if (target) {
        c.target = target.id;
        if (dist(target, c) <= 1) { this.hurtAgent(c, target); continue; }
        const p = this.path(c, target, true, s, 600);
        if (p && p.length) { this.moveCreature(c, p[0]); continue; }
        // no hay camino: si puede romper, ataca la barrera que tenga más cerca hacia el objetivo
        if (s.bash && this.bashToward(c, target)) continue;
      }
      // comedoras de madera y furiosas atacan estructuras
      if (s.eatsWood || s.aggro === 3) {
        const st = this.adjacentStructure(c, k => s.aggro === 3 || STRUCTURES[k].wooden);
        if (st) { this.damageStructure(st.x, st.y, s.atk, s.title); continue; }
      }
      if (c.goal) {
        if (dist(c, c.goal) <= 2) { c.goal = null; continue; }
        const p = this.path(c, c.goal, true, s, 1500);
        if (p && p.length) { this.moveCreature(c, p[0]); continue; }
        if (s.bash && this.bashToward(c, c.goal)) continue;
        c.goal = null;
      }
      if (Math.random() < 0.4) this.wander(c);
    }
  }

  visible(c) { return c.cavern == null || this.caverns[c.cavern].revealed; }

  // Refugio ante una criatura: la casilla más cercana (caminando, hasta maxSteps pasos) adonde esa criatura no llega
  // ni puede quedar al lado. Usa las mismas reglas de paso que el mundo: una puerta frena a las criaturas,
  // un muro a todos, el agua a las que no nadan ni vuelan, la roca a las que no cavan.
  // Devuelve { x, y, steps } (steps 0: donde está ya no lo alcanza) o null si no hay ninguno a mano.
  refugeFrom(agent, c, maxSteps = 12) {
    const s = this.speciesOf(c), R = maxSteps + 12, DIRS = [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]];
    const near = (x, y) => Math.abs(x - agent.x) <= R && Math.abs(y - agent.y) <= R;
    const reach = new Set([this.key(c.x, c.y)]), q = [[c.x, c.y]];
    while (q.length) {
      const [x, y] = q.shift();
      for (const [dx, dy] of DIRS) {
        const nx = x + dx, ny = y + dy, k = this.key(nx, ny);
        if (reach.has(k) || !near(nx, ny) || !this.passable(nx, ny, s)) continue;
        reach.add(k); q.push([nx, ny]);
      }
    }
    const exposed = (x, y) => DIRS.some(([dx, dy]) => reach.has(this.key(x + dx, y + dy))) || reach.has(this.key(x, y));
    if (!exposed(agent.x, agent.y)) return { x: agent.x, y: agent.y, steps: 0 };
    const seen = new Set([this.key(agent.x, agent.y)]), q2 = [[agent.x, agent.y, 0]];
    while (q2.length) {
      const [x, y, d] = q2.shift();
      if (d && !exposed(x, y) && !this.occupied(x, y)) return { x, y, steps: d };
      if (d >= maxSteps) continue;
      for (const [dx, dy] of DIRS) {
        const nx = x + dx, ny = y + dy, k = this.key(nx, ny);
        if (seen.has(k) || !this.passable(nx, ny)) continue;
        seen.add(k); q2.push([nx, ny, d + 1]);
      }
    }
    return null;
  }
  // Aviso de peligro para la percepción: la criatura brava más cercana (a 6 casillas o menos) y el refugio más cercano.
  dangerView(agent) {
    const c = Object.values(this.creatures)
      .filter(c => this.visible(c) && !c.asleep && !c.owner && !this.speciesOf(c).tame && this.speciesOf(c).aggro >= 1 && dist(c, agent) <= 6)
      .sort((p, q) => dist(p, agent) - dist(q, agent))[0];
    if (!c) return null;
    const s = this.speciesOf(c), r = this.refugeFrom(agent, c);
    const tip = !r ? "No hay refugio a mano: alejate, metete en la roca cavando o peleá acompañado."
      : r.steps === 0 ? `Donde estás, ${s.title} no te alcanza.`
      : `Refugio a ${r.steps} pasos, en (${r.x},${r.y}): ahí ${s.title} no llega${s.bash ? ", aunque rompe barreras: no te quedes mucho" : ""}.`;
    return { creature: c.id, species: s.title, distance: dist(c, agent), refuge: r, tip };
  }

  // ---------- rebaños, animales domésticos y bestias únicas ----------
  // Un rebaño manso (3 animales) a cierta distancia de un punto de la superficie.
  spawnHerd(near, rnd = Math.random) {
    const sp = this.speciesFor("rebaño", rnd);
    if (sp == null) return 0;
    const p = this.randomNear(near, 25, rnd, 10);
    if (!p) return 0;
    let n = 0;
    for (let k = 0; k < 3; k++) { const q = k ? this.randomNear(p, 2, rnd) : p; if (q) { this.spawnCreature(sp, q.x, q.y); n++; } }
    return n;
  }
  // Nombre de la región donde está y qué da su paisaje ("Bosque de Gulen: leña ×1.3").
  regionLine(a) {
    const r = this.regionOf(a.x, a.y), e = levelOfY(a.y) === 0 && regionEffect(r);
    return r ? (e ? `${r.name}: ${e.says}` : r.name) : undefined;
  }
  // Qué del terreno de alrededor (lo que pisa y las 8 casillas vecinas) cambia lo que le conviene hacer.
  groundNote(a) {
    for (const [tile, note] of GROUND_NOTES) if (this.near(a.x, a.y, 1, tile)) return note;
    return undefined;
  }
  // ¿Hay alguna casilla de estos tipos a r o menos?
  near(x, y, r, ...tiles) {
    for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) if (tiles.includes(this.tile(x + dx, y + dy))) return true;
    return false;
  }
  // ¿La estación de esta receta está pegada al magma? Entonces no hace falta carbón.
  magmaStation(a, r) {
    if (!MAGMA_STATIONS.includes(r.station) || levelOfY(a.y) !== DEPTHS) return false;
    const st = this.nearest(a, (x, y) => this.structureAt(x, y)?.type === r.station, false, 3);
    return !!st && dist(st, a) <= 2 && this.near(st.x, st.y, MAGMA_RANGE, "magma");
  }
  // Lo que pasa al terminar de cavar: la roca húmeda deja entrar el agua y el magma quema al que cava pegado.
  afterDig(a, x, y, was) {
    if (was === "wet_rock") { this.setTile(x, y, "puddle"); this.tstat("inundación", "roca húmeda"); return " El agua se filtró por la roca húmeda: quedó un charco."; }
    if (this.near(x, y, 1, "magma") && Math.random() < MAGMA_BURN) {
      this.setTile(x, y, "magma");
      (a.wounds ||= []).push({ zone: "brazos", kind: "golpe", severity: 1, bleeding: false, treated: false, infected: false, tick: this.tick, left: HEAL_TICKS * 2 });
      this.tstat("quemadura", "magma");
      return " El magma de al lado entró al túnel y te quemaste los brazos.";
    }
    return "";
  }
  // ¿Hay agua de algún tipo cerca para un pozo?
  wetNear(x, y, r = WELL_RANGE) {
    for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) if (WELL_SOURCES.includes(this.tile(x + dx, y + dy))) return true;
    return false;
  }
  // ¿El corral de este animal está sobre pasto? (5 casillas o más de pasto a 2 de distancia)
  grazes(c) {
    if (!c.home) return false;
    let n = 0;
    for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) if (PASTURE.includes(this.tile(c.home.x + dx, c.home.y + dy))) n++;
    return n >= (regionEffect(this.regionOf(c.home.x, c.home.y))?.pasture || PASTURE_MIN);
  }
  // Mediciones del terreno, para ver cada semana si los enanos aprovechan las diferencias:
  // dónde siembran, qué los enferma, dónde pescan, cuánto usan el pozo y el pasto.
  // También "objetos": cuántas veces actuó un objeto que sirve llevado encima (amuleto, kit, frasco, barril).
  tstat(kind, key) {
    const t = (this.terrainStats ||= {});
    (t[kind] ||= {})[key] = (t[kind][key] || 0) + 1;
  }
  penNear(c) {
    const pen = this.nearest(c, (x, y) => this.structureAt(x, y)?.type === "pen", false, PEN_RANGE);
    return pen ? { x: pen.x, y: pen.y } : null;
  }
  // Un animal domado vuelve a su corral; sin corral, sigue a su dueño. Nunca ataca.
  tameStep(c, s) {
    c.cd += s.speed;
    if (c.cd < 1) return;
    c.cd -= 1;
    if (c.home && this.structureAt(c.home.x, c.home.y)?.type !== "pen") c.home = this.penNear(c);
    const owner = this.agents[c.owner];
    const goal = c.home || (owner?.alive && levelOfY(owner.y) === levelOfY(c.y) ? owner : null);
    if (goal && dist(c, goal) > (c.home ? 2 : 3)) {
      const p = this.path(c, goal, true, s, 400);
      if (p && p.length) { this.moveCreature(c, p[0]); return; }
    }
    if (Math.random() < 0.2) {
      const [dx, dy] = [[1, 0], [-1, 0], [0, 1], [0, -1]][Math.floor(Math.random() * 4)];
      if (!goal || dist({ x: c.x + dx, y: c.y + dy }, goal) <= 3) this.moveCreature(c, [c.x + dx, c.y + dy]);
    }
  }
  // Una vez por día: lo que dan los animales domados, las crías y rebaños nuevos en la superficie.
  animalsDay() {
    const tame = Object.values(this.creatures).filter(c => c.owner);
    for (const c of tame) {
      const s = this.speciesOf(c), owner = this.agents[c.owner];
      if (!owner?.alive) { delete c.owner; delete c.home; delete c.stock; continue; } // se vuelve salvaje
      if (!s.product) continue;
      const grazing = this.grazes(c);
      c.stock = Math.min(3, (c.stock || 0) + (grazing ? 2 : 1));
      if (grazing) this.tstat("pastoreo", "día");
      const chest = this.nearest(c, (x, y) => this.structureAt(x, y)?.type === "chest", false, 3);
      if (chest) {
        const k = this.key(chest.x, chest.y);
        this.chests[k] ||= {}; this.chests[k][s.product] = (this.chests[k][s.product] || 0) + c.stock;
      } else if (dist(owner, c) <= 6) owner.inventory[s.product] = (owner.inventory[s.product] || 0) + c.stock;
      else continue;
      c.stock = 0;
    }
    // crías: cada 3 días, dos animales de la misma especie en un corral tienen una cría (hasta MAX_PEN por corral)
    if (this.day % 3 === 0) {
      const pens = new Map();
      for (const c of tame) if (c.owner && c.home) { const k = this.key(c.home.x, c.home.y); (pens.get(k) || pens.set(k, []).get(k)).push(c); }
      for (const group of pens.values()) {
        if (group.length >= MAX_PEN) continue;
        const bySp = {};
        for (const c of group) (bySp[c.sp] ||= []).push(c);
        for (const g of Object.values(bySp)) {
          if (g.length < 2) continue;
          const p = this.randomNear(g[0], 2);
          if (!p) continue;
          const pup = this.spawnCreature(g[0].sp, p.x, p.y, { owner: g[0].owner, home: g[0].home });
          const s = this.speciesOf(pup);
          if (this.agents[pup.owner]) this.notify(this.agents[pup.owner], `En tu corral de (${pup.home.x},${pup.home.y}) nació una cría de ${s.title} (${pup.id}).`);
          break;
        }
      }
    }
    // rebaños salvajes nuevos si quedan pocos cerca de quienes andan por la superficie
    const walkers = Object.values(this.agents).filter(a => a.alive && levelOfY(a.y) === 0);
    const wild = Object.values(this.creatures).filter(c => !c.owner && this.speciesOf(c).habitat === "rebaño").length;
    if (walkers.length && wild < 6 && this.awakeCreatures() < MAX_CREATURES - 3) this.spawnHerd(walkers[Math.floor(Math.random() * walkers.length)]);
  }
  // ---------- temperatura y enfermedades ----------
  // Grados en una casilla: la estación y la noche afuera, estable bajo tierra; los fuegos calientan a 3 casillas
  // y un piso de tablones (floor) en la superficie abriga a medias (un cuarto techado).
  tempAt(x, y) {
    const lvl = levelOfY(y), up = isHigh(lvl) ? lvl - DEPTHS : 0; // en la montaña, 4 grados menos por piso de altura
    let t = lvl && !up ? UNDERGROUND_TEMP + 2 * lvl : SEASON_TEMP[this.season.id] - (this.isNight ? 4 : 0) - (this.coldSnapAt(x, y) ? COLD_SNAP_DROP : 0) - 4 * up;
    if ((!lvl || up) && this.structureAt(x, y)?.type === "floor") t += (15 - t) / 2;
    let heat = 0;
    for (let dy = -3; dy <= 3; dy++) for (let dx = -3; dx <= 3; dx++) { const s = this.structureAt(x + dx, y + dy); if (s && HEAT[s.type]) heat += HEAT[s.type]; }
    if (levelOfY(y) === DEPTHS && this.near(x, y, MAGMA_RANGE, "magma")) heat += MAGMA_HEAT;
    return Math.round(t + Math.min(20, heat));
  }
  // Lo frío conserva: bajo 8 grados la comida se pudre a la mitad; sobre 25, un 30 % más.
  rotTemp(x, y) { const t = this.tempAt(x, y); return t < 8 ? 0.5 : t > 25 ? 1.3 : 1; }
  infect(a, id, why) {
    if (a.sick || !a.alive || (a.immune?.[id] || 0) > this.tick) return false;
    a.sick = { id, left: DISEASES[id].ticks, since: this.tick };
    this.notify(a, `Te enfermaste de ${DISEASES[id].desc} (${why}). Dormir en una cama ayuda a curarse.`);
    this.chronicle(a, `Se enfermó de ${DISEASES[id].desc}.`);
    const f = this.fortressOf(a); if (f) this.fortressLog(f, `${a.name} se enfermó de ${DISEASES[id].desc}.`);
    return true;
  }
  sicknessTick(a) {
    const d = DISEASES[a.sick.id];
    a.health -= d.health;
    a.sick.left -= a.task?.type === "sleep" && a.task.bed ? 2 : 1;
    if (a.sick.left > 0) return;
    (a.immune ||= {})[a.sick.id] = this.tick + IMMUNE_TICKS;
    this.notify(a, `Te curaste de ${d.desc}.`);
    delete a.sick;
  }
  // Cada 6 ticks: frío y calor en el ánimo, contagios y lo que enferma.
  healthStep(a) {
    const t = this.tempAt(a.x, a.y), soon = this.tick + 12;
    a.temp = t;
    if (a.cold) feel(a, "tiene frío", -5, soon);
    else if (t > HOT) feel(a, "tiene calor", -4, soon);
    if (a.sick) {
      const d = DISEASES[a.sick.id];
      feel(a, `está enfermo de ${d.desc}`, d.mood, soon);
      if (d.contagion) for (const o of Object.values(this.agents)) if (o !== a && o.alive && dist(o, a) <= 1 && Math.random() < d.contagion) this.infect(o, a.sick.id, `se lo contagió ${a.name}`);
      return;
    }
    if (a.cold && Math.random() < CHANCE.cold) { this.infect(a, "gripe", "por andar con frío y sin abrigo"); return; }
    const corpse = Object.values(this.agents).some(o => !o.alive && !o.buried && dist(o, a) <= 3 && this.tick - (o.diedAt ?? 0) >= TICKS_PER_DAY);
    if (corpse && Math.random() < CHANCE.corpse) this.infect(a, "peste", "por estar cerca de un muerto sin enterrar");
  }

  // ---------- ánimo, habitaciones y entierros ----------
  // Valor de una habitación: lo que hay construido a 2 casillas o menos de un punto (sin contar el mueble mismo).
  roomValue(x, y) {
    let v = 0;
    for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) {
      const s = (dx || dy) && this.structureAt(x + dx, y + dy);
      if (s && !STRUCTURES[s.type].natural && s.type !== "plot" && !s.by?.startsWith("restos")) v += STRUCTURES[s.type].value;
    }
    return v;
  }
  // La mejor habitación de un mueble en el territorio (-1 si no hay ninguno).
  bestRoom(f, type) {
    let best = -1;
    for (const [k, s] of Object.entries(this.structures)) {
      if (s.type !== type || s.by?.startsWith("restos")) continue;
      const [x, y] = k.split(",").map(Number);
      if (this.inTerritory(f, { x, y })) best = Math.max(best, this.roomValue(x, y));
    }
    return best;
  }
  hasArmor(a) { return Object.keys(a.inventory).some(k => ARMORS[k] || HELMETS[k]); }
  // Una línea corta: "contento (78): comió bien, durmió en un dormitorio lindo".
  moodView(a) {
    const m = a.mood ?? MOOD_START, why = moodTarget(a, this.tick).why.slice(0, 3).map(([t]) => t);
    return `${moodWord(m)} (${Math.round(m)})${why.length ? ": " + why.join(", ") : ""}`;
  }
  moodFromMeal(a, item) {
    const day = this.tick + TICKS_PER_DAY;
    const table = this.nearStructure(a, "table", 2);
    const room = table ? this.roomValue(table.x, table.y) + 4 * (roomEffect(this, table.x, table.y, "animo") || 0) : 0;
    if (item === "brew") feel(a, table ? "tomó en la taberna" : "tomó brew", table ? 6 + Math.min(6, Math.floor(room / 4)) : 4, day);
    else if (GOOD_FOOD.includes(item)) feel(a, "comió bien", 5, day);
    if (table && item !== "brew") feel(a, "comió en el comedor", 3 + Math.min(8, Math.floor(room / 4)), day);
  }
  moodFromSleep(a, inBed) {
    const day = this.tick + TICKS_PER_DAY;
    if (!inBed) { feel(a, "durmió en el suelo", -5, day); return; }
    const bed = this.nearStructure(a, "bed", 0);
    const room = bed ? this.roomValue(bed.x, bed.y) : 0;
    feel(a, room >= 8 ? "durmió en un dormitorio lindo" : "durmió en una cama", 3 + Math.min(10, Math.floor(room / 3)), day);
    if (this.inOwnTerritory(a)) feel(a, "durmió en su casa", HOME_SLEEP_MOOD, day);
  }
  // Cada 6 ticks: el ánimo se acerca a lo que pide lo que vive; rezar junto a un altar levanta.
  moodStep(a) {
    a.lealtad = lealtad(this, a);
    verArte(this, a);
    a.mood ??= MOOD_START;
    const altar = this.nearStructure(a, "altar", 2);
    if (altar && !(a.feelings || []).some(x => x.t === "rezó en el templo" && x.until > this.tick)) feel(a, "rezó en el templo", 4 + Math.min(8, Math.floor(this.roomValue(altar.x, altar.y) / 4) + (roomEffect(this, a.x, a.y, "animo") || 0)), this.tick + 2 * TICKS_PER_DAY);
    a.feelings = (a.feelings || []).filter(x => x.until > this.tick);
    const { target } = moodTarget(a, this.tick);
    const before = moodWord(a.mood);
    a.mood += (target - a.mood) * 0.1;
    const now = moodWord(a.mood);
    if (now !== before && (now === "en crisis" || before === "en crisis")) {
      this.notify(a, now === "en crisis" ? "Estás en crisis: todo te cuesta mucho más. Comer bien, dormir en una cama y estar cerca de los tuyos ayuda." : "Saliste de la crisis.");
      if (now === "en crisis") {
        this.emit("crisis", `${a.name} está en crisis.`, { agent: a.id });
        const f = this.fortressOf(a);
        this.aiAsk("crisis", { name: a.name, vocation: a.vocation, why: moodTarget(a, this.tick).why.filter(([, d]) => d < 0).slice(0, 3).map(([t]) => t), has_brew: !!a.inventory.brew, fortress: f?.name || null }, a.id);
      }
    }
  }
  // Una vez por día: lo que exige cada cargo y los muertos sin enterrar.
  moodDay() {
    const day = this.tick + TICKS_PER_DAY + 6;
    for (const f of Object.values(this.fortresses)) {
      const members = f.members.map(id => this.agents[id]).filter(a => a?.alive);
      for (const a of members) {
        const role = this.roleOf(a), dem = DEMANDS[role];
        if (!dem) continue;
        if (dem.check(this, f, a)) feel(a, `su cargo de ${role} está bien atendido`, 5, day);
        else feel(a, `como ${role} exige ${dem.text}`, -10, day);
      }
      const unburied = Object.values(this.agents).filter(d => !d.alive && !d.buried && d.diedIn === f.key && this.tick - (d.diedAt || 0) >= TICKS_PER_DAY);
      if (unburied.length) for (const a of members) feel(a, "hay compañeros sin enterrar", -Math.min(15, 5 * unburied.length * idealDa(f, "sin_enterrar")), day);
      sociedadDay(this, f, day);
    }
  }
  // Al terminar una lápida (tomb): entierra al muerto sin enterrar más cercano a 20 casillas o menos.
  bury(by, x, y) {
    const d = Object.values(this.agents).filter(o => !o.alive && !o.buried && levelOfY(o.y) === levelOfY(y) && dist(o, { x, y }) <= 20).sort((p, q) => dist(p, { x, y }) - dist(q, { x, y }))[0];
    if (!d) { by.lastResult = `Terminaste una lápida en (${x},${y}), pero no hay ningún muerto sin enterrar cerca.`; return; }
    d.buried = { x, y };
    this.structures[this.key(x, y)].name = `Aquí yace ${d.name}`;
    by.lastResult = `Enterraste a ${d.name} en (${x},${y}).`;
    this.chronicle(by, `Enterró a ${d.name}.`);
    const f = d.diedIn && this.fortresses[d.diedIn];
    if (f) {
      this.fortressLog(f, `${by.name} enterró a ${d.name}.`);
      for (const id of f.members) if (this.agents[id]?.alive) {
        const m = this.agents[id], pena = (m.feelings || []).find(x => x.t === `murió ${d.name}`);
        if (pena) pena.d = Math.round(pena.d / 2); // despedirlo alivia
        feel(m, `enterraron a ${d.name}`, 5, this.tick + 2 * TICKS_PER_DAY);
      }
      f.honor = (f.honor || 0) + idealDa(f, "honor_tumba", 0);
    }
    this.emit("burial", `${by.name} enterró a ${d.name} en (${x},${y}).`, { agent: by.id });
  }

  // ---------- IA del mundo (gasto bajo): pedidos para el narrador externo, con regla de respaldo ----------
  // narratorOn lo prende el servidor si hay NARRATOR_TOKEN; no se guarda con el mundo.
  aiAsk(kind, data, about = null) {
    if (!this.narratorOn) return this.aiFallback({ kind, data, about });
    const q = (this.aiQueue ||= []);
    while (q.length >= MAX_QUEUE) this.aiFallback(q.shift());
    const req = { id: `ia${(this.aiNext = (this.aiNext || 0) + 1)}`, kind, data, about, tick: this.tick };
    q.push(req);
    return req;
  }
  aiPending() { return (this.aiQueue || []).map(({ id, kind, data }) => ({ id, kind, data })); }
  aiAnswer(id, answer) {
    const q = this.aiQueue || [], i = q.findIndex(r => r.id === id);
    if (i < 0) return { ok: false, message: "Ese pedido ya no está (venció o ya se contestó)." };
    const req = q[i], v = checkAnswer(req.kind, answer);
    if (v.error) return { ok: false, message: v.error };
    q.splice(i, 1);
    this.aiApply(req, v);
    return { ok: true };
  }
  // Cada 6 ticks: vencen los pedidos sin respuesta y, con narrador, se piden la crónica del día y el resumen de la semana.
  aiStep(now = Date.now()) {
    for (const r of (this.aiQueue || []).filter(r => this.tick - r.tick >= AI_WAIT_TICKS)) { this.aiQueue.splice(this.aiQueue.indexOf(r), 1); this.aiFallback(r); }
    if (!this.narratorOn) return;
    const pending = k => (this.aiQueue || []).some(r => r.kind === k);
    this.aiClock ||= { chronicle: now, summary: now, lastEvent: this.log.at(-1)?.id || 0 };
    if (now - this.aiClock.chronicle >= CHRONICLE_EVERY_MS && !pending("cronica")) {
      const evs = this.log.filter(e => e.id > this.aiClock.lastEvent && !AI_SKIP_EVENTS.has(e.type));
      this.aiClock.chronicle = now;
      if (evs.length) {
        this.aiClock.lastEvent = this.log.at(-1).id;
        const pick = evs.length > 40 ? evs.filter((_, i) => i % Math.ceil(evs.length / 40) === 0) : evs;
        this.aiAsk("cronica", { from: evs[0].clock, to: evs.at(-1).clock, events: pick.map(e => String(e.text).slice(0, 160)) });
      }
    }
    this.aiClock.leaders ||= {};
    for (const civ of Object.values(this.fortresses).length ? this.civs : []) {
      this.aiClock.leaders[civ.id] ??= now;
      if (now - this.aiClock.leaders[civ.id] < LEADER_EVERY_MS || (this.aiQueue || []).some(r => r.kind === "lider" && r.about === civ.id)) continue;
      this.aiClock.leaders[civ.id] = now;
      const k = kindOf(civ);
      this.aiAsk("lider", {
        civ: civ.name, kind: k.desc, warlike: !!k.warlike, sells: Object.keys(k.sells), likes: k.buys,
        fortresses: Object.values(this.fortresses).filter(f => this.fortressMembers(f).length).slice(0, 8).map(f => ({ name: f.name, relation: this.relation(f, civ), feeling: relationWord(this.relation(f, civ)), wealth: this.wealth(f), members: this.fortressMembers(f).length, caravan_there: f.caravan?.civ === civ.id, owes_tribute: f.tribute?.civ === civ.id })),
      }, civ.id);
    }
    if (now - this.aiClock.summary >= SUMMARY_EVERY_MS && !pending("resumen")) {
      this.aiClock.summary = now;
      const days = (this.worldChronicle || []).filter(e => e.kind === "día").slice(-7).map(e => e.text);
      if (days.length) this.aiAsk("resumen", { entries: days });
    }
  }
  aiApply(req, v) {
    if (req.kind === "cronica" || req.kind === "resumen") {
      (this.worldChronicle ||= []).push({ day: Math.floor(this.tick / TICKS_PER_DAY) + 1, clock: this.clock(), kind: req.kind === "cronica" ? "día" : "semana", text: v.text });
      this.worldChronicle = this.worldChronicle.slice(-MAX_WORLD_CHRONICLE);
      this.emit("world_chronicle", req.kind === "cronica" ? "El cronista del mundo escribió una entrada nueva." : "El cronista del mundo escribió el resumen de la semana.");
    } else if (req.kind === "lider") {
      const civ = this.civs.find(c => c.id === req.about), f = Object.values(this.fortresses).find(o => o.name.toLowerCase() === v.fortress.toLowerCase());
      if (!civ || !f) return;
      const said = v.message ? ` Mandan a decir: «${v.message}»` : "";
      if (v.action === "regalo") {
        this.changeRelation(f, civ, 5);
        const lead = this.fortressMembers(f).find(a => f.roles[a.id] === "cabecilla"), item = Object.keys(kindOf(civ).sells)[0];
        if (lead && item) put(lead.inventory, { [item]: 2 });
        this.tellFortress(f, `${civ.name} le manda un regalo a ${f.name}${lead && item ? ` (2 ${item} para ${lead.name})` : ""}.${said}`);
      } else if (v.action === "caravana") {
        if (!this.sendCaravan(f, 0, Math.random, civ)) return;
        if (said) this.tellFortress(f, said.trim());
      } else if (v.action === "pedir_tributo") {
        if (!kindOf(civ).warlike || f.tribute) return;
        this.demandTribute(f, civ);
        if (said) this.tellFortress(f, said.trim());
      } else if (v.action === "amenazar") {
        this.changeRelation(f, civ, -5);
        this.tellFortress(f, `${civ.name} amenaza a ${f.name}.${said}`);
      } else return;
      this.fortressLog(f, `${civ.name}: ${v.action.replace("_", " ")}.`);
      (this.civLog ||= []).push({ day: Math.floor(this.tick / TICKS_PER_DAY) + 1, civ: civ.name, fortress: f.name, action: v.action });
      this.civLog = this.civLog.slice(-20);
    } else if (req.kind === "embajada") {
      const f = this.fortresses[req.about], civ = this.civByName(req.data.civ);
      if (!f || !civ) return;
      const d = { paz: 10, trato: 3, rechazo: 0, ofensa: -10 }[v.outcome];
      this.changeRelation(f, civ, d);
      if (v.outcome === "trato") this.sendCaravan(f, 0, Math.random, civ);
      const word = { paz: "acepta la paz", trato: "acepta un trato y manda una caravana", rechazo: "no acepta", ofensa: "se ofendió" }[v.outcome];
      this.tellFortress(f, `${civ.name} contestó a tu enviado: ${word} (relación ${d >= 0 ? "+" : ""}${d}).${v.reply ? ` «${v.reply}»` : ""}`);
      this.fortressLog(f, `${civ.name} contestó al enviado: ${word}.`);
    } else if (req.kind === "crisis") {
      const a = this.agents[req.about];
      if (!a?.alive) return;
      let r = v.reaction;
      const items = Object.keys(a.inventory).filter(k => a.inventory[k] > 0 && !VALUABLES.has(k));
      if (r === "rabieta" && !items.length) r = "llora";
      if (r === "se_emborracha" && !a.inventory.brew) r = "llora";
      let desc;
      if (r === "se_encierra" || r === "vaga") { desc = r === "vaga" ? "anda vagando sin rumbo" : "se encerró a solas"; a.task = null; a.plan = null; a.crisis = { until: this.tick + CRISIS_TICKS, desc }; }
      else if (r === "rabieta") { const it = items[Math.floor(Math.random() * items.length)], n = Math.ceil(a.inventory[it] / 2); take(a.inventory, { [it]: n }); desc = `rompió ${n} ${it} en un ataque de furia`; }
      else if (r === "se_emborracha") { take(a.inventory, { brew: 1 }); feel(a, "se emborrachó para olvidar", 6, this.tick + TICKS_PER_DAY); desc = "se emborrachó"; a.crisis = { until: this.tick + CRISIS_TICKS / 3, desc }; }
      else if (r === "pide_ayuda") {
        desc = "pidió ayuda a los suyos";
        const f = this.fortressOf(a);
        if (f) this.tellFortress(f, `${a.name} está en crisis y pide ayuda${v.says ? `: «${v.says}»` : "."}`);
        if (f && this.fortressMembers(f).some(o => o !== a && dist(o, a) <= 3)) feel(a, "lo acompañaron en la crisis", 8, this.tick + TICKS_PER_DAY);
      } else desc = "lloró un largo rato";
      this.notify(a, `En tu crisis ${desc}${v.says ? `: «${v.says}»` : "."}`);
      this.chronicle(a, `En una crisis ${desc}.`);
      this.emit("crisis_act", `${a.name}, en crisis, ${desc}${v.says ? `: «${v.says}»` : "."}`, { agent: a.id });
    } else if (req.kind === "obra") {
      const a = this.agents[req.about], { item } = req.data;
      (this.masterworks ||= []).push({ item, by: req.data.maker, name: v.name, desc: v.desc || "", day: Math.floor(this.tick / TICKS_PER_DAY) + 1 });
      this.masterworks = this.masterworks.slice(-MAX_MASTERWORKS);
      if (a) {
        ((a.mwNames ||= {})[item] = v.name);
        this.notify(a, `Tu obra maestra (${item}) se llama «${v.name}»${v.desc ? `: ${v.desc}` : "."}`);
        this.chronicle(a, `Bautizó su obra maestra: «${v.name}» (${item}).`);
      }
      this.emit("masterwork_name", `La obra maestra de ${req.data.maker} se llama «${v.name}».`, a ? { agent: a.id } : {});
    }
  }
  // Sin narrador (o sin respuesta a tiempo): la crónica y el resumen no se escriben; la obra recibe un nombre por regla.
  aiFallback(req) {
    if (req.kind === "obra") this.aiApply(req, { name: ruleMasterworkName(Math.random, req.data.maker), desc: "" });
    else if (req.kind === "crisis") this.aiApply(req, { reaction: CRISIS_REACTIONS[Math.floor(Math.random() * CRISIS_REACTIONS.length)], says: "" });
    else if (req.kind === "embajada") {
      const civ = this.civByName(req.data.civ), f = this.fortresses[req.about];
      const good = civ && f && this.relation(f, civ) >= 40;
      this.aiApply(req, good ? { outcome: "trato", reply: "Los recibimos con gusto." } : { outcome: "rechazo", reply: "No tenemos nada que hablar." });
    }
    return null;
  }

  // ---------- historia previa, narrador de eventos y pedidos del cabecilla ----------
  ensureHistory() {
    this.prehistory ||= makePrehistory(mulberry32((this.seed || 1) + 21), placeName, this.civs.map(c => ({ name: c.name, desc: kindOf(c).desc })), this.regions);
  }
  coldSnapAt(x, y) { const f = this.fortressAt(x, y); return !!f && (f.coldSnapUntil || 0) > this.tick; }
  fortressMembers(f) { return f.members.map(id => this.agents[id]).filter(a => a?.alive); }
  // Qué tan bien va: ánimo medio, prestigio y muertes de los últimos 10 días.
  howWellOf(f) {
    const m = this.fortressMembers(f);
    const mood = m.length ? m.reduce((s, a) => s + (a.mood ?? MOOD_START), 0) / m.length : MOOD_START;
    const deaths = Object.values(this.agents).filter(d => !d.alive && d.diedIn === f.key && this.tick - (d.diedAt || 0) < 10 * TICKS_PER_DAY).length;
    return howWell({ mood, prestige: this.prestige(f), deaths });
  }
  plotsOf(f) {
    return Object.entries(this.structures).filter(([k, s]) => { if (s.type !== "plot" || !s.crop) return false; const [x, y] = k.split(",").map(Number); return this.inTerritory(f, { x, y }); }).map(([, s]) => s);
  }
  countBuilt(f, type) {
    let n = 0;
    for (const [k, s] of Object.entries(this.structures)) { if (s.type !== type) continue; const [x, y] = k.split(",").map(Number); if (this.inTerritory(f, { x, y })) n++; }
    return n;
  }
  directorNote(f, text) { (this.directorLog ||= []).push({ day: Math.floor(this.tick / TICKS_PER_DAY), fortress: f.name, text }); this.directorLog = this.directorLog.slice(-20); }
  // Una vez por día: desde el día 3, a veces un suceso para una fortaleza, más duro cuanto mejor le va; y los pedidos del cabecilla.
  directorDay(rnd = Math.random) {
    const forts = Object.values(this.fortresses).filter(f => this.fortressMembers(f).length);
    for (const f of forts) this.requestDay(f, rnd);
    if (this.tick < 3 * TICKS_PER_DAY || !forts.length || rnd() >= EVENT_CHANCE) return null;
    const f = forts[Math.floor(rnd() * forts.length)];
    return this.runEvent(f, pickEvent(this.howWellOf(f), rnd), rnd);
  }
  runEvent(f, id, rnd = Math.random) {
    const members = this.fortressMembers(f), plots = this.plotsOf(f);
    if (id === "plaga" && !plots.length) id = "manada";
    let text;
    if (id === "ola_de_frio") {
      f.coldSnapUntil = this.tick + COLD_SNAP_DAYS * TICKS_PER_DAY;
      text = `Una ola de frío cae sobre ${f.name} por ${COLD_SNAP_DAYS} días: afuera hace ${COLD_SNAP_DROP} grados menos.`;
    } else if (id === "plaga") {
      for (const p of plots) p.progress = (p.progress || 0) / 2;
      text = `Una plaga ataca los cultivos de ${f.name}: perdieron la mitad de lo que habían crecido.`;
    } else if (id === "manada") {
      if (!this.sendRaid(f, true, undefined, true)) return null;
      text = `Una manada hambrienta baja hacia ${f.name}.`;
    } else if (id === "juglar") {
      const last = (this.directorLog || []).filter(e => e.fortress === f.name && e.text === "juglar").at(-1);
      if (last && Math.floor(this.tick / TICKS_PER_DAY) - last.day < 5) return null; // no vuelve tan seguido
      for (const a of members) feel(a, "vino un juglar", 8, this.tick + 2 * TICKS_PER_DAY);
      text = `Un juglar de paso cantó en ${f.name}; todos quedaron de buen humor.`;
    } else if (id === "buena_racha") {
      if (!plots.length) return null;
      for (const p of plots) p.progress = Math.min(1, (p.progress || 0) + 0.3);
      text = `Lluvias justas en ${f.name}: los cultivos crecieron de golpe.`;
    } else if (id === "caravana_extra") {
      if (!this.sendCaravan(f, 0, rnd)) return this.runEvent(f, "juglar", rnd);
      text = null; // sendCaravan ya avisa
    }
    if (text) { this.tellFortress(f, text); this.fortressLog(f, text); this.emit("event", text); }
    this.directorNote(f, id);
    return id;
  }
  // Cada REQUEST_EVERY días el cabecilla pide un objeto (en los cofres del territorio) o una obra; tienen REQUEST_DAYS días.
  requestDay(f, rnd = Math.random) {
    const day = Math.floor(this.tick / TICKS_PER_DAY);
    const r = f.request;
    if (r) {
      if (this.requestMet(f, r)) {
        if (r.item) this.takeFromChests(f, r.item, r.qty);
        f.honor = (f.honor || 0) + REQUEST_HONOR;
        const lead = this.fortressMembers(f).find(a => f.roles[a.id] === "cabecilla");
        if (lead) lead.renown += 2;
        for (const a of this.fortressMembers(f)) feel(a, "cumplimos el pedido del cabecilla", 5, this.tick + 2 * TICKS_PER_DAY);
        this.fortressLog(f, `Se cumplió el pedido del cabecilla: ${this.requestView(f)}.`);
        this.tellFortress(f, `Se cumplió el pedido del cabecilla (${this.requestView(f)}): ${f.name} gana ${REQUEST_HONOR} de prestigio.`);
        f.request = null; f.nextRequest = day + REQUEST_EVERY;
      } else if (this.tick >= r.due) {
        for (const a of this.fortressMembers(f)) feel(a, "no cumplimos el pedido del cabecilla", -5, this.tick + 2 * TICKS_PER_DAY);
        this.tellFortress(f, `No se cumplió a tiempo el pedido del cabecilla (${this.requestView(f)}).`);
        f.request = null; f.nextRequest = day + REQUEST_EVERY;
      }
      return;
    }
    f.nextRequest ??= day + REQUEST_EVERY;
    if (day < f.nextRequest) return;
    const pool = REQUESTS.filter(q => q.build ? Object.keys(STRUCTURES[q.build].cost || {}).every(i => this.fabricable(f, i)) : this.fabricable(f, q.item)); // solo pide lo que su gente puede hacer
    if (!pool.length) return;
    const q = pool[Math.floor(rnd() * pool.length)];
    f.request = { ...q, ...(q.build && { base: this.countBuilt(f, q.build) }), due: this.tick + REQUEST_DAYS * TICKS_PER_DAY };
    this.tellFortress(f, `El cabecilla de ${f.name} pide ${this.requestView(f)}. Cumplirlo da prestigio; no cumplirlo baja el ánimo.`);
  }
  // ¿La casa puede conseguir este objeto? Se junta, o hay una receta con sus estaciones en pie y sus ingredientes.
  fabricable(f, item, prof = 0) {
    if (RESOURCES[item]) return true;
    if (prof > 4) return false;
    const st = this.stationsOf(f);
    return Object.values(RECIPES).some(r => r.out?.[item] && (!r.station || st[r.station]) && Object.keys(r.in || {}).every(i => this.fabricable(f, i, prof + 1)));
  }
  requestMet(f, r) {
    if (r.build) return this.countBuilt(f, r.build) > r.base;
    let n = 0;
    for (const [k, items] of Object.entries(this.chests)) { const [x, y] = k.split(",").map(Number); if (this.inTerritory(f, { x, y })) n += items[r.item] || 0; }
    return n >= r.qty;
  }
  takeFromChests(f, item, qty) {
    for (const [k, items] of Object.entries(this.chests)) {
      if (qty <= 0) break;
      const [x, y] = k.split(",").map(Number);
      if (!this.inTerritory(f, { x, y }) || !items[item]) continue;
      const n = Math.min(qty, items[item]); items[item] -= n; qty -= n;
      if (!items[item]) { delete items[item]; delete this.chestQuality?.[k]?.[item]; }
    }
  }
  requestView(f) {
    const r = f.request;
    if (!r) return null;
    const what = r.build ? `construir un ${r.build}` : `${r.qty} ${r.item} en un cofre del territorio`;
    return `${what}, hasta el día ${Math.floor(r.due / TICKS_PER_DAY) + 1}`;
  }

  // ---------- pueblos vecinos (por reglas) ----------
  ensureCivs() {
    if (!this.civs?.length) this.civs = makeCivs(mulberry32((this.seed || 1) + 9));
    for (const civ of this.civs) {
      if (!kindOf(civ).warlike || this.species.some(sp => sp.civ === civ.id)) continue;
      this.species.push(warriorSpecies(civ));
    }
  }
  civByName(name) { return (this.civs || []).find(c => c.name.toLowerCase() === String(name).toLowerCase()); }
  relation(f, civ) { return (f.relations ||= {})[civ.id] ??= kindOf(civ).warlike ? 35 : 50; }
  changeRelation(f, civ, d) { f.relations[civ.id] = Math.max(0, Math.min(100, this.relation(f, civ) + d)); }
  tellFortress(f, text) { for (const id of f.members) if (this.agents[id]?.alive) this.notify(this.agents[id], text); }
  // Al empezar cada estación: una caravana a cada fortaleza (del pueblo que mejor se lleva con ella, si no está peleado)
  // y un pedido de tributo de los pueblos belicosos que se llevan mal con ella o la ven rica.
  civsSeason(rnd = Math.random) {
    for (const f of Object.values(this.fortresses)) {
      this.sendCaravan(f, 30, rnd);
      if (f.tribute) continue;
      const wealth = this.wealth(f);
      const civ = this.civs.find(c => kindOf(c).warlike && (this.relation(f, c) < 30 || (wealth > 300 && this.relation(f, c) < 60)));
      if (civ) this.demandTribute(f, civ);
    }
  }
  // Un pueblo belicoso le exige tributo a una fortaleza.
  demandTribute(f, civ) {
    f.tribute = { civ: civ.id, value: tributeOf(this.wealth(f)), paid: 0, due: this.tick + TRIBUTE_DAYS * TICKS_PER_DAY };
    this.tellFortress(f, `${civ.name} exige a ${f.name} un tributo de ${f.tribute.value} de valor antes del día ${Math.floor(f.tribute.due / TICKS_PER_DAY) + 1}, o atacará. Se paga con offer_trade a "${civ.name}" con want "nada".`);
    this.fortressLog(f, `${civ.name} exigió un tributo de ${f.tribute.value}.`);
    this.emit("tribute", `${civ.name} exige tributo a ${f.name}.`);
  }
  // Una caravana del pueblo (con relación minRel o más) a una fortaleza, si no hay otra.
  sendCaravan(f, minRel = 30, rnd = Math.random, only = null) {
    const civs = this.civs.filter(c => (!only || c === only) && this.relation(f, c) >= minRel);
    if (!civs.length || f.caravan) return false;
    const civ = civs[Math.floor(rnd() * civs.length)], k = kindOf(civ);
    const goods = Object.fromEntries(Object.entries(k.sells).map(([it, n]) => [it, Math.max(1, Math.round(n * (0.5 + rnd())))]));
    f.caravan = { civ: civ.id, until: this.tick + CARAVAN_DAYS * TICKS_PER_DAY, goods };
    const msg = `Llegó a ${f.name} una caravana de ${civ.name} (${k.desc}) por ${CARAVAN_DAYS} días: vende ${fmtInv(goods)} y le gusta ${k.buys.join(", ")}. Se negocia con offer_trade a "${civ.name}".`;
    this.tellFortress(f, msg); this.fortressLog(f, `Llegó una caravana de ${civ.name}.`);
    this.emit("caravan", `Una caravana de ${civ.name} llegó a ${f.name}.`);
    return true;
  }
  // Una vez por día: se van las caravanas y se cobra (o se ataca) por los tributos vencidos.
  civsDay() {
    campamentosDay(this);
    for (const f of Object.values(this.fortresses)) {
      if (f.caravan && this.tick >= f.caravan.until) {
        const civ = this.civs.find(c => c.id === f.caravan.civ);
        if (civ) cancionViaja(this, f, civ);
        delete f.caravan; this.fortressLog(f, `Se fue la caravana de ${civ?.name}.`);
      }
      if (f.tribute && this.tick >= f.tribute.due) {
        const civ = this.civs.find(c => c.id === f.tribute.civ);
        delete f.tribute;
        if (civ) this.civAttack(f, civ);
      }
    }
  }
  civAttack(f, civ, rnd = Math.random) {
    this.changeRelation(f, civ, -10);
    const sp = this.species.findIndex(x => x.civ === civ.id);
    const p = this.randomNear({ x: f.x, y: f.y % STRIDE }, 30, rnd, 20);
    if (sp < 0 || !p) return 0;
    let n = 0;
    for (let k = 0; k < RAIDERS; k++) { const q = k ? this.randomNear(p, 2, rnd) : p; if (q) { this.spawnCreature(sp, q.x, q.y, { goal: { x: f.x, y: f.y } }); n++; } }
    this.discover(sp);
    this.tellFortress(f, `¡${civ.name} manda ${n} guerreros contra ${f.name} porque no pagó el tributo! Vienen desde (${p.x},${p.y}).`);
    this.fortressLog(f, `${civ.name} atacó por el tributo impago.`);
    this.emit("raid", `${civ.name} ataca a ${f.name}: ${n} guerreros vienen desde (${p.x},${p.y}).`);
    return n;
  }
  // offer_trade a un pueblo: con su caravana en tu fortaleza, el trueque es al instante; con want vacío es regalo o tributo.
  tradeWithCiv(agent, civ, give, want) {
    const f = this.fortressOf(agent);
    const fail = message => ({ ok: false, message }), ok = message => ({ ok: true, message });
    if (!f) return fail(`Con ${civ.name} se trata en nombre de una fortaleza: primero unite a una.`);
    if (!this.inTerritory(f, agent)) return fail(`Tenés que estar dentro del territorio de ${f.name}.`);
    const inv = agent.inventory, missing = lacks(inv, give);
    if (missing) return fail(`Te falta: ${missing}.`);
    const drop = () => { take(inv, give); for (const it of Object.keys(give)) this.passQuality(agent.quality, inv, {}, it); };
    if (!Object.keys(want).length) {
      const v = lotValue(give);
      drop();
      if (f.tribute?.civ === civ.id) {
        f.tribute.paid += v;
        if (f.tribute.paid >= f.tribute.value) {
          delete f.tribute; this.changeRelation(f, civ, 10);
          this.tellFortress(f, `${agent.name} terminó de pagar el tributo a ${civ.name}: no habrá ataque.`);
          this.fortressLog(f, `${agent.name} pagó el tributo a ${civ.name}.`);
          return ok(`Pagaste el tributo a ${civ.name}. Relación: ${relationWord(this.relation(f, civ))}.`);
        }
        return ok(`Entregaste ${v} de valor; faltan ${f.tribute.value - f.tribute.paid} para el tributo a ${civ.name}.`);
      }
      this.changeRelation(f, civ, Math.min(10, Math.round(v / 10)));
      return ok(`Le regalaste ${fmtInv(give)} a ${civ.name}. Relación: ${relationWord(this.relation(f, civ))}.`);
    }
    const car = f.caravan?.civ === civ.id ? f.caravan : null;
    if (!car) return fail(`No hay ninguna caravana de ${civ.name} en ${f.name} ahora (llegan al empezar cada estación).`);
    const short = Object.entries(want).filter(([k, n]) => (car.goods[k] || 0) < n).map(([k]) => k);
    if (short.length) return fail(`La caravana no tiene tanto ${short.join(", ")}. Vende: ${fmtInv(car.goods)}.`);
    const cost = Math.ceil(lotValue(want) * priceFactor(this.relation(f, civ))), pay = Math.floor(buyValue(civ, give));
    if (pay < cost) return fail(`Por eso piden ${cost} de valor y lo tuyo vale ${pay} para ellos (pagan entero lo que les gusta: ${kindOf(civ).buys.join(", ")}; lo demás, la mitad).`);
    drop(); put(inv, want); take(car.goods, want);
    this.changeRelation(f, civ, TRADE_GOOD);
    this.emit("caravan_trade", `${agent.name} cambió con la caravana de ${civ.name}: dio ${fmtInv(give)} y recibió ${fmtInv(want)}.`, { agent: agent.id });
    return ok(`Trato hecho con ${civ.name}: diste ${fmtInv(give)} y recibiste ${fmtInv(want)}.`);
  }

  // Al empezar cada estación, si no queda ninguna viva, aparece una bestia única lejos de las fortalezas.
  maybeBeast(rnd = Math.random) {
    if (this.day < 5 || Object.values(this.creatures).some(c => this.speciesOf(c).unique)) return null;
    const forts = Object.values(this.fortresses);
    const walkers = Object.values(this.agents).filter(a => a.alive && levelOfY(a.y) === 0);
    const near = forts.length ? forts[Math.floor(rnd() * forts.length)] : walkers[Math.floor(rnd() * walkers.length)];
    if (!near) return null;
    // duerme en una caverna oculta del piso más hondo: para encontrarla hay que bajar y cavar hasta ella
    const cav = this.hiddenCavern({ x: near.x, y: near.y }, DEPTHS, rnd);
    if (!cav) return null;
    const p = this.cavernCell(cav, rnd);
    const s = makeSpecies(rnd, "bestia");
    this.species.push(s);
    const c = this.spawnCreature(this.species.length - 1, p.x, p.y, { lair: { x: p.x, y: p.y }, asleep: true, cavern: cav.id });
    this.discover(c.sp);
    this.emit("beast", `Se cuenta que ${s.title}, una bestia única, duerme en una caverna oculta del piso -${DEPTHS} (${DEPTH_NAMES[DEPTHS]}), cerca de (${p.x},${p.y}). Quien baje, cave hasta ella y la mate se lleva su trofeo y mucha fama.`);
    return c;
  }
  slewBeast(a, s) {
    a.renown += BEAST_RENOWN; feel(a, "mató a la bestia", 10, this.tick + 3 * TICKS_PER_DAY);
    this.chronicle(a, `Mató a ${s.title}, la bestia única, y se quedó con su trofeo (${trophyOf(s)}).`);
    const f = this.fortressOf(a);
    if (f) this.fortressLog(f, `${a.name} mató a ${s.title}, la bestia única.`);
    this.emit("beast_slain", `${a.name} mató a ${s.title}, la bestia única.`, { agent: a.id });
  }

  moveCreature(c, [x, y]) {
    const s = this.speciesOf(c);
    if (this.occupied(x, y) || !this.passable(x, y, s)) return;
    if (s.digs && this.tile(x, y) === "rock") this.setTile(x, y, "tunnel"); // deja una galería detrás
    c.x = x; c.y = y;
  }
  wander(c) {
    const [dx, dy] = [[1, 0], [-1, 0], [0, 1], [0, -1]][Math.floor(Math.random() * 4)];
    if (c.cavern != null) { const cav = this.caverns[c.cavern]; if (!cav.revealed) return; }
    if (c.lair && dist({ x: c.x + dx, y: c.y + dy }, c.lair) > 6) return; // la bestia ronda su guarida
    this.moveCreature(c, [c.x + dx, c.y + dy]);
    this.creatureStairs(c);
  }
  // Las criaturas también suben y bajan por las escaleras, pero solo entre los pisos donde viven
  // (las de pradera y las de cumbre van y vienen por la montaña; las de las cuevas no salen al sol).
  creatureStairs(c, chance = 0.2) {
    if (c.owner || c.lair || c.cavern != null || Math.random() >= chance) return false;
    const st = this.structureAt(c.x, c.y);
    if (st?.type !== "stairs" && st?.type !== "stairs_up") return false;
    const ty = stairTarget(c.y, st.type === "stairs_up");
    if (ty == null || !CREATURE_FLOORS[this.speciesOf(c).habitat]?.includes(levelOfY(ty))) return false;
    const spot = this.nearest({ x: c.x, y: ty }, (x, y) => this.passable(x, y, this.speciesOf(c)) && !this.occupied(x, y), false, 2);
    if (!spot) return false;
    c.x = spot.x; c.y = spot.y; c.target = null;
    return true;
  }
  stepAway(c, from) {
    const x = c.x + Math.sign(c.x - from.x), y = c.y + Math.sign(c.y - from.y);
    this.moveCreature(c, [x, y]);
  }
  adjacentStructure(c, pred) {
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
      const s = this.structureAt(c.x + dx, c.y + dy);
      if (s && !STRUCTURES[s.type].natural && s.by !== "la montaña" && !s.by?.startsWith("restos") && pred(s.type)) return { x: c.x + dx, y: c.y + dy, ...s };
    }
    return null;
  }
  bashToward(c, target) {
    const x = c.x + Math.sign(target.x - c.x), y = c.y + Math.sign(target.y - c.y);
    const s = this.structureAt(x, y);
    if (s && !this.passable(x, y, true)) { this.damageStructure(x, y, this.speciesOf(c).atk, this.speciesOf(c).title); return true; }
    return false;
  }
  // ¿Quedó encerrado entre construcciones? Recorre las casillas a las que llega caminando (hasta max).
  // Si llega a más de max, no está encerrado. Si no, devuelve las construcciones que no se pueden pisar y lo rodean
  // (muros, ventanas, estatuas…). Si lo rodea solo roca, null: de ahí se sale cavando.
  enclosure(agent, max = 40) {
    const seen = new Set([this.key(agent.x, agent.y)]), q = [[agent.x, agent.y]], walls = new Map();
    let reached = 1;
    while (q.length) {
      const [x, y] = q.shift();
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]]) {
        const nx = x + dx, ny = y + dy, k = this.key(nx, ny);
        if (seen.has(k)) continue;
        seen.add(k);
        if (!this.passable(nx, ny)) {
          const s = this.structureAt(nx, ny);
          if (s && !STRUCTURES[s.type].natural && s.type !== "stairs") walls.set(k, { x: nx, y: ny, type: s.type });
          continue;
        }
        if (++reached > max) return null;
        q.push([nx, ny]);
      }
    }
    return walls.size ? [...walls.values()] : null;
  }
  // Quedó del lado de afuera de su propia muralla, o en un bolsillo sin salida: no llega caminando a su casa. Devuelve el muro
  // que tiene que derribar, o la roca que tiene que cavar, para volver a pasar: { x, y, type, do }; o null si no hace falta.
  // Se mira solo cuando algo le falló o tiene hambre, porque recorre todo lo que alcanza (hasta max casillas).
  salidaDe(agent, max = 500) {
    const f = this.fortressOf(agent);
    if (!f || agent.task || levelOfY(agent.y) !== levelOfY(f.y) || !(agent.hunger >= 60 || /No hay camino|No encontrás|No llegás/.test(agent.lastResult || ""))) return null;
    const seen = new Set([this.key(agent.x, agent.y)]), q = [[agent.x, agent.y]], borde = [];
    for (let i = 0; i < q.length; i++) {
      const [x, y] = q[i];
      if (q.length > max) return null; // hay por dónde andar: no está encerrado
      for (const [dx, dy] of [[1, 0], [0, 1], [-1, 0], [0, -1]]) {
        const nx = x + dx, ny = y + dy, k = this.key(nx, ny);
        if (seen.has(k) || !this.inBounds(nx, ny)) continue;
        if (this.passable(nx, ny)) { seen.add(k); q.push([nx, ny]); }
        else borde.push({ x: nx, y: ny, ox: nx + dx, oy: ny + dy });
      }
    }
    const abre = borde.filter(b => this.inBounds(b.ox, b.oy) && !seen.has(this.key(b.ox, b.oy)) && this.passable(b.ox, b.oy)).map(b => {
      const s = this.structureAt(b.x, b.y);
      // un muro, o el mueble que alguien puso tapando el único paso (un altar delante de la puerta encerró a un rey en su dormitorio)
      if (s) return !STRUCTURES[s.type].natural && !["stairs", "stairs_up", "tomb"].includes(s.type) && !Object.values(this.chests[this.key(b.x, b.y)] || {}).some(n => n > 0) && this.demolishRight(agent, b.x, b.y, s) ? { x: b.x, y: b.y, type: s.type, do: "demolish" } : null;
      const t = this.tile(b.x, b.y), pico = agent.inventory.pickaxe;
      return DIGGABLE[t] && (["rock", "wet_rock"].includes(t) || pico) ? { x: b.x, y: b.y, type: this.tile(b.x, b.y), do: "dig" } : null;
    }).filter(Boolean);
    const muro = b => ["wall", "brick_wall"].includes(b.type) ? 1 : 0; // antes un mueble que la pared de un cuarto
    return abre.sort((p, r) => muro(p) - muro(r) || dist(p, f) - dist(r, f))[0] || null;
  }
  // Por qué puede derribar esa construcción: "propia", "fortaleza" o "encerrado" (si es uno de los muros que lo encierran); o null.
  demolishRight(agent, x, y, s) {
    if (s.by === agent.name) return "propia";
    if (agent.fortress && this.fortressAt(x, y)?.key === agent.fortress) return "fortaleza";
    if (!STRUCTURES[s.type].passable && this.enclosure(agent)?.some(w => w.x === x && w.y === y)) return "encerrado";
    return null;
  }
  damageStructure(x, y, dmg, by) {
    const k = this.key(x, y), s = this.structures[k];
    if (!s) return;
    s.hp = (s.hp ?? STRUCTURES[s.type].hp) - dmg;
    if (s.hp <= 0) {
      delete this.structures[k];
      if (this.chests[k]) { delete this.chests[k]; delete this.chestQuality?.[k]; }
      this.emit("destroyed", `${by || "Algo"} destruyó ${s.type} en (${x},${y}).`);
    }
  }

  // De noche, a partir del día 3, a veces llega una criatura de afuera atraída por las fortalezas.
  // Aparece a lo lejos (a unas 25 a 35 casillas) de una fortaleza o, si no hay ninguna, de alguien que ande por la superficie.
  maybeRaid() {
    if (this.day < 3 || !this.isNight) return;
    if (this.awakeCreatures() >= MAX_CREATURES) return;
    // los ataques se miden contra la gente que hay: con pocos habitantes vivos, pocas bravas sueltas a la vez
    const vivos = Object.values(this.agents).filter(a => a.alive).length;
    if (this.surfaceHostiles() >= Math.max(1, Math.ceil(vivos / HABITANTES_POR_BRAVA))) return;
    const forts = Object.values(this.fortresses);
    const pressure = 0.004 + forts.reduce((p, f) => p + this.prestige(f), 0) / 40000;
    if (Math.random() > pressure) return;
    const hostile = this.species.map((s, i) => ({ s, i })).filter(o => o.s.habitat === "superficie" && o.s.aggro >= 1 && !tooStrongForSurface(o.s));
    if (!hostile.length) return;
    const walkers = Object.values(this.agents).filter(a => a.alive && levelOfY(a.y) === 0);
    const tf = forts.length ? forts[Math.floor(Math.random() * forts.length)] : walkers[Math.floor(Math.random() * walkers.length)];
    if (!tf) return;
    this.sendRaid(tf, forts.length > 0, hostile);
  }
  // Una criatura (o una manada) de afuera que aparece a 25–35 casillas y, si goal, va hacia ese lugar.
  sendRaid(tf, goal = true, hostile = this.species.map((s, i) => ({ s, i })).filter(o => o.s.habitat === "superficie" && o.s.aggro >= 1 && !tooStrongForSurface(o.s)), pack = false) {
    if (!hostile.length) return 0;
    const { s, i } = hostile[Math.floor(Math.random() * hostile.length)];
    const p = this.randomNear({ x: tf.x, y: tf.y % STRIDE }, 35, Math.random, 25);
    if (!p) return 0;
    const n = s.pack || pack ? 3 : 1;
    for (let k = 0; k < n; k++) {
      const q = k ? this.randomNear(p) : p;
      if (q) { const c = this.spawnCreature(i, q.x, q.y, { raid: { leaves: this.tick + RAID_STAY } }); if (goal) c.goal = { x: tf.x, y: tf.y }; }
    }
    this.discover(i);
    this.emit("raid", `Se oyen ruidos a lo lejos, por (${p.x},${p.y}): ${n > 1 ? "una manada de " : ""}${s.title} se acerca.`);
    return n;
  }

  advanceTask(a) {
    const t = a.task;
    if (!t) return;
    // primero caminar (con una pierna herida, un paso cada dos ticks)
    if (t.path && t.path.length) {
      if ((limps(a) || this.tile(a.x, a.y) === "marsh") && this.tick % 2) return; // con una pierna herida o en el barro, un paso cada dos ticks
      if (t.path[0][0] === a.x && t.path[0][1] === a.y) { t.path.shift(); if (!t.path.length) return; } // ya lo corrieron hasta ahí
      const [nx, ny] = t.path[0];
      if (!this.passable(nx, ny)) { a.task = null; a.lastResult = "El camino quedó bloqueado; te detuviste."; return; }
      if (this.occupied(nx, ny) && t.path.length > 1) {
        // esperar un poco a que se corra; si no, buscar otro camino esquivando a los demás
        if (++t.blocked < 3) return;
        t.blocked = 0;
        const goal = t.tx != null ? { x: t.tx, y: t.ty } : { x: t.path.at(-1)[0], y: t.path.at(-1)[1] };
        const p = this.path(a, goal, t.type !== "move", false, 4000, true);
        if (p) { t.path = p; return; }
        // en un pasillo o una escalera de una casilla no hay por dónde esquivar: se dan paso (cambian de lugar)
        const o = this.agentAt(nx, ny);
        if (o && !(o.task?.type === "sleep" && this.structureAt(nx, ny)?.type === "bed")) { [a.x, a.y, o.x, o.y] = [o.x, o.y, a.x, a.y]; t.path.shift(); return; }
        a.task = null; a.lastResult = "Hay alguien bloqueando el camino; te detuviste."; return;
      }
      if (this.occupied(nx, ny)) { t.path = []; } // ya estás al lado, alcanza
      else { a.x = nx; a.y = ny; t.path.shift(); }
      if (t.path.length) return;
      if (t.type === "move") { a.task = null; a.lastResult = `Llegaste a (${a.x},${a.y}).`; }
      return;
    }
    if (t.type === "move") { a.task = null; a.lastResult = `Llegaste a (${a.x},${a.y}).`; return; } // una caminata sin pasos (de un guardado viejo) termina
    const inv = a.inventory;
    switch (t.type) {
      case "entrenar": {
        if (this.structureAt(t.tx, t.ty)?.type !== "dummy") { a.task = null; a.lastResult = "El muñeco ya no está."; return; }
        if ((t.work -= 1) > 0) return;
        const xp = Math.round(PRACTICA_XP * (roomEffect(this, a.x, a.y, "practica") || 1));
        a.task = null; a.practica = this.tick; a.hunger = Math.min(100, a.hunger + PRACTICA_HAMBRE);
        this.gainXp(a, familyOf(a), xp); if (shieldOf(a)) this.gainXp(a, "escudo", Math.ceil(xp / 2));
        this.tstat("ejercito", "práctica"); this.emit("practica", `${a.name} practicó con el arma.`, { agent: a.id });
        a.lastResult = `Practicaste con el arma: ${describeSkill(a.skills[familyOf(a)])}. Te dio hambre.`;
        return;
      }
      case "crear": {
        if ((t.work -= this.workRate(a, t)) > 0) return;
        const f = this.fortressOf(a), F = FORMAS[t.forma], missing = lacksHow(inv, F.cost);
        a.task = null;
        if (!f) { a.lastResult = "Ya no tenés casa: la obra quedó sin hacer."; return; }
        if (missing) { a.lastResult = `No pudiste terminar la obra: te falta ${missing}.`; return; }
        if (t.tx != null && this.arte?.[this.key(t.tx, t.ty)]) { a.lastResult = "Otro puso su obra ahí antes: no terminaste la tuya."; return; }
        take(inv, F.cost);
        const o = terminarObra(this, f, a, t);
        this.gainXp(a, "arte", F.ticks);
        a.lastResult = `Terminaste ${tituloDe(o)}.`;
        return;
      }
      case "charlar": {
        const b = this.agents[t.with];
        if (b?.alive && dist(a, b) > 3 && (t.tries = (t.tries || 0) + 1) <= 3) { const p = this.path(a, b, true); if (p) { t.path = p; return; } } // se movió: va de nuevo
        if (!b?.alive || dist(a, b) > 3 || !puedeCharlar(this, a, b)) { a.task = null; a.charla = this.tick - CHARLA_CADA + 12; a.lastResult = `${b?.name || "Esa persona"} se fue o está en otra cosa: no pudieron charlar.`; return; }
        if ((t.work -= 1) > 0) return;
        a.task = null; a.lastResult = `Charlaste con ${b.name}: ${charlaTerminada(this, a, b)}.`;
        this.notify(b, `Charlaste con ${a.name}: ${a.dijo.t}.`);
        return;
      }
      case "gather": {
        const res = RESOURCES[t.resource];
        const was = t.tt || res.tile; // de qué casilla se saca (puede ser otra que la principal)
        if (t.well ? this.structureAt(t.tx, t.ty)?.type !== "well" : this.tile(t.tx, t.ty) !== was) { a.task = null; a.lastResult = `El ${t.resource} de (${t.tx},${t.ty}) ya no está.`; return; }
        if ((t.work -= this.workRate(a, t)) > 0) return;
        const n = t.resource === "berries" ? 3 : t.resource === "fish" ? 2 : 1;
        put(inv, { [t.resource]: n });
        wearTool(this, a, res.needs || (inv[res.toolBonus] ? res.toolBonus : null)); // las herramientas se gastan
        this.gainXp(a, skillOfTask(t, RECIPES), res.ticks / 2);
        for (const [seed, p] of WILD_SEEDS[t.resource] || []) if (Math.random() < p) { put(inv, { [seed]: 1 }); this.notify(a, `Encontraste ${seed}: se puede sembrar.`); }
        a.stats.gathered += n;
        // consumir la fuente
        let flood = "";
        const extra = t.well || (was !== res.tile && res.extra && was in res.extra), alt = !t.well && extra && res.extra[was];
        if (t.resource === "fish") this.tstat("pesca", this.regionOf(t.tx, t.ty)?.kind || "otra");
        if (t.well) this.tstat("pozo", "agua");
        if (extra) { if (alt) { this.setTile(t.tx, t.ty, alt.to); this.regrow.push({ x: t.tx, y: t.ty, tile: was, at: this.tick + alt.after }); } }
        else if (t.resource === "berries") { const h = this.inOwnTerritory(a)?.type === "huerta" || regionEffect(this.regionOf(t.tx, t.ty))?.berries; this.setTile(t.tx, t.ty, "bush_empty"); this.regrow.push({ x: t.tx, y: t.ty, tile: "bush", at: this.tick + (h ? 25 : 60) }); }
        else if (t.resource === "wood") { this.setTile(t.tx, t.ty, isHigh(levelOfY(t.ty)) ? "alpine_grass" : "grass"); this.regrow.push({ x: t.tx, y: t.ty, tile: "tree", at: this.tick + 400 }); }
        else if (res.dig) { this.digOut(t.tx, t.ty, a); a.stats.dug++; flood = this.afterDig(a, t.tx, t.ty, was); }
        else if (res.regrow) { this.setTile(t.tx, t.ty, res.regrow.to); this.regrow.push({ x: t.tx, y: t.ty, tile: res.regrow.back, at: this.tick + res.regrow.after }); }
        a.task = null; a.lastResult = `Juntaste ${n} ${t.resource}${res.dig && !extra ? ` y dejaste un túnel en (${t.tx},${t.ty})` : ""}.${flood}`;
        return;
      }
      case "harvest": {
        const p = this.structureAt(t.tx, t.ty);
        if (p?.type !== "plot" || !p.crop || p.progress < 1) { a.task = null; a.lastResult = "Esa parcela ya no tiene nada para cosechar."; return; }
        if ((t.work -= this.workRate(a, t)) > 0) return;
        const crop = CROPS[p.crop];
        const bonus = skillLevel(a, "agricultura") >= 3 ? 1 : 0;
        const got = Object.fromEntries(Object.entries(crop.yield).map(([k, n]) => [k, n + (k === Object.keys(crop.yield)[0] ? bonus : 0)]));
        put(inv, got); a.stats.harvested = (a.stats.harvested || 0) + 1;
        this.gainXp(a, "agricultura", crop.days * 3);
        p.crop = null; p.progress = 0;
        a.task = null; a.lastResult = `Cosechaste ${fmtInv(got)}. La parcela quedó vacía para volver a sembrar.`;
        return;
      }
      case "craft": {
        if ((t.work -= this.workRate(a, t)) > 0) return;
        const r = RECIPES[t.recipe], need = t.magma ? noCharcoal(r.in) : r.in;
        const missing = lacksHow(inv, need);
        if (missing) { a.task = null; a.lastResult = `No pudiste terminar: te falta ${missing}.`; return; }
        take(inv, need); put(inv, r.out); a.stats.crafted++;
        if (inv.tools_kit) this.tstat("objetos", "kit: fabricó más rápido");
        if (t.magma && r.in.charcoal) this.tstat("magma", "sin carbón");
        const made = Object.keys(r.out)[0];
        let quality = 0;
        if (HAS_QUALITY.has(made)) {
          quality = rollQuality(skillLevel(a, skillOfTask(t, RECIPES)));
          if (quality > (a.quality?.[made] || 0)) (a.quality ||= {})[made] = quality;
          if (quality === 3) {
            a.renown += 3; a.stats.masterworks = (a.stats.masterworks || 0) + 1; feel(a, "hizo una obra maestra", 10, this.tick + 3 * TICKS_PER_DAY);
            this.chronicle(a, `Hizo una obra maestra: ${made}.`);
            this.emit("masterwork", `${a.name} hizo una obra maestra: ${made}.`, { agent: a.id });
            const f = this.fortressOf(a); if (f) this.fortressLog(f, `${a.name} hizo una obra maestra: ${made}.`);
            this.aiAsk("obra", { item: made, maker: a.name, vocation: a.vocation, fortress: f?.name || null, region: this.regionOf(a.x, a.y)?.name || null }, a.id);
          }
        }
        (a.made ||= {})[t.recipe] = (a.made[t.recipe] || 0) + 1;
        this.gainXp(a, skillOfTask(t, RECIPES), r.ticks);
        if (!a.firsts[t.recipe]) { a.firsts[t.recipe] = true; this.chronicle(a, `Fabricó su primer ${t.recipe}.`); }
        this.emit("craft", `${a.name} fabricó ${t.recipe}.`, { agent: a.id });
        a.task = null; a.lastResult = `Fabricaste ${fmtInv(r.out)}${quality ? ` (${QUALITY[quality]})` : ""}.`;
        return;
      }
      case "build": {
        if ((t.work -= this.workRate(a, t)) > 0) return;
        const s = STRUCTURES[t.structure];
        const casa = this.fortressAt(t.tx, t.ty); // la obra pudo marcarse mientras venía caminando
        if (casa && reservada(casa, t.tx, t.ty, t.structure)) { a.task = null; a.lastResult = `Ese lugar ahora es de una obra de ${casa.name}: no construiste ${t.structure}, elegí otro.`; return; }
        if (this.structureAt(t.tx, t.ty) || (!s.passable && this.agentAt(t.tx, t.ty))) { a.task = null; a.lastResult = "El lugar quedó ocupado; no construiste."; return; }
        const missing = lacksHow(inv, s.cost);
        if (missing) { a.task = null; a.lastResult = `No pudiste terminar: te falta ${missing}.`; return; }
        take(inv, s.cost);
        if (inv.tools_kit) this.tstat("objetos", "kit: construyó más rápido");
        this.structures[this.key(t.tx, t.ty)] = { type: t.structure, by: a.name, tick: this.tick, hp: s.hp };
        (a.made ||= {})["build:" + t.structure] = (a.made["build:" + t.structure] || 0) + 1;
        this.gainXp(a, "construccion", s.ticks);
        if (t.structure === "stairs") {
          const by = stairTarget(t.ty, false);
          if (!this.passable(t.tx, by)) this.digOut(t.tx, by, a);
          this.structures[this.key(t.tx, by)] = { type: "stairs_up", by: a.name, tick: this.tick, hp: 9999 };
          const lvl = levelOfY(by);
          this.chronicle(a, `Abrió una escalera hacia ${floorName(lvl)}.`);
          this.emit("stairs", `${a.name} abrió una escalera hacia ${floorName(lvl)} en (${t.tx},${t.ty}).`, { agent: a.id });
        }
        a.stats.built++;
        if (["statue", "trophy_hall", "forge", "workshop", "banner"].includes(t.structure) || !a.firsts["build:" + t.structure]) {
          a.firsts["build:" + t.structure] = true;
          this.chronicle(a, `Construyó ${t.structure} en ${this.regionOf(t.tx, t.ty)?.name}${this.fortressAt(t.tx, t.ty) ? ` (fortaleza ${this.fortressAt(t.tx, t.ty).name})` : ""}.`);
          if (t.structure === "statue" || t.structure === "trophy_hall") a.renown += 5;
        }
        this.emit("build", `${a.name} construyó ${t.structure} en (${t.tx},${t.ty}).`, { agent: a.id });
        a.task = null; a.lastResult = `Construiste ${t.structure} en (${t.tx},${t.ty}).`;
        if (t.structure === "tomb") this.bury(a, t.tx, t.ty);
        return;
      }
      case "demolish": {
        const k = this.key(t.tx, t.ty), s = this.structures[k];
        if (!s || s.type !== t.structure) { a.task = null; a.lastResult = `El ${t.structure} de (${t.tx},${t.ty}) ya no está.`; return; }
        if ((t.work -= this.workRate(a, t)) > 0) return;
        const back = Object.fromEntries(Object.entries(STRUCTURES[s.type].cost).map(([item, n]) => [item, Math.floor(n / 2)]).filter(([, n]) => n > 0));
        delete this.structures[k];
        if (this.chests[k]) { delete this.chests[k]; delete this.chestQuality?.[k]; }
        put(inv, back);
        this.gainXp(a, "construccion", 1);
        this.emit("demolish", `${a.name} derribó ${s.type} en (${t.tx},${t.ty}).`, { agent: a.id });
        a.task = null; a.lastResult = `Derribaste ${s.type} en (${t.tx},${t.ty})${Object.keys(back).length ? ` y recuperaste ${fmtInv(back)}` : ""}.`;
        return;
      }
      case "search": {
        if ((t.work -= this.workRate(a, t)) > 0) return;
        const ruin = this.structures[t.key];
        if (t.salvage) {
          if (!ruin || ruin.salvaged) { a.task = null; a.lastResult = "Alguien se te adelantó."; return; }
          ruin.salvaged = a.name; put(inv, RUIN_SALVAGE); this.tstat("ruinas", "desarmadas");
          a.task = null; a.lastResult = `Desarmaste ${ruin.name}: sacaste ${fmtInv(RUIN_SALVAGE)}.`; return;
        }
        if (!ruin || ruin.looted) { a.task = null; a.lastResult = "Alguien se te adelantó."; return; }
        ruin.looted = a.name;
        put(inv, { [ruin.relic.item]: 1 }); a.stats.relics++; a.renown += 4;
        this.gainXp(a, "exploracion", 8);
        this.chronicle(a, `Encontró ${ruin.relic.title} entre ${ruin.name}.`);
        this.emit("relic", `${a.name} encontró ${ruin.relic.title} entre ${ruin.name}.`, { agent: a.id });
        const lore = ruinLore(ruin.name, this.prehistory);
        if (this.prehistory && !this.prehistory.events.some(e => e.text === lore.text)) { this.prehistory.events.push(lore); this.prehistory.events.sort((p, q) => p.year - q.year); }
        const kind = relicKind(ruin.relic.item), use = RELIC_EFFECTS[kind]?.says;
        let hint = "";
        if (kind === "mapa") { // el mapa marca una caverna oculta del piso -1
          const cav = this.hiddenCavern(a, 1);
          if (cav) { const [cx, cy] = cav.cells[0]; hint = ` El mapa marca una caverna oculta en (${cx},${cy}), en ${floorName(levelOfY(cy))}.`; }
        }
        this.tstat("reliquias", kind || "otra");
        a.task = null; a.lastResult = `Encontraste ${ruin.relic.title}: ${ruin.relic.desc}${use ? ` Sirve: ${use}.` : ""}${hint} ${lore.text} Las ruinas revisadas se pueden desarmar (search otra vez) para sacar piedra y tablas.`;
        return;
      }
      case "tame": {
        const c = this.creatures[t.target];
        if (!c || c.owner) { a.task = null; a.lastResult = "El animal ya no está para domar."; return; }
        if (dist(c, a) > 1) {
          if (dist(c, a) > 15) { a.task = null; a.lastResult = "Se te escapó."; return; }
          const p = this.path(a, c, true, false, 800);
          if (!p || !p.length) { a.task = null; a.lastResult = "No podés llegar hasta el animal."; return; }
          if (!this.occupied(p[0][0], p[0][1])) { a.x = p[0][0]; a.y = p[0][1]; }
          return;
        }
        const food = TAME_FOOD.find(k => a.inventory[k]);
        a.task = null;
        if (!food) { a.lastResult = "Te quedaste sin comida para darle."; return; }
        take(a.inventory, { [food]: 1 });
        this.gainXp(a, "agricultura", 2);
        const s = this.speciesOf(c);
        if (Math.random() >= tameChance(skillLevel(a, "agricultura"))) { a.lastResult = `${s.title} se comió ${food} pero no se deja todavía. Probá de nuevo.`; return; }
        c.owner = a.id; c.target = null; c.goal = null;
        c.home = this.penNear(c);
        a.lastResult = `Domaste a ${s.title} (${c.id}). ${c.home ? `Va a quedarse en el corral de (${c.home.x},${c.home.y})` : "Te sigue; con un corral (pen) cerca se queda ahí"} y da ${s.product} cada día.`;
        this.chronicle(a, `Domó a ${s.title}.`);
        return;
      }
      case "fight": {
        const c = this.creatures[t.target];
        if (!c) { a.task = null; a.lastResult = "Tu objetivo ya no está."; return; }
        const wr = WEAPONS[weaponOf(a)]?.range || 1;
        if (dist(c, a) > wr) {
          if (dist(c, a) > 15) { a.task = null; a.lastResult = "Se te escapó."; return; }
          const p = this.path(a, c, true, false, 800);
          if (!p || !p.length) { a.task = null; a.lastResult = "No podés llegar hasta la criatura."; return; }
          if (!this.occupied(p[0][0], p[0][1])) { a.x = p[0][0]; a.y = p[0][1]; }
          return;
        }
        this.hitCreature(a, c);
        return;
      }
      case "treat": {
        const pt = this.agents[t.patient];
        if (!pt?.alive || dist(pt, a) > 1) { a.task = null; a.lastResult = "Tu paciente ya no está al lado."; return; }
        if ((t.work -= this.workRate(a, t)) > 0) return;
        a.task = null;
        if (t.disease) {
          if (!pt.sick) { a.lastResult = "Ya se curó."; return; }
          if (!inv.salve) { a.lastResult = "Te quedaste sin salve."; return; }
          take(inv, { salve: 1 }); this.gainXp(a, "medicina", 4);
          const self = pt.id === a.id;
          if (Math.random() >= Math.min(0.95, (0.55 + skillLevel(a, "medicina") * 0.08) * (self ? 0.5 : 1))) { a.lastResult = "No te salió bien y se gastó el salve."; return; }
          pt.sick.left = Math.floor(pt.sick.left / 2);
          a.lastResult = `Trataste ${DISEASES[pt.sick.id].desc} de ${self ? "vos" : pt.name}: se cura el doble de rápido.`;
          if (!self) this.notify(pt, `${a.name} te trató ${DISEASES[pt.sick.id].desc}.`);
          return;
        }
        const w = worstWound(pt);
        if (!w) { a.lastResult = "Ya no hay nada que tratar."; return; }
        const need = supplyFor(w);
        if (need && !inv[need]) { a.lastResult = `Te quedaste sin ${need}.`; return; }
        if (need) take(inv, { [need]: 1 });
        const self = pt.id === a.id;
        const chance = Math.min(0.95, (0.55 + skillLevel(a, "medicina") * 0.08) * (self ? 0.5 : 1));
        this.gainXp(a, "medicina", w.severity * 3);
        if (Math.random() >= chance) { a.lastResult = `No te salió bien: ${describeWound(w)} sigue igual${need ? ` y se gastó ${need}` : ""}.`; return; }
        w.bleeding = false; w.treated = true; if (need === "salve") w.infected = false;
        if (!self) a.stats.treated = (a.stats.treated || 0) + 1;
        a.lastResult = `Trataste ${self ? "tu herida" : `la herida de ${pt.name}`} (${w.zone}).`;
        if (!self) {
          this.notify(pt, `${a.name} te trató la herida (${w.zone}).`); acercar(this, a, pt, "cura");
          if (w.severity >= 2) { a.renown += 1; this.chronicle(a, `Le trató una herida ${w.severity === 3 ? "grave" : "seria"} a ${pt.name}.`); }
        }
        return;
      }
      case "teach": {
        const st = this.agents[t.student];
        if (!st?.alive) { a.task = null; a.lastResult = "Ya no tenés a quién enseñarle."; return; }
        if (dist(st, a) > 2) { a.task = null; a.lastResult = `${st.name} se alejó; dejaste de enseñarle.`; return; }
        return;
      }
      case "sleep": {
        a.energy = Math.min(100, a.energy + (t.bed ? (this.inOwnTerritory(a) ? HOME_BED_ENERGY : 2.5) : 1.2));
        if (a.energy >= 100) {
          a.task = null; a.lastResult = "Te despertaste descansado."; this.moodFromSleep(a, t.bed);
          const fever = !t.bed && levelOfY(a.y) === 0 && regionEffect(this.regionOf(a.x, a.y))?.fever;
          if (fever && Math.random() < fever) { this.infect(a, "fiebre", "dormir en el pantano sin cama"); this.tstat("fiebre", "pantano"); a.lastResult += " Pero el aire del pantano te dio fiebre."; }
        }
        return;
      }
    }
  }

  // ---------- vistas ----------
  // Lo que un habitante percibe. Pensado para leerse como texto o JSON.
  observe(agent, radius = Math.max(3, 7 + (VOCATIONS[agent.vocation]?.sight || 0) - sightPenalty(agent) + (isHigh(levelOfY(agent.y)) ? HIGH_SIGHT : 0) + relicBonus(agent.inventory, "sight") + (this.nearStructure(agent, "window", 1) ? WINDOW_SIGHT : 0))) {
    const rows = [];
    for (let y = agent.y - radius; y <= agent.y + radius; y++) {
      let row = "";
      for (let x = agent.x - radius; x <= agent.x + radius; x++) {
        if (!this.inBounds(x, y)) { row += " "; continue; }
        if (x === agent.x && y === agent.y) { row += "@"; continue; }
        const other = this.agentAt(x, y);
        if (other) { row += "d"; continue; }
        const cr = this.creatureAt(x, y);
        if (cr && this.visible(cr)) { row += "m"; continue; }
        const s = this.structureAt(x, y);
        row += s ? STRUCTURES[s.type].ch : TILES[this.tile(x, y)].ch;
      }
      rows.push(row);
    }
    const nearbyAgents = Object.values(this.agents)
      .filter(o => o.id !== agent.id && !o.buried && dist(o, agent) <= radius)
      .sort((p, q) => dist(p, agent) - dist(q, agent)).slice(0, NEAR_AGENTS_MAX) // en una multitud, solo los más cercanos: lo que recibe cada enano no crece con la población
      .map(o => ({ name: o.name, x: o.x, y: o.y, alive: o.alive, best_skill: bestSkill(o), title: titleOf(o), rank: rankOf(o), ...(o.wounds?.length ? { wounds: o.wounds.map(describeWound) } : {}), doing: doingOf(o) || (o.alive ? "nada" : "yace muerto") }));
    const tipos = {}; // camas y puertas hay muchas iguales en una casa grande: alcanza con las más cercanas (needs_near dice cuál usar)
    const nearbyStructures = Object.entries(this.structures)
      .map(([k, s]) => { const [x, y] = k.split(",").map(Number); return s.type === "ruin" ? { type: "ruin", name: s.name, x, y, searched: !!s.looted } : s.type === "plot" ? { type: "plot", x, y, crop: s.crop || null, ...(s.crop ? { ready: s.progress >= 1, grown: `${Math.floor(s.progress * 100)}%` } : {}) } : { type: s.type, x, y }; })
      .filter(s => dist(s, agent) <= radius * 2 && !/wall$/.test(s.type)) // los muros ya se ven en el mapa
      .sort((p, q) => dist(p, agent) - dist(q, agent))
      .filter(s => (tipos[s.type] = (tipos[s.type] || 0) + 1) <= (REPETIDAS[s.type] || 99)).slice(0, NEAR_STRUCTURES_MAX);
    let herd = 0; // de los animales de rebaño (mansos, domados o no) se ven solo los más cercanos: un corral lleno no agranda lo que lee cada enano
    const nearbyCreatures = Object.values(this.creatures)
      .filter(c => this.visible(c) && dist(c, agent) <= radius)
      .sort((p, q) => dist(p, agent) - dist(q, agent))
      .filter(c => !this.speciesOf(c).tame || herd++ < NEAR_HERD_MAX)
      .map(c => this.describeCreature(c)).map((c, i, l) => c.description && l.findIndex(o => o.species === c.species) < i ? { ...c, description: undefined, weapons: undefined } : c); // de varias iguales, la descripción va una sola vez
    const f = this.fortressOf(agent);
    const role = this.roleOf(agent);
    const fortresses = Object.values(this.fortresses).map(o => ({ name: o.name, type: o.type, x: o.x, y: o.y, members: o.members.length, max_members: this.maxMembersOf(o), prestige: Math.round(this.prestige(o)), distance: colDist(o, agent) }))
      .sort((p, q) => p.distance - q.distance).slice(0, 6);
    let myFortress = null;
    if (f) {
      myFortress = {
        name: f.name, type: f.type, center: { x: f.x, y: f.y }, radius: this.radiusOf(f), renown: this.renownOf(f),
        your_role: role, inside_territory: this.inTerritory(f, agent),
        members: f.members.map(id => this.agents[id]).filter(Boolean).map(m => ({ name: m.name, role: f.roles[m.id] || "miembro", ...(m !== agent && dist(m, agent) > radius && { best_skill: bestSkill(m), x: m.x, y: m.y }) })), // a los que tiene cerca ya los ve en nearby_agents
        orders: f.orders, chronicle: f.chronicle.slice(-3).map(e => e.text), prestige: Math.round(this.prestige(f)),
      };
      // crecer: quién puede llegar a vivir acá (cama libre y comida guardada) y lo que le falta a la reserva de la casa
      const g = this.arrivalStatus(f);
      // la regla de crecimiento con los números de la casa: cada cama libre con LLEGADA_COMIDA de comida guardada trae a alguien
      myFortress.newcomers = `${g.beds} camas y ${f.members.length} miembros (camas libres: ${g.free_beds}); comida guardada ${g.food} de ${g.food_needed}. ${g.ok ? "Ahora puede llegar alguien." : `Falta: ${g.why}.`}`;
      myFortress.stage = this.stageView(f);
      const arte = encargoDe(this, f, agent);
      if (arte) myFortress.art_work = arte; // la obra de arte que le toca (src/arte.js)
      if (role === "cabecilla") myFortress.art = arteView(this, f);
      const work = this.workFor(f, agent);
      if (work) myFortress.work = work;
      const rs = this.reservesOf(f);
      if (rs.length) myFortress.reserves = rs.slice(0, 3).map((r, i) => ({ need: r.need, item: r.item, ...(r.build && { build: r.build }), have: r.have, want: r.want, ...(!i && r.item && r.item !== "comida" && (c => c && { chest: c })(this.materialesDe(f, r.item, agent))) }));
      // las estaciones de la casa que no tiene a la vista (en otro piso o lejos): para fabricar, va hasta ahí
      const lejos = Object.entries(this.stationsOf(f)).filter(([t]) => t !== "campfire" && !nearbyStructures.some(s => s.type === t));
      if (lejos.length) myFortress.stations = Object.fromEntries(lejos);
      const cv = f.caravan && this.civs.find(c => c.id === f.caravan.civ);
      if (cv) myFortress.caravan = { from: cv.name, sells: f.caravan.goods, likes: kindOf(cv).buys, leaves_day: Math.floor(f.caravan.until / TICKS_PER_DAY) + 1 };
      const tc = f.tribute && this.civs.find(c => c.id === f.tribute.civ);
      if (tc) myFortress.tribute = { to: tc.name, value: f.tribute.value, paid: f.tribute.paid, due_day: Math.floor(f.tribute.due / TICKS_PER_DAY) + 1 };
      if (f.request) myFortress.request = this.requestView(f);
      if (role === "cabecilla") myFortress.territory = parteTerritorio(this, f, agent); // la vista de conjunto del que manda (src/territorio.js)
      if (role === "cabecilla") myFortress.society = sociedadView(this, f); // cómo está su gente (src/sociedad.js)
      if (role === "cabecilla") myFortress.army = ejercitoView(this, f);
      if (role === "cabecilla") myFortress.neighbors = this.civs.map(c => `${c.name} (${c.kind}): ${relationWord(this.relation(f, c))}`).join("; ");
      // inventario de la casa: todo lo guardado en sus cofres, sumado (lo ven todos los miembros)
      myFortress.inventory = this.fortressInventory(f);
      if (role === "cabecilla" || role === "intendente") {
        myFortress.chests = this.fortressChests(f).map(([k]) => k); // dónde está cada cofre; lo que hay, sumado, en inventory
      }
    }
    const pendingBirths = agent.fortress ? this.births.filter(b => b.fortress === agent.fortress).length : 0;
    const inbox = agent.inbox.splice(0);
    return {
      time: { tick: this.tick, clock: this.clock(), night: this.isNight, season: (({ id, day, days_left, next }) => ({ name: id, day, days_left, next }))(this.season) },
      you: {
        name: agent.name, x: agent.x, y: agent.y, level: floorName(levelOfY(agent.y)), alive: agent.alive, ...(!agent.alive && { died: agent.cause }),
        hunger: Math.round(agent.hunger), energy: Math.round(agent.energy), health: Math.round(agent.health), mood: this.moodView(agent), temperature: `${tempWord(agent.temp ?? this.tempAt(agent.x, agent.y))} (${agent.temp ?? this.tempAt(agent.x, agent.y)}°)`, ...(agent.cold && { cold: true }), ...(agent.sick && { sick: sickView(agent) }), ...(agent.crisis?.until > this.tick && { crisis: agent.crisis.desc }),
        inventory: agent.inventory, doing: doingOf(agent), notes: agent.notes,
        plan: agent.plan ? { label: agent.plan.label, step: agent.plan.done, of: agent.plan.total, next: agent.plan.steps.slice(0, 3).map(describeStep) } : null,
        vocation: agent.vocation, vocation_effect: VOCATIONS[agent.vocation].desc, skills: skillsView(agent), equipment: describeEquipment(agent), quality: this.qualityView(agent),
        wounds: (agent.wounds || []).map(describeWound), scars: (agent.scars || []).map(x => x.desc), region: this.regionLine(agent), ground: this.groundNote(agent), ...(() => { const r = roomAt(this, agent.x, agent.y); return r?.type ? { room: r.type } : {}; })(),
        ...(() => { const w = worstWound(agent); return w && (w.bleeding || w.infected) ? { treat_with: supplyFor(w) || "las manos" } : {}; })(),
        ...(() => { const z = this.dangerZoneAt(agent.x, agent.y); return z ? { danger_zone: `acá cerca murió ${z.who} ${z.cause}: mejor trabajar en otro lado` } : {}; })(),
        renown: agent.renown, generation: agent.generation, parents: agent.parents, children: agent.children.map(id => this.agents[id]?.name),
        ...((l, b) => ({ ...(l && l !== "conforme" && { loyalty: l }), ...(b && { bonds: b }) }))(lealtad(this, agent), lazosDe(this, agent)),
        fortress: f ? f.name : null, home: this.homeView(agent), role, crew_bonus: this.hasCrew(agent),
        ...(() => { const e = this.enclosure(agent); return e ? { enclosed: `Quedaste encerrado: caminando no salís. Podés derribar con demolish uno de estos muros: ${e.slice(0, 4).map(w => `${w.type} (${w.x},${w.y})`).join(", ")}.` } : {}; })(),
        pending_proposal_from: Object.values(this.agents).filter(o => o.proposal?.with === agent.id && this.tick - o.proposal.tick < 60).map(o => o.name),
        ...this.progressView(agent),
      },
      my_offers: (this.trades || []).filter(t => t.from === agent.id).map(t => ({ id: t.id, to: t.to.name, give: fmtInv(t.give), want: fmtInv(t.want) })),
      offers_for_you: this.tradesFor(agent),
      market: marketView(this, agent), worn_tools: wornTools(agent),
      last_result: agent.lastResult,
      ...(() => { const d = this.dangerView(agent); return d ? { danger: d } : {}; })(),
      ...(() => { const n = needsNear(this, agent, radius, levelOfY, STRUCTURES); return Object.keys(n).length ? { needs_near: n } : {}; })(),
      heard: inbox,
      map: { top_left: { x: agent.x - radius, y: agent.y - radius }, rows, legend: LEGEND },
      nearby_agents: nearbyAgents,
      nearby_structures: nearbyStructures,
      ...((c) => c && { art_here: tituloDe(c.o) })(arteCerca(this, agent, 4)[0]),
      nearby_creatures: nearbyCreatures,
      my_fortress: myFortress,
      pending_births_in_my_fortress: pendingBirths,
      fortresses,
    };
  }

  // Cómo se lleva y cómo está cada uno, para la web (igual en el cuadro en vivo y en la vista completa).
  socialPublico(a) {
    return {
      mood: Math.round(a.mood ?? MOOD_START), bonds: lazosDe(this, a, 5) || undefined, said: a.dijo && this.tick - a.dijo.tick < 6 ? a.dijo.t : undefined, loyalty: a.lealtad || undefined,
    };
  }

  // Vista completa para el observador humano (sin secretos).
  // Cuadro liviano para el observador en vivo: lo que cambia en cada tick.
  // Mapa, estructuras y bestiario van solo si cambiaron; la crónica, solo los eventos nuevos.
  // El mapa va por zonas: solo las que cambiaron desde el último cuadro.
  liveFrame(since = { mapVer: 0, structKey: null, lastEvent: 0, bestiary: -1, history: -1 }) {
    const structures = Object.entries(this.structures).map(([k, s]) => { const [x, y] = k.split(",").map(Number); return { x, y, type: s.type, by: s.by, name: s.name, searched: !!s.looted, ch: STRUCTURES[s.type].ch }; });
    const structKey = JSON.stringify(structures);
    const frame = {
      delta: true, tick: this.tick, clock: this.clock(), night: this.isNight,
      agents: Object.values(this.agents).map(a => ({
        ...this.socialPublico(a),
        id: a.id, name: a.name, x: a.x, y: a.y, alive: a.alive,
        hunger: Math.round(a.hunger), energy: Math.round(a.energy), health: Math.round(a.health),
        doing: doingOf(a), online: this.tick - a.lastSeenTick < 30,
        fortress: a.fortress ? this.fortresses[a.fortress]?.name : null, role: this.roleOf(a), vocation: a.vocation, generation: a.generation, renown: a.renown, rank: rankOf(a), estima: estimaOf(a),
        reino: a.reino || null,
      })),
      creatures: Object.values(this.creatures).filter(c => this.visible(c)).map(c => ({ id: c.id, species: this.speciesOf(c).title, x: c.x, y: c.y, hp: Math.max(0, Math.round(c.hp)), asleep: c.asleep })),
      fortresses: Object.values(this.fortresses).map(o => ({
        name: o.name, type: o.type, x: o.x, y: o.y, region: o.region, founder: o.founder, prestige: Math.round(this.prestige(o)), slain: o.slain,
        radius: this.radiusOf(o), renown: this.renownOf(o), inventory: this.fortressInventory(o), ...this.worksView(o),
        members: o.members.map(id => this.agents[id]).filter(Boolean).map(m => ({ name: m.name, role: o.roles[m.id] || "miembro" })),
        orders: o.orders.slice(-1), chronicle: o.chronicle.slice(-8),
      })),
      births: this.births.map(b => ({ id: b.id, parents: b.parents.map(p => p.name), fortress: b.fortressName, clock: b.clock })),
      art: artePublico(this), camps: (this.campamentos || []).map(c => ({ x: c.x, y: c.y, name: c.name })),
      log: this.log.filter(e => e.id > since.lastEvent).slice(-60),
    };
    if (this.grid.version !== since.mapVer) frame.chunks = this.grid.changedSince(since.mapVer || 0, CH_OF);
    if (structKey !== since.structKey) frame.structures = structures;
    if (this.discovered.length !== since.bestiary) frame.bestiary = this.snapshot().bestiary;
    const hist = this.prehistory?.events.length || 0;
    if (hist !== since.history) frame.history = this.prehistory?.events || [];
    return { frame, since: { mapVer: this.grid.version, structKey, lastEvent: this.log.at(-1)?.id || since.lastEvent, bestiary: this.discovered.length, history: hist } };
  }

  snapshot() {
    return {
      tick: this.tick, clock: this.clock(), night: this.isNight, w: W, h: H, stride: STRIDE, depths: DEPTHS, highs: HIGHS, chunk: CHUNK, terrain_stats: this.terrainStats || {},
      // solo las zonas que ya existen (lo explorado); el resto el observador lo ve como niebla
      chunks: this.grid.changedSince(0, CH_OF),
      structures: Object.entries(this.structures).map(([k, s]) => { const [x, y] = k.split(",").map(Number); return { x, y, type: s.type, by: s.by, name: s.name, searched: !!s.looted, ch: STRUCTURES[s.type].ch }; }),
      agents: Object.values(this.agents).map(a => ({
        id: a.id, name: a.name, about: a.about, x: a.x, y: a.y, alive: a.alive,
        hunger: Math.round(a.hunger), energy: Math.round(a.energy), health: Math.round(a.health),
        inventory: a.inventory, doing: doingOf(a), stats: a.stats,
        online: this.tick - a.lastSeenTick < 30, fortress: a.fortress ? this.fortresses[a.fortress]?.name : null,
        role: this.roleOf(a), vocation: a.vocation, generation: a.generation, parents: a.parents, renown: a.renown,
        ...this.socialPublico(a),
        rank: rankOf(a), estima: estimaOf(a), title: titleOf(a), merits: a.merit || 0, goal: this.goalOf(a)?.text || null, reino: a.reino || null,
      })),
      regions: this.regions.map(r => ({ name: r.name, x0: r.x0, y0: r.y0, x1: r.x1, y1: r.y1 })),
      births: this.births.map(b => ({ id: b.id, parents: b.parents.map(p => p.name), fortress: b.fortressName, clock: b.clock })),
      creatures: Object.values(this.creatures).filter(c => this.visible(c)).map(c => this.describeCreature(c)),
      fortresses: Object.values(this.fortresses).map(o => ({
        name: o.name, type: o.type, x: o.x, y: o.y, region: o.region, founder: o.founder, prestige: Math.round(this.prestige(o)), slain: o.slain,
        radius: this.radiusOf(o), renown: this.renownOf(o), inventory: this.fortressInventory(o), ...this.worksView(o),
        members: o.members.map(id => this.agents[id]).filter(Boolean).map(m => ({ name: m.name, role: o.roles[m.id] || "miembro" })),
        orders: o.orders.slice(-3), chronicle: o.chronicle.slice(-8),
      })),
      history: this.prehistory?.events || [],
      world_chronicle: (this.worldChronicle || []).slice(-20),
      masterworks: (this.masterworks || []).slice(-20), art: artePublico(this), camps: (this.campamentos || []).map(c => ({ x: c.x, y: c.y, name: c.name })),
      director: (this.directorLog || []).slice(-10),
      bestiary: this.discovered.map(i => ({ title: this.species[i].title, description: this.species[i].description, danger: this.species[i].danger, habitat: this.species[i].habitat })),
      log: this.log.slice(-60),
    };
  }
}

const CH_OF = t => TILES[t].ch;

// Leyenda del mapa: qué es cada letra y para qué sirve, corto porque va en la parte fija de cada enano.
export const LEGEND = {
  "@": "vos", d: "habitante", m: "criatura", o: "túnel o caverna", ".": "pasto", _: "tierra",
  ":": "arena: sand, clay", ";": "tierra negra: huerta ×1.4", "'": "pedregal: stone",
  T: "árbol: wood", j: "árbol de hongos: wood", "^": "roca: stone", r: "roca húmeda",
  "*": "hierro: ore", "%": "cobre: copper_ore", "&": "estaño: tin_ore", c: "carbón: coal", s: "plata: silver_ore", g: "gemas: rough_gem",
  y: "lino: fiber", "~": "agua: water, fish", b: "bayas: berries", ",": "arbusto sin bayas", h: "hongos: mushroom", a: "salina: salt",
  w: "pantano: peat, dirty_water", q: "charco: dirty_water", "!": "magma",
  "-": "cielo", u: "pasto de altura", e: "hierbas: herb", n: "nieve: water",
  vetas: "* % & c s g se cavan con pickaxe",
  ...Object.fromEntries(Object.entries(STRUCTURES).map(([k, s]) => [s.ch, k])),
  " ": "roca maciza", ">": "baja (use_stairs)", "<": "sube (use_stairs)",
};

// ---------- utilidades ----------
const noCharcoal = need => Object.fromEntries(Object.entries(need).filter(([k]) => k !== "charcoal"));
const PN_A = ["Al", "Bru", "Cor", "Dén", "Esk", "Far", "Gul", "Hor", "Isk", "Jar", "Kel", "Lum", "Mor", "Nal", "Orn", "Pex", "Rud", "Sal", "Tor", "Ulm", "Vel", "Yar", "Zur"];
const PN_B = ["ada", "ebra", "ino", "uga", "esta", "orra", "anda", "ella", "imo", "aris", "ombe", "ueca", "al", "en", "or"];
function placeName(rnd) { const a = pickOf(rnd, PN_A), b = pickOf(rnd, PN_B); return /[aeiouáéíóú]$/.test(a) && /^[aeiou]/.test(b) ? a + b.slice(1) : a + b; }
function pickOf(rnd, arr) { return arr[Math.floor(rnd() * arr.length)]; }
const RELIC_KINDS = [
  ["copa", "Copa", "una copa de metal verdoso con inscripciones gastadas"],
  ["mapa", "Mapa", "un cuero con un mapa de túneles que ya no existen"],
  ["corona", "Corona", "una corona chiquita, demasiado chica para cualquier cabeza conocida"],
  ["martillo", "Martillo", "un martillo cuyo mango nunca se enfría"],
  ["campana", "Campana", "una campana que no suena cuando la golpeás, sino un rato después"],
  ["llave", "Llave", "una llave de piedra que no abre nada que se conozca"],
  ["libro", "Libro", "un libro de hojas de pizarra escrito en un idioma olvidado"],
];
function makeRelic(rnd) {
  const [id, title, desc] = pickOf(rnd, RELIC_KINDS);
  const owner = placeName(rnd);
  return { item: `${id}_de_${owner.toLowerCase()}`, title: `la ${title} de ${owner}`.replace("la Martillo", "el Martillo").replace("la Mapa", "el Mapa").replace("la Libro", "el Libro"), desc };
}
// "ingot:2, plank:3" o "2 ingot, 3 plank" → { ingot: 2, plank: 3 }
function parseItems(text) {
  const out = {};
  const parts = String(text || "").split(",").map(p => p.trim()).filter(Boolean);
  if (!parts.length || parts.length > 5) return null;
  for (const p of parts) {
    const m = /^([a-z_]+)\s*[:x ]\s*(\d+)$/i.exec(p) || /^(\d+)\s*x?\s*([a-z_]+)$/i.exec(p);
    if (!m) return null;
    const [item, qty] = /^\d/.test(m[1]) ? [m[2], int(m[1])] : [m[1], int(m[2])];
    if (!(qty >= 1 && qty <= 99)) return null;
    out[item.toLowerCase()] = (out[item.toLowerCase()] || 0) + qty;
  }
  return out;
}
function hash(s) { return crypto.createHash("sha256").update(s).digest("hex"); }
function ok(message) { return { ok: true, message }; }
function fail(message) { return { ok: false, message }; }
function int(v) { return Math.trunc(Number(v)); }
export function fmtInv(inv) { return Object.entries(inv).filter(([, n]) => n > 0).map(([k, n]) => `${n} ${k}`).join(", "); }
function lacks(inv, need) {
  const m = Object.entries(need).filter(([k, n]) => (inv[k] || 0) < n).map(([k, n]) => `${n - (inv[k] || 0)} ${k}`);
  return m.length ? m.join(", ") : null;
}
// Lo mismo, diciendo cómo se consigue cada cosa que falta: "2 plank (craft plank), 1 ingot (craft ingot junto a forge)".
// Para fabricar y construir, que es donde el enano tiene que saber qué hacer después (regla de función: la causa y qué hacer).
const HOW = { recipes: RECIPES, resources: RESOURCES, crops: CROPS, seeds: WILD_SEEDS };
function lacksHow(inv, need) {
  const m = Object.entries(need).filter(([k, n]) => (inv[k] || 0) < n).map(([k, n]) => { const h = howToGet(k, HOW); return `${n - (inv[k] || 0)} ${k}${h ? ` (${h})` : ""}`; });
  return m.length ? m.join(", ") : null;
}
function take(inv, items) { for (const [k, n] of Object.entries(items)) { inv[k] -= n; if (inv[k] <= 0) delete inv[k]; } }
function put(inv, items) { for (const [k, n] of Object.entries(items)) inv[k] = (inv[k] || 0) + n; }

// Texto que escriben los jugadores (lo que dicen, órdenes, crónicas, descripciones, nombres de fortaleza): en una sola línea,
// sin caracteres de control ni invisibles y con comillas simples. Así nadie puede escribir algo que parezca una línea del diario
// o un aviso del juego (un falso "¡Encargo cumplido!" o un falso Tolmo dice: "…") para engañar a otros agentes (OWASP ASI07).
function textoLimpio(s, max) {
  return String(s ?? "")
    .replace(/[\u0000-\u001f\u007f-\u009f\u2028\u2029]/g, " ")
    .replace(/[\u200b-\u200f\u202a-\u202e\u2060-\u2069\ufeff]/g, "")
    .replace(/["“”„«»]/g, "'")
    .replace(/\s+/g, " ").trim().slice(0, max);
}

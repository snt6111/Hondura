// Pruebas del mercado (src/market.js): libro de órdenes, impuestos y desgaste de herramientas. Las corre node src/selftest.js.
import assert from "node:assert/strict";
import { World, RECIPES } from "./world.js";
import { MARKET, TOOL_LIFE, COIN, wearTool } from "./market.js";

const w = World.create(77);
const place = (a, x, y) => { a.x = x; a.y = y; };
const join = (name, voc) => w.agents[w.join(name, "", { vocation: voc }).id];
const A = join("Vera", "recolector"), B = join("Tano", "excavador"), C = join("Lisa", "herrero");
const spot = w.randomNear(w.spawn, 30);
for (const a of [A, B, C]) { place(a, spot.x, spot.y); a.inventory = {}; }
const coins = a => a.inventory[COIN] || 0;

// el mercado no ocupa lugar en lo que ve cada uno hasta que alguien comercia
assert.equal(w.observe(A).market, null);
assert.equal(w.observe(A).worn_tools, null);
assert.ok(RECIPES.coin, "las monedas se acuñan con plata");

// vender: lo vendido queda reservado
A.inventory.berries = 10;
let r = w.act(A, "market", { side: "sell", item: "berries", qty: 6, price: 3 });
assert.ok(r.ok, r.message);
assert.equal(A.inventory.berries, 4);
assert.equal(coins(A), MARKET.purse, "la bolsa inicial llega una sola vez");
assert.ok(!w.act(A, "market", { side: "sell", item: "berries", qty: 9, price: 3 }).ok, "no se vende lo que no hay");
assert.ok(!w.act(A, "market", { side: "sell", item: COIN, qty: 1, price: 3 }).ok, "las monedas no se venden");

// comprar más caro que la orden publicada: se paga el precio publicado y vuelve la diferencia
r = w.act(B, "market", { side: "buy", item: "berries", qty: 4, price: 5 });
assert.ok(r.ok, r.message);
assert.match(r.message, /Compraste 4 berries \(4 a 3\)/);
assert.equal(B.inventory.berries, 4);
assert.equal(coins(B), MARKET.purse - 12);
assert.equal(coins(A), MARKET.purse + 12 - 1, "el vendedor cobra menos el 10 % (sin fortaleza, el impuesto se pierde)");
assert.ok(w.observe(A).heard.some(h => /Tano te compró 4 berries en el mercado a 3/.test(h.text)));
assert.equal(w.market.prices.berries, 3, "precio de referencia");

// comprar barato: queda publicada y reserva las monedas
r = w.act(C, "market", { side: "buy", item: "berries", qty: 5, price: 2 });
assert.ok(r.ok, r.message);
assert.match(r.message, /Publicaste la orden m\d+/);
assert.equal(coins(C), MARKET.purse - 10);
let v = w.observe(B).market;
assert.ok(v.open.some(o => o.side === "sell" && o.qty === 2 && o.by === "Vera"));
assert.ok(v.open.some(o => o.side === "buy" && o.price === 2 && o.by === "Lisa"));
assert.equal(v.prices.berries, 3);
// vender al que compra: se cruza al precio de su orden
r = w.act(B, "market", { side: "sell", item: "berries", qty: 4, price: 1 });
assert.ok(r.ok, r.message);
assert.equal(C.inventory.berries, 4);
assert.equal(w.observe(C).market.mine[0].qty, 1, "le queda 1 por comprar");

// impuesto al tesoro de la fortaleza del vendedor, y solo el cabecilla lo saca
assert.ok(w.act(A, "found_fortress", { name: "Feria", type: "huerta" }).ok);
const before = coins(A);
A.inventory.berries = 10;
const buyId = w.observe(A).market.open.find(o => o.side === "buy").id;
r = w.act(A, "market", { side: "sell", item: "berries", qty: 1, price: 2 });
assert.ok(r.ok, r.message);
const f = w.fortressOf(A);
assert.equal(f.treasury || 0, 0, "10 % de 2 no llega a una moneda");
w.act(A, "market", { side: "sell", item: "berries", qty: 5, price: 20 });
B.inventory[COIN] = 200;
r = w.act(B, "market", { side: "buy", item: "berries", qty: 7, price: 20 });
assert.match(r.message, /Compraste 7 berries \(2 a 3, 5 a 20\)/, "primero lo más barato");
assert.equal(f.treasury, 10);
assert.equal(coins(A), before + 2 + 6 + 90);
assert.equal(w.observe(A).market.treasury, 10, "el cabecilla ve el tesoro");
assert.equal(w.observe(B).market.treasury, undefined, "los demás no");
assert.ok(!w.act(B, "market", { side: "treasury", qty: 5 }).ok);
assert.ok(w.act(A, "market", { side: "treasury", qty: 4 }).ok);
assert.equal(f.treasury, 6);
assert.ok(!w.observe(C).market.open.some(o => o.id === buyId), "la orden de compra llena se cerró");

// cancelar devuelve lo reservado; tope de órdenes abiertas
A.inventory.wood = 9;
const ids = [];
for (let i = 0; i < 3; i++) { r = w.act(A, "market", { side: "sell", item: "wood", qty: 1, price: 50 + i }); assert.ok(r.ok, r.message); ids.push(/orden (m\d+)/.exec(r.message)[1]); }
assert.ok(!w.act(A, "market", { side: "sell", item: "wood", qty: 1, price: 60 }).ok, "máximo 3 abiertas");
assert.ok(w.act(A, "market", { side: "cancel", id: ids[0] }).ok);
assert.equal(A.inventory.wood, 7);
assert.ok(!w.act(B, "market", { side: "cancel", id: ids[1] }).ok, "no se cancela la orden de otro");

// vencer: después de un día vuelve lo reservado y avisa
w.tick += MARKET.life;
w.observe(A);
assert.equal(A.inventory.wood, 9);
assert.equal(w.observe(A).heard.filter(h => /venció/.test(h.text)).length, 2, "el aviso llega en la mirada siguiente");
assert.ok(!w.market.orders.some(o => o.by === A.id));

// desgaste: el pico se gasta juntando y se rompe; avisa antes
const D = join("Bruno", "excavador");
D.inventory = { pickaxe: 2 };
for (let i = 0; i < TOOL_LIFE.pickaxe / 2; i++) wearTool(w, D, "pickaxe");
assert.deepEqual(w.observe(D).worn_tools, { pickaxe: `${TOOL_LIFE.pickaxe / 2}/${TOOL_LIFE.pickaxe}` });
for (let i = TOOL_LIFE.pickaxe / 2; i < TOOL_LIFE.pickaxe; i++) wearTool(w, D, "pickaxe");
assert.equal(D.inventory.pickaxe, 1, "se rompió uno");
const heard = w.observe(D).heard.map(h => h.text).join(" | ");
assert.match(heard, /muy gastado/);
assert.match(heard, /Se te rompió el pickaxe de tanto usarlo\. Seguís con otro/);
assert.equal(w.observe(D).worn_tools, null);
// y en el mundo: juntar piedra con pico gasta un uso
const before2 = D.wear.pickaxe || 0;
let got = false;
for (let tries = 0; tries < 400 && !got; tries++) {
  const s0 = D.inventory.stone || 0;
  if (!D.task) { const rr = w.act(D, "gather", { resource: "stone" }); if (!rr.ok) break; }
  D.hunger = 0; D.energy = 100; D.health = 100;
  for (const k in w.creatures) delete w.creatures[k];
  w.step();
  got = (D.inventory.stone || 0) > s0;
}
assert.ok(got, "juntó piedra");
assert.equal(D.wear.pickaxe, before2 + 1, "juntar con pico lo gasta");

// todo el mercado entra en lo que se guarda
const copy = new World(JSON.parse(JSON.stringify(w)));
assert.deepEqual(copy.market.prices, w.market.prices);

console.log("Mercado bien ✔");

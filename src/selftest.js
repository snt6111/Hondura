// Prueba rápida de las reglas sociales, sin servidor: node src/selftest.js
import assert from "node:assert/strict";
import { World } from "./world.js";
import { weaponOf, shieldOf, edge, weaponHint } from "./combat.js";

const w = World.create(123);
const A = w.agents[w.join("Ama", "", { vocation: "constructor" }).id];
const B = w.agents[w.join("Beto", "", { vocation: "excavador" }).id];
const C = w.agents[w.join("Cira", "").id];
const place = (a, x, y) => { a.x = x; a.y = y; };
const run = n => { for (let i = 0; i < n; i++) w.step(); };
// poner a todos juntos en un lugar libre
const s = w.spawn;
place(A, s.x, s.y); place(B, s.x + 1, s.y); place(C, s.x + 2, s.y);

let r = w.act(A, "found_fortress", { name: "Piedrahonda", type: "mina" });
assert.ok(r.ok, r.message);
assert.equal(w.roleOf(A), "cabecilla");
assert.ok(w.act(B, "join_fortress", { name: "Piedrahonda" }).ok);
assert.ok(w.act(C, "join_fortress", { name: "Piedrahonda" }).ok);
assert.ok(!w.act(B, "appoint", { who: "Cira", role: "guardia" }).ok, "un miembro no puede nombrar");
assert.ok(w.act(A, "appoint", { who: "Beto", role: "capataz" }).ok);
assert.ok(w.act(A, "appoint", { who: "Cira", role: "cronista" }).ok);
assert.ok(w.act(B, "post_order", { text: "Todos a excavar hacia el norte" }).ok);
assert.ok(!w.act(C, "post_order", { text: "nada" }).ok, "la cronista no da órdenes");
assert.ok(w.act(C, "write_chronicle", { text: "Hoy fundamos Piedrahonda bajo un cielo gris." }).ok);
assert.equal(w.observe(B).my_fortress.orders.length, 1);

// cama + hijo
A.inventory.plank = 4;
assert.ok(w.act(A, "build", { structure: "bed", x: s.x, y: s.y + 1 }).ok);
run(10);
assert.ok(w.structureAt(s.x, s.y + 1), "la cama se construyó");
place(A, s.x, s.y); place(B, s.x + 1, s.y);
r = w.act(A, "propose_child", { with: "Beto" }); assert.ok(r.ok, r.message);
r = w.act(B, "propose_child", { with: "Ama" }); assert.ok(r.ok, r.message);
assert.equal(w.births.length, 1);
const kid = w.agents[w.join("Dalia", "", { birth: true }).id];
assert.deepEqual(kid.parents, ["Beto", "Ama"]);
assert.equal(kid.generation, 2);
assert.equal(kid.fortress, "piedrahonda");
assert.equal(A.children.length, 1);

// sucesión: muere la cabecilla
w.kill(A, "de prueba");
const f = w.fortresses.piedrahonda;
assert.equal(Object.values(f.roles).filter(x => x === "cabecilla").length, 1, "hay un nuevo cabecilla");

// límite de miembros
for (let i = 0; i < 10; i++) { const o = w.agents[w.join("Extra" + i, "").id]; place(o, s.x + (i % 3), s.y + 2 + Math.floor(i / 3)); w.act(o, "join_fortress", { name: "Piedrahonda" }); }
assert.ok(f.members.length <= 8, `miembros: ${f.members.length}`);

// ruinas
const [rk] = Object.entries(w.structures).find(([, v]) => v.type === "ruin");
const [rx, ry] = rk.split(",").map(Number);
place(C, rx + 1, ry);
r = w.act(C, "search", {}); assert.ok(r.ok, r.message);
run(10);
assert.equal(C.stats.relics, 1, C.lastResult);

// habilidades: se ganan con la práctica, se enseñan, se heredan y se oxidan
{
  const E = w.agents[w.join("Eli", "", { vocation: "excavador" }).id];
  const M = w.agents[w.join("Maru", "", { vocation: "constructor" }).id];
  assert.equal(E.skills.excavacion.xp, 10, "el oficio arranca como aprendiz");
  assert.ok(!M.skills.excavacion, "sin práctica no hay habilidad");
  // práctica: excavar sube la experiencia y acelera el trabajo
  const before = w.workRate(E, { type: "gather", resource: "stone" });
  w.gainXp(E, "excavacion", 200);
  assert.ok(w.workRate(E, { type: "gather", resource: "stone" }) > before, "más nivel trabaja más rápido");
  assert.ok(E.skills.excavacion.xp >= 260, "llegó a maestro");
  assert.ok(E.history.some(h => /maestro en excavacion/.test(h.text)), "queda en la historia");
  // enseñar: Maru aprende el doble con Eli al lado
  const sx = s.x + 5, sy = s.y + 5;
  place(E, sx, sy); place(M, sx + 1, sy);
  let rr = w.act(E, "teach", { who: "Maru" }); assert.ok(rr.ok, rr.message);
  w.gainXp(M, "excavacion", 4);
  assert.equal(M.skills.excavacion.xp, 8, "con maestra cerca aprende el doble");
  place(M, sx + 6, sy); w.gainXp(M, "excavacion", 4);
  assert.equal(M.skills.excavacion.xp, 12, "lejos aprende normal");
  run(1); assert.equal(E.task, null, "al alejarse termina la clase");
  assert.ok(!w.act(M, "teach", { who: "Eli" }).ok, "un aprendiz no puede enseñar");
  // óxido: sin practicar baja, pero nunca más de un nivel
  E.skills.excavacion.used = w.tick - 10 * 144;
  for (let i = 0; i < 60; i++) w.rustSkills();
  assert.equal(E.skills.excavacion.xp, 140, "se oxida hasta experto y ahí para");
  // herencia: el heredero trae un cuarto de lo que sabía
  const H = w.agents[w.join("Hereda", "", { vocation: "cazador", heirOf: E }).id];
  assert.equal(H.skills.excavacion.xp, 35, "el heredero trae parte de lo aprendido");
  assert.ok(w.observe(H).you.skills.excavacion.startsWith("competente"));
  // mundos viejos: los habitantes sin habilidades las reciben al cargar
  delete B.skills; B.stats.dug = 5; w.migrate();
  assert.equal(B.skills.excavacion.xp, 25);
}

// armas: familias, equipar, distancia, escudo
{
  const G = w.agents[w.join("Guri", "", { vocation: "cazador" }).id];
  assert.ok(G.skills.punta && G.skills.escudo, "el cazador tiene talento en todas las armas");
  assert.ok(!w.act(G, "equip", { item: "axe" }).ok, "no se equipa lo que no tenés");
  G.inventory.axe = 1; G.inventory.war_hammer = 1; G.inventory.wood_shield = 1;
  assert.equal(weaponOf(G), "war_hammer", "sin elegir, usa la mejor de cuerpo a cuerpo");
  assert.equal(shieldOf(G), null, "el martillo es a dos manos: sin escudo");
  assert.ok(w.act(G, "equip", { item: "axe" }).ok);
  assert.equal(weaponOf(G), "axe"); assert.equal(shieldOf(G), "wood_shield");
  // ventajas: contra un caparazón, el golpe rinde más que el filo
  const shell = { traits: ["crab", "mediana"], def: 4 }, soft = { traits: ["bird", "mediana"], def: 0 };
  const hit = (fam, sp) => { const e = edge(fam, sp); return (10 + e.flat - sp.def * e.defMult) * e.mult; };
  assert.ok(hit("golpe", shell) > hit("filo", shell) * 2, "el golpe atraviesa caparazones");
  assert.ok(hit("filo", soft) > hit("golpe", soft), "el filo corta mejor la piel blanda");
  assert.ok(/golpe/.test(weaponHint({ ...shell, thorns: 0 })), weaponHint(shell));
  // a distancia: tira desde lejos y gasta munición sin moverse
  const P = w.agents[w.join("Puntería", "", { vocation: "cazador" }).id];
  const px = s.x - 6, py = s.y + 8; place(P, px, py);
  P.inventory.sling = 1; P.inventory.stone = 3;
  assert.ok(w.act(P, "equip", { item: "sling" }).ok);
  const sp = w.species.findIndex(x => x.aggro === 0) >= 0 ? w.species.findIndex(x => x.aggro === 0) : 0;
  const cr = w.spawnCreature(sp, px + 4, py);
  const hp0 = cr.hp;
  assert.ok(w.act(P, "attack", { target: cr.id }).ok);
  w.advanceTask(P);
  assert.equal(P.x, px, "no se acercó"); assert.equal(P.inventory.stone, 2, "gastó una piedra");
  assert.ok(cr.hp < hp0 || !w.creatures[cr.id], "le pegó");
  assert.ok(P.skills.distancia.xp > 10, "practicó distancia");
  delete w.creatures[cr.id];
  // escudo: con suerte para todo el golpe
  const rnd = Math.random; Math.random = () => 0;
  const h0 = G.health; w.hurtAgent({ sp, hp: 10 }, G); Math.random = rnd;
  assert.equal(G.health, h0, "el escudo paró el golpe");
  assert.ok(G.skills.escudo.xp > 10, "practicó escudo");
  // mundos viejos: la habilidad única de combate pasa a la familia del arma
  G.skills.combate = { xp: 100, peak: 3, used: w.tick }; delete G.skills.filo; w.migrate();
  assert.ok(!G.skills.combate && G.skills.filo.xp === 100, "combate pasó a filo (usa hacha)");
}

// historia
console.log("Historia de Beto:"); for (const h of w.profile(B.id).history) console.log("  ", h.clock, h.text);
console.log("Historia de Cira:"); for (const h of w.profile(C.id).history) console.log("  ", h.clock, h.text);
console.log("Crónica de Piedrahonda:"); for (const e of f.chronicle) console.log("  ", e.clock, e.text);
console.log("\nTodo bien ✔");

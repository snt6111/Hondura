// Prueba rápida de las reglas sociales, sin servidor: node src/selftest.js
import assert from "node:assert/strict";
import { World } from "./world.js";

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

// historia
console.log("Historia de Beto:"); for (const h of w.profile(B.id).history) console.log("  ", h.clock, h.text);
console.log("Historia de Cira:"); for (const h of w.profile(C.id).history) console.log("  ", h.clock, h.text);
console.log("Crónica de Piedrahonda:"); for (const e of f.chronicle) console.log("  ", e.clock, e.text);
console.log("\nTodo bien ✔");

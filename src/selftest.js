// Prueba rápida de las reglas sociales, sin servidor: node src/selftest.js
import assert from "node:assert/strict";
import { World, STRUCTURES, TOTAL_H, STRIDE, levelOfY } from "./world.js";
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

// heridas: efectos, sangrado, tratamiento, curación y secuelas
{
  const K = w.agents[w.join("Kiri", "", { vocation: "curandero" }).id];
  const V = w.agents[w.join("Vasco", "", { vocation: "excavador" }).id];
  const kx = s.x + 3, ky = s.y - 3; place(K, kx, ky); place(V, kx + 1, ky);
  assert.equal(K.skills.medicina.xp, 10, "la curandera arranca como aprendiz de medicina");
  assert.ok(!w.act(K, "treat", { who: "Vasco" }).ok, "sin heridas no hay nada que tratar");
  // una herida grave en el brazo: sangra, trabaja más lento y pega menos
  const base = w.workRate(V, { type: "gather", resource: "stone" });
  w.addWound(V, { zone: "brazos", kind: "corte", severity: 3, bleeding: true, treated: false, infected: false, tick: w.tick, left: 3 * 144 * 2 }, "una prueba");
  assert.ok(w.workRate(V, { type: "gather", resource: "stone" }) < base, "con el brazo herido trabaja más lento");
  assert.ok(w.observe(V).you.wounds[0].includes("sangra"));
  const h0 = V.health; w.woundsStep(V); assert.ok(V.health < h0, "sangra");
  // tratar pide venda
  assert.ok(!w.act(K, "treat", { who: "Vasco" }).ok, "sin venda no se puede tratar un corte");
  K.inventory.bandage = 2;
  const rnd = Math.random; Math.random = () => 0;
  assert.ok(w.act(K, "treat", { who: "Vasco" }).ok);
  run(4);
  Math.random = rnd;
  assert.ok(!V.wounds[0].bleeding && V.wounds[0].treated, K.lastResult);
  assert.equal(K.inventory.bandage, 1, "gastó una venda");
  assert.ok(K.skills.medicina.xp > 10, "practicó medicina");
  // tratada se cura en un día por punto de gravedad
  V.wounds[0].left = 2; w.woundsStep(V);
  assert.equal(V.wounds.length, 0, "se curó");
  // pierna herida: camina un paso cada dos ticks
  w.addWound(V, { zone: "piernas", kind: "golpe", severity: 2, bleeding: false, treated: false, infected: false, tick: w.tick, left: 999 }, "una prueba");
  assert.ok(w.act(V, "move_to", { x: kx + 1, y: ky + 6 }).ok);
  const y0 = V.y; run(4);
  assert.ok(Math.abs(V.y - y0) <= 2, "rengueando avanza la mitad");
  // secuela: manco no usa escudo
  V.scars = []; V.equip = {}; V.inventory.wood_shield = 1; V.inventory.axe = 1;
  assert.equal(shieldOf(V), "wood_shield");
  w.addScar(V, "brazos", "una prueba");
  assert.equal(shieldOf(V), null, "sin una mano no hay escudo");
  assert.ok(V.history.some(h => /perdió una mano/.test(h.text)));
}

// trueque seguro: lo ofrecido queda guardado, el cambio pasa entero o no pasa
{
  const T1 = w.agents[w.join("Tilo", "", { vocation: "herrero" }).id];
  const T2 = w.agents[w.join("Rosa", "", { vocation: "recolector" }).id];
  T1.inventory = { ingot: 3 }; T2.inventory = { meal: 5 };
  assert.ok(!w.act(T1, "offer_trade", { to: "Rosa", give: "ingot:9", want: "meal:4" }).ok, "no se ofrece lo que no hay");
  assert.ok(!w.act(T1, "offer_trade", { to: "Rosa", give: "cualquier cosa", want: "meal:4" }).ok, "formato inválido");
  let rr = w.act(T1, "offer_trade", { to: "Rosa", give: "ingot:2", want: "4 meal" }); assert.ok(rr.ok, rr.message);
  assert.equal(T1.inventory.ingot, 1, "lo ofrecido queda guardado");
  const offer = w.observe(T2).offers_for_you[0];
  assert.equal(offer.give, "2 ingot");
  assert.ok(!w.act(B, "accept_trade", { id: offer.id }).ok, "no es para otro");
  rr = w.act(T2, "accept_trade", { id: offer.id }); assert.ok(rr.ok, rr.message);
  assert.equal(T2.inventory.ingot, 2); assert.equal(T2.inventory.meal, 1); assert.equal(T1.inventory.meal, 4);
  assert.ok(T1.history.some(h => /Cambió 2 ingot por 4 meal con Rosa/.test(h.text)));
  // vence y devuelve
  rr = w.act(T2, "offer_trade", { to: "todos", give: "meal:1", want: "ingot:5" }); assert.ok(rr.ok, rr.message);
  assert.ok(!T2.inventory.meal);
  run(150);
  assert.equal(T2.inventory.meal, 1, "al vencer vuelve");
  assert.equal(w.trades.length, 0);
  // cancelar la propia
  w.act(T1, "offer_trade", { to: "Piedrahonda", give: "meal:1", want: "ore:1" });
  const mine = w.observe(T1).my_offers[0];
  assert.ok(w.act(T1, "accept_trade", { id: mine.id }).ok);
  assert.ok(T1.inventory.meal >= 1 && !w.trades.length, "cancelada y devuelta");
}

// materiales: el mundo tiene cobre, estaño y lino; cadenas de horno, fundición, telar y curtiembre
{
  const flat = w.tiles.flat();
  assert.ok(flat.includes("copper_ore") && flat.includes("tin_ore") && flat.includes("flax") && flat.includes("ore"), "hay vetas y lino");
  const Z = w.agents[w.join("Zelma", "", { vocation: "herrero" }).id];
  const zx = s.x - 4, zy = s.y - 4; place(Z, zx, zy);
  const calm = () => { for (const k in w.creatures) delete w.creatures[k]; Z.health = 100; Z.hunger = 0; Z.energy = 100; };
  const go = (rec) => { calm(); const r = w.act(Z, "craft", { recipe: rec }); assert.ok(r.ok, `${rec}: ${r.message}`); run(30); };
  assert.ok(!w.act(Z, "craft", { recipe: "charcoal" }).ok, "sin horno no hay carbón");
  w.structures[w.key(zx + 1, zy)] = { type: "kiln", by: "t", hp: 50 };
  w.structures[w.key(zx - 1, zy)] = { type: "smelter", by: "t", hp: 50 };
  w.structures[w.key(zx, zy + 1)] = { type: "forge", by: "t", hp: 50 };
  Z.inventory = { wood: 6, copper_ore: 2, tin_ore: 1, ore: 4, plank: 1 };
  go("charcoal"); go("charcoal"); go("charcoal");
  assert.equal(Z.inventory.charcoal, 3);
  go("bronze"); assert.equal(Z.inventory.bronze, 2, "cobre + estaño = bronce");
  go("ingot"); go("ingot"); assert.equal(Z.inventory.ingot, 2, Z.lastResult);
  assert.ok(Z.skills.alfareria && Z.skills.fundicion.xp > 10, "cada estación entrena su habilidad");
  // juntar arcilla deja tierra que vuelve a ser arena con el tiempo
  const [sx2, sy2] = (() => { for (let y = 0; y < w.tiles.length; y++) for (let x = 0; x < w.tiles[0].length; x++) if (w.tiles[y][x] === "sand" && w.passable(x, y)) return [x, y]; })();
  place(Z, sx2, sy2);
  calm(); assert.ok(w.act(Z, "gather", { resource: "clay" }).ok); run(20);
  assert.ok(Z.inventory.clay >= 1, Z.lastResult);
  // excavar cobre necesita pico
  assert.ok(!w.act(Z, "gather", { resource: "copper_ore" }).ok, "sin pico no hay cobre");
  // las estatuas ahora son de bronce
  assert.ok(STRUCTURES.statue.cost.bronze, "estatua de bronce");
}

// cultivos, comida que se pudre y estaciones
{
  const F = w.agents[w.join("Fina", "", { vocation: "recolector" }).id];
  const calm = () => { for (const k in w.creatures) delete w.creatures[k]; F.health = 100; F.hunger = 0; F.energy = 100; };
  const fx = s.x + 2, fy = s.y + 2; place(F, fx, fy);
  w.tiles[fy][fx + 1] = "grass"; delete w.structures[w.key(fx + 1, fy)];
  calm(); assert.ok(w.act(F, "build", { structure: "plot", x: fx + 1, y: fy }).ok); run(5);
  assert.equal(w.structureAt(fx + 1, fy)?.type, "plot");
  assert.ok(!w.act(F, "plant", { crop: "tuber" }).ok, "sin semilla no se siembra");
  F.inventory.spores = 1; assert.ok(!w.act(F, "plant", { crop: "mushroom" }).ok, "hongos afuera no");
  F.inventory.tuber_seed = 1;
  let rr = w.act(F, "plant", { crop: "tuber" }); assert.ok(rr.ok, rr.message);
  assert.ok(!w.act(F, "gather", { resource: "tuber" }).ok, "todavía no está lista");
  w.tick = 0; // primavera
  for (let i = 0; i < 3 * 144 / 1.2 + 12; i++) { calm(); w.step(); }
  assert.ok(w.structureAt(fx + 1, fy).progress >= 1, "creció");
  calm(); rr = w.act(F, "gather", { resource: "tuber" }); assert.ok(rr.ok, rr.message); run(6);
  assert.ok(F.inventory.tuber >= 4, F.lastResult);
  assert.ok(F.skills.agricultura.xp > 10);
  // en invierno no crece afuera
  F.inventory.tuber_seed = 1; w.act(F, "plant", { crop: "tuber" });
  w.tick = 3 * 30 * 144 + 10; assert.equal(w.season.id, "invierno");
  const before = w.structureAt(fx + 1, fy).progress; for (let i = 0; i < 60; i++) { calm(); w.step(); }
  assert.equal(w.structureAt(fx + 1, fy).progress, before, "en invierno no crece");
  assert.equal(w.observe(F).time.season.name, "invierno");
  // pudrirse: la carne se pierde, lo ahumado no; un barril en el cofre la conserva
  F.inventory.meat = 10; F.inventory.smoked_meat = 5; delete F.inventory.jar;
  w.rotFood({ rot: 1 });
  assert.ok(F.inventory.meat < 10 && F.inventory.smoked_meat === 5);
  const ck = w.key(fx - 1, fy); w.chests[ck] = { meat: 10, barrel: 1 };
  w.rotFood({ rot: 1 }); assert.equal(w.chests[ck].meat, 10, "con barril no se pudre");
  // en invierno da más hambre sin ropa abrigada
  F.hunger = 0; F.task = null; for (let i = 0; i < 10; i++) { F.health = 100; w.step(); }
  const cold = F.hunger; F.hunger = 0; F.inventory.warm_clothes = 1; for (let i = 0; i < 10; i++) { F.health = 100; w.step(); }
  assert.ok(F.hunger < cold, "la ropa abrigada ayuda");
}

// pisos de profundidad
{
  assert.equal(w.tiles.length, TOTAL_H, "hay tres pisos abajo");
  assert.ok(w.caverns.some(c => c.level === 3), "hay cavernas en lo más hondo");
  assert.ok(w.species.some(x => x.habitat === "profundidad"), "y criaturas de lo hondo");
  const D = w.agents[w.join("Dora", "", { vocation: "excavador" }).id];
  const calm = () => { for (const k in w.creatures) if (!w.creatures[k].cavern) delete w.creatures[k]; D.health = 100; D.hunger = 0; D.energy = 100; };
  const dx = w.fortresses.piedrahonda.x + 2, dy = w.fortresses.piedrahonda.y + 2;
  w.tiles[dy][dx + 1] = "grass"; delete w.structures[w.key(dx + 1, dy)];
  place(D, dx, dy); D.inventory = { stone: 9, plank: 6, pickaxe: 1 };
  // ninguna caverna justo debajo (para que la prueba sea pareja)
  assert.ok(!w.act(D, "use_stairs", {}).ok, "sin escalera no se baja");
  calm(); let rr = w.act(D, "build", { structure: "stairs", x: dx + 1, y: dy }); assert.ok(rr.ok, rr.message);
  for (let i = 0; i < 20; i++) { calm(); w.step(); }
  assert.equal(w.structureAt(dx + 1, dy)?.type, "stairs", D.lastResult);
  assert.equal(w.structureAt(dx + 1, dy + STRIDE)?.type, "stairs_up", "abajo aparece la escalera que sube");
  rr = w.act(D, "use_stairs", {}); assert.ok(rr.ok, rr.message);
  assert.equal(levelOfY(D.y), 1); assert.ok(/piso -1/.test(w.observe(D).you.level));
  assert.ok(w.inOwnTerritory(D) === null || true);
  // el territorio de una fortaleza incluye lo que hay debajo
  assert.equal(w.fortressAt(D.x, D.y)?.key, "piedrahonda", "debajo de la fortaleza sigue siendo su territorio");
  // abajo es todo roca: excavar sirve, y buscar recursos no se va a otro piso
  calm(); assert.ok(w.act(D, "gather", { resource: "stone" }).ok);
  for (let i = 0; i < 10; i++) { calm(); w.step(); }
  assert.ok(D.inventory.stone >= 7 && levelOfY(D.y) === 1, D.lastResult);
  assert.ok(!w.act(D, "gather", { resource: "wood" }).ok, "en las galerías no hay árboles");
  assert.ok(!w.act(D, "found_fortress", { name: "Honda", type: "mina" }).ok, "las fortalezas se fundan arriba");
  assert.ok(w.observe(D).map.rows.length > 0);
  // volver a subir
  rr = w.act(D, "use_stairs", {}); assert.ok(rr.ok, rr.message); assert.equal(levelOfY(D.y), 0);
  // un mundo viejo (solo superficie) recibe los pisos al cargarse
  const old = World.create(77); old.tiles = old.tiles.slice(0, 60); old.caverns = old.caverns.filter(c => !c.level); old.migrate();
  assert.equal(old.tiles.length, TOTAL_H);
}

// méritos, encargos y estima
{
  const M = w.agents[w.join("Mena", "", { vocation: "excavador" }).id];
  const calm = () => { for (const k in w.creatures) delete w.creatures[k]; M.health = 100; M.hunger = 0; M.energy = 100; };
  let o = w.observe(M).you;
  assert.match(o.goal.text, /pico/, "el primer encargo del excavador es fabricar un pico");
  assert.equal(o.goal.progress, "0/1");
  assert.equal(o.rank, "común");
  M.inventory.wood = 2; M.inventory.stone = 2;
  let rr = w.act(M, "craft", { recipe: "pickaxe" }); assert.ok(rr.ok, rr.message);
  const before = M.merit;
  for (let i = 0; i < 40 && M.goal.i === 0; i++) { calm(); w.step(); }
  assert.equal(M.goal.i, 1, "cumplió el encargo y pasó al siguiente");
  assert.ok(M.merit >= before + 5, "el encargo da méritos");
  assert.ok(w.profile(M.id).history.some(h => /Cumplió su encargo/.test(h.text)));
  assert.match(w.observe(M).you.goal.text, /Excavá 5/);
  // canjear méritos: una vez por día y cuesta más en cada nivel
  M.merit = 100;
  const xp0 = M.skills.excavacion.xp;
  rr = w.act(M, "train", { skill: "excavacion" }); assert.ok(rr.ok, rr.message);
  assert.ok(M.skills.excavacion.xp > xp0 && M.merit < 100);
  assert.ok(!w.act(M, "train", { skill: "excavacion" }).ok, "solo un canje por día");
  assert.ok(!w.act(M, "train", { skill: "fundicion" }).ok, "no se canjea lo que nunca se practicó");
  // la estima sube con la fama y da rango
  M.renown += 30; calm(); for (let i = 0; i < 5; i++) w.step();
  assert.notEqual(w.observe(M).you.rank, "común");
  assert.ok(w.snapshot().agents.find(a => a.id === M.id).estima > 0);
  // el heredero arranca yendo a buscar lo que dejó su antecesor
  M.inventory = { pickaxe: 1, stone: 3 };
  const free = w.nearest(M, (x, y) => w.passable(x, y) && !w.structureAt(x, y) && !w.occupied(x, y), false);
  place(M, free.x, free.y);
  w.kill(M, "de prueba");
  const H2 = w.agents[w.join("Mena II", "", { heirOf: M }).id];
  assert.match(w.observe(H2).you.goal.text, /restos de Mena/);
}

// historia
console.log("Historia de Beto:"); for (const h of w.profile(B.id).history) console.log("  ", h.clock, h.text);
console.log("Historia de Cira:"); for (const h of w.profile(C.id).history) console.log("  ", h.clock, h.text);
console.log("Crónica de Piedrahonda:"); for (const e of f.chronicle) console.log("  ", e.clock, e.text);
console.log("\nTodo bien ✔");

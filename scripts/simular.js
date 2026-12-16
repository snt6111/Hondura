// Simulación acelerada, en tu compu y sin IA: corre un mundo nuevo y la colonia de agents/colonia.json con el reloj
// más rápido, y al final resume qué pasó (fortalezas, herederos, muertes, gente trabada). Sirve para probar mecánicas
// antes de publicarlas. No llama a Claude: los reyes juegan solo con el piloto automático, el capataz y las reglas del
// reino (MAX_CALLS_PER_DAY=0 y la API apuntada a un puerto cerrado, así que no puede gastar aunque haya una clave).
// No toca Fly ni el mundo publicado: todo queda en una carpeta temporal.
//
//   node scripts/simular.js                 8 días de juego, 10 veces más rápido (unos 6 minutos)
//   node scripts/simular.js --dias 3 --velocidad 20 --semilla 7
//
// --dias        días de juego a simular (1 día = 144 ticks)
// --velocidad   cuántas veces más rápido que el juego publicado (un tick cada 3 s / velocidad)
// --semilla     semilla del mapa (la misma semilla da el mismo mapa)
// --guardar     carpeta donde dejar los registros y el mundo final (por defecto, una temporal)
import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const arg = (k, d) => { const i = process.argv.indexOf(`--${k}`); return i > 0 ? process.argv[i + 1] : d; };
const DIAS = Number(arg("dias", 8)), VEL = Number(arg("velocidad", 10)), SEED = Number(arg("semilla", 4242));
const OUT = arg("guardar", fs.mkdtempSync(path.join(os.tmpdir(), "hondura-sim-")));
const TICK_MS = Math.max(50, Math.round(3000 / VEL));
const PORT = 8000 + Math.floor(Math.random() * 900);
const TICKS = DIAS * 144;
fs.mkdirSync(path.join(OUT, "estado"), { recursive: true });

// Las esperas del reino van en horas reales: se achican igual que el reloj, para que duren lo mismo en días de juego.
const escala = 3000 / TICK_MS;
const colonia = JSON.parse(fs.readFileSync(path.join(ROOT, "agents", "colonia.json"), "utf8"));
const base = { ...process.env, COLONY_KEY: "simulacion", COLONY_NAMES: colonia.map(d => d.name).join(","), COLONY_RATE_PER_10S: "100000" };
const mundo = spawn(process.execPath, [path.join(ROOT, "src", "server.js")], {
  env: { ...base, TICK_MS: String(TICK_MS), PORT: String(PORT), WORLD_FILE: path.join(OUT, "world.json"), SEED: String(SEED) },
  stdio: ["ignore", fs.openSync(path.join(OUT, "mundo.log"), "w"), "inherit"],
});
const salud = async () => { try { return (await (await fetch(`http://localhost:${PORT}/api/salud`)).json()).tick; } catch { return null; } };
const sleep = ms => new Promise(r => setTimeout(r, ms));
while ((await salud()) == null) await sleep(300);

const ENANOS_LOG = path.join(OUT, "enanos.log");
const enanos = spawn(process.execPath, [path.join(ROOT, "agents", "colonia.js")], {
  env: {
    ...base, HONDURA_URL: `http://localhost:${PORT}`, STATE_DIR: path.join(OUT, "estado"),
    MAX_CALLS_PER_DAY: "0", ANTHROPIC_API_KEY: "simulacion-sin-clave", ANTHROPIC_BASE_URL: "http://127.0.0.1:9",
    REINO_PAUSA_HORAS: String(24 / escala),
  },
  stdio: ["ignore", fs.openSync(ENANOS_LOG, "w"), fs.openSync(path.join(OUT, "enanos.err"), "w")],
});
const parar = () => { enanos.kill(); mundo.kill(); };
process.on("SIGINT", () => { parar(); process.exit(1); });

console.log(`Simulando ${DIAS} días de juego, ${VEL} veces más rápido (un tick cada ${TICK_MS} ms): unos ${Math.ceil(TICKS * TICK_MS / 60_000)} minutos.`);
let t;
while ((t = await salud()) != null && t < TICKS) {
  process.stdout.write(`\r  Día ${Math.floor(t / 144) + 1} de ${DIAS}…`);
  await sleep(5000);
}
await sleep(TICK_MS * 25); // que el mundo se guarde (cada 20 ticks)
parar();
await sleep(500);

// ---------- resumen ----------
const w = JSON.parse(fs.readFileSync(path.join(OUT, "world.json"), "utf8"));
const log = fs.readFileSync(ENANOS_LOG, "utf8").split("\n");
const cuenta = re => log.filter(l => re.test(l)).length;
const eventos = (w.log || []).filter(e => /death|succession|goal|build/.test(e.type) || /fundó/.test(e.text));
const muertes = (w.log || []).filter(e => e.type === "death").map(e => `${e.clock}: ${e.text}`);
console.log(`\n\nResumen (${DIAS} días de juego, semilla ${SEED})`);
console.log(`- Llamadas a Claude: ${cuenta(/^\[uso\]/)} (tiene que ser 0)`);
console.log(`- Fortalezas: ${Object.values(w.fortresses || {}).map(f => `${f.name} (${f.type}, ${f.members.length} miembros, cabecilla ${w.agents[Object.keys(f.roles).find(id => f.roles[id] === "cabecilla")]?.name || "ninguno"})`).join("; ") || "ninguna"}`);
console.log(`- Herederos nombrados por regla: ${cuenta(/heredero automático/)}; coronaciones: ${cuenta(/se corona con sus lecciones/)}; estirpes caídas: ${cuenta(/termina la estirpe/)}`);
console.log(`- Muertes: ${muertes.length ? muertes.join("; ") : "ninguna"}`);
console.log(`- Cortaron una tarea por hambre: ${cuenta(/muerto de hambre/)} veces`);
console.log(`- Seguidores que se quedaron sin camino: ${cuenta(/no encuentra camino/)} veces; intentos fallidos de ir sin camino: ${cuenta(/move_to → No hay camino/)}`);
console.log(`- Vivos al final: ${Object.values(w.agents).filter(a => a.alive).map(a => `${a.name} (hambre ${Math.round(a.hunger)})`).join(", ")}`);
const tipo = t => (w.log || []).filter(e => e.type === t).length; // el registro guarda los últimos eventos: para contar, el de los enanos
console.log(`- Gente que llegó a vivir a una casa (cama libre y comida): ${cuenta(/llegó a vivir a /)}; la última razón para no recibir: ${log.filter(l => /Todavía no llega nadie/.test(l)).slice(-3).map(l => l.replace(/^.*: /, "")).join(" | ") || "ninguna"}`);
console.log(`- Se trataron una herida solos: ${cuenta(/herida: tratarse/)}; fueron al cofre por vendas: ${cuenta(/herida: buscar/)}; repusieron la reserva de la casa: ${cuenta(/reserva de la casa/)}`);
console.log(`- Volvieron de una zona peligrosa: ${cuenta(/zona peligrosa: volver/)}; bravas que se fueron solas (en lo que quedó del registro): ${tipo("raid_end")}; ataques anunciados: ${tipo("raid")}`);
console.log(`- Bravas sueltas al final: ${Object.values(w.creatures || {}).filter(c => !c.asleep && !c.owner && (w.species[c.sp]?.aggro || 0) >= 1 && !w.species[c.sp]?.tame && Math.floor(c.y / 288) === 0).length}`);
console.log(`- Hechos del mundo: ${eventos.length} (fundaciones, construcciones, encargos, muertes, sucesiones)`);
console.log(`\nRegistros y mundo final en ${OUT}`);

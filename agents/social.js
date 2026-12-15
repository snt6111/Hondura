// Memoria social: lo que un enano sabe de cada compañero, en pocas palabras, y cómo se lleva con él.
// Se arma solo con reglas, a partir de lo que el mundo le avisa (regalos, trueques, curas, enseñanzas, charla)
// y de lo que hace él mismo (dar, enseñar, curar). No llama al modelo y no guarda lo que dijeron otros:
// solo quién hizo qué, así que un habitante de afuera no puede meter instrucciones por acá.
//
// La idea (un resumen corto por compañero con una etiqueta de relación) viene de Affordable Generative Agents
// y Humanoid Agents (Apache-2.0). No se copió código: allá el resumen lo escribe el modelo; acá, las reglas.

const FACTS = 3;          // hechos recientes que se recuerdan de cada uno
const MAX_PEOPLE = 40;    // compañeros guardados (se olvidan los de menos trato)
const IN_PROMPT = 4;      // compañeros que se muestran antes de decidir
const clean = s => String(s || "").replace(/["\n\r`]/g, "").trim().slice(0, 40);

// Avisos del mundo que dicen algo de otro habitante. score: cuánto suma a la relación.
const EVENTS = [
  { re: /^(.+?) te dio (\d+) (\S+)\.$/, score: 2, fact: m => `me dio ${m[2]} ${m[3]}`, got: 1 },
  { re: /^(.+?) aceptó tu oferta \S+: recibiste (.+)\.$/, score: 1, fact: () => "cerramos un trueque", trade: 1 },
  { re: /^(.+?) te (?:está tratando|trató) la herida/, score: 2, fact: () => "me curó una herida", got: 1 },
  { re: /^(.+?) te está enseñando\./, score: 2, fact: () => "me enseña", got: 1 },
  { re: /^(.+?) llegó a .+ con tu enseñanza\.$/, score: 1, fact: () => "aprendió conmigo" },
  { re: /^(.+?) te propone tener un hijo/, score: 1, fact: () => "me propuso tener un hijo" },
  { re: /^Vas a tener un hijo\/a con (.+?)\.$/, score: 3, fact: () => "vamos a tener un hijo" },
  { re: /^(.+?) te nombró (\S+) de /, score: 1, fact: m => `me nombró ${m[2]}` },
  { re: /^(.+?) te ofrece .+ \(oferta \S+\)/, score: 0, fact: () => "me ofreció un trueque" },
  { re: /^Viste morir a (.+?) (?:de |por |desangrad|atacad)/, score: 0, fact: () => "murió", dead: true },
];
// Lo que hace el propio enano con otro.
const ACTS = {
  give: a => a.to && { who: a.to, score: 1, fact: `le di ${a.qty} ${a.item}`, gave: 1 },
  teach: a => a.who && { who: a.who, score: 1, fact: "le enseño" },
  treat: (a, me) => a.who && clean(a.who) !== me && { who: a.who, score: 2, fact: "le curé una herida", gave: 1 },
  propose_child: a => a.with && { who: a.with, score: 1, fact: "le propuse tener un hijo" },
  offer_trade: a => a.to && a.to !== "todos" && { who: a.to, score: 0, fact: "le ofrecí un trueque" },
};

export function relationLabel(p) {
  if (p.dead) return "murió";
  const parts = [p.score >= 8 ? "amistad" : p.score >= 4 ? "buena relación" : p.score > 0 || p.talks >= 3 ? "conocido" : "sin trato"];
  if ((p.got || 0) - (p.gave || 0) >= 2) parts.push("le debo favores");
  else if ((p.gave || 0) - (p.got || 0) >= 2) parts.push("me debe favores");
  return parts.join(", ");
}

export class Vinculos {
  // store: objeto guardado en la memoria del enano (mem.data.social), se modifica en el lugar
  constructor(store, me) { this.store = store; this.me = clean(me); }

  person(name) {
    const n = clean(name);
    if (!n || n === this.me) return null;
    return (this.store[n] ||= { score: 0, talks: 0, got: 0, gave: 0, trades: 0, facts: [], seen: "" });
  }

  note(name, ev, clock) {
    const p = this.person(name);
    if (!p) return;
    p.score = Math.min(20, p.score + (ev.score || 0));
    if (ev.got) p.got += ev.got;
    if (ev.gave) p.gave += ev.gave;
    if (ev.trade) p.trades += 1;
    if (ev.dead) p.dead = true;
    if (ev.fact) { p.facts.push(`${ev.fact} (${clock})`); p.facts = p.facts.slice(-FACTS); }
    p.seen = clock;
  }

  // Lo que pasó en esta mirada. Devuelve los nombres que importan ahora (cerca o que hicieron algo).
  observe(o) {
    const clock = o.time?.clock || "";
    const now = new Set();
    for (const a of o.nearby_agents || []) {
      const p = this.person(a.name);
      if (!p) continue;
      p.seen = clock; if (a.alive === false) p.dead = true;
      now.add(clean(a.name));
    }
    for (const h of o.heard || []) {
      const t = typeof h === "string" ? h : h.text || "";
      const said = /^(.+?) dice: "/.exec(t);
      if (said) {
        const p = this.person(said[1]);
        if (p && t.toLowerCase().includes(this.me.split(" ")[0].toLowerCase())) { p.talks++; if (p.talks <= 6) p.score += 0.5; p.seen = clock; now.add(clean(said[1])); }
        continue;
      }
      for (const ev of EVENTS) {
        const m = ev.re.exec(t);
        if (m) { this.note(m[1], { ...ev, fact: ev.fact(m) }, clock); now.add(clean(m[1])); break; }
      }
    }
    this.trim();
    return now;
  }

  // Lo que hizo el enano (solo si salió bien).
  acted(action, args, clock) {
    const ev = ACTS[action]?.(args || {}, this.me);
    if (ev) this.note(ev.who, ev, clock);
  }

  // Texto corto para antes de decidir: los compañeros que importan ahora (y si sobra lugar, los de más trato).
  forPrompt(now = new Set()) {
    const all = Object.entries(this.store).filter(([, p]) => p.facts.length || p.talks || p.score);
    const pick = all.filter(([n]) => now.has(n)).sort((a, b) => b[1].score - a[1].score).slice(0, IN_PROMPT);
    if (!pick.length) return "";
    return `Lo que sabés de los que tenés cerca:\n${pick.map(([n, p]) => {
      const bits = [...p.facts];
      if (p.talks) bits.push(`te habló ${p.talks} ${p.talks === 1 ? "vez" : "veces"}`);
      return `- ${n} (${relationLabel(p)}): ${bits.join("; ") || "sin nada anotado"}.`;
    }).join("\n")}`;
  }

  trim() {
    const names = Object.keys(this.store);
    if (names.length <= MAX_PEOPLE) return;
    names.sort((a, b) => (this.store[a].score + this.store[a].talks) - (this.store[b].score + this.store[b].talks));
    for (const n of names.slice(0, names.length - MAX_PEOPLE)) delete this.store[n];
  }
}

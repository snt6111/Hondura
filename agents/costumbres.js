// Costumbres: los planes que le salieron bien a un enano quedan guardados con su meta y su condición,
// y cuando vuelven la misma meta y la misma condición, el enano los repite sin llamar al modelo.
//
// La idea viene de Affordable Generative Agents (reusar planes si se cumplen las condiciones, Apache-2.0)
// y de la biblioteca de habilidades de Voyager (MIT). No se copió código: allá comparan metas con embeddings;
// acá alcanza con comparar el encargo, el piso y lo que hace falta tener en el inventario.
//
// Una costumbre: { goal, level, action, args, needs, wins, fails, streak, used }
//   goal    el encargo que tenía cuando le salió bien (you.goal.text)
//   level   el piso ("superficie", "piso -1", …)
//   needs   lo que tiene que tener encima para empezar (insumos de fabricar que el plan no junta solo)
//   wins / fails  veces que salió bien o mal; streak = fallas seguidas
import { repeatable, orderWorked } from "./piloto.js";

export const HABIT_DEFAULTS = {
  max: 16,       // costumbres guardadas por enano
  dropAfter: 2,  // fallas seguidas para olvidarla
};

const levelOf = o => (/piso -\d/.exec(o.you.level || "")?.[0]) || "superficie";
const goalOf = o => o.you.goal?.text || "(sin encargo)";
const sig = (action, args) => `${action} ${JSON.stringify(args)}`;

// Pasos de una orden como lista: un gather o craft suelto cuenta como un plan de un paso.
function stepsOf(action, args) {
  if (action === "plan") return args.steps.map(st => ({ action: st.action, args: st.args || {}, times: st.times || 1 }));
  if (action === "gather") return [{ action, args: { resource: args.resource }, times: args.amount || 1 }];
  return [{ action, args, times: 1 }];
}

// Qué hay que tener antes de empezar: lo que gastan las recetas y el plan no junta antes.
export function needsOf(action, args, recipes = {}) {
  const have = {}, needs = {};
  for (const st of stepsOf(action, args)) {
    for (let i = 0; i < st.times; i++) {
      if (st.action === "gather") have[st.args.resource] = (have[st.args.resource] || 0) + 1;
      if (st.action === "craft") {
        const r = recipes[st.args.recipe];
        if (!r) continue;
        for (const [item, n] of Object.entries(r.in || {})) {
          const use = Math.min(have[item] || 0, n);
          have[item] = (have[item] || 0) - use;
          if (n > use) needs[item] = (needs[item] || 0) + n - use;
        }
        for (const [item, n] of Object.entries(r.out || {})) have[item] = (have[item] || 0) + n;
      }
    }
  }
  return needs;
}

export class Costumbres {
  // list: el arreglo guardado en la memoria del enano (se modifica en el lugar, así se guarda con ella)
  constructor(list, recipes = {}, cfg = HABIT_DEFAULTS) { this.list = list; this.recipes = recipes; this.cfg = cfg; }

  // Arranca una orden (del modelo o de una costumbre): se anota para ver cómo termina.
  started(o, action, args, pending) {
    if (!repeatable(action, args)) return null;
    return { goal: goalOf(o), level: levelOf(o), action, args, sig: sig(action, args), ...pending };
  }

  // Terminó una orden que se estaba siguiendo: suma el resultado a su costumbre (o la crea si salió bien).
  // Devuelve "aprendida", "reforzada", "falló", "olvidada" o null.
  settle(p, lastResult) {
    const ok = orderWorked(lastResult);
    if (!p || ok === null) return null;
    let h = this.list.find(x => x.goal === p.goal && x.level === p.level && x.sig === p.sig);
    if (!h) {
      if (!ok) return null; // lo que salió mal la primera vez no se guarda
      h = { goal: p.goal, level: p.level, action: p.action, args: p.args, sig: p.sig, needs: needsOf(p.action, p.args, this.recipes), wins: 1, fails: 0, streak: 0, used: Date.now() };
      this.list.push(h);
      this.trim();
      return "aprendida";
    }
    if (ok) { h.wins++; h.streak = 0; return "reforzada"; }
    h.fails++; h.streak++;
    if (h.streak >= this.cfg.dropAfter || h.fails > h.wins + 1) { this.list.splice(this.list.indexOf(h), 1); return "olvidada"; }
    return "falló";
  }

  // La mejor costumbre que sirve ahora: mismo encargo, mismo piso, y con lo necesario encima.
  pick(o) {
    const goal = goalOf(o), level = levelOf(o), inv = o.you.inventory || {};
    const fits = this.list.filter(h => h.goal === goal && h.level === level && h.wins > h.fails
      && Object.entries(h.needs || {}).every(([k, n]) => (inv[k] || 0) >= n));
    fits.sort((a, b) => (b.wins - b.fails) - (a.wins - a.fails) || a.used - b.used);
    const h = fits[0];
    if (h) h.used = Date.now();
    return h || null;
  }

  // Si hay más de las que entran, se olvidan las que menos sirvieron (y entre esas, las más viejas).
  trim() {
    while (this.list.length > this.cfg.max) {
      const worst = this.list.reduce((w, h) => ((h.wins - h.fails) < (w.wins - w.fails) || ((h.wins - h.fails) === (w.wins - w.fails) && h.used < w.used)) ? h : w);
      this.list.splice(this.list.indexOf(worst), 1);
    }
  }
}

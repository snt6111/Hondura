// Mercado: un libro de órdenes de compra y venta en monedas (coin), desgaste de herramientas e impuestos.
// Todo corre por reglas dentro del mundo: los enanos no llaman al modelo para comerciar más que para decidir la orden.
//
// La idea y partes del código vienen de Brunnfeld (https://github.com/marcopatzelt/brunnfeld-agentic-world), con licencia MIT:
//
//   Copyright (c) 2025 Marco Patzelt
//   Permission is hereby granted, free of charge, to any person obtaining a copy of this software and associated
//   documentation files (the "Software"), to deal in the Software without restriction, including without limitation
//   the rights to use, copy, modify, merge, publish, distribute, sublicense, and/or sell copies of the Software, and to
//   permit persons to whom the Software is furnished to do so, subject to the following conditions:
//   The above copyright notice and this permission notice shall be included in all copies or substantial portions of
//   the Software.
//   THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO
//   THE WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
//   AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF
//   CONTRACT, TORT OR OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS
//   IN THE SOFTWARE.
//
// De Brunnfeld se tomaron: el índice de precios (promedio de los últimos 10 tratos por objeto), que las órdenes
// de venta reservan lo que se vende, que venzan solas devolviendo lo reservado, y que las herramientas se gasten
// y se rompan. Se cambió: acá la orden nueva se cruza sola con la mejor del otro lado (allá se compra a mano),
// las órdenes de compra también reservan sus monedas, y el impuesto se cobra en cada venta (allá, una vez por semana
// sobre lo que tiene cada uno). No se copió su modo de varias llamadas por turno: acá cada orden es una sola acción.

export const COIN = "coin";
export const MARKET = {
  life: 144,        // una orden dura un día de juego (144 ticks)
  maxOwn: 3,        // órdenes abiertas por habitante
  maxQty: 99, maxPrice: 999,
  tax: 0.1,         // de cada venta, el 10 % va al tesoro de la fortaleza del vendedor (o se pierde si no tiene)
  purse: 20,        // monedas con las que arranca cada habitante, la primera vez que mira el mercado
  history: 10,      // tratos que cuentan para el precio de referencia
  inView: 6,        // órdenes ajenas que ve cada uno (las más baratas para comprar y las más caras para vender)
};
// Usos hasta que se rompe una herramienta (cada unidad que junta o excava con ella).
export const TOOL_LIFE = { axe: 60, pickaxe: 60 };

const int = v => Math.floor(Number(v));
const ok = message => ({ ok: true, message });
const fail = message => ({ ok: false, message });
const put = (inv, item, n) => { inv[item] = (inv[item] || 0) + n; };
const take = (inv, item, n) => { inv[item] -= n; if (inv[item] <= 0) delete inv[item]; };

function book(w) {
  w.market ||= { orders: [], next: 1, prices: {}, history: {} };
  return w.market;
}

// Precio de referencia: promedio de los últimos tratos de ese objeto (Brunnfeld, updatePriceIndex).
function updatePriceIndex(m, item, price) {
  const h = (m.history[item] ||= []);
  h.push(price);
  if (h.length > MARKET.history) h.shift();
  m.prices[item] = Math.round(h.reduce((s, p) => s + p, 0) / h.length);
}

// Devuelve lo reservado de una orden a su dueño.
function refund(w, o) {
  const a = w.agents[o.by];
  if (!a) return;
  if (o.side === "sell") put(a.inventory, o.item, o.qty);
  else put(a.inventory, COIN, o.qty * o.price);
}

// Órdenes vencidas o de habitantes muertos: se cierran y vuelve lo reservado (Brunnfeld, expireOrders).
export function expireOrders(w) {
  const m = book(w);
  if (!m.orders.length) return;
  const keep = [];
  for (const o of m.orders) {
    const a = w.agents[o.by];
    if (a?.alive && w.tick - o.tick < MARKET.life) { keep.push(o); continue; }
    refund(w, o);
    if (a?.alive) w.notify(a, `Tu orden ${o.id} del mercado venció: te devolvieron ${o.side === "sell" ? `${o.qty} ${o.item}` : `${o.qty * o.price} ${COIN}`}.`);
  }
  m.orders = keep;
}

// La primera vez que un habitante usa o mira el mercado recibe su bolsa de monedas.
function purse(a) {
  if (a.purse) return;
  a.purse = 1;
  put(a.inventory, COIN, MARKET.purse);
}

// Un trato entre una orden que estaba publicada (rest) y la que llega: se hace al precio de la publicada.
function fill(w, buyer, seller, item, qty, price, taker) {
  const m = book(w);
  const total = qty * price;
  const tax = Math.floor(total * MARKET.tax);
  put(buyer.inventory, item, qty);
  put(seller.inventory, COIN, total - tax);
  const f = w.fortressOf(seller);
  if (f && tax) f.treasury = (f.treasury || 0) + tax;
  // quien compra con una orden propia reservó a su precio; si el trato salió más barato, le vuelve la diferencia
  if (taker.side === "buy" && taker.price > price) put(buyer.inventory, COIN, qty * (taker.price - price));
  updatePriceIndex(m, item, price);
  buyer.stats.trades = (buyer.stats.trades || 0) + 1; seller.stats.trades = (seller.stats.trades || 0) + 1;
  const maker = taker.side === "buy" ? seller : buyer;
  w.notify(maker, taker.side === "buy"
    ? `${buyer.name} te compró ${qty} ${item} en el mercado a ${price} cada uno: recibiste ${total - tax} ${COIN}${tax ? ` (${tax} de impuesto${f ? ` para ${f.name}` : ""})` : ""}.`
    : `${seller.name} te vendió ${qty} ${item} en el mercado a ${price} cada uno.`);
  w.emit("market", `${seller.name} le vendió ${qty} ${item} a ${buyer.name} a ${price} ${COIN} cada uno.`, { agent: taker.side === "buy" ? buyer.id : seller.id });
  return { qty, price, tax };
}

// Cruza la orden que llega con las del otro lado, mejor precio primero y, a igual precio, la más vieja.
function match(w, agent, o) {
  const m = book(w);
  const other = m.orders
    .filter(x => x.item === o.item && x.side !== o.side && x.by !== agent.id && (o.side === "buy" ? x.price <= o.price : x.price >= o.price))
    .sort((p, q) => (o.side === "buy" ? p.price - q.price : q.price - p.price) || p.tick - q.tick);
  const done = [];
  for (const x of other) {
    if (!o.qty) break;
    const peer = w.agents[x.by];
    if (!peer?.alive) continue;
    const n = Math.min(o.qty, x.qty);
    done.push(o.side === "buy" ? fill(w, agent, peer, o.item, n, x.price, o) : fill(w, peer, agent, o.item, n, x.price, o));
    o.qty -= n; x.qty -= n;
  }
  m.orders = m.orders.filter(x => x.qty > 0);
  return done;
}

// La acción market. side: buy, sell, cancel (con id) o treasury (el cabecilla o el intendente sacan del tesoro).
export function marketAct(w, agent, args = {}) {
  expireOrders(w);
  purse(agent);
  const m = book(w), inv = agent.inventory;
  const side = String(args.side || "").trim();
  if (side === "cancel") {
    const o = m.orders.find(x => x.id === String(args.id || "").trim() && x.by === agent.id);
    if (!o) return fail("No tenés ninguna orden abierta con ese id (mirá market.mine).");
    m.orders = m.orders.filter(x => x !== o);
    refund(w, o);
    return ok(`Cancelaste la orden ${o.id}.`);
  }
  if (side === "treasury") {
    const f = w.fortressOf(agent), role = w.roleOf(agent);
    if (!f || !["cabecilla", "intendente"].includes(role)) return fail("Solo el cabecilla o el intendente de una fortaleza sacan monedas de su tesoro.");
    const qty = Math.min(int(args.qty) || 0, f.treasury || 0);
    if (qty < 1) return fail(`El tesoro de ${f.name} tiene ${f.treasury || 0} ${COIN}.`);
    f.treasury -= qty; put(inv, COIN, qty);
    w.chronicle(agent, `Sacó ${qty} ${COIN} del tesoro de ${f.name}.`);
    return ok(`Sacaste ${qty} ${COIN} del tesoro de ${f.name}. Quedan ${f.treasury}.`);
  }
  if (side !== "buy" && side !== "sell") return fail('side tiene que ser "buy", "sell", "cancel" o "treasury".');
  const item = String(args.item || "").trim(), qty = int(args.qty), price = int(args.price);
  if (!item || item === COIN) return fail("Decí qué objeto (item). Las monedas no se compran ni se venden.");
  if (!(qty >= 1 && qty <= MARKET.maxQty)) return fail(`La cantidad va de 1 a ${MARKET.maxQty}.`);
  if (!(price >= 1 && price <= MARKET.maxPrice)) return fail(`El precio por unidad va de 1 a ${MARKET.maxPrice} ${COIN}.`);
  if (m.orders.filter(x => x.by === agent.id).length >= MARKET.maxOwn) return fail(`Ya tenés ${MARKET.maxOwn} órdenes abiertas. Cancelá alguna (side "cancel" con su id).`);
  if (side === "sell" && (inv[item] || 0) < qty) return fail(`No tenés ${qty} ${item}.`);
  if (side === "buy" && (inv[COIN] || 0) < qty * price) return fail(`Para comprar ${qty} ${item} a ${price} necesitás ${qty * price} ${COIN} y tenés ${inv[COIN] || 0}.`);
  // lo que se ofrece queda reservado hasta que se cruce, se cancele o venza
  if (side === "sell") take(inv, item, qty); else take(inv, COIN, qty * price);
  const o = { id: `m${m.next++}`, side, by: agent.id, name: agent.name, item, qty, price, tick: w.tick };
  const done = match(w, agent, o);
  const got = done.reduce((s, d) => s + d.qty, 0);
  const said = got ? `${side === "buy" ? "Compraste" : "Vendiste"} ${got} ${item} (${done.map(d => `${d.qty} a ${d.price}`).join(", ")})${side === "sell" && done.some(d => d.tax) ? `, con ${done.reduce((s, d) => s + d.tax, 0)} de impuesto` : ""}.` : "";
  if (!o.qty) return ok(said);
  m.orders.push(o);
  return ok(`${said ? `${said} ` : ""}Publicaste la orden ${o.id}: ${side === "buy" ? "comprar" : "vender"} ${o.qty} ${item} a ${price} ${COIN} cada uno. Queda reservado hasta que alguien la tome, la canceles o pase un día.`);
}

// Lo que el habitante ve del mercado. Vacío (y no ocupa lugar) hasta que alguien comercia.
export function marketView(w, agent) {
  expireOrders(w);
  const m = book(w);
  if (!m.orders.length && !Object.keys(m.prices).length) return null;
  purse(agent);
  const show = o => ({ id: o.id, side: o.side, item: o.item, qty: o.qty, price: o.price, by: o.name });
  const others = m.orders.filter(o => o.by !== agent.id);
  const sells = others.filter(o => o.side === "sell").sort((p, q) => p.price - q.price);
  const buys = others.filter(o => o.side === "buy").sort((p, q) => q.price - p.price);
  const half = Math.ceil(MARKET.inView / 2);
  const view = {
    prices: Object.fromEntries(Object.entries(m.prices).slice(-8)),
    open: [...sells.slice(0, half), ...buys.slice(0, MARKET.inView - Math.min(half, sells.length))].slice(0, MARKET.inView).map(show),
    mine: m.orders.filter(o => o.by === agent.id).map(o => ({ id: o.id, side: o.side, item: o.item, qty: o.qty, price: o.price, expires_in: MARKET.life - (w.tick - o.tick) })),
  };
  const f = w.fortressOf(agent);
  if (f && ["cabecilla", "intendente"].includes(w.roleOf(agent))) view.treasury = f.treasury || 0;
  return view;
}

// Desgaste: cada vez que junta o excava con una herramienta, se gasta un uso; al final se rompe.
export function wearTool(w, a, tool) {
  const life = TOOL_LIFE[tool];
  if (!life || !a.inventory[tool]) return;
  a.wear ||= {};
  a.wear[tool] = (a.wear[tool] || 0) + 1;
  if (a.wear[tool] === life - 10) w.notify(a, `Tu ${tool} está muy gastado: le quedan unos 10 usos.`);
  if (a.wear[tool] < life) return;
  a.wear[tool] = 0;
  take(a.inventory, tool, 1);
  w.notify(a, `Se te rompió el ${tool} de tanto usarlo.${a.inventory[tool] ? " Seguís con otro que tenías." : " Vas a necesitar otro."}`);
}

// Herramientas gastadas a más de la mitad, para que el habitante lo vea venir.
export function wornTools(a) {
  const out = Object.entries(a.wear || {}).filter(([t, n]) => a.inventory[t] && n >= TOOL_LIFE[t] / 2).map(([t, n]) => [t, `${n}/${TOOL_LIFE[t]}`]);
  return out.length ? Object.fromEntries(out) : null;
}

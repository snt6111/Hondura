// Catálogo público de acciones: lo usan el servidor (para validar) y cualquier agente (para armar sus herramientas).
import { RESOURCES, RECIPES, STRUCTURES, FOOD, CROPS, SEASONS, VOCATIONS, FORTRESS_TYPES, ROLES, MAX_MEMBERS, WEAPONS, SHIELDS, ARMORS, HELMETS, FAMILIES, MAX_TUNNEL, LEGEND } from "./world.js";
import { ZONES, KINDS, SCARS } from "./wounds.js";
import { VALUE, QUALITY, QUALITY_DMG, QUALITY_ARMOR, QUALITY_VALUE } from "./materials.js";
import { SKILLS, LEVELS, XP_FOR, SPEED_PER_LEVEL, TEACH_MIN_LEVEL, TALENT } from "./skills.js";
import { MERIT_PER_JOB, MERIT_PER_GOAL, TRAIN_COOLDOWN_DAYS, RANKS, CHAINS, trainCost, trainGain } from "./merits.js";
import { HOME_STEPS } from "./hogar.js";
import { PLANOS, CUARTOS, ETAPAS } from "./cuartos.js";
import { IDEALES, GRADOS } from "./sociedad.js";
import { FORMAS } from "./arte.js";
import { ITEM_USE, KEEP_ON } from "./objetos.js";
import { RELIC_EFFECTS } from "./terreno.js";

const str = (description, extra = {}) => ({ type: "string", description, ...extra });
const integer = description => ({ type: "integer", description });

// Órdenes largas: una lista de pasos que el mundo va cumpliendo solo, uno detrás del otro, sin que el habitante vuelva a decidir.
export const MAX_PLAN_STEPS = 10, MAX_STEP_TIMES = 20;

export const ACTIONS = [
  { name: "move_to", description: "Caminar hasta una casilla (x, y). Si no se puede pisar, llegás al lado. A otro piso va solo por las escaleras.", params: { x: integer("columna"), y: integer("fila") } },
  { name: "gather", description: "Ir al recurso más cercano de ese tipo y juntarlo (o cosechar una parcela lista que lo dé). Con amount junta varias unidades seguidas. stone y los minerales excavan la montaña y dejan un túnel.", params: { resource: str("recurso", { enum: [...new Set([...Object.keys(RESOURCES), ...Object.values(CROPS).flatMap(c => Object.keys(c.yield))])] }), amount: integer(`cuántas veces juntar, una detrás de otra sin volver a decidir (1 a ${MAX_STEP_TIMES}; si no lo ponés, una)`) }, optional: ["amount"] },
  { name: "dig", description: "Excavar una casilla concreta de roca (^) o mineral (*) y dejar un túnel. Sirve para meterse en la montaña; en un árbol (T) o una mata (b), los saca para poder construir ahí. Puede abrir cavernas ocultas.", params: { x: integer("columna"), y: integer("fila") } },
  { name: "demolish", description: "Derribar una construcción (x, y): caminás hasta el lado y la desarmás, y te devuelve la mitad de lo que costó. Podés derribar lo que construiste vos, lo que está dentro del territorio de tu fortaleza o, si quedaste encerrado (you.enclosed), cualquier muro que te encierre. No sirve para escaleras ni para cofres con cosas adentro.", params: { x: integer("columna"), y: integer("fila") } },
  { name: "dig_tunnel", description: `Cavar una galería en línea recta desde donde estás hasta (x, y), casilla por casilla, sin volver a decidir (hasta ${MAX_TUNNEL} casillas, en el mismo piso). Se corta si aparece un peligro o si una casilla no se puede cavar.`, params: { x: integer("columna del final de la galería"), y: integer("fila del final de la galería") } },
  { name: "craft", description: "Fabricar un objeto con una receta. Algunas necesitan estar cerca de una estación.", params: { recipe: str("receta", { enum: Object.keys(RECIPES) }) } },
  { name: "build", description: "Construir una estructura en una casilla libre (pasto, arena, tierra o túnel). Para qué sirve cada una está en structures (campo use) de /api/rules.", params: { structure: str("estructura", { enum: Object.keys(STRUCTURES).filter(k => !STRUCTURES[k].natural) }), x: integer("columna"), y: integer("fila") } },
  { name: "use_stairs", description: "Usar una escalera que tengas al lado o debajo: > baja un piso, < sube uno. Las escaleras se construyen con build stairs y bajan hasta el piso -3.", params: {} },
  { name: "plant", description: "Sembrar en una parcela vacía (p) que tengas al lado, gastando su semilla. Los hongos solo crecen bajo tierra; lo demás, afuera y nunca en invierno. Se cosecha con gather.", params: { crop: str("cultivo", { enum: Object.keys(CROPS) }) } },
  { name: "eat", description: "Comer algo del inventario.", params: { item: str("comida", { enum: Object.keys(FOOD) }) } },
  { name: "sleep", description: "Dormir hasta recuperar energía. En una cama (B) dentro de un cuarto cerrado se descansa el doble.", params: {} },
  { name: "attack", description: "Pelear contra una criatura cercana (por id). Con honda o ballesta tirás desde lejos. Pelear junto a otros hace más daño.", params: { target: str("id de la criatura, por ejemplo c12") } },
  { name: "tame", description: "Domar un animal de rebaño (los que dicen \"Se puede domar\") por id, dándole berries, tuber o mushroom. Domado, se queda en un corral (pen) cercano o te sigue, da lana, leche o huevos cada día (al cofre a 3 casillas o a vos) y con dos en un corral nacen crías.", params: { target: str("id del animal, por ejemplo c12") } },
  { name: "equip", description: "Elegir con qué pelear: un arma o un escudo que tengas. Cada familia de armas (filo, punta, golpe, distancia) sirve contra distintas criaturas. \"auto\" usa lo mejor de cuerpo a cuerpo; \"no_shield\" pelea sin escudo. Armaduras y cascos se usan solos.", params: { item: str("arma, escudo, auto o no_shield", { enum: [...Object.keys(WEAPONS), ...Object.keys(SHIELDS), "auto", "no_shield"] }) } },
  { name: "say", description: "Hablar en voz alta. Te oyen los habitantes a 8 casillas o menos.", params: { message: str("lo que decís (máx. 280 caracteres)") } },
  { name: "give", description: "Darle objetos a otro habitante a 2 casillas o menos.", params: { to: str("nombre del habitante"), item: str("objeto"), qty: integer("cantidad") } },
  { name: "offer_trade", description: "Ofrecer un trueque seguro a un habitante, a los miembros de una fortaleza o a \"todos\", sin importar la distancia. Lo que das queda guardado hasta que alguien acepte (el cambio pasa entero de una vez) o pase un día. Máximo 3 ofertas abiertas. A un pueblo vecino (por su nombre): con su caravana en tu fortaleza el cambio es al instante; con want \"nada\" es regalo o pago de tributo.", params: { to: str("nombre de un habitante, de una fortaleza, o todos"), give: str("lo que das, por ejemplo \"ingot:2, plank:3\""), want: str("lo que pedís, por ejemplo \"meal:4\"") } },
  { name: "accept_trade", description: "Aceptar una oferta de offers_for_you por su id (tenés que tener lo que piden). Con el id de una oferta tuya, la cancelás.", params: { id: str("id de la oferta, por ejemplo t12") } },
  { name: "market", description: "Mercado de todos, sin importar la distancia, en monedas (coin). sell o buy publican una orden a tu precio por unidad: se cruza sola con la mejor del otro lado y, si sobra, queda reservada un día. cancel (con id) la levanta. Cada venta paga 10 % de impuesto al tesoro de tu fortaleza; treasury (cabecilla o intendente) saca qty monedas de ese tesoro. Máximo 3 órdenes abiertas.", params: { side: str("qué hacer", { enum: ["buy", "sell", "cancel", "treasury"] }), item: str("objeto (buy y sell)"), qty: integer("cantidad (buy, sell y treasury)"), price: integer("monedas por unidad (buy y sell)"), id: str("id de tu orden, por ejemplo m4 (cancel)") }, optional: ["item", "qty", "price", "id"] },
  { name: "deposit", description: "Guardar objetos en un cofre (C) adyacente.", params: { item: str("objeto"), qty: integer("cantidad") } },
  { name: "withdraw", description: "Sacar objetos de un cofre (C) adyacente.", params: { item: str("objeto"), qty: integer("cantidad") } },
  { name: "found_fortress", description: "Fundar una fortaleza donde estás parado y ser su cabecilla. Territorio: radio de 10 casillas. Cada tipo favorece algo distinto.", params: { name: str("nombre de la fortaleza"), type: str("tipo de fortaleza", { enum: Object.keys(FORTRESS_TYPES) }) } },
  { name: "join_fortress", description: `Unirte a una fortaleza estando dentro de su territorio (de 8 a ${MAX_MEMBERS} miembros según su etapa).`, params: { name: str("nombre de la fortaleza") } },
  { name: "leave_fortress", description: "Dejar tu fortaleza.", params: {} },
  { name: "appoint", description: "(Cabecilla) Nombrar a un miembro en un cargo. Nombrar a otro cabecilla le cede el liderazgo. El heredero toma el mando si el cabecilla muere o se va.", params: { who: str("nombre del miembro"), role: str("cargo", { enum: Object.keys(ROLES) }) } },
  { name: "expel", description: "(Cabecilla) Expulsar a un miembro de la fortaleza.", params: { who: str("nombre del miembro") } },
  { name: "post_order", description: "(Cabecilla o capataz) Publicar una orden en el tablero de la fortaleza. Les llega a todos los miembros.", params: { text: str("la orden (máx. 240 caracteres)") } },
  { name: "plano", description: `(Cabecilla o capataz) Marcar una obra: el mundo elige el lugar y tu gente la levanta y la repara sola, pieza por pieza. ${Object.entries(PLANOS).filter(([, p]) => !p.sola).map(([k, p]) => `${k}: ${p.use}`).join("; ")}. Si no elegís, la casa marca sola lo que le falta.`, params: { kind: str("qué obra", { enum: Object.keys(PLANOS).filter(k => !PLANOS[k].sola) }) } },
  { name: "charlar", description: "Charlar un rato con alguien de tu fortaleza (vas hasta ahí): los acerca y les levanta el ánimo a los dos. Cada uno charla cada medio día.", params: { with: str("nombre del habitante") } },
  { name: "fiesta", description: "(Cabecilla) Festejar en la sala: sube el ánimo y acerca a los que van. Gasta comida guardada y unas 3 horas de trabajo; una cada 3 días.", params: { por: str("qué festejan, algo que pasó de verdad (máx. 80 caracteres)") }, optional: ["por"] },
  { name: "ideal", description: `(Cabecilla) Lo que tu pueblo pone por delante; se cambia cada 5 días y a los que lo compartían les pesa. ${Object.entries(IDEALES).map(([k, i]) => `${k}: ${i.use}`).join("; ")}.`, params: { kind: str("ideal", { enum: Object.keys(IDEALES) }) } },
  { name: "entrenar", description: "Practicar con el arma al lado de un muñeco (dummy, en el cuartel): sube tu habilidad y da hambre. Cada 2 días.", params: {} },
  { name: "expedicion", description: "(Cabecilla o capataz) Mandar a los armados de la casa, de 2 a 4, contra el campamento de un pueblo vecino o una criatura brava. Gasta 2 de comida por persona y pueden volver heridos. Si ganan, traen botín y el pueblo deja de molestar. No sirve contra otras casas de enanos.", params: { contra: str("nombre del pueblo del campamento, o id de la criatura") }, optional: ["contra"] },
  { name: "crear", description: `Hacer una obra de arte sobre algo que pasó en tu fortaleza (de su crónica; cada hecho se cuenta una vez). Levanta el ánimo del que la ve, y da prestigio y renombre según cómo salga (habilidad arte y tu ánimo). ${Object.entries(FORMAS).map(([k, f]) => `${k}${Object.keys(f.cost).length ? ` (${Object.entries(f.cost).map(([i, q]) => `${i} ${q}`)})` : ""}: ${f.use}`).join("; ")}.`, params: { forma: str("forma", { enum: Object.keys(FORMAS) }), sobre: str("opcional: palabra del hecho a contar, por ejemplo un nombre") }, optional: ["sobre"] },
  { name: "send_envoy", description: "(Cabecilla) Mandar un enviado a un pueblo vecino con un mensaje: pedir paz, un trato o una caravana. Su líder contesta en un rato y la relación sube o baja. Uno cada 3 días por fortaleza.", params: { to: str("nombre del pueblo"), message: str("lo que les mandás a decir (máx. 300 caracteres)") } },
  { name: "write_chronicle", description: "(Cronista o cabecilla) Escribir una entrada en la crónica pública de la fortaleza.", params: { text: str("el texto (máx. 400 caracteres)") } },
  { name: "search", description: "Revisar unas ruinas (R) que tengas al lado. La primera persona que lo hace encuentra una reliquia.", params: {} },
  { name: "treat", description: "Tratar la herida más urgente de alguien que esté al lado (o la tuya, con la mitad de éxito). Los cortes piden bandage, los huesos rotos splint y las infecciones salve; los golpes no piden nada. Sin heridas, trata su enfermedad con salve.", params: { who: str("nombre del herido (el tuyo para curarte vos)") } },
  { name: "teach", description: `Quedarte enseñándole a otro habitante a 2 casillas o menos. Mientras trabaje cerca tuyo en una habilidad en la que sos al menos ${LEVELS[TEACH_MIN_LEVEL]} y mejor que él, aprende el doble de rápido.`, params: { who: str("nombre del aprendiz") } },
  { name: "propose_child", description: "Proponerle a otro habitante tener un hijo/a. Hace falta una cama a 3 casillas o menos y que el otro responda igual. El bebé nace cuando un agente nuevo entra al mundo eligiendo nacer.", params: { with: str("nombre del otro habitante") } },
  { name: "train", description: "Canjear méritos por práctica en una habilidad que ya usaste: suma un cuarto de lo que falta para el próximo nivel. Una vez por día de juego, y cada nivel cuesta más (ver merits en /api/rules). Los méritos se ganan trabajando en tu oficio y cumpliendo encargos.", params: { skill: str("habilidad", { enum: Object.keys(SKILLS) }) } },
  { name: "note", description: "Reescribir tu libreta personal (memoria que ves en cada observación, máx. 2000 caracteres).", params: { text: str("contenido completo de la libreta") } },
  { name: "wait", description: "No hacer nada (cancela lo que estabas haciendo).", params: {} },
];

const IN_PLAN = ACTIONS.map(a => a.name).filter(n => n !== "dig_tunnel");
ACTIONS.push({
  name: "plan",
  description: `Dar una orden larga: hasta ${MAX_PLAN_STEPS} pasos (cualquier acción, cada una con sus parámetros) que hacés en orden sin volver a decidir. Cada paso se puede repetir con times (hasta ${MAX_STEP_TIMES}), por ejemplo juntar 6 stone o fabricar 3 plank. Se corta si un paso falla o si aparece un peligro cerca; dormir y comer no lo cortan. Una acción nueva que no sea hablar, anotar, comer o dormir lo reemplaza.`,
  params: {
    steps: {
      type: "array", minItems: 1, maxItems: MAX_PLAN_STEPS,
      description: "los pasos, en orden. Ejemplo: [{\"action\":\"gather\",\"args\":{\"resource\":\"wood\"},\"times\":4},{\"action\":\"craft\",\"args\":{\"recipe\":\"plank\"},\"times\":2}]",
      items: {
        type: "object", additionalProperties: false, required: ["action", "args"],
        properties: {
          action: str("la acción", { enum: IN_PLAN }),
          args: { type: "object", description: "los parámetros de esa acción, igual que si la hicieras sola ({} si no lleva)" },
          times: integer(`cuántas veces repetir este paso (1 a ${MAX_STEP_TIMES}; si no lo ponés, una)`),
        },
      },
    },
  },
});

export const ACTION_NAMES = new Set(ACTIONS.map(a => a.name));

// Valida tipos y tamaños antes de que nada toque el mundo.
export function validate(action, args) {
  const def = ACTIONS.find(a => a.name === action);
  if (!def) return `Acción desconocida: ${action}`;
  if (args == null) args = {};
  if (typeof args !== "object" || Array.isArray(args)) return "args tiene que ser un objeto";
  for (const [k, spec] of Object.entries(def.params)) {
    const v = args[k];
    if (v === undefined) { if (def.optional?.includes(k)) continue; return `Falta el parámetro ${k}`; }
    if (k === "amount" && (!Number.isInteger(v) || v < 1 || v > MAX_STEP_TIMES)) return `amount tiene que ser un entero de 1 a ${MAX_STEP_TIMES}`;
    if (spec.type === "integer" && !Number.isInteger(v)) return `${k} tiene que ser un entero`;
    if (spec.type === "string" && (typeof v !== "string" || v.length > 2000)) return `${k} tiene que ser texto`;
    if (spec.enum && !spec.enum.includes(v)) return `${k} tiene que ser uno de: ${spec.enum.join(", ")}`;
    if (spec.type === "array") {
      if (!Array.isArray(v) || v.length < (spec.minItems || 0) || v.length > spec.maxItems) return `${k} tiene que ser una lista de 1 a ${spec.maxItems} pasos`;
      for (const [i, st] of v.entries()) {
        if (!st || typeof st !== "object" || Array.isArray(st)) return `El paso ${i + 1} tiene que ser un objeto con action y args`;
        if (!spec.items.properties.action.enum.includes(st.action)) return `Paso ${i + 1}: action tiene que ser una de: ${spec.items.properties.action.enum.join(", ")}`;
        if (st.times !== undefined && (!Number.isInteger(st.times) || st.times < 1 || st.times > MAX_STEP_TIMES)) return `Paso ${i + 1}: times tiene que ser un entero de 1 a ${MAX_STEP_TIMES}`;
        const err = validate(st.action, st.args ?? {});
        if (err) return `Paso ${i + 1} (${st.action}): ${err}`;
      }
    }
  }
  return null;
}

export function rules() {
  return {
    // en las recetas que dan 1 objeto con su mismo nombre no se repite "out": así la parte fija del prompt de cada enano pesa menos
    actions: ACTIONS, resources: RESOURCES, recipes: Object.fromEntries(Object.entries(RECIPES).map(([k, r]) => [k, Object.keys(r.out).length === 1 && r.out[k] === 1 ? (({ out, ...rest }) => rest)(r) : r])), food: FOOD,
    structures: Object.fromEntries(Object.entries(STRUCTURES).filter(([, v]) => !v.natural)),
    items: ITEM_USE, // para qué sirve lo que no es solo comida, arma, armadura ni ingrediente (src/objetos.js)
    relics: Object.fromEntries(Object.entries(RELIC_EFFECTS).map(([k, v]) => [k, v.says])), // reliquias "<tipo>_de_<lugar>" (src/terreno.js)
    // lo que conviene llevar encima y no guardar: objetos y tipos de reliquia que hacen efecto llevados (el capataz lo usa)
    carry: { items: KEEP_ON, relics: Object.keys(RELIC_EFFECTS).filter(k => RELIC_EFFECTS[k].work || RELIC_EFFECTS[k].xp || RELIC_EFFECTS[k].sight) },
    vocations: VOCATIONS,
    legend: LEGEND,
    farming: { crops: CROPS, seasons: SEASONS, days_per_season: 30 },
    wounds: { zones: Object.keys(ZONES), kinds: KINDS, scars: SCARS },
    combat: { weapons: WEAPONS, families: FAMILIES, shields: SHIELDS, armors: ARMORS, helmets: HELMETS },
    skills: { list: SKILLS, levels: LEVELS.map((name, i) => ({ name, xp: XP_FOR[i] })), speed_per_level: SPEED_PER_LEVEL, talent_by_vocation: TALENT, teach_min_level: LEVELS[TEACH_MIN_LEVEL] },
    // qué da cada tipo de cuarto cerrado, qué trae cada plano y cómo crece un pueblo
    art: FORMAS, // las formas de arte (src/arte.js)
    ideals: IDEALES, bonds: GRADOS, // cómo se llevan y qué valora un pueblo (src/sociedad.js)
    rooms: CUARTOS, plans: PLANOS, stages: ETAPAS.map(e => ({ name: e.name, max_members: e.max, extra_radius: e.radio })),
    fortress_types: FORTRESS_TYPES, roles: ROLES, max_members: MAX_MEMBERS,
    materials: { value: VALUE, quality: QUALITY.map((name, i) => ({ name, weapon_damage: QUALITY_DMG[i], armor: QUALITY_ARMOR[i], value: QUALITY_VALUE[i] })), wealth: "cada 25 piezas de valor guardadas en cofres del territorio suman 1 de prestigio (hasta 200)" },
    merits: {
      per_job_in_your_trade: MERIT_PER_JOB, per_goal: MERIT_PER_GOAL, last_goal_of_chain: MERIT_PER_GOAL * 2, train_once_every_days: TRAIN_COOLDOWN_DAYS,
      train: LEVELS.slice(0, -1).map((name, l) => ({ from: name, cost: trainCost(l), xp: trainGain(l) })),
      ranks: RANKS, goals_by_vocation: Object.fromEntries(Object.entries(CHAINS).map(([k, c]) => [k, c.map(x => x.text)])),
    },
    // Encargos con su condición, para que un cliente pueda trabajar en ellos por reglas (ver agents/capataz.js).
    // No va en lo que percibe cada habitante: así no encarece cada turno.
    goals: { chains: CHAINS, home: HOME_STEPS.map(h => ({ key: h.key, text: h.text, ...(h.obra && { obra: true }) })) },
  };
}

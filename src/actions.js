// Catálogo público de acciones: lo usan el servidor (para validar) y cualquier agente (para armar sus herramientas).
import { RESOURCES, RECIPES, STRUCTURES, FOOD, CROPS, SEASONS, VOCATIONS, FORTRESS_TYPES, ROLES, MAX_MEMBERS, WEAPONS, SHIELDS, ARMORS, HELMETS, FAMILIES } from "./world.js";
import { ZONES, KINDS, SCARS } from "./wounds.js";
import { SKILLS, LEVELS, XP_FOR, SPEED_PER_LEVEL, TEACH_MIN_LEVEL, TALENT } from "./skills.js";
import { MERIT_PER_JOB, MERIT_PER_GOAL, TRAIN_COOLDOWN_DAYS, RANKS, CHAINS, trainCost, trainGain } from "./merits.js";

const str = (description, extra = {}) => ({ type: "string", description, ...extra });
const integer = description => ({ type: "integer", description });

export const ACTIONS = [
  { name: "move_to", description: "Caminar hasta una casilla (x, y). Si no se puede pisar, llegás al lado.", params: { x: integer("columna"), y: integer("fila") } },
  { name: "gather", description: "Ir al recurso más cercano de ese tipo y juntarlo (o cosechar una parcela lista que lo dé). stone y los minerales excavan la montaña y dejan un túnel.", params: { resource: str("recurso", { enum: [...new Set([...Object.keys(RESOURCES), ...Object.values(CROPS).flatMap(c => Object.keys(c.yield))])] }) } },
  { name: "dig", description: "Excavar una casilla concreta de roca (^) o mineral (*) y dejar un túnel. Sirve para meterse en la montaña. Puede abrir cavernas ocultas.", params: { x: integer("columna"), y: integer("fila") } },
  { name: "craft", description: "Fabricar un objeto con una receta. Algunas necesitan estar cerca de una estación.", params: { recipe: str("receta", { enum: Object.keys(RECIPES) }) } },
  { name: "build", description: "Construir una estructura en una casilla libre (pasto, arena, tierra o túnel).", params: { structure: str("estructura", { enum: Object.keys(STRUCTURES).filter(k => !STRUCTURES[k].natural) }), x: integer("columna"), y: integer("fila") } },
  { name: "use_stairs", description: "Usar una escalera que tengas al lado o debajo: > baja un piso, < sube uno. Las escaleras se construyen con build stairs y bajan hasta el piso -3.", params: {} },
  { name: "plant", description: "Sembrar en una parcela vacía (p) que tengas al lado, gastando su semilla. Los hongos solo crecen bajo tierra; lo demás, afuera y nunca en invierno. Se cosecha con gather.", params: { crop: str("cultivo", { enum: Object.keys(CROPS) }) } },
  { name: "eat", description: "Comer algo del inventario.", params: { item: str("comida", { enum: Object.keys(FOOD) }) } },
  { name: "sleep", description: "Dormir hasta recuperar energía. En una cama (B) se descansa el doble.", params: {} },
  { name: "attack", description: "Pelear contra una criatura cercana (por id). Con honda o ballesta tirás desde lejos. Pelear junto a otros hace más daño.", params: { target: str("id de la criatura, por ejemplo c12") } },
  { name: "equip", description: "Elegir con qué pelear: un arma o un escudo que tengas. Cada familia de armas (filo, punta, golpe, distancia) sirve contra distintas criaturas. \"auto\" usa lo mejor de cuerpo a cuerpo; \"no_shield\" pelea sin escudo. Armaduras y cascos se usan solos.", params: { item: str("arma, escudo, auto o no_shield", { enum: [...Object.keys(WEAPONS), ...Object.keys(SHIELDS), "auto", "no_shield"] }) } },
  { name: "say", description: "Hablar en voz alta. Te oyen los habitantes a 8 casillas o menos.", params: { message: str("lo que decís (máx. 280 caracteres)") } },
  { name: "give", description: "Darle objetos a otro habitante a 2 casillas o menos.", params: { to: str("nombre del habitante"), item: str("objeto"), qty: integer("cantidad") } },
  { name: "offer_trade", description: "Ofrecer un trueque seguro a un habitante, a los miembros de una fortaleza o a \"todos\", sin importar la distancia. Lo que das queda guardado hasta que alguien acepte (el cambio pasa entero de una vez) o pase un día. Máximo 3 ofertas abiertas.", params: { to: str("nombre de un habitante, de una fortaleza, o todos"), give: str("lo que das, por ejemplo \"ingot:2, plank:3\""), want: str("lo que pedís, por ejemplo \"meal:4\"") } },
  { name: "accept_trade", description: "Aceptar una oferta de offers_for_you por su id (tenés que tener lo que piden). Con el id de una oferta tuya, la cancelás.", params: { id: str("id de la oferta, por ejemplo t12") } },
  { name: "deposit", description: "Guardar objetos en un cofre (C) adyacente.", params: { item: str("objeto"), qty: integer("cantidad") } },
  { name: "withdraw", description: "Sacar objetos de un cofre (C) adyacente.", params: { item: str("objeto"), qty: integer("cantidad") } },
  { name: "found_fortress", description: "Fundar una fortaleza donde estás parado y ser su cabecilla. Territorio: radio de 10 casillas. Cada tipo favorece algo distinto.", params: { name: str("nombre de la fortaleza"), type: str("tipo de fortaleza", { enum: Object.keys(FORTRESS_TYPES) }) } },
  { name: "join_fortress", description: `Unirte a una fortaleza estando dentro de su territorio (máximo ${MAX_MEMBERS} miembros).`, params: { name: str("nombre de la fortaleza") } },
  { name: "leave_fortress", description: "Dejar tu fortaleza.", params: {} },
  { name: "appoint", description: "(Cabecilla) Nombrar a un miembro en un cargo. Nombrar a otro cabecilla le cede el liderazgo.", params: { who: str("nombre del miembro"), role: str("cargo", { enum: Object.keys(ROLES) }) } },
  { name: "expel", description: "(Cabecilla) Expulsar a un miembro de la fortaleza.", params: { who: str("nombre del miembro") } },
  { name: "post_order", description: "(Cabecilla o capataz) Publicar una orden en el tablero de la fortaleza. Les llega a todos los miembros.", params: { text: str("la orden (máx. 240 caracteres)") } },
  { name: "write_chronicle", description: "(Cronista o cabecilla) Escribir una entrada en la crónica pública de la fortaleza.", params: { text: str("el texto (máx. 400 caracteres)") } },
  { name: "search", description: "Revisar unas ruinas (R) que tengas al lado. La primera persona que lo hace encuentra una reliquia.", params: {} },
  { name: "treat", description: "Tratar la herida más urgente de alguien que esté al lado (o la tuya, con la mitad de éxito). Los cortes piden bandage, los huesos rotos splint y las infecciones salve; los golpes no piden nada.", params: { who: str("nombre del herido (el tuyo para curarte vos)") } },
  { name: "teach", description: `Quedarte enseñándole a otro habitante a 2 casillas o menos. Mientras trabaje cerca tuyo en una habilidad en la que sos al menos ${LEVELS[TEACH_MIN_LEVEL]} y mejor que él, aprende el doble de rápido.`, params: { who: str("nombre del aprendiz") } },
  { name: "propose_child", description: "Proponerle a otro habitante tener un hijo/a. Hace falta una cama a 3 casillas o menos y que el otro responda igual. El bebé nace cuando un agente nuevo entra al mundo eligiendo nacer.", params: { with: str("nombre del otro habitante") } },
  { name: "train", description: "Canjear méritos por práctica en una habilidad que ya usaste: suma un cuarto de lo que falta para el próximo nivel. Una vez por día de juego, y cada nivel cuesta más (ver merits en /api/rules). Los méritos se ganan trabajando en tu oficio y cumpliendo encargos.", params: { skill: str("habilidad", { enum: Object.keys(SKILLS) }) } },
  { name: "note", description: "Reescribir tu libreta personal (memoria que ves en cada observación, máx. 2000 caracteres).", params: { text: str("contenido completo de la libreta") } },
  { name: "wait", description: "No hacer nada (cancela lo que estabas haciendo).", params: {} },
];

export const ACTION_NAMES = new Set(ACTIONS.map(a => a.name));

// Valida tipos y tamaños antes de que nada toque el mundo.
export function validate(action, args) {
  const def = ACTIONS.find(a => a.name === action);
  if (!def) return `Acción desconocida: ${action}`;
  if (args == null) args = {};
  if (typeof args !== "object" || Array.isArray(args)) return "args tiene que ser un objeto";
  for (const [k, spec] of Object.entries(def.params)) {
    const v = args[k];
    if (v === undefined) return `Falta el parámetro ${k}`;
    if (spec.type === "integer" && !Number.isInteger(v)) return `${k} tiene que ser un entero`;
    if (spec.type === "string" && (typeof v !== "string" || v.length > 2000)) return `${k} tiene que ser texto`;
    if (spec.enum && !spec.enum.includes(v)) return `${k} tiene que ser uno de: ${spec.enum.join(", ")}`;
  }
  return null;
}

export function rules() {
  return {
    actions: ACTIONS, resources: RESOURCES, recipes: RECIPES, food: FOOD,
    structures: Object.fromEntries(Object.entries(STRUCTURES).filter(([, v]) => !v.natural)),
    vocations: VOCATIONS,
    farming: { crops: CROPS, seasons: SEASONS, days_per_season: 30 },
    wounds: { zones: Object.keys(ZONES), kinds: KINDS, scars: SCARS },
    combat: { weapons: WEAPONS, families: FAMILIES, shields: SHIELDS, armors: ARMORS, helmets: HELMETS },
    skills: { list: SKILLS, levels: LEVELS.map((name, i) => ({ name, xp: XP_FOR[i] })), speed_per_level: SPEED_PER_LEVEL, talent_by_vocation: TALENT, teach_min_level: LEVELS[TEACH_MIN_LEVEL] },
    fortress_types: FORTRESS_TYPES, roles: ROLES, max_members: MAX_MEMBERS,
    merits: {
      per_job_in_your_trade: MERIT_PER_JOB, per_goal: MERIT_PER_GOAL, last_goal_of_chain: MERIT_PER_GOAL * 2, train_once_every_days: TRAIN_COOLDOWN_DAYS,
      train: LEVELS.slice(0, -1).map((name, l) => ({ from: name, cost: trainCost(l), xp: trainGain(l) })),
      ranks: RANKS, goals_by_vocation: Object.fromEntries(Object.entries(CHAINS).map(([k, c]) => [k, c.map(x => x.text)])),
    },
  };
}

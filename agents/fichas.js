// Fichas del manual: consejos cortos que el enano lee solo cuando su situación los pide (peligro, heridas, invierno…).
// La idea viene de los manuales por situación (AutoManual, 2024) y de las guías de Anthropic sobre contexto:
// darle al modelo lo que necesita justo cuando lo necesita, en vez de todo junto en la guía larga.
// No son una herramienta: no gastan decisiones. Van en el mensaje de cada turno (no en la parte fija),
// como mucho MAX_FICHAS, las más urgentes primero, con pocas palabras para no agrandar lo que lee.
export const MAX_FICHAS = 2;

const hasFood = (o, food = {}) => Object.keys(food).some(k => (o.you?.inventory?.[k] || 0) > 0 && food[k] >= 15);
const surface = o => /superficie/.test(o.you?.level || "superficie");
const winterSoon = o => { const s = o.time?.season; return s?.name === "invierno" || (s?.name === "otoño" && (s.days_left ?? 99) <= 10); };

// En orden de urgencia: la primera que aplica va primero.
export const FICHAS = [
  { id: "encierro", when: o => !!o.you?.enclosed,
    text: "Quedaste encerrado: derribá con demolish uno de los muros que dice you.enclosed. Bajo tierra también podés cavar (dig)." },
  { id: "peligro", when: o => !!o.danger,
    text: "Criatura brava cerca: si estás herido o sin arma de verdad, andá al refugio (danger.refuge). Para pelear, mejor de a varios y con un arma que le sirva (weapons de la criatura)." },
  { id: "sin_heredero", when: (o, ctx) => !!ctx.reino && !ctx.reino.heredero && (ctx.reino.seguidores || []).some(s => s.alive !== false && !s.disperso),
    text: "No tenés heredero: si morís ahora, tu estirpe termina y tu pueblo se dispersa. Nombrá uno con la herramienta heredero (uno prudente aguanta más) y dejalo trabajar cerca de casa." },
  { id: "reino_sin_casa", when: (o, ctx) => !!ctx.reino && o.my_fortress?.your_role !== "cabecilla",
    text: "Tu pueblo vive donde vive su rey: sin una fortaleza que encabeces, tus seguidores te siguen a la intemperie. Fundá la tuya (found_fortress) en un lugar resguardado y se unen solos; después marcan y levantan las obras (dormitorio, depósito, sala, muralla)." },
  { id: "heridas", when: o => (o.you?.wounds || []).length > 0,
    text: "Estás herido: treat con bandage para cortes (venda de lino: 2 fiber, sin taller), splint para fracturas y salve para infecciones. Te sale mejor si te trata otro, y dormir en cama cura el doble. La casa guarda vendas en el cofre." },
  { id: "pueblo_crece", when: (o, ctx) => !!ctx.reino && o.my_fortress?.your_role === "cabecilla" && /Falta: /.test(o.my_fortress?.newcomers || ""),
    text: "Tu pueblo crece solo si hay una cama libre en un cuarto cerrado (plano dormitorio), comida guardada en el cofre (el recién llegado se la come) y lugar en tu etapa (my_fortress.stage dice qué falta para la próxima)." },
  { id: "bajo_tierra", when: o => !!o.my_fortress?.territory?.below && !["ore", "copper_ore", "ingot"].some(k => o.my_fortress.inventory?.[k] > 0),
    text: "Tu escalera llega a la roca y no hay metales guardados: marcá plano galeria, o mandá un minero a una veta de territory.below con lugar. Abajo, si hay una brava, que vaya un guardia." },
  { id: "sociedad", when: o => /descontentos|ideal: ninguno|fiesta: se puede/.test(o.my_fortress?.society || ""),
    text: "Mirá my_fortress.society: con descontentos, no cumplen lo que mandás; los levanta una fiesta, un ideal que compartan (acción ideal), charlar con vos y enterrar a los caídos. Si se puede festejar y hay un motivo, usá fiesta." },
  { id: "enfermo", when: o => !!o.you?.sick,
    text: "Estás enfermo y trabajás más lento: dormí en una cama o pedí que te traten con salve. La gripe se contagia al que esté al lado." },
  { id: "comida", when: (o, ctx) => (o.you?.hunger || 0) >= 40 && !hasFood(o, ctx.food),
    text: "No tenés comida encima: bayas (b) y hongos (h) se comen directo, el cofre de tu fortaleza puede tener, y una parcela sembrada asegura comida más adelante." },
  { id: "invierno", when: o => winterSoon(o),
    text: "Invierno (o falta poco): afuera no crece nada y sin warm_clothes da más hambre. Guardá reservas en el cofre, sembrá hongos bajo tierra y tené un fogón cerca." },
  { id: "frio", when: o => /^frío/.test(o.you?.temperature || ""),
    text: "Tenés frío: acercate a un fogón, forja, horno o fundición (calientan a 3 casillas), abrigate o bajá a un túnel, que siempre está templado." },
  { id: "noche", when: o => !!o.time?.night && surface(o) && !o.you?.fortress,
    text: "Es de noche y aparecen más criaturas: antes de dormir, buscá un lugar cerrado con puerta o metete en un túnel." },
];

// Las fichas que aplican ahora (como mucho max). ctx.food: la tabla de comida de /api/rules.
export function fichasFor(o, ctx = {}, max = MAX_FICHAS) {
  return FICHAS.filter(f => { try { return f.when(o, ctx); } catch { return false; } }).slice(0, max);
}

// El texto que se suma al mensaje del turno (vacío si no aplica ninguna).
export function fichasText(list) {
  return list.length ? `Fichas del manual para tu situación:\n${list.map(f => `- ${f.text}`).join("\n")}\n\n` : "";
}

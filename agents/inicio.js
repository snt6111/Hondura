// Arranque de la app de los enanos: la colonia y, si hay NARRATOR_TOKEN, la IA del mundo (agents/mundo.js),
// cada una con su propio tope diario.
import { main as mundo } from "./mundo.js";
mundo().catch(e => console.error(`[mundo] se detuvo: ${e.message}`));
await import("./colonia.js");

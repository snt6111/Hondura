// El cupo de habitantes nuevos se cuenta por red: una dirección IPv4, o un bloque /64 en IPv6
// (los primeros 4 grupos, que es lo que un proveedor le da a una sola casa o máquina).
export function bloqueDeRed(ip) {
  const s = String(ip || "").trim().toLowerCase().replace(/^\[|\]$/g, "").replace(/%.*$/, "");
  const v4 = /^(?:::ffff:)?(\d{1,3}(?:\.\d{1,3}){3})$/.exec(s);
  if (v4) return v4[1];
  if (!s.includes(":")) return s;
  const [head, tail = ""] = s.split("::");
  const h = head ? head.split(":") : [], t = tail ? tail.split(":") : [];
  const full = s.includes("::") ? [...h, ...Array(Math.max(0, 8 - h.length - t.length)).fill("0"), ...t] : h;
  return full.slice(0, 4).map(g => (g || "0").replace(/^0+(?=.)/, "")).join(":") + "::/64";
}

// clasif.js — Lógica pura de la clasificación "Campeonato Dormitorios".
// Cuenta solo la mejor tarjeta neta de cada jugador entre todas las fechas.
// Desempate (medal play, "count back" de las Reglas de Golf), sobre esa mejor vuelta:
// últimos 9 hoyos, últimos 6, últimos 3 y hoyo 18, en neto con ½, ⅓, ⅙ y 1/18 del hándicap.
// Si la vuelta no está cargada hoyo por hoyo, o siguen iguales, decide el sorteo del admin.

export const CB_LABELS = ["últimos 9", "últimos 6", "últimos 3", "hoyo 18"];

export function cardsOf(p, fechas) {
  return fechas
    .map(f => p.cards?.[f.id])
    .filter(v => typeof v === "number")
    .sort((a, b) => a - b);
}

// Count back de una tarjeta completa de 18 hoyos. Devuelve 4 valores en dieciochavos
// de golpe (así no hay decimales): [últimos 9, últimos 6, últimos 3, hoyo 18]. Menor es mejor.
export function countback(card, hcp, holes) {
  if (typeof hcp !== "number" || !card) return null;
  const g = n => card["h" + n];
  for (let n = 1; n <= holes.length; n++) if (typeof g(n) !== "number") return null;
  const sum = (from, to) => { let t = 0; for (let n = from; n <= to; n++) t += g(n); return t; };
  const out = [18 * sum(10, 18) - 9 * hcp, 18 * sum(13, 18) - 6 * hcp, 18 * sum(16, 18) - 3 * hcp, 18 * g(18) - hcp];
  // Detalle para mostrar la cuenta: gross de cada tramo y lo que se resta del hándicap.
  out.det = { gross: [sum(10, 18), sum(13, 18), sum(16, 18), g(18)], minus: [hcp / 2, hcp / 3, hcp / 6, hcp / 18] };
  return out;
}

// Count back de la mejor vuelta (si hay más de una con el mismo neto, la que mejor desempata).
function bestCb(p, fechas) {
  const best = cardsOf(p, fechas)[0];
  if (best === undefined) return null;
  const cands = fechas.filter(f => p.cards?.[f.id] === best).map(f => p.cb?.[f.id]).filter(Boolean);
  if (!cands.length) return null;
  return cands.sort(cmpCb)[0];
}
const cmpCb = (x, y) => { for (let i = 0; i < 4; i++) if (x[i] !== y[i]) return x[i] - y[i]; return 0; };
const levelCb = (x, y) => { for (let i = 0; i < 4; i++) if (x[i] !== y[i]) return i; return -1; };

// Ranking: primero la mejor tarjeta. Entre los que empatan en neto:
// - si todos tienen esa vuelta hoyo por hoyo, se ordenan por count back;
// - si a alguno le falta, no se puede desempatar a todos por igual: el grupo entero va a sorteo.
// Lo que siga igual después del count back también va a sorteo (orden que carga el admin).
export function ranking(players, fechas) {
  const info = players.map(p => ({ p, cards: cardsOf(p, fechas), cb: bestCb(p, fechas) }));
  info.forEach(x => { x.best = x.cards[0] ?? Infinity; });
  const groupAllCb = best => info.filter(x => x.best === best).every(x => x.cb);
  info.forEach(x => { x.useCb = x.best !== Infinity && groupAllCb(x.best); });
  const so = x => x.p.sorteo ?? Infinity;
  const cmp = (a, b) => {
    if (a.best !== b.best) return a.best - b.best;
    if (a.best === Infinity) return a.p.name.localeCompare(b.p.name);
    if (a.useCb) { const c = cmpCb(a.cb, b.cb); if (c) return c; }
    return so(a) - so(b) || a.p.name.localeCompare(b.p.name);
  };
  const sorted = [...info].sort(cmp);
  const leader = sorted.length && sorted[0].best !== Infinity ? sorted[0].best : undefined;
  // Empatados de verdad: mismo neto y (sin count back posible, o count back idéntico).
  const tiedSet = x => sorted.filter(y => y !== x && y.best === x.best && x.best !== Infinity && (!x.useCb || cmpCb(x.cb, y.cb) === 0));
  return sorted.map((x, i) => {
    const tied = tiedSet(x);
    const resolved = tied.length > 0 && [x, ...tied].every(y => y.p.sorteo != null);
    // Tramo que lo separó de los empatados en neto: el más avanzado contra cualquiera de ellos
    // (así todos los del grupo muestran la cuenta del mismo tramo cuando se definió ahí).
    let tb = null, tbText = null;
    if (x.useCb) {
      const others = sorted.filter(y => y !== x && y.best === x.best && cmpCb(x.cb, y.cb) !== 0);
      if (others.length) {
        const lv = Math.max(...others.map(y => levelCb(x.cb, y.cb)));
        tb = CB_LABELS[lv];
        const d = x.cb.det, f = n => (Math.round(n * 100) / 100).toString().replace(".", ",");
        tbText = `${CB_LABELS[lv]}: ${d.gross[lv]} − ${f(d.minus[lv])} = ${f(d.gross[lv] - d.minus[lv])}`;
      }
    }
    return {
      ...x.p, pos: i + 1, sortedCards: x.cards, best: x.cards[0],
      behind: x.cards.length && leader !== undefined ? x.cards[0] - leader : null,
      tie: tied.length > 0 && !resolved, tieResolved: resolved, tb, tbText, holeByHole: !!x.cb,
      noCbInGroup: x.best !== Infinity && !x.useCb && sorted.some(y => y !== x && y.best === x.best)
    };
  });
}

// Datos iniciales: los 12 jugadores y la fecha del 19/09 ya jugada.
export function seedClasif() {
  const r = [
    ["Ramiro", 69], ["Esteban", 73], ["Danilo", 75], ["Álvaro Luna", 76],
    ["Fede Bruno", 79], ["Diego Luna", 79], ["Diego Lorenzo", 79], ["Ale Vercelli", 79],
    ["Álvaro Pezzutti", 82], ["Facu Prono", null], ["Gerva", null], ["Rata", null]
  ];
  return {
    title: "Campeonato Dormitorios",
    sede: "Club de Campo Mendoza",
    fechas: [
      { id: "f1", label: "19/09" },
      { id: "f2", label: "31/10" },
      { id: "f3", label: "14/11" }
    ],
    players: r.map(([name, s], i) => ({ id: "c" + i, name, cards: s == null ? {} : { f1: s } }))
  };
}

// ---------- Carga hoyo por hoyo ----------
// Tarjeta del Club de Campo Mendoza (par y hándicap de cada hoyo confirmados
// por el usuario el 31/10/2026; el admin la puede corregir en la página).
export const DEFAULT_HOLES = [
  [4,11],[4,3],[5,9],[3,17],[4,15],[4,5],[5,7],[3,13],[4,1],
  [4,16],[3,14],[4,2],[5,8],[4,12],[4,4],[3,18],[4,10],[5,6]
].map(([par, si]) => ({ par, si }));

// Golpes que recibe en un hoyo un jugador de hándicap `h` (negativo = plus: devuelve).
export function strokesOn(h, si) {
  if (h >= 0) return Math.floor(h / 18) + (si <= h % 18 ? 1 : 0);
  const g = -h;
  return -(Math.floor(g / 18) + (si > 18 - (g % 18) ? 1 : 0));
}

// Resumen de una tarjeta en vivo: { thru, gross, netToPar, net18 }.
// card = { h1: 5, h2: 4, ... }; hcp puede faltar (entonces no hay neto).
export function liveSummary(card, hcp, holes) {
  let thru = 0, gross = 0, net = 0;
  holes.forEach((h, i) => {
    const v = card?.["h" + (i + 1)];
    if (typeof v !== "number") return;
    thru++; gross += v;
    net += v - h.par - (typeof hcp === "number" ? strokesOn(hcp, h.si) : 0);
  });
  const hasHcp = typeof hcp === "number";
  return {
    thru, gross,
    netToPar: hasHcp ? net : null,
    grossToPar: holes.reduce((a, h, i) => typeof card?.["h" + (i + 1)] === "number" ? a + card["h" + (i + 1)] - h.par : a, 0),
    net18: thru === 18 && hasHcp ? gross - hcp : null
  };
}

// ---------- Index → hándicap de cancha ----------
// Tee azul caballeros, Club de Campo Mendoza (cartel del club): rating 71,6 · slope 128 · par 72.
export const DEFAULT_COURSE = { cr: 71.6, slope: 128 };
// Hándicap de cancha (WHS) = Index × Slope / 113 + (Rating − Par), redondeado.
// Index plus se guarda negativo (+1,5 → -1.5) y devuelve hándicap negativo (plus).
export function courseHcp(index, course, par) {
  const v = Math.round(index * course.slope / 113 + (course.cr - par));
  return v === 0 ? 0 : v; // evita "-0"
}
// "11,7" → 11.7 · "+1,5" → -1.5 (plus) · vacío → null
export function parseIndex(txt) {
  const s = String(txt).trim().replace(",", ".");
  if (s === "") return null;
  const n = parseFloat(s.replace(/^\+/, ""));
  if (isNaN(n) || n < 0 || n > 54) return undefined;
  return s.startsWith("+") ? -n : n;
}
export const fmtIndex = n => n == null ? "" : (n < 0 ? "+" + String(-n) : String(n)).replace(".", ",");
export const fmtHcp = n => n == null ? "?" : n < 0 ? "+" + -n : String(n);
// Para comparar nombres de una lista pegada ("alvaro luna" = "Álvaro Luna", "gervasio" = "Gerva").
export const norm = s => String(s).normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().trim().replace(/\s+/g, " ");

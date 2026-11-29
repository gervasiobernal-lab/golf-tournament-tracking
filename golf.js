// golf.js — Datos de canchas y cálculo de hándicap / match play.
// No depende de Firebase ni del navegador: es lógica pura, fácil de probar.

// Par y stroke index por nueve (fuente: Golfify).
// El stroke index de 18 hoyos y el rating/slope de cada combinación
// se confirman con la tarjeta oficial y se cargan en Configuración.
export const COURSES = {
  rocas: {
    name: "Rocas de Santo Domingo", short: "Rocas",
    nines: {
      roja:   { name: "Roja",   par: [4,4,5,4,4,3,5,3,4], si: [7,5,3,6,1,9,4,8,2] },
      azul:   { name: "Azul",   par: [4,5,4,3,4,5,4,3,4], si: [2,4,9,7,6,3,1,8,5] },
      blanca: { name: "Blanca", par: [4,4,3,5,4,4,4,3,5], si: [2,7,8,5,1,6,3,9,4] }
    }
  },
  brisas: {
    name: "Las Brisas de Santo Domingo", short: "Brisas",
    nines: {
      norte: { name: "Norte", par: [4,4,4,3,5,4,3,5,4], si: [1,2,3,4,5,6,7,8,9] },
      sur:   { name: "Sur",   par: [4,4,4,3,5,4,3,5,4], si: [1,2,3,4,5,6,7,8,9] },
      este:  { name: "Este",  par: [5,3,4,4,5,4,3,4,4], si: [1,2,3,4,5,6,7,8,9] }
    }
  }
};

export const FORMATS = {
  fourball:  { name: "Four-ball", size: 2, team: false, defPct: 90,
    desc: "Mejor bola. Cada uno juega su pelota; cuenta el mejor neto de la pareja. 90% del hándicap, referido al más bajo de los cuatro." },
  foursome:  { name: "Foursome",  size: 2, team: true,
    desc: "Golpe alternado con una sola pelota. 50% de la suma de la pareja; recibe golpes la diferencia." },
  greensome: { name: "Greensome", size: 2, team: true,
    desc: "Salen los dos, eligen la mejor y alternan. 60% del más bajo + 40% del más alto." },
  scramble:  { name: "Scramble",  size: 2, team: true,
    desc: "Tiran los dos siempre y eligen el mejor golpe. 35% del más bajo + 15% del más alto." },
  // (la clave "fourballmedal" se mantiene por compatibilidad; son matches individuales)
  fourballmedal: { name: "Four-ball + individuales", size: 2, team: false, defPct: 90, duels: true,
    desc: "Match four-ball entre parejas (1 punto, 90% del hándicap) y, en la misma vuelta, cuatro matches individuales: cada jugador contra los dos rivales (100% de la diferencia de hándicaps, como en singles)." },
  singles:   { name: "Singles",   size: 1, team: false, defPct: 100,
    desc: "Uno contra uno. 100% de la diferencia de hándicaps." }
};

// Tarjeta de 18 hoyos de una sesión. Si el admin cargó la tarjeta oficial
// (session.holes), se usa esa; si no, se arma con los dos nueves
// (SI impar en la ida y par en la vuelta: provisorio).
export function holeList(se) {
  if (Array.isArray(se.holes) && se.holes.length === 18) {
    return se.holes.map((h, i) => ({ n: i + 1, par: +h.par, si: +h.si }));
  }
  const c = COURSES[se.course], n1 = c.nines[se.nines[0]], n2 = c.nines[se.nines[1]], out = [];
  for (let i = 0; i < 9; i++) out.push({ n: i + 1,  par: n1.par[i], si: n1.si[i] * 2 - 1 });
  for (let i = 0; i < 9; i++) out.push({ n: i + 10, par: n2.par[i], si: n2.si[i] * 2 });
  return out;
}

export const parTotal = se => holeList(se).reduce((a, h) => a + h.par, 0);

// Hándicap de cancha (WHS): Índice × Slope/113 + (Course Rating − Par)
export function courseHcp(index, se) {
  return Math.round(index * se.slope / 113 + (se.cr - parTotal(se)));
}

// "Unidades" que compiten en un partido: jugadores (four-ball, singles)
// o parejas con una sola pelota (foursome, greensome, scramble).
export function units(cfg, m) {
  const se = cfg.sessions.find(x => x.id === m.session), f = FORMATS[se.format];
  const ch = id => courseHcp(cfg.players.find(p => p.id === id).index, se);
  const us = [];
  if (!f.team) {
    const pct = se.pct ?? f.defPct;
    m.a.forEach(id => us.push({ key: id, side: "A", pids: [id], hcp: Math.round(ch(id) * pct / 100) }));
    m.b.forEach(id => us.push({ key: id, side: "B", pids: [id], hcp: Math.round(ch(id) * pct / 100) }));
  } else {
    [["A", m.a], ["B", m.b]].forEach(([side, ids]) => {
      const c = ids.map(ch).sort((x, y) => x - y), lo = c[0], hi = c[1];
      const h = se.format === "foursome" ? (lo + hi) * 0.5
              : se.format === "greensome" ? lo * 0.6 + hi * 0.4
              : lo * 0.35 + hi * 0.15;
      us.push({ key: side, side, pids: ids, hcp: Math.round(h) });
    });
  }
  const min = Math.min(...us.map(u => u.hcp));
  us.forEach(u => u.strokes = u.hcp - min); // juegan referidos al más bajo
  return us;
}

// Golpes que recibe en un hoyo quien recibe `st` golpes en total.
export const strokesOn = (st, si) => Math.floor(st / 18) + (si <= st % 18 ? 1 : 0);

// Resultado de un hoyo: "A", "B", "H" (empate) o null (falta cargar).
// Un valor "X" significa que el jugador levantó la pelota.
export function holeResult(sc, us, hole) {
  if (!sc) return null;
  for (const u of us) if (sc[u.key] === undefined) return null;
  const best = side => {
    const nets = us.filter(u => u.side === side && sc[u.key] !== "X")
                   .map(u => sc[u.key] - strokesOn(u.strokes, hole.si));
    return nets.length ? Math.min(...nets) : Infinity;
  };
  const a = best("A"), b = best("B");
  return a < b ? "A" : b < a ? "B" : "H";
}

// Estado del partido a partir de los resultados hoyo a hoyo, en orden.
export function matchState(cfg, m, scores) {
  const se = cfg.sessions.find(x => x.id === m.session), holes = holeList(se), us = units(cfg, m);
  const res = holes.map(h => holeResult(scores?.["h" + h.n], us, h));
  let diff = 0, played = 0;
  for (const r of res) {
    if (r === null) break;
    played++;
    if (r === "A") diff++;
    if (r === "B") diff--;
    if (Math.abs(diff) > 18 - played) break;
  }
  const left = 18 - played, closed = played === 18 || Math.abs(diff) > left;
  const lead = diff > 0 ? "A" : diff < 0 ? "B" : null;
  let text;
  if (played === 0) text = "Sin empezar";
  else if (closed) text = diff === 0 ? "Empate" : (left > 0 ? `${Math.abs(diff)}&${left}` : `${Math.abs(diff)} UP`);
  else text = diff === 0 ? "AS" : `${Math.abs(diff)} UP`;
  const outcome = diff > 0 ? [1, 0] : diff < 0 ? [0, 1] : [0.5, 0.5];
  const pts = closed ? [...outcome] : [0, 0], proj = played === 0 ? [0, 0] : [...outcome];
  const duels = FORMATS[se.format].duels ? singleDuels(cfg, m, scores, se, holes) : [];
  duels.forEach(d => { pts[0] += d.pts[0]; pts[1] += d.pts[1]; proj[0] += d.proj[0]; proj[1] += d.proj[1]; });
  return {
    diff, played, text, lead, res, us, holes, duels,
    matchClosed: closed, mainPts: closed ? [...outcome] : [0, 0],
    closed: closed && duels.every(d => d.closed),   // terminado del todo (four-ball e individuales)
    pts, proj
  };
}

// Matches individuales dentro de un four-ball: cada jugador contra cada rival, hoyo por hoyo.
// Cada uno vale se.duelPts (½ por defecto).
// Hándicap como en singles: el % (100) de la diferencia, referido al más bajo de los dos.
// "X" (levantó) pierde el hoyo; si los dos levantan, empatan.
export function singleDuels(cfg, m, scores, se, holes) {
  const pct = se.duelPct ?? 100, val = se.duelPts ?? 0.5;
  const ch = id => courseHcp(cfg.players.find(x => x.id === id).index, se);
  const pairs = m.a.flatMap(ida => m.b.map(idb => [ida, idb]));
  return pairs.map(([ida, idb]) => {
    const ha = Math.round(ch(ida) * pct / 100), hb = Math.round(ch(idb) * pct / 100), lo = Math.min(ha, hb);
    const sa = ha - lo, sb = hb - lo;   // golpes que recibe cada uno en este duelo
    let diff = 0, played = 0;
    for (const h of holes) {
      const va = scores?.["h" + h.n]?.[ida], vb = scores?.["h" + h.n]?.[idb];
      if (va === undefined || vb === undefined) break;
      played++;
      const na = va === "X" ? Infinity : va - strokesOn(sa, h.si);
      const nb = vb === "X" ? Infinity : vb - strokesOn(sb, h.si);
      if (na < nb) diff++; else if (nb < na) diff--;
      if (Math.abs(diff) > 18 - played) break;
    }
    const left = 18 - played, closed = played === 18 || Math.abs(diff) > left;
    let text;
    if (played === 0) text = "–";
    else if (closed) text = diff === 0 ? "Empate" : (left > 0 ? `${Math.abs(diff)}&${left}` : `${Math.abs(diff)} UP`);
    else text = diff === 0 ? "AS" : `${Math.abs(diff)} UP`;
    const out = diff > 0 ? [val, 0] : diff < 0 ? [0, val] : [val / 2, val / 2];
    return { a: ida, b: idb, sa, sb, diff, played, closed, text, val,
      lead: diff > 0 ? "A" : diff < 0 ? "B" : null,
      pts: closed ? [...out] : [0, 0], proj: played === 0 ? [0, 0] : [...out] };
  });
}

// Puntos que reparte un partido (four-ball + individuales reparte 3).
export const pointsOf = (cfg, m) => {
  const se = cfg.sessions.find(x => x.id === m.session);
  return 1 + (FORMATS[se.format].duels ? m.a.length * m.b.length * (se.duelPts ?? 0.5) : 0);
};
export const totalPoints = cfg => cfg.matches.reduce((a, m) => a + pointsOf(cfg, m), 0);

export function totals(cfg, allScores) {
  let a = 0, b = 0, pa = 0, pb = 0;
  cfg.matches.forEach(m => {
    const st = matchState(cfg, m, allScores[m.id]);
    a += st.pts[0]; b += st.pts[1]; pa += st.proj[0]; pb += st.proj[1];
  });
  return { a, b, pa, pb };
}

// Partidos por defecto de una sesión (parejas 1-6, 2-5, 3-4 o singles 1 a 1).
export function defaultMatches(cfg, se) {
  const A = cfg.players.filter(p => p.team === "A").map(p => p.id);
  const B = cfg.players.filter(p => p.team === "B").map(p => p.id);
  const pin = () => String(Math.floor(1000 + Math.random() * 9000));
  if (FORMATS[se.format].size === 1)
    return A.map((_, i) => ({ id: `${se.id}m${i}`, session: se.id, a: [A[i]], b: [B[i]], pin: pin() }));
  return [[0, 5], [1, 4], [2, 3]].map((pr, i) => ({
    id: `${se.id}m${i}`, session: se.id, a: [A[pr[0]], A[pr[1]]], b: [B[pr[0]], B[pr[1]]], pin: pin()
  }));
}

// Configuración inicial. Los jugadores son de ejemplo: se reemplazan en la app.
export function seedConfig() {
  const names = ["Jugador A1","Jugador A2","Jugador A3","Jugador A4","Jugador A5","Jugador A6",
                 "Jugador B1","Jugador B2","Jugador B3","Jugador B4","Jugador B5","Jugador B6"];
  const idx = [0, 6, 11, 15, 19, 24, 2, 7, 10, 14, 20, 22];
  const cfg = {
    title: "Ryder Santo Domingo",
    teams: { A: { name: "Andes" }, B: { name: "Pacífico" } },
    players: names.map((n, i) => ({ id: "p" + i, name: n, index: idx[i], team: i < 6 ? "A" : "B" })),
    sessions: [
      { id: "s1", label: "Día 1", course: "rocas",  nines: ["roja", "azul"],   tee: "Hombres", cr: 72.0, slope: 130, format: "fourball", pct: 90,  confirmed: false },
      { id: "s2", label: "Día 2", course: "brisas", nines: ["norte", "sur"],   tee: "Azul",    cr: 72.5, slope: 132, format: "foursome",            confirmed: false },
      { id: "s3", label: "Día 3", course: "rocas",  nines: ["azul", "blanca"], tee: "Hombres", cr: 72.0, slope: 130, format: "singles",  pct: 100, confirmed: false }
    ],
    matches: []
  };
  cfg.sessions.forEach(se => cfg.matches.push(...defaultMatches(cfg, se)));
  return cfg;
}

export const half = x => {
  const i = Math.floor(x), h = x - i >= 0.5;
  return (i === 0 && h ? "" : String(i)) + (h ? "½" : "");
};

// ---------- Ranking medal individual ----------
// Usa el gross de cada jugador en los formatos con pelota propia (four-ball, four-ball +
// individuales, singles), con el 100% de su hándicap de cancha de ese día.
// En foursome, greensome y scramble no hay score individual, así que no cuentan.
export const hasOwnBall = se => !FORMATS[se.format].team;

export function medalBoard(cfg, allScores, sessionId) {
  const se = cfg.sessions.find(s => s.id === sessionId);
  if (!se || !hasOwnBall(se)) return [];
  const holes = holeList(se);
  return cfg.players.map(p => {
    const m = cfg.matches.find(x => x.session === se.id && (x.a.includes(p.id) || x.b.includes(p.id)));
    const hcp = courseHcp(p.index, se);
    let thru = 0, gross = 0, toPar = 0, picked = 0;
    holes.forEach(h => {
      const v = m ? allScores[m.id]?.["h" + h.n]?.[p.id] : undefined;
      const k = strokesOn(hcp, h.si);
      // Hoyo levantado (X): cuenta como 10 neto, o sea 10 + los golpes que recibe en gross.
      const g = v === "X" ? 10 + k : v;
      if (typeof g !== "number") return;
      if (v === "X") picked++;
      thru++; gross += g; toPar += g - h.par - k;
    });
    return { p, hcp, thru, gross, toPar, picked, net: thru === 18 ? gross - hcp : null };
  }).filter(r => r.thru > 0)
    .sort((a, b) => a.toPar - b.toPar || b.thru - a.thru);
}

// Acumulado de todos los días con pelota propia: suma del neto vs par.
export function medalTotal(cfg, allScores) {
  const days = cfg.sessions.filter(hasOwnBall);
  const acc = new Map();
  days.forEach(se => medalBoard(cfg, allScores, se.id).forEach(r => {
    const a = acc.get(r.p.id) || { p: r.p, toPar: 0, thru: 0, rounds: 0, picked: 0 };
    a.toPar += r.toPar; a.thru += r.thru; a.rounds += r.net !== null ? 1 : 0; a.picked += r.picked;
    acc.set(r.p.id, a);
  }));
  return [...acc.values()].sort((a, b) => a.toPar - b.toPar || b.thru - a.thru);
}

// Número mágico: cuántos puntos le faltan a cada equipo para ganar o empatar la Copa.
// Usa solo puntos ya definidos (partidos cerrados); "live" mira la proyección actual.
export function magicNumber(cfg, allScores) {
  const t = totals(cfg, allScores), TP = totalPoints(cfg), H = TP / 2;
  const left = Math.max(0, TP - t.a - t.b);
  const side = (mine, other) => {
    if (mine > H) return { state: "won" };
    if (other > H) return { state: "lost" };
    const win = H + 0.5 - mine, tie = H - mine;
    if (win <= left) return { state: "need", win, tie: tie > 0 ? tie : 0 };
    if (tie <= left) return { state: "tieonly", tie };
    return { state: "lost" };
  };
  const proj = t.pa > H ? "A" : t.pb > H ? "B" : (t.pa === H && t.pb === H ? "tie" : null);
  return { TP, left, a: side(t.a, t.b), b: side(t.b, t.a), proj };
}

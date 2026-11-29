// app.js — Interfaz de la app. Dibuja las pantallas y responde a los toques.
import { COURSES, FORMATS, holeList, courseHcp, strokesOn, matchState, totals,
         defaultMatches, seedConfig, half, totalPoints, magicNumber, pointsOf, medalBoard, medalTotal, hasOwnBall } from "./golf.js";
import * as data from "./data.js";
import { AWARDS, computeAwards, purse, money, DEFAULT_PURSE } from "./premios.js";
import { extraId, challengeBoard, parseHoles, wrapped, scoreName } from "./extras.js";

// ---------- Estado ----------
let CFG = null;        // configuración guardada (jugadores, días, partidos)
let DRAFT = null;      // copia en edición del admin, hasta que toque "Guardar"
let SCORES = {};       // golpes cargados: { idPartido: { h1: { clave: gross } } }
let ST = {};           // estado de conexión / usuario
let LOADED = false;
const UI = { mcard: null, mcardSes: null, wrap: null, premSes: "all", medalSes: null, view: "board", match: null, hole: 1, mtab: "hole", confirm: null, cardEdit: null, pinErr: false, loginErr: null, busy: false };
const cfg = () => DRAFT || CFG;

const esc = t => String(t ?? "").replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
const pl = id => cfg().players.find(p => p.id === id) || { name: "?", index: 0 };
const teamName = s => cfg().teams[s].name;
const sideNames = ids => ids.map(id => esc(pl(id).name)).join(" / ");
const sesOf = m => cfg().sessions.find(s => s.id === m.session);
const nm = se => { const c = COURSES[se.course]; return `${c.short} · ${c.nines[se.nines[0]].name} + ${c.nines[se.nines[1]].name}`; };
const st = m => matchState(cfg(), m, SCORES[m.id]);

function getPin(id) { try { return localStorage.getItem("ryder-pin-" + id); } catch (e) { return null; } }
function setPin(id, v) { try { localStorage.setItem("ryder-pin-" + id, v); } catch (e) {} }
// Día cerrado por el admin: nadie puede cambiar golpes ni desafíos (ni con PIN, ni el admin sin reabrirlo).
const isLocked = m => !!cfg()?.sessions.find(s => s.id === m.session)?.locked;
const canScore = m => !isLocked(m) && (ST.admin || getPin(m.id) === m.pin);

// "¿Quién sos?": se guarda en este celular. "none" = solo mira.
let ME = null;
try { ME = localStorage.getItem("ryder-me"); } catch (e) {}
const setMe = v => { ME = v; try { localStorage.setItem("ryder-me", v); } catch (e) {} };
const myId = () => (ME && ME !== "none" && cfg()?.players.some(p => p.id === ME)) ? ME : null;
const isMine = m => !!myId() && (m.a.includes(myId()) || m.b.includes(myId()));

function edit(fn) { if (!DRAFT) DRAFT = structuredClone(CFG); fn(DRAFT); render(); }

// ---------- Tablero ----------
function scoreboard() {
  const t = totals(cfg(), SCORES), cells = [], TP = totalPoints(cfg()), N = TP * 2;
  const fa = Math.round(t.a * 2), fb = Math.round(t.b * 2), pa = Math.round(t.pa * 2), pb = Math.round(t.pb * 2);
  for (let i = 0; i < N; i++) {
    let c = i < fa ? "fa" : i < pa ? "pa" : "";
    if (i >= N - fb) c = "fb"; else if (i >= N - pb && !c) c = "pb";
    cells.push(`<span class="${c}"></span>`);
  }
  const live = cfg().matches.filter(m => { const s = st(m); return s.played > 0 && !s.closed; }).length;
  const conn = !ST.online ? `<span class="conn off">Sin señal${ST.pending ? ` · ${ST.pending} por enviar` : ""}</span>`
             : ST.pending ? `<span class="conn">Enviando ${ST.pending}…</span>`
             : `<span class="conn">${data.isConfigured ? "En vivo" : "Modo demo"}</span>`;
  return `<section class="board">
    <div class="boardtop"><span class="eyebrow">${esc(cfg().title)}</span>${conn}</div>
    <div class="score">
      <div class="team"><span class="tname ta">${esc(teamName("A"))}</span><span class="pts num">${half(t.a) || 0}</span></div>
      <div class="vs">vs</div>
      <div class="team b"><span class="tname tb">${esc(teamName("B"))}</span><span class="pts num">${half(t.b) || 0}</span></div>
    </div>
    <div class="track" style="grid-template-columns:repeat(${N},1fr)" aria-label="Puntos sobre ${TP}">${cells.join("")}</div>
    <div class="trackcap"><span>${TP} puntos en juego</span><span>${half(TP / 2 + 0.5)} para ganar</span></div>
    ${magicBox(live)}
    <div class="proj">${live ? `${live} partido${live > 1 ? "s" : ""} en juego · si terminara ahora: ${half(t.pa) || 0} – ${half(t.pb) || 0}` : "Ningún partido en juego"}</div>
  </section>`;
}
// Número mágico en el Tablero: qué le falta a cada equipo, con los puntos que quedan en juego.
function magicBox(live) {
  const mg = magicNumber(cfg(), SCORES);
  if (mg.left === mg.TP) return "";
  const line = (t, s) => {
    const n = `<b class="t${t.toLowerCase()}">${esc(teamName(t))}</b>`;
    if (s.state === "won") return `${n} ya ganaron la Copa 🏆`;
    if (s.state === "lost") return `${n} ya no pueden ganar`;
    if (s.state === "tieonly") return `${n} solo pueden empatar: necesitan <b class="num">${half(s.tie)}</b> de ${half(mg.left)}`;
    return `${n} necesitan <b class="num">${half(s.win)}</b> de ${half(mg.left)} para ganar` +
      (s.tie > 0 && s.tie !== s.win ? ` <small>(${half(s.tie)} para empatar)</small>` : "");
  };
  let foot = "";
  if (live && mg.a.state !== "won" && mg.b.state !== "won")
    foot = `<small class="magicproj">Como va en la cancha: ${mg.proj === "tie" ? "empate" : mg.proj ? `${esc(teamName(mg.proj))} campeones` : "todavía no alcanza nadie"}</small>`;
  return `<div class="magic"><span class="eyebrow">🎯 Número mágico</span>
    <p>${line("A", mg.a)}</p><p>${line("B", mg.b)}</p>${foot}</div>`;
}
function matchRow(m) {
  const s = st(m), cls = s.lead === "A" ? "a" : s.lead === "B" ? "b" : "";
  const sub = s.closed ? "final" : s.matchClosed ? "four-ball final" : s.played ? `tras ${s.played}` : "";
  const md = s.duels.length && s.duels.some(d => d.played > 0)
    ? `<small>indiv. ${half(s.duels.reduce((x, d) => x + d.proj[0], 0)) || 0}–${half(s.duels.reduce((x, d) => x + d.proj[1], 0)) || 0}</small>` : "";
  return `<button class="mrow ${isMine(m) ? "mine" : ""}" data-act="open" data-id="${m.id}">
    <span class="side ta">${sideNames(m.a)}</span>
    <span class="pill num ${s.played ? cls : ""} ${s.closed ? "fin" : ""}">${s.text}${sub ? `<small>${sub}</small>` : ""}${md}</span>
    <span class="side b tb">${sideNames(m.b)}</span></button>`;
}
function viewBoard() {
  if (!cfg()) return `<div class="empty"><h2>Torneo sin configurar</h2><p>El administrador tiene que entrar en Configuración y crear el torneo.</p></div>`;
  const done = cfg().matches.length > 0 && cfg().matches.every(m => st(m).closed);
  let h = (done ? ceremony() : scoreboard()) + myCard();
  cfg().sessions.forEach(se => {
    const ms = cfg().matches.filter(m => m.session === se.id);
    const p = ms.reduce((a, m) => { const s = st(m); return [a[0] + s.pts[0], a[1] + s.pts[1]]; }, [0, 0]);
    h += `<h2>${se.locked ? "🔒 " : ""}${esc(se.label)} · ${FORMATS[se.format].name}</h2>
      <p class="sub">${nm(se)} · tees ${esc(se.tee)} · día: ${half(p[0]) || 0} – ${half(p[1]) || 0}</p>
      <div class="list">${ms.map(matchRow).join("")}</div>`;
  });
  return h;
}

// ---------- Ceremonia de cierre ----------
// Aparece sola en el Tablero cuando terminaron todos los partidos (incluidos los individuales).
let CONFETTI_DONE = false;
function ceremony() {
  const c = cfg(), t = totals(c, SCORES), tie = t.a === t.b, win = t.a > t.b ? "A" : "B";
  const aw = computeAwards(c, SCORES, c.sessions.map(s => s.id));
  // Hasta 2 ganadores se nombran; con más empatados se dice cuántos y los nombres van chicos.
  const tops = rows => rows.filter(r => r.val === rows[0].val);
  const who = rows => { const t = tops(rows); return t.length <= 2 ? t.map(r => esc(r.p.name)).join(" y ") : `${t.length} empatados`; };
  const list = rows => { const t = tops(rows); return t.length > 2 ? `<em>${t.map(r => esc(r.p.name)).join(", ")}</em>` : ""; };
  const card = (key, icon, label, fmt) => aw[key].length
    ? `<div class="aw"><i>${icon}</i><small>${label}</small><b>${who(aw[key])}</b><span>${fmt(aw[key][0].val)}</span>${list(aw[key])}</div>` : "";
  const mvp = aw.mvp;
  if (!CONFETTI_DONE) { CONFETTI_DONE = true; setTimeout(confetti, 300); }
  return `<section class="cere t${tie ? "N" : win}">
    <p class="kick">${esc(c.title)}</p>
    <div class="trophy" aria-hidden="true">${tie ? "🤝" : "🏆"}</div>
    <h1>${tie ? "¡Empate!" : `<span class="${win === "A" ? "ta" : "tb"}">${esc(teamName(win))}</span><br>campeón`}</h1>
    <div class="cscore" aria-label="Resultado final">
      <div><small class="ta">${esc(teamName("A"))}</small><b class="ta num">${half(t.a) || 0}</b></div><span>final</span>
      <div><small class="tb">${esc(teamName("B"))}</small><b class="tb num">${half(t.b) || 0}</b></div></div>
    ${mvp.length ? `<div class="cmvp"><small>MVP de la Ryder</small><b>${who(mvp)}</b><span>${half(mvp[0].val)} punto${mvp[0].val === 1 ? "" : "s"}${tops(mvp).length > 2 ? ` cada uno: ${tops(mvp).map(r => esc(r.p.name)).join(", ")}` : ""}</span></div>` : ""}
    <div class="cawards">
      ${card("birdie", "🐦", "Rey del Birdie", v => `${v} birdie${v > 1 ? "s" : ""} neto${v > 1 ? "s" : ""}`)}
      ${card("piedra", "🪨", "Mano de Piedra", v => `${v} doble${v > 1 ? "s" : ""}+ neto${v > 1 ? "s" : ""}`)}
      ${card("bombero", "🚒", "El Bombero", v => `${v} hoyo${v > 1 ? "s" : ""} salvado${v > 1 ? "s" : ""}`)}
      ${card("papa", "🎁", "Papá Noel", v => `perdió recibiendo ${v}`)}
    </div>
    ${purseCard(true)}
    <p class="foot">La revancha, en 2027 🍻</p>
    <div class="cbtns"><button class="btn" data-act="confetti">Otra vez el confeti</button>
      <button class="btn primary" data-act="wrap" data-v="${myId() || c.players[0].id}">Ver los Wrapped ✨</button></div>
  </section>`;
}
// Confeti en un lienzo fijo sobre la pantalla (colores de los equipos y dorado).
function confetti() {
  const cv = document.getElementById("confetti"); if (!cv) return;
  const ctx = cv.getContext("2d"), dpr = devicePixelRatio || 1;
  cv.width = innerWidth * dpr; cv.height = innerHeight * dpr;
  const colors = ["#e0b84a", "#9dbcf5", "#5b8ff0", "#f2f6f1", "#f59d93"];
  const parts = Array.from({ length: 160 }, () => ({ x: Math.random() * cv.width, y: -Math.random() * cv.height * 0.6,
    w: (6 + Math.random() * 6) * dpr, h: (3 + Math.random() * 4) * dpr, vy: (2 + Math.random() * 3) * dpr,
    vx: (Math.random() - .5) * 2 * dpr, r: Math.random() * 6, vr: (Math.random() - .5) * .3, c: colors[(Math.random() * colors.length) | 0] }));
  const draw = () => { ctx.clearRect(0, 0, cv.width, cv.height); parts.forEach(p => { ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(p.r); ctx.fillStyle = p.c; ctx.fillRect(-p.w / 2, -p.h / 2, p.w, p.h); ctx.restore(); }); };
  if (matchMedia("(prefers-reduced-motion: reduce)").matches) { draw(); setTimeout(() => ctx.clearRect(0, 0, cv.width, cv.height), 2500); return; }
  let t = 0;
  const tick = () => { t++; parts.forEach(p => { p.x += p.vx; p.y += p.vy; p.r += p.vr; }); draw(); if (t < 260) requestAnimationFrame(tick); else ctx.clearRect(0, 0, cv.width, cv.height); };
  tick();
}

// Tarjeta "Tu partido": el que está en juego, si no el próximo, si no el último.
function myCard() {
  const id = myId();
  if (!id) return ME === "none" ? "" : `<div class="mecard"><p>¿Quién sos? Elegí tu nombre y te mostramos tu partido arriba de todo.</p>
    <button class="btn sm primary" data-act="whoami">Elegir</button></div>`;
  const mine = cfg().matches.filter(isMine);
  const live = mine.find(m => { const s = st(m); return s.played > 0 && !s.closed; });
  const next = mine.find(m => st(m).played === 0);
  const m = live || next || mine[mine.length - 1];
  return `<div class="mecard"><div class="mehead"><span>Hola <b>${esc(pl(id).name)}</b> · ${live ? "tu partido en juego" : next ? "tu próximo partido" : "tu último partido"}${m ? ` (${esc(sesOf(m).label)})` : ""}</span>
      <button class="link" data-act="whoami">Cambiar</button></div>
    ${m ? matchRow(m) : ""}
    <button class="btn sm wrapbtn" data-act="wrap" data-v="${id}">Tu Ryder Wrapped ✨</button></div>`;
}

// ---------- Partido ----------
function viewMatch() {
  const m = cfg().matches.find(x => x.id === UI.match);
  if (!m) { UI.view = "board"; return viewBoard(); }
  const se = sesOf(m), s = st(m), hole = s.holes[UI.hole - 1], sc = SCORES[m.id]?.["h" + hole.n] || {};
  const can = canScore(m), lead = s.lead ? esc(teamName(s.lead)) : "";
  const big = s.played === 0 ? "Sin empezar" : s.matchClosed ? (s.lead ? `${lead} gana ${s.text}` : "Empate") : (s.lead ? `${lead} ${s.text}` : "All Square");
  let h = `<div class="mtop"><button class="back" data-act="board">‹ Tablero</button>
      <span class="ttl">${esc(se.label)} · ${FORMATS[se.format].name} · ${nm(se)}</span></div>
    <div class="bigstatus"><div class="s ${s.lead === "A" ? "ta" : s.lead === "B" ? "tb" : ""}">${big}</div>
      <p class="note">${s.closed ? "Partido terminado" : s.matchClosed ? "Four-ball terminado · siguen los individuales" : s.played ? `tras ${s.played} hoyo${s.played > 1 ? "s" : ""} · quedan ${18 - s.played}` : "Cargá el hoyo 1 para empezar"}</p></div>
    ${s.duels.length ? duelsPanel(s) : ""}`;
  if (isLocked(m)) h += `<div class="lock locked"><p>🔒 <b>Día cerrado.</b> Los resultados de ${esc(se.label)} ya no se pueden cambiar.${ST.admin ? " Para corregir algo, abrilo en Config." : ""}</p></div>`;
  else if (!can) h += `<div class="lock"><p>${UI.pinErr ? '<b class="tb">PIN incorrecto.</b> ' : ""}Para cargar golpes ingresá el PIN del partido. Sin PIN podés mirar.</p>
      <input id="pin-input" inputmode="numeric" maxlength="4" autocomplete="off" aria-label="PIN del partido">
      <button class="btn sm primary" data-act="unlock">Cargar</button></div>`;
  h += `<div class="seg" role="group"><button data-act="mtab" data-v="hole" aria-pressed="${UI.mtab === "hole"}">Hoyo a hoyo</button>
      <button data-act="mtab" data-v="card" aria-pressed="${UI.mtab === "card"}">Tarjeta</button></div>`;
  if (UI.mtab === "card") return h + cardTable(m, s) + adminMatchTools(m);
  h += `<div class="holes">${s.holes.map((x, i) => {
      const r = s.res[i], c = r === "A" ? "wa" : r === "B" ? "wb" : r === "H" ? "wh" : "";
      return `<button class="num ${c} ${x.n === hole.n ? "cur" : ""}" data-act="hole" data-n="${x.n}" aria-label="Hoyo ${x.n}">${x.n}</button>`; }).join("")}</div>
    <div class="hcard"><div class="hhead"><span class="hn num">${hole.n}</span>
      <span class="hm">Par <b>${hole.par}</b> · SI <b class="num">${hole.si}</b><br>${COURSES[se.course].nines[se.nines[hole.n <= 9 ? 0 : 1]].name}</span></div>`;
  s.us.forEach(u => {
    const g = sc[u.key], k = strokesOn(u.strokes, hole.si);
    const net = typeof g === "number" ? `neto ${g - k}` : g === "X" ? "levantó" : "";
    h += `<div class="unit ${u.side}"><div><div class="uname">${u.pids.map(id => esc(pl(id).name)).join(" / ")}</div>
      <div class="umeta"><span>recibe ${u.strokes}</span>${k ? `<span class="dots" aria-label="${k} golpe en este hoyo">${"●".repeat(k)}</span>` : ""}<span class="num">${net}</span></div></div>
      <div class="step"><button data-act="inc" data-k="${u.key}" data-d="-1" aria-label="Restar golpe" ${can ? "" : "disabled"}>−</button>
        <span class="val num ${g === undefined || g === "X" ? "empty" : ""}">${g === undefined ? "–" : g}</span>
        <button data-act="inc" data-k="${u.key}" data-d="1" aria-label="Sumar golpe" ${can ? "" : "disabled"}>+</button>
        <button class="x" data-act="pick" data-k="${u.key}" aria-pressed="${g === "X"}" title="Levantó la pelota" ${can ? "" : "disabled"}>X</button></div></div>`;
  });
  const r = s.res[UI.hole - 1];
  h += `<div class="verdict ${r === "A" || r === "B" ? r : ""}">${r === null ? "Falta cargar el gross de todos" : r === "H" ? "Hoyo empatado" : `Hoyo para ${esc(teamName(r))}`}</div></div>
    ${challengePanel(m, se, hole.n, can)}
    <div class="nav2"><button class="btn" data-act="hole" data-n="${UI.hole - 1}" ${UI.hole === 1 ? "disabled" : ""}>‹ Hoyo ${Math.max(1, UI.hole - 1)}</button>
      <button class="btn primary" data-act="hole" data-n="${UI.hole + 1}" ${UI.hole === 18 ? "disabled" : ""}>Hoyo ${Math.min(18, UI.hole + 1)} ›</button></div>
    <p class="banner">● = golpe recibido en el hoyo. Hándicap de juego: ${s.us.map(u => `${u.pids.map(id => esc(pl(id).name)).join("/")} ${u.hcp}`).join(" · ")}</p>`;
  return h + adminMatchTools(m);
}
// Panel para anotar el long drive o el closest del grupo en ese hoyo.
function challengePanel(m, se, n, can) {
  const types = [["ld", "Long drive 🏌️", "Yardas a la bandera"], ["ctp", "Closest to the pin 🎯", "Yardas a la bandera"]]
    .filter(([t]) => (se[t] || []).includes(n));
  if (!types.length) return "";
  const ex = SCORES[extraId(m.id)] || {}, ids = [...m.a, ...m.b];
  return types.map(([t, title, lab]) => {
    const e = ex[t + n] || {}, best = challengeBoard(cfg(), SCORES, se.id, t, n)[0];
    return `<div class="chal"><div class="chead"><b>${title}</b><small>hoyo ${n}</small></div>
      <div class="grid2"><div class="field"><label for="cp${t}${n}">Mejor del grupo</label>
        <select id="cp${t}${n}" data-act="chalp" data-t="${t}" data-n="${n}" ${can ? "" : "disabled"}><option value="">${t === "ctp" ? "Nadie en green" : "Sin cargar"}</option>
          ${ids.map(id => `<option value="${id}" ${e.pid === id ? "selected" : ""}>${esc(pl(id).name)}</option>`).join("")}</select></div>
      <div class="field"><label for="cd${t}${n}">${lab}</label><input id="cd${t}${n}" inputmode="decimal" data-act="chald" data-t="${t}" data-n="${n}" value="${typeof e.d === "number" ? String(e.d).replace(".", ",") : ""}" ${can && e.pid ? "" : "disabled"}></div></div>
      ${best ? `<p class="note">Va ganando el día: <b>${esc(best.p.name)}</b>${best.d !== null ? ` · ${String(best.d).replace(".", ",")} yd` : ""}</p>` : ""}</div>`;
  }).join("");
}
function duelsPanel(s) {
  return `<div class="medal"><div class="mhead">Matches individuales <small>(${half(s.duels[0].val)} pto c/u · 100% de la diferencia)</small></div>${s.duels.map(d => {
    const side = (id, st, cls) => `<span class="mside ${cls} ${d.lead === cls ? "win" : ""}"><b>${esc(pl(id).name)}</b>
      <small>${st ? `recibe ${st}` : "da golpes"}</small></span>`;
    const mid = d.played === 0 ? "vs" : d.closed ? (d.lead ? `${d.text}` : "Empate") : d.text;
    return `<div class="mrowm">${side(d.a, d.sa, "A")}<span class="mmid ${d.closed ? "fin" : ""} ${d.lead === "A" ? "ta" : d.lead === "B" ? "tb" : ""}">${mid}${d.played && !d.closed ? `<small> · ${d.played}h</small>` : ""}</span>${side(d.b, d.sb, "B")}</div>`;
  }).join("")}</div>`;
}
function adminMatchTools(m) {
  if (!ST.admin) return "";
  return `<div class="panel"><p class="note">Admin · PIN de este partido: <b class="num">${esc(m.pin)}</b></p>
    ${UI.confirm === "clear" + m.id
      ? `<div class="grid2"><button class="btn" data-act="noconfirm">Cancelar</button><button class="btn danger" data-act="clear" data-id="${m.id}">Sí, borrar todo</button></div>`
      : isLocked(m) ? `<p class="note">🔒 Día cerrado: para borrar o corregir, abrilo en Config.</p>`
      : `<button class="btn danger" data-act="ask" data-v="clear${m.id}">Borrar los resultados de este partido</button>`}</div>`;
}
function cardTable(m, s) {
  let h = `<div class="tw"><table><thead><tr><th>Hoyo</th><th>Par</th><th>SI</th>${s.us.map(u => `<th class="${u.side}">${u.pids.map(id => esc(pl(id).name)).join("<br>")}</th>`).join("")}<th>Estado</th></tr></thead><tbody>`;
  let diff = 0; const tot = s.us.map(() => 0), cnt = s.us.map(() => 0);
  s.holes.forEach((ho, i) => {
    const sc = SCORES[m.id]?.["h" + ho.n] || {}, r = s.res[i];
    if (r === "A") diff++; if (r === "B") diff--;
    const stat = r === null ? "" : diff === 0 ? "AS" : `<span class="${diff > 0 ? "ta" : "tb"}">${Math.abs(diff)} UP</span>`;
    h += `<tr><td><b class="num">${ho.n}</b></td><td>${ho.par}</td><td class="num">${ho.si}</td>${s.us.map((u, k) => {
        const g = sc[u.key], d = strokesOn(u.strokes, ho.si);
        if (typeof g === "number") { tot[k] += g; cnt[k]++; }
        return `<td class="num">${g ?? ""}${d ? `<sup>${"●".repeat(d)}</sup>` : ""}</td>`; }).join("")}<td class="r">${stat}</td></tr>`;
    if (ho.n === 9) h += `<tr class="tot"><td colspan="3">Ida</td>${s.us.map((u, k) => `<td class="num">${cnt[k] ? tot[k] : ""}</td>`).join("")}<td></td></tr>`;
  });
  return h + `<tr class="tot"><td colspan="3">Total</td>${s.us.map((u, k) => `<td class="num">${cnt[k] ? tot[k] : ""}</td>`).join("")}<td class="r">${s.text}</td></tr></tbody></table></div>`;
}

// ---------- Ranking medal ----------
function viewMedal() {
  if (!cfg()) return viewBoard();
  const c = cfg(), tp = n => n === 0 ? "E" : n > 0 ? "+" + n : String(n);
  if (!UI.medalSes) {   // por defecto: el último día con golpes cargados
    const withData = c.sessions.filter(se => hasOwnBall(se) && medalBoard(c, SCORES, se.id).length);
    UI.medalSes = withData.length ? withData[withData.length - 1].id : "total";
  }
  const picker = `<div class="chips">${c.sessions.map(se => `<button data-act="mses" data-v="${se.id}" aria-pressed="${UI.medalSes === se.id}">${esc(se.label)}</button>`).join("")}
    <button data-act="mses" data-v="total" aria-pressed="${UI.medalSes === "total"}">Acumulado</button></div>`;
  let h = `<h2>Ranking medal</h2><p class="sub">Neto individual con el 100% del hándicap de cancha, con el gross que cargan los anotadores. Cuentan los días con pelota propia (four-ball y singles).</p>${picker}`;
  const teamCls = p => p.team === "A" ? "ta" : "tb";
  if (UI.medalSes === "total") {

    const rows = medalTotal(c, SCORES);
    const days = c.sessions.filter(hasOwnBall).length;
    if (!rows.length) return h + `<div class="panel"><p class="note">Todavía no hay golpes cargados.</p></div>`;
    return h + `<div class="tw"><table class="lb"><thead><tr><th></th><th style="text-align:left">Jugador</th><th>Hoyos</th><th>Vueltas</th><th>Neto</th></tr></thead><tbody>
      ${rows.map((r, i) => `<tr><td class="num">${i + 1}</td><td style="text-align:left"><button class="mname ${teamCls(r.p)}" data-act="mcard" data-v="${r.p.id}">${esc(r.p.name)}</button>${r.picked ? `<br><small>levantó ${r.picked} hoyo${r.picked > 1 ? "s" : ""}</small>` : ""}</td>
        <td class="num">${r.thru}</td><td class="num">${r.rounds}/${days}</td><td class="num big">${tp(r.toPar)}</td></tr>`).join("")}
      </tbody></table></div><p class="note" style="margin-top:6px">Suma del neto respecto del par de todos los hoyos jugados. Un hoyo levantado cuenta como 10 neto.</p>`;
  }
  const se = c.sessions.find(x => x.id === UI.medalSes);
  if (!hasOwnBall(se)) return h + `<div class="panel"><p class="note">${esc(se.label)} se juega ${FORMATS[se.format].name}: una sola pelota por pareja, así que no hay medal individual.</p></div>`;
  const rows = medalBoard(c, SCORES, se.id);
  if (!rows.length) return h + `<div class="panel"><p class="note">Todavía no hay golpes cargados en ${esc(se.label)}.</p></div>`;
  return h + `<p class="sub">${esc(se.label)} · ${nm(se)}</p><div class="tw"><table class="lb"><thead><tr><th></th><th style="text-align:left">Jugador</th><th>Hoyos</th><th>Gross</th><th>Neto</th></tr></thead><tbody>
    ${rows.map((r, i) => `<tr><td class="num">${i + 1}</td><td style="text-align:left"><button class="mname ${teamCls(r.p)}" data-act="mcard" data-v="${r.p.id}" data-s="${se.id}">${esc(r.p.name)}</button><br><small>hcp ${r.hcp}${r.picked ? ` · ${r.picked} X` : ""}</small></td>
      <td class="num">${r.thru === 18 ? "F" : r.thru}</td><td class="num">${r.gross}</td>
      <td class="num big">${tp(r.toPar)}${r.net !== null ? ` <small>(${r.net})</small>` : ""}</td></tr>`).join("")}
    </tbody></table></div><p class="note" style="margin-top:6px">"F" = terminó los 18; entre paréntesis, su neto total. Un hoyo levantado (X) cuenta como 10 neto.</p>`;
}

// ---------- Bolsa de premios ----------
function purseCard(compact) {
  const c = cfg(), P = purse(c, SCORES), tp = n => n === 0 ? "E" : n > 0 ? "+" + n : String(n);
  const names = ps => ps.map(p => esc(p.name)).join(", ");
  const state = P.done ? "Reparto final" : P.started ? "Si terminara ahora" : "Así se reparte";
  const teamLine = !P.started ? `Equipo ganador: <b>${money(P.pz.teamEach)}</b> c/u (${money(P.teamPot)})`
    : P.team.tie ? `Ryder empatada: ${money(P.team.each)} para cada uno de los ${c.players.length}`
    : `<b class="${P.team.side === "A" ? "ta" : "tb"}">${esc(teamName(P.team.side))}</b>: ${money(P.team.each)} c/u <small>(${names(P.team.players)})</small>`;
  const medalLines = !P.started
    ? P.pz.medal.map((v, i) => `<li><span>${i + 1}° medal acumulado</span><b>${money(v)}</b></li>`).join("")
    : P.places.map(pl => `<li><span>${pl.place}° medal${pl.players.length > 1 ? ` (empate ×${pl.players.length})` : ""}: ${names(pl.players)} <small>${tp(pl.toPar)}</small></span><b>${money(pl.each)}${pl.players.length > 1 ? " c/u" : ""}</b></li>`).join("");
  return `<div class="purse ${compact ? "compact" : ""}"><div class="phead"><span>💰 Bolsa de premios</span><b class="num">${money(P.total)}</b></div>
    <p class="note">${c.players.length} × ${money(P.pz.entry)} · ${state}</p>
    <ul><li class="pteam"><span>🏆 ${teamLine}</span>${P.started && !P.team.tie ? `<b>${money(P.teamPot)}</b>` : ""}</li>${medalLines}</ul>
    ${!P.balanced ? `<p class="note warn">Ojo: la bolsa (${money(P.total)}) no coincide con lo que se reparte (${money(P.teamPot + P.medalAssigned)}). Revisalo en Config.</p>` : ""}</div>`;
}

// ---------- Premios ----------
function viewPremios() {
  if (!cfg()) return viewBoard();
  const c = cfg();
  const ids = UI.premSes === "all" ? c.sessions.map(s => s.id) : [UI.premSes];
  const aw = computeAwards(c, SCORES, ids);
  const picker = `<div class="chips"><button data-act="pses" data-v="all" aria-pressed="${UI.premSes === "all"}">Torneo</button>
    ${c.sessions.map(se => `<button data-act="pses" data-v="${se.id}" aria-pressed="${UI.premSes === se.id}">${esc(se.label)}</button>`).join("")}</div>`;
  const unit = { mvp: v => `${half(v)} pt${v === 1 ? "" : "s"}`, birdie: v => `${v} birdie${v > 1 ? "s" : ""} neto${v > 1 ? "s" : ""}`,
    piedra: v => `${v} doble${v > 1 ? "s" : ""}+ neto${v > 1 ? "s" : ""}`, bombero: v => `${v} hoyo${v > 1 ? "s" : ""}`, papa: v => `${v} golpe${v > 1 ? "s" : ""}` };
  const cards = AWARDS.map(a => {
    const rows = aw[a.key];
    if (!rows.length) return `<div class="award empty"><div class="aicon">${a.icon}</div><div class="abody"><h3>${a.name}</h3>
      <p class="note">${a.desc}</p><p class="awin muted">Vacante por ahora</p></div></div>`;
    const top = rows.filter(r => r.val === rows[0].val), rest = rows.filter(r => r.val !== rows[0].val).slice(0, 3);
    const teamCls = p => p.team === "A" ? "ta" : "tb";
    return `<div class="award"><div class="aicon">${a.icon}</div><div class="abody"><h3>${a.name}</h3>
      <p class="awin">${top.map(r => `<b class="${teamCls(r.p)}">${esc(r.p.name)}</b>`).join(" y ")}<span class="aval num">${unit[a.key](top[0].val)}</span></p>
      ${top.length === 1 && top[0].sub ? `<p class="asub">${esc(top[0].sub)}</p>` : ""}
      <p class="note">${a.desc}</p>
      ${rest.length ? `<p class="arest">Lo siguen: ${rest.map(r => `${esc(r.p.name)} (${unit[a.key](r.val)})`).join(" · ")}</p>` : ""}</div></div>`;
  }).join("");
  const chal = ids.flatMap(sid => { const se = c.sessions.find(x => x.id === sid);
    return [["ld", "Long drive", "🏌️"], ["ctp", "Closest to the pin", "🎯"]].flatMap(([t, name, icon]) => (se[t] || []).map(n => {
      const rows = challengeBoard(c, SCORES, sid, t, n);
      return `<div class="award ${rows.length ? "" : "empty"}"><div class="aicon">${icon}</div><div class="abody"><h3>${name}</h3>
        <p class="asub">${esc(se.label)} · hoyo ${n}</p>
        ${rows.length ? `<ol class="clist">${rows.map(r => `<li><b class="${r.p.team === "A" ? "ta" : "tb"}">${esc(r.p.name)}</b>${r.d !== null ? ` <span class="num">${String(r.d).replace(".", ",")} yd</span>` : ""}</li>`).join("")}</ol>` : `<p class="awin muted">Sin cargar todavía</p>`}
      </div></div>`; })); }).join("");
  return `<h2>Premios</h2><p class="sub">Se calculan solos con los golpes que cargan los anotadores y se actualizan en vivo.</p>${purseCard(false)}${picker}
    <div class="awards">${cards}</div>
    ${chal ? `<h2>Long drive y closest</h2><p class="sub">Cada anotador carga el mejor de su grupo y las yardas que le quedaron a la bandera (con el láser). En los dos gana el que quedó más cerca.</p><div class="awards">${chal}</div>` : ""}`;
}

// Tarjeta medal de un jugador: gross, golpes recibidos (100% hcp de cancha) y neto, por día.
function medalCardSheet() {
  const c = cfg(), p = pl(UI.mcard), days = c.sessions.filter(hasOwnBall);
  const sid = UI.mcardSes && days.some(d => d.id === UI.mcardSes) ? UI.mcardSes : (days.find(d => medalBoard(c, SCORES, d.id).some(r => r.p.id === p.id)) || days[0])?.id;
  const tabs = days.map(d => `<button data-act="mcardses" data-v="${d.id}" aria-pressed="${d.id === sid}">${esc(d.label)}</button>`).join("");
  let body = `<div class="panel"><p class="note">No hay días con pelota propia.</p></div>`;
  if (sid) {
    const se = c.sessions.find(x => x.id === sid), holes = holeList(se), hcp = courseHcp(p.index, se);
    const m = c.matches.find(x => x.session === sid && (x.a.includes(p.id) || x.b.includes(p.id)));
    const sc = m ? SCORES[m.id] || {} : {};
    let g1 = 0, n1 = 0, g2 = 0, n2 = 0, played = 0, toPar = 0;
    const row = (h, i) => {
      const v = sc["h" + h.n]?.[p.id], k = strokesOn(hcp, h.si), x = v === "X", has = typeof v === "number" || x;
      const net = x ? 10 : has ? v - k : null, gross = x ? 10 + k : v;   // X = 10 neto
      if (has) { played++; toPar += net - h.par; if (i < 9) { g1 += gross; n1 += net; } else { g2 += gross; n2 += net; } }
      const cls = typeof v === "number" ? (v - h.par <= -1 ? "bird" : v - h.par >= 2 ? "dbl" : "") : "";
      return `<tr><td><b class="num">${h.n}</b></td><td class="num">${h.par}</td><td class="num">${h.si}</td>
        <td class="mdots">${k > 0 ? "●".repeat(k) : k < 0 ? "−" + -k : ""}</td>
        <td class="num g ${cls}">${x ? "X" : has ? v : "–"}</td><td class="num">${net ?? ""}</td></tr>`;
    };
    const p1 = holes.slice(0, 9).reduce((a, h) => a + h.par, 0), p2 = holes.slice(9).reduce((a, h) => a + h.par, 0);
    const r1 = holes.slice(0, 9).map(row).join(""), r2 = holes.slice(9).map((h, i) => row(h, i + 9)).join("");
    const tp = n => n === 0 ? "E" : n > 0 ? "+" + n : String(n);
    body = !m ? `<div class="panel"><p class="note">No jugó ${esc(se.label)}.</p></div>` : played === 0 ? `<div class="panel"><p class="note">Todavía no hay golpes cargados en ${esc(se.label)}.</p></div>` :
      `<p class="sub">${esc(se.label)} · ${nm(se)} · hcp de cancha ${hcp} (index ${p.index})</p>
      <div class="tw"><table class="msc"><thead><tr><th>Hoyo</th><th>Par</th><th>Hcp</th><th>Recibe</th><th>Gross</th><th>Neto</th></tr></thead><tbody>
      ${r1}<tr class="tot"><td>Ida</td><td class="num">${p1}</td><td></td><td></td><td class="num">${g1}</td><td class="num">${n1}</td></tr>
      ${r2}<tr class="tot"><td>Vuelta</td><td class="num">${p2}</td><td></td><td></td><td class="num">${g2}</td><td class="num">${n2}</td></tr>
      <tr class="tot"><td>Total</td><td class="num">${p1 + p2}</td><td></td><td></td><td class="num">${g1 + g2}</td><td class="num">${n1 + n2}</td></tr></tbody></table></div>
      <p class="note">${played < 18 ? `Lleva ${played} hoyos · ` : ""}Neto respecto del par: <b>${tp(toPar)}</b>. ● = golpe recibido (100% del hándicap). X = levantó: cuenta 10 neto.</p>`;
  }
  return `<div class="sheetbg"><div class="sheet" role="dialog" aria-label="Tarjeta de ${esc(p.name)}">
    <div class="mhead2"><h2 class="${p.team === "A" ? "ta" : "tb"}">${esc(p.name)}</h2><button class="btn sm" data-act="mcardclose">Cerrar</button></div>
    <div class="chips">${tabs}</div>${body}</div></div>`;
}

// ---------- Jugadores ----------
function viewPlayers() {
  if (!cfg()) return viewBoard();
  const a = ST.admin;
  let h = `<h2>Ryder Wrapped ✨</h2><p class="sub">El resumen del torneo de cada uno, listo para capturar y mandar al grupo.</p>
    <div class="chips">${cfg().players.map(p => `<button data-act="wrap" data-v="${p.id}" class="${p.team === "A" ? "ta" : "tb"}">${esc(p.name)}</button>`).join("")}</div>
    <h2>Jugadores</h2><p class="sub">Índice y hándicap de cancha de cada día (con el rating y slope cargados).${a ? " Los cambios se guardan con el botón de abajo." : ""}</p>`;
  ["A", "B"].forEach(side => {
    h += `<div class="panel">${a
        ? `<div class="field"><label for="tn${side}">Equipo</label><input id="tn${side}" data-act="tname" data-side="${side}" value="${esc(teamName(side))}"></div>`
        : `<h3 class="${side === "A" ? "ta" : "tb"}">${esc(teamName(side))}</h3>`}
      <div><div class="prow h"><span>Nombre</span><span>Índice</span>${cfg().sessions.map(se => `<span>${esc(se.label.replace("Día ", "D"))}</span>`).join("")}</div>`;
    cfg().players.filter(p => p.team === side).forEach(p => {
      h += `<div class="prow">${a
          ? `<input id="pn${p.id}" aria-label="Nombre" data-act="pname" data-id="${p.id}" value="${esc(p.name)}">
             <input id="pi${p.id}" aria-label="Índice" inputmode="decimal" data-act="pidx" data-id="${p.id}" value="${p.index}" class="num">`
          : `<span class="nm">${esc(p.name)}</span><span class="c num">${p.index}</span>`}
        ${cfg().sessions.map(se => `<span class="c num">${courseHcp(p.index, se)}</span>`).join("")}</div>`;
    });
    h += `</div></div>`;
  });
  return h;
}

// ---------- Configuración ----------
function viewSettings() {
  if (!ST.admin) {
    return `<h2>Configuración</h2><p class="sub">Solo el administrador puede cambiar jugadores, formatos y parejas.</p>
      <form class="panel" id="login">
        <div class="field"><label for="lg-email">Email</label><input id="lg-email" type="email" autocomplete="username" required></div>
        <div class="field"><label for="lg-pass">Contraseña</label><input id="lg-pass" type="password" autocomplete="current-password" required></div>
        ${UI.loginErr ? `<p class="note tb">${esc(UI.loginErr)}</p>` : ""}
        <button class="btn primary" type="submit" ${UI.busy ? "disabled" : ""}>Entrar como administrador</button>
        ${!data.isConfigured ? `<p class="note">Modo demo: cualquier email y contraseña sirven.</p>` : ""}
      </form>`;
  }
  if (!cfg()) {
    return `<h2>Configuración</h2><div class="panel"><p class="note">El torneo todavía no existe en la base. Crealo con datos iniciales y después cargá los jugadores reales.</p>
      <button class="btn primary" data-act="seed">Crear torneo</button></div>
      <button class="btn" data-act="logout" style="margin-top:16px;width:100%">Salir de administrador</button>`;
  }
  const c = cfg();
  const opt = (list, val) => list.map(([v, l]) => `<option value="${v}" ${v === val ? "selected" : ""}>${esc(l)}</option>`).join("");
  let h = `<h2>Configuración</h2><p class="sub">Los cambios se guardan todos juntos con el botón de abajo. Cambiar a o desde singles rearma los partidos de ese día.</p>
    <div class="panel"><div class="field"><label for="ttl">Nombre del torneo</label><input id="ttl" data-act="title" value="${esc(c.title)}"></div></div>
    <h2 style="font-size:19px">Bolsa de premios</h2><div class="panel">
      <div class="grid2"><div class="field"><label for="pzE">Pone cada uno ($)</label><input id="pzE" inputmode="numeric" data-act="pzentry" value="${(c.prizes?.entry ?? DEFAULT_PURSE.entry)}"></div>
        <div class="field"><label for="pzT">Equipo ganador, c/u ($)</label><input id="pzT" inputmode="numeric" data-act="pzteam" value="${(c.prizes?.teamEach ?? DEFAULT_PURSE.teamEach)}"></div>
        <div class="field"><label for="pzM1">1° medal acumulado ($)</label><input id="pzM1" inputmode="numeric" data-act="pzmedal" data-i="0" value="${(c.prizes?.medal ?? DEFAULT_PURSE.medal)[0] ?? 0}"></div>
        <div class="field"><label for="pzM2">2° medal acumulado ($)</label><input id="pzM2" inputmode="numeric" data-act="pzmedal" data-i="1" value="${(c.prizes?.medal ?? DEFAULT_PURSE.medal)[1] ?? 0}"></div></div>
      <p class="note">Si la Ryder termina empatada, lo del equipo se reparte entre todos. Si hay empate en el medal, se suman los premios de esos puestos y se dividen.</p></div>`;
  c.sessions.forEach(se => {
    const co = COURSES[se.course], f = FORMATS[se.format], ms = c.matches.filter(m => m.session === se.id);
    const nines = Object.entries(co.nines).map(([k, n]) => [k, n.name]);
    const players = side => c.players.filter(p => p.team === side).map(p => [p.id, p.name]);
    h += `<h2 style="font-size:19px">${esc(se.label)}</h2><div class="panel">
      <div class="grid2">
        <div class="field"><label for="f${se.id}">Formato</label><select id="f${se.id}" data-act="sformat" data-id="${se.id}">${opt(Object.entries(FORMATS).map(([k, v]) => [k, v.name]), se.format)}</select></div>
        <div class="field"><label for="c${se.id}">Cancha</label><select id="c${se.id}" data-act="scourse" data-id="${se.id}">${opt(Object.entries(COURSES).map(([k, v]) => [k, v.short]), se.course)}</select></div>
        <div class="field"><label for="n1${se.id}">Primeros 9</label><select id="n1${se.id}" data-act="snine" data-i="0" data-id="${se.id}">${opt(nines, se.nines[0])}</select></div>
        <div class="field"><label for="n2${se.id}">Segundos 9</label><select id="n2${se.id}" data-act="snine" data-i="1" data-id="${se.id}">${opt(nines, se.nines[1])}</select></div>
      </div>
      <p class="note">${f.desc}</p>
      <div class="grid3">
        <div class="field"><label for="t${se.id}">Tees</label><input id="t${se.id}" data-act="stee" data-id="${se.id}" value="${esc(se.tee)}"></div>
        <div class="field"><label for="cr${se.id}">Rating</label><input id="cr${se.id}" inputmode="decimal" data-act="scr" data-id="${se.id}" value="${se.cr}" class="num"></div>
        <div class="field"><label for="sl${se.id}">Slope</label><input id="sl${se.id}" inputmode="numeric" data-act="ssl" data-id="${se.id}" value="${se.slope}" class="num"></div>
      </div>
      ${f.duels ? `<div class="field"><label for="pm${se.id}">% del hándicap en los individuales</label><input id="pm${se.id}" inputmode="numeric" data-act="sdpct" data-id="${se.id}" value="${se.duelPct ?? 100}" class="num"></div>
        <div class="field"><label for="pp${se.id}">Puntos por cada individual</label><select id="pp${se.id}" data-act="sdpts" data-id="${se.id}">${opt([["0.5", "½ punto (3 por salida)"], ["1", "1 punto (5 por salida)"]], String(se.duelPts ?? 0.5))}</select></div>
        <p class="note">Cada jugador juega un individual contra cada rival (4 por salida). ${half(pointsOf(c, ms[0] || { session: se.id, a: [1, 2], b: [1, 2] }))} puntos por salida.</p>` : ""}
      ${!f.team ? `<div class="field"><label for="pc${se.id}">% del hándicap${f.duels ? " en el four-ball" : ""}</label><input id="pc${se.id}" inputmode="numeric" data-act="spct" data-id="${se.id}" value="${se.pct ?? f.defPct}" class="num"></div>` : ""}
      <div class="grid2"><div class="field"><label for="ld${se.id}">Hoyos de long drive</label><input id="ld${se.id}" data-act="sld" data-id="${se.id}" value="${(se.ld || []).join(", ")}" placeholder="ej. 7, 15"></div>
        <div class="field"><label for="ct${se.id}">Hoyos de closest</label><input id="ct${se.id}" data-act="sctp" data-id="${se.id}" value="${(se.ctp || []).join(", ")}" placeholder="ej. 4, 16"></div></div>
      <label class="check lockcheck"><input type="checkbox" id="lk${se.id}" data-act="slock" data-id="${se.id}" ${se.locked ? "checked" : ""}> 🔒 Día cerrado: nadie puede cambiar los golpes de este día</label>
      <label class="check"><input type="checkbox" id="ok${se.id}" data-act="sconf" data-id="${se.id}" ${se.confirmed ? "checked" : ""}> Rating, slope y tarjeta confirmados con el club</label>
      ${!se.confirmed ? `<p class="note warn"><span class="chip warn">A confirmar</span> Mientras no esté confirmado, el hándicap y el stroke index son provisorios.</p>` : ""}
      <button class="btn sm" data-act="cardedit" data-id="${se.id}">${UI.cardEdit === se.id ? "Cerrar tarjeta" : "Editar tarjeta (par y stroke index)"}</button>
      ${UI.cardEdit === se.id ? cardEditor(se) : ""}
      <div class="pairs"><div class="pair"><span class="chip ta">${esc(teamName("A"))}</span><span></span><span class="chip tb" style="justify-self:end">${esc(teamName("B"))}</span></div>
      ${ms.map((m, mi) => `<div class="pair">
        <div class="col A">${m.a.map((id, j) => `<select id="pa${m.id}${j}" aria-label="Partido ${mi + 1} ${esc(teamName("A"))}" data-act="pair" data-m="${m.id}" data-s="a" data-j="${j}">${opt(players("A"), id)}</select>`).join("")}</div>
        <span class="mid">PIN<b class="num">${esc(m.pin)}</b></span>
        <div class="col B">${m.b.map((id, j) => `<select id="pb${m.id}${j}" aria-label="Partido ${mi + 1} ${esc(teamName("B"))}" data-act="pair" data-m="${m.id}" data-s="b" data-j="${j}">${opt(players("B"), id)}</select>`).join("")}</div>
      </div>`).join("")}</div>
    </div>`;
  });
  return h + `<button class="btn" data-act="logout" style="margin-top:24px;width:100%">Salir de administrador</button>`;
}
function cardEditor(se) {
  const holes = holeList(se), sis = holes.map(h => h.si);
  const dup = si => sis.filter(x => x === si).length > 1 || si < 1 || si > 18;
  return `<p class="note">Copiá la tarjeta oficial de esta combinación de nueves. El stroke index va de 1 a 18 sin repetir.</p>
    <div class="tw"><table><thead><tr><th>Hoyo</th><th>Par</th><th>SI</th></tr></thead><tbody>
    ${holes.map((h, i) => `<tr><td><b class="num">${h.n}</b></td>
      <td><input id="hp${se.id}${i}" inputmode="numeric" data-act="hpar" data-id="${se.id}" data-i="${i}" value="${h.par}" aria-label="Par hoyo ${h.n}"></td>
      <td><input id="hs${se.id}${i}" inputmode="numeric" data-act="hsi" data-id="${se.id}" data-i="${i}" value="${h.si}" class="${dup(h.si) ? "bad" : ""}" aria-label="SI hoyo ${h.n}"></td></tr>`).join("")}
    <tr class="tot"><td>Total</td><td class="num">${holes.reduce((a, h) => a + h.par, 0)}</td><td></td></tr></tbody></table></div>`;
}

// ---------- Render ----------
function render() {
  const app = document.getElementById("app");
  if (!LOADED) { app.innerHTML = `<div class="empty">Cargando…</div>`; return; }
  app.innerHTML = UI.view === "wrap" ? viewWrapped() : UI.view === "match" ? viewMatch() : UI.view === "medal" ? viewMedal() : UI.view === "premios" ? viewPremios() : UI.view === "players" ? viewPlayers() : UI.view === "settings" ? viewSettings() : viewBoard();
  const tab = UI.view === "match" ? "board" : UI.view === "wrap" ? "players" : UI.view;
  const ov = document.getElementById("overlay");
  // Aparece sola la primera vez, solo en el Tablero (no tapa la configuración del admin).
  ov.innerHTML = (UI.mcard && cfg()) ? medalCardSheet() : (UI.who || (ME === null && CFG && UI.view === "board")) ? whoSheet() : "";
  document.getElementById("bottom").innerHTML =
    (ST.error ? `<div class="toast"><span>${esc(ST.error)}</span><button class="btn sm" data-act="dismiss">OK</button></div>` : "") +
    (DRAFT ? `<div class="savebar"><span>Cambios sin guardar</span><button class="btn sm" data-act="discard">Descartar</button><button class="btn sm primary" data-act="save">Guardar</button></div>` : "") +
    (UI.view === "wrap" ? "" : `<nav class="tabs">${[["board", "Tablero"], ["medal", "Medal"], ["premios", "Premios"], ["players", "Jugadores"], ["settings", "Config."]]
      .map(([v, l]) => `<button data-act="tab" data-v="${v}" ${tab === v ? 'aria-current="page"' : ""}>${l}</button>`).join("")}</nav>`);
}

// ---------- ¿Quién sos? ----------
function whoSheet() {
  const btn = p => `<button class="who ${p.team === "A" ? "ta" : "tb"}" data-act="iam" data-v="${p.id}" aria-pressed="${ME === p.id}">${esc(p.name)}</button>`;
  return `<div class="sheetbg"><div class="sheet" role="dialog" aria-label="¿Quién sos?"><h2>¿Quién sos?</h2>
    <p class="sub">Te mostramos tu partido arriba de todo y lo resaltamos en la lista. Queda guardado en este celular.</p>
    ${["A", "B"].map(sd => `<h3 class="${sd === "A" ? "ta" : "tb"}">${esc(teamName(sd))}</h3><div class="whogrid">${cfg().players.filter(p => p.team === sd).map(btn).join("")}</div>`).join("")}
    <button class="btn" data-act="iam" data-v="none" style="width:100%;margin-top:12px">Solo estoy mirando</button></div></div>`;
}

// ---------- Ryder Wrapped ----------
function viewWrapped() {
  const c = cfg(), ids = c.players.map(p => p.id), i = Math.max(0, ids.indexOf(UI.wrap));
  const w = wrapped(c, SCORES, ids[i]), team = w.p.team, tn = teamName(team);
  const tp = n => n === 0 ? "E" : n > 0 ? "+" + n : String(n);
  const best = w.best ? `${scoreName(w.best.toPar)} en el ${w.best.hole}` : "—";
  return `<div class="wrapnav"><button class="btn sm" data-act="tab" data-v="players">‹ Volver</button>
      <span><button class="btn sm" data-act="wrap" data-v="${ids[(i - 1 + ids.length) % ids.length]}" aria-label="Anterior">‹</button>
      <button class="btn sm" data-act="wrap" data-v="${ids[(i + 1) % ids.length]}" aria-label="Siguiente">›</button></span></div>
    <article class="wrapped t${team}">
      <p class="wkick">${esc(c.title)} · Wrapped</p>
      <h1 class="wname">${esc(w.p.name)}</h1>
      <p class="wteam">${esc(tn)} · ${esc(w.title)}</p>
      <div class="wbig"><b class="num">${half(w.points) || 0}</b><span>punto${w.points === 1 ? "" : "s"} para ${esc(tn)}</span>
        <small class="num">${w.won} ganado${w.won === 1 ? "" : "s"} · ${w.halved} empatado${w.halved === 1 ? "" : "s"} · ${w.lost} perdido${w.lost === 1 ? "" : "s"}</small></div>
      <div class="wgrid">
        <div><small>Tu mejor hoyo</small><b>${best}</b>${w.best ? `<span>${w.best.gross} golpes en un par ${w.best.par} · ${esc(w.best.where)}</span>` : "<span>Todavía sin hoyos</span>"}</div>
        <div><small>Racha de pares o mejor</small><b class="num">${w.streak}</b><span>hoyo${w.streak === 1 ? "" : "s"} seguidos</span></div>
        <div><small>Golpes que te regalaron</small><b class="num">${w.gifts}</b><span>${w.giftsDetail.length ? w.giftsDetail.map(g => `${g.n} en ${esc(g.what)}`).join(" · ") : "ni uno: jugaste sin ventaja"}</span></div>
        <div><small>Birdies netos</small><b class="num">${w.birdiesNet}</b><span>${w.parsOrBetter} hoyos en par o mejor de ${w.holes}</span></div>
      </div>
      ${w.insights.length ? `<div class="wins"><small>Revelaciones</small><ul>${w.insights.map(i => `<li><span>${i.icon}</span><p>${esc(i.text)}</p></li>`).join("")}</ul></div>` : ""}
      <div class="wbeat"><small>A quién le ganaste</small>
        <p>${w.beatenList.length ? w.beatenList.map(b => `${esc(b.name)}${b.n > 1 ? ` ×${b.n}` : ""}`).join(" · ") : "A nadie… todavía 😅"}</p></div>
      <p class="wfoot">Ryder Santo Domingo · Chile 2026</p>
    </article>
    <p class="banner">Sacale una captura y mandala al grupo 📸</p>`;
}

// ---------- Eventos ----------
document.addEventListener("click", e => {
  const b = e.target.closest("button[data-act]"); if (!b || b.disabled) return;
  const a = b.dataset.act;
  if (a === "tab") { UI.view = b.dataset.v; UI.confirm = null; scrollTo(0, 0); }
  else if (a === "board") UI.view = "board";
  else if (a === "open") {
    UI.view = "match"; UI.match = b.dataset.id; UI.mtab = "hole"; UI.pinErr = false; UI.confirm = null;
    UI.hole = Math.min(18, st(cfg().matches.find(x => x.id === UI.match)).played + 1); scrollTo(0, 0);
  }
  else if (a === "mtab") UI.mtab = b.dataset.v;
  else if (a === "mses") UI.medalSes = b.dataset.v;
  else if (a === "mcard") { UI.mcard = b.dataset.v; UI.mcardSes = b.dataset.s || null; }
  else if (a === "mcardses") UI.mcardSes = b.dataset.v;
  else if (a === "mcardclose") { UI.mcard = null; UI.mcardSes = null; }
  else if (a === "pses") UI.premSes = b.dataset.v;
  else if (a === "whoami") UI.who = true;
  else if (a === "confetti") { confetti(); return; }
  else if (a === "iam") { setMe(b.dataset.v); UI.who = false; }
  else if (a === "wrap") { UI.view = "wrap"; UI.wrap = b.dataset.v; scrollTo(0, 0); }
  else if (a === "hole") UI.hole = Math.max(1, Math.min(18, +b.dataset.n));
  else if (a === "unlock") {
    const m = cfg().matches.find(x => x.id === UI.match), v = document.getElementById("pin-input").value.trim();
    if (v === m.pin) { setPin(m.id, v); UI.pinErr = false; } else UI.pinErr = true;
  }
  else if (a === "inc" || a === "pick") {
    const m = cfg().matches.find(x => x.id === UI.match); if (!canScore(m)) return;
    const hole = holeList(sesOf(m))[UI.hole - 1], k = b.dataset.k;
    const cur = SCORES[m.id]?.["h" + hole.n]?.[k];
    let v;
    if (a === "pick") v = cur === "X" ? null : "X";
    else v = typeof cur !== "number" ? hole.par : Math.max(1, Math.min(15, cur + +b.dataset.d));
    // Actualización optimista: se ve al instante aunque no haya señal.
    const s = SCORES[m.id] = SCORES[m.id] || {}, hk = s["h" + hole.n] = { ...(s["h" + hole.n] || {}) };
    if (v === null) delete hk[k]; else hk[k] = v;
    data.setScore(m.id, hole.n, k, v);
  }
  else if (a === "ask") UI.confirm = b.dataset.v;
  else if (a === "noconfirm") UI.confirm = null;
  else if (a === "clear") { data.clearMatch(b.dataset.id); UI.confirm = null; }
  else if (a === "dismiss") ST.error = null;
  else if (a === "discard") DRAFT = null;
  else if (a === "save") {
    const d = DRAFT; DRAFT = null; CFG = d;
    data.saveConfig(d).catch(err => { ST.error = "No se pudo guardar: " + (err.code || err.message); render(); });
  }
  else if (a === "seed") { DRAFT = seedConfig(); }
  else if (a === "cardedit") UI.cardEdit = UI.cardEdit === b.dataset.id ? null : b.dataset.id;
  else if (a === "logout") { DRAFT = null; data.adminLogout(); }
  else return;
  render();
});

document.addEventListener("submit", async e => {
  if (e.target.id !== "login") return;
  e.preventDefault();
  // Leer los campos ANTES de redibujar: render() reemplaza el formulario
  // por uno nuevo y los campos quedarían vacíos.
  const email = document.getElementById("lg-email").value.trim();
  const pass = document.getElementById("lg-pass").value;
  UI.busy = true; UI.loginErr = null; render();
  try { await data.adminLogin(email, pass); }
  catch (err) {
    // Traducimos el código de Firebase a una explicación concreta.
    const msgs = {
      "auth/invalid-credential": "Email o contraseña incorrectos.",
      "auth/wrong-password": "Contraseña incorrecta.",
      "auth/user-not-found": "No existe un usuario con ese email en Firebase.",
      "auth/invalid-email": "El email no tiene un formato válido.",
      "auth/operation-not-allowed": "El acceso con email y contraseña no está habilitado en Firebase (Authentication > Método de acceso).",
      "auth/unauthorized-domain": "Este sitio no está en los dominios autorizados de Firebase (Authentication > Configuración).",
      "auth/too-many-requests": "Demasiados intentos fallidos. Esperá unos minutos y probá de nuevo.",
      "auth/network-request-failed": "No hay conexión con Firebase. Revisá internet."
    };
    UI.loginErr = (msgs[err.code] || "No se pudo entrar.") + ` (código: ${err.code || err.message})`;
  }
  UI.busy = false; render();
});

document.addEventListener("change", e => {
  const el = e.target, a = el.dataset.act; if (!a) return;
  if (a === "chalp" || a === "chald") {
    const m = cfg().matches.find(x => x.id === UI.match); if (!m || !canScore(m)) return;
    const field = el.dataset.t + el.dataset.n, cur = (SCORES[extraId(m.id)] || {})[field] || {};
    let v;
    if (a === "chalp") v = el.value ? { pid: el.value, ...(typeof cur.d === "number" ? { d: cur.d } : {}) } : null;
    else { const d = parseFloat(el.value.replace(",", ".")); v = cur.pid ? { pid: cur.pid, ...(d >= 0 && d < 700 ? { d } : {}) } : null; }
    const x = SCORES[extraId(m.id)] = { ...(SCORES[extraId(m.id)] || {}) };
    if (v === null) delete x[field]; else x[field] = v;
    data.setExtra(extraId(m.id), field, v); render(); return;
  }
  if (!ST.admin) return;
  const num = v => parseFloat(String(v).replace(",", "."));
  edit(d => {
    const se = d.sessions.find(x => x.id === el.dataset.id);
    if (a === "title") d.title = el.value.trim() || d.title;
    else if (a === "pzentry" || a === "pzteam" || a === "pzmedal") {
      const v = parseInt(el.value.replace(/[^\d]/g, ""), 10);
      if (!isNaN(v) && v >= 0) {
        d.prizes = { ...DEFAULT_PURSE, ...(d.prizes || {}) }; d.prizes.medal = [...d.prizes.medal];
        if (a === "pzentry") d.prizes.entry = v; else if (a === "pzteam") d.prizes.teamEach = v; else d.prizes.medal[+el.dataset.i] = v;
      }
    }
    else if (a === "sformat") {
      const old = FORMATS[se.format].size; se.format = el.value;
      if (FORMATS[se.format].defPct) se.pct = FORMATS[se.format].defPct; else delete se.pct;
      if (FORMATS[se.format].size !== old) {
        const tag = Date.now().toString(36).slice(-4);   // ids nuevos: no mezclar con resultados viejos
        const fresh = defaultMatches(d, se).map(m => ({ ...m, id: m.id + tag }));
        d.matches = d.matches.filter(m => m.session !== se.id).concat(fresh);
      }
    }
    else if (a === "scourse") { se.course = el.value; const k = Object.keys(COURSES[se.course].nines); se.nines = [k[0], k[1]]; delete se.holes; se.confirmed = false; }
    else if (a === "snine") { se.nines[+el.dataset.i] = el.value; delete se.holes; se.confirmed = false; }
    else if (a === "stee") se.tee = el.value.trim() || se.tee;
    else if (a === "scr") { const v = num(el.value); if (v > 50 && v < 85) se.cr = v; }
    else if (a === "ssl") { const v = parseInt(el.value); if (v >= 55 && v <= 155) se.slope = v; }
    else if (a === "sdpts") se.duelPts = parseFloat(el.value);
    else if (a === "sld") se.ld = parseHoles(el.value);
    else if (a === "sctp") se.ctp = parseHoles(el.value);
    else if (a === "sdpct") { const v = parseInt(el.value); if (v > 0 && v <= 100) se.duelPct = v; }
    else if (a === "spct") { const v = parseInt(el.value); if (v > 0 && v <= 100) se.pct = v; }
    else if (a === "sconf") se.confirmed = el.checked;
    else if (a === "slock") se.locked = el.checked;
    else if (a === "hpar" || a === "hsi") {
      if (!se.holes) se.holes = holeList(se).map(h => ({ par: h.par, si: h.si }));
      const v = parseInt(el.value);
      if (a === "hpar" && v >= 3 && v <= 6) se.holes[+el.dataset.i].par = v;
      if (a === "hsi" && v >= 1 && v <= 18) se.holes[+el.dataset.i].si = v;
    }
    else if (a === "pair") { const m = d.matches.find(x => x.id === el.dataset.m); m[el.dataset.s][+el.dataset.j] = el.value; }
    else if (a === "pname") { const p = d.players.find(x => x.id === el.dataset.id); p.name = el.value.trim() || p.name; }
    else if (a === "pidx") { const v = num(el.value); if (!isNaN(v) && v >= -5 && v <= 54) d.players.find(x => x.id === el.dataset.id).index = v; }
    else if (a === "tname") d.teams[el.dataset.side].name = el.value.trim() || d.teams[el.dataset.side].name;
  });
});

// ---------- Arranque ----------
// Si llegan datos nuevos mientras alguien escribe en un campo, esperamos
// a que termine para no borrarle lo que está tipeando.
let pendingRender = false;
function softRender() {
  const ae = document.activeElement;
  if (ae && (ae.tagName === "INPUT" || ae.tagName === "SELECT")) { pendingRender = true; return; }
  render();
}
document.addEventListener("focusout", () => { if (pendingRender) { pendingRender = false; setTimeout(render, 0); } });

render();
data.start({
  onConfig: c => { CFG = c; LOADED = true; softRender(); },
  onScores: s => { SCORES = s; softRender(); },
  onStatus: s => { ST = { ...ST, ...s }; softRender(); }
});
if ("serviceWorker" in navigator) navigator.serviceWorker.register("sw.js").catch(() => {});

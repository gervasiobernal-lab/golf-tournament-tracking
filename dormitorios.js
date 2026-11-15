// dormitorios.js — Campeonato Dormitorios: ranking, fecha en vivo y carga de tarjeta.
import { firebaseConfig, ADMIN_EMAIL } from "./firebase-config.js";
import { ranking, countback, seedClasif, DEFAULT_HOLES, strokesOn, liveSummary,
         DEFAULT_COURSE, courseHcp, parseIndex, fmtIndex, fmtHcp, norm } from "./clasif.js";

const SDK = "https://www.gstatic.com/firebasejs/10.12.2";
// ?demo en la dirección: guarda solo en este navegador (para probar sin tocar la base).
const DEMO = String(firebaseConfig.apiKey).startsWith("PEGAR") || location.search.includes("demo");
// Las tarjetas hoyo por hoyo se guardan en la colección "scores" (la misma de la Ryder),
// con id "dorm-<fecha>-<jugador>" y campos h1..h18.
const cardId = (f, p) => `dorm-${f}-${p}`;

let DATA = null, DRAFT = null, LOADED = false, LIVE = {};
const ST = { admin: false, error: null, loginErr: null, busy: false, online: navigator.onLine, pending: 0 };
const UI = { tab: "rank", fecha: null, hole: 1, me: null, holesEdit: false, peek: null, peekF: null };
try { UI.me = localStorage.getItem("dorm-me"); } catch (e) {}
const cur = () => DRAFT || DATA;
const courseOf = d => ({ ...DEFAULT_COURSE, ...(d?.course || {}) });
// Index del jugador para esa fecha (cada fecha guarda el suyo) y su hándicap de cancha.
const indexFor = (p, f) => typeof p.index?.[f] === "number" ? p.index[f] : null;
const hcpFor = (d, p, f) => { const i = indexFor(p, f); return i === null ? null : courseHcp(i, courseOf(d), holesOf(d).reduce((a, h) => a + h.par, 0)); };
const holesOf = d => (Array.isArray(d?.holes) && d.holes.length === 18) ? d.holes : DEFAULT_HOLES;
const esc = t => String(t ?? "").replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
const toPar = n => n === null || n === undefined ? "–" : n === 0 ? "E" : (n > 0 ? "+" + n : String(n));
let F, A, db, auth;

// ---------- Datos ----------
async function start() {
  if (DEMO) {
    try { DATA = JSON.parse(localStorage.getItem("dorm-demo")); LIVE = JSON.parse(localStorage.getItem("dorm-demo-live")) || {}; } catch (e) {}
    LOADED = true; render(); return;
  }
  const appMod = await import(`${SDK}/firebase-app.js`);
  F = await import(`${SDK}/firebase-firestore.js`);
  A = await import(`${SDK}/firebase-auth.js`);
  const app = appMod.initializeApp(firebaseConfig);
  db = F.initializeFirestore(app, { localCache: F.persistentLocalCache({ tabManager: F.persistentMultipleTabManager() }) });
  auth = A.getAuth(app);
  let subscribed = false;
  A.onAuthStateChanged(auth, u => {
    if (!u) { A.signInAnonymously(auth).catch(() => {}); return; }
    ST.admin = !u.isAnonymous && u.email === ADMIN_EMAIL;
    // Nos suscribimos recién con sesión iniciada (si no, Firebase rechaza y no reintenta).
    if (!subscribed) { subscribed = true; subscribe(); }
    softRender();
  });
}
function subscribe() {
  F.onSnapshot(F.doc(db, "torneo", "clasificacion"),
    s => { DATA = s.exists() ? s.data() : null; LOADED = true; ST.error = null; softRender(); },
    e => { ST.error = "No se pudo leer la clasificación (" + e.code + "). Recargá la página."; LOADED = true; softRender(); });
  F.onSnapshot(F.collection(db, "scores"), { includeMetadataChanges: true }, snap => {
    const live = {}; let pending = 0;
    snap.forEach(d => { if (d.id.startsWith("dorm-")) { live[d.id] = d.data(); if (d.metadata.hasPendingWrites) pending++; } });
    LIVE = live; ST.pending = pending; softRender();
  }, e => { ST.error = "No se pudieron leer las tarjetas (" + e.code + ")."; softRender(); });
}
async function save(d) {
  if (DEMO) { DATA = structuredClone(d); try { localStorage.setItem("dorm-demo", JSON.stringify(d)); } catch (e) {} return; }
  await F.setDoc(F.doc(db, "torneo", "clasificacion"), JSON.parse(JSON.stringify(d)));
}
function setHole(fecha, pid, hole, value) {
  const id = cardId(fecha, pid);
  const c = LIVE[id] = { ...(LIVE[id] || {}) };       // se ve al instante, aun sin señal
  if (value === null) delete c["h" + hole]; else c["h" + hole] = value;
  if (DEMO) { try { localStorage.setItem("dorm-demo-live", JSON.stringify(LIVE)); } catch (e) {} return; }
  F.setDoc(F.doc(db, "scores", id), { ["h" + hole]: value === null ? F.deleteField() : value }, { merge: true })
    .catch(e => { ST.error = "No se guardó el golpe (" + e.code + ")."; render(); });
}
async function login(email, pass) {
  if (DEMO) { ST.admin = true; return; }
  await A.signInWithEmailAndPassword(auth, email, pass);
}
async function logout() { if (DEMO) { ST.admin = false; return; } await A.signOut(auth); }

// Fecha por defecto: la de hoy (dd/mm) si existe; si no, la primera sin resultados.
function defaultFecha(d) {
  const t = new Date(), today = String(t.getDate()).padStart(2, "0") + "/" + String(t.getMonth() + 1).padStart(2, "0");
  return (d.fechas.find(f => f.label === today) ||
          d.fechas.find(f => !d.players.some(p => typeof p.cards?.[f.id] === "number")) ||
          d.fechas[d.fechas.length - 1]).id;
}

// Jugadores con las tarjetas oficiales + las completas en vivo (provisorias).
function effective(d) {
  const holes = holesOf(d);
  return d.players.map(p => {
    const cards = { ...(p.cards || {}) }, prov = {}, cb = {};
    d.fechas.forEach(f => {
      const card = LIVE[cardId(f.id, p.id)], hcp = hcpFor(d, p, f.id);
      const s = liveSummary(card, hcp, holes);
      if (s.net18 === null) return;
      // La tarjeta hoyo por hoyo sirve para el desempate si coincide con el neto oficial
      // (o si todavía no hay oficial y cuenta como provisoria).
      if (typeof cards[f.id] === "number") { if (cards[f.id] === s.net18) cb[f.id] = countback(card, hcp, holes); return; }
      cards[f.id] = s.net18; prov[f.id] = true; cb[f.id] = countback(card, hcp, holes);
    });
    return { ...p, cards, prov, cb };
  });
}

// ---------- Vistas ----------
const ord = n => n + "º";
function header(rk, d) {
  const played = d.fechas.filter(f => rk.some(p => typeof p.cards?.[f.id] === "number"));
  const next = d.fechas.find(f => !played.includes(f));
  const top = rk[0];
  const conn = DEMO ? "Modo demo" : !ST.online ? `Sin señal${ST.pending ? ` · ${ST.pending} por enviar` : ""}` : ST.pending ? "Enviando…" : "En vivo";
  return `<section class="board">
    <div class="boardtop"><span class="eyebrow">${esc(d.sede)}</span><span class="conn ${ST.online ? "" : "off"}">${conn}</span></div>
    <h1 class="dtitle">${esc(d.title)}</h1>
    <p class="dsub">El ranking define el orden de elección de camas en Chile.</p>
    <div class="fechas">${d.fechas.map((f, i) => `<span class="fecha ${played.includes(f) ? "done" : f === next ? "next" : ""}">
      <small>Fecha ${i + 1}</small><b class="num">${esc(f.label)}</b><small>${played.includes(f) ? "con tarjetas" : f === next ? "próxima" : "pendiente"}</small></span>`).join("")}</div>
    ${top && top.best !== undefined ? `<p class="lead">🛏️ <b>${esc(top.name)}</b> elige primero${top.tie ? " (empatado)" : ""} con <b class="num">${top.best}</b> neto</p>` : ""}
  </section>
  <nav class="dtabs" role="tablist">${[["rank", "Ranking"], ["live", "Fecha en vivo"], ["card", "Mi tarjeta"]]
    .map(([k, l]) => `<button role="tab" data-act="tab" data-v="${k}" aria-selected="${UI.tab === k}">${l}</button>`).join("")}</nav>`;
}
function rowView(p, d) {
  const chips = d.fechas.map(f => {
    const v = p.cards?.[f.id], has = typeof v === "number";
    return `<span class="card ${has ? (v === p.best ? "best" : "") : "none"} ${p.prov?.[f.id] ? "prov" : ""}" title="Fecha ${esc(f.label)}${p.prov?.[f.id] ? " (provisoria)" : ""}">
      <small>${esc(f.label)}${p.prov?.[f.id] ? "*" : ""}</small><b class="num">${has ? v : "–"}</b></span>`;
  }).join("");
  const sub = p.best === undefined ? "Sin tarjeta todavía"
    : p.behind === 0 ? (p.pos === 1 ? "Puntero" : "Igual al puntero")
    : `a ${p.behind} golpe${p.behind > 1 ? "s" : ""} del puntero`;
  return `<li class="rrow ${p.best === undefined ? "nocard" : ""} ${p.pos <= 3 && p.best !== undefined ? "podio" : ""}">
    <span class="rpos num">${ord(p.pos)}</span>
    <div class="rmain"><div class="rname">${esc(p.name)} ${p.tie ? '<span class="chip warn">Empate</span>' : p.tieResolved ? '<span class="chip">Por sorteo</span>' : p.tb ? `<span class="chip">Desempate</span>` : ""}</div>
      <div class="rsub">${sub}</div>${p.tbText ? `<div class="rtb">Desempate · ${esc(p.tbText)}</div>` : ""}<div class="cards">${chips}</div>
      <button class="peekbtn" data-act="peek" data-v="${p.id}">Ver tarjeta ›</button></div>
    <span class="rbest num">${p.best ?? "–"}</span></li>`;
}
function viewRanking(d, rk) {
  const anyProv = rk.some(p => Object.keys(p.prov || {}).length);
  return `<h2>Orden de elección</h2>
    <p class="sub">Cuenta solo la mejor tarjeta neta de las ${d.fechas.length} fechas. Desempate sobre esa vuelta, como en medal play: últimos 9 hoyos, últimos 6, últimos 3 y hoyo 18, en neto (con ½, ⅓, ⅙ y 1/18 del hándicap).</p>
    <ol class="rank">${rk.map(p => rowView(p, d)).join("")}</ol>
    ${anyProv ? `<p class="note" style="margin-top:10px">* Tarjeta cargada hoyo por hoyo, provisoria hasta que el admin la confirme.</p>` : ""}
    ${rk.some(p => p.tie) ? `<p class="note warn" style="margin-top:10px">Los empates que no se pueden desempatar (iguales en todos los tramos, o con la mejor vuelta sin cargar hoyo por hoyo) se definen por sorteo.</p>` : ""}`;
}
function fechaPicker(d) {
  return `<div class="fpick">${d.fechas.map(f => `<button data-act="fecha" data-v="${f.id}" aria-pressed="${UI.fecha === f.id}">${esc(f.label)}</button>`).join("")}</div>`;
}
function viewLive(d) {
  const holes = holesOf(d), f = d.fechas.find(x => x.id === UI.fecha);
  const rows = d.players.map(p => ({ p, s: liveSummary(LIVE[cardId(UI.fecha, p.id)], hcpFor(d, p, UI.fecha), holes) }))
    .filter(r => r.s.thru > 0)
    .sort((a, b) => (a.s.netToPar ?? 999) - (b.s.netToPar ?? 999) || b.s.thru - a.s.thru || a.s.grossToPar - b.s.grossToPar);
  const waiting = d.players.filter(p => !rows.some(r => r.p.id === p.id));
  return `<h2>Fecha ${esc(f.label)} en vivo</h2>${fechaPicker(d)}
    <p class="sub">Neto respecto del par en los hoyos jugados. Se actualiza solo a medida que cada uno carga su tarjeta.</p>
    ${rows.length ? `<div class="tw"><table class="lb"><thead><tr><th></th><th style="text-align:left">Jugador</th><th>Hoyos</th><th>Gross</th><th>Neto</th></tr></thead><tbody>
      ${rows.map((r, i) => `<tr><td class="num">${i + 1}</td><td style="text-align:left"><button class="peekname" data-act="peek" data-v="${r.p.id}">${esc(r.p.name)}</button>${hcpFor(d, r.p, UI.fecha) === null ? '<br><small class="tb">falta index</small>' : `<br><small>hcp ${fmtHcp(hcpFor(d, r.p, UI.fecha))}</small>`}</td>
        <td class="num">${r.s.thru === 18 ? "F" : r.s.thru}</td><td class="num">${r.s.gross} <small>(${toPar(r.s.grossToPar)})</small></td>
        <td class="num big ${r.s.netToPar < 0 ? "under" : ""}">${toPar(r.s.netToPar)}${r.s.net18 !== null ? ` <small>(${r.s.net18})</small>` : ""}</td></tr>`).join("")}
    </tbody></table></div>
    <p class="note" style="margin-top:6px">"F" = terminó los 18; entre paréntesis, su neto total. Tocá un nombre para ver su tarjeta.</p>` :
    `<div class="panel"><p class="note">Todavía nadie cargó hoyos en esta fecha. Entrá a <b>Mi tarjeta</b> para empezar.</p></div>`}
    ${waiting.length ? `<p class="note" style="margin-top:10px">Sin cargar: ${waiting.map(p => esc(p.name)).join(", ")}</p>` : ""}`;
}
// Tarjeta hoyo por hoyo de cualquier jugador, para que todos puedan controlar.
function peekSheet(d, rk) {
  const p = d.players.find(x => x.id === UI.peek); if (!p) return "";
  const holes = holesOf(d), eff = rk.find(x => x.id === p.id) || {};
  // Fecha a mostrar: la elegida, o la de su mejor vuelta, o la primera con hoyos cargados.
  const withHoles = d.fechas.filter(f => Object.keys(LIVE[cardId(f.id, p.id)] || {}).length);
  const bestF = d.fechas.find(f => eff.cards?.[f.id] === eff.best && eff.best !== undefined);
  const fid = UI.peekF || (bestF && withHoles.includes(bestF) ? bestF.id : withHoles[0]?.id || d.fechas[0].id);
  const f = d.fechas.find(x => x.id === fid), card = LIVE[cardId(fid, p.id)] || {};
  const hcp = hcpFor(d, p, fid), idx = indexFor(p, fid), s = liveSummary(card, hcp, holes);
  const official = p.cards?.[fid], isBest = eff.best !== undefined && eff.cards?.[fid] === eff.best;
  const tabs = d.fechas.map(x => `<button data-act="peekf" data-v="${x.id}" aria-pressed="${x.id === fid}">${esc(x.label)}</button>`).join("");
  let body;
  if (!s.thru) {
    body = `<div class="panel"><p class="note">${typeof official === "number" ? `Esta fecha no se cargó hoyo por hoyo. Neto oficial: <b>${official}</b>.` : "No jugó o no cargó esta fecha."}</p></div>`;
  } else {
    let gi = 0, ni = 0, gv = 0, nv = 0;
    const row = (h, i) => {
      const v = card["h" + (i + 1)], k = hcp !== null ? strokesOn(hcp, h.si) : 0, has = typeof v === "number";
      if (has) { if (i < 9) { gi += v; ni += v - k; } else { gv += v; nv += v - k; } }
      const cls = has ? (v - h.par <= -1 ? "bird" : v - h.par >= 2 ? "dbl" : "") : "";
      const cb = isBest && eff.tbText ? (i >= 15 ? "cb3" : i >= 12 ? "cb6" : i >= 9 ? "cb9" : "") : "";
      return `<tr class="${cb}"><td><b class="num">${i + 1}</b></td><td class="num">${h.par}</td><td class="num">${h.si}</td>
        <td class="dots">${k > 0 ? "●".repeat(k) : k < 0 ? "−1" : ""}</td>
        <td class="num g ${cls}">${has ? v : "–"}</td><td class="num">${has ? v - k : ""}</td></tr>`;
    };
    const rows1 = holes.slice(0, 9).map((h, i) => row(h, i)).join(""), rows2 = holes.slice(9).map((h, i) => row(h, i + 9)).join("");
    const par1 = holes.slice(0, 9).reduce((a, h) => a + h.par, 0), par2 = holes.slice(9).reduce((a, h) => a + h.par, 0);
    body = `<div class="tw"><table class="sc"><thead><tr><th>Hoyo</th><th>Par</th><th>Hcp</th><th>Recibe</th><th>Gross</th><th>Neto</th></tr></thead><tbody>
      ${rows1}<tr class="tot"><td>Ida</td><td class="num">${par1}</td><td></td><td></td><td class="num">${gi}</td><td class="num">${hcp !== null ? ni : ""}</td></tr>
      ${rows2}<tr class="tot"><td>Vuelta</td><td class="num">${par2}</td><td></td><td></td><td class="num">${gv}</td><td class="num">${hcp !== null ? nv : ""}</td></tr>
      <tr class="tot big"><td>Total</td><td class="num">${par1 + par2}</td><td></td><td></td><td class="num">${s.gross}</td><td class="num">${s.net18 ?? (hcp !== null ? `${toPar(s.netToPar)}` : "–")}</td></tr>
      </tbody></table></div>
      ${s.thru < 18 ? `<p class="note">Lleva ${s.thru} hoyos cargados.</p>` : ""}
      ${typeof official === "number" && s.net18 !== null && official !== s.net18 ? `<p class="note warn">Ojo: el neto oficial cargado por el admin es <b>${official}</b> y la tarjeta hoyo por hoyo da <b>${s.net18}</b>.</p>` : ""}
      ${isBest && eff.tbText ? `<p class="note">Es su mejor vuelta. Desempate · ${esc(eff.tbText)}. Marcados a la izquierda: últimos 9, 6 y 3 hoyos.</p>` : ""}
      <p class="note"><span class="bird legend">birdie o mejor</span> <span class="dbl legend">doble bogey o peor</span> · ● golpe recibido en el hoyo</p>`;
  }
  return `<div class="sheetbg" data-act="peekclose"><div class="sheet" role="dialog" aria-label="Tarjeta de ${esc(p.name)}">
    <div class="shead"><div><h2>${esc(p.name)}</h2><p class="sub">Fecha ${esc(f.label)}${idx !== null ? ` · index ${fmtIndex(idx)} · hcp ${fmtHcp(hcp)}` : " · sin index"}${typeof official === "number" ? ` · neto oficial ${official}` : ""}</p></div>
      <button class="btn sm" data-act="peekclose">Cerrar</button></div>
    <div class="fpick">${tabs}</div>${body}</div></div>`;
}
function viewCard(d) {
  const holes = holesOf(d);
  const opts = `<option value="">Elegí tu nombre…</option>` + d.players.map(p => `<option value="${p.id}" ${UI.me === p.id ? "selected" : ""}>${esc(p.name)}</option>`).join("");
  let h = `<h2>Mi tarjeta</h2>
    <div class="panel"><div class="field"><label for="me">¿Quién sos?</label><select id="me" data-act="me">${opts}</select></div>${fechaPicker(d)}</div>`;
  const p = d.players.find(x => x.id === UI.me);
  if (!p) return h;
  const hcp = hcpFor(d, p, UI.fecha), idx = indexFor(p, UI.fecha);
  const card = LIVE[cardId(UI.fecha, p.id)] || {}, s = liveSummary(card, hcp, holes);
  const hole = holes[UI.hole - 1], g = card["h" + UI.hole], k = hcp !== null ? strokesOn(hcp, hole.si) : 0;
  h += `<div class="mysum"><span><small>Hoyos</small><b class="num">${s.thru}</b></span><span><small>Gross</small><b class="num">${s.gross || "–"}</b></span>
      <span><small>Neto vs par</small><b class="num">${toPar(s.netToPar)}</b></span><span><small>Hcp${idx !== null ? ` (ix ${fmtIndex(idx)})` : ""}</small><b class="num">${fmtHcp(hcp)}</b></span></div>
    ${hcp === null ? `<p class="note warn">Falta tu index de esta fecha: lo carga el admin en Ranking. Igual podés ir cargando los golpes.</p>` : ""}
    <div class="holes">${holes.map((x, i) => { const v = card["h" + (i + 1)];
      return `<button class="num ${typeof v === "number" ? "wh" : ""} ${i + 1 === UI.hole ? "cur" : ""}" data-act="hole" data-n="${i + 1}" aria-label="Hoyo ${i + 1}">${i + 1}</button>`; }).join("")}</div>
    <div class="hcard"><div class="hhead"><span class="hn num">${UI.hole}</span>
      <span class="hm">Par <b>${hole.par}</b> · Hcp <b class="num">${hole.si}</b>${k ? `<br><span class="dots">${"●".repeat(Math.max(0, k))}</span> recibís ${k}` : k < 0 ? "<br>devolvés 1" : ""}</span></div>
      <div class="unit"><div><div class="uname">${esc(p.name)}</div>
        <div class="umeta">${typeof g === "number" ? `neto ${g - k} · ${toPar(g - k - hole.par)} en el hoyo` : "Tocá + para empezar en el par"}</div></div>
        <div class="step"><button data-act="inc" data-d="-1" aria-label="Restar golpe">−</button>
          <span class="val num ${typeof g === "number" ? "" : "empty"}">${g ?? "–"}</span>
          <button data-act="inc" data-d="1" aria-label="Sumar golpe">+</button></div></div>
      ${typeof g === "number" ? `<div class="verdict"><button class="btn sm" data-act="clearhole">Borrar este hoyo</button></div>` : ""}</div>
    <div class="nav2"><button class="btn" data-act="hole" data-n="${UI.hole - 1}" ${UI.hole === 1 ? "disabled" : ""}>‹ Hoyo ${Math.max(1, UI.hole - 1)}</button>
      <button class="btn primary" data-act="hole" data-n="${UI.hole + 1}" ${UI.hole === 18 ? "disabled" : ""}>Hoyo ${Math.min(18, UI.hole + 1)} ›</button></div>
    <p class="banner">Cargá solo tu tarjeta 😉. Funciona sin señal: lo que cargues se envía cuando vuelve.</p>`;
  return h;
}
function viewAdmin(d) {
  if (!ST.admin) return `<h2>Administrador</h2>
    <form class="panel" id="login">
      <div class="field"><label for="lg-email">Email</label><input id="lg-email" type="email" autocomplete="username" required></div>
      <div class="field"><label for="lg-pass">Contraseña</label><input id="lg-pass" type="password" autocomplete="current-password" required></div>
      ${ST.loginErr ? `<p class="note tb">${esc(ST.loginErr)}</p>` : ""}
      <button class="btn primary" type="submit" ${ST.busy ? "disabled" : ""}>Entrar para cargar tarjetas</button>
    </form>`;
  if (!d) return `<h2>Administrador</h2><div class="panel"><p class="note">Crea la clasificación con los 12 jugadores y los resultados del 19/09 ya cargados.</p>
    <button class="btn primary" data-act="seed">Crear clasificación</button></div>`;
  const rk = ranking(effective(d), d.fechas), holes = holesOf(d);
  return `<h2>Administrador</h2>
    <p class="sub">Index de cada jugador para la fecha elegida (cada fecha guarda el suyo, cambiarlo en una no toca las otras) y neto oficial de cada fecha (vacío = no jugó o falta confirmar). Se guarda con el botón de abajo.</p>
    ${fechaPicker(d)}
    <details class="panel paste"><summary>Pegar lista de index para la fecha ${esc(d.fechas.find(f => f.id === UI.fecha).label)}</summary>
      <p class="note">Un jugador por renglón, por ejemplo <i>Ramiro 11.7</i>. Plus con "+" adelante.</p>
      <textarea id="pastebox" rows="6" placeholder="Ramiro 11.7&#10;Esteban 19,4"></textarea>
      <button class="btn sm primary" data-act="pasteidx">Aplicar</button></details>
    <div class="tw"><table class="edit"><thead><tr><th style="text-align:left">Jugador</th><th>Index ${esc(d.fechas.find(f => f.id === UI.fecha).label)}<br><small>hcp</small></th>
      ${d.fechas.map((f, i) => `<th><input id="fl${i}" class="flabel" data-act="flabel" data-i="${i}" value="${esc(f.label)}" aria-label="Fecha ${i + 1}"></th>`).join("")}
      <th>Sorteo</th></tr></thead><tbody>
      ${d.players.map(p => `<tr><td style="text-align:left"><input id="pn${p.id}" class="pname" data-act="pname" data-id="${p.id}" value="${esc(p.name)}" aria-label="Nombre"></td>
        <td><input id="ix${p.id}" inputmode="decimal" data-act="index" data-id="${p.id}" value="${fmtIndex(indexFor(p, UI.fecha))}" aria-label="Index ${esc(p.name)}"><br><small class="num">${hcpFor(d, p, UI.fecha) === null ? "" : fmtHcp(hcpFor(d, p, UI.fecha))}</small></td>
        ${d.fechas.map(f => { const s = liveSummary(LIVE[cardId(f.id, p.id)], hcpFor(d, p, f.id), holes);
          return `<td><input id="s${p.id}${f.id}" inputmode="numeric" data-act="score" data-id="${p.id}" data-f="${f.id}" value="${p.cards?.[f.id] ?? ""}" placeholder="${s.net18 ?? ""}" aria-label="${esc(p.name)} ${esc(f.label)}"></td>`; }).join("")}
        <td><input id="so${p.id}" inputmode="numeric" data-act="sorteo" data-id="${p.id}" value="${p.sorteo ?? ""}" aria-label="Sorteo ${esc(p.name)}" ${rk.find(r => r.id === p.id)?.tie || p.sorteo != null ? "" : "disabled"}></td></tr>`).join("")}
    </tbody></table></div>
    <p class="note" style="margin-top:8px">En gris aparece el neto de la tarjeta cargada hoyo por hoyo. Para confirmarlo como oficial, escribilo en el casillero. "Sorteo" se habilita solo para los empatados.</p>
    <button class="btn sm" data-act="holesedit" style="margin-top:12px">${UI.holesEdit ? "Cerrar tarjeta de la cancha" : "Editar tarjeta de la cancha (par y hándicap de cada hoyo)"}</button>
    ${UI.holesEdit ? `<div class="tw"><table class="edit"><thead><tr><th>Hoyo</th><th>Par</th><th>Hcp</th></tr></thead><tbody>
      ${holes.map((h, i) => `<tr><td><b class="num">${i + 1}</b></td><td><input id="hp${i}" inputmode="numeric" data-act="hpar" data-i="${i}" value="${h.par}"></td>
        <td><input id="hs${i}" inputmode="numeric" data-act="hsi" data-i="${i}" value="${h.si}"></td></tr>`).join("")}
      <tr class="tot"><td>Total</td><td class="num">${holes.reduce((a, h) => a + h.par, 0)}</td><td></td></tr></tbody></table></div>
      <div class="grid2" style="margin-top:8px"><div class="field"><label for="ccr">Calificación (rating)</label><input id="ccr" inputmode="decimal" data-act="ccr" value="${courseOf(d).cr}"></div>
      <div class="field"><label for="csl">Slope</label><input id="csl" inputmode="numeric" data-act="csl" value="${courseOf(d).slope}"></div></div>` : ""}
    <button class="btn" data-act="logout" style="margin-top:16px;width:100%">Salir de administrador</button>`;
}
function render() {
  const app = document.getElementById("app"), d = cur();
  if (!LOADED) app.innerHTML = `<div class="empty">Cargando…</div>`;
  else if (!d) app.innerHTML = `<div class="empty"><h2>Clasificación sin crear</h2><p>El administrador tiene que entrar abajo y crearla.</p></div>` + viewAdmin(d);
  else {
    if (!UI.fecha || !d.fechas.some(f => f.id === UI.fecha)) UI.fecha = defaultFecha(d);
    const rk = ranking(effective(d), d.fechas);
    app.innerHTML = header(rk, d) +
      (UI.tab === "live" ? viewLive(d) : UI.tab === "card" ? viewCard(d) : viewRanking(d, rk) + viewAdmin(d)) +
      `<p class="banner"><a href="./">Ir a la app de la Ryder ›</a></p>` + (UI.peek ? peekSheet(d, rk) : "");
  }
  document.getElementById("bottom").innerHTML =
    (ST.error ? `<div class="toast"><span>${esc(ST.error)}</span><button class="btn sm" data-act="dismiss">OK</button></div>` : "") +
    (DRAFT ? `<div class="savebar"><span>Cambios sin guardar</span><button class="btn sm" data-act="discard">Descartar</button><button class="btn sm primary" data-act="save">Guardar</button></div>` : "");
}
let pending = false;
function softRender() {
  const ae = document.activeElement;
  if (ae && (ae.tagName === "INPUT" || ae.tagName === "SELECT")) { pending = true; return; }
  render();
}
document.addEventListener("focusout", () => { if (pending) { pending = false; setTimeout(render, 0); } });
window.addEventListener("online", () => { ST.online = true; softRender(); });
window.addEventListener("offline", () => { ST.online = false; softRender(); });

// ---------- Eventos ----------
document.addEventListener("click", async e => {
  const b = e.target.closest("button[data-act]"); if (!b || b.disabled) return;
  const a = b.dataset.act, d = cur();
  if (a === "peek") { UI.peek = b.dataset.v; UI.peekF = null; }
  else if (a === "peekf") UI.peekF = b.dataset.v;
  else if (a === "peekclose") { UI.peek = null; UI.peekF = null; }
  else if (a === "tab") { UI.tab = b.dataset.v; if (UI.tab === "card" && d) firstEmptyHole(d); }
  else if (a === "fecha") { UI.fecha = b.dataset.v; if (d) firstEmptyHole(d); }
  else if (a === "hole") UI.hole = Math.max(1, Math.min(18, +b.dataset.n));
  else if (a === "inc") {
    const holes = holesOf(d), curV = (LIVE[cardId(UI.fecha, UI.me)] || {})["h" + UI.hole];
    const v = typeof curV !== "number" ? holes[UI.hole - 1].par : Math.max(1, Math.min(15, curV + +b.dataset.d));
    setHole(UI.fecha, UI.me, UI.hole, v);
  }
  else if (a === "clearhole") setHole(UI.fecha, UI.me, UI.hole, null);
  else if (a === "pasteidx") applyPaste();
  else if (a === "seed") DRAFT = seedClasif();
  else if (a === "discard") DRAFT = null;
  else if (a === "dismiss") ST.error = null;
  else if (a === "holesedit") UI.holesEdit = !UI.holesEdit;
  else if (a === "logout") { DRAFT = null; await logout(); }
  else if (a === "save") {
    const nd = DRAFT; DRAFT = null; DATA = nd;
    save(nd).catch(err => { ST.error = "No se pudo guardar (" + (err.code || err.message) + ")."; render(); });
  } else return;
  render();
});
// "Ramiro 11.7" por renglón → index de la fecha elegida. Reconoce nombres sin tildes y abreviados.
function applyPaste() {
  const txt = document.getElementById("pastebox")?.value || "";
  if (!DRAFT) DRAFT = structuredClone(DATA);
  const ok = [], miss = [];
  txt.split(/\n/).map(l => l.trim()).filter(Boolean).forEach(line => {
    const m = line.match(/^(.*?)[\s:=-]+(\+?\d+(?:[.,]\d+)?)\s*$/);
    if (!m) { miss.push(line); return; }
    const name = norm(m[1]), ix = parseIndex(m[2]);
    const p = DRAFT.players.find(q => norm(q.name) === name) ||
              DRAFT.players.find(q => norm(q.name).startsWith(name) || name.startsWith(norm(q.name))) ||
              DRAFT.players.find(q => norm(q.name).split(" ").some(w => w.length > 2 && name.split(" ").includes(w)) && norm(q.name).split(" ").length === 1);
    if (!p || ix == null) { miss.push(line); return; }
    p.index = p.index || {}; p.index[UI.fecha] = ix; ok.push(p.name);
  });
  ST.error = miss.length ? `Cargados ${ok.length}. No reconocí: ${miss.join(" · ")}` : null;
}
function firstEmptyHole(d) {
  const c = LIVE[cardId(UI.fecha, UI.me)] || {};
  const i = holesOf(d).findIndex((_, k) => typeof c["h" + (k + 1)] !== "number");
  UI.hole = i < 0 ? 18 : i + 1;
}
document.addEventListener("change", e => {
  const el = e.target, a = el.dataset.act; if (!a) return;
  if (a === "me") {
    UI.me = el.value || null; try { localStorage.setItem("dorm-me", UI.me || ""); } catch (er) {}
    if (cur()) firstEmptyHole(cur()); render(); return;
  }
  if (!ST.admin) return;
  if (!DRAFT) DRAFT = structuredClone(DATA);
  const p = DRAFT.players.find(x => x.id === el.dataset.id), v = el.value.trim(), n = parseInt(v, 10);
  if (a === "score") {
    p.cards = p.cards || {};
    if (v === "" || v.toLowerCase() === "xx") delete p.cards[el.dataset.f];
    else if (n >= 40 && n <= 140) p.cards[el.dataset.f] = n;
    else ST.error = `"${v}" no parece un score neto válido.`;
  }
  else if (a === "index") {
    const ix = parseIndex(v);
    p.index = p.index || {};
    if (ix === null) delete p.index[UI.fecha]; else if (ix !== undefined) p.index[UI.fecha] = ix; else ST.error = `"${v}" no parece un index válido.`;
  }
  else if (a === "ccr") { const x = parseFloat(v.replace(",", ".")); if (x > 50 && x < 85) DRAFT.course = { ...courseOf(DRAFT), cr: x }; }
  else if (a === "csl") { if (n >= 55 && n <= 155) DRAFT.course = { ...courseOf(DRAFT), slope: n }; }
  else if (a === "sorteo") { if (v === "") delete p.sorteo; else if (n > 0) p.sorteo = n; }
  else if (a === "pname") p.name = v || p.name;
  else if (a === "flabel") DRAFT.fechas[+el.dataset.i].label = v || DRAFT.fechas[+el.dataset.i].label;
  else if (a === "hpar" || a === "hsi") {
    if (!Array.isArray(DRAFT.holes) || DRAFT.holes.length !== 18) DRAFT.holes = DEFAULT_HOLES.map(h => ({ ...h }));
    if (a === "hpar" && n >= 3 && n <= 6) DRAFT.holes[+el.dataset.i].par = n;
    if (a === "hsi" && n >= 1 && n <= 18) DRAFT.holes[+el.dataset.i].si = n;
  }
  render();
});
document.addEventListener("submit", async e => {
  if (e.target.id !== "login") return;
  e.preventDefault();
  const email = document.getElementById("lg-email").value.trim(), pass = document.getElementById("lg-pass").value;
  ST.busy = true; ST.loginErr = null; render();
  try { await login(email, pass); }
  catch (err) {
    ST.loginErr = (err.code === "auth/invalid-credential" ? "Email o contraseña incorrectos." : "No se pudo entrar.") + ` (código: ${err.code || err.message})`;
  }
  ST.busy = false; render();
});

render();
start();

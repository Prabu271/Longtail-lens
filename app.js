"use strict";
/* LongTail Lens — CoinGecko long-tail analytics.
   Keyless by default (public API), optional Demo/Pro key from localStorage.
   Responses are cached in localStorage with a TTL; on total fetch failure the
   UI falls back to clearly-labelled sample data so a demo never goes blank. */

const $ = (s) => document.querySelector(s);
const STABLES = new Set(["usdt","usdc","dai","busd","tusd","usde","fdusd","pyusd","usds","usdd","gusd","frax","lusd","usdp","eurc","usdy","usdg","usd1","usyc","buidl","ousd","paxg","xaut","wbtc","cbbtc","weth","steth","wsteth","rlusd","usdf","usdm","susde","usdtb","aeur"]);
const TTL = { markets: 5*60e3, solana: 5*60e3, trending: 5*60e3, categories: 15*60e3 };
const state = { markets: [], longTail: [], solana: [], trending: [], categories: [], source: "loading", updatedAt: null };

/* ---------- formatting ---------- */
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
function fmtUSD(n){
  if (n == null || !isFinite(n)) return "—";
  const a = Math.abs(n);
  if (a >= 1e12) return "$" + (n/1e12).toFixed(2) + "T";
  if (a >= 1e9)  return "$" + (n/1e9).toFixed(2) + "B";
  if (a >= 1e6)  return "$" + (n/1e6).toFixed(2) + "M";
  if (a >= 1e3)  return "$" + (n/1e3).toFixed(1) + "K";
  return "$" + n.toFixed(2);
}
function fmtPrice(n){
  if (n == null || !isFinite(n)) return "—";
  if (n >= 1000) return "$" + n.toLocaleString("en-US",{maximumFractionDigits:0});
  if (n >= 1) return "$" + n.toFixed(2);
  if (n >= 0.01) return "$" + n.toFixed(4);
  return "$" + n.toPrecision(3);
}
function pct(n){
  if (n == null || !isFinite(n)) return '<span class="flat">—</span>';
  const cls = n > 0.05 ? "up" : n < -0.05 ? "down" : "flat";
  return `<span class="${cls}">${n >= 0 ? "+" : ""}${n.toFixed(2)}%</span>`;
}
const chg24 = (c) => c.price_change_percentage_24h_in_currency ?? c.price_change_percentage_24h;
const chg7  = (c) => c.price_change_percentage_7d_in_currency;
const isStableLike = (c) => STABLES.has((c.symbol||"").toLowerCase()) || /usd/.test((c.symbol||"").toLowerCase()) || /^wrapped /i.test(c.name||"");
const volRatio = (c) => (c.market_cap > 0 && c.total_volume != null) ? c.total_volume / c.market_cap : null;

/* ---------- CoinGecko client with cache ---------- */
function apiConfig(){
  const key = localStorage.getItem("ltl_api_key") || "";
  const type = localStorage.getItem("ltl_api_key_type") || "demo";
  if (key && type === "pro") return { base: "https://pro-api.coingecko.com/api/v3", headers: { "x-cg-pro-api-key": key } };
  if (key) return { base: "https://api.coingecko.com/api/v3", headers: { "x-cg-demo-api-key": key } };
  return { base: "https://api.coingecko.com/api/v3", headers: {} };
}
async function cgFetch(path, cacheKey, ttl, force){
  const storeKey = "ltl_cache_" + cacheKey;
  if (!force){
    try {
      const hit = JSON.parse(localStorage.getItem(storeKey) || "null");
      if (hit && Date.now() - hit.at < ttl) return { data: hit.data, fromCache: true, at: hit.at };
    } catch(e){ /* corrupt cache: refetch */ }
  }
  const { base, headers } = apiConfig();
  const res = await fetch(base + path, { headers });
  if (!res.ok) throw new Error("CoinGecko HTTP " + res.status);
  const data = await res.json();
  try { localStorage.setItem(storeKey, JSON.stringify({ at: Date.now(), data })); } catch(e){ /* quota: non-fatal */ }
  return { data, fromCache: false, at: Date.now() };
}
const sleep = (ms) => new Promise(r => setTimeout(r, ms));

async function loadAll(force){
  setStatus("loading", "● Loading…");
  const jobs = [
    ["markets",    "/coins/markets?vs_currency=usd&order=market_cap_desc&per_page=250&page=1&sparkline=true&price_change_percentage=24h,7d"],
    ["solana",     "/coins/markets?vs_currency=usd&category=solana-ecosystem&order=market_cap_desc&per_page=100&page=1&sparkline=true&price_change_percentage=24h,7d"],
    ["trending",   "/search/trending"],
    ["categories", "/coins/categories?order=market_cap_desc"],
  ];
  const out = {}; let anyLive = false, anyCache = false, failures = 0, oldest = Infinity;
  for (const [name, path] of jobs){           // sequential + small gap = kind to the free rate limit
    try {
      const r = await cgFetch(path, name, TTL[name], force);
      out[name] = r.data; anyLive = anyLive || !r.fromCache; anyCache = anyCache || r.fromCache;
      oldest = Math.min(oldest, r.at);
    } catch(e){ failures++; console.warn("[LongTail Lens]", name, e.message); }
    await sleep(350);
  }
  if (!out.markets){                          // core dataset missing -> labelled sample fallback
    Object.assign(state, sampleData());
    state.source = "sample"; state.updatedAt = new Date();
    $("#sampleBanner").hidden = false;
    setStatus("sample", "● SAMPLE DATA");
  } else {
    state.markets = out.markets;
    state.solana = (out.solana || []).filter(c => !isStableLike(c));
    state.trending = (out.trending && out.trending.coins) ? out.trending.coins.map(x => x.item) : [];
    state.categories = out.categories || [];
    state.source = anyLive ? "live" : "cache";
    state.updatedAt = new Date(oldest === Infinity ? Date.now() : oldest);
    $("#sampleBanner").hidden = true;
    setStatus(state.source, anyLive ? "● Live · CoinGecko" : "● Cached · CoinGecko");
    if (failures) console.warn("[LongTail Lens] partial data:", failures, "endpoint(s) failed");
  }
  state.longTail = state.markets.filter(c => (c.market_cap_rank || 0) > 50);
  renderAll();
}
function setStatus(kind, text){
  const pill = $("#statusPill");
  pill.textContent = text;
  pill.className = "pill" + (kind === "live" ? " pill-live" : kind === "cache" ? " pill-cache" : kind === "sample" ? " pill-sample" : "");
}

/* ---------- rendering ---------- */
function renderAll(){
  $("#updatedAt").textContent = state.updatedAt ? state.updatedAt.toLocaleTimeString([], {hour:"2-digit",minute:"2-digit"}) : "—";
  renderKpis(); renderTrending(); renderMovers(); renderSolana(); renderCategories(); renderExplorer(); renderScatter(); renderInsights();
}
function median(a){ if(!a.length) return null; const s=[...a].sort((x,y)=>x-y); return s[Math.floor(s.length/2)]; }

function renderKpis(){
  const lt = state.longTail.filter(c => !isStableLike(c));
  const changes = lt.map(chg24).filter(v => v != null && isFinite(v));
  const green = changes.filter(v => v > 0).length;
  const breadth = changes.length ? (green / changes.length * 100) : null;
  const vol = lt.reduce((s,c) => s + (c.total_volume || 0), 0);
  const mcap = lt.reduce((s,c) => s + (c.market_cap || 0), 0);
  const solMcap = state.solana.reduce((s,c) => s + (c.market_cap || 0), 0);
  const solChg = median(state.solana.map(chg24).filter(v => v != null));
  const kpis = [
    ["Long-tail tracked", lt.length + " tokens", "Ranks 51–250, stablecoins excluded"],
    ["Market breadth (24h)", breadth == null ? "—" : breadth.toFixed(0) + "% green", green + " up / " + (changes.length - green) + " down"],
    ["Median 24h move", median(changes) == null ? "—" : (median(changes) >= 0 ? "+" : "") + median(changes).toFixed(2) + "%", "Typical long-tail token today"],
    ["Long-tail volume 24h", fmtUSD(vol), "vs. " + fmtUSD(mcap) + " combined market cap"],
    ["◎ Solana ecosystem", fmtUSD(solMcap), "Median token " + (solChg == null ? "—" : (solChg >= 0 ? "+" : "") + solChg.toFixed(2) + "%") + " in 24h"],
  ];
  $("#kpis").innerHTML = kpis.map(([l,v,s]) =>
    `<div class="kpi"><div class="label">${esc(l)}</div><div class="value">${esc(v)}</div><div class="sub">${esc(s)}</div></div>`).join("");
}

function rankItem(c, rightHtml){
  const img = c.image || c.thumb || c.small || "";
  return `<li><span class="rank">#${c.market_cap_rank ?? "—"}</span>${img ? `<img src="${esc(img)}" alt="" loading="lazy" onerror="this.remove()">` : ""}` +
    `<span class="name">${esc(c.name)}<small>${esc(c.symbol)}</small></span>${rightHtml}</li>`;
}
function renderTrending(){
  const el = $("#trendingList");
  if (!state.trending.length){ el.innerHTML = '<li class="muted">Trending data unavailable right now.</li>'; return; }
  el.innerHTML = state.trending.slice(0, 10).map(c => {
    const d = c.data || {};
    const chg = d.price_change_percentage_24h ? d.price_change_percentage_24h.usd : null;
    return rankItem(c, `<span>${d.price != null ? fmtPrice(d.price) : ""} ${pct(chg)}</span>`);
  }).join("");
}
function movers(dir){
  return state.longTail
    .filter(c => !isStableLike(c) && chg24(c) != null && (c.total_volume || 0) > 100000)
    .sort((a,b) => dir * (chg24(b) - chg24(a))).slice(0, 8);
}
function renderMovers(){
  $("#gainersList").innerHTML = movers(1).map(c => rankItem(c, pct(chg24(c)))).join("") || '<li class="muted">No data.</li>';
  $("#losersList").innerHTML  = movers(-1).map(c => rankItem(c, pct(chg24(c)))).join("") || '<li class="muted">No data.</li>';
}
function renderSolana(){
  const sol = state.solana;
  const mcap = sol.reduce((s,c) => s + (c.market_cap || 0), 0);
  const vol  = sol.reduce((s,c) => s + (c.total_volume || 0), 0);
  const green = sol.filter(c => (chg24(c) || 0) > 0).length;
  $("#solanaStats").innerHTML =
    `<div><span class="muted">Ecosystem mcap</span><strong>${fmtUSD(mcap)}</strong></div>` +
    `<div><span class="muted">Volume 24h</span><strong>${fmtUSD(vol)}</strong></div>` +
    `<div><span class="muted">Breadth</span><strong>${sol.length ? Math.round(green/sol.length*100) : 0}% green</strong></div>`;
  $("#solanaGainers").innerHTML = [...sol]
    .filter(c => chg24(c) != null && (c.total_volume || 0) > 50000)
    .sort((a,b) => chg24(b) - chg24(a)).slice(0, 8)
    .map(c => rankItem(c, pct(chg24(c)))).join("") || '<li class="muted">No data.</li>';
  $("#solanaTable tbody").innerHTML = sol.slice(0, 10).map(c =>
    `<tr data-id="${esc(c.id)}"><td>${c.market_cap_rank ?? "—"}</td>` +
    `<td><span class="tok">${c.image ? `<img src="${esc(c.image)}" alt="" loading="lazy" onerror="this.remove()">` : ""}${esc(c.name)} <small>${esc(c.symbol)}</small></span></td>` +
    `<td>${fmtPrice(c.current_price)}</td><td>${pct(chg24(c))}</td><td>${fmtUSD(c.market_cap)}</td><td>${fmtUSD(c.total_volume)}</td>` +
    `<td><canvas class="spark" width="96" height="28" data-spark='${esc(JSON.stringify((c.sparkline_in_7d||{}).price || []))}'></canvas></td></tr>`).join("");
  drawSparks($("#solanaTable"));
}
function renderCategories(){
  const cats = state.categories.filter(c => c.market_cap > 0 && !/stablecoin|wrapped|bridged/i.test(c.name)).slice(0, 12);
  const el = $("#categoryList");
  if (!cats.length){ el.innerHTML = '<p class="muted">Category data unavailable right now.</p>'; return; }
  const max = cats[0].market_cap;
  el.innerHTML = cats.map(c =>
    `<div class="cat"><span>${esc(c.name)}</span>` +
    `<span class="bar"><i style="width:${Math.max(2, c.market_cap/max*100).toFixed(1)}%"></i></span>` +
    `<span class="catmcap">${fmtUSD(c.market_cap)}</span>` +
    `<span class="catchg">${pct(c.market_cap_change_24h)}</span></div>`).join("");
}
function explorerRows(){
  const q = $("#searchInput").value.trim().toLowerCase();
  const hideStable = $("#hideStable").checked;
  const sort = $("#sortSelect").value;
  let rows = state.longTail.filter(c =>
    (!hideStable || !isStableLike(c)) &&
    (!q || c.name.toLowerCase().includes(q) || (c.symbol||"").toLowerCase().includes(q)));
  const key = { rank: c => c.market_cap_rank ?? 1e9, change24: c => -(chg24(c) ?? -1e9),
    change7: c => -(chg7(c) ?? -1e9), volume: c => -(c.total_volume || 0),
    mcap: c => -(c.market_cap || 0), volRatio: c => -(volRatio(c) ?? -1) }[sort];
  return rows.sort((a,b) => key(a) - key(b));
}
function renderExplorer(){
  const rows = explorerRows();
  $("#explorerTable tbody").innerHTML = rows.slice(0, 120).map(c => {
    const vr = volRatio(c);
    return `<tr data-id="${esc(c.id)}"><td>${c.market_cap_rank ?? "—"}</td>` +
      `<td><span class="tok">${c.image ? `<img src="${esc(c.image)}" alt="" loading="lazy" onerror="this.remove()">` : ""}${esc(c.name)} <small>${esc(c.symbol)}</small></span></td>` +
      `<td>${fmtPrice(c.current_price)}</td><td>${pct(chg24(c))}</td><td>${pct(chg7(c))}</td>` +
      `<td>${fmtUSD(c.market_cap)}</td><td>${fmtUSD(c.total_volume)}</td>` +
      `<td>${vr == null ? "—" : vr.toFixed(2) + "×"}</td>` +
      `<td><canvas class="spark" width="110" height="30" data-spark='${esc(JSON.stringify((c.sparkline_in_7d||{}).price || []))}'></canvas></td></tr>`;
  }).join("") || '<tr><td colspan="9" class="muted">No tokens match your filter.</td></tr>';
  $("#explorerCount").textContent = `Showing ${Math.min(rows.length,120)} of ${rows.length} long-tail tokens` +
    (state.source === "sample" ? " · SAMPLE DATA" : "");
  drawSparks($("#explorerTable"));
}

/* ---------- canvas charts (no external libraries) ---------- */
function drawSparks(root){
  root.querySelectorAll("canvas.spark").forEach(cv => {
    let pts = []; try { pts = JSON.parse(cv.dataset.spark || "[]"); } catch(e){}
    drawLine(cv, pts, { fill: true, axes: false });
  });
}
function drawLine(cv, pts, opts){
  const dpr = window.devicePixelRatio || 1;
  const w = cv.clientWidth || cv.width, h = cv.clientHeight || cv.height;
  if (cv.width !== w*dpr){ cv.width = w*dpr; cv.height = h*dpr; }
  const ctx = cv.getContext("2d"); ctx.setTransform(dpr,0,0,dpr,0,0); ctx.clearRect(0,0,w,h);
  pts = (pts || []).filter(v => v != null && isFinite(v));
  if (pts.length < 2){ ctx.fillStyle = "#8fa3bf"; ctx.font = "11px sans-serif"; ctx.fillText("no chart data", 4, h/2); return; }
  const min = Math.min(...pts), max = Math.max(...pts), span = (max-min) || 1;
  const pad = opts.axes ? 34 : 2, padY = opts.axes ? 14 : 3;
  const X = i => pad + i/(pts.length-1) * (w - pad - 4);
  const Y = v => padY + (1 - (v-min)/span) * (h - padY*2);
  const up = pts[pts.length-1] >= pts[0];
  const color = up ? "#2ee6a8" : "#ff5c7a";
  if (opts.axes){
    ctx.strokeStyle = "#22304a"; ctx.fillStyle = "#8fa3bf"; ctx.font = "11px sans-serif"; ctx.lineWidth = 1;
    for (let i = 0; i <= 3; i++){
      const v = min + span*i/3, y = Y(v);
      ctx.beginPath(); ctx.moveTo(pad, y); ctx.lineTo(w-4, y); ctx.stroke();
      ctx.fillText(fmtPrice(v), 0, y+3);
    }
    ctx.fillText("7 days ago", pad, h-2); ctx.fillText("now", w-26, h-2);
  }
  if (opts.fill){
    ctx.beginPath(); pts.forEach((v,i) => i ? ctx.lineTo(X(i),Y(v)) : ctx.moveTo(X(i),Y(v)));
    ctx.lineTo(X(pts.length-1), h-1); ctx.lineTo(X(0), h-1); ctx.closePath();
    ctx.fillStyle = up ? "rgba(46,230,168,.14)" : "rgba(255,92,122,.14)"; ctx.fill();
  }
  ctx.beginPath(); pts.forEach((v,i) => i ? ctx.lineTo(X(i),Y(v)) : ctx.moveTo(X(i),Y(v)));
  ctx.strokeStyle = color; ctx.lineWidth = opts.axes ? 2 : 1.4; ctx.stroke();
}
function renderScatter(){
  const cv = $("#scatter"); if (!cv) return;
  const dpr = window.devicePixelRatio || 1;
  const w = cv.clientWidth || 560, h = 300;
  cv.width = w*dpr; cv.height = h*dpr; cv.style.height = h + "px";
  const ctx = cv.getContext("2d"); ctx.setTransform(dpr,0,0,dpr,0,0); ctx.clearRect(0,0,w,h);
  const pts = state.longTail.filter(c => !isStableLike(c) && c.total_volume > 0 && chg24(c) != null)
    .map(c => ({ c, x: Math.log10(c.total_volume), y: Math.max(-40, Math.min(60, chg24(c))) }));
  if (!pts.length){ ctx.fillStyle="#8fa3bf"; ctx.fillText("No data to plot.", 10, 20); return; }
  const padL = 44, padB = 30, padT = 12, padR = 12;
  const xMin = Math.floor(Math.min(...pts.map(p=>p.x))), xMax = Math.ceil(Math.max(...pts.map(p=>p.x)));
  const yMin = -40, yMax = 60;
  const X = v => padL + (v-xMin)/((xMax-xMin)||1) * (w-padL-padR);
  const Y = v => padT + (1-(v-yMin)/(yMax-yMin)) * (h-padT-padB);
  ctx.strokeStyle = "#22304a"; ctx.fillStyle = "#8fa3bf"; ctx.font = "11px sans-serif"; ctx.lineWidth = 1;
  [-40,-20,0,20,40,60].forEach(v => { ctx.beginPath(); ctx.moveTo(padL,Y(v)); ctx.lineTo(w-padR,Y(v)); ctx.stroke(); ctx.fillText(v+"%", 8, Y(v)+3); });
  for (let e = xMin; e <= xMax; e++) ctx.fillText("$" + Math.pow(10,e).toLocaleString("en-US",{notation:"compact"}), X(e)-12, h-10);
  ctx.strokeStyle = "rgba(143,163,191,.55)"; ctx.beginPath(); ctx.moveTo(padL,Y(0)); ctx.lineTo(w-padR,Y(0)); ctx.stroke();
  ctx.fillText("24h change →", padL, padT+2);
  const solIds = new Set(state.solana.map(c => c.id));
  pts.forEach(p => {
    ctx.beginPath(); ctx.arc(X(p.x), Y(p.y), solIds.has(p.c.id) ? 4.2 : 3, 0, Math.PI*2);
    ctx.fillStyle = solIds.has(p.c.id) ? "rgba(153,69,255,.9)" : (p.y >= 0 ? "rgba(46,230,168,.75)" : "rgba(255,92,122,.75)");
    ctx.fill();
  });
  // label the three biggest movers with real volume
  [...pts].filter(p => p.c.total_volume > 1e6).sort((a,b)=>Math.abs(b.y)-Math.abs(a.y)).slice(0,3).forEach(p => {
    ctx.fillStyle = "#e8eef7"; ctx.fillText(p.c.symbol.toUpperCase(), X(p.x)+6, Y(p.y)-5);
  });
  ctx.fillStyle = "#9945ff"; ctx.fillText("● Solana ecosystem", w-150, padT+2);
}
function renderInsights(){
  const lt = state.longTail.filter(c => !isStableLike(c));
  const out = [];
  const hot = lt.filter(c => (chg24(c)||0) > 10 && (c.total_volume||0) < 250000);
  if (hot.length) out.push({ warn:true, text:`⚠ <strong>${hot.length} token(s)</strong> are up &gt;10% on under $250K volume (e.g. ${esc(hot[0].name)} ${pct(chg24(hot[0]))}) — classic illiquid spike. Easy to buy, hard to exit.` });
  const liquid = lt.filter(c => (volRatio(c)||0) > 0.5 && (chg24(c)||0) > 3).sort((a,b)=>chg24(b)-chg24(a));
  if (liquid.length) out.push({ text:`✅ <strong>${esc(liquid[0].name)}</strong> (${esc(liquid[0].symbol.toUpperCase())}) is up ${pct(chg24(liquid[0]))} with volume at ${(volRatio(liquid[0])*100).toFixed(0)}% of its market cap — momentum backed by real trading.` });
  const solGreen = state.solana.filter(c => (chg24(c)||0) > 0).length;
  if (state.solana.length) out.push({ text:`◎ Solana breadth: <strong>${solGreen}/${state.solana.length}</strong> ecosystem tokens are green today${solGreen/state.solana.length > 0.6 ? " — risk appetite is on-chain and on Solana." : solGreen/state.solana.length < 0.4 ? " — Solana long-tail is risk-off today." : "."}` });
  const topCat = [...state.categories].filter(c => c.market_cap_change_24h != null && c.market_cap > 1e9 && !/stablecoin|wrapped|bridged/i.test(c.name)).sort((a,b)=>b.market_cap_change_24h-a.market_cap_change_24h)[0];
  if (topCat) out.push({ text:`🧭 Strongest category rotation: <strong>${esc(topCat.name)}</strong> ${pct(topCat.market_cap_change_24h)} in 24h across ${fmtUSD(topCat.market_cap)} of market cap.` });
  $("#insights").innerHTML = out.map(i => `<div class="insight${i.warn ? " warn" : ""}">${i.text}</div>`).join("");
}

/* ---------- token detail ---------- */
function showDetail(id){
  const c = [...state.markets, ...state.solana].find(x => x.id === id);
  if (!c) return;
  const box = $("#detail"); box.hidden = false;
  $("#detailTitle").textContent = `${c.name} (${(c.symbol||"").toUpperCase()})`;
  $("#detailSub").textContent = `Rank #${c.market_cap_rank ?? "—"} · ${fmtPrice(c.current_price)} · data via CoinGecko${state.source==="sample" ? " · SAMPLE DATA" : ""}`;
  const vr = volRatio(c);
  const stats = [
    ["Price", fmtPrice(c.current_price)], ["24h change", null, pct(chg24(c))],
    ["7d change", null, pct(chg7(c))], ["Market cap", fmtUSD(c.market_cap)],
    ["Volume 24h", fmtUSD(c.total_volume)], ["Volume / MCap", vr == null ? "—" : vr.toFixed(2) + "×"],
    ["24h high / low", fmtPrice(c.high_24h) + " / " + fmtPrice(c.low_24h)],
    ["Circulating supply", c.circulating_supply ? Math.round(c.circulating_supply).toLocaleString("en-US") : "—"],
    ["All-time high", fmtPrice(c.ath)], ["From ATH", null, pct(c.ath_change_percentage)],
  ];
  $("#detailStats").innerHTML = stats.map(([k,v,html]) => `<div><dt>${esc(k)}</dt><dd>${html || esc(v)}</dd></div>`).join("");
  $("#detailAgentLink").href = "agent.html?coin=" + encodeURIComponent(c.id);
  requestAnimationFrame(() => drawLine($("#detailChart"), (c.sparkline_in_7d||{}).price || [], { fill:true, axes:true }));
  box.scrollIntoView({ behavior:"smooth", block:"nearest" });
}

/* ---------- sample fallback (clearly labelled in the UI) ---------- */
function sampleData(){
  let seed = 42; const rnd = () => (seed = (seed*1103515245 + 12345) % 2147483648) / 2147483648;
  const names = [["Sample Solana DEX","sdex",1],["Demo Lending","dlend",1],["Example Perps","eperp",1],["Mock Oracle","morc",1],
    ["Placeholder AI","pai",0],["Testnet Games","tgame",1],["Illustrative RWA","irwa",0],["Fictional L2","fl2",0],
    ["Dummy DePIN","ddep",1],["Sample Meme","smeme",1],["Demo Privacy","dpriv",0],["Example Storage","estore",0],
    ["Mock Yield","myld",1],["Placeholder NFT","pnft",1],["Sample Bridge","sbrg",0],["Demo Social","dsoc",1],
    ["Example Identity","eid",0],["Fictional Compute","fcomp",0],["Sample Staking","sstk",1],["Demo Payments","dpay",1]];
  const mk = (name, symbol, rank, scale) => {
    const price = 0.02 + rnd()*40, chg = (rnd()-0.46)*36;
    const spark = Array.from({length:60},(_,i)=> price*(1 + Math.sin(i/7+rank)*0.05 + (rnd()-0.5)*0.06 + i/60*chg/300));
    return { id:"sample-"+symbol, symbol, name, image:"", current_price:price,
      market_cap: scale*(2e7 + rnd()*8e8), market_cap_rank: rank,
      total_volume: scale*(1e5 + rnd()*6e7), high_24h: price*1.08, low_24h: price*0.92,
      price_change_percentage_24h: chg, price_change_percentage_24h_in_currency: chg,
      price_change_percentage_7d_in_currency: (rnd()-0.45)*55,
      circulating_supply: 1e8, ath: price*4.2, ath_change_percentage: -76,
      sparkline_in_7d: { price: spark } };
  };
  const markets = names.map(([n,s],i) => mk(n, s, 51+i*7, 1));
  const solana = names.filter(([, , sol]) => sol).map(([n,s],i) => mk(n, s, 60+i*11, 0.8));
  return {
    markets, solana,
    trending: markets.slice(0,10).map(c => ({ id:c.id, name:c.name, symbol:c.symbol, market_cap_rank:c.market_cap_rank,
      data:{ price:c.current_price, price_change_percentage_24h:{ usd:c.price_change_percentage_24h } } })),
    categories: [["Solana Ecosystem",8.4e10,3.2],["Artificial Intelligence",3.1e10,-1.4],["Gaming (GameFi)",1.8e10,1.1],
      ["DePIN",9.5e9,4.6],["Real World Assets (RWA)",7.2e9,0.8],["Meme",5.9e9,-3.9],["Layer 2",4.4e9,-0.6],["Privacy Coins",2.1e9,2.2]]
      .map(([name,market_cap,market_cap_change_24h]) => ({ name, market_cap, market_cap_change_24h })),
  };
}

/* ---------- Solana mainnet on-chain status (read-only public RPC) ----------
   Satisfies the hackathon's "uses Solana" rule with real on-chain data:
   current slot, epoch progress and recent TPS from getEpochInfo +
   getRecentPerformanceSamples. No wallet connection, no signing, no funds. */
async function solanaRpc(method, params){
  const res = await fetch("https://api.mainnet-beta.solana.com", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ jsonrpc: "2.0", id: method, method, params: params || [] }),
  });
  if (!res.ok) throw new Error("Solana RPC HTTP " + res.status);
  const json = await res.json();
  if (json.error) throw new Error("Solana RPC: " + (json.error.message || "error"));
  return json.result;
}
async function loadSolanaOnchain(){
  const el = $("#solanaOnchain");
  if (!el) return;
  try {
    const [epoch, samples] = await Promise.all([
      solanaRpc("getEpochInfo"),
      solanaRpc("getRecentPerformanceSamples", [4]),
    ]);
    const tps = samples && samples.length
      ? Math.round(samples.reduce((s, x) => s + x.numTransactions, 0) /
          samples.reduce((s, x) => s + x.samplePeriodSecs, 0))
      : null;
    const epochPct = epoch.slotsInEpoch
      ? (epoch.slotIndex / epoch.slotsInEpoch * 100).toFixed(1) : "—";
    el.innerHTML =
      `<div><span class="muted">◎ Solana mainnet slot</span><strong>${Number(epoch.absoluteSlot).toLocaleString("en-US")}</strong></div>` +
      `<div><span class="muted">Epoch</span><strong>${epoch.epoch} (${epochPct}% through)</strong></div>` +
      `<div><span class="muted">Recent TPS (on-chain)</span><strong>${tps == null ? "—" : tps.toLocaleString("en-US")}</strong></div>` +
      `<div><span class="muted">Block height</span><strong>${Number(epoch.blockHeight).toLocaleString("en-US")}</strong></div>`;
  } catch(e){
    console.warn("[LongTail Lens] Solana RPC", e.message);
    el.innerHTML = `<div><span class="muted">◎ Solana mainnet (on-chain)</span><strong>RPC unreachable right now — CoinGecko Solana-ecosystem data below is unaffected.</strong></div>`;
  }
}

/* ---------- wiring ---------- */
document.addEventListener("DOMContentLoaded", () => {
  $("#refreshBtn").addEventListener("click", () => { loadAll(true); loadSolanaOnchain(); });
  $("#keyBtn").addEventListener("click", () => { $("#keyPanel").hidden = !$("#keyPanel").hidden; });
  $("#keyInput").value = localStorage.getItem("ltl_api_key") || "";
  $("#keyType").value = localStorage.getItem("ltl_api_key_type") || "demo";
  $("#keySave").addEventListener("click", () => {
    localStorage.setItem("ltl_api_key", $("#keyInput").value.trim());
    localStorage.setItem("ltl_api_key_type", $("#keyType").value);
    $("#keyPanel").hidden = true; loadAll(true);
  });
  $("#keyClear").addEventListener("click", () => {
    localStorage.removeItem("ltl_api_key"); $("#keyInput").value = ""; loadAll(true);
  });
  ["searchInput","sortSelect","hideStable"].forEach(id =>
    document.getElementById(id).addEventListener("input", renderExplorer));
  document.body.addEventListener("click", (e) => {
    const tr = e.target.closest("tr[data-id]"); if (tr) showDetail(tr.dataset.id);
  });
  $("#detailClose").addEventListener("click", () => { $("#detail").hidden = true; });
  let resizeT; window.addEventListener("resize", () => { clearTimeout(resizeT); resizeT = setTimeout(renderScatter, 200); });
  loadAll(false);
  loadSolanaOnchain();
});

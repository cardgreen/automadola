// AutomaDólar — dados de mercado ao vivo (Binance) e terminal com as decisões reais do robô
import { sb, SUPABASE_URL, SUPABASE_KEY, esc, preco, cls } from "./config.js?v=14";
import { t, idioma, LOCALE } from "./i18n.js?v=14";

export const PARES = [
  { s: "btcusdt", n: "BTC/USDT", c: "#f7931a", l: "₿" },
  { s: "ethusdt", n: "ETH/USDT", c: "#8c8cff", l: "Ξ" },
  { s: "solusdt", n: "SOL/USDT", c: "#14f195", l: "S" },
  { s: "bnbusdt", n: "BNB/USDT", c: "#f3ba2f", l: "B" },
  { s: "xrpusdt", n: "XRP/USDT", c: "#9fb3c8", l: "X" },
  { s: "dogeusdt", n: "DOGE/USDT", c: "#c2a633", l: "D" },
];
export const cotacoes = {}; // s -> { c, o, h, l, t }
const ouvintes = new Set();
export const aoAtualizar = (f) => ouvintes.add(f);

/* ---------- cotações ao vivo de vários pares ---------- */
export function iniciarCotacoes() {
  let ws;
  const abrir = () => {
    try { ws = new WebSocket("wss://stream.binance.com:9443/stream?streams=" + PARES.map((p) => p.s + "@miniTicker").join("/")); }
    catch (_) { return setTimeout(abrir, 5000); }
    ws.onmessage = (ev) => {
      const d = JSON.parse(ev.data).data; if (!d) return;
      cotacoes[d.s.toLowerCase()] = { c: +d.c, o: +d.o, h: +d.h, l: +d.l, t: Date.now() };
      ouvintes.forEach((f) => f(d.s.toLowerCase()));
    };
    ws.onclose = () => setTimeout(abrir, 4000);
    ws.onerror = () => { try { ws.close(); } catch (_) {} };
  };
  abrir();
}
const fmtPreco = (v) => v >= 100 ? (+v).toLocaleString(LOCALE[idioma()], { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : (+v).toLocaleString(LOCALE[idioma()], { minimumFractionDigits: 4, maximumFractionDigits: 5 });
const varPct = (q) => ((q.c - q.o) / q.o) * 100;

/* faixa rolando */
export function montarFaixa(el) {
  const item = (p) => `<span class="fx-it" data-s="${p.s}"><i style="background:${p.c}">${p.l}</i>${p.n}<b>—</b><em></em></span>`;
  el.innerHTML = `<div class="fx-trilho">${PARES.map(item).join("")}${PARES.map(item).join("")}</div>`;
  aoAtualizar((s) => {
    const q = cotacoes[s]; if (!q) return;
    el.querySelectorAll(`[data-s="${s}"]`).forEach((x) => {
      x.querySelector("b").textContent = fmtPreco(q.c);
      const v = varPct(q), e = x.querySelector("em");
      e.textContent = (v >= 0 ? "▲ " : "▼ ") + Math.abs(v).toFixed(2) + "%"; e.className = cls(v);
    });
  });
}

/* grade de mercados */
export function montarGrade(el) {
  el.innerHTML = PARES.slice(0, 4).map((p) => `<div class="mk" data-s="${p.s}">
    <div class="mk-h"><i style="background:${p.c}">${p.l}</i><b>${p.n}</b>${p.s === "btcusdt" ? '<span class="mk-robo">' + t("tab_robo") + '</span>' : ""}</div>
    <div class="mk-p">—</div><div class="mk-v">—</div>
    <div class="mk-r"><span><small data-i18n="max">${t("max")}</small><b class="mk-hi">—</b></span><span><small data-i18n="min">${t("min")}</small><b class="mk-lo">—</b></span></div></div>`).join("");
  aoAtualizar((s) => {
    const q = cotacoes[s], c = el.querySelector(`[data-s="${s}"]`); if (!q || !c) return;
    c.querySelector(".mk-p").textContent = fmtPreco(q.c);
    const v = varPct(q), e = c.querySelector(".mk-v");
    e.textContent = (v >= 0 ? "+" : "") + v.toFixed(2) + "%"; e.className = "mk-v " + cls(v);
    c.querySelector(".mk-hi").textContent = fmtPreco(q.h); c.querySelector(".mk-lo").textContent = fmtPreco(q.l);
  });
}

/* ---------- análise do robô (mesmo cálculo do servidor) ---------- */
let ultimaAnalise = null;
export async function buscarAnalise() {
  const r = await fetch(SUPABASE_URL + "/functions/v1/robo", { method: "POST", headers: { "Content-Type": "application/json", apikey: SUPABASE_KEY }, body: JSON.stringify({ acao: "analise" }) });
  if (!r.ok) throw new Error("análise indisponível");
  return (ultimaAnalise = await r.json());
}
export const analiseAtual = () => ultimaAnalise;

const TXT = {
  pt: { ler: "Lendo {par} na Binance: US$ {p}", vela: "Vela de {iv} fechada às {h}: US$ {p}", medias: "Média rápida US$ {r} · lenta US$ {l} → rápida {pos} da lenta",
    acima: "acima", abaixo: "abaixo", tend: "Tendência (média 200): US$ {t} → preço {pos}: só {lado}", compras: "compras", vendas: "vendas",
    sem: "Sem sinal: aguardando o cruzamento das médias a favor da tendência", sinal: "SINAL DE {lado}: {m}", prox: "Próxima verificação às {h}",
    pausa: "Robôs pausados pela administração", ini: "Conectando ao núcleo do robô…", fechou: "Operação encerrada: {lado} {r} ({m})", erro: "Sem resposta do servidor. Tentando de novo…" },
  en: { ler: "Reading {par} on Binance: US$ {p}", vela: "{iv} candle closed at {h}: US$ {p}", medias: "Fast average US$ {r} · slow US$ {l} → fast {pos} slow",
    acima: "above", abaixo: "below", tend: "Trend (200 average): US$ {t} → price {pos}: {lado} only", compras: "buys", vendas: "sells",
    sem: "No signal: waiting for the averages to cross with the trend", sinal: "{lado} SIGNAL: {m}", prox: "Next check at {h}",
    pausa: "Robots paused by the administrators", ini: "Connecting to the robot core…", fechou: "Trade closed: {lado} {r} ({m})", erro: "No answer from the server. Retrying…" },
  es: { ler: "Leyendo {par} en Binance: US$ {p}", vela: "Vela de {iv} cerrada a las {h}: US$ {p}", medias: "Media rápida US$ {r} · lenta US$ {l} → rápida {pos} de la lenta",
    acima: "por encima", abaixo: "por debajo", tend: "Tendencia (media 200): US$ {t} → precio {pos}: solo {lado}", compras: "compras", vendas: "ventas",
    sem: "Sin señal: esperando el cruce de las medias a favor de la tendencia", sinal: "SEÑAL DE {lado}: {m}", prox: "Próxima verificación a las {h}",
    pausa: "Robots pausados por la administración", ini: "Conectando al núcleo del robot…", fechou: "Operación cerrada: {lado} {r} ({m})", erro: "Sin respuesta del servidor. Reintentando…" },
};
const tx = (k, v = {}) => (TXT[idioma()] || TXT.pt)[k].replace(/\{(\w+)\}/g, (_, n) => v[n] ?? "");
const hm = (d) => new Date(d).toLocaleTimeString(LOCALE[idioma()], { hour: "2-digit", minute: "2-digit", timeZone: "America/Sao_Paulo" });
const p0 = (v) => (+v).toLocaleString(LOCALE[idioma()], { maximumFractionDigits: 0 });

/* terminal: mostra as decisões reais, linha por linha */
export function iniciarTerminal(el, { comAtividade = true } = {}) {
  const linhas = [];
  let ultPreco = null, ultVela = null, mostrouAtiv = false;
  const add = (txt, tipo = "") => {
    linhas.push({ h: new Date().toLocaleTimeString(LOCALE[idioma()], { hour: "2-digit", minute: "2-digit", second: "2-digit" }), txt, tipo });
    while (linhas.length > 14) linhas.shift();
    el.innerHTML = linhas.map((l) => `<div class="tl-l ${l.tipo}"><span>${l.h}</span>${esc(l.txt)}</div>`).join("") + '<div class="tl-l cursor"><span></span>▍</div>';
    el.scrollTop = el.scrollHeight;
  };
  add(tx("ini"), "mut");
  const passo = async () => {
    try {
      const a = await buscarAnalise();
      if (comAtividade && !mostrouAtiv) {
        mostrouAtiv = true;
        const { data } = await sb.rpc("atividade_publica");
        (data || []).slice(0, 3).reverse().forEach((o) => add(tx("fechou", { lado: o.lado === "compra" ? t("compra") : t("venda"), r: (o.retorno_pct > 0 ? "+" : "") + (+o.retorno_pct).toFixed(2) + "%", m: o.motivo_saida || "" }), o.retorno_pct > 0 ? "pos" : "neg"));
      }
      if (a.pausado) { add(tx("pausa"), "warn"); return; }
      if (a.vela !== ultVela) {
        ultVela = a.vela;
        add(tx("vela", { iv: a.intervalo, h: hm(Date.parse(a.vela) + (a.intervalo === "1h" ? 3600000 : 900000)), p: p0(a.fechamento) }));
        const ind = a.indicadores || {};
        if (ind.rapida != null) add(tx("medias", { r: p0(ind.rapida), l: p0(ind.lenta), pos: ind.rapida >= ind.lenta ? tx("acima") : tx("abaixo") }));
        if (ind.tendencia != null) add(tx("tend", { t: p0(ind.tendencia), pos: a.fechamento >= ind.tendencia ? tx("acima") : tx("abaixo"), lado: a.fechamento >= ind.tendencia ? tx("compras") : tx("vendas") }));
        add(a.sinal ? tx("sinal", { lado: (a.sinal.lado === "compra" ? t("compra") : t("venda")).toUpperCase(), m: a.sinal.motivo }) : tx("sem"), a.sinal ? "pos" : "");
        add(tx("prox", { h: hm(a.proxima) }), "mut");
      } else if (a.preco !== ultPreco) {
        add(tx("ler", { par: a.par, p: (+a.preco).toLocaleString(LOCALE[idioma()], { minimumFractionDigits: 2, maximumFractionDigits: 2 }) }));
      }
      ultPreco = a.preco;
    } catch (_) { add(tx("erro"), "warn"); }
  };
  passo();
  return setInterval(passo, 12000);
}

/* atividade pública (sem dados de usuários) */
export async function montarAtividade(el) {
  const { data } = await sb.rpc("atividade_publica");
  el.innerHTML = (data || []).length ? data.slice(0, 8).map((o) => `<li><span>${o.lado === "compra" ? t("compra") : t("venda")} BTC<small>${new Date(o.fechada_em).toLocaleString(LOCALE[idioma()], { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit", timeZone: "America/Sao_Paulo" })} · ${esc(o.motivo_saida || "")}</small></span><span class="${cls(o.retorno_pct)}">${o.retorno_pct > 0 ? "+" : ""}${(+o.retorno_pct).toFixed(2)}%</span></li>`).join("")
    : `<li class="empty">${esc(t("atividade_vazia"))}</li>`;
}

/* ---------- varredura de 5 moedas (mesma estratégia; só BTC habilitado) ---------- */
export async function buscarVarredura() {
  const r = await fetch(SUPABASE_URL + "/functions/v1/robo", { method: "POST", headers: { "Content-Type": "application/json", apikey: SUPABASE_KEY }, body: JSON.stringify({ acao: "varredura" }) });
  if (!r.ok) throw new Error("varredura indisponível");
  return r.json();
}
export function iniciarVarredura(el, opAberta = () => null) {
  let ultimo = null;
  const ICON = Object.fromEntries(PARES.map((p) => [p.s.toUpperCase(), p]));
  const desenhar = () => {
    if (!ultimo) return;
    const aberta = opAberta();
    el.innerHTML = ultimo.itens.map((v) => {
      const ic = ICON[v.par] || { c: "#888", l: "?" };
      let st = v.status;
      if (v.par === "BTCUSDT" && aberta) st = "operacao";
      const txt = { sem_sinal: t("st_sem"), sinal: v.habilitado ? t("st_sinal") : t("st_sinal_obs"), operacao: t("st_op"), indisponivel: t("st_indisp") }[st];
      const lado = v.lado ? " · " + (v.lado === "compra" ? t("compra") : t("venda")) : "";
      const L = v.leitura;
      const motivo = st === "indisponivel" ? t("rz_indisp")
        : st === "operacao" && !v.lado ? t("rz_op")
        : v.lado ? t(v.lado === "compra" ? "rz_cruz_c" : "rz_cruz_v")
        : L ? (L.cruzou ? t("rz_contra") : t("rz_espera").replace("{t}", t("tend_" + L.tend)).replace("{m}", t("med_" + L.medias))) : "";
      const hora = new Date(v.analisado_em).toLocaleTimeString(LOCALE[idioma()], { hour: "2-digit", minute: "2-digit", timeZone: "America/Sao_Paulo" });
      return `<li class="vr st-${st}"><i style="background:${ic.c}">${ic.l}</i>
        <span class="vr-m"><b>${v.par.replace("USDT", "/USDT")}</b><small>${esc(txt + lado)}${motivo ? " — " + esc(motivo) : ""}</small></span>
        <span class="vr-d"><em class="${v.habilitado ? "hab" : "obs"}">${esc(v.habilitado ? t("habilitado") : t("observacao"))}</em><small>${esc(t("ultima_analise"))} ${hora}</small></span></li>`;
    }).join("");
  };
  const passo = async () => {
    try { ultimo = await buscarVarredura(); }
    catch (_) { ultimo = { itens: (ultimo?.itens || PARES.filter((p) => p.s !== "dogeusdt").map((p) => ({ par: p.s.toUpperCase(), habilitado: p.s === "btcusdt" }))).map((v) => ({ ...v, status: "indisponivel", analisado_em: new Date().toISOString(), motivo: null, lado: null })) }; }
    desenhar();
  };
  passo();
  const id = setInterval(passo, 60000);
  return { parar: () => clearInterval(id), redesenhar: desenhar };
}

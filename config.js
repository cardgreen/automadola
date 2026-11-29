// Chaves públicas do Supabase (podem ficar no navegador: o acesso aos dados é protegido pelas regras do banco).
export const SUPABASE_URL = "https://lewrwgwcvmpbbuakjyto.supabase.co";
export const SUPABASE_KEY = "sb_publishable_qpTGUKW087qTwrQftXpFVg_cSVgmDBM";
export const sb = window.supabase.createClient(SUPABASE_URL, SUPABASE_KEY);
import { idioma, LOCALE } from "./i18n.js?v=12";
const loc = () => LOCALE[idioma()] || "pt-BR";

export const $ = (id) => document.getElementById(id);
export const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
export const usd = (v) => (v < 0 ? "− " : "") + "US$ " + Math.abs(+v || 0).toLocaleString(loc(), { minimumFractionDigits: 2, maximumFractionDigits: 2 });
export const sinal = (v) => (v > 0 ? "+ " : "") + usd(v);
export const cls = (v) => (v > 0 ? "pos" : v < 0 ? "neg" : "");
export const preco = (v) => (+v).toLocaleString(loc(), { minimumFractionDigits: 2, maximumFractionDigits: 2 });
export const pct = (v, d = 1) => ((+v || 0) * 100).toLocaleString(loc(), { minimumFractionDigits: d, maximumFractionDigits: d }) + "%";
export const dataHora = (t) => new Date(t).toLocaleString(loc(), { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit", timeZone: "America/Sao_Paulo" });
export const inicioHojeBR = () => {
  const d = new Date().toLocaleDateString("en-CA", { timeZone: "America/Sao_Paulo" });
  return new Date(d + "T00:00:00-03:00");
};
export const num = (n) => String(n).padStart(3, "0");

export function toast(msg) {
  const t = $("toast"); if (!t) return;
  t.textContent = msg; t.classList.add("show");
  clearTimeout(toast.t); toast.t = setTimeout(() => t.classList.remove("show"), 2800);
}

export function confirmar(titulo, texto, rotulo = "Confirmar") {
  return new Promise((ok) => {
    $("dlgT").textContent = titulo; $("dlgP").textContent = texto; $("dlgSim").textContent = rotulo;
    $("dlg").hidden = false; $("dlgSim").focus();
    const fim = (v) => { $("dlg").hidden = true; $("dlgSim").onclick = $("dlgNao").onclick = null; ok(v); };
    $("dlgSim").onclick = () => fim(true); $("dlgNao").onclick = () => fim(false);
  });
}

// Cotação ao vivo do BTC direto da Binance
export const binance = { ultima: 0 };
export function cotacaoAoVivo(cb) {
  let ws;
  const abrir = () => {
    try { ws = new WebSocket("wss://stream.binance.com:9443/ws/btcusdt@miniTicker"); } catch (_) { return setTimeout(abrir, 5000); }
    ws.onmessage = (ev) => { const d = JSON.parse(ev.data), c = +d.c, o = +d.o; if (c > 0) { binance.ultima = Date.now(); cb(c, ((c - o) / o) * 100); } };
    ws.onclose = () => setTimeout(abrir, 4000);
    ws.onerror = () => { try { ws.close(); } catch (_) {} };
  };
  abrir();
}

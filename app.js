// AutomaDólar — app do cliente (modo demonstração)
{
const SUPABASE_URL = "https://lewrwgwcvmpbbuakjyto.supabase.co";
const SUPABASE_KEY = "sb_publishable_qpTGUKW087qTwrQftXpFVg_cSVgmDBM";
const sb = supabase.createClient(SUPABASE_URL, SUPABASE_KEY);

const $ = (id) => document.getElementById(id);
const all = (k) => document.querySelectorAll('[data-k="' + k + '"]');
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const usd = (v) => (v < 0 ? "− " : "") + "US$ " + Math.abs(+v).toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const sinal = (v) => (v > 0 ? "+ " : "") + usd(v);
const cls = (v) => (v > 0 ? "pos" : v < 0 ? "neg" : "");
const hora = (t) => new Date(t).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit", second: "2-digit" });
const dataHora = (t) => new Date(t).toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });
const preco = (v) => (+v).toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const setAll = (k, txt, c) => all(k).forEach((e) => { e.textContent = txt; if (c !== undefined) e.className = c; });

const ETAPAS = [
  ["Robô ativado", "Conectando ao mercado financeiro."],
  ["Buscando oportunidades", "Analisando as movimentações do mercado."],
  ["Operação identificada", "Verificando as condições de entrada."],
  ["Operação em andamento", "Monitorando o mercado em tempo real."],
  ["Operação finalizada", "Resultado efetivo registrado no extrato."],
];

let iniciado = false, user = null, conta = null, ops = [], movs = [], precoAtual = null, ligadoEm = 0, ocupado = false, loop = null;

function toast(msg) { const t = $("toast"); t.textContent = msg; t.classList.add("show"); clearTimeout(toast.t); toast.t = setTimeout(() => t.classList.remove("show"), 2600); }

/* ---------- LOGIN ---------- */
let modoCadastro = false;
$("bTroca").addEventListener("click", () => {
  modoCadastro = !modoCadastro;
  $("lNome").hidden = !modoCadastro;
  $("bEntrar").textContent = modoCadastro ? "Criar conta" : "Entrar";
  $("bTroca").textContent = modoCadastro ? "Já tenho conta. Entrar" : "Ainda não tem conta? Criar conta";
  $("iSenha").autocomplete = modoCadastro ? "new-password" : "current-password";
  $("lErr").textContent = "";
});
$("fLogin").addEventListener("submit", async (e) => {
  e.preventDefault();
  const email = $("iEmail").value.trim(), senha = $("iSenha").value, nome = $("iNome").value.trim();
  if (!email || senha.length < 6) { $("lErr").textContent = "Informe o e-mail e uma senha com pelo menos 6 caracteres."; return; }
  $("bEntrar").disabled = true; $("lErr").textContent = "";
  try {
    if (modoCadastro) {
      const { data, error } = await sb.auth.signUp({ email, password: senha, options: { data: { nome: nome || email.split("@")[0] }, emailRedirectTo: location.href.split("#")[0] } });
      if (error) throw error;
      if (!data.session) {
        const r = await sb.auth.signInWithPassword({ email, password: senha });
        if (r.error) { $("lErr").textContent = "Conta criada. Confirme pelo link enviado ao seu e-mail e depois entre."; return; }
      }
    } else {
      const { error } = await sb.auth.signInWithPassword({ email, password: senha });
      if (error) throw error;
    }
  } catch (err) {
    const m = String(err.message || err);
    $("lErr").textContent = /invalid login/i.test(m) ? "E-mail ou senha incorretos." : /not confirmed/i.test(m) ? "Confirme seu e-mail pelo link que enviamos." : /already registered/i.test(m) ? "Este e-mail já tem conta. Entre com sua senha." : m;
  } finally { $("bEntrar").disabled = false; }
});
$("bSair").addEventListener("click", () => sb.auth.signOut());

sb.auth.onAuthStateChange((_ev, session) => {
  const novo = session?.user ?? null;
  if (iniciado && novo?.id === user?.id) return;
  iniciado = true;
  user = novo;
  $("login").hidden = !!user; $("app").hidden = !user;
  clearInterval(loop);
  if (user) { $("pEmail").textContent = user.email; setTimeout(carregar, 0); loop = setInterval(ciclo, 5000); }
});

/* ---------- DADOS ---------- */
async function carregar() {
  const [c, o, m] = await Promise.all([
    sb.from("contas").select("*").single(),
    sb.from("operacoes").select("*").order("id", { ascending: false }).limit(100),
    sb.from("movimentos").select("*").order("id", { ascending: false }).limit(50),
  ]);
  if (c.data) conta = c.data;
  if (o.data) ops = o.data;
  if (m.data) movs = m.data;
  render();
}
async function ciclo() {
  if (!user || document.hidden) return;
  if (conta?.robo_ligado && !ocupado) {
    ocupado = true;
    try { await sb.functions.invoke("robo", { body: { acao: "passo" } }); } catch (_) {}
    ocupado = false;
  }
  await carregar();
}
document.addEventListener("visibilitychange", () => { if (!document.hidden && user) ciclo(); });

/* ---------- AÇÕES ---------- */
async function alternarRobo() {
  if (!conta) return;
  const ligar = !conta.robo_ligado;
  all("roboBtn").forEach((b) => (b.disabled = true)); all("roboBig").forEach((b) => (b.disabled = true));
  const { error } = await sb.rpc("ligar_robo", { p_ligar: ligar });
  all("roboBtn").forEach((b) => (b.disabled = false)); all("roboBig").forEach((b) => (b.disabled = false));
  if (error) { toast("Não foi possível " + (ligar ? "ligar" : "desligar") + " o robô."); return; }
  conta.robo_ligado = ligar; if (ligar) ligadoEm = Date.now();
  render(); toast(ligar ? "Robô ligado" : "Robô desligado. A operação aberta foi encerrada no preço atual.");
  if (!ligar) await sb.functions.invoke("robo", { body: { acao: "passo" } }).catch(() => {});
  ciclo();
}

let movTipo = "deposito";
function abrirSheet(tipo) {
  movTipo = tipo; $("shT").textContent = tipo === "deposito" ? "Depositar (fictício)" : "Sacar (fictício)";
  $("shErr").textContent = ""; $("amt").value = "100";
  $("sheet").classList.add("open"); $("sheet").setAttribute("aria-hidden", "false"); $("amt").focus();
}
function fecharSheet() { $("sheet").classList.remove("open"); $("sheet").setAttribute("aria-hidden", "true"); }
$("shX").addEventListener("click", fecharSheet);
$("sheet").addEventListener("submit", async (e) => {
  e.preventDefault();
  const v = Math.round(parseFloat($("amt").value) * 100) / 100;
  if (!(v > 0)) { $("shErr").textContent = "Digite um valor maior que zero."; return; }
  if (movTipo === "saque" && conta && v > +conta.saldo) { $("shErr").textContent = "Valor maior que o saldo disponível."; return; }
  $("shOk").disabled = true;
  const { error } = await sb.rpc("movimentar_demo", { p_tipo: movTipo, p_valor: v });
  $("shOk").disabled = false;
  if (error) { $("shErr").textContent = error.message; return; }
  fecharSheet(); toast(movTipo === "deposito" ? "Depósito fictício registrado" : "Saque fictício registrado"); carregar();
});

document.addEventListener("click", (e) => {
  const b = e.target.closest("button"); if (!b) return;
  if (b.dataset.k === "roboBtn" || b.dataset.k === "roboBig") alternarRobo();
  if (b.dataset.mov) abrirSheet(b.dataset.mov);
  if (b.dataset.v) {
    document.querySelectorAll(".view").forEach((v) => v.classList.toggle("cur", v.id === "v-" + b.dataset.v));
    document.querySelectorAll(".nav button").forEach((n) => (n === b ? n.setAttribute("aria-current", "page") : n.removeAttribute("aria-current")));
    window.scrollTo(0, 0);
  }
});

/* ---------- COTAÇÃO AO VIVO (Binance) ---------- */
function conectarCotacao(par = "btcusdt") {
  let ws;
  try { ws = new WebSocket("wss://stream.binance.com:9443/ws/" + par + "@miniTicker"); } catch (_) { return pollCotacao(); }
  ws.onmessage = (ev) => {
    const d = JSON.parse(ev.data);
    const c = +d.c, o = +d.o;
    if (!(c > 0)) return;
    precoAtual = c; mostrarCotacao(c, ((c - o) / o) * 100);
  };
  ws.onerror = () => { try { ws.close(); } catch (_) {} };
  ws.onclose = () => setTimeout(() => (precoAtual ? conectarCotacao(par) : pollCotacao()), 4000);
}
async function pollCotacao() {
  if (user) {
    const { data } = await sb.functions.invoke("robo", { body: { acao: "mercado" } }).catch(() => ({}));
    if (data?.preco) { precoAtual = data.preco; mostrarCotacao(data.preco, data.variacao24h); }
  }
  setTimeout(pollCotacao, 10000);
}
function mostrarCotacao(p, v) {
  $("tPreco").textContent = "US$ " + preco(p);
  $("tVar").textContent = (v >= 0 ? "+" : "") + v.toFixed(2) + "%";
  $("tVar").className = cls(v);
  renderOperacaoAtual();
}

/* ---------- TELA ---------- */
function etapaAtual() {
  if (!conta?.robo_ligado) return -1;
  const aberta = ops.find((o) => o.status === "aberta");
  if (aberta) return Date.now() - new Date(aberta.aberta_em) < 8000 ? 2 : 3;
  const ult = ops.find((o) => o.status === "fechada");
  if (ult && Date.now() - new Date(ult.fechada_em) < 10000) return 4;
  if (Date.now() - ligadoEm < 4000) return 0;
  return 1;
}
function hojeOps() {
  const ini = new Date(); ini.setHours(0, 0, 0, 0);
  return ops.filter((o) => o.status === "fechada" && new Date(o.fechada_em) >= ini);
}
function renderOperacaoAtual() {
  const a = ops.find((o) => o.status === "aberta");
  $("opAtual").hidden = !a;
  if (!a) return;
  const ent = +a.preco_entrada, now = precoAtual || ent;
  const noc = +a.valor * a.alavancagem;
  const mov = (now / ent - 1) * (a.lado === "compra" ? 1 : -1);
  const parc = Math.max(noc * mov - noc * 0.0008, -a.valor);
  $("oNum").textContent = "#" + String(a.numero).padStart(3, "0") + " · " + usd(a.valor);
  $("oLado").textContent = a.lado === "compra" ? "Compra (aposta na alta)" : "Venda (aposta na queda)";
  $("oEnt").textContent = "US$ " + preco(ent);
  $("oAgora").textContent = "US$ " + preco(now);
  $("oParc").textContent = sinal(Math.round(parc * 100) / 100); $("oParc").className = cls(parc);
  $("oBar").style.width = Math.min(100, ((Date.now() - new Date(a.aberta_em)) / 60000) * 100) + "%";
}
function render() {
  if (!conta) return;
  setAll("saldo", usd(conta.saldo));
  setAll("capital", usd(conta.capital));
  const acum = Math.round((conta.saldo - conta.capital) * 100) / 100;
  setAll("acum", sinal(acum), "mid " + cls(acum));
  const h = hojeOps(), dia = Math.round(h.reduce((s, o) => s + +o.resultado, 0) * 100) / 100;
  all("dia").forEach((e) => { e.textContent = sinal(dia); e.className = (e.tagName === "B" ? "" : "mid ") + cls(dia); });
  setAll("diaN", String(h.length));
  setAll("diaWL", h.filter((o) => +o.resultado > 0).length + " / " + h.filter((o) => +o.resultado <= 0).length);
  setAll("diaTx", usd(h.reduce((s, o) => s + +(o.taxas || 0), 0)));

  const on = conta.robo_ligado, et = etapaAtual();
  all("robobox").forEach((e) => e.classList.toggle("on", on));
  all("roboT").forEach((e) => (e.innerHTML = '<span class="dot"></span>' + (on ? "ROBÔ ATIVO" : "ROBÔ DESLIGADO")));
  setAll("roboS", on ? ETAPAS[Math.max(et, 0)][0] : "Toque para ligar o robô", "lab");
  setAll("roboBtn", on ? "Desligar" : "Ligar", on ? "bt" : "bt g");
  setAll("roboBig", on ? "DESLIGAR ROBÔ" : "ATIVAR ROBÔ", on ? "bt r xl" : "bt g xl");
  $("tl").innerHTML = ETAPAS.map((s, i) => '<li class="' + (on && (i < et || (et === 4 && i === 4)) ? "done" : on && i === et ? "now" : "") + '"><i></i><span><b>' + s[0] + "</b><small>" + s[1] + "</small></span></li>").join("");

  const fechadas = ops.filter((o) => o.status === "fechada");
  all("ultimas").forEach((u) => (u.innerHTML = fechadas.length ? fechadas.slice(0, 5).map((o) =>
    "<li><span>Operação #" + String(o.numero).padStart(3, "0") + "<small>" + (o.lado === "compra" ? "Compra" : "Venda") + " · " + hora(o.fechada_em) + "</small></span><span class=\"" + cls(o.resultado) + "\">" + sinal(o.resultado) + "</span></li>").join("")
    : '<li class="empty">Ligue o robô para começar</li>'));

  const ext = [
    ...fechadas.map((o) => ({ t: o.fechada_em, a: "Operação #" + String(o.numero).padStart(3, "0"), b: (o.lado === "compra" ? "Compra" : "Venda") + " BTC · taxa " + usd(o.taxas || 0), v: +o.resultado, s: true })),
    ...movs.map((m) => ({ t: m.criado_em, a: { inicial: "Saldo inicial (demo)", deposito: "Depósito (fictício)", saque: "Saque (fictício)" }[m.tipo], b: "", v: +m.valor, s: false })),
  ].sort((x, y) => new Date(y.t) - new Date(x.t)).slice(0, 60);
  all("extrato").forEach((u) => (u.innerHTML = ext.length ? ext.map((e) =>
    "<li><span>" + esc(e.a) + "<small>" + dataHora(e.t) + (e.b ? " · " + esc(e.b) : "") + "</small></span><span class=\"" + cls(e.v) + "\">" + (e.s ? sinal(e.v) : usd(e.v)) + "</span></li>").join("")
    : '<li class="empty">Sem movimentações</li>'));

  $("pNome").textContent = conta.nome || "Cliente";
  $("pPar").textContent = conta.par.replace("USDT", "/USDT");
  renderOperacaoAtual();
}
setInterval(() => { if (user && conta) { renderOperacaoAtual(); if (conta.robo_ligado) render(); } }, 1000);

conectarCotacao();
}

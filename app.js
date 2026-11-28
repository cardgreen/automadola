// AutomaDólar — tela do cliente (ambiente demonstrativo)
import { sb, $, esc, usd, sinal, cls, preco, pct, dataHora, inicioHojeBR, num, toast, confirmar, cotacaoAoVivo, binance } from "./config.js";
import { ESTRATEGIAS, resultadoOperacao, comSlippage } from "./supabase/functions/_compartilhado/motor.js";

let iniciado = false, user = null, conta = null, cfg = null, ops = [], fechadas = [], fechs = [];
let precoAtual = null, canal = null, rtOk = false, loop = null, periodo = 7, vistos = null, admin = false;

/* ================= LOGIN ================= */
let cadastro = false;
$("bTroca").addEventListener("click", () => {
  cadastro = !cadastro;
  $("lNome").hidden = !cadastro;
  $("bEntrar").textContent = cadastro ? "Criar conta" : "Entrar";
  $("bTroca").textContent = cadastro ? "Já tenho conta. Entrar" : "Ainda não tem conta? Criar conta";
  $("iSenha").autocomplete = cadastro ? "new-password" : "current-password";
  $("lErr").textContent = "";
});
$("fLogin").addEventListener("submit", async (e) => {
  e.preventDefault();
  const email = $("iEmail").value.trim(), senha = $("iSenha").value, nome = $("iNome").value.trim();
  if (!email || senha.length < 8) { $("lErr").textContent = "Informe o e-mail e uma senha com pelo menos 8 caracteres."; return; }
  $("bEntrar").disabled = true; $("lErr").textContent = "";
  try {
    if (cadastro) {
      const { data, error } = await sb.auth.signUp({ email, password: senha, options: { data: { nome: nome || email.split("@")[0] }, emailRedirectTo: location.origin + location.pathname } });
      if (error) throw error;
      if (!data.session) $("lErr").textContent = "Conta criada. Enviamos um link de confirmação para o seu e-mail. Confirme e depois entre.";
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

/* ---- esqueci a senha ---- */
let recuperando = false;
$("bEsqueci").addEventListener("click", async () => {
  const email = $("iEmail").value.trim();
  if (!email) { $("lErr").textContent = "Digite seu e-mail no campo acima e toque em \"Esqueci minha senha\" de novo."; $("iEmail").focus(); return; }
  $("bEsqueci").disabled = true;
  const { error } = await sb.auth.resetPasswordForEmail(email, { redirectTo: location.origin + location.pathname });
  $("bEsqueci").disabled = false;
  $("lErr").textContent = error ? (/rate limit/i.test(error.message) ? "Muitos pedidos seguidos. Aguarde alguns minutos e tente de novo." : error.message)
    : "Se este e-mail tiver conta, enviamos um link para criar uma nova senha. Confira também a caixa de spam.";
});
function mostrarNovaSenha() {
  recuperando = true;
  $("login").hidden = false; $("app").hidden = true;
  $("fLogin").hidden = true; $("bTroca").hidden = true; $("bEsqueci").hidden = true; $("fNova").hidden = false;
  $("iNova").focus();
}
$("fNova").addEventListener("submit", async (e) => {
  e.preventDefault();
  const a = $("iNova").value, b = $("iNova2").value;
  if (a.length < 8) { $("nErr").textContent = "A senha precisa ter pelo menos 8 caracteres."; return; }
  if (a !== b) { $("nErr").textContent = "As duas senhas não são iguais."; return; }
  $("bNova").disabled = true;
  const { error } = await sb.auth.updateUser({ password: a });
  $("bNova").disabled = false;
  if (error) { $("nErr").textContent = error.message; return; }
  recuperando = false;
  $("fNova").hidden = true; $("fLogin").hidden = false; $("bTroca").hidden = false; $("bEsqueci").hidden = false;
  history.replaceState(null, "", location.pathname);
  iniciado = false; const { data } = await sb.auth.getSession(); entrar(data.session);
  toast("Senha alterada");
});

sb.auth.onAuthStateChange((ev, session) => {
  if (ev === "PASSWORD_RECOVERY" || /type=recovery/.test(location.hash)) { user = session?.user ?? null; iniciado = true; mostrarNovaSenha(); return; }
  if (recuperando) return;
  entrar(session);
});
function entrar(session) {
  const novo = session?.user ?? null;
  if (iniciado && novo?.id === user?.id) return;
  iniciado = true; user = novo; vistos = null;
  $("login").hidden = !!user; $("app").hidden = !user;
  clearInterval(loop); if (canal) { sb.removeChannel(canal); canal = null; rtOk = false; }
  if (user) {
    $("pEmail").textContent = user.email;
    setTimeout(async () => {
      carregar(); assinar();
      const { data } = await sb.rpc("is_admin"); admin = !!data; $("lAdmin").hidden = !admin;
    }, 0);
    loop = setInterval(carregar, 15000);
  }
}

/* ================= DADOS ================= */
async function carregar() {
  if (!user) return;
  const [c, o, h, f, e] = await Promise.all([
    sb.from("contas").select("*").maybeSingle(),
    sb.from("operacoes").select("*").order("id", { ascending: false }).limit(150),
    sb.from("operacoes").select("fechada_em,resultado,taxas").eq("status", "fechada").order("fechada_em", { ascending: true }).limit(5000),
    sb.from("fechamentos_diarios").select("*").order("dia", { ascending: false }).limit(60),
    sb.from("estrategia_config").select("estrategia,intervalo,risco,pausado,motivo_pausa").eq("id", 1).maybeSingle(),
  ]);
  if (c.data) conta = c.data;
  if (o.data) ops = o.data;
  if (h.data) fechadas = h.data;
  if (f.data) fechs = f.data;
  if (e.data) cfg = e.data;
  render();
}
function assinar() {
  canal = sb.channel("cliente-" + user.id)
    .on("postgres_changes", { event: "*", schema: "public", table: "contas", filter: "user_id=eq." + user.id }, carregar)
    .on("postgres_changes", { event: "*", schema: "public", table: "operacoes", filter: "user_id=eq." + user.id }, carregar)
    .on("postgres_changes", { event: "*", schema: "public", table: "estrategia_config" }, carregar)
    .subscribe((st) => { rtOk = st === "SUBSCRIBED"; renderConexao(); });
}

/* ================= AÇÕES ================= */
$("sw").addEventListener("click", async () => {
  if (!conta) return;
  const ligar = !conta.robo_ligado;
  if (!ligar && ops.some((o) => o.status === "aberta")) {
    if (!(await confirmar("Desligar o robô?", "A operação simulada em andamento será encerrada agora, no preço atual do mercado.", "Desligar"))) return;
  }
  $("sw").disabled = true;
  const { error } = await sb.rpc("ligar_robo", { p_ligar: ligar });
  if (error) { $("sw").disabled = false; toast(error.message); return; }
  conta.robo_ligado = ligar; conta.status = ligar ? "buscando" : "desligado"; render();
  toast(ligar ? "Robô ligado" : "Robô desligado");
  await sb.functions.invoke("robo", { body: { acao: "passo" } }).catch(() => {});
  $("sw").disabled = false;
  carregar();
});
$("bReiniciar").addEventListener("click", async () => {
  if (!(await confirmar("Reiniciar a simulação?", "O saldo virtual volta para US$ 1.000 e o robô é desligado. O histórico continua guardado.", "Reiniciar"))) return;
  const { error } = await sb.rpc("reiniciar_simulacao");
  toast(error ? error.message : "Simulação reiniciada"); carregar();
});
document.addEventListener("click", (e) => {
  const v = e.target.closest("button[data-v]");
  if (v) {
    document.querySelectorAll(".view").forEach((s) => s.classList.toggle("cur", s.id === "v-" + v.dataset.v));
    document.querySelectorAll(".nav button").forEach((n) => (n === v ? n.setAttribute("aria-current", "page") : n.removeAttribute("aria-current")));
    window.scrollTo(0, 0);
  }
  const p = e.target.closest("button[data-per]");
  if (p) {
    periodo = +p.dataset.per;
    document.querySelectorAll("[data-per]").forEach((b) => b.setAttribute("aria-pressed", b === p));
    desenharGrafico();
  }
});
document.addEventListener("visibilitychange", () => { if (!document.hidden) carregar(); });

/* ================= COTAÇÃO ================= */
cotacaoAoVivo((c, v) => {
  precoAtual = c;
  $("tPreco").textContent = "US$ " + preco(c);
  $("tVar").textContent = (v >= 0 ? "+" : "") + v.toFixed(2) + "%"; $("tVar").className = cls(v);
  renderOperacao();
});
setInterval(() => { if (user) { renderConexao(); renderRobo(); } }, 2000);

/* ================= TELA ================= */
const contador = (lista) => {
  const f = lista.filter((o) => o.status !== "aberta" && o.resultado != null);
  return '<span class="pos">' + f.filter((o) => +o.resultado > 0).length + '</span>/<span class="neg">' + f.filter((o) => +o.resultado <= 0).length + "</span>";
};
const hora = (t) => new Date(t).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit", timeZone: "America/Sao_Paulo" });

function renderConexao() {
  if (!conta) return;
  const binOk = Date.now() - binance.ultima < 15000;
  const pausa = cfg?.pausado, on = conta.robo_ligado;
  let c = "off", t = "Robô desligado", s = binOk ? "Cotação da Binance ao vivo" : "Conectando à Binance…";
  if (pausa) { c = "parcial"; t = "Robôs pausados"; s = "Pausa feita pela administração"; }
  else if (on && binOk && rtOk) { c = "ok"; t = "Conectado"; s = "Operando automaticamente · simulação"; }
  else if (on) { c = "parcial"; t = "Reconectando…"; s = "O robô segue operando no servidor"; }
  $("conn").dataset.c = c; $("cTit").textContent = t; $("cSub").textContent = s;
  $("sw").setAttribute("aria-checked", on ? "true" : "false");
  $("sw").disabled = !!pausa && !on;
  $("pBin").textContent = binOk ? "Conectada" : "Reconectando";
}

function etapa() {
  if (cfg?.pausado) return "pausado";
  const aberta = ops.find((o) => o.status === "aberta");
  if (aberta) return "aberta";
  if (!conta?.robo_ligado) return "desligado";
  const ult = ops.find((o) => o.status === "fechada");
  if (ult && Date.now() - Date.parse(ult.fechada_em) < 3 * 60000) return "finalizada";
  return "analisando";
}
function renderRobo() {
  const e = etapa(), card = $("robo");
  card.dataset.e = e;
  const ult = ops.find((o) => o.status === "fechada");
  const T = {
    desligado: ["Robô desligado", "Ligue a chave acima para começar."],
    pausado: ["Robôs pausados", cfg?.motivo_pausa || "Pausa feita pela administração."],
    analisando: ["Robô operando", conta?.status_detalhe && conta.status === "buscando" ? conta.status_detalhe : "Analisando o mercado agora…"],
    aberta: ["Operação aberta", "Monitorando o mercado em tempo real…"],
    finalizada: ["Operação finalizada", ult ? "Resultado registrado: " + sinal(ult.resultado) + " · " + (ult.motivo_saida || "") : ""],
  }[e];
  $("rTit").textContent = T[0]; $("rSub").textContent = T[1];
  const idx = { analisando: 0, aberta: 1, finalizada: 2 }[e];
  ["p0", "p1", "p2"].forEach((id, i) => { $(id).className = "passo" + (idx == null ? "" : i < idx ? " feito" : i === idx ? " agora" : ""); });
  $("pBarra").style.width = idx == null ? "0" : (idx * 33.4) + "%";
}

function renderOperacao() {
  const a = ops.find((o) => o.status === "aberta");
  $("opLine").hidden = !a;
  if (!a) return;
  const ent = +a.preco_entrada, agora = precoAtual || ent;
  const parc = resultadoOperacao({ lado: a.lado, entrada: ent, saida: comSlippage(agora, a.lado, false), nocional: +a.valor }).liquido;
  $("oTxt").textContent = (a.lado === "compra" ? "Compra" : "Venda") + " #" + num(a.numero) + " · entrada US$ " + preco(ent);
  $("oParc").textContent = sinal(Math.round(parc * 100) / 100); $("oParc").className = cls(parc);
}

function linhaHist(o, curta) {
  const nova = vistos && !vistos.has(o.id) ? " nova" : "";
  const res = o.status === "aberta" ? '<td class="n">em aberto</td>' : '<td class="n ' + cls(o.resultado) + '">' + sinal(o.resultado) + "</td>";
  const dir = (o.lado === "compra" ? "Compra" : "Venda") + (curta ? "" : " #" + num(o.numero));
  if (curta) return '<tr class="' + (o.status === "aberta" ? "aberta" : "") + nova + '"><td>' + hora(o.status === "aberta" ? o.aberta_em : o.fechada_em) + "</td><td>" + dir + "</td>" + res + "</tr>";
  return '<tr class="' + (o.status === "aberta" ? "aberta" : "") + nova + '"><td>' + dataHora(o.status === "aberta" ? o.aberta_em : o.fechada_em) +
    "</td><td>" + dir + '<br><small class="mut">' + esc(o.status === "aberta" ? "em andamento" : (o.motivo_saida || "encerrada")) + '</small></td><td class="n">' + preco(o.preco_entrada) + "</td>" + res + "</tr>";
}

function desenharGrafico() {
  const s = $("graf"), W = s.clientWidth, H = s.clientHeight;
  if (!W) return;
  const desde = periodo ? Date.now() - periodo * 86400000 : 0;
  const lista = fechadas.filter((o) => Date.parse(o.fechada_em) >= desde);
  $("grafVazio").hidden = lista.length > 0;
  if (!lista.length) { s.innerHTML = ""; return; }
  let acc = 0;
  const pts = [{ t: desde || Date.parse(lista[0].fechada_em), v: 0 }, ...lista.map((o) => ({ t: Date.parse(o.fechada_em), v: (acc += +o.resultado) }))];
  pts.push({ t: Date.now(), v: acc });
  const t0 = pts[0].t, t1 = pts[pts.length - 1].t || t0 + 1;
  let lo = Math.min(0, ...pts.map((p) => p.v)), hi = Math.max(0, ...pts.map((p) => p.v));
  if (hi - lo < 1) { hi += 0.5; lo -= 0.5; }
  const pad = (hi - lo) * 0.12; lo -= pad; hi += pad;
  const L = 40, R = 10, T = 26, B = 22;
  const x = (t) => L + ((t - t0) / Math.max(1, t1 - t0)) * (W - L - R);
  const y = (v) => T + (1 - (v - lo) / (hi - lo)) * (H - T - B);
  const cor = acc >= 0 ? "#22c55e" : "#f87171";
  const d = pts.map((p, i) => (i ? "L" : "M") + x(p.t).toFixed(1) + " " + y(p.v).toFixed(1)).join(" ");
  const fmt = (v) => Math.abs(v) >= 1000 ? (v / 1000).toFixed(1).replace(".", ",") + "k" : Math.round(v).toString();
  const ticks = [lo + pad, 0, hi - pad].filter((v, i, a) => a.findIndex((w) => Math.abs(w - v) < (hi - lo) * 0.15) === i);
  const ndias = Math.min(5, Math.max(2, Math.round((t1 - t0) / 86400000) + 1));
  const xt = Array.from({ length: ndias }, (_, i) => t0 + (i / (ndias - 1)) * (t1 - t0));
  const xe = x(pts[pts.length - 1].t), ye = y(acc);
  const rot = sinal(Math.round(acc * 100) / 100), lw = rot.length * 6.6 + 14;
  s.innerHTML =
    '<defs><linearGradient id="ga" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="' + cor + '" stop-opacity=".35"/><stop offset="1" stop-color="' + cor + '" stop-opacity="0"/></linearGradient>' +
    '<filter id="gl"><feGaussianBlur stdDeviation="3" result="b"/><feMerge><feMergeNode in="b"/><feMergeNode in="SourceGraphic"/></feMerge></filter></defs>' +
    ticks.map((v) => '<line x1="' + L + '" x2="' + (W - R) + '" y1="' + y(v) + '" y2="' + y(v) + '" stroke="' + (Math.abs(v) < 1e-9 ? "#3a4a40" : "#1a231d") + '"/><text x="' + (L - 6) + '" y="' + (y(v) + 4) + '" fill="#7f8c84" font-size="10" text-anchor="end">' + fmt(v) + "</text>").join("") +
    (W > 300 ? xt.map((t) => '<text x="' + x(t) + '" y="' + (H - 4) + '" fill="#7f8c84" font-size="10" text-anchor="middle">' + new Date(t).toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit", timeZone: "America/Sao_Paulo" }) + "</text>").join("") : "") +
    '<path d="' + d + " L" + xe + " " + y(Math.max(lo, Math.min(0, hi))) + " L" + x(t0) + " " + y(Math.max(lo, Math.min(0, hi))) + ' Z" fill="url(#ga)"/>' +
    '<path d="' + d + '" fill="none" stroke="' + cor + '" stroke-width="2.6" stroke-linejoin="round" filter="url(#gl)"/>' +
    '<circle cx="' + xe + '" cy="' + ye + '" r="5" fill="' + cor + '" stroke="#050706" stroke-width="2"/>' +
    '<rect x="' + Math.min(W - R - lw, Math.max(L, xe - lw / 2)) + '" y="' + Math.max(0, ye - 30) + '" width="' + lw + '" height="20" rx="8" fill="' + (acc >= 0 ? "#123d22" : "#3b1414") + '" stroke="' + cor + '" stroke-opacity=".5"/>' +
    '<text x="' + (Math.min(W - R - lw, Math.max(L, xe - lw / 2)) + lw / 2) + '" y="' + (Math.max(0, ye - 30) + 14) + '" fill="#eef4ef" font-size="11" font-weight="700" text-anchor="middle">' + esc(rot) + "</text>";
}
new ResizeObserver(() => desenharGrafico()).observe($("graf"));

function render() {
  if (!conta) return;
  renderConexao(); renderRobo(); renderOperacao();
  const acum = +conta.saldo - +conta.capital, p = +conta.capital ? acum / +conta.capital : 0;
  $("sSaldo").textContent = usd(conta.saldo);
  $("sAcum").textContent = sinal(acum); $("sAcum").className = "v " + cls(acum);
  $("sPct").textContent = (p > 0 ? "+" : "") + pct(p) + (p >= 0 ? " ↗" : " ↘"); $("sPct").className = "chipv" + (p < 0 ? " neg" : "");
  desenharGrafico();

  $("cnt0").innerHTML = contador(ops); $("cnt1").innerHTML = contador(ops);
  $("tUlt").innerHTML = ops.length ? ops.slice(0, 4).map((o) => linhaHist(o, true)).join("") : '<tr><td colspan="3" class="vazio-l">Nenhuma operação ainda. Ligue o robô.</td></tr>';
  $("tHist").innerHTML = ops.length ? ops.map((o) => linhaHist(o, false)).join("") : '<tr><td colspan="4" class="vazio-l">Nenhuma operação ainda.</td></tr>';
  vistos = new Set(ops.map((o) => o.id));

  const ini = inicioHojeBR(), hoje = fechadas.filter((o) => new Date(o.fechada_em) >= ini);
  const dia = hoje.reduce((s, o) => s + +o.resultado, 0), hPos = hoje.filter((o) => +o.resultado > 0).length;
  $("hData").textContent = new Date().toLocaleDateString("pt-BR", { weekday: "long", day: "2-digit", month: "2-digit", timeZone: "America/Sao_Paulo" });
  $("hRes").textContent = sinal(dia); $("hRes").className = "v " + cls(dia);
  $("hN").textContent = hoje.length; $("hAc").textContent = hoje.length ? pct(hPos / hoje.length, 0) : "—";
  const tPos = fechadas.filter((o) => +o.resultado > 0).length, tRes = fechadas.reduce((s, o) => s + +o.resultado, 0);
  $("tN").textContent = fechadas.length; $("tWL").innerHTML = '<span class="pos">' + tPos + '</span> / <span class="neg">' + (fechadas.length - tPos) + "</span>";
  $("tAc").textContent = fechadas.length ? pct(tPos / fechadas.length) : "—";
  $("tTx").textContent = usd(fechadas.reduce((s, o) => s + +(o.taxas || 0), 0));
  $("tRes").textContent = sinal(tRes); $("tRes").className = cls(tRes);
  $("lFech").innerHTML = fechs.length ? fechs.map((f) =>
    "<li><span>" + new Date(f.dia + "T12:00:00").toLocaleDateString("pt-BR", { weekday: "short", day: "2-digit", month: "2-digit" }) +
    "<small>" + f.operacoes + " operações · " + f.positivas + " positivas · " + f.negativas + " negativas · saldo " + usd(f.saldo_final) + "</small></span>" +
    '<span class="' + cls(f.resultado) + '">' + sinal(f.resultado) + "</span></li>").join("") : '<li class="empty">O primeiro fechamento aparece depois da meia-noite.</li>';

  $("pNome").textContent = conta.nome || "Cliente";
  if (cfg) {
    $("pEst").textContent = (ESTRATEGIAS[cfg.estrategia]?.nome || cfg.estrategia) + " · " + (cfg.intervalo === "1h" ? "1h" : "15 min");
    $("pRisco").textContent = "até " + pct(cfg.risco) + " do saldo";
  }
}

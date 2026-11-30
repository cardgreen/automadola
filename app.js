// AutomaDólar — apresentação + app do cliente (ambiente demonstrativo)
import { sb, $, esc, usd, sinal, cls, preco, pct, dataHora, inicioHojeBR, num, toast, confirmar } from "./config.js?v=18";
import { ESTRATEGIAS, resultadoOperacao, comSlippage } from "./supabase/functions/_compartilhado/motor.js?v=18";
import { t, idioma, definirIdioma, aplicar, FAQ, CHAVES, LOCALE } from "./i18n.js?v=18";
import { iniciarCotacoes, aoAtualizar, cotacoes, montarFaixa, montarGrade, iniciarTerminal, montarAtividade, iniciarVarredura } from "./mercado.js?v=18";

let iniciado = false, user = null, conta = null, cfg = null, ops = [], fechadas = [], fechs = [], tickets = [];
let ciclo = null, primeira = null;
let canal = null, rtOk = false, loop = null, periodo = 7, vistos = null, telaLogin = false;
let termLanding = null, termApp = null, landingPronta = false, varLanding = null, varApp = null, filtroEst = "atual";
const antiga = (o) => !o.estrategia || o.estrategia === "momento_1m_antigo";
const doFiltro = (lista) => filtroEst === "todas" ? lista : lista.filter((o) => (filtroEst === "antiga") === antiga(o));

aplicar();
iniciarCotacoes();
document.querySelectorAll("select[data-idioma]").forEach((s) => s.addEventListener("change", () => { definirIdioma(s.value); render(); renderLanding(); aoTrocarIdioma(); }));

/* ================= TELAS ================= */
function mostrar(qual) {
  $("landing").hidden = qual !== "landing";
  $("login").hidden = qual !== "login";
  $("app").hidden = qual !== "app";
  window.scrollTo(0, 0);
  if (qual === "landing") iniciarLanding();
}
document.addEventListener("click", (e) => {
  const a = e.target.closest("[data-abrir]");
  if (a) { modoCadastro(a.dataset.abrir === "cadastro"); telaLogin = true; mostrar("login"); $("iEmail").focus(); }
});
$("bVoltar").addEventListener("click", () => { telaLogin = false; mostrar("landing"); });

/* ================= APRESENTAÇÃO ================= */
function iniciarLanding() {
  if (!landingPronta) {
    landingPronta = true;
    montarFaixa($("faixa")); montarGrade($("grade")); fundoAnimado();
  }
  if (!termLanding) termLanding = iniciarTerminal($("termLanding"));
  if (!varLanding) varLanding = iniciarVarredura($("varLanding"));
  montarAtividade($("ativLanding"));
}
function renderLanding() { if (!$("landing").hidden) { montarAtividade($("ativLanding")); aplicar($("grade")); } }

function fundoAnimado() {
  const c = $("fundo"), x = c.getContext("2d"), pts = [];
  const quieto = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const tam = () => { c.width = innerWidth * devicePixelRatio; c.height = innerHeight * devicePixelRatio; };
  tam(); addEventListener("resize", tam);
  for (let i = 0; i < 46; i++) pts.push({ x: Math.random(), y: Math.random(), vx: (Math.random() - .5) * .0006, vy: (Math.random() - .5) * .0006, r: Math.random() * 1.8 + .6 });
  const desenhar = () => {
    if ($("landing").hidden) return requestAnimationFrame(desenhar);
    const W = c.width, H = c.height; x.clearRect(0, 0, W, H);
    for (const p of pts) { if (!quieto) { p.x += p.vx; p.y += p.vy; } if (p.x < 0 || p.x > 1) p.vx *= -1; if (p.y < 0 || p.y > 1) p.vy *= -1; }
    for (let i = 0; i < pts.length; i++) for (let j = i + 1; j < pts.length; j++) {
      const a = pts[i], b = pts[j], d = Math.hypot((a.x - b.x) * W, (a.y - b.y) * H);
      if (d < 150 * devicePixelRatio) { x.strokeStyle = `rgba(34,197,94,${(1 - d / (150 * devicePixelRatio)) * .18})`; x.lineWidth = devicePixelRatio; x.beginPath(); x.moveTo(a.x * W, a.y * H); x.lineTo(b.x * W, b.y * H); x.stroke(); }
    }
    for (const p of pts) { x.fillStyle = "rgba(74,222,128,.7)"; x.beginPath(); x.arc(p.x * W, p.y * H, p.r * devicePixelRatio, 0, 7); x.fill(); }
    if (!quieto) requestAnimationFrame(desenhar);
  };
  desenhar();
}

/* ================= LOGIN ================= */
let cadastro = false;
function modoCadastro(v) {
  cadastro = v;
  $("lNome").hidden = !cadastro;
  $("bEntrar").textContent = cadastro ? "Criar conta" : "Entrar";
  $("bTroca").textContent = cadastro ? "Já tenho conta. Entrar" : "Ainda não tem conta? Criar conta";
  $("iSenha").autocomplete = cadastro ? "new-password" : "current-password";
  $("lErr").textContent = "";
}
$("bTroca").addEventListener("click", () => modoCadastro(!cadastro));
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
    $("lErr").textContent = /invalid login/i.test(m) ? "E-mail ou senha incorretos." : /not confirmed/i.test(m) ? "Confirme seu e-mail pelo link que enviamos." : /already registered/i.test(m) ? "Este e-mail já tem conta. Entre com sua senha." : /rate limit/i.test(m) ? "Muitos pedidos seguidos. Aguarde alguns minutos e tente de novo." : m;
  } finally { $("bEntrar").disabled = false; }
});
$("bSair").addEventListener("click", () => { telaLogin = false; sb.auth.signOut(); });

/* ---- esqueci a senha (com espera entre pedidos para não estourar o limite de e-mails) ---- */
let recuperando = false;
$("bEsqueci").addEventListener("click", async () => {
  const email = $("iEmail").value.trim();
  if (!email) { $("lErr").textContent = "Digite seu e-mail no campo acima e toque em \"Esqueci minha senha\" de novo."; $("iEmail").focus(); return; }
  let ult = 0; try { ult = +localStorage.getItem("am_rec") || 0; } catch (_) {}
  const falta = Math.ceil((ult + 5 * 60000 - Date.now()) / 60000);
  if (falta > 0) { $("lErr").textContent = `Já enviamos um link há pouco. Confira seu e-mail (e o spam) ou tente de novo em ${falta} min.`; return; }
  $("bEsqueci").disabled = true;
  const { error } = await sb.auth.resetPasswordForEmail(email, { redirectTo: location.origin + location.pathname });
  $("bEsqueci").disabled = false;
  if (!error) { try { localStorage.setItem("am_rec", String(Date.now())); } catch (_) {} }
  $("lErr").textContent = error ? (/rate limit/i.test(error.message) ? "O servidor de e-mail está no limite de envios. Aguarde cerca de 1 hora e tente uma única vez." : error.message)
    : "Se este e-mail tiver conta, enviamos um link para criar uma nova senha. Confira também a caixa de spam.";
});
function mostrarNovaSenha() {
  recuperando = true; mostrar("login");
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
  clearInterval(loop); if (canal) { sb.removeChannel(canal); canal = null; rtOk = false; }
  if (!user) { mostrar(telaLogin ? "login" : "landing"); return; }
  mostrar("app");
  $("pEmail").textContent = user.email;
  setTimeout(async () => {
    carregar(); assinar(); carregarTickets(); iniciarChat();
    if (!termApp) termApp = iniciarTerminal($("termApp"), { comAtividade: false });
    if (!varApp) varApp = iniciarVarredura($("varApp"), () => ops.find((o) => o.status === "aberta"));
    const { data } = await sb.rpc("is_admin"); $("lAdmin").hidden = !data;
  }, 0);
  loop = setInterval(carregar, 15000);
}

/* ================= DADOS ================= */
async function carregar() {
  if (!user) return;
  const [c, o, h, f, e, ac] = await Promise.all([
    sb.from("contas").select("*").maybeSingle(),
    sb.from("operacoes").select("*").order("id", { ascending: false }).limit(150),
    sb.from("operacoes").select("fechada_em,resultado,taxas,estrategia").eq("status", "fechada").order("fechada_em", { ascending: true }).limit(5000),
    sb.from("fechamentos_diarios").select("*").order("dia", { ascending: false }).limit(60),
    sb.from("estrategia_config").select("estrategia,intervalo,risco,pausado,motivo_pausa,meta_diaria").eq("id", 1).maybeSingle(),
    sb.from("analises_ciclo").select("*").order("vela", { ascending: false }).limit(1).maybeSingle(),
  ]);
  if (ac.data) ciclo = ac.data;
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
    .on("postgres_changes", { event: "INSERT", schema: "public", table: "analises_ciclo" }, carregar)
    .on("postgres_changes", { event: "*", schema: "public", table: "tickets", filter: "user_id=eq." + user.id }, carregarTickets)
    .on("postgres_changes", { event: "INSERT", schema: "public", table: "ticket_mensagens" }, carregarTickets)
    .subscribe((st) => { rtOk = st === "SUBSCRIBED"; renderConexao(); });
}

/* ================= AÇÕES ================= */
// Chave e botão fazem a mesma coisa: parados → abre a janela de valor; rodando → parar agentes.
async function alternarRobo() {
  if (!conta) return;
  if (!conta.robo_ligado) { abrirValor(); return; }
  const aberta = ops.some((o) => o.status === "aberta");
  if (!(await confirmar(t("parar_conf_t"), aberta ? t("parar_conf_aberta") : t("parar_conf_p"), t("parar_agentes")))) { render(); return; }
  ocupado(true);
  const { error } = await sb.rpc("ligar_robo", { p_ligar: false });
  ocupado(false);
  if (error) { toast(error.message); render(); return; }
  conta.robo_ligado = false; conta.status = aberta ? "em_operacao" : "desligado"; render();
  toast(t("ag_parados_toast"));
  carregar();
}
const ocupado = (b) => { $("sw").disabled = $("bRobo").disabled = b; };

// Janela "Escolher valor da entrada"
const VALOR_MIN = 10;
function lerValor(txt) {
  let s = String(txt || "").replace(/[^\d.,]/g, "");
  if (s.includes(",")) s = s.replace(/\./g, "").replace(",", ".");
  if (!/^\d+(\.\d{1,2})?$/.test(s)) return null;
  return Number(s);
}
function validarValor() {
  const saldo = +conta.saldo, v = lerValor($("inValor").value);
  let erro = "";
  if ($("inValor").value.trim() === "") erro = "";
  else if (v == null) erro = t("v_invalido");
  else if (v < VALOR_MIN) erro = t("v_min");
  else if (v > saldo) erro = t("v_saldo");
  $("valErr").textContent = erro;
  const ok = v != null && v >= VALOR_MIN && v <= saldo && !cfg?.pausado;
  $("valIniciar").disabled = !ok;
  return ok ? v : null;
}
function abrirValor() {
  if (cfg?.pausado) { toast(t("pausa_adm")); return; }
  const saldo = +conta.saldo;
  $("valSaldo").textContent = usd(saldo);
  const sugestao = conta.valor_entrada && +conta.valor_entrada <= saldo ? +conta.valor_entrada : null;
  $("inValor").value = sugestao ? String(sugestao.toFixed(2)).replace(".", ",") : "";
  $("dlgValor").hidden = false;
  validarValor();
  setTimeout(() => $("inValor").focus(), 50);
}
const fecharValor = () => { $("dlgValor").hidden = true; render(); };
$("inValor").addEventListener("input", validarValor);
$("valCancelar").addEventListener("click", fecharValor);
$("fValor").addEventListener("submit", async (e) => {
  e.preventDefault();
  const v = validarValor();
  if (v == null) return;
  $("valIniciar").disabled = true;
  const { data, error } = await sb.rpc("iniciar_agentes", { p_valor: v });
  if (error) { $("valErr").textContent = error.message; $("valIniciar").disabled = false; return; }
  conta.valor_entrada = data ?? v; conta.robo_ligado = true; conta.status = "buscando";
  fecharValor();
  toast(t("ag_iniciados"));
  primeira = { carregando: true, em: new Date().toISOString() }; render();
  const { data: passo } = await sb.functions.invoke("robo", { body: { acao: "passo" } }).catch(() => ({ data: null }));
  primeira = passo && passo.analisado_em ? passo : { erro: true, em: new Date().toISOString() };
  carregar();
});
$("sw").addEventListener("click", alternarRobo);
$("bRobo").addEventListener("click", alternarRobo);
$("bReiniciar").addEventListener("click", async () => {
  if (!(await confirmar("Reiniciar a simulação?", "O saldo virtual volta para US$ 1.000 e o robô é desligado. O histórico continua guardado.", "Reiniciar"))) return;
  const { error } = await sb.rpc("reiniciar_simulacao");
  toast(error ? error.message : "Simulação reiniciada"); carregar();
});
function irPara(v) {
  $("app").dataset.v = v;
  document.querySelectorAll(".view").forEach((s) => s.classList.toggle("cur", s.id === "v-" + v));
  document.querySelectorAll(".nav button").forEach((n) => (n.dataset.v === v ? n.setAttribute("aria-current", "page") : n.removeAttribute("aria-current")));
  window.scrollTo(0, 0);
  if (v === "suporte") { $("navPonto").hidden = true; }
}
document.addEventListener("click", (e) => {
  const v = e.target.closest("[data-v],[data-ir]");
  if (v && !$("app").hidden) irPara(v.dataset.v || v.dataset.ir);
  const p = e.target.closest("button[data-per]");
  if (p) {
    periodo = +p.dataset.per;
    document.querySelectorAll("[data-per]").forEach((b) => b.setAttribute("aria-pressed", b === p));
    desenharGrafico();
  }
  const fe = e.target.closest("button[data-est]");
  if (fe) {
    filtroEst = fe.dataset.est;
    document.querySelectorAll("[data-est]").forEach((b) => b.setAttribute("aria-pressed", b === fe));
    render();
  }
  const s = e.target.closest("button[data-sup]");
  if (s) {
    document.querySelectorAll("[data-sup]").forEach((b) => b.setAttribute("aria-pressed", b.dataset.sup === s.dataset.sup));
    $("sup-chat").hidden = s.dataset.sup !== "chat"; $("sup-tickets").hidden = s.dataset.sup !== "tickets";
  }
});
document.addEventListener("visibilitychange", () => { if (!document.hidden && user) carregar(); });

/* ================= COTAÇÃO NO TOPO ================= */
aoAtualizar((s) => {
  if (s !== "btcusdt") return;
  const q = cotacoes.btcusdt, v = ((q.c - q.o) / q.o) * 100;
  $("tPreco").textContent = "US$ " + preco(q.c);
  $("tVar").textContent = (v >= 0 ? "+" : "") + v.toFixed(2) + "%"; $("tVar").className = cls(v);
  if (user) renderOperacao();
});
setInterval(() => { if (user && conta) { renderConexao(); renderRobo(); } }, 2000);

/* ================= SUPORTE: ASSISTENTE ================= */
const chat = [];
function iniciarChat() {
  if (!chat.length) chat.push({ de: "bot", txt: t("assistente_ola") });
  renderChat();
}
function respostaMeu() {
  if (!conta) return "…";
  const acum = +conta.saldo - +conta.capital, ini = inicioHojeBR();
  const hoje = fechadas.filter((o) => new Date(o.fechada_em) >= ini), dia = hoje.reduce((s, o) => s + +o.resultado, 0);
  const aberta = ops.find((o) => o.status === "aberta");
  const L = {
    pt: `Seu saldo virtual é ${usd(conta.saldo)} (resultado acumulado ${sinal(acum)}). Hoje: ${hoje.length} operações, ${sinal(dia)}. O robô está ${conta.robo_ligado ? "ligado" : "desligado"}${aberta ? " e com uma operação aberta" : ""}.`,
    en: `Your virtual balance is ${usd(conta.saldo)} (total result ${sinal(acum)}). Today: ${hoje.length} trades, ${sinal(dia)}. The robot is ${conta.robo_ligado ? "on" : "off"}${aberta ? " with an open trade" : ""}.`,
    es: `Tu saldo virtual es ${usd(conta.saldo)} (resultado acumulado ${sinal(acum)}). Hoy: ${hoje.length} operaciones, ${sinal(dia)}. El robot está ${conta.robo_ligado ? "encendido" : "apagado"}${aberta ? " y con una operación abierta" : ""}.`,
  };
  return L[idioma()] || L.pt;
}
function responder(id) {
  const f = (FAQ[idioma()] || FAQ.pt).find((x) => x.id === id);
  if (!f) return;
  chat.push({ de: "eu", txt: f.q }, { de: "bot", txt: f.a === "@meu" ? respostaMeu() : f.a, id });
  renderChat();
}
function renderChat() {
  $("chatMsgs").innerHTML = chat.map((m) => `<div class="msg ${m.de}">${esc(m.txt)}${m.id === "equipe" ? `<button class="link mini-b" data-sup="tickets">${esc(t("chamados"))} →</button>` : ""}</div>`).join("");
  $("chatMsgs").scrollTop = $("chatMsgs").scrollHeight;
  $("chatSug").innerHTML = (FAQ[idioma()] || FAQ.pt).map((f) => `<button class="sug" data-faq="${f.id}">${esc(f.q)}</button>`).join("");
}
$("chatSug").addEventListener("click", (e) => { const b = e.target.closest("[data-faq]"); if (b) responder(b.dataset.faq); });
$("fChat").addEventListener("submit", (e) => {
  e.preventDefault();
  const q = $("iChat").value.trim(); if (!q) return;
  $("iChat").value = "";
  const baixo = q.toLowerCase();
  let melhor = null, pontos = 0;
  for (const [id, chaves] of Object.entries(CHAVES)) {
    const n = chaves.filter((c) => baixo.includes(c)).length;
    if (n > pontos) { pontos = n; melhor = id; }
  }
  const f = melhor && (FAQ[idioma()] || FAQ.pt).find((x) => x.id === melhor);
  const naoSei = { pt: "Não tenho uma resposta pronta para isso. Abra um chamado em \"Meus chamados\" que a equipe responde.", en: "I don't have a ready answer for that. Open a ticket in \"My tickets\" and the team will reply.", es: "No tengo una respuesta lista para eso. Abre un ticket en \"Mis tickets\" y el equipo responderá." };
  chat.push({ de: "eu", txt: q }, f ? { de: "bot", txt: f.a === "@meu" ? respostaMeu() : f.a, id: f.id } : { de: "bot", txt: naoSei[idioma()] || naoSei.pt, id: "equipe" });
  renderChat();
});

/* ================= SUPORTE: CHAMADOS ================= */
async function carregarTickets() {
  if (!user) return;
  const { data } = await sb.from("tickets").select("*, ticket_mensagens(*)").order("atualizado_em", { ascending: false }).limit(30);
  const antes = new Set(tickets.filter((x) => x.status === "respondido").map((x) => x.id));
  tickets = data || [];
  const novos = tickets.filter((x) => x.status === "respondido");
  $("nResp").hidden = !novos.length; $("nResp").textContent = novos.length;
  if (novos.some((x) => !antes.has(x.id)) && !$("v-suporte").classList.contains("cur")) $("navPonto").hidden = false;
  renderTickets();
}
function renderTickets() {
  $("lTickets").innerHTML = tickets.length ? tickets.map((tk) => {
    const msgs = (tk.ticket_mensagens || []).sort((a, b) => a.id - b.id);
    return `<details class="card ticket" ${tk.status === "respondido" ? "open" : ""}><summary><b>#${tk.id} · ${esc(tk.assunto)}</b><span class="st st-${tk.status}">${esc(t("status_" + tk.status))}</span></summary>
      ${msgs.map((m) => `<div class="msg ${m.autor === "cliente" ? "eu" : "bot"}"><small>${esc(m.autor === "cliente" ? t("voce") : t("equipe"))} · ${dataHora(m.criado_em)}</small>${esc(m.texto)}</div>`).join("")}
      ${tk.status !== "fechado" ? `<form class="chat-form" data-resp="${tk.id}"><input maxlength="2000" placeholder="${esc(t("digite"))}"><button class="bt g">${esc(t("responder"))}</button></form>` : ""}</details>`;
  }).join("") : `<p class="vazio-l">${esc(t("sem_chamados"))}</p>`;
}
$("fTicket").addEventListener("submit", async (e) => {
  e.preventDefault();
  const a = $("tAssunto").value.trim(), m = $("tTexto").value.trim();
  if (a.length < 3 || !m) { $("tErr").textContent = "Preencha o assunto e a mensagem."; return; }
  const { error } = await sb.rpc("abrir_ticket", { p_assunto: a, p_texto: m });
  $("tErr").textContent = error ? error.message : "";
  if (!error) { $("tAssunto").value = $("tTexto").value = ""; toast("Chamado enviado"); carregarTickets(); }
});
$("lTickets").addEventListener("submit", async (e) => {
  const f = e.target.closest("form[data-resp]"); if (!f) return;
  e.preventDefault();
  const i = f.querySelector("input"), v = i.value.trim(); if (!v) return;
  const { error } = await sb.rpc("responder_ticket", { p_ticket: +f.dataset.resp, p_texto: v });
  if (error) toast(error.message); else { i.value = ""; carregarTickets(); }
});

/* ================= TELA ================= */
const contador = (lista) => {
  const f = lista.filter((o) => o.resultado != null);
  return '<span class="pos">' + f.filter((o) => +o.resultado > 0).length + '</span>/<span class="neg">' + f.filter((o) => +o.resultado <= 0).length + "</span>";
};
const hora = (d) => new Date(d).toLocaleTimeString(LOCALE[idioma()], { hour: "2-digit", minute: "2-digit", timeZone: "America/Sao_Paulo" });

// Meta diária da demo: resultado líquido das operações fechadas hoje (horário de Brasília) contra uma fração do saldo do início do dia.
function metaHoje() {
  const ini = inicioHojeBR();
  const lucro = fechadas.filter((o) => new Date(o.fechada_em) >= ini).reduce((s, o) => s + +o.resultado, 0);
  const frac = +(cfg?.meta_diaria || 0), base = +(conta?.saldo || 0) - lucro;
  return { lucro, alvo: base * frac, batida: frac > 0 && base > 0 && lucro >= base * frac };
}
function renderConexao() {
  if (!conta) return;
  const binOk = Date.now() - (cotacoes.btcusdt?.t || 0) < 15000;
  const pausa = cfg?.pausado, on = conta.robo_ligado;
  $("sw").setAttribute("aria-checked", on ? "true" : "false");
  $("sw").disabled = !!pausa && !on;
  $("pBin").textContent = binOk ? "✓" : "…";
}

function etapa() {
  if (cfg?.pausado) return "pausado";
  if (ops.find((o) => o.status === "aberta")) return "aberta";
  if (!conta?.robo_ligado) return "desligado";
  const ult = ops.find((o) => o.status === "fechada");
  if (ult && Date.now() - Date.parse(ult.fechada_em) < 3 * 60000) return "finalizada";
  if (metaHoje().batida) return "meta";
  return "analisando";
}
function renderRobo() {
  const e = etapa();
  const ult = ops.find((o) => o.status === "fechada");
  const detServidor = idioma() === "pt" && conta?.status === "buscando" && conta.status_detalhe ? conta.status_detalhe : t("robo_op_p");
  const on = conta?.robo_ligado;
  const T = {
    desligado: [t("ag_desl_t"), t("ag_desl_p")],
    pausado: [t("pausados"), cfg?.motivo_pausa || t("pausa_adm")],
    analisando: [t("ag_on_t"), detServidor],
    aberta: [t("op_aberta_t"), on ? t("op_aberta_p") : t("ag_parado_aberta_p")],
    finalizada: [t("op_final_t"), ult ? t("res_reg") + ": " + sinal(ult.resultado) : ""],
    meta: [t("f_meta"), t("f_meta_p")],
  }[e];
  for (const card of [$("robo")]) {
    card.dataset.e = e;
    card.querySelector(".rTit").textContent = T[0]; card.querySelector(".rSub").textContent = T[1];
  }
  const idx = { analisando: 0, aberta: 1, finalizada: 2 }[e];
  ["p0", "p1", "p2"].forEach((id, i) => { $(id).className = "passo" + (idx == null ? "" : i < idx ? " feito" : i === idx ? " agora" : ""); });
  $("pBarra").style.width = idx == null ? "0" : (idx * 33.4) + "%";
  $("bRobo").textContent = on ? t("parar_agentes") : t("escolher_valor");
  const temValor = on && +conta.valor_entrada > 0;
  $("agValor").hidden = !temValor;
  if (temValor) $("agValorV").textContent = usd(conta.valor_entrada);
  $("bRobo").className = "bt full " + (on ? "r" : "g");
  $("bRobo").disabled = !!cfg?.pausado && !on;
}

// Bloco "Última análise / Decisão do ciclo / Próxima verificação" do card dos agentes.
const hm = (iso) => new Date(iso).toLocaleTimeString(LOCALE[idioma()], { hour: "2-digit", minute: "2-digit", timeZone: "America/Sao_Paulo" });
const sigla = (par) => par.replace("USDT", "");
function renderAnalise() {
  const on = conta?.robo_ligado;
  $("agInfo").hidden = !on;
  if (!on) return;
  const ms = (cfg?.intervalo === "15m" ? 15 : 60) * 60000, agora = Date.now();
  const proxFech = Math.floor(agora / ms) * ms + ms;
  $("aiProx").textContent = hm(proxFech) + " · " + t("ai_aguarda_candle");
  const aberta = ops.find((o) => o.status === "aberta");
  // 1) logo depois de iniciar: primeira varredura
  const usarPrimeira = primeira && (!ciclo || Date.parse(primeira.em || primeira.analisado_em) >= Date.parse(ciclo.analisado_em));
  if (usarPrimeira) {
    if (primeira.carregando) { $("aiHora").textContent = hm(primeira.em); $("aiDec").textContent = t("ai_varrendo"); $("aiAtivos").textContent = ""; return; }
    if (primeira.erro || !primeira.varredura) { $("aiHora").textContent = hm(primeira.em); $("aiDec").textContent = t("dec_indisp"); $("aiAtivos").textContent = ""; return; }
    const itens = primeira.varredura.itens || [];
    $("aiHora").textContent = hm(primeira.analisado_em);
    $("aiAtivos").textContent = t("ai_ativos") + ": " + itens.map((x) => sigla(x.par) + (x.status === "indisponivel" ? " (" + t("st_indisp").toLowerCase() + ")" : "")).join(", ");
    const btc = itens.find((x) => x.par === "BTCUSDT");
    const obs = itens.filter((x) => !x.habilitado && x.lado).map((x) => sigla(x.par));
    let d;
    if (primeira.aberta && Date.parse(primeira.aberta.aberta_em) >= Date.parse(primeira.analisado_em) - 120000)
      d = t("dec_entrou").replace("{l}", primeira.aberta.lado === "compra" ? t("compra") : t("venda")).replace("{p}", primeira.aberta.par.replace("USDT", "/USDT")).replace("{s}", "US$ " + preco(primeira.aberta.stop)).replace("{a}", "US$ " + preco(primeira.aberta.alvo));
    else if (!btc || btc.status === "indisponivel") d = t("dec_indisp");
    else if (btc.lado) d = t("dec_passou").replace("{h}", hm(primeira.vela_fechada_em));
    else d = t("dec_nenhuma");
    if (obs.length) d += " " + t("dec_obs").replace("{m}", obs.join(", "));
    $("aiDec").textContent = d;
    return;
  }
  // 2) ciclos normais: última vela analisada pelo servidor
  if (!ciclo) { $("aiHora").textContent = "—"; $("aiDec").textContent = t("ai_aguardando"); $("aiAtivos").textContent = ""; return; }
  const esperada = Math.floor(agora / ms) * ms - ms;
  const atrasado = Date.parse(ciclo.vela) < esperada && agora - (esperada + ms) > 3 * 60000;
  $("aiHora").textContent = hm(ciclo.analisado_em);
  $("aiAtivos").textContent = t("ai_ativos") + ": " + (ciclo.ativos || []).map((x) => sigla(x.par)).join(", ");
  let d;
  if (atrasado) d = t("dec_indisp");
  else if (ciclo.decisao === "sinal") {
    const lado = ciclo.lado === "compra" ? t("compra") : t("venda");
    d = aberta && aberta.vela_sinal && Date.parse(aberta.vela_sinal) === Date.parse(ciclo.vela) ? t("dec_sinal_entrou").replace("{l}", lado) : t("dec_sinal_sem").replace("{l}", lado);
  } else d = t("dec_nenhuma");
  const obs = (ciclo.ativos || []).filter((x) => !x.habilitado && x.lado).map((x) => sigla(x.par));
  if (obs.length) d += " " + t("dec_obs").replace("{m}", obs.join(", "));
  $("aiDec").textContent = d;
}

function renderOperacao() {
  const a = ops.find((o) => o.status === "aberta");
  $("opLine").hidden = !a;
  if (!a) return;
  const ent = +a.preco_entrada, agora = cotacoes.btcusdt?.c || ent;
  const parc = resultadoOperacao({ lado: a.lado, entrada: ent, saida: comSlippage(agora, a.lado, false), nocional: +a.valor }).liquido;
  $("oTxt").textContent = (a.lado === "compra" ? t("compra") : t("venda")) + " #" + num(a.numero) + " · " + t("entrada").toLowerCase() + " US$ " + preco(ent);
  $("oParc").textContent = sinal(Math.round(parc * 100) / 100); $("oParc").className = cls(parc);
}

function linhaHist(o, curta) {
  const nova = vistos && !vistos.has(o.id) ? " nova" : "";
  const res = o.status === "aberta" ? `<td class="n">${esc(t("em_aberto"))}</td>` : '<td class="n ' + cls(o.resultado) + '">' + sinal(o.resultado) + "</td>";
  const dir = (o.lado === "compra" ? t("compra") : t("venda")) + (curta ? "" : " #" + num(o.numero));
  const quando = o.status === "aberta" ? o.aberta_em : o.fechada_em;
  if (curta) return '<tr class="' + (o.status === "aberta" ? "aberta" : "") + nova + '"><td>' + hora(quando) + "</td><td><b>" + esc((o.par || "BTCUSDT").replace("USDT", "/USDT")) + '</b><br><small class="mut">' + dir + "</small></td>" + res + "</tr>";
  return '<tr class="' + (o.status === "aberta" ? "aberta" : "") + nova + '"><td>' + dataHora(quando) +
    "</td><td>" + dir + '<br><small class="mut">' + esc(o.status === "aberta" ? t("em_andamento") : (o.motivo_saida || "")) + '</small></td><td class="n">' + preco(o.preco_entrada) + "</td>" + res + "</tr>";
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
  const x = (tt) => L + ((tt - t0) / Math.max(1, t1 - t0)) * (W - L - R);
  const y = (v) => T + (1 - (v - lo) / (hi - lo)) * (H - T - B);
  const cor = acc >= 0 ? "#22c55e" : "#f87171";
  const d = pts.map((p, i) => (i ? "L" : "M") + x(p.t).toFixed(1) + " " + y(p.v).toFixed(1)).join(" ");
  const fmt = (v) => Math.abs(v) >= 1000 ? (v / 1000).toFixed(1).replace(".", ",") + "k" : Math.round(v).toString();
  const ticks = [lo + pad, 0, hi - pad].filter((v, i, a) => a.findIndex((w) => Math.abs(w - v) < (hi - lo) * 0.15) === i);
  const ndias = Math.min(5, Math.max(2, Math.round((t1 - t0) / 86400000) + 1));
  const xt = Array.from({ length: ndias }, (_, i) => t0 + (i / (ndias - 1)) * (t1 - t0));
  const xe = x(pts[pts.length - 1].t), ye = y(acc);
  const rot = sinal(Math.round(acc * 100) / 100), lw = rot.length * 6.6 + 14;
  const bx = Math.min(W - R - lw, Math.max(L, xe - lw / 2)), by = Math.max(0, ye - 30);
  s.innerHTML =
    '<defs><linearGradient id="ga" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="' + cor + '" stop-opacity=".35"/><stop offset="1" stop-color="' + cor + '" stop-opacity="0"/></linearGradient>' +
    '<filter id="gl"><feGaussianBlur stdDeviation="3" result="b"/><feMerge><feMergeNode in="b"/><feMergeNode in="SourceGraphic"/></feMerge></filter></defs>' +
    ticks.map((v) => '<line x1="' + L + '" x2="' + (W - R) + '" y1="' + y(v) + '" y2="' + y(v) + '" stroke="' + (Math.abs(v) < 1e-9 ? "#3a4a40" : "#1a231d") + '"/><text x="' + (L - 6) + '" y="' + (y(v) + 4) + '" fill="#7f8c84" font-size="10" text-anchor="end">' + fmt(v) + "</text>").join("") +
    (W > 300 ? xt.map((tt) => '<text x="' + x(tt) + '" y="' + (H - 4) + '" fill="#7f8c84" font-size="10" text-anchor="middle">' + new Date(tt).toLocaleDateString(LOCALE[idioma()], { day: "2-digit", month: "2-digit", timeZone: "America/Sao_Paulo" }) + "</text>").join("") : "") +
    '<path d="' + d + " L" + xe + " " + y(0) + " L" + x(t0) + " " + y(0) + ' Z" fill="url(#ga)"/>' +
    '<path d="' + d + '" fill="none" stroke="' + cor + '" stroke-width="2.6" stroke-linejoin="round" filter="url(#gl)"/>' +
    '<circle cx="' + xe + '" cy="' + ye + '" r="5" fill="' + cor + '" stroke="#050706" stroke-width="2"/>' +
    '<rect x="' + bx + '" y="' + by + '" width="' + lw + '" height="20" rx="8" fill="' + (acc >= 0 ? "#123d22" : "#3b1414") + '" stroke="' + cor + '" stroke-opacity=".5"/>' +
    '<text x="' + (bx + lw / 2) + '" y="' + (by + 14) + '" fill="#eef4ef" font-size="11" font-weight="700" text-anchor="middle">' + esc(rot) + "</text>";
}
new ResizeObserver(() => desenharGrafico()).observe($("graf"));

function render() {
  if (!conta) return;
  aplicar($("app"));
  renderConexao(); renderRobo(); renderOperacao(); renderAnalise();
  const acum = +conta.saldo - +conta.capital, p = +conta.capital ? acum / +conta.capital : 0;
  $("sSaldo").textContent = usd(conta.saldo);
  $("sAcum").textContent = sinal(acum); $("sAcum").className = "v " + cls(acum);
  $("sPct").textContent = (p > 0 ? "+" : "") + pct(p) + (p >= 0 ? " ↗" : " ↘"); $("sPct").className = "chipv" + (p < 0 ? " neg" : "");
  desenharGrafico();

  const opsAtual = ops.filter((o) => !antiga(o)), opsF = doFiltro(ops), fechF = doFiltro(fechadas);
  $("avisoAntiga").hidden = filtroEst !== "antiga";
  $("cnt0").innerHTML = contador(fechadas.filter((o) => !antiga(o))); $("cnt1").innerHTML = contador(fechF);
  $("tUlt").innerHTML = opsAtual.length ? opsAtual.slice(0, 10).map((o) => linhaHist(o, true)).join("") : `<tr><td colspan="3" class="vazio-l">${esc(conta.robo_ligado ? t("nenhuma_aberta") : t("nenhuma_op_parado"))}</td></tr>`;
  $("tHist").innerHTML = opsF.length ? opsF.map((o) => linhaHist(o, false)).join("") : `<tr><td colspan="4" class="vazio-l">${esc(t("nenhuma_op"))}</td></tr>`;
  vistos = new Set(ops.map((o) => o.id));

  const ini = inicioHojeBR(), hoje = fechF.filter((o) => new Date(o.fechada_em) >= ini);
  const dia = hoje.reduce((s, o) => s + +o.resultado, 0), hPos = hoje.filter((o) => +o.resultado > 0).length;
  $("hData").textContent = new Date().toLocaleDateString(LOCALE[idioma()], { weekday: "long", day: "2-digit", month: "2-digit", timeZone: "America/Sao_Paulo" });
  $("hRes").textContent = sinal(dia); $("hRes").className = "v " + cls(dia);
  $("hN").textContent = hoje.length; $("hAc").textContent = hoje.length ? pct(hPos / hoje.length, 0) : "—";
  const tPos = fechF.filter((o) => +o.resultado > 0).length, tRes = fechF.reduce((s, o) => s + +o.resultado, 0);
  $("tN").textContent = fechF.length; $("tWL").innerHTML = '<span class="pos">' + tPos + '</span> / <span class="neg">' + (fechF.length - tPos) + "</span>";
  $("tAc").textContent = fechF.length ? pct(tPos / fechF.length) : "—";
  $("tTx").textContent = usd(fechF.reduce((s, o) => s + +(o.taxas || 0), 0));
  $("tRes").textContent = sinal(tRes); $("tRes").className = cls(tRes);
  $("lFech").innerHTML = fechs.length ? fechs.map((f) =>
    "<li><span>" + new Date(f.dia + "T12:00:00").toLocaleDateString(LOCALE[idioma()], { weekday: "short", day: "2-digit", month: "2-digit" }) +
    "<small>" + f.operacoes + " · " + f.positivas + "/" + f.negativas + " · " + usd(f.saldo_final) + "</small></span>" +
    '<span class="' + cls(f.resultado) + '">' + sinal(f.resultado) + "</span></li>").join("") : `<li class="empty">${esc(t("fech_vazio"))}</li>`;

  $("saudacao").textContent = saudacao();
  avisoMeta();
  varApp?.redesenhar();
  $("pNome").textContent = conta.nome || "Cliente";
  if (cfg) {
    $("pEst").textContent = (ESTRATEGIAS[cfg.estrategia]?.nome || cfg.estrategia) + " · " + (cfg.intervalo === "1h" ? "1h" : "15 min");
    $("pRisco").textContent = pct(cfg.risco);
  }
}
// "Olá, Nome" com o nome do perfil. Sem nome cadastrado (vazio ou só o começo do e-mail, que é o padrão do cadastro): "Olá!".
function saudacao() {
  let nome = String(conta?.nome || "").trim().replace(/\s+/g, " ");
  const doEmail = String(user?.email || "").split("@")[0].toLowerCase();
  if (!nome || nome.toLowerCase() === doEmail) return t("ola_sem");
  if (nome === nome.toUpperCase()) nome = nome.toLowerCase().replace(/(^|\s)\S/g, (c) => c.toUpperCase());
  return t("ola").replace("{n}", nome);
}

// Aviso de meta batida: uma vez por dia, por conta, neste aparelho.
function avisoMeta() {
  const m = metaHoje();
  if (!m.batida || !user) return;
  const chave = "am_meta_" + user.id, hoje = inicioHojeBR().toISOString().slice(0, 10);
  let visto = null; try { visto = localStorage.getItem(chave); } catch (_) {}
  if (visto === hoje || !$("dlgMeta").hidden) return;
  $("metaV").textContent = usd(m.lucro);
  $("dlgMeta").hidden = false; $("metaFechar").focus();
  $("metaFechar").onclick = () => { $("dlgMeta").hidden = true; try { localStorage.setItem(chave, hoje); } catch (_) {} };
}

function aoTrocarIdioma() {
  varApp?.redesenhar(); varLanding?.redesenhar();
  if (chat.length === 1) chat[0].txt = t("assistente_ola");
  if (chat.length) renderChat();
  renderTickets();
}

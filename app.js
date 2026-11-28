// AutomaDólar — tela do cliente (simulador)
import { sb, $, esc, usd, sinal, cls, preco, pct, dataHora, inicioHojeBR, num, toast, confirmar, cotacaoAoVivo } from "./config.js";
import { ESTRATEGIAS, resultadoOperacao, comSlippage } from "./supabase/functions/_compartilhado/motor.js";

let iniciado = false, user = null, conta = null, cfg = null, ops = [], fechs = [], precoAtual = null, canal = null, loop = null;

/* ---------- LOGIN ---------- */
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

/* ---------- ESQUECI A SENHA ---------- */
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
  iniciado = true; user = novo;
  $("login").hidden = !!user; $("app").hidden = !user;
  clearInterval(loop); if (canal) { sb.removeChannel(canal); canal = null; }
  if (user) {
    $("pEmail").textContent = user.email;
    setTimeout(() => { carregar(); assinar(); }, 0);
    loop = setInterval(carregar, 15000);
  }
}

/* ---------- DADOS ---------- */
async function carregar() {
  if (!user) return;
  const [c, o, f, e] = await Promise.all([
    sb.from("contas").select("*").maybeSingle(),
    sb.from("operacoes").select("*").order("id", { ascending: false }).limit(200),
    sb.from("fechamentos_diarios").select("*").order("dia", { ascending: false }).limit(60),
    sb.from("estrategia_config").select("estrategia,intervalo,risco,pausado,motivo_pausa").eq("id", 1).maybeSingle(),
  ]);
  if (c.data) conta = c.data;
  if (o.data) ops = o.data;
  if (f.data) fechs = f.data;
  if (e.data) cfg = e.data;
  render();
}
function assinar() {
  canal = sb.channel("cliente-" + user.id)
    .on("postgres_changes", { event: "*", schema: "public", table: "contas", filter: "user_id=eq." + user.id }, carregar)
    .on("postgres_changes", { event: "*", schema: "public", table: "operacoes", filter: "user_id=eq." + user.id }, carregar)
    .on("postgres_changes", { event: "*", schema: "public", table: "estrategia_config" }, carregar)
    .subscribe();
}

/* ---------- AÇÕES ---------- */
$("bRobo").addEventListener("click", async () => {
  if (!conta) return;
  const ligar = !conta.robo_ligado;
  if (!ligar && ops.some((o) => o.status === "aberta")) {
    if (!(await confirmar("Desligar o robô?", "A operação simulada em andamento será encerrada agora, no preço atual do mercado.", "Desligar"))) return;
  }
  $("bRobo").disabled = true;
  const { error } = await sb.rpc("ligar_robo", { p_ligar: ligar });
  if (error) { $("bRobo").disabled = false; toast(error.message); return; }
  toast(ligar ? "Robô ligado" : "Robô desligado");
  await sb.functions.invoke("robo", { body: { acao: "passo" } }).catch(() => {});
  $("bRobo").disabled = false;
  carregar();
});
$("bReiniciar").addEventListener("click", async () => {
  if (!(await confirmar("Reiniciar a simulação?", "O saldo virtual volta para US$ 1.000 e o robô é desligado. O histórico de operações continua guardado.", "Reiniciar"))) return;
  const { error } = await sb.rpc("reiniciar_simulacao");
  toast(error ? error.message : "Simulação reiniciada"); carregar();
});
document.addEventListener("click", (e) => {
  const b = e.target.closest("button[data-v]"); if (!b) return;
  document.querySelectorAll(".view").forEach((v) => v.classList.toggle("cur", v.id === "v-" + b.dataset.v));
  document.querySelectorAll(".nav button").forEach((n) => (n === b ? n.setAttribute("aria-current", "page") : n.removeAttribute("aria-current")));
  window.scrollTo(0, 0);
});
document.addEventListener("visibilitychange", () => { if (!document.hidden) carregar(); });

/* ---------- COTAÇÃO ---------- */
cotacaoAoVivo((c, v) => {
  precoAtual = c;
  $("tPreco").textContent = "US$ " + preco(c);
  $("tVar").textContent = (v >= 0 ? "+" : "") + v.toFixed(2) + "%"; $("tVar").className = cls(v);
  renderOperacao();
});

/* ---------- TELA ---------- */
const TITULO = { desligado: "Robô desligado", buscando: "Buscando oportunidades", em_operacao: "Operação em andamento", pausado: "Robôs pausados" };
const ladoTxt = (l) => (l === "compra" ? "Compra (aposta na alta)" : "Venda (aposta na queda)");

function renderOperacao() {
  const a = ops.find((o) => o.status === "aberta");
  $("opAtual").hidden = !a;
  if (!a) return;
  const ent = +a.preco_entrada, agora = precoAtual || ent;
  const saida = comSlippage(agora, a.lado, false);
  const parc = resultadoOperacao({ lado: a.lado, entrada: ent, saida, nocional: +a.valor }).liquido;
  $("oLado").textContent = ladoTxt(a.lado);
  $("oEnt").textContent = "US$ " + preco(ent);
  $("oAgora").textContent = "US$ " + preco(agora);
  $("oParc").textContent = sinal(Math.round(parc * 100) / 100); $("oParc").className = cls(parc);
  $("oStop").textContent = a.stop ? "US$ " + preco(a.stop) : "—";
  $("oAlvo").textContent = a.alvo ? "US$ " + preco(a.alvo) : "—";
  // posição do preço entre a proteção (0%) e o alvo (100%)
  if (a.stop && a.alvo) {
    const pos = (agora - +a.stop) / (+a.alvo - +a.stop);
    $("oMarca").style.left = Math.max(0, Math.min(100, pos * 100)) + "%";
    const pEnt = (ent - +a.stop) / (+a.alvo - +a.stop) * 100;
    document.querySelector(".fx-stop").style.width = pEnt + "%";
  }
}

function linhaOp(o) {
  const det = o.status === "aberta" ? "Em andamento · " + dataHora(o.aberta_em) : (o.motivo_saida || "Encerrada") + " · " + dataHora(o.fechada_em);
  const val = o.status === "aberta" ? '<span class="mut">em andamento</span>' : '<span class="' + cls(o.resultado) + '">' + sinal(o.resultado) + "</span>";
  return "<li><span>Operação #" + num(o.numero) + " · " + (o.lado === "compra" ? "Compra" : "Venda") + "<small>" + esc(det) + "</small></span>" + val + "</li>";
}

function render() {
  if (!conta) return;
  const estado = cfg?.pausado ? "pausado" : conta.status || (conta.robo_ligado ? "buscando" : "desligado");
  $("hero").dataset.estado = estado;
  $("stTitulo").textContent = TITULO[estado] || TITULO.desligado;
  $("stDetalhe").textContent = cfg?.pausado ? "A administração pausou os robôs" + (cfg.motivo_pausa ? ": " + cfg.motivo_pausa : "") + "." :
    conta.robo_ligado ? (conta.status_detalhe || "Conectando ao mercado…") : "Toque em ligar para o robô começar a analisar o mercado.";
  $("bRobo").textContent = conta.robo_ligado ? "DESLIGAR ROBÔ" : "LIGAR ROBÔ";
  $("bRobo").className = "bt xl full " + (conta.robo_ligado ? "r" : "g");
  $("bRobo").disabled = !!cfg?.pausado && !conta.robo_ligado;

  const fechadas = ops.filter((o) => o.status === "fechada");
  const ini = inicioHojeBR(), hoje = fechadas.filter((o) => new Date(o.fechada_em) >= ini);
  const dia = hoje.reduce((s, o) => s + +o.resultado, 0), acum = +conta.saldo - +conta.capital;
  $("sSaldo").textContent = usd(conta.saldo);
  $("sDia").textContent = sinal(dia); $("sDia").className = "mid " + cls(dia);
  $("sAcum").textContent = sinal(acum); $("sAcum").className = "mid " + cls(acum);

  $("lUltimas").innerHTML = ops.length ? ops.slice(0, 4).map(linhaOp).join("") : '<li class="empty">Nenhuma operação ainda. Ligue o robô para começar.</li>';
  $("lHist").innerHTML = ops.length ? ops.map(linhaOp).join("") : '<li class="empty">Nenhuma operação ainda.</li>';

  $("hN").textContent = hoje.length;
  $("hWL").textContent = hoje.filter((o) => +o.resultado > 0).length + " / " + hoje.filter((o) => +o.resultado <= 0).length;
  $("hTx").textContent = usd(hoje.reduce((s, o) => s + +(o.taxas || 0), 0));
  $("hRes").textContent = sinal(dia); $("hRes").className = cls(dia);
  $("lFech").innerHTML = fechs.length ? fechs.map((f) =>
    "<li><span>" + new Date(f.dia + "T12:00:00").toLocaleDateString("pt-BR", { weekday: "short", day: "2-digit", month: "2-digit" }) +
    "<small>" + f.operacoes + " operações · " + f.positivas + " positivas · " + f.negativas + " negativas · saldo " + usd(f.saldo_final) + "</small></span>" +
    '<span class="' + cls(f.resultado) + '">' + sinal(f.resultado) + "</span></li>").join("") : '<li class="empty">O primeiro fechamento aparece depois da meia-noite.</li>';

  $("pNome").textContent = conta.nome || "Cliente";
  if (cfg) {
    $("pEst").textContent = (ESTRATEGIAS[cfg.estrategia]?.nome || cfg.estrategia) + " · " + (cfg.intervalo === "1h" ? "velas de 1 hora" : "velas de 15 min");
    $("pRisco").textContent = "até " + pct(cfg.risco) + " do saldo";
  }
  renderOperacao();
}

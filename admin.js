// AutomaDólar — painel administrativo (monitoramento e configuração; nunca edita saldos ou resultados)
import { sb, $, esc, usd, sinal, cls, pct, dataHora, toast, confirmar } from "./config.js?v=18";
import { ESTRATEGIAS } from "./supabase/functions/_compartilhado/motor.js?v=18";

let iniciado = false, user = null, dados = null;
const ROTULO = { media: "Média (velas)", rapida: "Média rápida", lenta: "Média lenta", tendencia: "Média de tendência", periodo: "Período",
  baixo: "RSI baixo", alto: "RSI alto", janela: "Janela (velas)", desvios: "Desvios", stop_atr: "Stop (× ATR)", alvo_r: "Alvo (× stop)", max_velas: "Duração máx. (velas)" };

$("fEst").innerHTML = Object.entries(ESTRATEGIAS).map(([k, e]) => `<option value="${k}">${esc(e.nome)}</option>`).join("");

$("fLogin").addEventListener("submit", async (e) => {
  e.preventDefault(); $("lErr").textContent = "";
  const { error } = await sb.auth.signInWithPassword({ email: $("iEmail").value.trim(), password: $("iSenha").value });
  if (error) $("lErr").textContent = /invalid login/i.test(error.message) ? "E-mail ou senha incorretos." : error.message;
});
$("bSair").addEventListener("click", () => sb.auth.signOut());
$("bAtualizar").addEventListener("click", () => carregar());

sb.auth.onAuthStateChange((_e, s) => {
  const novo = s?.user ?? null;
  if (iniciado && novo?.id === user?.id) return;
  iniciado = true; user = novo;
  $("login").hidden = !!user; $("painel").hidden = !user;
  if (user) setTimeout(carregar, 0);
});
setInterval(() => { if (user && !document.hidden) carregar(true); }, 20000);

async function carregar(silencioso) {
  const { data: adm } = await sb.rpc("is_admin");
  $("negado").hidden = !!adm; $("conteudo").hidden = !adm;
  if (!adm) return;
  const [r, c, tk] = await Promise.all([sb.rpc("admin_resumo"), sb.rpc("admin_clientes"), sb.rpc("admin_tickets")]);
  if (r.error) { if (!silencioso) toast(r.error.message); return; }
  dados = r.data; render(dados, c.data || []);
  if (!document.activeElement?.closest?.(".tk")) renderTickets(tk.data || []);
}

function preencherForm(cfg) {
  $("fEst").value = cfg.estrategia; $("fInt").value = cfg.intervalo; $("fRisco").value = +(cfg.risco * 100).toFixed(2);
  montarParams(cfg.estrategia, cfg.params);
}
function montarParams(chave, valores = {}) {
  const p = { ...ESTRATEGIAS[chave].padrao, ...valores };
  $("fParams").innerHTML = Object.keys(ESTRATEGIAS[chave].padrao).map((k) =>
    `<label>${esc(ROTULO[k] || k)}<input type="number" step="any" min="0" data-p="${k}" value="${esc(p[k])}"></label>`).join("");
  $("estDesc").textContent = ESTRATEGIAS[chave].descricao;
}
$("fEst").addEventListener("change", () => montarParams($("fEst").value));

$("bSalvar").addEventListener("click", async () => {
  const params = {};
  for (const i of document.querySelectorAll("[data-p]")) {
    const v = Number(i.value);
    if (!Number.isFinite(v) || v < 0) { toast("Valor inválido em " + (ROTULO[i.dataset.p] || i.dataset.p)); return; }
    params[i.dataset.p] = v;
  }
  const risco = Number($("fRisco").value) / 100;
  if (!(risco > 0 && risco <= 0.02)) { toast("O risco deve ficar entre 0,1% e 2%"); return; }
  if (!(await confirmar("Salvar estratégia?", "Vale para as próximas operações de todos os robôs. Operações abertas terminam com a regra com que começaram.", "Salvar"))) return;
  const { error } = await sb.rpc("admin_definir_estrategia", { p_estrategia: $("fEst").value, p_intervalo: $("fInt").value, p_params: params, p_risco: risco });
  toast(error ? error.message : "Estratégia salva"); carregar();
});

$("bPausa").addEventListener("click", async () => {
  const pausado = dados?.config?.pausado;
  if (!pausado && !(await confirmar("Parada emergencial", "Todos os robôs serão desligados e as operações abertas serão encerradas no preço atual. Os clientes não conseguirão ligar o robô até a retomada.", "Parar tudo"))) return;
  const { error } = await sb.rpc("admin_pausar", { p_pausar: !pausado, p_motivo: pausado ? null : "Parada emergencial acionada pela administração" });
  if (error) { toast(error.message); return; }
  if (!pausado) await sb.functions.invoke("robo", { body: { acao: "passo" } }).catch(() => {});
  toast(pausado ? "Robôs liberados" : "Parada emergencial acionada"); carregar();
});

document.addEventListener("click", async (e) => {
  const b = e.target.closest("button[data-off]"); if (!b) return;
  if (!(await confirmar("Desligar este robô?", "A operação aberta deste cliente será encerrada no próximo ciclo, no preço atual.", "Desligar"))) return;
  const { error } = await sb.rpc("admin_desligar_robo", { p_user: b.dataset.off });
  toast(error ? error.message : "Robô desligado"); carregar();
});

function render(d, clientes) {
  const t = d.total || {}, cfg = d.config;
  $("mCli").textContent = d.clientes; $("mLig").textContent = d.robos_ligados; $("mAb").textContent = d.operacoes_abertas;
  $("mTot").textContent = t.operacoes ?? 0; $("mWL").textContent = (t.positivas ?? 0) + " / " + (t.negativas ?? 0);
  $("mAss").textContent = t.operacoes ? pct(t.positivas / t.operacoes) : "—";
  $("mRes").textContent = sinal(t.resultado || 0); $("mRes").className = "v " + cls(t.resultado);
  $("mTx").textContent = usd(t.taxas || 0);
  $("mHoje").textContent = (d.hoje?.operacoes || 0) + " operações, " + sinal(d.hoje?.resultado || 0);

  $("cPausa").className = "card " + (cfg.pausado ? "alerta" : "ok-b");
  $("pausaT").textContent = cfg.pausado ? "Robôs pausados" : "Robôs operando normalmente";
  $("pausaD").textContent = cfg.pausado ? (cfg.motivo_pausa || "Parada emergencial") + " · desde " + dataHora(cfg.atualizado_em) : "Parada emergencial desliga todos os robôs e encerra as operações abertas no preço atual.";
  $("bPausa").textContent = cfg.pausado ? "RETOMAR ROBÔS" : "PARADA EMERGENCIAL";
  $("bPausa").className = "bt " + (cfg.pausado ? "g" : "r");
  if (!document.activeElement?.closest?.(".formg")) preencherForm(cfg);

  const nomeE = (k) => ESTRATEGIAS[k]?.nome || (k === "momento_1m_antigo" ? "Versão antiga (1 minuto, alavancagem 10x)" : k);
  $("tEst").innerHTML = (d.por_estrategia || []).map((e) => `<tr><td>${esc(nomeE(e.estrategia))}${e.estrategia === d.config?.estrategia ? ' <span class="chip on">atual</span>' : e.estrategia === "momento_1m_antigo" ? ' <span class="chip">antiga</span>' : ""}</td><td class="n">${e.operacoes}</td><td class="n">${pct(e.positivas / e.operacoes)}</td><td class="n ${cls(e.resultado)}">${sinal(e.resultado)}</td></tr>`).join("") || '<tr><td colspan="4" class="mut">Sem operações fechadas ainda.</td></tr>';

  const nomeV = { BTCUSDT: "Atual: só BTC", VARREDURA5: "Varredura 5 moedas (sinal + tendência + volume)", VARREDURA5_SEM_VOLUME: "Varredura 5 moedas sem filtro de volume" };
  const perV = { completo: "Ano inteiro", treino: "Primeiros 2/3", teste: "Último 1/3 (mais recente)" };
  $("tVarr").innerHTML = (d.varredura || []).map((b) => `<tr><td>${b.versao === "BTCUSDT" ? "<b>" + nomeV[b.versao] + '</b> <span class="chip on">rodando</span>' : esc(nomeV[b.versao] || b.versao)}</td>
    <td>${perV[b.periodo] || b.periodo}<br><small class="mut">${new Date(b.inicio).toLocaleDateString("pt-BR")} a ${new Date(b.fim).toLocaleDateString("pt-BR")}</small></td>
    <td class="n">${b.operacoes}</td><td class="n">${pct(b.assertividade)}</td><td class="n ${cls(b.resultado)}">${sinal(b.resultado)}</td><td class="n">${usd(b.taxas)}</td><td class="n">${pct(b.max_queda)}</td></tr>`).join("") || '<tr><td colspan="7" class="mut">Sem comparação ainda.</td></tr>';

  const nomeC = { BTCUSDT: "Atual: só BTC", COMPRA5: "Compra confirmada (A + B)", COMPRA5_CONTINUACAO: "Só A: alta com continuação", COMPRA5_RECUPERACAO: "Só B: queda e recuperação" };
  $("tCompra").innerHTML = (d.compra || []).map((b) => `<tr><td>${b.versao === "BTCUSDT" ? "<b>" + nomeC[b.versao] + '</b> <span class="chip on">rodando</span>' : esc(nomeC[b.versao] || b.versao)}</td>
    <td>${perV[b.periodo] || b.periodo}<br><small class="mut">${new Date(b.inicio).toLocaleDateString("pt-BR")} a ${new Date(b.fim).toLocaleDateString("pt-BR")}</small></td>
    <td class="n">${b.operacoes}</td><td class="n">${pct(b.assertividade)}</td><td class="n ${cls(b.resultado)}">${sinal(b.resultado)}</td><td class="n">${usd(b.taxas)}</td><td class="n">${pct(b.max_queda)}</td></tr>`).join("") || '<tr><td colspan="7" class="mut">Sem comparação ainda.</td></tr>';

  const perA = { treino: "Treino", teste: "Validação (recente)" };
  $("tAlvos").innerHTML = (d.alvos || []).map((b) => `<tr><td><b>${(+b.params.alvo_r).toLocaleString("pt-BR")}× o risco</b>${+b.params.alvo_r === 3 ? ' <span class="chip on">atual</span>' : ""}</td><td>${perA[b.periodo] || b.periodo}</td>
    <td class="n">${b.operacoes}</td><td class="n">${pct(b.assertividade)}</td><td class="n ${cls(b.resultado)}">${sinal(b.resultado)}</td><td class="n ${cls(b.retorno)}">${pct(b.retorno)}</td><td class="n">${pct(b.max_queda)}</td></tr>`).join("") || '<tr><td colspan="7" class="mut">Sem comparação ainda.</td></tr>';

  const per = { teste: "Teste (fora da amostra)", completo: "Período completo" };
  $("tBt").innerHTML = (d.backtests || []).filter((b) => b.periodo === "teste").map((b) => {
    const c = (d.backtests || []).find((x) => x.estrategia === b.estrategia && x.intervalo === b.intervalo && x.periodo === "completo");
    const lin = (x) => `<tr><td>${esc(nomeE(x.estrategia))}</td><td>${x.intervalo}</td><td>${per[x.periodo]}<br><small class="mut">${new Date(x.inicio).toLocaleDateString("pt-BR")} a ${new Date(x.fim).toLocaleDateString("pt-BR")}</small></td>
      <td class="n">${x.operacoes}</td><td class="n">${pct(x.assertividade)}</td><td class="n">${x.fator_lucro == null ? "—" : (+x.fator_lucro).toFixed(2)}</td>
      <td class="n ${cls(x.retorno)}">${pct(x.retorno)}</td><td class="n">${pct(x.max_queda)}</td><td class="n ${cls(x.referencia_buy_hold)}">${pct(x.referencia_buy_hold)}</td></tr>`;
    return lin(b) + (c ? lin(c) : "");
  }).join("");

  $("tCli").innerHTML = clientes.map((c) => `<tr><td>${esc(c.nome || "—")}<br><small class="mut">${esc(c.email)}</small></td>
    <td><span class="chip ${c.status === "pausado" ? "pa" : c.robo_ligado ? "on" : ""}">${c.robo_ligado ? "ligado" : c.status === "pausado" ? "pausado" : "desligado"}</span></td>
    <td class="n">${usd(c.saldo)}</td><td class="n ${cls(c.resultado)}">${sinal(c.resultado)}</td><td class="n">${c.operacoes}</td>
    <td class="n">${c.operacoes ? pct(c.positivas / c.operacoes) : "—"}</td>
    <td>${c.robo_ligado ? `<button class="bt" data-off="${esc(c.user_id)}">Desligar</button>` : ""}</td></tr>`).join("") || '<tr><td colspan="7" class="mut">Nenhum cliente ainda.</td></tr>';

  const ACAO = { estrategia: "Estratégia alterada", parada_emergencial: "Parada emergencial", retomada: "Robôs retomados", desligar_robo: "Robô de cliente desligado" };
  $("lLog").innerHTML = (d.log || []).map((l) => `<li><span>${esc(ACAO[l.acao] || l.acao)}<small>${dataHora(l.criado_em)}</small></span><span class="mut">${esc(l.detalhes?.estrategia ? nomeE(l.detalhes.estrategia) + " · " + l.detalhes.intervalo : "")}</span></li>`).join("") || '<li class="empty">Nenhuma ação registrada.</li>';
}

/* ---------- chamados de suporte ---------- */
function renderTickets(lista) {
  const abertos = lista.filter((t) => t.status === "aberto").length;
  $("nAbertos").hidden = !abertos; $("nAbertos").textContent = abertos + " aguardando";
  $("lTk").innerHTML = lista.length ? lista.map((t) => `<details class="tk" ${t.status === "aberto" ? "open" : ""}>
    <summary><span><b>#${t.id} · ${esc(t.assunto)}</b><br><small class="mut">${esc(t.email)} · ${dataHora(t.atualizado_em)}</small></span><span class="chip ${t.status === "aberto" ? "pa" : t.status === "respondido" ? "on" : ""}">${t.status}</span></summary>
    ${(t.mensagens || []).map((m) => `<div class="m ${m.autor}"><small class="mut">${m.autor === "cliente" ? "Cliente" : "Equipe"} · ${dataHora(m.criado_em)}</small><br>${esc(m.texto)}</div>`).join("")}
    ${t.status !== "fechado" ? `<form data-tk="${t.id}"><textarea rows="2" maxlength="2000" placeholder="Resposta para o cliente"></textarea><button class="bt g" data-acao="responder">Responder</button><button class="bt" data-acao="fechar">Responder e fechar</button></form>` : ""}
  </details>`).join("") : '<p class="mut">Nenhum chamado ainda.</p>';
}
$("lTk").addEventListener("click", async (e) => {
  const b = e.target.closest("button[data-acao]"); if (!b) return;
  e.preventDefault();
  const f = b.closest("form"), txt = f.querySelector("textarea").value.trim(), fechar = b.dataset.acao === "fechar";
  if (!txt && !fechar) { toast("Escreva a resposta"); return; }
  const { error } = await sb.rpc("admin_responder_ticket", { p_ticket: +f.dataset.tk, p_texto: txt, p_fechar: fechar });
  toast(error ? error.message : fechar ? "Chamado respondido e fechado" : "Resposta enviada");
  b.blur(); carregar();
});

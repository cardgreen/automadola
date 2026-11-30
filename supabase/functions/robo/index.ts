// AutomaDólar — robô SIMULADO.
// Preços reais da Binance, capital virtual. A decisão usa o mesmo núcleo (motor.js) dos backtests.
// Nenhum resultado é escolhido: cada operação fecha só por stop, alvo, tempo ou parada emergencial, no preço real do momento.
import { createClient } from "npm:@supabase/supabase-js@2";
import { ESTRATEGIAS, atr, ema, rsi, planejarEntrada, resultadoOperacao, comSlippage, CUSTOS_PADRAO } from "./motor.js";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-cron-secret",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const HOSTS = ["https://data-api.binance.vision", "https://api.binance.com", "https://api1.binance.com", "https://api2.binance.com"];
const MS = { "15m": 900_000, "1h": 3_600_000 } as Record<string, number>;
const ATRASO_MAX_ENTRADA = 5 * 60_000; // só entra se o sinal for de uma vela que fechou há menos de 5 minutos

const json = (d: unknown, s = 200) => new Response(JSON.stringify(d), { status: s, headers: { ...cors, "Content-Type": "application/json" } });
const r2 = (n: number) => Math.round(n * 100) / 100;
const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);

async function binance(path: string) {
  let erro: unknown;
  for (const h of HOSTS) {
    try {
      const r = await fetch(h + path, { signal: AbortSignal.timeout(5000) });
      if (r.ok) return await r.json();
      erro = new Error(h + " respondeu " + r.status);
    } catch (e) { erro = e; }
  }
  throw erro;
}

type Vela = { t: number; o: number; h: number; l: number; c: number };
async function mercado(par: string, intervalo: string) {
  const [k, t] = await Promise.all([
    binance(`/api/v3/klines?symbol=${par}&interval=${intervalo}&limit=400`),
    binance(`/api/v3/ticker/price?symbol=${par}`),
  ]);
  const agora = Date.now();
  const fechadas: Vela[] = (k as unknown[][]).filter((c) => Number(c[6]) < agora)
    .map((c) => ({ t: Number(c[0]), o: +c[1]!, h: +c[2]!, l: +c[3]!, c: +c[4]! }));
  return { preco: Number(t.price), fechadas, agora };
}

async function config() {
  const { data } = await admin.from("estrategia_config").select("*").eq("id", 1).single();
  return data;
}

async function status(userId: string, s: string, detalhe: string | null) {
  await admin.from("contas").update({ status: s, status_detalhe: detalhe, status_em: new Date().toISOString() }).eq("user_id", userId);
}

async function fechar(aberta: any, preco: number, motivo: string) {
  const saida = comSlippage(preco, aberta.lado, false, CUSTOS_PADRAO);
  const r = resultadoOperacao({ lado: aberta.lado, entrada: +aberta.preco_entrada, saida, nocional: +aberta.valor, custos: CUSTOS_PADRAO });
  const resultado = Math.max(r2(r.liquido), -Number(aberta.valor));
  const { data } = await admin.from("operacoes").update({
    preco_saida: saida, taxas: r.taxas, resultado, status: "fechada", fechada_em: new Date().toISOString(), motivo_saida: motivo,
  }).eq("id", aberta.id).eq("status", "aberta").select("id");
  if (data?.length) await admin.rpc("aplicar_resultado", { p_user: aberta.user_id, p_valor: resultado });
  return resultado;
}

// Início do dia no horário de Brasília (UTC−3, sem horário de verão)
const inicioDiaBR = () => new Date(new Date(Date.now() - 3 * 3600_000).toISOString().slice(0, 10) + "T00:00:00-03:00").toISOString();

// Meta diária da demo: soma o resultado líquido das operações fechadas hoje. Se passar da meta, não abre novas entradas até amanhã.
async function metaDoDia(conta: any, cfg: any) {
  const meta = Number(cfg.meta_diaria || 0);
  if (!(meta > 0)) return null;
  const { data } = await admin.from("operacoes").select("resultado").eq("user_id", conta.user_id).eq("status", "fechada").gte("fechada_em", inicioDiaBR());
  const lucro = (data ?? []).reduce((s: number, o: any) => s + Number(o.resultado), 0);
  const base = Number(conta.saldo) - lucro;
  return { lucro, alvo: base * meta, batida: base > 0 && lucro >= base * meta };
}

const TXT_SAIDA: Record<string, string> = { alvo: "Alvo atingido", stop: "Stop de proteção acionado", tempo: "Tempo máximo da operação", desligado: "Robô desligado", pausa: "Parada emergencial" };

async function processar(conta: any, cfg: any, m: Awaited<ReturnType<typeof mercado>>, sinal: any, atrUlt: number) {
  const { data: aberta } = await admin.from("operacoes").select("*").eq("user_id", conta.user_id).eq("status", "aberta").maybeSingle();
  const p = { ...ESTRATEGIAS[cfg.estrategia].padrao, ...cfg.params };

  if (aberta) {
    let motivo: string | null = null;
    // Agentes parados NÃO encerram a operação: ela segue até stop, alvo ou tempo. Só a parada emergencial do admin encerra.
    if (cfg.pausado) motivo = "pausa";
    else if (aberta.stop != null && (aberta.lado === "compra" ? m.preco <= +aberta.stop : m.preco >= +aberta.stop)) motivo = "stop";
    else if (aberta.alvo != null && (aberta.lado === "compra" ? m.preco >= +aberta.alvo : m.preco <= +aberta.alvo)) motivo = "alvo";
    else if (Date.now() - Date.parse(aberta.aberta_em) >= (p.max_velas || 1) * (MS[aberta.intervalo] ?? MS[cfg.intervalo])) motivo = "tempo";
    if (motivo) {
      const res = await fechar(aberta, m.preco, TXT_SAIDA[motivo]);
      const fim = `Operação #${String(aberta.numero).padStart(3, "0")} encerrada (${TXT_SAIDA[motivo].toLowerCase()}): ${res >= 0 ? "+" : "−"} US$ ${Math.abs(res).toFixed(2)}.`;
      if (conta.robo_ligado && !cfg.pausado) await status(conta.user_id, "buscando", fim + " Buscando a próxima oportunidade.");
      else if (!conta.robo_ligado) await status(conta.user_id, "desligado", fim + " Agentes parados.");
      return;
    }
    const det = conta.robo_ligado ? `Operação em andamento: ${aberta.lado === "compra" ? "compra" : "venda"} de BTC.` : "Agentes parados. Acompanhando a operação aberta até o stop ou o alvo.";
    if (conta.status !== "em_operacao" || conta.status_detalhe !== det) await status(conta.user_id, "em_operacao", det);
    return;
  }
  if (!conta.robo_ligado || cfg.pausado) return;

  const meta = await metaDoDia(conta, cfg);
  if (meta?.batida) {
    const det = `Meta diária da demo atingida (+ US$ ${meta.lucro.toFixed(2)}). Novas entradas voltam amanhã.`;
    if (conta.status !== "buscando" || conta.status_detalhe !== det) await status(conta.user_id, "buscando", det);
    return;
  }

  const ult = m.fechadas[m.fechadas.length - 1];
  const fimUlt = ult.t + MS[cfg.intervalo];
  const jaAvaliada = conta.ultima_vela && Date.parse(conta.ultima_vela) >= ult.t;
  if (!jaAvaliada) await admin.from("contas").update({ ultima_vela: new Date(ult.t).toISOString() }).eq("user_id", conta.user_id);

  if (sinal && !jaAvaliada && Date.now() - fimUlt < ATRASO_MAX_ENTRADA) {
    const saldo = Number(conta.saldo);
    const entrada = comSlippage(m.preco, sinal.lado, true, CUSTOS_PADRAO);
    const plano = planejarEntrada({ lado: sinal.lado, preco: entrada, atrValor: atrUlt, saldo, risco: Number(cfg.risco), stop_atr: p.stop_atr, alvo_r: p.alvo_r });
    // Valor escolhido pelo cliente: tamanho fixo da posição, nunca acima do saldo (sem alavancagem). Stop e alvo seguem a regra.
    if (plano && Number(conta.valor_entrada) > 0) plano.nocional = Math.min(Number(conta.valor_entrada), saldo);
    if (plano && plano.nocional >= 1) {
      const { count } = await admin.from("operacoes").select("id", { count: "exact", head: true }).eq("user_id", conta.user_id);
      const { error } = await admin.from("operacoes").insert({
        user_id: conta.user_id, numero: (count ?? 0) + 1, par: conta.par, lado: sinal.lado, valor: r2(plano.nocional), alavancagem: 1,
        preco_entrada: entrada, stop: plano.stop, alvo: plano.alvo, estrategia: cfg.estrategia, intervalo: cfg.intervalo,
        motivo_entrada: sinal.motivo, vela_sinal: new Date(ult.t).toISOString(), simulado: true,
      });
      if (!error) { await status(conta.user_id, "em_operacao", `Oportunidade encontrada: ${sinal.motivo}.`); return; }
    }
  }
  const prox = new Date(fimUlt + MS[cfg.intervalo]).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit", timeZone: "America/Sao_Paulo" });
  const det = `Analisando o mercado. Próxima verificação às ${prox}.`;
  if (conta.status !== "buscando" || conta.status_detalhe !== det) await status(conta.user_id, "buscando", det);
}

// Registra a análise de cada vela fechada uma única vez (tabela pública analises_ciclo), com a leitura das 5 moedas.
async function registrarCiclo(cfg: any) {
  const ms = MS[cfg.intervalo], agora = Date.now();
  const vela = new Date(Math.floor(agora / ms) * ms - ms).toISOString(); // última vela que já fechou
  const { data: ja } = await admin.from("analises_ciclo").select("id").eq("intervalo", cfg.intervalo).eq("vela", vela).maybeSingle();
  if (ja) return;
  const v: any = await varredura();
  const btc = v.itens.find((x: any) => x.par === "BTCUSDT");
  if (!btc || btc.status === "indisponivel" || btc.vela !== vela) return; // dados ainda não chegaram; tenta no próximo ciclo
  const decisao = btc.lado ? "sinal" : "sem_sinal";
  await admin.from("analises_ciclo").upsert({
    intervalo: cfg.intervalo, vela, analisado_em: new Date().toISOString(), proxima: new Date(Date.parse(vela) + 2 * ms).toISOString(),
    decisao, lado: btc.lado, detalhe: btc.motivo,
    ativos: v.itens.map((x: any) => ({ par: x.par, habilitado: x.habilitado, status: x.status, lado: x.lado, leitura: x.leitura })),
  }, { onConflict: "intervalo,vela", ignoreDuplicates: true });
}

async function ciclo(soUser?: string) {
  const cfg = await config();
  const est = ESTRATEGIAS[cfg.estrategia];
  try { await registrarCiclo(cfg); } catch (e) { console.error("registrarCiclo", e); }
  let q = admin.from("contas").select("*");
  if (soUser) q = q.eq("user_id", soUser);
  const [{ data: contas }, { data: abertas }] = await Promise.all([q, admin.from("operacoes").select("user_id").eq("status", "aberta")]);
  const comAberta = new Set((abertas ?? []).map((a) => a.user_id));
  const alvo = (contas ?? []).filter((c) => c.robo_ligado || comAberta.has(c.user_id));
  if (!alvo.length) return 0;
  const m = await mercado("BTCUSDT", cfg.intervalo);
  const p = { ...est.padrao, ...cfg.params };
  const i = m.fechadas.length - 1;
  const sinal = est.preparar(m.fechadas, p)(i);
  const atrUlt = atr(m.fechadas, 14)[i] ?? 0;
  let n = 0;
  for (const c of alvo) { try { await processar(c, cfg, m, sinal, atrUlt); n++; } catch (e) { console.error(c.user_id, e); } }
  return n;
}

// Análise pública do momento: o mesmo cálculo que o robô faz, sem dados de nenhum usuário.
let cacheAnalise: { t: number; d: unknown } | null = null;
async function analise() {
  if (cacheAnalise && Date.now() - cacheAnalise.t < 10_000) return cacheAnalise.d;
  const cfg = await config();
  const est = ESTRATEGIAS[cfg.estrategia];
  const p = { ...est.padrao, ...cfg.params };
  const m = await mercado("BTCUSDT", cfg.intervalo);
  const i = m.fechadas.length - 1, c = m.fechadas.map((v) => v.c);
  const sinal = est.preparar(m.fechadas, p)(i);
  const ind: Record<string, number | null> = {};
  if (cfg.estrategia === "cruzamento_medias" || cfg.estrategia === "rsi_reversao") {
    if (p.rapida) { ind.rapida = ema(c, p.rapida)[i]; ind.lenta = ema(c, p.lenta)[i]; }
    if (p.tendencia) ind.tendencia = ema(c, p.tendencia)[i];
    if (cfg.estrategia === "rsi_reversao") ind.rsi = rsi(c, p.periodo)[i];
  }
  const d = {
    par: "BTC/USDT", preco: m.preco, intervalo: cfg.intervalo, estrategia: cfg.estrategia, nome: est.nome, pausado: cfg.pausado,
    vela: new Date(m.fechadas[i].t).toISOString(), proxima: new Date(m.fechadas[i].t + 2 * MS[cfg.intervalo]).toISOString(),
    fechamento: c[i], atr: atr(m.fechadas, 14)[i], indicadores: ind, sinal,
  };
  cacheAnalise = { t: Date.now(), d };
  return d;
}

// Varredura: mesma estratégia em 5 moedas. Só o BTC é habilitado para simular; as outras ficam em observação.
const VARREDURA = [
  { par: "BTCUSDT", habilitado: true }, { par: "BNBUSDT", habilitado: false }, { par: "ETHUSDT", habilitado: false },
  { par: "SOLUSDT", habilitado: false }, { par: "XRPUSDT", habilitado: false },
];
let cacheVarredura: { t: number; d: unknown } | null = null;
async function varredura() {
  if (cacheVarredura && Date.now() - cacheVarredura.t < 60_000) return cacheVarredura.d;
  const cfg = await config();
  const est = ESTRATEGIAS[cfg.estrategia];
  const p = { ...est.padrao, ...cfg.params };
  const itens = await Promise.all(VARREDURA.map(async (v) => {
    const analisado_em = new Date().toISOString();
    try {
      const m = await mercado(v.par, cfg.intervalo);
      const i = m.fechadas.length - 1;
      const sinal = est.preparar(m.fechadas, p)(i);
      const vela = new Date(m.fechadas[i].t).toISOString();
      let status = sinal ? "sinal" : "sem_sinal";
      let leitura = null;
      if (p.rapida && p.lenta && p.tendencia) {
        const c = m.fechadas.map((x: { c: number }) => x.c), f = ema(c, p.rapida), s = ema(c, p.lenta), t = ema(c, p.tendencia);
        const cruzou = (f[i - 1] <= s[i - 1]) !== (f[i] <= s[i]);
        leitura = { tend: c[i] > t[i] ? "alta" : "baixa", medias: f[i] > s[i] ? "acima" : "abaixo", cruzou };
      }
      if (v.habilitado && sinal) {
        const { count } = await admin.from("operacoes").select("id", { count: "exact", head: true }).eq("par", v.par).eq("vela_sinal", vela);
        if (count) status = "operacao";
      }
      return { par: v.par, habilitado: v.habilitado, status, lado: sinal?.lado ?? null, motivo: sinal?.motivo ?? null, leitura, preco: m.preco, vela, analisado_em };
    } catch (_) {
      return { par: v.par, habilitado: v.habilitado, status: "indisponivel", lado: null, motivo: null, preco: null, vela: null, analisado_em };
    }
  }));
  const d = { intervalo: cfg.intervalo, estrategia: cfg.estrategia, pausado: cfg.pausado, itens };
  cacheVarredura = { t: Date.now(), d };
  return d;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  try {
    const body = await req.json().catch(() => ({}));
    if (body.acao === "analise") return json(await analise());
    if (body.acao === "varredura") return json(await varredura());
    if (body.acao === "ciclo") {
      const { data: s } = await admin.from("config_interna").select("valor").eq("chave", "cron_secret").single();
      if (!s?.valor || req.headers.get("x-cron-secret") !== s.valor) return json({ erro: "não autorizado" }, 401);
      return json({ processadas: await ciclo() });
    }
    const token = (req.headers.get("Authorization") ?? "").replace("Bearer ", "");
    const { data: u } = await admin.auth.getUser(token);
    if (!u?.user) return json({ erro: "Faça login" }, 401);
    if (body.acao === "passo") {
      const processadas = await ciclo(u.user.id);
      let scan: any = null;
      try { scan = await varredura(); } catch (_) { scan = null; }
      const cfg = await config();
      const { data: aberta } = await admin.from("operacoes").select("numero,par,lado,stop,alvo,preco_entrada,aberta_em").eq("user_id", u.user.id).eq("status", "aberta").maybeSingle();
      const ms = MS[cfg.intervalo], vela = scan?.itens?.[0]?.vela ? Date.parse(scan.itens[0].vela) : Math.floor(Date.now() / ms) * ms - ms;
      return json({ processadas, analisado_em: new Date().toISOString(), proximo_fechamento: new Date(vela + 2 * ms).toISOString(),
        vela_fechada_em: new Date(vela + ms).toISOString(), janela_entrada_min: ATRASO_MAX_ENTRADA / 60000, varredura: scan, aberta });
    }
    return json({ erro: "ação desconhecida" }, 400);
  } catch (e) {
    return json({ erro: String((e as Error)?.message ?? e) }, 500);
  }
});

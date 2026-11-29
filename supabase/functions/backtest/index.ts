// AutomaDólar — backtest das estratégias sobre o histórico real da Binance guardado em historico_velas.
// Validação fora da amostra: escolhe os parâmetros nos primeiros 2/3 do período (treino)
// e mede o resultado só nos últimos 1/3 (teste), que a escolha nunca viu.
import { createClient } from "npm:@supabase/supabase-js@2";
import { ESTRATEGIAS, backtest } from "./motor.js";

const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
const json = (d: unknown, s = 200) => new Response(JSON.stringify(d), { status: s, headers: { "Content-Type": "application/json" } });

const GRADES: Record<string, Record<string, number>[]> = {
  momento_curto: [5, 10, 20].map((media) => ({ media })),
  cruzamento_medias: comb({ par: [[9, 21], [20, 50]], stop_atr: [1.5, 2, 3], alvo_r: [1.5, 2, 3] }, ([r, l]) => ({ rapida: r, lenta: l })),
  rsi_reversao: comb({ par: [[30, 70], [25, 75]], stop_atr: [1, 1.5, 2], alvo_r: [1, 1.5, 2] }, ([b, a]) => ({ baixo: b, alto: a })),
  rompimento: comb({ par: [[20], [55]], stop_atr: [1.5, 2, 3], alvo_r: [1.5, 2, 3] }, ([j]) => ({ janela: j })),
  bandas_reversao: comb({ par: [[2], [2.5]], stop_atr: [1, 1.5, 2], alvo_r: [1, 1.5, 2] }, ([d]) => ({ desvios: d })),
};
function comb(g: { par: number[][]; stop_atr: number[]; alvo_r: number[] }, f: (p: number[]) => Record<string, number>) {
  const out: Record<string, number>[] = [];
  for (const p of g.par) for (const s of g.stop_atr) for (const a of g.alvo_r) out.push({ ...f(p), stop_atr: s, alvo_r: a });
  return out;
}

async function carregar(intervalo: string, par = "BTCUSDT") {
  const velas: { t: number; o: number; h: number; l: number; c: number }[] = [];
  for (let de = 0; ; de += 1000) {
    const { data, error } = await admin.from("historico_velas").select("aberta_em,abertura,maxima,minima,fechamento")
      .eq("par", par).eq("intervalo", intervalo).order("aberta_em").range(de, de + 999);
    if (error) throw error;
    for (const r of data) velas.push({ t: Date.parse(r.aberta_em), o: +r.abertura, h: +r.maxima, l: +r.minima, c: +r.fechamento });
    if (data.length < 1000) break;
  }
  return velas;
}

Deno.serve(async (req) => {
  const { data: cfg } = await admin.from("config_interna").select("valor").eq("chave", "cron_secret").single();
  if (!cfg || req.headers.get("x-cron-secret") !== cfg.valor) return json({ erro: "não autorizado" }, 401);
  const { intervalo, estrategia, par = "BTCUSDT", fixo } = await req.json();
  if (!ESTRATEGIAS[estrategia] || !GRADES[estrategia]) return json({ erro: "estratégia desconhecida" }, 400);
  if (!/^[A-Z]{3,10}USDT$/.test(par)) return json({ erro: "par inválido" }, 400);

  const velas = await carregar(intervalo, par);
  // Parâmetros fixos (escolhidos em outro ativo): só mede, não escolhe nada. É o teste mais honesto de robustez.
  if (fixo) {
    const corte = Math.floor(velas.length * 2 / 3);
    const bh = (de: number, ate: number) => velas[ate - 1].c / velas[de].o - 1;
    const a = backtest(velas, estrategia, fixo, { de: 0, ate: corte }), b = backtest(velas, estrategia, fixo, { de: corte, ate: velas.length }), c = backtest(velas, estrategia, fixo);
    return json({ par, intervalo, estrategia, params: c.params, velas: velas.length,
      parte1: { ...resumo(a), bh: +(bh(0, corte) * 100).toFixed(1) }, parte2: { ...resumo(b), bh: +(bh(corte, velas.length) * 100).toFixed(1) }, ano: { ...resumo(c), ret: +(c.retorno * 100).toFixed(1) } });
  }
  const corte = Math.floor(velas.length * 2 / 3);
  const iso = (i: number) => new Date(velas[Math.min(i, velas.length - 1)].t).toISOString();
  const bh = (de: number, ate: number) => velas[ate - 1].c / velas[de].o - 1;
  const linhas: Record<string, unknown>[] = [];
  const linha = (params: unknown, periodo: string, de: number, ate: number, m: any, sel = false) => linhas.push({
    par, intervalo, estrategia, params, periodo, inicio: iso(de), fim: iso(ate - 1), operacoes: m.operacoes, positivas: m.positivas, negativas: m.negativas,
    assertividade: m.assertividade, resultado: m.resultado, retorno: m.retorno, fator_lucro: Number.isFinite(m.fator_lucro) ? m.fator_lucro : null,
    taxas: m.taxas, max_queda: m.max_queda, selecionada: sel, referencia_buy_hold: bh(de, ate),
  });

  let melhor: any = null;
  for (const g of GRADES[estrategia]) {
    const r = backtest(velas, estrategia, g, { de: 0, ate: corte });
    linha(r.params, "treino", 0, corte, r);
    // critério de escolha: maior fator de lucro com pelo menos 30 operações no treino
    const nota = r.operacoes >= 30 ? r.fator_lucro : -1;
    if (!melhor || nota > melhor.nota) melhor = { nota, g, r };
  }
  const teste = backtest(velas, estrategia, melhor.g, { de: corte, ate: velas.length });
  linha(teste.params, "teste", corte, velas.length, teste, true);
  const completo = backtest(velas, estrategia, melhor.g, { de: 0, ate: velas.length });
  linha(completo.params, "completo", 0, velas.length, completo, true);

  await admin.from("backtests").delete().eq("par", par).eq("intervalo", intervalo).eq("estrategia", estrategia);
  const { error } = await admin.from("backtests").insert(linhas);
  if (error) return json({ erro: error.message }, 500);
  return json({ par, intervalo, estrategia, velas: velas.length, combinacoes: GRADES[estrategia].length,
    escolhida: melhor.g, treino: resumo(melhor.r), teste: resumo(teste) });
});
const resumo = (m: any) => ({ ops: m.operacoes, acerto: +(m.assertividade * 100).toFixed(1), resultado: +m.resultado.toFixed(2), fl: Number.isFinite(m.fator_lucro) ? +m.fator_lucro.toFixed(2) : null, dd: +(m.max_queda * 100).toFixed(1) });

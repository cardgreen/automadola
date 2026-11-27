// AutomaDólar — robô em modo demonstração.
// Usa preços REAIS da Binance e capital SIMULADO. O resultado de cada operação
// vem só do movimento real do preço entre a entrada e a saída, menos as taxas.
import { createClient } from "npm:@supabase/supabase-js@2";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-cron-secret",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const HOSTS = ["https://data-api.binance.vision", "https://api.binance.com", "https://api1.binance.com", "https://api2.binance.com"];
const DURACAO_MS = 60_000;      // cada operação fica aberta ~1 minuto
const PARTE_DO_SALDO = 0.10;    // 10% do saldo por operação
const ALAVANCAGEM = 10;         // alavancagem simulada
const TAXA_POR_LADO = 0.0004;   // 0,04% na entrada e 0,04% na saída

const json = (d: unknown, s = 200) => new Response(JSON.stringify(d), { status: s, headers: { ...cors, "Content-Type": "application/json" } });
const r2 = (n: number) => Math.round(n * 100) / 100;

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

async function mercado(par: string) {
  const [k, t] = await Promise.all([
    binance(`/api/v3/klines?symbol=${par}&interval=1m&limit=30`),
    binance(`/api/v3/ticker/24hr?symbol=${par}`),
  ]);
  const fechamentos = (k as unknown[][]).map((c) => Number(c[4]));
  return { par, preco: Number(t.lastPrice), variacao24h: Number(t.priceChangePercent), fechamentos };
}

const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);

async function processar(userId: string, cache: Map<string, Awaited<ReturnType<typeof mercado>>>) {
  const { data: conta } = await admin.from("contas").select("*").eq("user_id", userId).single();
  if (!conta || conta.modo !== "demo") return { estado: "desligado" };
  const { data: aberta } = await admin.from("operacoes").select("*").eq("user_id", userId).eq("status", "aberta").maybeSingle();
  // Robô desligado e sem operação aberta: nada a fazer.
  if (!conta.robo_ligado && !aberta) return { estado: "desligado" };
  if (!cache.has(conta.par)) cache.set(conta.par, await mercado(conta.par));
  const m = cache.get(conta.par)!;

  if (aberta) {
    // Ao desligar, a operação aberta é encerrada no preço atual.
    if (conta.robo_ligado && Date.now() - new Date(aberta.aberta_em).getTime() < DURACAO_MS) return { estado: "em_andamento" };
    const nocional = Number(aberta.valor) * aberta.alavancagem;
    const mov = (m.preco / Number(aberta.preco_entrada) - 1) * (aberta.lado === "compra" ? 1 : -1);
    const taxas = nocional * TAXA_POR_LADO * 2;
    const resultado = Math.max(r2(nocional * mov - taxas), -Number(aberta.valor));
    const { data: fechou } = await admin.from("operacoes").update({
      preco_saida: m.preco, taxas, resultado, status: "fechada", fechada_em: new Date().toISOString(),
    }).eq("id", aberta.id).eq("status", "aberta").select("id");
    if (fechou?.length) {
      await admin.rpc("aplicar_resultado", { p_user: userId, p_valor: resultado });
    }
    return { estado: "finalizada", resultado };
  }
  if (!conta.robo_ligado) return { estado: "desligado" };

  const saldo = Number(conta.saldo);
  if (saldo < 1) {
    await admin.from("contas").update({ robo_ligado: false }).eq("user_id", userId);
    return { estado: "sem_saldo" };
  }
  // Estratégia simples de tendência: preço acima da média dos últimos 10 minutos = compra; abaixo = venda.
  const ult = m.fechamentos.slice(-10);
  const media = ult.reduce((a, b) => a + b, 0) / ult.length;
  const lado = m.preco >= media ? "compra" : "venda";
  const { count } = await admin.from("operacoes").select("id", { count: "exact", head: true }).eq("user_id", userId);
  const { error } = await admin.from("operacoes").insert({
    user_id: userId, numero: (count ?? 0) + 1, par: conta.par, lado,
    valor: r2(Math.max(1, saldo * PARTE_DO_SALDO)), alavancagem: ALAVANCAGEM, preco_entrada: m.preco,
  });
  return { estado: error ? "em_andamento" : "aberta" };
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  try {
    const body = await req.json().catch(() => ({}));
    const acao = body.acao ?? "passo";

    if (acao === "ciclo") {
      const { data: cfg } = await admin.from("config_interna").select("valor").eq("chave", "cron_secret").single();
      const seg = cfg?.valor;
      if (!seg || req.headers.get("x-cron-secret") !== seg) return json({ erro: "não autorizado" }, 401);
      const [{ data: ligadas }, { data: abertas }] = await Promise.all([
        admin.from("contas").select("user_id").eq("robo_ligado", true).eq("modo", "demo").limit(500),
        admin.from("operacoes").select("user_id").eq("status", "aberta").limit(500),
      ]);
      const contas = [...new Set([...(ligadas ?? []), ...(abertas ?? [])].map((c) => c.user_id))].map((user_id) => ({ user_id }));
      const cache = new Map();
      let ok = 0;
      for (const c of contas ?? []) { try { await processar(c.user_id, cache); ok++; } catch (_) { /* segue */ } }
      return json({ processadas: ok });
    }

    const token = (req.headers.get("Authorization") ?? "").replace("Bearer ", "");
    const { data: u } = await admin.auth.getUser(token);
    if (!u?.user) return json({ erro: "Faça login" }, 401);

    if (acao === "mercado") {
      const { data: conta } = await admin.from("contas").select("par").eq("user_id", u.user.id).single();
      return json(await mercado(conta?.par ?? "BTCUSDT"));
    }
    if (acao === "passo") return json(await processar(u.user.id, new Map()));
    return json({ erro: "ação desconhecida" }, 400);
  } catch (e) {
    return json({ erro: String((e as Error)?.message ?? e) }, 500);
  }
});

// AutomaDólar — núcleo do robô simulado.
// Este mesmo arquivo roda nos backtests, no robô ao vivo (Supabase) e nos testes automatizados,
// para que a regra testada seja exatamente a regra que opera.
//
// Vela: { t (ms), o, h, l, c }

/* ---------------- Indicadores ---------------- */
export function ema(valores, n) {
  const k = 2 / (n + 1), out = new Array(valores.length).fill(null);
  let acc = 0;
  for (let i = 0; i < valores.length; i++) {
    if (i < n - 1) { acc += valores[i]; continue; }
    if (i === n - 1) { acc += valores[i]; out[i] = acc / n; continue; }
    out[i] = valores[i] * k + out[i - 1] * (1 - k);
  }
  return out;
}

export function sma(valores, n) {
  const out = new Array(valores.length).fill(null);
  let s = 0;
  for (let i = 0; i < valores.length; i++) {
    s += valores[i];
    if (i >= n) s -= valores[i - n];
    if (i >= n - 1) out[i] = s / n;
  }
  return out;
}

export function desvio(valores, n) {
  const m = sma(valores, n), out = new Array(valores.length).fill(null);
  for (let i = n - 1; i < valores.length; i++) {
    let v = 0;
    for (let j = i - n + 1; j <= i; j++) v += (valores[j] - m[i]) ** 2;
    out[i] = Math.sqrt(v / n);
  }
  return out;
}

// RSI de Wilder
export function rsi(valores, n = 14) {
  const out = new Array(valores.length).fill(null);
  let g = 0, p = 0;
  for (let i = 1; i < valores.length; i++) {
    const d = valores[i] - valores[i - 1], up = Math.max(d, 0), dn = Math.max(-d, 0);
    if (i <= n) { g += up; p += dn; if (i === n) { g /= n; p /= n; out[i] = p === 0 ? 100 : 100 - 100 / (1 + g / p); } continue; }
    g = (g * (n - 1) + up) / n; p = (p * (n - 1) + dn) / n;
    out[i] = p === 0 ? 100 : 100 - 100 / (1 + g / p);
  }
  return out;
}

// ATR de Wilder
export function atr(velas, n = 14) {
  const out = new Array(velas.length).fill(null);
  let a = 0;
  for (let i = 1; i < velas.length; i++) {
    const v = velas[i], ant = velas[i - 1].c;
    const tr = Math.max(v.h - v.l, Math.abs(v.h - ant), Math.abs(v.l - ant));
    if (i <= n) { a += tr; if (i === n) { a /= n; out[i] = a; } continue; }
    a = (a * (n - 1) + tr) / n; out[i] = a;
  }
  return out;
}

/* ---------------- Estratégias ---------------- */
// Cada estratégia recebe as velas FECHADAS e devolve uma função sinal(i) -> null | { lado, motivo }.
// O sinal usa só informação até a vela i (inclusive). A entrada acontece depois, nunca na mesma vela.

export const ESTRATEGIAS = {
  momento_curto: {
    nome: "Momento curto (estratégia original)",
    descricao: "Compra se o preço está acima da média das últimas velas; vende se está abaixo. Sai na vela seguinte.",
    padrao: { media: 10, stop_atr: 0, alvo_r: 0, max_velas: 1 },
    preparar(velas, p) {
      const c = velas.map((v) => v.c), m = sma(c, p.media);
      return (i) => (m[i] == null ? null : { lado: c[i] >= m[i] ? "compra" : "venda", motivo: c[i] >= m[i] ? "Preço acima da média" : "Preço abaixo da média" });
    },
  },
  cruzamento_medias: {
    nome: "Cruzamento de médias com tendência",
    descricao: "Opera quando a média rápida cruza a lenta, só a favor da tendência de longo prazo (média de 200).",
    padrao: { rapida: 9, lenta: 21, tendencia: 200, stop_atr: 2, alvo_r: 2, max_velas: 48 },
    preparar(velas, p) {
      const c = velas.map((v) => v.c), f = ema(c, p.rapida), s = ema(c, p.lenta), t = ema(c, p.tendencia);
      return (i) => {
        if (i < 1 || t[i] == null || s[i - 1] == null) return null;
        const cruzaCima = f[i - 1] <= s[i - 1] && f[i] > s[i], cruzaBaixo = f[i - 1] >= s[i - 1] && f[i] < s[i];
        if (cruzaCima && c[i] > t[i]) return { lado: "compra", motivo: "Média rápida cruzou para cima, tendência de alta" };
        if (cruzaBaixo && c[i] < t[i]) return { lado: "venda", motivo: "Média rápida cruzou para baixo, tendência de baixa" };
        return null;
      };
    },
  },
  rsi_reversao: {
    nome: "Reversão por RSI a favor da tendência",
    descricao: "Compra em queda exagerada (RSI baixo) quando a tendência é de alta; vende em alta exagerada quando a tendência é de baixa.",
    padrao: { periodo: 14, baixo: 30, alto: 70, tendencia: 200, stop_atr: 1.5, alvo_r: 1.5, max_velas: 24 },
    preparar(velas, p) {
      const c = velas.map((v) => v.c), r = rsi(c, p.periodo), t = ema(c, p.tendencia);
      return (i) => {
        if (i < 1 || r[i] == null || r[i - 1] == null || t[i] == null) return null;
        if (r[i - 1] < p.baixo && r[i] >= p.baixo && c[i] > t[i]) return { lado: "compra", motivo: "RSI saiu da zona de sobrevenda em tendência de alta" };
        if (r[i - 1] > p.alto && r[i] <= p.alto && c[i] < t[i]) return { lado: "venda", motivo: "RSI saiu da zona de sobrecompra em tendência de baixa" };
        return null;
      };
    },
  },
  rompimento: {
    nome: "Rompimento de máximas e mínimas",
    descricao: "Compra quando o preço fecha acima da máxima recente; vende quando fecha abaixo da mínima recente.",
    padrao: { janela: 20, stop_atr: 2, alvo_r: 2, max_velas: 48 },
    preparar(velas, p) {
      return (i) => {
        if (i < p.janela) return null;
        let hi = -Infinity, lo = Infinity;
        for (let j = i - p.janela; j < i; j++) { hi = Math.max(hi, velas[j].h); lo = Math.min(lo, velas[j].l); }
        if (velas[i].c > hi) return { lado: "compra", motivo: "Preço rompeu a máxima das últimas " + p.janela + " velas" };
        if (velas[i].c < lo) return { lado: "venda", motivo: "Preço rompeu a mínima das últimas " + p.janela + " velas" };
        return null;
      };
    },
  },
  bandas_reversao: {
    nome: "Reversão nas bandas de Bollinger",
    descricao: "Compra quando o preço volta para dentro da banda inferior; vende quando volta para dentro da banda superior.",
    padrao: { periodo: 20, desvios: 2, stop_atr: 1.5, alvo_r: 1.5, max_velas: 24 },
    preparar(velas, p) {
      const c = velas.map((v) => v.c), m = sma(c, p.periodo), d = desvio(c, p.periodo);
      return (i) => {
        if (i < 1 || d[i] == null || d[i - 1] == null) return null;
        const inf0 = m[i - 1] - p.desvios * d[i - 1], inf1 = m[i] - p.desvios * d[i];
        const sup0 = m[i - 1] + p.desvios * d[i - 1], sup1 = m[i] + p.desvios * d[i];
        if (c[i - 1] < inf0 && c[i] >= inf1) return { lado: "compra", motivo: "Preço voltou para dentro da banda inferior" };
        if (c[i - 1] > sup0 && c[i] <= sup1) return { lado: "venda", motivo: "Preço voltou para dentro da banda superior" };
        return null;
      };
    },
  },
  // Só compra. Dois gatilhos, ambos exigem CONFIRMAÇÃO no fechamento da vela (nada de comprar no meio da queda):
  //  A) Alta com continuação: tendência de alta (média 50 acima da 200 e preço acima da 200), recuo recente até a
  //     média de 20 e vela de confirmação fechando acima da máxima anterior e acima da média de 20.
  //  B) Queda seguida de recuperação: RSI esteve abaixo de 30 nas últimas 10 velas (queda forte) e agora o preço
  //     fecha de volta acima da média de 20 e acima da máxima anterior, com RSI ainda abaixo de 60 (sem comprar esticado).
  // A nota (para escolher entre moedas) = força da vela de confirmação em ATRs × volume relativo (vs média de 20).
  compra_confirmada: {
    nome: "Compra confirmada (continuação ou recuperação)",
    descricao: "Só compra: alta que continua depois de um recuo, ou queda forte seguida de recuperação confirmada.",
    padrao: { setup: "ambos", rapida: 20, media: 50, tendencia: 200, rsi_n: 14, rsi_baixo: 30, recuo: 5, janela_queda: 10, stop_atr: 1.5, alvo_r: 3, max_velas: 48 },
    preparar(velas, p) {
      const c = velas.map((v) => v.c), e20 = ema(c, p.rapida), e50 = ema(c, p.media), e200 = ema(c, p.tendencia);
      const r = rsi(c, p.rsi_n), a = atr(velas, 14), vm = sma(velas.map((v) => v.v || 0), 20);
      return (i) => {
        if (i < Math.max(p.recuo, p.janela_queda) + 1 || e200[i] == null || e50[i] == null || a[i] == null || r[i] == null) return null;
        const v = velas[i], ant = velas[i - 1];
        const confirma = v.c > ant.h && v.c > v.o && v.c > e20[i];
        if (!confirma) return null;
        const volRel = vm[i] ? (v.v || 0) / vm[i] : 1;
        const forca = (v.c - v.o) / a[i];
        const nota = Math.max(forca, 0) * Math.max(volRel, 0.1);
        if (p.setup !== "recuperacao" && e50[i] > e200[i] && v.c > e200[i]) {
          let tocou = false;
          for (let j = i - p.recuo; j < i; j++) if (e20[j] != null && velas[j].l <= e20[j]) tocou = true;
          if (tocou) return { lado: "compra", setup: "continuacao", nota, motivo: "Alta com continuação confirmada após recuo à média de 20" };
        }
        if (p.setup !== "continuacao") {
          let caiu = false;
          for (let j = i - p.janela_queda; j < i; j++) if (r[j] != null && r[j] < p.rsi_baixo) caiu = true;
          const cruzou = c[i - 1] <= e20[i - 1] && c[i] > e20[i];
          if (caiu && cruzou && r[i] < 60) return { lado: "compra", setup: "recuperacao", nota, motivo: "Queda forte seguida de recuperação confirmada" };
        }
        return null;
      };
    },
  },
};

/* ---------------- Gestão de risco ---------------- */
export const CUSTOS_PADRAO = { taxa: 0.0004, slippage: 0.0002 }; // por lado: 0,04% de taxa + 0,02% de deslizamento

// Define stop, alvo e tamanho da posição. Sem alavancagem: a posição nunca passa do saldo.
export function planejarEntrada({ lado, preco, atrValor, saldo, risco, stop_atr, alvo_r }) {
  if (!(preco > 0) || !(saldo > 0)) return null;
  let stop = null, alvo = null, nocional;
  if (stop_atr > 0 && atrValor > 0) {
    const dist = stop_atr * atrValor;
    stop = lado === "compra" ? preco - dist : preco + dist;
    if (alvo_r > 0) alvo = lado === "compra" ? preco + dist * alvo_r : preco - dist * alvo_r;
    nocional = Math.min(saldo, (saldo * risco) / (dist / preco)); // arrisca no máximo "risco" do saldo se o stop for atingido
  } else {
    nocional = saldo * risco * 10; // estratégia sem stop: usa uma fração fixa do saldo
  }
  nocional = Math.min(nocional, saldo);
  if (nocional < 1) return null;
  return { stop, alvo, nocional };
}

export function resultadoOperacao({ lado, entrada, saida, nocional, custos = CUSTOS_PADRAO }) {
  const sinal = lado === "compra" ? 1 : -1;
  const bruto = nocional * ((saida - entrada) / entrada) * sinal;
  const taxas = nocional * custos.taxa + nocional * (saida / entrada) * custos.taxa;
  return { bruto, taxas, liquido: bruto - taxas };
}

// Preço com deslizamento contra o robô
export const comSlippage = (preco, lado, abrindo, custos = CUSTOS_PADRAO) =>
  preco * (1 + ((lado === "compra") === abrindo ? 1 : -1) * custos.slippage);

// Verifica se uma vela atingiu stop ou alvo. Se as duas coisas acontecem na mesma vela, considera o stop (conservador).
export function verificarSaida(op, vela) {
  if (op.lado === "compra") {
    if (op.stop != null && vela.l <= op.stop) return { preco: Math.min(op.stop, vela.o), motivo: "stop" };
    if (op.alvo != null && vela.h >= op.alvo) return { preco: Math.max(op.alvo, vela.o), motivo: "alvo" };
  } else {
    if (op.stop != null && vela.h >= op.stop) return { preco: Math.max(op.stop, vela.o), motivo: "stop" };
    if (op.alvo != null && vela.l <= op.alvo) return { preco: Math.min(op.alvo, vela.o), motivo: "alvo" };
  }
  return null;
}

/* ---------------- Backtest ---------------- */
// Sinal no fechamento da vela i -> entrada na abertura da vela i+1 -> stop/alvo/tempo nas velas seguintes.
export function backtest(velas, chave, params = {}, { saldoInicial = 1000, risco = 0.01, custos = CUSTOS_PADRAO, de = 0, ate = velas.length } = {}) {
  const est = ESTRATEGIAS[chave];
  if (!est) throw new Error("Estratégia desconhecida: " + chave);
  const p = { ...est.padrao, ...params };
  const sinal = est.preparar(velas, p), a = atr(velas, 14);
  let saldo = saldoInicial, pico = saldoInicial, maxDD = 0, op = null;
  const ops = [];
  for (let i = Math.max(de, 1); i < ate; i++) {
    const v = velas[i];
    if (op) {
      let saida = verificarSaida(op, v);
      if (!saida && i - op.i + 1 >= p.max_velas) saida = { preco: v.c, motivo: "tempo" };
      if (saida) {
        const px = comSlippage(saida.preco, op.lado, false, custos);
        const r = resultadoOperacao({ lado: op.lado, entrada: op.entrada, saida: px, nocional: op.nocional, custos });
        saldo += r.liquido;
        ops.push({ lado: op.lado, entrada: op.entrada, saida: px, nocional: op.nocional, liquido: r.liquido, taxas: r.taxas, motivo: saida.motivo, t0: op.t, t1: v.t });
        op = null;
        pico = Math.max(pico, saldo); maxDD = Math.max(maxDD, (pico - saldo) / pico);
      }
    }
    if (!op && i + 1 < ate) {
      const s = sinal(i);
      if (s) {
        const entrada = comSlippage(velas[i + 1].o, s.lado, true, custos);
        const plano = planejarEntrada({ lado: s.lado, preco: entrada, atrValor: a[i], saldo, risco, stop_atr: p.stop_atr, alvo_r: p.alvo_r });
        if (plano) op = { i: i + 1, t: velas[i + 1].t, lado: s.lado, entrada, ...plano };
      }
    }
  }
  return { estrategia: chave, params: p, ...metricas(ops, saldoInicial, saldo, maxDD), ops };
}

export function metricas(ops, saldoInicial, saldoFinal, maxDD) {
  const ganhos = ops.filter((o) => o.liquido > 0), perdas = ops.filter((o) => o.liquido <= 0);
  const somaG = ganhos.reduce((s, o) => s + o.liquido, 0), somaP = -perdas.reduce((s, o) => s + o.liquido, 0);
  return {
    operacoes: ops.length,
    positivas: ganhos.length,
    negativas: perdas.length,
    assertividade: ops.length ? ganhos.length / ops.length : 0,
    resultado: saldoFinal - saldoInicial,
    retorno: (saldoFinal - saldoInicial) / saldoInicial,
    fator_lucro: somaP > 0 ? somaG / somaP : (somaG > 0 ? Infinity : 0),
    taxas: ops.reduce((s, o) => s + o.taxas, 0),
    max_queda: maxDD,
    saldo_final: saldoFinal,
  };
}

/* ---------------- Rotação por momento (várias moedas) ---------------- */
// A cada "passo" velas, compra a moeda que mais subiu nas últimas "janela" velas, desde que esteja acima da
// média de tendência. Se nenhuma estiver em alta, fica de fora (em caixa). Só compra, sem alavancagem.
// series: { PAR: velas[] } com as mesmas datas (use alinharSeries antes).
export function alinharSeries(series) {
  const pares = Object.keys(series);
  const comuns = pares.map((p) => new Set(series[p].map((v) => v.t))).reduce((a, b) => new Set([...a].filter((t) => b.has(t))));
  const out = {};
  for (const p of pares) out[p] = series[p].filter((v) => comuns.has(v.t));
  return out;
}

export function backtestRotacao(series, params = {}, { saldoInicial = 1000, custos = CUSTOS_PADRAO, de = 0, ate } = {}) {
  const p = { janela: 168, passo: 24, tendencia: 200, stop_atr: 3, ...params };
  const pares = Object.keys(series), n = series[pares[0]].length;
  ate = ate ?? n;
  const ind = {};
  for (const par of pares) { const c = series[par].map((v) => v.c); ind[par] = { c, t: ema(c, p.tendencia), a: atr(series[par], 14) }; }
  let saldo = saldoInicial, pico = saldoInicial, maxDD = 0, op = null;
  const ops = [];
  const fechar = (i, preco, motivo) => {
    const px = comSlippage(preco, "compra", false, custos);
    const r = resultadoOperacao({ lado: "compra", entrada: op.entrada, saida: px, nocional: op.nocional, custos });
    saldo += r.liquido;
    ops.push({ par: op.par, lado: "compra", entrada: op.entrada, saida: px, nocional: op.nocional, liquido: r.liquido, taxas: r.taxas, motivo, t0: op.t, t1: series[op.par][i].t });
    op = null; pico = Math.max(pico, saldo); maxDD = Math.max(maxDD, (pico - saldo) / pico);
  };
  const inicio = Math.max(de, p.janela, p.tendencia, 1);
  for (let i = inicio; i < ate; i++) {
    if (op) {
      const v = series[op.par][i];
      if (op.stop != null && v.l <= op.stop) fechar(i, Math.min(op.stop, v.o), "stop");
    }
    if ((i - inicio) % p.passo !== 0 || i + 1 >= ate) continue;
    // escolhe a moeda com maior alta na janela, só se estiver acima da tendência e com alta positiva
    let melhor = null, melhorRet = 0;
    for (const par of pares) {
      const { c, t } = ind[par];
      if (t[i] == null || c[i] <= t[i]) continue;
      const ret = c[i] / c[i - p.janela] - 1;
      if (ret > melhorRet) { melhorRet = ret; melhor = par; }
    }
    if (op && op.par !== melhor) fechar(i + 1, series[op.par][i + 1].o, "troca");
    if (!op && melhor) {
      const entrada = comSlippage(series[melhor][i + 1].o, "compra", true, custos);
      const a = ind[melhor].a[i];
      op = { par: melhor, entrada, nocional: saldo, t: series[melhor][i + 1].t, stop: p.stop_atr > 0 && a ? entrada - p.stop_atr * a : null };
    }
  }
  if (op) fechar(ate - 1, series[op.par][ate - 1].c, "fim");
  return { estrategia: "rotacao_momento", params: p, ...metricas(ops, saldoInicial, saldo, maxDD), ops };
}

/* ---------------- Varredura de várias moedas (uma posição por vez) ---------------- */
// A cada vela, se não houver operação aberta, roda a MESMA regra da estratégia em cada moeda.
// Critérios para uma moeda entrar na disputa:
//   1) existe sinal de entrada pela regra (no cruzamento de médias, o sinal já exige estar a favor da tendência de 200);
//   2) volume da vela do sinal acima da média de volume das últimas "vol_media" velas (se filtro_volume ligado).
// Classificação: força da tendência (distância do preço à média de 200, em ATRs, limitada a 10) × volume relativo.
// Ganha a mais bem classificada. Sem candidata: "Sem entrada neste ciclo".
// series: { PAR: velas[] } alinhadas (mesmas datas); velas com volume em "v".
export function backtestVarredura(series, chave, params = {}, { saldoInicial = 1000, risco = 0.01, custos = CUSTOS_PADRAO, de = 0, ate, filtro_volume = true, vol_media = 20 } = {}) {
  const est = ESTRATEGIAS[chave];
  if (!est) throw new Error("Estratégia desconhecida: " + chave);
  const p = { ...est.padrao, ...params };
  const pares = Object.keys(series), n = series[pares[0]].length;
  ate = ate ?? n;
  const ind = {};
  for (const par of pares) {
    const v = series[par], c = v.map((x) => x.c);
    ind[par] = { sinal: est.preparar(v, p), a: atr(v, 14), t: ema(c, p.tendencia || 200), vm: sma(v.map((x) => x.v || 0), vol_media) };
  }
  let saldo = saldoInicial, pico = saldoInicial, maxDD = 0, op = null, semEntrada = 0, ciclos = 0;
  const ops = [];
  for (let i = Math.max(de, 1); i < ate; i++) {
    if (op) {
      const v = series[op.par][i];
      let saida = verificarSaida(op, v);
      if (!saida && i - op.i + 1 >= p.max_velas) saida = { preco: v.c, motivo: "tempo" };
      if (saida) {
        const px = comSlippage(saida.preco, op.lado, false, custos);
        const r = resultadoOperacao({ lado: op.lado, entrada: op.entrada, saida: px, nocional: op.nocional, custos });
        saldo += r.liquido;
        ops.push({ par: op.par, lado: op.lado, entrada: op.entrada, saida: px, nocional: op.nocional, liquido: r.liquido, taxas: r.taxas, motivo: saida.motivo, t0: op.t, t1: v.t, nota: op.nota, setup: op.setup, stop: op.stop, alvo: op.alvo });
        op = null;
        pico = Math.max(pico, saldo); maxDD = Math.max(maxDD, (pico - saldo) / pico);
      }
    }
    if (op || i + 1 >= ate) continue;
    ciclos++;
    let melhor = null;
    for (const par of pares) {
      const k = ind[par], vela = series[par][i];
      const s = k.sinal(i);
      if (!s || !k.a[i] || k.t[i] == null) continue;
      const volRel = k.vm[i] ? (vela.v || 0) / k.vm[i] : 0;
      if (filtro_volume && !(volRel > 1)) continue;
      const forca = Math.min(Math.abs(vela.c - k.t[i]) / k.a[i], 10);
      const nota = s.nota != null ? s.nota : forca * (filtro_volume ? volRel : 1);
      if (!melhor || nota > melhor.nota) melhor = { par, s, nota };
    }
    if (!melhor) { semEntrada++; continue; }
    const prox = series[melhor.par][i + 1];
    const entrada = comSlippage(prox.o, melhor.s.lado, true, custos);
    const plano = planejarEntrada({ lado: melhor.s.lado, preco: entrada, atrValor: ind[melhor.par].a[i], saldo, risco, stop_atr: p.stop_atr, alvo_r: p.alvo_r });
    if (plano) op = { i: i + 1, t: prox.t, par: melhor.par, lado: melhor.s.lado, setup: melhor.s.setup, entrada, nota: melhor.nota, ...plano };
  }
  const porPar = {};
  const porSetup = {};
  for (const o of ops) {
    porPar[o.par] = porPar[o.par] || { ops: 0, resultado: 0 }; porPar[o.par].ops++; porPar[o.par].resultado += o.liquido;
    if (o.setup) { porSetup[o.setup] = porSetup[o.setup] || { ops: 0, resultado: 0 }; porSetup[o.setup].ops++; porSetup[o.setup].resultado += o.liquido; }
  }
  return { estrategia: "varredura_" + chave, params: p, ...metricas(ops, saldoInicial, saldo, maxDD), ops, ciclos, sem_entrada: semEntrada, por_par: porPar, por_setup: porSetup };
}

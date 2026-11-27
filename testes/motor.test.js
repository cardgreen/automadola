import { test } from "node:test";
import assert from "node:assert/strict";
import {
  ema, sma, rsi, atr, ESTRATEGIAS, planejarEntrada, resultadoOperacao, verificarSaida, comSlippage, backtest, CUSTOS_PADRAO,
} from "../supabase/functions/_compartilhado/motor.js";

const perto = (a, b, tol = 1e-9) => assert.ok(Math.abs(a - b) <= tol, `${a} ≠ ${b}`);

// Gera velas a partir de uma lista de fechamentos (abertura = fechamento anterior)
const velasDe = (cs, amp = 0) => cs.map((c, i) => {
  const o = i ? cs[i - 1] : c;
  return { t: i * 60000, o, h: Math.max(o, c) + amp, l: Math.min(o, c) - amp, c };
});

// Passeio aleatório reproduzível
function passeio(n, semente = 7, inicio = 100) {
  let x = semente, p = inicio; const out = [];
  for (let i = 0; i < n; i++) { x = (x * 1103515245 + 12345) % 2147483648; p *= 1 + ((x / 2147483648) - 0.5) * 0.02; out.push(p); }
  return out;
}

test("médias móveis", () => {
  assert.deepEqual(sma([1, 2, 3, 4, 5], 3), [null, null, 2, 3, 4]);
  const e = ema([1, 2, 3, 4, 5], 3);
  assert.equal(e[2], 2); perto(e[3], 3); perto(e[4], 4);
});

test("RSI: só alta = 100, só queda = 0, plano fica no meio", () => {
  assert.equal(rsi([1, 2, 3, 4, 5, 6], 3).at(-1), 100);
  assert.equal(rsi([6, 5, 4, 3, 2, 1], 3).at(-1), 0);
  const r = rsi([1, 2, 1, 2, 1, 2, 1, 2], 2).at(-1);
  assert.ok(r > 20 && r < 80);
});

test("ATR de velas com amplitude constante", () => {
  const v = velasDe(new Array(30).fill(100), 1); // máxima 101, mínima 99
  perto(atr(v, 14).at(-1), 2);
});

test("nenhuma estratégia olha o futuro", () => {
  const cs = passeio(400);
  for (const [chave, est] of Object.entries(ESTRATEGIAS)) {
    const p = { ...est.padrao, tendencia: 50 };
    const a = est.preparar(velasDe(cs), p);
    const futuroAlterado = velasDe([...cs.slice(0, 300), ...cs.slice(300).map((c) => c * 3)]);
    const b = est.preparar(futuroAlterado, p);
    for (let i = 60; i < 300; i++) assert.deepEqual(a(i), b(i), `${chave} mudou o sinal da vela ${i}`);
  }
});

test("taxas e resultado de uma operação", () => {
  const r = resultadoOperacao({ lado: "compra", entrada: 100, saida: 101, nocional: 1000 });
  perto(r.bruto, 10);
  perto(r.taxas, 1000 * CUSTOS_PADRAO.taxa + 1010 * CUSTOS_PADRAO.taxa);
  perto(r.liquido, r.bruto - r.taxas);
  const v = resultadoOperacao({ lado: "venda", entrada: 100, saida: 101, nocional: 1000 });
  perto(v.bruto, -10);
});

test("deslizamento sempre contra o robô", () => {
  assert.ok(comSlippage(100, "compra", true) > 100);
  assert.ok(comSlippage(100, "compra", false) < 100);
  assert.ok(comSlippage(100, "venda", true) < 100);
  assert.ok(comSlippage(100, "venda", false) > 100);
});

test("stop e alvo na mesma vela: conta o stop", () => {
  const op = { lado: "compra", stop: 95, alvo: 110 };
  assert.deepEqual(verificarSaida(op, { o: 100, h: 111, l: 94, c: 100 }), { preco: 95, motivo: "stop" });
  assert.deepEqual(verificarSaida(op, { o: 100, h: 111, l: 96, c: 100 }), { preco: 110, motivo: "alvo" });
  assert.equal(verificarSaida(op, { o: 100, h: 105, l: 96, c: 100 }), null);
  // abertura já abaixo do stop: sai pela abertura (pior preço)
  assert.deepEqual(verificarSaida(op, { o: 90, h: 92, l: 88, c: 91 }), { preco: 90, motivo: "stop" });
});

test("gestão de risco: perda no stop fica perto do risco definido e nunca usa mais que o saldo", () => {
  const plano = planejarEntrada({ lado: "compra", preco: 100, atrValor: 2, saldo: 1000, risco: 0.01, stop_atr: 1.5, alvo_r: 2 });
  perto(plano.stop, 97); perto(plano.alvo, 106);
  const r = resultadoOperacao({ lado: "compra", entrada: 100, saida: plano.stop, nocional: plano.nocional, custos: { taxa: 0, slippage: 0 } });
  perto(r.liquido, -10, 1e-6);
  const apertado = planejarEntrada({ lado: "venda", preco: 100, atrValor: 0.01, saldo: 1000, risco: 0.01, stop_atr: 1, alvo_r: 1 });
  assert.ok(apertado.nocional <= 1000);
});

test("mercado parado: o robô só perde as taxas", () => {
  const cs = new Array(500).fill(100).map((c, i) => c + (i % 2 ? 0.5 : -0.5));
  for (const chave of Object.keys(ESTRATEGIAS)) {
    const r = backtest(velasDe(cs, 0.2), chave, { tendencia: 20 });
    assert.ok(r.resultado <= 1e-9 || r.operacoes === 0, `${chave} lucrou em mercado sem direção`);
  }
});

test("backtest é determinístico e o saldo fecha com a soma das operações", () => {
  const v = velasDe(passeio(1500), 0.3);
  for (const chave of Object.keys(ESTRATEGIAS)) {
    const a = backtest(v, chave, { tendencia: 100 }), b = backtest(v, chave, { tendencia: 100 });
    assert.equal(a.resultado, b.resultado);
    perto(a.resultado, a.ops.reduce((s, o) => s + o.liquido, 0), 1e-6);
    assert.equal(a.positivas + a.negativas, a.operacoes);
  }
});

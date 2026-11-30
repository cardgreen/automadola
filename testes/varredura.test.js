import { test } from "node:test";
import assert from "node:assert/strict";
import { backtestVarredura, backtest } from "../supabase/functions/_compartilhado/motor.js";

// série sintética: tendência + onda, para gerar cruzamentos de médias
const serie = (f, vol = () => 100, n = 900) => Array.from({ length: n }, (_, i) => { const c = f(i); return { t: i * 3600000, o: c, h: c * 1.002, l: c * 0.998, c, v: vol(i) }; });
const P = { rapida: 5, lenta: 15, tendencia: 50, stop_atr: 1.5, alvo_r: 3, max_velas: 48 };
const onda = (base, g, per = 12) => (i) => base * (1 + g * i) * (1 + 0.03 * Math.sin(i / per));

test("com uma moeda só e sem filtro de volume, a varredura faz o mesmo que o backtest normal", () => {
  const A = serie(onda(100, 0.002));
  const v = backtestVarredura({ A }, "cruzamento_medias", P, { filtro_volume: false });
  const b = backtest(A, "cruzamento_medias", P);
  assert.ok(b.operacoes > 5, "série de teste sem operações");
  assert.equal(v.operacoes, b.operacoes);
  assert.equal(v.resultado.toFixed(6), b.resultado.toFixed(6));
});

test("filtro de volume barra sinais com volume abaixo da média", () => {
  const A = serie(onda(100, 0.002), () => 100); // volume sempre igual à média: nunca acima
  const v = backtestVarredura({ A }, "cruzamento_medias", P, { filtro_volume: true });
  assert.equal(v.operacoes, 0);
  assert.equal(v.sem_entrada, v.ciclos);
});

test("nunca abre duas operações ao mesmo tempo", () => {
  const s = { A: serie(onda(100, 0.002), (i) => 100 + (i % 7) * 20), B: serie(onda(50, 0.001, 6), (i) => 100 + (i % 5) * 30) };
  const v = backtestVarredura(s, "cruzamento_medias", P);
  assert.ok(v.operacoes > 5, "série de teste sem operações");
  assert.ok(Object.keys(v.por_par).length === 2, "deveria operar as duas moedas");
  for (let k = 1; k < v.ops.length; k++) assert.ok(v.ops[k].t0 >= v.ops[k - 1].t1, "operações sobrepostas");
});

test("não olha o futuro: mudar velas futuras não muda operações passadas", () => {
  const a = { A: serie(onda(100, 0.002), (i) => 100 + (i % 7) * 20), B: serie(onda(50, 0.001, 6), (i) => 100 + (i % 5) * 30) };
  const b = { A: a.A.map((x, i) => (i >= 600 ? { ...x, c: x.c * 1.5, o: x.o * 1.5, h: x.h * 1.5, l: x.l * 1.5, v: x.v * 9 } : x)), B: a.B };
  const ra = backtestVarredura(a, "cruzamento_medias", P), rb = backtestVarredura(b, "cruzamento_medias", P);
  const ate = (r) => r.ops.filter((o) => o.t1 < 598 * 3600000).map((o) => [o.par, o.t0, o.t1, o.liquido.toFixed(6)]);
  assert.ok(ate(ra).length > 3, "poucas operações antes do corte");
  assert.deepEqual(ate(ra), ate(rb));
});

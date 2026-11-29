import { test } from "node:test";
import assert from "node:assert/strict";
import { backtestRotacao, alinharSeries } from "../supabase/functions/_compartilhado/motor.js";

const serie = (f, n = 600) => Array.from({ length: n }, (_, i) => { const c = f(i); return { t: i * 3600000, o: c, h: c * 1.001, l: c * 0.999, c }; });

test("rotação escolhe a moeda em alta e ignora a que cai", () => {
  const r = backtestRotacao({ SOBE: serie((i) => 100 * 1.001 ** i), CAI: serie((i) => 100 * 0.999 ** i) }, { janela: 24, passo: 24, tendencia: 50, stop_atr: 0 });
  assert.ok(r.ops.length >= 1);
  assert.ok(r.ops.every((o) => o.par === "SOBE"), "comprou a moeda que cai");
  assert.ok(r.resultado > 0);
});

test("rotação fica de fora quando tudo está em queda", () => {
  const r = backtestRotacao({ A: serie((i) => 100 * 0.999 ** i), B: serie((i) => 50 * 0.998 ** i) }, { janela: 24, passo: 24, tendencia: 50 });
  assert.equal(r.operacoes, 0);
  assert.equal(r.resultado, 0);
});

test("rotação não olha o futuro: mudar velas futuras não muda operações passadas", () => {
  const a = { X: serie((i) => 100 + Math.sin(i / 20) * 10 + i * 0.05), Y: serie((i) => 80 + Math.cos(i / 15) * 8 + i * 0.03) };
  const b = { X: a.X.map((v, i) => (i >= 400 ? { ...v, c: v.c * 2, o: v.o * 2, h: v.h * 2, l: v.l * 2 } : v)), Y: a.Y };
  const ra = backtestRotacao(a, { janela: 48, passo: 24, tendencia: 50 }), rb = backtestRotacao(b, { janela: 48, passo: 24, tendencia: 50 });
  const ate = (r) => r.ops.filter((o) => o.t1 < 399 * 3600000).map((o) => [o.par, o.t0, o.t1, o.liquido.toFixed(6)]);
  assert.deepEqual(ate(ra), ate(rb));
});

test("alinhar séries mantém só as datas em comum", () => {
  const s = alinharSeries({ A: serie((i) => 1, 10), B: serie((i) => 1, 10).slice(3) });
  assert.equal(s.A.length, 7); assert.equal(s.B.length, 7); assert.equal(s.A[0].t, s.B[0].t);
});

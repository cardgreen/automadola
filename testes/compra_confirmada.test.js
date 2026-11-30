import { test } from "node:test";
import assert from "node:assert/strict";
import { ESTRATEGIAS, backtestVarredura } from "../supabase/functions/_compartilhado/motor.js";

const H = 3600000;
// monta velas a partir de uma lista de fechamentos; abertura = fechamento anterior
const velas = (closes, vol = () => 100) => closes.map((c, i) => {
  const o = i ? closes[i - 1] : c;
  return { t: i * H, o, h: Math.max(o, c) * 1.001, l: Math.min(o, c) * 0.999, c, v: vol(i) };
});
const sinais = (v, p = {}) => {
  const est = ESTRATEGIAS.compra_confirmada, f = est.preparar(v, { ...est.padrao, ...p }), out = [];
  for (let i = 0; i < v.length; i++) { const s = f(i); if (s) out.push({ i, ...s }); }
  return out;
};

// Situação 1: alta longa, recuo até a média de 20 e retomada.
function altaComContinuacao() {
  const c = [];
  for (let i = 0; i < 300; i++) c.push(100 * 1.002 ** i);            // tendência de alta
  const topo = c[c.length - 1];
  for (let i = 1; i <= 8; i++) c.push(topo * (1 - 0.004 * i));        // recuo
  const fundo = c[c.length - 1];
  for (let i = 1; i <= 6; i++) c.push(fundo * (1 + 0.006 * i));       // retomada confirmada
  return c;
}
// Situação 2: lateral, queda forte (RSI < 30) e recuperação.
function quedaComRecuperacao() {
  const c = [];
  for (let i = 0; i < 260; i++) c.push(100 + Math.sin(i / 9) * 0.6);   // lateral
  const base = c[c.length - 1];
  for (let i = 1; i <= 14; i++) c.push(base * (1 - 0.012 * i));        // queda forte
  const fundo = c[c.length - 1];
  for (let i = 1; i <= 3; i++) c.push(fundo * (1 + 0.002 * i));         // acomoda
  const f2 = c[c.length - 1];
  for (let i = 1; i <= 8; i++) c.push(f2 * (1 + 0.012 * i));           // recuperação
  return c;
}

test("situação 1: alta com continuação confirmada gera compra do tipo continuação", () => {
  const s = sinais(velas(altaComContinuacao()));
  const cont = s.filter((x) => x.setup === "continuacao" && x.i >= 300);
  assert.ok(cont.length >= 1, "não detectou a continuação depois do recuo");
  assert.ok(s.every((x) => x.lado === "compra"));
});

test("situação 2: queda seguida de recuperação confirmada gera compra do tipo recuperação", () => {
  const s = sinais(velas(quedaComRecuperacao()));
  const rec = s.filter((x) => x.setup === "recuperacao");
  assert.ok(rec.length >= 1, "não detectou a recuperação");
  assert.ok(rec[0].i > 274, "comprou antes da queda terminar");
});

test("não compra durante a queda (sem confirmação)", () => {
  const c = quedaComRecuperacao().slice(0, 274);
  const s = sinais(velas(c)).filter((x) => x.i >= 260);
  assert.equal(s.length, 0);
});

test("stop e alvo são definidos antes da entrada (perda e ganho)", () => {
  const v = velas(altaComContinuacao().concat(Array.from({ length: 60 }, (_, i) => altaComContinuacao().at(-1) * (1 + 0.003 * i))));
  const r = backtestVarredura({ X: v }, "compra_confirmada", {}, { filtro_volume: false });
  assert.ok(r.operacoes >= 1);
  for (const o of r.ops) {
    assert.ok(o.stop < o.entrada && o.alvo > o.entrada, "stop/alvo fora do lugar");
    const risco = o.entrada - o.stop;
    assert.ok(Math.abs((o.alvo - o.entrada) / risco - 3) < 1e-9, "alvo deveria ser 3x o risco");
  }
});

test("com mais de uma moeda com sinal, escolhe a de maior nota", () => {
  const c = altaComContinuacao(); const fim = c.at(-1);
  const base = velas(c.concat(Array.from({ length: 60 }, (_, i) => fim * (1 + 0.003 * i))));
  const forte = base.map((x, i) => ({ ...x, v: i >= 300 ? 400 : 100 }));   // mesmo preço, volume muito maior na confirmação
  const r = backtestVarredura({ FRACA: base, FORTE: forte }, "compra_confirmada", {}, { filtro_volume: false });
  assert.ok(r.operacoes >= 1);
  assert.equal(r.ops[0].par, "FORTE");
});

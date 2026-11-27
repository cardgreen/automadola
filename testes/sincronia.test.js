import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

// O robô e o backtest no Supabase precisam usar exatamente o mesmo núcleo do repositório.
test("cópias do motor.js nas funções são idênticas ao original", () => {
  const base = readFileSync("supabase/functions/_compartilhado/motor.js", "utf8");
  for (const f of ["robo", "backtest"]) assert.equal(readFileSync(`supabase/functions/${f}/motor.js`, "utf8"), base, `${f}/motor.js desatualizado`);
});

test("telas não têm depósito ou saque", () => {
  for (const f of ["index.html", "app.js"]) {
    const s = readFileSync(f, "utf8").toLowerCase();
    assert.ok(!/depositar|sacar|movimentar_demo/.test(s), `${f} ainda menciona depósito/saque`);
  }
});

test("telas identificam tudo como simulado", () => {
  const s = readFileSync("index.html", "utf8");
  assert.match(s, /SIMULADOR/);
  assert.match(s, /saldo virtual/i);
});

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { TEXTOS, FAQ, CHAVES } from "../i18n.js";

test("os três idiomas têm exatamente as mesmas chaves de texto", () => {
  const base = Object.keys(TEXTOS.pt).sort();
  for (const l of ["en", "es"]) assert.deepEqual(Object.keys(TEXTOS[l]).sort(), base, `idioma ${l} incompleto`);
});

test("toda chave usada na página existe nas traduções", () => {
  const html = readFileSync("index.html", "utf8");
  const usadas = [...html.matchAll(/data-i18n(?:-ph)?="([^"]+)"/g)].map((m) => m[1]);
  for (const k of usadas) assert.ok(k in TEXTOS.pt, `chave sem tradução: ${k}`);
});

test("assistente: mesmas perguntas nos três idiomas e palavras-chave para todas", () => {
  const ids = FAQ.pt.map((f) => f.id);
  for (const l of ["en", "es"]) assert.deepEqual(FAQ[l].map((f) => f.id), ids);
  for (const id of ids) assert.ok(CHAVES[id]?.length, `sem palavras-chave: ${id}`);
});

test("nenhum texto promete rendimento ou oferece depósito/saque", () => {
  const tudo = JSON.stringify(TEXTOS) + JSON.stringify(FAQ) + readFileSync("index.html", "utf8");
  assert.ok(!/% ao m[eê]s|per month|al mes|garantid[oa] de|guaranteed return of/i.test(tudo.replace(/Não há rendimento garantido|There is no guaranteed return|No hay rendimiento garantizado/g, "")), "texto com promessa de rendimento");
  assert.ok(!/depositar|deposite|sacar agora|withdraw now/i.test(readFileSync("index.html", "utf8")), "botão de depósito/saque na página");
});

test("ambiente identificado como demonstrativo em todos os idiomas", () => {
  assert.match(TEXTOS.pt.demo_faixa, /DEMONSTRATIVO/);
  assert.match(TEXTOS.en.demo_faixa, /DEMO/);
  assert.match(TEXTOS.es.demo_faixa, /DEMOSTRATIVO/);
});

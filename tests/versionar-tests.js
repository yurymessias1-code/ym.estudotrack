const assert = require("assert");
const v = require("../tools/versionar.js");

let passed = 0;
function test(name, fn) {
  try {
    fn();
    passed += 1;
  } catch (error) {
    console.error(`FALHOU: ${name}`);
    throw error;
  }
}

const html = [
  '<link rel="stylesheet" href="styles.css?v=1" />',
  '<link rel="manifest" href="manifest.json" />',
  '<script src="https://cdn.example.com/lib.js"></script>',
  '<script src="app.js?v=2"></script>',
  '<script src="//cdn.example.com/x.js"></script>',
  "<script>inline()</script>",
].join("\n");

test("lista só scripts e estilos locais", () => {
  assert.deepStrictEqual(v.listarReferencias(html).map((r) => r.file), ["styles.css", "app.js"]);
});

test("aplicar troca todas as versões locais e não mexe em links externos nem em outros arquivos", () => {
  const novo = v.aplicar(html, "9");
  assert(novo.includes('href="styles.css?v=9"') && novo.includes('src="app.js?v=9"'));
  assert(novo.includes('src="https://cdn.example.com/lib.js"') && novo.includes('src="//cdn.example.com/x.js"'));
  assert(novo.includes('href="manifest.json"'));
  assert.strictEqual(v.aplicar(novo, "9"), novo, "rodar duas vezes dá o mesmo resultado");
});

test("aplicar acrescenta ?v= onde faltava", () => {
  assert(v.aplicar('<script src="sem-versao.js"></script>', "3").includes('sem-versao.js?v=3'));
});

test("novaVersao: data + rótulo sem acento, ou hora quando não há rótulo", () => {
  const dia = new Date(2026, 11, 7, 15, 30);
  assert.strictEqual(v.novaVersao("Excluir revisão!", dia), "20261207-excluir-revisao");
  assert.strictEqual(v.novaVersao("", dia), "20261207-1530");
});

test("verificar acusa versões diferentes e arquivo sem ?v=", () => {
  const problemas = v.verificar(html);
  assert(problemas.some((p) => p.includes("2 versões diferentes")), "versões diferentes");
  assert(v.verificar('<script src="app.js"></script>').some((p) => p.includes("sem ?v=")));
});

test("o index.html do projeto está com uma versão só", () => {
  assert.deepStrictEqual(v.verificar(), []);
});

console.log(`versionar-tests: ${passed} testes passaram.`);

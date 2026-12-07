#!/usr/bin/env node
/*
 * Mantém uma única versão (?v=...) em todos os scripts e estilos locais do index.html.
 * O navegador só baixa de novo um arquivo quando o ?v= muda; antes, cada <script> tinha a sua versão escrita
 * à mão e era fácil esquecer de trocar uma.
 *
 *   npm run versao                      -> nova versão com data e hora (ex.: 20261207-1530)
 *   npm run versao -- excluir-revisao   -> data de hoje + rótulo (ex.: 20261207-excluir-revisao)
 *   npm run versao:verificar            -> só confere (usado nos testes); falha se houver versões diferentes
 */
const fs = require("fs");
const path = require("path");

const root = path.resolve(__dirname, "..");
const htmlPath = path.join(root, "index.html");

// Só arquivos .js e .css do próprio site (ignora endereços http, // e data:).
const REF = /(<(?:script|link)\b[^>]*?\b(?:src|href)=")([^"?#]+\.(?:js|css))(\?v=[^"]*)?(")/g;

function isLocal(file) {
  return !/^(?:[a-z][a-z0-9+.-]*:|\/\/)/i.test(file);
}

function listarReferencias(html) {
  const refs = [];
  html.replace(REF, (all, antes, file, query) => {
    if (isLocal(file)) refs.push({ file, version: query ? query.slice(3) : "" });
    return all;
  });
  return refs;
}

/** Devolve a lista de problemas (vazia = tudo certo). */
function verificar(html = fs.readFileSync(htmlPath, "utf8")) {
  const problemas = [];
  const refs = listarReferencias(html);
  if (!refs.length) problemas.push("Nenhum script ou estilo local encontrado no index.html.");
  refs.forEach((ref) => {
    if (!fs.existsSync(path.join(root, ref.file))) problemas.push(`${ref.file}: arquivo citado no index.html não existe.`);
    if (!ref.version) problemas.push(`${ref.file}: sem ?v= (o navegador pode ficar com a versão antiga).`);
  });
  const versoes = [...new Set(refs.map((ref) => ref.version).filter(Boolean))];
  if (versoes.length > 1) {
    problemas.push(`Há ${versoes.length} versões diferentes no index.html (${versoes.join(", ")}). Rode: npm run versao`);
  }
  return problemas;
}

function novaVersao(rotulo, agora = new Date()) {
  const pad = (n) => String(n).padStart(2, "0");
  const dia = `${agora.getFullYear()}${pad(agora.getMonth() + 1)}${pad(agora.getDate())}`;
  const limpo = String(rotulo || "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
  return `${dia}-${limpo || pad(agora.getHours()) + pad(agora.getMinutes())}`;
}

function aplicar(html, versao) {
  return html.replace(REF, (all, antes, file, query, fim) => (isLocal(file) ? `${antes}${file}?v=${versao}${fim}` : all));
}

module.exports = { verificar, aplicar, novaVersao, listarReferencias };

if (require.main === module) {
  const args = process.argv.slice(2);
  if (args.includes("--verificar")) {
    const problemas = verificar();
    if (problemas.length) {
      problemas.forEach((p) => console.error(`- ${p}`));
      process.exit(1);
    }
    console.log("Versões do index.html consistentes.");
  } else {
    const versao = novaVersao(args.filter((a) => !a.startsWith("--")).join(" "));
    const html = fs.readFileSync(htmlPath, "utf8");
    fs.writeFileSync(htmlPath, aplicar(html, versao));
    console.log(`index.html atualizado para a versão ${versao} (${listarReferencias(html).length} arquivos).`);
  }
}

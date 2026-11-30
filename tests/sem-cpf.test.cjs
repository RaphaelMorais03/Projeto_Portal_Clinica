// [v11.2] o repositório é público: nenhum CPF pode voltar para o código
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');

const FICTICIOS = new Set(['12345678909', '11144477735']);
const valido = d => d.length === 11 && !/^(\d)\1{10}$/.test(d) && [9, 10].every(n => {
  let s = 0; for (let i = 0; i < n; i++) s += +d[i] * (n + 1 - i);
  return (s * 10) % 11 % 10 === +d[n];
});
function arquivos(dir) {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap(e => {
    if (e.name.startsWith('.') || e.name === 'node_modules') return [];
    const p = path.join(dir, e.name);
    return e.isDirectory() ? arquivos(p) : (/\.(html|js|cjs|mjs|json|css|md|txt|csv)$/i.test(e.name) ? [p] : []);
  });
}

test('nenhum CPF válido no repositório', () => {
  const raiz = path.join(__dirname, '..'), achados = [];
  arquivos(raiz).forEach(f => fs.readFileSync(f, 'utf8').split('\n').forEach((linha, i) => {
    (linha.match(/(?<![\d.\/])(\d{3}\.\d{3}\.\d{3}-\d{2}|\d{11})(?![\d\/])/g) || []).forEach(x => {
      const d = x.replace(/\D/g, '');
      // celular sem máscara (DDD + 9) pode passar no cálculo por acaso
      if (valido(d) && !FICTICIOS.has(d) && !(x === d && /^\d{2}9/.test(d))) achados.push(path.relative(raiz, f) + ':' + (i + 1));
    });
  }));
  assert.deepStrictEqual(achados, [], 'CPF encontrado em: ' + achados.join(', '));
});

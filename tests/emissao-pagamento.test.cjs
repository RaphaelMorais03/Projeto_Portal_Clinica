// [v1.7] Emissão de notas: forma de pagamento no lote. Dinheiro começa fora.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const HTML = fs.readFileSync(path.join(__dirname, '..', 'pages', 'emissao-notas.html'), 'utf8');
const SCRIPTS = [...HTML.matchAll(/<script>\n([\s\S]*?)<\/script>/g)].map(m => m[1]);

/* CPF fictício calculado na hora (o repositório não pode conter CPF) */
function cpf(n) {
  const d = String(100000000 + n * 7).slice(-9).split('').map(Number);
  for (let t = 9; t < 11; t++) { let s = 0; for (let i = 0; i < t; i++) s += d[i] * (t + 1 - i); d.push((s * 10) % 11 % 10); }
  return d.join('');
}
const CAB = ['DATA DO ATENDIMENTO', 'PACIENTE', 'CPF', 'E-MAIL', 'VALOR', 'N° DO CELULAR', 'CEP', 'N° CASA', 'PAGAMENTO', 'OPERADOR', 'N° NOTA FISCAL'];
function linha(n, o = {}) {
  return [o.data ?? '', o.nome ?? 'Paciente Teste ' + n, o.cpf ?? cpf(n), '', o.valor ?? '40,00', '11999990000', '02939-000', '10', 'pix', o.op ?? 'fernanda', o.nf ?? ''];
}
const csv = rows => rows.map(r => r.map(c => '"' + String(c).replace(/"/g, '""') + '"').join(',')).join('\n');

function montar(abas) {
  const els = {}, arquivos = [], toasts = [], pedidos = [];
  function el() {
    const cls = new Set(), filhos = {};
    return { value: '', textContent: '', innerHTML: '', className: '', style: {}, disabled: false, checked: true,
      classList: { add: c => cls.add(c), remove: c => cls.delete(c), contains: c => cls.has(c), toggle: (c, v) => (v ? cls.add(c) : cls.delete(c)) },
      querySelector: s => (filhos[s] = filhos[s] || el()), setAttribute() {}, addEventListener() {} };
  }
  const document = { getElementById: id => (els[id] = els[id] || el()), querySelectorAll: () => [], addEventListener() {} };
  const resposta = (texto, ok = true) => ({ ok, status: ok ? 200 : 500, text: async () => texto, json: async () => JSON.parse(texto) });
  const fetch = async url => {
    pedidos.push(url);
    if (/pubhtml/.test(url)) return resposta(abas.map((a, i) => `items.push({name: "${a.nome.replace(/\//g, '\\/')}", pageUrl: "x?gid=${i + 1}"});`).join('\n'));
    if (/output=csv/.test(url)) { const a = abas[+url.match(/gid=(\d+)/)[1] - 1]; return a.falha ? resposta('', false) : resposta(csv(a.linhas)); }
    return resposta(JSON.stringify({ street: 'Rua Teste', neighborhood: 'Bairro Teste', city: 'São Paulo', state: 'SP' }));
  };
  const XLSX = { utils: { book_new: () => ({ abas: {} }), aoa_to_sheet: aoa => aoa, book_append_sheet: (wb, ws, n) => { wb.abas[n] = ws; } },
    writeFile: (wb, nome) => arquivos.push({ nome, linhas: JSON.parse(JSON.stringify(wb.abas['Modelo Importação'])), wb }) };
  const ctx = { document, fetch, XLSX, console, AbortController, setTimeout, clearTimeout, confirm: () => true,
    localStorage: { getItem: () => null, setItem() {} }, toast: (t, tipo) => toasts.push({ t, tipo }) };
  ctx.window = ctx; vm.createContext(ctx);
  SCRIPTS.forEach(s => vm.runInContext(s, ctx));
  return { NFE: ctx.NFE, $: document.getElementById, arquivos, toasts, pedidos };
}
async function puxar(amb, de, ate) {
  amb.$('perDe').value = de; amb.$('perAte').value = ate;
  await amb.NFE.buscarPeriodo();
  return amb.NFE._t.S;
}
const nomes = S => Array.from(S.rows, r => r.v['Paciente']);
const datas = S => Array.from(S.rows, r => r.v['Data de Consulta']);
const avisos = amb => amb.$('eMsg').textContent + ' ' + amb.$('avisosList').innerHTML + ' ' + amb.$('perList').innerHTML;

const comPag = (n, p) => { const l = linha(n); l[8] = p; return l; };

test('classifica a forma de pagamento; qualquer parte em dinheiro é Dinheiro', () => {
  const f = montar([]).NFE._t.formaPag;
  assert.equal(f('DINHEIRO'), 'Dinheiro');
  assert.equal(f('Pix + Dinheiro'), 'Dinheiro');
  assert.equal(f('em espécie'), 'Dinheiro');
  assert.equal(f('pix'), 'PIX');
  assert.equal(f('Cartão de Débito'), 'Débito');
  assert.equal(f('CRÉDITO 2x'), 'Crédito');
  assert.equal(f('débito + pix'), 'Misto');
  assert.equal(f(''), 'Sem forma informada');
});

test('dinheiro e sem forma ficam fora do .xlsx até serem marcados', async () => {
  const amb = montar([{ nome: '03/11/2026', linhas: [CAB, comPag(1, 'pix'), comPag(2, 'dinheiro'), comPag(3, '')] }]);
  await puxar(amb, '2026-11-03', '2026-11-03');
  amb.NFE.baixar('Consulta');
  assert.deepEqual(amb.arquivos[0].linhas.slice(1).map(l => l[1]), ['Paciente Teste 1']);
  amb.NFE.marcarPag(0, true);
  amb.NFE.baixar('Consulta');
  assert.deepEqual(amb.arquivos[1].linhas.slice(1).map(l => l[1]), ['Paciente Teste 1', 'Paciente Teste 2']);
});

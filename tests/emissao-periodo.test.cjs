// [v1.6] Emissão de notas: puxar mês/período só com as linhas sem NOTA FISCAL.
// Roda os scripts reais da página num contexto isolado, com planilha, CEP e XLSX simulados.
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

test('traz só as linhas com NOTA FISCAL em branco, de todas as abas do período', async () => {
  const amb = montar([
    { nome: '31/10/2026', linhas: [CAB, linha(1)] },
    { nome: '03/11/2026', linhas: [CAB, linha(2), linha(3, { nf: '123456' }), linha(4, { nf: 'CANCELADA' }), linha(5, { nf: '   ' })] },
    { nome: '02 11 2026', linhas: [CAB, linha(6)] },
    { nome: '01/12/2026', linhas: [CAB, linha(7)] },
  ]);
  const S = await puxar(amb, '2026-11-01', '2026-11-30');
  assert.deepEqual(nomes(S), ['Paciente Teste 6', 'Paciente Teste 2', 'Paciente Teste 5']);
  assert.match(amb.$('prontoS').textContent, /2 linha\(s\) já com nota/);
  assert.equal(amb.pedidos.filter(u => /output=csv/.test(u)).length, 2);
});

test('cada linha leva a própria data; sem data, leva a data da aba', async () => {
  const amb = montar([{ nome: '05/11/2026', linhas: [CAB, linha(1, { data: '03/11/2026' }), linha(2)] }]);
  const S = await puxar(amb, '2026-11-01', '2026-11-30');
  assert.deepEqual(datas(S), ['03/11/2026', '05/11/2026']);
});

test('reconhece as variações do cabeçalho; preenchida em qualquer coluna de nota fica de fora', async () => {
  const base = CAB.slice(0, 10);
  const amb = montar([
    { nome: '01/10/2026', linhas: [[...base, 'Nº NF'], linha(1, { nf: '1' }), linha(2)] },
    { nome: '02/10/2026', linhas: [[...base, 'NOTA FISCAL'], linha(3, { nf: '2' }), linha(4)] },
    { nome: '03/10/2026', linhas: [[...base, 'Nº NF', 'N° NOTA FISCAL'], [...linha(5), ''], [...linha(6), '999'], [...linha(7, { nf: '888' }), '']] },
  ]);
  const S = await puxar(amb, '2026-10-01', '2026-10-03');
  assert.deepEqual(nomes(S), ['Paciente Teste 2', 'Paciente Teste 4', 'Paciente Teste 5']);
});

test('aba sem a coluna NOTA FISCAL não entra e é avisada', async () => {
  const amb = montar([
    { nome: '01/11/2026', linhas: [CAB.slice(0, 10), linha(1).slice(0, 10)] },
    { nome: '02/11/2026', linhas: [CAB, linha(2)] },
  ]);
  const S = await puxar(amb, '2026-11-01', '2026-11-30');
  assert.deepEqual(nomes(S), ['Paciente Teste 2']);
  assert.match(amb.$('eMsg').textContent, /sem a coluna NOTA FISCAL.*01\/11\/2026/);
});

test('aba que falha, aba repetida e aba com nome fora do padrão não entram e são avisadas', async () => {
  const amb = montar([
    { nome: '01/11/2026', falha: true, linhas: [] },
    { nome: '02/11/2026', linhas: [CAB, linha(2)] },
    { nome: '02 11 2026', linhas: [CAB, linha(3)] },
    { nome: '03/11', linhas: [CAB, linha(4)] },
    { nome: '04/11/2026', linhas: [CAB, linha(5)] },
  ]);
  const S = await puxar(amb, '2026-11-01', '2026-11-30');
  assert.deepEqual(nomes(S), ['Paciente Teste 5']);
  const m = amb.$('eMsg').textContent;
  assert.match(m, /não consegui ler.*01\/11\/2026/i);
  assert.match(m, /mais de uma aba.*02\/11\/2026/i);
  assert.match(m, /fora do padrão.*03\/11/i);
});

test('avisa o dia em que nenhuma linha tem número de nota', async () => {
  const amb = montar([
    { nome: '01/11/2026', linhas: [CAB, linha(1)] },
    { nome: '02/11/2026', linhas: [CAB, linha(2, { nf: '55' }), linha(3)] },
  ]);
  await puxar(amb, '2026-11-01', '2026-11-30');
  assert.match(amb.$('eMsg').textContent, /nenhum número de nota[^.]*: 01\/11\/2026\./i);
});

test('avisa linha em branco igual a uma que já tem nota (mesmo CPF, valor e data)', async () => {
  const amb = montar([
    { nome: '01/11/2026', linhas: [CAB, linha(1, { nf: '77' })] },
    { nome: '02/11/2026', linhas: [CAB, linha(1, { data: '01/11/2026' }), linha(2, { nf: '78' })] },
  ]);
  await puxar(amb, '2026-11-01', '2026-11-30');
  assert.match(avisos(amb), /Paciente Teste 1: .*já tem nota/);
});

test('divide em arquivos de até 500 linhas por categoria, com o período no nome', async () => {
  const muitas = Array.from({ length: 501 }, (_, i) => linha(i + 1));
  const amb = montar([
    { nome: '01/11/2026', linhas: [CAB, ...muitas.slice(0, 300)] },
    { nome: '02/11/2026', linhas: [CAB, ...muitas.slice(300), linha(900, { op: 'bruna' })] },
  ]);
  await puxar(amb, '2026-11-01', '2026-11-30');
  amb.NFE.baixar('Consulta'); amb.NFE.baixar('Exame');
  assert.deepEqual(amb.arquivos.map(a => [a.nome, a.linhas.length - 1]), [
    ['consultas_01_11_2026_a_30_11_2026_parte1.xlsx', 500],
    ['consultas_01_11_2026_a_30_11_2026_parte2.xlsx', 1],
    ['exames_01_11_2026_a_30_11_2026.xlsx', 1],
  ]);
  assert.equal(amb.arquivos[1].linhas[1][0], '02/11/2026');
});

test('datas invertidas são trocadas; sem data ou intervalo grande demais não lê nada', async () => {
  const amb = montar([{ nome: '02/11/2026', linhas: [CAB, linha(1)] }]);
  await puxar(amb, '', '2026-11-30');
  await puxar(amb, '2006-11-01', '2026-11-30');
  assert.equal(amb.pedidos.length, 0);
  assert.equal(amb.toasts.filter(t => t.tipo === 'error').length, 2);
  const S = await puxar(amb, '2026-11-30', '2026-11-01');
  assert.equal(S.rows.length, 1);
});

test('escolher o mês preenche o primeiro e o último dia', () => {
  const amb = montar([]);
  amb.$('perMes').value = '2028-02'; amb.NFE.mesPeriodo();
  assert.deepEqual([amb.$('perDe').value, amb.$('perAte').value], ['2028-02-01', '2028-02-29']);
});

test('período sem nenhuma linha em branco volta à tela inicial com o motivo', async () => {
  const amb = montar([{ nome: '02/11/2026', linhas: [CAB, linha(1, { nf: '10' })] }]);
  const S = await puxar(amb, '2026-11-01', '2026-11-30');
  assert.equal(S.rows.length, 0);
  assert.ok(amb.$('e-vazio').classList.contains('on'));
  assert.match(amb.$('eMsg').textContent, /Nenhuma linha em branco/);
});

test('depois do período, o retorno relê a aba do dia escolhido', async () => {
  const amb = montar([{ nome: '02/11/2026', linhas: [CAB, linha(1)] }]);
  amb.$('dia').value = '2026-11-02';
  await amb.NFE.preparar();
  const S = await puxar(amb, '2026-11-01', '2026-11-30');
  assert.equal(S.sheetRows, null);
});

test('o lote de um dia continua igual e sem sobra do período', async () => {
  const amb = montar([{ nome: '02/11/2026', linhas: [CAB, linha(1, { nf: '10' }), linha(2)] }]);
  await puxar(amb, '2026-11-01', '2026-11-30');
  amb.$('dia').value = '2026-11-02';
  await amb.NFE.preparar();
  const S = amb.NFE._t.S;
  assert.deepEqual(nomes(S), ['Paciente Teste 1', 'Paciente Teste 2']);   // o fluxo do dia não filtra
  assert.equal(S.periodo, null);
  assert.equal(amb.$('perBox').style.display, 'none');
  assert.doesNotMatch(amb.$('prontoS').textContent, /já com nota/);
  amb.NFE.baixar('Consulta');
  assert.equal(amb.arquivos[0].nome, 'consultas_02_11_2026.xlsx');
});

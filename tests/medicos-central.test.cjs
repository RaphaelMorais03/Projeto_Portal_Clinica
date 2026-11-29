// [v10.5] Regras do cadastro único de médicos. Dados 100% inventados.
const assert = require('node:assert/strict');
const test = require('node:test');
const M = require('../js/medicos-central.js');

// CPF fictício com dígitos verificadores válidos
function cpf(n) {
  let c = String(100000000 + n);
  for (let t = 9; t < 11; t++) { let s = 0; for (let i = 0; i < t; i++) s += +c[i] * (t + 1 - i); c += String(((s * 10) % 11) % 10); }
  return c;
}
const ctx = { uid: 'uid-teste', quem: 'Pessoa Teste', agora: 1000 };
const id = n => '-' + String(n).padStart(19, 'a');
const gerador = () => { let n = 500; return () => id(n++); };
const ficha = (nome, extra) => Object.assign({ nomeCompleto: nome, nomeExibicao: nome, categoria: 'medico', ativo: true, criadoEm: 1, criadoPor: 'x', criadoPorUid: 'u0', atualizadoEm: 1, atualizadoPor: 'x', atualizadoPorUid: 'u0' }, extra);
const fin = (doc, extra) => Object.assign({ documento: doc, atualizadoEm: 1, atualizadoPorUid: 'u0' }, extra);
const item = (nome, n, extra) => Object.assign({ nome, documento: cpf(n), regime: 'pj-presumido', id: cpf(n) }, extra);

function aplicar(base, up) {
  const d = JSON.parse(JSON.stringify(base));
  const caminhos = Object.keys(up);
  caminhos.forEach(a => caminhos.forEach(b => assert.ok(a === b || !b.startsWith(a + '/'), 'caminhos sobrepostos no mesmo update: ' + a + ' e ' + b)));
  caminhos.forEach(p => {
    const partes = p.split('/'); if (partes[0] === 'pessoas_financeiro') partes[0] = 'financeiro';
    if (partes[0] === 'crono') partes.splice(0, 2, 'crono');
    let o = d; partes.slice(0, -1).forEach(k => { o = o[k] = o[k] || {}; });
    if (up[p] === null) delete o[partes.at(-1)]; else o[partes.at(-1)] = up[p];
  });
  return d;
}
// espelho das Rules de pessoas e pessoas_financeiro publicadas
function conferirRules(d, tocados) {
  const semCpf = v => !/[0-9]{3}[.]?[0-9]{3}[.]?[0-9]{3}/.test(v);
  tocados.forEach(p => {
    const [raiz, pid] = p.split('/');
    if (raiz === 'pessoas') {
      const o = d.pessoas[pid];
      ['nomeCompleto', 'categoria', 'ativo', 'atualizadoEm', 'atualizadoPorUid'].forEach(k => assert.ok(k in o, p + ' sem ' + k));
      assert.match(pid, /^-[A-Za-z0-9_-]{19}$/);
      assert.ok(o.nomeCompleto.length >= 3 && o.nomeCompleto.length <= 120 && semCpf(o.nomeCompleto));
      assert.ok(o.atualizadoPor.length <= 120);
      if (p.endsWith('/atualizadoPorUid') || p.split('/').length === 2) assert.equal(o.atualizadoPorUid, ctx.uid);
      Object.keys(o).forEach(k => assert.ok(['nomeCompleto', 'nomeExibicao', 'categoria', 'ativo', 'especialidade', 'crm', 'uf', 'tipoAtendimento', 'criadoEm', 'criadoPor', 'criadoPorUid', 'atualizadoEm', 'atualizadoPor', 'atualizadoPorUid', 'legado'].includes(k), 'campo não permitido ' + k));
    }
    if (raiz === 'pessoas_financeiro') {
      const f = d.financeiro[pid];
      assert.ok('atualizadoEm' in f && f.atualizadoPorUid === ctx.uid, p);
      if (f.documento) assert.match(f.documento, /^[0-9]{11}$/);
      Object.values(f.cpfsLegados || {}).forEach(c => assert.match(c, /^[0-9]{11}$/));
      Object.keys(f).forEach(k => assert.ok(['documento', 'cpfsLegados', 'chavePix', 'regime', 'email', 'atualizadoEm', 'atualizadoPor', 'atualizadoPorUid'].includes(k), 'campo não permitido ' + k));
    }
  });
}

test('admin com CPF soma à lista fixa em vez de substituir', () => {
  const r = M.baseLegada([item('Ana Alfa', 1), item('Bruno Beta', 2)], [item('Bruno Beta Novo', 2), item('Carla Gama', 3)]);
  assert.deepEqual(r.map(p => p.nome).sort(), ['Ana Alfa', 'Bruno Beta Novo', 'Carla Gama']);
});

test('sem leitura da central a lista fica exatamente igual', () => {
  const l = [item('Ana Alfa', 1)];
  assert.equal(M.juntar(l, null, {}, []), l);
  assert.equal(M.juntar(l, {}, null, []), l);
});

test('a central nunca esconde ninguém e a lista de hoje manda no PIX e no tipo de pagamento', () => {
  const P = { [id(1)]: ficha('Ana Alfa Central', { ativo: false }) };
  const F = { [id(1)]: fin(cpf(1), { regime: 'funcionario', chavePix: 'pix-central' }) };
  const [r] = M.juntar([item('Ana Alfa', 1, { chavePix: 'pix-lista' })], P, F, []);
  assert.equal(r.pessoaId, id(1));
  assert.equal(r.chavePix, 'pix-lista');
  assert.equal(r.regime, 'pj-presumido');
  assert.equal(r.nome, 'Ana Alfa Central');
});

test('quem só existe na central aparece; excluído, inativo ou sem CPF não', () => {
  const P = { [id(1)]: ficha('So Central'), [id(2)]: ficha('Excluido Central'), [id(3)]: ficha('Inativo Central', { ativo: false }), [id(4)]: ficha('Sem Documento') };
  const F = { [id(1)]: fin(cpf(1), { regime: 'funcionario' }), [id(2)]: fin(cpf(2)), [id(3)]: fin(cpf(3)) };
  const r = M.juntar([], P, F, [cpf(2)]);
  assert.deepEqual(r.map(p => p.nome), ['So Central']);
  assert.equal(r[0].regime, 'funcionario');
  assert.equal(r[0].id, cpf(1));
});

test('CPF antigo ou ficha mesclada não duplica a pessoa', () => {
  const P = { [id(1)]: ficha('Ana Alfa'), [id(2)]: ficha('Ana Alfa', { ativo: false, atualizadoPor: 'Mesclada em Ana Alfa (' + id(1) + ') por x' }) };
  const F = { [id(1)]: fin(cpf(1), { cpfsLegados: [cpf(9)] }), [id(2)]: fin(cpf(8)) };
  const r = M.juntar([item('Ana Alfa', 9), item('Ana Antiga', 8)], P, F, []);
  assert.equal(r.length, 2);
  assert.ok(r.every(p => p.pessoaId === id(1)));
});

test('busca por nome: igual, abreviado e diferente', () => {
  const P = { [id(1)]: ficha('Maria Aparecida Ferreira da Silva'), [id(2)]: ficha('Joana Delta'), [id(3)]: ficha('Joana Delta', { ativo: false }) };
  assert.deepEqual(M.buscarPorNome(P, 'Dra. Joana Delta').iguais, [id(2)]);
  assert.deepEqual(M.buscarPorNome(P, 'Maria Aparecida').parecidos, [id(1)]);
  assert.deepEqual(M.buscarPorNome(P, 'Joana Epsilon'), { iguais: [], parecidos: [] });
});

test('gravar do Fechamento: cria só quando não existe', () => {
  const novo = M.planoGravar({ nome: 'Nova Pessoa', doc: cpf(5), regime: 'funcionario', pix: 'k' }, {}, {}, ctx, gerador());
  assert.equal(novo.novo, true);
  conferirRules(aplicar({ pessoas: {}, financeiro: {} }, novo.up), Object.keys(novo.up));

  const P = { [id(1)]: ficha('Ana Alfa') }, F = { [id(1)]: fin(cpf(1)) };
  const mesmo = M.planoGravar({ nome: 'Ana Alfa', doc: cpf(1), regime: 'funcionario' }, P, F, ctx, gerador());
  assert.equal(mesmo.pid, id(1)); assert.equal(mesmo.novo, false);
  assert.ok(!('pessoas/' + id(1) + '/nomeCompleto' in mesmo.up));
});

test('gravar do Fechamento: liga à ficha de agenda sem CPF com o mesmo nome', () => {
  const P = { [id(1)]: ficha('Dr. Andre Teste') };
  const r = M.planoGravar({ nome: 'Dr. Andre Teste', doc: cpf(7), regime: 'pj-presumido', docAntigo: '123456789', edicao: true }, P, {}, ctx, gerador());
  assert.equal(r.pid, id(1)); assert.equal(r.novo, false);
  const d = aplicar({ pessoas: P, financeiro: {} }, r.up);
  assert.equal(d.financeiro[id(1)].documento, cpf(7));
  assert.equal(d.financeiro[id(1)].cpfsLegados, undefined);
  conferirRules(d, Object.keys(r.up));
});

test('gravar do Fechamento: troca de CPF guarda o anterior; PIX apagado sai', () => {
  const P = { [id(1)]: ficha('Ana Alfa') }, F = { [id(1)]: fin(cpf(1), { chavePix: 'velha' }) };
  const r = M.planoGravar({ nome: 'Ana Alfa', doc: cpf(2), regime: 'pj-presumido', pix: '', docAntigo: cpf(1), pessoaId: id(1), edicao: true }, P, F, ctx, gerador());
  const d = aplicar({ pessoas: P, financeiro: F }, r.up);
  assert.deepEqual(d.financeiro[id(1)].cpfsLegados, [cpf(1)]);
  assert.equal(d.financeiro[id(1)].chavePix, undefined);
});

test('gravar recusa CPF incompleto', () => {
  assert.ok(M.planoGravar({ nome: 'Ana Alfa', doc: '123', regime: 'x' }, {}, {}, ctx, gerador()).aviso);
});

test('unificação: une repetidas, importa a lista, não apaga e pode rodar de novo', () => {
  const base = {
    pessoas: {
      [id(1)]: ficha('Larissa Teste', { criadoEm: 1 }),
      [id(2)]: ficha('Larissa Teste', { criadoEm: 2, especialidade: 'Otorrino', legado: { cronoMedicoId: 'med_a' } }),
      [id(3)]: ficha('Carla Gama'),
      [id(4)]: ficha('Vini Rodrigo (HOLTER)', { legado: { cronoMedicoId: 'med_h' } }),
    },
    financeiro: { [id(1)]: fin(cpf(1), { chavePix: 'p1' }), [id(3)]: fin(cpf(3), { regime: 'funcionario' }) },
    crono: { med_a: { nome: 'Larissa', pessoaId: id(2) }, med_h: { nome: 'Vini', pessoaId: id(4) } },
  };
  const lista = [
    item('Larissa Teste', 1), item('Carla Gama', 3), item('Pedro Novo', 10, { chavePix: 'p10', regime: 'funcionario' }),
    item('Teste Ergometrico', 11), { nome: 'Cpf Errado', documento: '1234567890' }, item('Vini Rodrigo Silva', 12),
  ];
  const fontes = Object.assign({ lista }, base);
  const r = M.planoUnificacao(fontes, ctx, gerador());
  assert.equal(r.mesclas.length, 1);
  assert.deepEqual(r.criar.map(x => x.nome).sort(), ['Pedro Novo', 'Vini Rodrigo Silva']);
  const motivos = r.pendentes.map(x => x.nome + ': ' + x.motivo).join('\n');
  assert.match(motivos, /Teste Ergometrico: lançamento de exame/);
  assert.match(motivos, /Cpf Errado: CPF inválido/);
  assert.ok(r.conferir.some(x => x.nome === 'Carla Gama' && /tipo de pagamento/.test(x.motivo)));
  assert.ok(r.conferir.some(x => x.nome === 'Vini Rodrigo Silva' && /HOLTER/.test(x.motivo)));
  assert.ok(Object.values(r.up).every(v => v !== null), 'nada é apagado');
  assert.ok(!Object.keys(r.up).some(k => /^(admin|fechamento)\//.test(k)), 'listas antigas e histórico intocados');

  const d = aplicar(base, r.up);
  assert.equal(d.pessoas[id(2)].ativo, false);
  assert.equal(d.crono.med_a.pessoaId, id(1));
  assert.equal(d.pessoas[id(1)].legado.cronoMedicoId, 'med_a');
  assert.equal(d.pessoas[id(1)].especialidade, 'Otorrino');
  assert.equal(d.financeiro[id(3)].regime, 'funcionario', 'divergência não é sobrescrita');
  assert.equal(M.destino(d.pessoas, id(2)), id(1));
  conferirRules(d, Object.keys(r.up).filter(k => !k.startsWith('crono/')));

  const de_novo = M.planoUnificacao(Object.assign({ lista }, d), ctx, gerador());
  assert.deepEqual(de_novo.up, {});
});

test('unificação não une fichas de mesmo nome com CPFs diferentes', () => {
  const r = M.planoUnificacao({ pessoas: { [id(1)]: ficha('Homonimo Teste'), [id(2)]: ficha('Homonimo Teste') }, financeiro: { [id(1)]: fin(cpf(1)), [id(2)]: fin(cpf(2)) }, crono: {}, lista: [] }, ctx, gerador());
  assert.deepEqual(r.up, {});
  assert.match(r.pendentes[0].motivo, /CPFs diferentes/);
});

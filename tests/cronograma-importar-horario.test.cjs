// [v3.5] horário da grade na importação de planilha (cronograma.html) — dados fictícios
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { resolve } = require('node:path');
const test = require('node:test');
const { runInNewContext } = require('node:vm');

const html = readFileSync(resolve(__dirname, '../pages/cronograma.html'), 'utf8');
function fn(nome) {
  const ini = html.indexOf('function ' + nome + '(');
  assert.ok(ini > 0, nome + ' não encontrada');
  const m = /\n    \}\n/.exec(html.slice(ini)); // fecha com 4 espaços de recuo
  const um = html.slice(ini).split('\n')[0];
  if (um.trim().endsWith('}') && um.indexOf('{') > 0 && !um.trim().endsWith('{')) return um;
  return html.slice(ini, ini + m.index + 6);
}
const ctx = {};
const codigo = ['grdMin', 'grdArr', 'grdOrdenarRegras', 'grdPeriodos', 'grdHorarioDe'].map(fn).join('\n') +
  '\nfunction dataDe(s){var p=s.split("-");return new Date(+p[0],+p[1]-1,+p[2],12);}\nthis.api={grdHorarioDe:grdHorarioDe,S:S};';
const S = { grades: {} };
runInNewContext('var S=arguments;' .replace('arguments', 'this.S') + codigo, Object.assign(ctx, { S }));
const { grdHorarioDe } = ctx.api;

S.grades = {
  g1: { medicoId: 'm1', ativo: true, situacao: 'ativa', regras: { r1: { diaSemana: 2, frequencia: 'quinzenal', dataBase: '', blocos: { b1: { ini: '07:00', fim: '12:00' }, b2: { ini: '13:00', fim: '17:30' } } } } },
  g2: { medicoId: 'm2', ativo: true, situacao: 'ativa', regras: { r1: { diaSemana: 6, frequencia: 'semanal', blocos: [{ ini: '07:30', fim: '11:10' }] } } },
  g3: { medicoId: 'm3', ativo: true, situacao: 'indefinida', regras: { r1: { diaSemana: 2, blocos: [{ ini: '08:00', fim: '09:00' }] } } },
  g4: { medicoId: 'm4', ativo: false, situacao: 'ativa', regras: { r1: { diaSemana: 2, blocos: [{ ini: '08:00', fim: '09:00' }] } } },
};

test('terça, dois blocos: manhã e tarde com horários próprios (quinzena sem data-base não impede)', () => {
  assert.equal(grdHorarioDe('m1', '2027-01-05', 'Manhã'), '07:00–12:00');
  assert.equal(grdHorarioDe('m1', '2027-01-05', 'Tarde'), '13:00–17:30');
});
test('sábado: só manhã', () => {
  assert.equal(grdHorarioDe('m2', '2027-01-09', 'Manhã'), '07:30–11:10');
  assert.equal(grdHorarioDe('m2', '2027-01-09', 'Tarde'), '');
});
test('dia da semana diferente da grade, grade indefinida, inativa ou médico sem grade: vazio', () => {
  assert.equal(grdHorarioDe('m2', '2027-01-08', 'Manhã'), '');
  assert.equal(grdHorarioDe('m3', '2027-01-05', 'Manhã'), '');
  assert.equal(grdHorarioDe('m4', '2027-01-05', 'Manhã'), '');
  assert.equal(grdHorarioDe('mX', '2027-01-05', 'Manhã'), '');
});
test('a aba Importar planilha não é mais escondida e a planilha aceita a coluna Horário', () => {
  assert.match(html, /if \(false && n === 'import'/);
  assert.match(html, /hor: h\.findIndex\(function \(c\) \{ return c === 'horario'; \}\)/);
  assert.match(html, /if \(l\.horario\) it\.horario = l\.horario;/);
});

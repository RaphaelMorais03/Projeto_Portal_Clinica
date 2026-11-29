const assert = require('node:assert/strict');
const test = require('node:test');
const engine = require('../js/conciliacao-engine.js');

test('converte valores de origem bancária e do caixa para centavos', () => {
  for (const [input, expected] of [
    ['R$ -11.539,72', -1153972],
    ['26848.90', 2684890],
    ['1.234,56', 123456],
    ['12,3456', null],
    ['sem valor', null],
  ]) {
    assert.equal(engine.toCents(input), expected);
  }
});

test('concilia pagamentos parcelados e preserva os dados de entrada', () => {
  const caixa = Object.freeze([Object.freeze({ v: 1300 }), Object.freeze({ v: 999 })]);
  const banco = Object.freeze([Object.freeze({ v: 600 }), Object.freeze({ v: 700 })]);
  const result = engine.parearExato(caixa, banco);
  assert.equal(result.pares.length, 1);
  assert.deepEqual(result.pares[0].a, [caixa[0]]);
  assert.deepEqual(new Set(result.pares[0].b), new Set(banco));
  assert.deepEqual(result.sobraA, [caixa[1]]);
  assert.deepEqual(result.sobraB, []);
});

test('concilia um PIX e mantém o nome simulado fora do registro persistido', () => {
  const dia = '2025-02-03';
  const nome = 'Paciente Simulado Conciliação';
  const result = engine.conciliar({
    dia,
    wd: {
      entradas: [{ t: 'pix', dt: dia, v: 3200, paciente: nome }],
      anteriores: [],
      saidas: [],
    },
    banco: [{ id: 'pix-teste', dia, v: 3200, cls: 'entrada', desc: nome }],
    valores: { dinheiro: 0, santander: 0, wdSaldo: 3200 },
    prev: { dinheiro: 0, maisTodos: 0, santander: 0, wdSaldo: 0 },
  });
  const registro = engine.registroParaSalvar(result);
  assert.equal(registro.saldos.diff, 0);
  assert.equal(registro.wd.entradas, 3200);
  assert.equal(registro.residuo, 0);
  assert.ok(!JSON.stringify(registro).includes(nome));
});

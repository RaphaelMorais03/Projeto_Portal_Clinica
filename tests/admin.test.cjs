const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { resolve } = require('node:path');
const test = require('node:test');
const { runInNewContext } = require('node:vm');

test('editar usuário preserva metadados e permissões fora do formulário', async () => {
  const page = readFileSync(resolve(__dirname, '../pages/admin.html'), 'utf8');
  const start = page.indexOf('async function salvarUsuario()');
  const end = page.indexOf('function renderUsuarios()', start);
  assert.ok(start >= 0 && end > start);

  const uid = 'usuario-simulado';
  const path = 'admin/usuarios/' + uid;
  const record = {
    nomeCompleto: 'Nome Simulado Anterior',
    email: 'anterior@example.invalid',
    departamento: 'Recepção',
    criadoEm: '2025-01-01T00:00:00.000Z',
    perms: { nps: true, caixa: false, permSemCampo: true },
  };
  const fields = {
    uNome: { value: ' Nome Simulado Atual ' },
    uEmail: { value: ' teste@example.invalid ' },
    uSenha: { value: '' },
    uDepto: { value: 'Operação' },
    btnSalvarUser: {},
    pCaixa: { checked: true },
    pNps: { checked: true }, // [v9.2] o modal carrega o valor salvo
  };
  let updates = 0;
  const fakeDatabase = {
    async update(ref, changes) {
      assert.equal(ref, path);
      updates++;
      for (const [field, value] of Object.entries(changes)) {
        if (field.startsWith('perms/')) {
          record.perms[field.slice('perms/'.length)] = value;
        } else {
          record[field] = value;
        }
      }
    },
  };
  const handler = page.slice(start, end).replace(
    /import\(('https:\/\/www\.gstatic\.com\/firebasejs\/11\.6\.0\/firebase-database\.js')\)/g,
    'importFirebase($1)',
  );
  await runInNewContext(handler + '\nsalvarUsuario();', {
    editandoUserId: uid,
    document: { getElementById: id => fields[id] ?? { checked: false } },
    window: { __fb: { db: fakeDatabase, ref: (db, key) => key } },
    importFirebase: async () => fakeDatabase,
    toast: () => {},
    fecharModalUser: () => {},
    carregarUsuarios: () => {},
  });

  assert.equal(updates, 1);
  assert.equal(record.criadoEm, '2025-01-01T00:00:00.000Z');
  assert.equal(record.perms.nps, true);
  assert.equal(record.perms.permSemCampo, true);
  assert.equal(record.perms.caixa, true);
  assert.equal(record.nomeCompleto, 'Nome Simulado Atual');
  assert.equal(record.email, 'teste@example.invalid');
  assert.equal(record.departamento, 'Operação');
  assert.equal(fields.btnSalvarUser.disabled, false);
});

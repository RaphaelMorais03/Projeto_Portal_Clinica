const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { resolve } = require('node:path');
const test = require('node:test');
const { runInNewContext } = require('node:vm');

test('troca de sessão no Caixa descarta callbacks do usuário anterior', async () => {
  const html = readFileSync(resolve(__dirname, '../pages/caixa.html'), 'utf8');
  const start = html.indexOf('let versaoSessaoCaixa');
  const end = html.indexOf('\n  </script>', start);
  assert.ok(start >= 0 && end > start);

  const oldUser = { uid: 'antigo' };
  const newUser = { uid: 'atual' };
  const auth = { currentUser: oldUser };
  const session = new Map();
  const window = { TK_FB: '2025-02-03' };
  const pending = new Map();
  const keys = [];
  function read(_db, path) {
    const wait = Promise.withResolvers();
    pending.set(path, wait);
    return wait.promise;
  }
  const snapshot = value => ({ exists: () => true, val: () => value });
  let authChanged;
  runInNewContext(html.slice(start, end), {
    _unsubs: [],
    _auth: auth,
    _db: {},
    window,
    document: { getElementById: () => null },
    sessionStorage: { getItem: key => session.get(key), setItem: (key, value) => session.set(key, value) },
    onAuthStateChanged: (_auth, handler) => { authChanged = handler; },
    get: args => read(...args),
    ref: (db, path) => [db, path],
    set: async () => {},
    _on: ([, path]) => keys.push(path),
    erroCaixa: () => {},
    carregarLogoGlobal: () => {},
    voltarAoLogin: () => {},
    init: () => {},
  });

  const oldSession = authChanged(oldUser);
  auth.currentUser = newUser;
  const activeSession = authChanged(newUser);
  pending.get('admin/usuarios/atual').resolve(snapshot({ nomeCompleto: 'Usuário Atual' }));
  pending.get('admin/usuarios/atual/departamento').resolve(snapshot('Recepção'));
  await activeSession;

  pending.get('admin/usuarios/antigo').resolve(snapshot({ nomeCompleto: 'Usuário Anterior' }));
  pending.get('admin/usuarios/antigo/departamento').resolve(snapshot('Antigo'));
  await oldSession;

  assert.equal(window.USER_UID, 'atual');
  assert.equal(window._nfDiaDepartamentoReal, 'Recepção');
  assert.equal(session.get('usuario'), 'Usuário Atual');
  assert.deepEqual(keys, ['operacao/atual/caixa/2025-02-03', 'operacao/atual/vales/2025-02-03']);
});

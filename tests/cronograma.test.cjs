const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { resolve } = require('node:path');
const test = require('node:test');
const { runInNewContext } = require('node:vm');

test('folha semanal mantém a ordem da agenda e escapa textos na impressão', () => {
  const window = {};
  window.self = window;
  window.top = window;
  for (const script of ['shared-utils.js', 'cron-folha-semana.js']) {
    runInNewContext(readFileSync(resolve(__dirname, '../js', script), 'utf8'), { window });
  }
  const days = ['03', '04', '05', '06', '07', '08'].map(day => '2025-02-' + day);
  const names = window.cronFolhaNomes({
    'medico-teste': { nome: 'Profissional', sobrenome: 'da Simulação', especialidade: 'Clínica' },
  });
  const html = window.cronFolhaSemanaHtml({
    dias: days,
    listas: [
      [
        { sala: '1', periodo: 'Manhã', origem: 'avulso', doc: '<avulso>' },
        { sala: '1', periodo: 'Manhã', medicoId: 'medico-teste' },
        { sala: '', periodo: 'Manhã', origem: 'avulso', doc: 'Sem sala simulado' },
      ],
      [], [], [], [],
      [{ sala: '1', periodo: 'Tarde', origem: 'avulso', doc: 'Sábado à tarde simulado' }],
    ],
    salas: ['1'],
    especiais: {},
    rotulo: sala => sala + '.',
    nome: names.nome,
    especialidade: names.especialidade,
    agendados: dia => dia === days[0] ? 2 : null,
    semSala: true,
    logo: 'data:image/png;marca="teste",',
  });

  assert.match(html, /PROFISSIONAL S\. <i>\(CLÍNICA\)<\/i> \/ &lt;AVULSO&gt;/);
  assert.match(html, /SEM SALA:<\/b> SEM SALA SIMULADO/);
  assert.match(html, /TOTAL AGENDADOS: 2/);
  assert.match(html, /src="data:image\/png;marca=&quot;teste&quot;,"/);
  assert.doesNotMatch(html, /SÁBADO À TARDE SIMULADO|<AVULSO>/);
});

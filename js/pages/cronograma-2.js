/* [v9.0] Bloco movido da página para um arquivo estático. */
  (function () {
    'use strict';
    // [v1.2 cal] duas fontes de importação. 'legado' = já importada na v1.1 sem marcador: dia que já existe conta como importado.
    var SEEDS = [
      { k: 'impresso',  url: '../data/cronograma-seed.json',           legado: true },
      { k: 'novembro',  url: '../data/cronograma-novembro-seed.json',  legado: false }
    ];
    var seedDados = null;   // [{k, legado, dias}] — carregado 1x (só para admin)
    var PERIODOS  = ['Manhã', 'Tarde'];
    var PERIODOS_TODOS = ['Manhã', 'Tarde', 'A definir'];
    var SALAS_ADD = ['01','02','03','04','05','06','07','08','09','10','FISIO','US','ACOL1','ACOL2'];   // [v1.2] '' = Sem sala é oferecido à parte

    var DIAS = {};          // 'AAAA-MM-DD' -> { agendados, itens }
    var carregado = {};     // 'AAAA-MM' -> true após o 1º snapshot (ou erro)
    var erro = {};          // 'AAAA-MM' -> código do erro de leitura
    var escutando = {};     // 'AAAA-MM' -> listener ativo
    var E = { ano: 0, mes: 0, filtro: '', diaSel: null, iniciado: false };
    var filtroHtml = '';

    // ── utilitários ──
    function pad(n) { return ('0' + n).slice(-2); }
    function iso(d) { return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()); }
    function isoDe(a, m0, d) { return a + '-' + pad(m0 + 1) + '-' + pad(d); }
    function hojeIso() { return iso(new Date()); }
    function dataDeIso(s) { var p = s.split('-'); return new Date(+p[0], +p[1] - 1, +p[2], 12); }
    function cap(s) { return s.charAt(0).toUpperCase() + s.slice(1); }
    function norm(s) { return String(s == null ? '' : s).toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').trim(); }
    function ehAdmin() {
      if (typeof window.calIsAdmin === 'boolean') return window.calIsAdmin;
      try { return JSON.parse(sessionStorage.getItem('perms') || '{}').admin === true; } catch (e) { return false; }
    }
    function salaChave(s) {
      s = String(s || '').toUpperCase();
      if (/^\d+$/.test(s)) return parseInt(s, 10);
      var m = { FISIO: 100, US: 101, ACOL1: 102, ACOL2: 103 };
      return m[s] || 200;
    }
    function salaRotulo(s) {
      s = String(s || ''); var m = { FISIO: 'Fisioterapia', US: 'Ultrassom', ACOL1: 'Acolhimento 1', ACOL2: 'Acolhimento 2' };
      if (m[s.toUpperCase()]) return m[s.toUpperCase()];
      return /^\d+$/.test(s) ? 'Sala ' + pad(parseInt(s, 10)) : (s ? 'Sala ' + s : 'Sem sala');
    }
    function cor(role) {
      var k = norm(String(role || '').split('/')[0]), s = 0;
      for (var i = 0; i < k.length; i++) s = (s * 31 + k.charCodeAt(i)) % 8;
      return s;
    }

    // ── dados ──
    function itensDoDia(is) {
      var d = DIAS[is]; if (!d || !d.itens) return [];
      return Object.keys(d.itens).map(function (id) {
        var x = d.itens[id] || {};
        return { id: id, sala: String(x.sala || ''), doc: String(x.doc || ''), role: String(x.role || ''),
          periodo: x.periodo === 'Tarde' ? 'Tarde' : (x.periodo === 'A definir' ? 'A definir' : 'Manhã'), aberta: x.aberta === true,
          agendados: (typeof x.agendados === 'number') ? x.agendados : null,
          est: x.est === true, obs: String(x.obs || ''), status: String(x.status || ''),   // [v1.2 cal] est = período/sala deduzidos (confirmar); obs = aviso curto; [v1.3] status
          horario: String(x.horario || ''), rotulo: String(x.rotulo || ''),   // [v2.4]
          avulso: x.origem === 'avulso' && !x.medicoId };   // [v3.0] texto escrito na sala
      }).filter(function (x) { return x.status !== 'cancelado' && x.status !== 'remarcado'; })   // [v1.3] cancelado/remarcado saem da Agenda do dia e da abertura (continuam no Cronograma/Configuração)
      .sort(function (a, b) {
        return salaChave(a.sala) - salaChave(b.sala) || (PERIODOS_TODOS.indexOf(a.periodo) - PERIODOS_TODOS.indexOf(b.periodo)) || a.doc.localeCompare(b.doc, 'pt');
      });
    }
    function filtrados(is) {
      var l = itensDoDia(is).filter(function (x) { return !x.avulso; });   // [v3.0]
      return E.filtro ? l.filter(function (x) { return norm(x.doc) === E.filtro; }) : l;
    }
    function agendadosDoDia(is, itens) {
      if (!E.filtro) { var d = DIAS[is]; return (d && typeof d.agendados === 'number') ? d.agendados : null; }
      var s = 0, algum = false;
      itens.forEach(function (x) { if (x.agendados !== null) { s += x.agendados; algum = true; } });
      return algum ? s : null;
    }
    function estadoDia(is, itens) {
      if (!itens.length) return 'sem';
      if (is < hojeIso()) return 'passado';
      var ab = itens.filter(function (x) { return x.aberta; }).length;
      return ab === itens.length ? 'todas' : (ab ? 'parcial' : 'nenhuma');
    }

    // ── leitura do Firebase por mês (janela leve; reaproveita o listener) ──
    function garantirMes(ym) {
      if (escutando[ym]) return true;
      if (typeof window.calFbEscutarMes !== 'function') return false;
      escutando[ym] = true;
      window.calFbEscutarMes(ym, function (val) {
        Object.keys(DIAS).forEach(function (k) { if (k.indexOf(ym) === 0) delete DIAS[k]; });
        Object.keys(val || {}).forEach(function (k) { DIAS[k] = val[k]; });
        carregado[ym] = true; delete erro[ym];
        redesenhar();
      }, function (e) {
        erro[ym] = (e && (e.code || e.message)) || 'erro'; carregado[ym] = true;
        redesenhar();
      });
      return true;
    }
    function redesenhar() {
      if (typeof window.calRender === 'function') window.calRender();
      if (typeof window.renderAgenda === 'function') window.renderAgenda();
    }
    function salvar(path, valor) {
      if (typeof window.fbSet !== 'function') { toast('Firebase ainda não carregou. Tente de novo.', 'error'); return Promise.resolve(false); }
      return window.fbSet(path, valor).then(function () { return true; }).catch(function (e) {
        toast('Não foi possível salvar: ' + ((e && (e.code || e.message)) || 'erro'), 'error'); return false;
      });
    }

    // [v2.8] marca aberta / não aberta e registra em crono/historico o que mudou
    function salvarAberta(dia, id, valor) {
      var it = ((DIAS[dia] || {}).itens || {})[id] || {}, antes = it.aberta === true;
      return salvar('crono/dias/' + dia + '/itens/' + id + '/aberta', valor).then(function (ok) {
        if (ok && antes !== valor && typeof window.cronHistAbertura === 'function') window.cronHistAbertura(dia, id, it, valor);
        return ok;
      });
    }

    // ── CALENDÁRIO MENSAL ──
    function fillFiltro() {
      var nomes = {};
      Object.keys(DIAS).forEach(function (k) { itensDoDia(k).forEach(function (x) { if (!x.avulso && x.doc && !nomes[norm(x.doc)]) nomes[norm(x.doc)] = x.doc; }); });
      var chaves = Object.keys(nomes).sort(), h = '<option value="">Todos</option>';
      chaves.forEach(function (k) { h += '<option value="' + esc(k) + '">' + esc(nomes[k]) + '</option>'; });
      var sel = document.getElementById('calFiltro');
      if (E.filtro && !nomes[E.filtro]) E.filtro = '';
      if (h !== filtroHtml) { sel.innerHTML = h; filtroHtml = h; }
      sel.value = E.filtro;
    }

    window.calRender = function () {
      var grade = document.getElementById('calGrade'); if (!grade) return;
      var ym = E.ano + '-' + pad(E.mes + 1), admin = ehAdmin();
      garantirMes(ym);
      document.getElementById('calTitulo').textContent = cap(new Date(E.ano, E.mes, 1).toLocaleDateString('pt-BR', { month: 'long', year: 'numeric' }));
      fillFiltro();

      var hoje = hojeIso(), nDias = new Date(E.ano, E.mes + 1, 0).getDate(), primeiro = new Date(E.ano, E.mes, 1).getDay();
      var docs = {}, abertas = 0, aAbrir = 0, itensMes = 0, agendMes = 0, algumAgend = false;
      var h = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'].map(function (n) { return '<div class="cal-dow">' + n + '</div>'; }).join('');
      for (var v = 0; v < primeiro; v++) h += '<div class="cal-dia vazio"></div>';
      for (var d = 1; d <= nDias; d++) {
        var is = isoDe(E.ano, E.mes, d), itens = filtrados(is), dw = new Date(E.ano, E.mes, d).getDay(), nomes = {};
        var ab = itens.filter(function (x) { return x.aberta; }).length;
        itens.forEach(function (x) { nomes[norm(x.doc)] = 1; docs[norm(x.doc)] = 1; if (is >= hoje && !x.aberta) aAbrir++; });
        abertas += ab; itensMes += itens.length;
        var agd = agendadosDoDia(is, itens); if (agd !== null) { agendMes += agd; algumAgend = true; }
        var st = estadoDia(is, itens), pct = itens.length ? Math.round(ab / itens.length * 100) : 0;
        h += '<div class="cal-dia cal-st-' + st + (is === hoje ? ' hoje' : '') + (is === E.diaSel ? ' sel' : '') + ((dw === 0 || dw === 6) ? ' fds' : '') + '" data-dia="' + is + '" tabindex="0" role="button" aria-label="Dia ' + d + '">' +
          '<div class="cal-num">' + d + '</div>' +
          (itens.length ? '<div class="cal-prof">' + Object.keys(nomes).length + ' profissionais</div><div class="cal-ab">' + ab + '/' + itens.length + ' abertas</div><div class="cal-barra"><i style="width:' + pct + '%"></i></div>' : '') +
          (agd !== null ? '<div class="cal-agd"><i class="fas fa-calendar-check"></i> ' + agd + '</div>' : '') + '</div>';
      }
      grade.innerHTML = h;

      document.getElementById('calKpis').innerHTML =
        '<div class="cal-kpi"><small>Profissionais no mês</small><b>' + Object.keys(docs).length + '</b></div>' +
        '<div class="cal-kpi ab"><small>Agendas abertas</small><b>' + abertas + '</b></div>' +
        '<div class="cal-kpi na"><small>A abrir (de hoje em diante)</small><b>' + aAbrir + '</b></div>' +
        '<div class="cal-kpi"><small>Agendados no mês</small><b>' + (algumAgend ? agendMes : '–') + '</b></div>';

      var av = '';
      if (erro[ym]) av = '<div class="cal-msg erro"><i class="fas fa-circle-exclamation"></i> Não foi possível ler as agendas deste mês (' + esc(erro[ym]) + '). Se for permissão, as Rules de <b>crono/dias</b> precisam liberar leitura para usuários logados.</div>';
      else if (!carregado[ym]) av = '<div class="cal-msg"><i class="fas fa-spinner fa-spin"></i> Carregando agendas...</div>';
      else if (!itensMes && !E.filtro) av = '<div class="cal-msg info">Nenhuma agenda cadastrada neste mês.' + (admin ? ' Clique em um dia para adicionar profissionais.' : '') + '</div>';
      else if (!itensMes) av = '<div class="cal-msg info">Esse profissional não tem agenda neste mês.</div>';
      document.getElementById('calAviso').innerHTML = av;

      // [v1.2 cal] botão aparece só se faltar escala (de qualquer fonte) em algum mês já lido; mostra quantas
      var nFalta = (admin && carregado[ym] && !erro[ym]) ? contarFaltas(ym) : 0;
      if (admin && carregado[ym] && !erro[ym] && !seedDados) carregarSeeds();
      document.getElementById('calImportarWrap').innerHTML = nFalta
        ? '<button class="btn-teal" id="calImportar" style="font-size:12px;padding:7px 14px;"><i class="fas fa-file-import"></i> Importar ' + nFalta + ' escala' + (nFalta > 1 ? 's' : '') + '</button>' : '';

      var mesAc = '';
      if (admin && E.filtro && carregado[ym] && !erro[ym] && itensMes) mesAc =
        '<button class="btn-s" data-mes="abrir" style="font-size:12px;padding:7px 12px;"><i class="fas fa-lock-open"></i> Abrir o mês deste profissional</button>' +
        '<button class="btn-s" data-mes="fechar" style="font-size:12px;padding:7px 12px;"><i class="fas fa-lock"></i> Fechar o mês</button>';
      document.getElementById('calMesAcoes').innerHTML = mesAc;

      window.calRenderDetalhe();
    };

    // ── DETALHE DO DIA ──
    function selSala(x) {
      var o = '<option value=""' + (x.sala === '' ? ' selected' : '') + '>Sem sala</option>';
      var lista = SALAS_ADD.slice(); if (x.sala && lista.indexOf(x.sala) < 0) lista.push(x.sala);
      lista.forEach(function (s) { o += '<option value="' + esc(s) + '"' + (s === x.sala ? ' selected' : '') + '>' + esc(salaRotulo(s)) + '</option>'; });
      return '<select class="f-select cal-in cal-sel cal-sala-item" data-id="' + esc(x.id) + '" aria-label="Sala">' + o + '</select>';
    }
    function selPeriodo(x) {
      return '<select class="f-select cal-in cal-sel cal-per-item" data-id="' + esc(x.id) + '" aria-label="Período">' +
        PERIODOS_TODOS.map(function (p) { return '<option value="' + esc(p) + '"' + (p === x.periodo ? ' selected' : '') + '>' + esc(p) + '</option>'; }).join('') + '</select>';
    }
    function tabelaPeriodo(per, itens, adm) {
      var l = itens.filter(function (x) { return x.periodo === per; });
      if (per === 'A definir' && !l.length) return '';   // [v1.2 cal] seção só aparece se houver item sem período
      var h = '<div class="cal-per">' + (per === 'Manhã' ? '☀️ ' : per === 'Tarde' ? '🌙 ' : '❓ ') + per + ' · ' + l.length + '</div>';
      if (!l.length) return h + '<div style="font-size:12px;color:var(--gray-400);padding:4px 6px;">Ninguém escalado.</div>';
      h += '<div class="cal-tw"><table><tr><th>Sala</th><th>Profissional</th><th>Especialidade</th><th>Agend.</th><th>Agenda</th>' + (adm ? '<th>Período</th>' : '') + '</tr>';
      l.forEach(function (x) {
        var cls = x.aberta ? 'ab' : 'na', ico = x.aberta ? 'fa-lock-open' : 'fa-lock', txt = x.aberta ? 'Aberta' : 'Não aberta';
        var pill = adm ? '<button class="cal-pill ' + cls + '" data-acao="toggle" data-id="' + esc(x.id) + '" title="Clique para alterar"><i class="fas ' + ico + '"></i> ' + txt + '</button>'
                       : '<span class="cal-pill ' + cls + '"><i class="fas ' + ico + '"></i> ' + txt + '</span>';
        var agd = adm ? '<input type="number" min="0" class="f-input cal-in cal-agd-item" data-id="' + esc(x.id) + '" value="' + (x.agendados === null ? '' : x.agendados) + '" placeholder="–">' : (x.agendados === null ? '–' : x.agendados);
        var est = x.est ? '<span class="cal-est" title="Período e/ou sala deduzidos dos cronogramas anteriores. Confirme ou corrija.">estimado</span>' : '';
        var obs = x.obs ? '<span class="cal-obs">' + esc(x.obs) + '</span>' : '';
        h += '<tr><td>' + (adm ? selSala(x) : esc(salaRotulo(x.sala))) + '</td><td><b>' + esc(x.doc) + '</b>' + est + obs + '</td><td>' + esc(x.role) + '</td><td>' + agd + '</td><td>' + pill + '</td>' +
          (adm ? '<td><div class="cal-lin">' + selPeriodo(x) +
            (x.est ? '<button class="cal-conf" data-acao="confirmar" data-id="' + esc(x.id) + '" title="Confirmar sala e período"><i class="fas fa-check"></i></button>' : '') +
            '<button class="cal-del" data-acao="remover" data-id="' + esc(x.id) + '" title="Remover"><i class="fas fa-trash"></i></button></div></td>' : '') + '</tr>';
      });
      return h + '</table></div>';
    }

    window.calRenderDetalhe = function (force) {
      var box = document.getElementById('calDetalhe'); if (!box) return;
      if (!E.diaSel) { box.style.display = 'none'; box.innerHTML = ''; return; }
      var ae = document.activeElement;   // não apaga o campo que o admin está digitando
      if (!force && ae && box.contains(ae) && (ae.tagName === 'INPUT' || ae.tagName === 'SELECT')) return;
      var is = E.diaSel, adm = ehAdmin(), itens = filtrados(is), info = DIAS[is] || {}, agd = (typeof info.agendados === 'number') ? info.agendados : null;
      var titulo = dataDeIso(is).toLocaleDateString('pt-BR', { weekday: 'long', day: '2-digit', month: 'long', year: 'numeric' });
      var h = '<div class="cal-det-top"><h3>' + esc(cap(titulo)) + '</h3><div class="cal-det-acoes">';
      if (adm) {
        h += '<label class="f-label" for="calAgdDia" style="margin:0;">Agendados no dia</label><input type="number" min="0" class="f-input cal-in" id="calAgdDia" value="' + (agd === null ? '' : agd) + '" placeholder="–">' +
          '<button class="btn-s" data-acao="agd-dia" style="padding:6px 10px;font-size:12px;">Salvar</button>';
        if (itens.length) h += '<button class="btn-s" data-acao="todas-abertas" style="padding:6px 10px;font-size:12px;"><i class="fas fa-lock-open"></i> Marcar todas abertas</button>' +
          '<button class="btn-s" data-acao="todas-nao" style="padding:6px 10px;font-size:12px;"><i class="fas fa-lock"></i> Marcar todas não abertas</button>';
        if (itens.some(function (x) { return x.est; })) h += '<button class="btn-s" data-acao="confirmar-dia" style="padding:6px 10px;font-size:12px;"><i class="fas fa-check"></i> Confirmar escala do dia</button>';
      } else h += '<span style="font-size:13px;font-weight:800;color:#1d4ed8;">Agendados no dia: ' + (agd === null ? '–' : agd) + '</span>';
      h += '</div></div>';
      if (E.filtro) h += '<div class="cal-msg info" style="margin:8px 0 0;">Mostrando só o profissional filtrado.</div>';
      if (!itens.length) h += '<div style="font-size:13px;color:var(--gray-400);padding:10px 2px;">Nenhum profissional escalado neste dia.</div>';
      else h += tabelaPeriodo('Manhã', itens, adm) + tabelaPeriodo('Tarde', itens, adm) + tabelaPeriodo('A definir', itens, adm);

      if (adm) {
        var docs = {}, roles = {};
        Object.keys(DIAS).forEach(function (k) { itensDoDia(k).forEach(function (x) { if (x.doc) docs[x.doc] = 1; if (x.role) roles[x.role] = 1; }); });
        if (typeof MEDICOS !== 'undefined') Object.keys(MEDICOS).forEach(function (r) { roles[r] = 1; });
        h += '<div class="cal-add">' +
          '<div><label class="f-label" for="calAddSala">Sala</label><select class="f-select" id="calAddSala"><option value="">Sem sala</option>' + SALAS_ADD.map(function (s) { return '<option value="' + s + '">' + esc(salaRotulo(s)) + '</option>'; }).join('') + '</select></div>' +
          '<div><label class="f-label" for="calAddDoc">Profissional</label><input class="f-input" id="calAddDoc" list="calDocs" maxlength="80" placeholder="Nome"></div>' +
          '<div><label class="f-label" for="calAddRole">Especialidade</label><input class="f-input" id="calAddRole" list="calRoles" maxlength="60" placeholder="Ex.: Cardiologia"></div>' +
          '<div><label class="f-label" for="calAddPeriodo">Período</label><select class="f-select" id="calAddPeriodo"><option value="Manhã">Manhã</option><option value="Tarde">Tarde</option><option value="Ambos">Manhã e Tarde</option><option value="A definir">A definir</option></select></div>' +
          '<button class="btn-p" data-acao="adicionar" style="height:38px;"><i class="fas fa-plus"></i> Adicionar</button></div>' +
          '<datalist id="calDocs">' + Object.keys(docs).sort().map(function (n) { return '<option value="' + esc(n) + '">'; }).join('') + '</datalist>' +
          '<datalist id="calRoles">' + Object.keys(roles).sort().map(function (n) { return '<option value="' + esc(n) + '">'; }).join('') + '</datalist>';
      }
      box.innerHTML = h; box.style.display = 'block';
    };

    // ── AÇÕES DO ADMIN ──
    function adicionar() {
      var is = E.diaSel; if (!is) return;
      var sala = document.getElementById('calAddSala').value, doc = document.getElementById('calAddDoc').value.trim().slice(0, 80),
          role = document.getElementById('calAddRole').value.trim().slice(0, 60), per = document.getElementById('calAddPeriodo').value;
      if (!doc) { toast('Informe o profissional', 'error'); return; }
      var pers = per === 'Ambos' ? PERIODOS : [per], rnd = Date.now().toString(36) + Math.random().toString(36).slice(2, 5);
      Promise.all(pers.map(function (p) {
        return salvar('crono/dias/' + is + '/itens/' + p.charAt(0) + '_' + (sala || 'S') + '_' + rnd, { sala: sala, doc: doc, role: role, periodo: p, aberta: false });
      })).then(function (r) { if (r.every(Boolean)) { toast('Adicionado ao dia', 'success'); window.calRenderDetalhe(true); } });
    }

    function acaoDetalhe(ev) {
      var b = ev.target.closest('[data-acao]'); if (!b || !ehAdmin()) return;
      var acao = b.getAttribute('data-acao'), id = b.getAttribute('data-id'), is = E.diaSel; if (!is) return;
      var base = 'crono/dias/' + is, it = ((DIAS[is] || {}).itens || {})[id];
      if (acao === 'toggle') { if (it) salvarAberta(is, id, it.aberta !== true); }   // [v2.8]
      else if (acao === 'remover') { if (it && confirm('Remover ' + (it.doc || 'este profissional') + ' (' + (it.periodo || '') + ') deste dia?')) salvar(base + '/itens/' + id, null); }
      else if (acao === 'todas-abertas' || acao === 'todas-nao') {
        var v = acao === 'todas-abertas';
        Promise.all(filtrados(is).map(function (x) { return salvarAberta(is, x.id, v); }));   // [v2.8]
      }
      else if (acao === 'agd-dia') {
        var raw = document.getElementById('calAgdDia').value.trim(), n = raw === '' ? null : parseInt(raw, 10);
        if (n !== null && (isNaN(n) || n < 0)) { toast('Informe um número válido', 'error'); return; }
        salvar(base + '/agendados', n).then(function (ok) { if (ok) toast('Agendados do dia salvo', 'success'); });
      }
      else if (acao === 'confirmar') { if (it) salvar(base + '/itens/' + id + '/est', null).then(function (ok) { if (ok) window.calRenderDetalhe(true); }); }
      else if (acao === 'confirmar-dia') {
        var est = filtrados(is).filter(function (x) { return x.est; });
        Promise.all(est.map(function (x) { return salvar(base + '/itens/' + x.id + '/est', null); })).then(function (r) { if (r.every(Boolean)) { toast('Escala do dia confirmada', 'success'); window.calRenderDetalhe(true); } });
      }
      else if (acao === 'adicionar') adicionar();
    }

    // [v1.2 cal] abrir/fechar todos os dias (de hoje em diante) do mês para o profissional filtrado
    function acaoMes(ev) {
      var b = ev.target.closest('[data-mes]'); if (!b || !ehAdmin() || !E.filtro) return;
      var abrir = b.getAttribute('data-mes') === 'abrir', ym = E.ano + '-' + pad(E.mes + 1), hoje = hojeIso(), alvo = [], doc = '';
      Object.keys(DIAS).forEach(function (k) {
        if (k.indexOf(ym) !== 0 || k < hoje) return;
        itensDoDia(k).forEach(function (x) { if (!x.avulso && norm(x.doc) === E.filtro) { doc = x.doc; if (x.aberta !== abrir) alvo.push({ dia: k, id: x.id }); } });
      });
      if (!alvo.length) { toast('Nada a alterar neste mês', 'info'); return; }
      if (!confirm((abrir ? 'Marcar como ABERTAS ' : 'Marcar como NÃO abertas ') + alvo.length + ' agenda(s) de ' + doc + ' neste mês (de hoje em diante)?')) return;
      Promise.all(alvo.map(function (a) { return salvarAberta(a.dia, a.id, abrir); })).then(function (r) {   // [v2.8]
        if (r.every(Boolean)) toast(alvo.length + ' agenda(s) atualizada(s)', 'success');
      });
    }

    // [v1.2 cal] Importação MESCLADA: nunca sobrescreve um item existente; só acrescenta o que falta.
    // Dia que já existe recebe apenas os itens ausentes; cada fonte marca crono/dias/{dia}/seeds/{k} para não reaparecer se o admin remover um item.
    function carregarSeeds() {
      if (seedDados || seedDados === false) return;
      seedDados = false;   // em andamento
      Promise.all(SEEDS.map(function (s) {
        return fetch(s.url, { cache: 'no-store' }).then(function (r) { return r.ok ? r.json() : null; }).catch(function () { return null; })
          .then(function (j) { return { k: s.k, legado: s.legado, dias: (j && j.dias) || {} }; });
      })).then(function (r) { seedDados = r; window.calRender(); });
    }
    function faltasDoDia(dia, seed) {
      var d = DIAS[dia], marcado = d && d.seeds && d.seeds[seed.k] === true;
      if (marcado || (seed.legado && d)) return null;                         // já importado antes
      var itens = (seed.dias[dia] && seed.dias[dia].itens) || {}, ex = (d && d.itens) || {}, falta = {};
      Object.keys(itens).forEach(function (id) { if (!ex[id]) falta[id] = itens[id]; });
      return falta;
    }
    function contarFaltas(ym) {
      if (!seedDados) return 0;
      var n = 0;
      seedDados.forEach(function (s) {
        Object.keys(s.dias).forEach(function (dia) {
          if (dia.indexOf(ym) !== 0) return;
          var f = faltasDoDia(dia, s); if (f) n += Object.keys(f).length;
        });
      });
      return n;
    }
    function importarSeed() {
      if (!ehAdmin() || !seedDados) return;
      var ym = E.ano + '-' + pad(E.mes + 1), total = contarFaltas(ym);
      if (!total) return;
      if (!confirm('Importar ' + total + ' escala(s) deste mês?\nItens que já existem NÃO são alterados. Itens vindos da lista de novembro entram como "estimado" quando período/sala foram deduzidos.')) return;
      var fu = window.__fb;
      if (!fu || !fu.get) { toast('Firebase ainda não carregou. Tente de novo.', 'error'); return; }
      (async function () {
        var feitos = 0, falhas = 0;
        for (var s of seedDados) {
          for (var dia of Object.keys(s.dias)) {
            if (dia.indexOf(ym) !== 0) continue;
            var snap = await fu.get(fu.ref(fu.db, 'crono/dias/' + dia));   // lê de novo: evita sobrescrever o que mudou agora
            var atual = snap.exists() ? snap.val() : null, ex = (atual && atual.itens) || {};
            if ((atual && atual.seeds && atual.seeds[s.k] === true) || (s.legado && atual)) continue;
            var seedDia = s.dias[dia], itens = seedDia.itens || {}, ids = Object.keys(itens).filter(function (id) { return !ex[id]; });
            if (!atual) {
              var novo = { itens: itens, seeds: {} }; novo.seeds[s.k] = true;
              if (typeof seedDia.agendados === 'number') novo.agendados = seedDia.agendados;
              if (await salvar('crono/dias/' + dia, novo)) feitos += ids.length; else falhas++;
            } else {
              var ok = true;
              for (var id of ids) { if (await salvar('crono/dias/' + dia + '/itens/' + id, itens[id])) feitos++; else { ok = false; falhas++; } }
              if (ok) await salvar('crono/dias/' + dia + '/seeds/' + s.k, true);
            }
          }
        }
        toast('Importação: ' + feitos + ' escala(s) nova(s)' + (falhas ? ', ' + falhas + ' falha(s)' : ''), falhas ? 'error' : (feitos ? 'success' : 'info'));
      })().catch(function (e) { toast('Falha na importação: ' + e.message, 'error'); });
    }

    // ── NAVEGAÇÃO / EVENTOS ──
    window.calNavegar = function (delta) {
      E.mes += delta;
      if (E.mes < 0) { E.mes = 11; E.ano--; } else if (E.mes > 11) { E.mes = 0; E.ano++; }
      E.diaSel = null; window.calRender();
    };
    window.calHoje = function () { var n = new Date(); E.ano = n.getFullYear(); E.mes = n.getMonth(); E.diaSel = hojeIso(); window.calRender(); };

    function ligarEventos() {
      var grade = document.getElementById('calGrade');
      function abrirDia(el) {
        var c = el && el.closest('.cal-dia[data-dia]'); if (!c) return;
        E.diaSel = c.getAttribute('data-dia'); window.calRender();
        var box = document.getElementById('calDetalhe'); if (box && box.scrollIntoView) box.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
      }
      grade.addEventListener('click', function (ev) { abrirDia(ev.target); });
      grade.addEventListener('keydown', function (ev) { if (ev.key === 'Enter' || ev.key === ' ') { ev.preventDefault(); abrirDia(ev.target); } });
      document.getElementById('calFiltro').addEventListener('change', function () { E.filtro = this.value; window.calRender(); });
      var det = document.getElementById('calDetalhe');
      det.addEventListener('click', acaoDetalhe);
      det.addEventListener('change', function (ev) {
        var t = ev.target; if (!t.classList || !ehAdmin() || !E.diaSel) return;
        // [v1.2 cal] admin corrige sala/período; ao editar, a escala deixa de ser "estimada"
        if (t.classList.contains('cal-sala-item') || t.classList.contains('cal-per-item')) {
          var campo = t.classList.contains('cal-sala-item') ? 'sala' : 'periodo', b = 'crono/dias/' + E.diaSel + '/itens/' + t.getAttribute('data-id');
          Promise.all([salvar(b + '/' + campo, t.value), salvar(b + '/est', null)]).then(function () { window.calRenderDetalhe(true); });
          return;
        }
        if (!t.classList.contains('cal-agd-item')) return;
        var raw = t.value.trim(), n = raw === '' ? null : parseInt(raw, 10);
        if (n !== null && (isNaN(n) || n < 0)) { toast('Informe um número válido', 'error'); return; }
        salvar('crono/dias/' + E.diaSel + '/itens/' + t.getAttribute('data-id') + '/agendados', n);
      });
      document.getElementById('calImportarWrap').addEventListener('click', function (ev) { if (ev.target.closest('#calImportar')) importarSeed(); });
      document.getElementById('calMesAcoes').addEventListener('click', acaoMes);
    }

    window.calAbrir = function () {
      if (!E.iniciado) { E.iniciado = true; var n = new Date(); E.ano = n.getFullYear(); E.mes = n.getMonth(); E.diaSel = hojeIso(); ligarEventos(); }
      window.calRender();
    };

    // ── AGENDA DO DIA POR SALA (manhã / tarde) — usada por renderAgenda() ──
    window.calRenderAgendaDia = function () {
      var el = document.getElementById('schedGrid'); if (!el) return;
      var off = (typeof diaOff === 'number') ? diaOff : 0, d = new Date(); d.setDate(d.getDate() + off);
      var is = iso(d), ym = is.slice(0, 7), nomes = ['Domingo', 'Segunda', 'Terça', 'Quarta', 'Quinta', 'Sexta', 'Sábado'], nome = nomes[d.getDay()];
      document.getElementById('diaAtual').textContent = (nome === 'Domingo' ? '🚫 Domingo' : nome) + ' · ' + pad(d.getDate()) + '/' + pad(d.getMonth() + 1);
      garantirMes(ym);

      var itens = itensDoDia(is), aviso = '';
      if (!itens.length) {
        if (!carregado[ym]) { el.innerHTML = '<div style="grid-column:1/-1;text-align:center;padding:30px;color:var(--gray-400);font-size:13px;"><i class="fas fa-spinner fa-spin"></i> Carregando...</div>'; return; }
        var tpl = (window.AGENDA && window.AGENDA[nome]) || [];
        itens = tpl.map(function (x) { return { id: null, sala: String(x.sala || ''), doc: String(x.doc || ''), role: String(x.role || ''), periodo: x.periodo || '', aberta: null, agendados: null }; });
        if (itens.length) aviso = '<div class="cal-msg ' + (erro[ym] ? 'erro' : 'info') + '" style="grid-column:1/-1;margin:0;">' +
          (erro[ym] ? 'Não foi possível ler o calendário (' + esc(erro[ym]) + ').' : 'Este dia ainda não tem cronograma no Calendário.') + ' Mostrando o modelo semanal (aba Semana).</div>';
      }
      var distintos = {}; itens.forEach(function (x) { if (!x.avulso) distintos[norm(x.doc)] = 1; });
      document.getElementById('stMed').textContent = Object.keys(distintos).length;
      if (!itens.length) {
        el.innerHTML = '<div style="grid-column:1/-1;text-align:center;padding:40px;color:var(--gray-400);"><i class="fas fa-moon" style="font-size:32px;opacity:.3;display:block;margin-bottom:10px;"></i>Sem agenda neste dia</div>';
        return;
      }
      var lanes = ['Manhã', 'Tarde'];
      if (itens.some(function (x) { return x.periodo === 'A definir'; })) lanes.push('A definir');   // [v1.2 cal]
      if (itens.some(function (x) { return x.periodo !== 'Manhã' && x.periodo !== 'Tarde' && x.periodo !== 'Manhã e Tarde' && x.periodo !== 'A definir'; })) lanes.push('Sem período');
      function nasLanes(x) { return x.periodo === 'Manhã e Tarde' ? ['Manhã', 'Tarde'] : (x.periodo === 'Manhã' || x.periodo === 'Tarde' || x.periodo === 'A definir') ? [x.periodo] : ['Sem período']; }
      var salas = [], vistas = {};
      itens.forEach(function (x) { if (!vistas[x.sala]) { vistas[x.sala] = 1; salas.push(x.sala); } });
      salas.sort(function (a, b) { return salaChave(a) - salaChave(b) || a.localeCompare(b); });
      var info = DIAS[is], agd = (info && typeof info.agendados === 'number') ? info.agendados : null;

      var h = '<div class="cal-ag" style="--cols:' + lanes.length + '">';
      if (agd !== null) h += '<div style="grid-column:1/-1;font-size:12px;font-weight:800;color:#1d4ed8;">Agendados no dia: ' + agd + '</div>';
      if (aviso) h += aviso;
      h += '<div></div>' + lanes.map(function (l) {
        var n = itens.filter(function (x) { return nasLanes(x).indexOf(l) >= 0; }).length;
        return '<div class="cal-ag-h">' + (l === 'Manhã' ? '☀️ ' : l === 'Tarde' ? '🌙 ' : l === 'A definir' ? '❓ ' : '') + esc(l) + ' · ' + n + '</div>';
      }).join('');
      salas.forEach(function (s) {
        var ok = window.setupDone && window.setupDone[s];
        h += '<div class="cal-ag-sala"><span>' + esc(salaRotulo(s)) + '</span>' +
          (off === 0 && s ? '<button class="cal-ag-setup' + (ok ? ' ok' : '') + '" data-sala="' + esc(s) + '" title="Marcar sala como configurada">' + (ok ? '✅ Configurada' : '⚙️ Configurar') + '</button>' : '') + '</div>';
        lanes.forEach(function (l) {
          h += '<div class="cal-ag-cell">' + itens.filter(function (x) { return x.sala === s && nasLanes(x).indexOf(l) >= 0; }).map(function (x) {
            return '<div class="cal-card cal-c' + cor(x.role || x.doc) + '"><div class="cal-card-doc">' + esc(x.doc) + (x.est ? '<span class="cal-est" title="Período/sala deduzidos">estimado</span>' : '') + '</div><div class="cal-card-role">' + esc(x.role) + '</div>' + (x.horario ? '<div class="cal-card-hor"><i class="fas fa-clock"></i> ' + esc(x.horario) + '</div>' : '') + (x.obs ? '<span class="cal-obs">' + esc(x.obs) + '</span>' : '') +
              (x.avulso ? '' : x.aberta === true ? '<span class="cal-pill ab sm"><i class="fas fa-lock-open"></i> Aberta</span>' : x.aberta === false ? '<span class="cal-pill na sm"><i class="fas fa-lock"></i> Não aberta</span>' : '') +
              (x.agendados !== null ? '<span class="cal-card-agd">' + x.agendados + ' agendados</span>' : '') + '</div>';
          }).join('') + '</div>';
        });
      });
      el.innerHTML = h + '</div>';
    };

    var sg = document.getElementById('schedGrid');
    if (sg) sg.addEventListener('click', function (ev) {
      var b = ev.target.closest('.cal-ag-setup'); if (!b) return;
      if (typeof window.marcarSetup === 'function') window.marcarSetup(b.getAttribute('data-sala'));
    });
  })();

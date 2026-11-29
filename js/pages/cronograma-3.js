/* [v9.0] Bloco movido da página para um arquivo estático. */
    import { initializeApp }               from "https://www.gstatic.com/firebasejs/11.6.0/firebase-app.js";
    import { getAuth, onAuthStateChanged }  from "https://www.gstatic.com/firebasejs/11.6.0/firebase-auth.js";
    import { getDatabase, ref, get, set, onValue, push, update, query, orderByKey, startAt, endAt, limitToLast } from "https://www.gstatic.com/firebasejs/11.6.0/firebase-database.js";

    const _app  = initializeApp(window.FIREBASE_CONFIG);
    const _auth = getAuth(_app);
    const _db   = getDatabase(_app);
    window.initFirebaseUtils(_db, ref, get);

    window.salvarAgendaFirebaseSDK = payload => set(ref(_db, 'crono/agenda'), payload);
    window.fbSet = (path, data) => set(ref(_db, path), data);

    // Cleanup de listeners ao sair
    const _unsubs = [];
    // [v1.7] listeners ligados ao login: só existem com usuário autenticado e são refeitos (sem duplicar) a cada mudança de sessão
    const _authUnsubs = [];
    const _onA = (r, cb, errCb) => { const u = onValue(r, cb, e => { if (errCb) errCb(e); else console.warn('[cronograma] leitura negada/erro:', e && e.code); }); _authUnsubs.push(u); return u; };
    window.addEventListener('beforeunload', () => _unsubs.concat(_authUnsubs).forEach(fn => { try { fn(); } catch(e){} }));
    const _on = (r, cb) => { const u = onValue(r, cb); _unsubs.push(u); return u; };
    // [v1.1 cal] leitura do calendário por mês (faixa de chaves AAAA-MM-DD de crono/dias), com callback de erro
    window.calFbEscutarMes = (ym, cb, errCb) => {
      const q = query(ref(_db, 'crono/dias'), orderByKey(), startAt(ym + '-01'), endAt(ym + '-31'));
      const u = onValue(q, s => cb(s.val() || {}), e => { if (errCb) errCb(e); });
      _unsubs.push(u); return u;
    };

    // [v1.7] cadastro central — escrita só do admin (crono/medicos também é só admin)
    const _ccBase = () => { const u = _auth.currentUser; return u ? { u, quem: String(sessionStorage.getItem('usuario') || u.email || '').slice(0, 120), agora: Date.now() } : null; };
    const _ccNomeOk = n => n.length >= 3 && n.length <= 120 && !/[0-9]{3}[.]?[0-9]{3}[.]?[0-9]{3}/.test(n);
    const _ccEsp = e => { e = String(e || '').trim(); return (e && e.length <= 80 && !/[0-9]{9}/.test(e)) ? e : ''; };
    window.cronCentralNovoMedico = (nid, obj) => {
      const c = _ccBase(); if (!c) return null;
      const nome = (String(obj.nome || '') + (obj.sobrenome ? ' ' + obj.sobrenome : '')).trim();
      if (!_ccNomeOk(nome)) return null;
      // [v10.5] antes de criar, procura a ficha que já existe (era a origem das fichas repetidas)
      const P = window._pessoasCentral;
      if (P && window.medCentral) {
        const achado = window.medCentral.buscarPorNome(P, nome);
        let usar = achado.iguais.length === 1 ? achado.iguais[0] : '';
        if (!achado.iguais.length) usar = achado.parecidos.find(k => confirm('Já existe no cadastro de médicos: "' + (P[k].nomeCompleto || P[k].nomeExibicao) + '".\n\nÉ a mesma pessoa que "' + nome + '"?\n\nOK = é a mesma (usa a ficha existente)\nCancelar = é outra pessoa')) || '';
        if (usar) {
          obj.pessoaId = usar;
          const up = {}, atual = P[usar]; up['crono/medicos/' + nid] = obj;
          if (!(atual.legado && atual.legado.cronoMedicoId)) up['pessoas/' + usar + '/legado/cronoMedicoId'] = String(nid).slice(0, 80);
          const esp = _ccEsp(obj.especialidade); if (esp && !atual.especialidade) up['pessoas/' + usar + '/especialidade'] = esp;
          up['pessoas/' + usar + '/atualizadoEm'] = c.agora; up['pessoas/' + usar + '/atualizadoPor'] = c.quem; up['pessoas/' + usar + '/atualizadoPorUid'] = c.u.uid;
          return update(ref(_db), up).then(() => true).catch(e => { delete obj.pessoaId; toast('Não foi possível salvar: ' + ((e && (e.code || e.message)) || 'erro'), 'error'); return false; });
        }
        if (achado.iguais.length > 1) {   // já há fichas repetidas: não cria mais uma
          toast('Há mais de uma ficha com este nome. Una em Pessoas; o médico foi salvo só no cronograma.', 'info');
          return update(ref(_db), { ['crono/medicos/' + nid]: obj }).then(() => true).catch(e => { toast('Não foi possível salvar: ' + ((e && (e.code || e.message)) || 'erro'), 'error'); return false; });
        }
      }
      const pid = push(ref(_db, 'pessoas')).key;
      obj.pessoaId = pid;
      const p = { nomeCompleto: nome, nomeExibicao: nome, categoria: 'medico', ativo: obj.ativo !== false, legado: { cronoMedicoId: String(nid).slice(0, 80) },
        criadoEm: c.agora, criadoPor: c.quem, criadoPorUid: c.u.uid, atualizadoEm: c.agora, atualizadoPor: c.quem, atualizadoPorUid: c.u.uid };
      const esp = _ccEsp(obj.especialidade); if (esp) p.especialidade = esp;
      const up = {}; up['crono/medicos/' + nid] = obj; up['pessoas/' + pid] = p;
      return update(ref(_db), up).then(() => true).catch(e => { delete obj.pessoaId; toast('Não foi possível salvar: ' + ((e && (e.code || e.message)) || 'erro'), 'error'); return false; });
    };
    window.cronCentralAtualizar = (ant, obj) => {
      const c = _ccBase(); if (!c || !ant || !ant.pessoaId) return;
      const nm = o => (String(o.nome || '') + (o.sobrenome ? ' ' + o.sobrenome : '')).trim();
      const up = {}, pid = ant.pessoaId; let mudou = false;
      if (nm(obj) !== nm(ant) && _ccNomeOk(nm(obj))) { up['pessoas/' + pid + '/nomeCompleto'] = nm(obj); up['pessoas/' + pid + '/nomeExibicao'] = nm(obj); mudou = true; }
      const esp = _ccEsp(obj.especialidade); if (esp && esp !== String(ant.especialidade || '').trim()) { up['pessoas/' + pid + '/especialidade'] = esp; mudou = true; }
      if (!mudou) return;
      up['pessoas/' + pid + '/atualizadoEm'] = c.agora; up['pessoas/' + pid + '/atualizadoPor'] = c.quem; up['pessoas/' + pid + '/atualizadoPorUid'] = c.u.uid;
      update(ref(_db), up).catch(e => toast('Médico salvo no cronograma, mas o cadastro central não foi atualizado (' + ((e && (e.code || e.message)) || 'erro') + ').', 'info'));
    };

    // [v1.3] leitores genéricos do cronograma (medicos, coleta, histórico)
    window.cronFbOn = (path, cb, errCb) => {
      const u = onValue(ref(_db, path), s => cb(s.val()), e => { if (errCb) errCb(e); });
      _unsubs.push(u); return u;
    };
    window.cronFbUpdate = up => update(ref(_db), up);   // [v2.2] importação das grades: grava tudo de uma vez
    window.cronFbDias = (de, ate) => get(query(ref(_db, 'crono/dias'), orderByKey(), startAt(de), endAt(ate))).then(s => s.val() || {});   // [v2.4] leitura atual antes de gerar datas
    window.cronFbUltimos = (path, n, cb, errCb) => {
      const u = onValue(query(ref(_db, path), orderByKey(), limitToLast(n)), s => cb(s.val() || {}), e => { if (errCb) errCb(e); });
      _unsubs.push(u); return u;
    };

    onAuthStateChanged(_auth, async user => {
      _authUnsubs.splice(0).forEach(fn => { try { fn(); } catch(e){} });   // [v1.7]
      if (!user) { window._pessoasCentral = null; voltarAoLogin(); return; }   // [v1.7] sem sessão: não abre listeners; volta ao login
      // [v2.1] Mesmo perfil da vitrine. Configuração permanece exclusiva de admin.
      let perfil;
      try { perfil = (await get(ref(_db, 'admin/usuarios/' + user.uid))).val() || {}; }
      catch (e) { console.warn('[cronograma] acesso:', e); irPara('../login.html'); return; }
      if (_auth.currentUser?.uid !== user.uid) return;
      const perms = perfil.perms || {};
      if (!perms.admin && !perms.cronograma) { irPara('../login.html'); return; }
      window.calIsAdmin = perms.admin === true;
      const nome = perfil.nomeCompleto || (user.email || user.uid).split('@')[0];
      sessionStorage.setItem('usuario', nome);
      sessionStorage.setItem('primeiroNome', nome.split(' ')[0]);
      sessionStorage.setItem('uid', user.uid);
      sessionStorage.setItem('email', user.email || '');
      sessionStorage.setItem('perms', JSON.stringify(perms));
      set(ref(_db, 'admin_logs/' + Date.now()), { tipo:'info', msg:(user.email||user.uid)+' acessou o Cronograma', ts:new Date().toISOString() }).catch(()=>{});
      carregarLogoGlobal(['#headerLogo']);

      // 1. Agenda semanal
      _onA(ref(_db, 'crono/agenda'), snap => {
        const d = snap.val();
        if (d && typeof d === 'object') {
          if (!window.AGENDA) window.AGENDA = {};
          ['Segunda','Terça','Quarta','Quinta','Sexta','Sábado'].forEach(dia => {
            if (Array.isArray(d[dia]) && d[dia].length) window.AGENDA[dia] = d[dia];
          });
          if (typeof window.renderAgenda === 'function') window.renderAgenda();
          if (typeof window.renderSemana === 'function') window.renderSemana();
          if (typeof window.updStats    === 'function') window.updStats();
        }
      });

      // [v1.7] cadastro central de pessoas (só leitura; sem permissão = segue só com a lista fixa)
      const _pesMudou = () => { if (typeof window.cronPessoasMudou === 'function') window.cronPessoasMudou(); };   // [v2.4]
      _onA(ref(_db, 'pessoas'), snap => { window._pessoasCentral = snap.val() || {}; _pesMudou(); }, () => { window._pessoasCentral = null; _pesMudou(); });

      // 2. Setup salas
      _onA(ref(_db, `operacao/setup/${window.TK_FB}`), snap => {
        window.setupDone = snap.val() || {};
        if (typeof window.renderAgenda === 'function') window.renderAgenda();
        if (typeof window.updStats     === 'function') window.updStats();
      });

      // 3. Notas
      _onA(ref(_db, `operacao/notas/${window.TK_FB}`), snap => {
        window.notas = snap.val() || [];
        if (typeof window.renderNotas === 'function') window.renderNotas();
        if (typeof window.updStats    === 'function') window.updStats();
      });

      // 4. Checklist status
      _onA(ref(_db, `operacao/checklist_status/${window.TK_FB}`), snap => {
        window.cliStatus = snap.val() || {};
        if (typeof window.renderCli === 'function') window.renderCli();
      });

      // 5. Checklist itens customizados
      _onA(ref(_db, `operacao/checklist_items`), snap => {
        const custom = snap.val() || [];
        window.CLI = window.CLI.filter(c => !c.id.startsWith('custom_'));
        custom.forEach(item => window.CLI.push(item));
        if (typeof window.renderCli === 'function') window.renderCli();
      });

      if (typeof window.calAbrir === 'function') window.calAbrir();
      if (typeof window.cronAplicarPerfil === 'function') window.cronAplicarPerfil();
      if (new URLSearchParams(location.search).get('gerar') === '1' && typeof window.abrirGen === 'function') window.abrirGen();
    });

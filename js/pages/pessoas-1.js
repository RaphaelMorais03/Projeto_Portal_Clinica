/* [v9.0] Bloco movido da página para um arquivo estático. */
    import { initializeApp } from "https://www.gstatic.com/firebasejs/11.6.0/firebase-app.js";
    import { getAuth, onAuthStateChanged } from "https://www.gstatic.com/firebasejs/11.6.0/firebase-auth.js";
    import { getDatabase, ref, get, push, update } from "https://www.gstatic.com/firebasejs/11.6.0/firebase-database.js";

    const app = initializeApp(window.FIREBASE_CONFIG);
    const auth = getAuth(app);
    const db = getDatabase(app);

    /* ───────── utilidades ───────── */
    const dg = s => String(s == null ? '' : s).replace(/\D/g, '');
    const norm = s => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()
      .replace(/\b(dr|dra|prof|profa)\b\.?/g, ' ').replace(/[^a-z ]/g, ' ').replace(/\s+/g, ' ').trim();
    const mask = c => { c = dg(c); return c.length === 11 ? c.slice(0, 3) + '.***.***-' + c.slice(9) : (c ? 'CPF inválido' : '—'); };
    const cpfValido = c => { c = dg(c); return c.length === 11 && (typeof window.validarCPF !== 'function' || window.validarCPF(c)); };
    const lerRef = async p => { const s = await get(ref(db, p)); return s.exists() ? s.val() : null; };
    const lista = v => !v ? [] : (Array.isArray(v) ? v : Object.keys(v).map(k => v[k])).filter(Boolean);

    /* ───────── leitura das fontes (todas SOMENTE LEITURA) ───────── */
    /* [v1.0] lista fixa de profissionais embutida no fechamento.html (fallback do Fechamento). Lida do próprio arquivo para não duplicar CPFs em outro código. */
    async function lerListaFixa() {
      try {
        const r = await fetch('fechamento.html', { cache: 'no-store' }); if (!r.ok) throw new Error('HTTP ' + r.status);
        const t = await r.text(); const i = t.indexOf('const baseProfissionais'); if (i < 0) return { itens: [], erro: 'bloco não encontrado' };
        const j = t.indexOf('];', i); const bloco = t.slice(i, j);
        const out = []; const re = /\{\s*nome:\s*'((?:[^'\\]|\\.)*)'\s*,\s*documento:\s*'([^']*)'/g; let m;
        while ((m = re.exec(bloco))) out.push({ nome: m[1].replace(/\\'/g, "'"), cpf: dg(m[2]) });
        return { itens: out, erro: '' };
      } catch (e) { return { itens: [], erro: e.message }; }
    }

    /* ───────── agrupamento ───────── */
    let REL = null;
    function agrupar(fontes) {
      const pai = {};
      const f = x => { while (pai[x] !== x) { pai[x] = pai[pai[x]]; x = pai[x]; } return x; };
      const nodo = x => { if (!(x in pai)) pai[x] = x; return x; };
      const une = (a, b) => { a = f(nodo(a)); b = f(nodo(b)); if (a !== b) pai[b] = a; };
      const regs = []; let seq = 0;
      const add = (fonte, nome, cpf, extra) => {
        const r = Object.assign({ fonte, nome: String(nome || '').trim(), cpf: dg(cpf) }, extra || {});
        r.no = r.cpf.length ? 'c:' + r.cpf : 'n:' + (seq++) + ':' + norm(r.nome);
        nodo(r.no); regs.push(r); return r;
      };
      fontes.admin.forEach(p => add('admin', p.nome, p.documento, { chave: p._k, crm: p.crm, esp: p.especialidade, regime: p.regime, email: p.email })); // [v1.1] email para pessoas_financeiro
      fontes.extras.forEach(e => { const r = add('extra', e.nome, e.documento, { regime: e.regime, temPix: !!e.chavePix, chavePix: e.chavePix }); if (dg(e.overrideCpf) && dg(e.overrideCpf) !== r.cpf) { nodo('c:' + dg(e.overrideCpf)); une(r.no, 'c:' + dg(e.overrideCpf)); r.override = dg(e.overrideCpf); } });
      fontes.fixa.forEach(p => add('fixa', p.nome, p.cpf));
      Object.keys(fontes.hist || {}).forEach(c => add('hist', fontes.hist[c].nome, c, { n: fontes.hist[c].n }));
      const apag = new Set(fontes.apagados.map(dg));
      const gr = {};
      regs.forEach(r => { const k = f(r.no); (gr[k] = gr[k] || { regs: [], cpfs: new Set(), fontes: new Set(), repasses: 0, nomes: [] }); const g = gr[k]; g.regs.push(r); if (r.cpf) g.cpfs.add(r.cpf); if (r.override) g.cpfs.add(r.override); g.fontes.add(r.fonte); if (r.n) g.repasses += r.n; });
      const ordem = ['extra', 'admin', 'fixa', 'hist'];
      const out = Object.keys(gr).map((k, i) => {
        const g = gr[k];
        g.nomeExib = (ordem.map(o => g.regs.find(r => r.fonte === o && r.nome)).find(Boolean) || { nome: '(sem nome)' }).nome;
        g.nomes = Array.from(new Set(g.regs.map(r => r.nome).filter(Boolean)));
        g.apagado = Array.from(g.cpfs).some(c => apag.has(c)) && !g.fontes.has('extra'); // [v1.2] cadastro extra nunca é filtrado pela lista de apagados no Fechamento: quem tem extra continua visível, então não é 'apagado'
        g.naLista = !g.apagado && (g.fontes.has('admin') || g.fontes.has('extra'));
        g.cpfPrincipal = (g.regs.find(r => r.fonte === 'extra' && r.cpf) || g.regs.find(r => r.cpf) || {}).cpf || '';
        g.cpfInvalido = g.cpfs.size ? Array.from(g.cpfs).some(c => !cpfValido(c)) && !Array.from(g.cpfs).some(cpfValido) : true;
        g.crono = []; g.cronoTipo = ''; g.cronoCand = [];
        g.id = 'g' + i; g.flags = [];
        return g;
      });
      return out;
    }

    function compativel(m, nomeGrupo) {
      const pn = norm(m.nome).split(' ')[0]; const sob = norm(m.sobrenome).split(' ').filter(Boolean);
      const t = norm(nomeGrupo).split(' ').filter(Boolean); if (!pn || t[0] !== pn) return false;
      if (!sob.length) return true;
      const resto = t.slice(1);
      return resto.indexOf(sob[0]) >= 0 || resto.some(w => sob[0].length === 1 && w.charAt(0) === sob[0]);
    }

    function ligarCrono(grupos, crono) {
      const semPar = [];
      const porNome = {}; grupos.forEach(g => g.nomes.forEach(n => { const k = norm(n); (porNome[k] = porNome[k] || new Set()).add(g); }));
      Object.keys(crono || {}).forEach(id => {
        const m = Object.assign({ _id: id }, crono[id]); const full = norm((m.nome || '') + ' ' + (m.sobrenome || ''));
        const exatos = porNome[full] ? Array.from(porNome[full]) : [];
        if (exatos.length === 1) { exatos[0].crono.push(m); exatos[0].cronoTipo = exatos[0].cronoTipo || 'identico'; return; }
        if (exatos.length > 1) { exatos.forEach(g => { g.crono.push(m); g.cronoTipo = 'ambiguo'; }); return; }
        const cands = grupos.filter(g => g.nomes.some(n => compativel(m, n)));
        if (cands.length) { cands.forEach(g => { g.cronoCand.push(m); if (!g.cronoTipo) g.cronoTipo = 'parecido'; }); return; }
        semPar.push(m);
      });
      return semPar;
    }

    function sinalizar(grupos) {
      const nomes = {}; grupos.forEach(g => { const k = norm(g.nomeExib); (nomes[k] = nomes[k] || []).push(g); });
      grupos.forEach(g => {
        if (g.cpfInvalido) g.flags.push('invalido');
        if ((nomes[norm(g.nomeExib)] || []).length > 1) g.flags.push('duplicado');
        if (g.cronoTipo === 'ambiguo' || g.cronoTipo === 'parecido') g.flags.push('revisar');
        g.lote = g.cronoTipo === 'identico' && g.crono.length === 1 && g.naLista && !g.flags.length;
        g.fora = !g.naLista && !g.apagado;
        g.semAgenda = !g.crono.length && !g.cronoCand.length;
      });
    }

    /* ───────── [v1.1] cadastro central: marca quem já está em pessoas/{pid} ───────── */
    function marcarCadastrados(grupos, pes, pfin) {
      const porCpf = {}, porCrono = {};
      Object.keys(pfin || {}).forEach(pid => { const f = pfin[pid] || {}; if (f.documento) porCpf[dg(f.documento)] = pid; Object.keys(f.cpfsLegados || {}).forEach(k => { porCpf[dg(f.cpfsLegados[k])] = pid; }); });
      Object.keys(pes || {}).forEach(pid => { const l = (pes[pid] || {}).legado || {}; if (l.cronoMedicoId) porCrono[l.cronoMedicoId] = pid; });
      grupos.forEach(g => {
        g.pessoaId = '';
        const c = Array.from(g.cpfs).find(x => porCpf[x]); if (c) g.pessoaId = porCpf[c];
        if (!g.pessoaId) { const m = g.crono.concat(g.cronoCand).find(x => x.pessoaId || porCrono[x._id]); if (m) g.pessoaId = m.pessoaId || porCrono[m._id]; }
      });
    }

    /* cronograma que seria vinculado: só quando há UM único médico de agenda e ele ainda não tem pessoaId */
    function medicoParaVincular(g) {
      const c = g.cronoTipo === 'identico' ? g.crono : (g.cronoTipo === 'parecido' ? g.cronoCand : []);
      return (c.length === 1 && !c[0].pessoaId) ? c[0] : null;
    }

    /* monta o que seria gravado (nada é enviado aqui) */
    function montarCadastro(g, m, pid) {
      const u = auth.currentUser, agora = Date.now(), quem = String(u.email || '').slice(0, 120);
      const nome = String(g.nomeExib || '').trim();
      const reg = fonte => g.regs.find(r => r.fonte === fonte);
      const adm = reg('admin') || {}, ext = reg('extra') || {};
      const p = { nomeCompleto: nome, nomeExibicao: nome, categoria: 'medico', ativo: !g.apagado && !(m && m.ativo === false),
        criadoEm: agora, criadoPor: quem, criadoPorUid: u.uid, atualizadoEm: agora, atualizadoPor: quem, atualizadoPorUid: u.uid };
      const esp = String(adm.esp || (m && m.especialidade) || '').slice(0, 80); if (esp) p.especialidade = esp;
      const crm = String(adm.crm || '').slice(0, 20); if (crm && !/[0-9]{9}/.test(crm)) p.crm = crm;
      const leg = {}; if (adm.chave) leg.adminProfKey = String(adm.chave).slice(0, 80); if (m) leg.cronoMedicoId = String(m._id).slice(0, 80);
      if (Object.keys(leg).length) p.legado = leg;
      const f = { atualizadoEm: agora, atualizadoPor: quem, atualizadoPorUid: u.uid }; let temFin = false;
      const doc = /^[0-9]{11}$/.test(g.cpfPrincipal) ? g.cpfPrincipal : '';
      if (doc) { f.documento = doc; temFin = true; }
      const outros = Array.from(g.cpfs).filter(c => c !== doc && /^[0-9]{11}$/.test(c)); if (outros.length) { f.cpfsLegados = outros; temFin = true; }
      const pix = String(ext.chavePix || '').slice(0, 140); if (pix) { f.chavePix = pix; temFin = true; }
      const rg = String(ext.regime || adm.regime || '').slice(0, 40); if (rg) { f.regime = rg; temFin = true; }
      const em = String(adm.email || '').slice(0, 120); if (/^[^@ ]+@[^@ ]+$/.test(em)) { f.email = em; temFin = true; }
      const up = {}; up['pessoas/' + pid] = p; if (temFin) up['pessoas_financeiro/' + pid] = f;
      if (m) up['crono/medicos/' + m._id + '/pessoaId'] = pid; /* único campo acrescentado no cronograma; nada é sobrescrito */
      return up;
    }
    const nomeOk = n => String(n || '').trim().length >= 3 && String(n).trim().length <= 120 && !/[0-9]{3}[.]?[0-9]{3}[.]?[0-9]{3}/.test(n);

    async function cadastrarGrupos(gs, simular) {
      const out = { ok: 0, vinc: 0, pulados: [], erros: [] };
      for (const g of gs) {
        if (g.pessoaId) { out.pulados.push(g.nomeExib + ' (já cadastrado)'); continue; }
        if (!nomeOk(g.nomeExib)) { out.pulados.push(g.nomeExib + ' (nome inválido para o cadastro)'); continue; }
        const m = medicoParaVincular(g);
        const pid = push(ref(db, 'pessoas')).key; /* só gera o ID; não grava */
        const up = montarCadastro(g, m, pid);
        if (simular) { out.ok++; if (m) out.vinc++; continue; }
        try {
          await update(ref(db), up);
          g.pessoaId = pid; out.ok++; if (m) { out.vinc++; m.pessoaId = pid; }
        } catch (e) { out.erros.push(g.nomeExib + ': ' + (e.code || e.message)); }
      }
      return out;
    }
    function mostrarResultado(o, simular, titulo) {
      const box = document.getElementById('resultado'); box.style.display = 'block';
      box.innerHTML = '<b>' + esc(titulo) + (simular ? ' — SIMULAÇÃO, nada foi gravado' : '') + '</b><div class="help" style="margin-top:6px;">' +
        (simular ? 'Seriam criados: ' : 'Criados: ') + o.ok + ' · Vínculos no cronograma: ' + o.vinc + ' · Pulados: ' + o.pulados.length + ' · Erros: ' + o.erros.length + '</div>' +
        (o.pulados.length ? '<div class="help">Pulados: ' + esc(o.pulados.join('; ')) + '</div>' : '') +
        (o.erros.length ? '<div class="help" style="color:#991b1b;">Erros: ' + esc(o.erros.join('; ')) + '</div>' : '');
    }
    window.pesCadastrarLote = async function () {
      if (!REL) return; const simular = document.getElementById('chkSimular').checked;
      const gs = REL.grupos.filter(g => g.lote && !g.pessoaId);
      if (!gs.length) { toast('Nenhum cadastro pronto para o lote.', 'info'); return; }
      if (!simular && !confirm('Cadastrar ' + gs.length + ' pessoas na central?\n\nGrava pessoas/ e pessoas_financeiro/ e acrescenta pessoaId nos médicos do cronograma. Nada existente é alterado ou apagado.\n\nConfirma?')) return;
      const b = document.getElementById('btnLote'); b.disabled = true;
      const o = await cadastrarGrupos(gs, simular); b.disabled = false;
      mostrarResultado(o, simular, 'Lote: nome idêntico no cronograma'); toast(simular ? 'Simulação concluída' : 'Lote concluído', o.erros.length ? 'error' : 'success'); pesRender();
    };
    window.pesCadastrarUm = async function (id) {
      if (!REL) return; const g = REL.grupos.find(x => x.id === id); if (!g || g.pessoaId) return;
      const simular = document.getElementById('chkSimular').checked, m = medicoParaVincular(g);
      const avisos = (g.flags.length ? '\nSinais: ' + g.flags.join(', ') : '') + (g.cronoCand.length && !m ? '\nSem vínculo automático com o cronograma (mais de um candidato ou nenhum).' : '');
      const txt = (simular ? '[SIMULAÇÃO] ' : '') + 'Cadastrar "' + g.nomeExib + '" na central?' + (m ? '\nVincular ao médico do cronograma: ' + (m.nome + ' ' + (m.sobrenome || '')).trim() : '') + avisos;
      if (!confirm(txt)) return;
      const o = await cadastrarGrupos([g], simular); mostrarResultado(o, simular, g.nomeExib);
      toast(simular ? 'Simulação concluída' : (o.erros.length ? 'Erro ao gravar' : 'Cadastrado'), o.erros.length ? 'error' : 'success'); pesRender();
    };

    /* ───────── geração ───────── */
    window.pesGerar = async function () {
      const btn = document.getElementById('btnGerar'); btn.disabled = true; btn.innerHTML = '<i class="fas fa-spinner fa-spin"></i> Lendo fontes…';
      const avisos = []; REL = null;
      try {
        const falhas = []; const tenta = async (p) => { try { return await lerRef(p); } catch (e) { falhas.push(p + ' (' + (e.code || e.message) + ')'); return null; } };
        const [adm, ext, apag, crono, pes, pfin] = await Promise.all([tenta('admin/profissionais'), tenta('fechamento/profissionais_extras'), tenta('fechamento/profissionais_apagados'), tenta('crono/medicos'), tenta('pessoas'), tenta('pessoas_financeiro')]);
        const fixa = await lerListaFixa(); if (fixa.erro) avisos.push('Lista fixa do Fechamento não foi lida (' + esc(fixa.erro) + '). O relatório segue sem ela.');
        let hist = {};
        if (document.getElementById('chkHist').checked) {
          const reg = await tenta('fechamento/registros');
          lista(reg).forEach(r => { const p = r.profissional || {}; const c = dg(p.documento); if (!c) return; (hist[c] = hist[c] || { nome: p.nome, n: 0 }).n++; });
        }
        if (falhas.length) avisos.push('Sem permissão ou erro ao ler: ' + esc(falhas.join('; ')));
        const fontes = {
          admin: adm ? Object.keys(adm).map(k => Object.assign({ _k: k }, adm[k])).filter(p => p && p.nome) : [],
          extras: lista(ext).filter(e => e && e.nome), apagados: lista(apag), fixa: fixa.itens, hist
        };
        const grupos = agrupar(fontes); const semPar = ligarCrono(grupos, crono || {}); sinalizar(grupos); marcarCadastrados(grupos, pes, pfin); // [v1.1]
        REL = { grupos, semPar, fontes, pes: pes || {}, cronoTotal: Object.keys(crono || {}).length, comHist: !!document.getElementById('chkHist').checked };
        document.getElementById('btnCsv').disabled = false; document.getElementById('barCad').style.display = 'flex';
      } catch (e) { avisos.push('Erro: ' + esc(e.message || e)); toast('Erro ao gerar o relatório', 'error'); }
      btn.disabled = false; btn.innerHTML = '<i class="fas fa-play"></i> Gerar relatório';
      document.getElementById('avisos').innerHTML = avisos.map(a => '<div class="note">' + a + '</div>').join('');
      pesRender();
    };

    function tagsFontes(g) {
      const nm = { admin: ['Admin', 't-info'], extra: ['Fechamento', 't-info'], fixa: ['Lista fixa', 't-mut'], hist: ['Histórico', 't-mut'] };
      return Array.from(g.fontes).map(f => '<span class="tag ' + nm[f][1] + '">' + nm[f][0] + '</span>').join('');
    }
    function tagCrono(g) {
      if (g.cronoTipo === 'identico') return '<span class="tag t-ok">Nome idêntico</span> ' + esc(g.crono.map(m => (m.nome + ' ' + m.sobrenome).trim()).join(', '));
      if (g.cronoTipo === 'ambiguo') return '<span class="tag t-bad">Ambíguo</span> ' + esc(g.crono.map(m => (m.nome + ' ' + m.sobrenome).trim()).join(', '));
      if (g.cronoTipo === 'parecido') return '<span class="tag t-warn">Parecido</span> ' + esc(g.cronoCand.map(m => (m.nome + ' ' + m.sobrenome).trim()).join(', '));
      return '<span class="tag t-mut">Sem agenda</span>';
    }
    function tagsSit(g) {
      let h = g.naLista ? '<span class="tag t-ok">Na lista do Fechamento</span>' : '';
      if (g.apagado) h += '<span class="tag t-bad">Apagado no Fechamento</span>';
      if (g.fora) h += '<span class="tag t-warn">Fora da lista atual</span>';
      if (g.flags.indexOf('invalido') >= 0) h += '<span class="tag t-bad">CPF inválido</span>';
      if (g.flags.indexOf('duplicado') >= 0) h += '<span class="tag t-warn">Mesmo nome, CPF diferente</span>';
      if (g.lote) h += '<span class="tag t-info">Pronto p/ confirmar</span>';
      return h;
    }

    window.pesRender = function () {
      const card = document.getElementById('cardTab');
      if (!REL) { card.style.display = 'none'; document.getElementById('kpis').innerHTML = ''; return; }
      const G = REL.grupos;
      const n = fn => G.filter(fn).length;
      document.getElementById('kpis').innerHTML = [
        [G.length, 'Pessoas distintas (por CPF)'],
        [REL.fontes.admin.length + ' / ' + REL.fontes.extras.length + ' / ' + REL.fontes.fixa.length, 'Admin / Fechamento / Lista fixa'],
        [REL.cronoTotal, 'Médicos no Cronograma'],
        [n(g => g.lote && !g.pessoaId), 'Prontos p/ confirmar'],
        [n(g => !!g.pessoaId), 'Já cadastrados'],
        [n(g => g.flags.length), 'Para revisar'],
        [n(g => g.fora), 'Fora da lista atual'],
        [n(g => g.apagado), 'Apagados'],
        [REL.semPar.length, 'Agenda sem par']
      ].map(k => '<div class="kpi"><b>' + esc(k[0]) + '</b><span>' + esc(k[1]) + '</span></div>').join('');
      const q = norm(document.getElementById('fBusca').value), fl = document.getElementById('fFiltro').value;
      const filtro = {
        '': () => true, lote: g => g.lote, revisar: g => g.flags.length > 0, fora: g => g.fora, apagado: g => g.apagado, semagenda: g => g.semAgenda
      }[fl];
      const vis = G.filter(g => filtro(g) && (!q || g.nomes.some(nm => norm(nm).indexOf(q) >= 0))).sort((a, b) => a.nomeExib.localeCompare(b.nomeExib, 'pt'));
      document.getElementById('contador').textContent = vis.length + ' de ' + G.length;
      document.getElementById('tbody').innerHTML = vis.length ? vis.map(g =>
        '<tr><td><b>' + esc(g.nomeExib) + '</b>' + (g.nomes.length > 1 ? '<div class="help">também: ' + esc(g.nomes.filter(x => x !== g.nomeExib).join(' · ')) + '</div>' : '') + '</td>' +
        '<td class="mono">' + esc(mask(g.cpfPrincipal)) + (g.cpfs.size > 1 ? '<div class="help">' + g.cpfs.size + ' CPFs ligados</div>' : '') + '</td>' +
        '<td>' + tagsFontes(g) + '</td><td>' + tagCrono(g) + '</td>' +
        '<td>' + (REL.comHist ? (g.repasses || 0) : '—') + '</td><td>' + tagsSit(g) + '</td><td>' + (g.pessoaId ? '<span class="tag t-ok">Cadastrado</span>' : '<button class="btn-s" style="padding:5px 10px;font-size:11px;" onclick="pesCadastrarUm(\'' + esc(g.id) + '\')">Cadastrar</button>') + '</td></tr>').join('')
        : '<tr><td colspan="7" class="empty">Nada neste filtro.</td></tr>';
      card.style.display = 'block';
      const sp = document.getElementById('cardCronoSemPar');
      sp.style.display = REL.semPar.length ? 'block' : 'none';
      document.getElementById('semPar').innerHTML = REL.semPar.map(m => '<div>' + esc(((m.nome || '') + ' ' + (m.sobrenome || '')).trim()) + (m.especialidade ? ' · ' + esc(m.especialidade) : '') + '</div>').join('');
    };

    /* CSV (CPF mascarado; células que começam com = + - @ são neutralizadas) */
    const csvCel = v => { let s = String(v == null ? '' : v); if (/^[=+\-@]/.test(s)) s = "'" + s; return '"' + s.replace(/"/g, '""') + '"'; };
    window.pesCsv = function () {
      if (!REL) return;
      const cab = ['Pessoa', 'CPF (mascarado)', 'Fontes', 'Cronograma', 'Repasses', 'Na lista do Fechamento', 'Apagado', 'Sinais'];
      const linhas = REL.grupos.slice().sort((a, b) => a.nomeExib.localeCompare(b.nomeExib, 'pt')).map(g => [
        g.nomeExib, mask(g.cpfPrincipal), Array.from(g.fontes).join('+'),
        (g.cronoTipo || 'sem agenda') + (g.crono.length ? ': ' + g.crono.map(m => (m.nome + ' ' + m.sobrenome).trim()).join(', ') : (g.cronoCand.length ? ': ' + g.cronoCand.map(m => (m.nome + ' ' + m.sobrenome).trim()).join(', ') : '')),
        REL.comHist ? g.repasses : '', g.naLista ? 'sim' : 'não', g.apagado ? 'sim' : 'não', g.flags.join(',') + (g.lote ? ' pronto' : '') + (g.fora ? ' fora-da-lista' : '')
      ]);
      const csv = '﻿' + [cab].concat(linhas).map(l => l.map(csvCel).join(';')).join('\r\n');
      const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
      a.download = 'relatorio-associacao-pessoas.csv'; document.body.appendChild(a); a.click(); a.remove();
    };

    /* ───────── consulta pessoas/{pid} ───────── */
    window.pesCarregarCentral = async function () {
      const msg = document.getElementById('centralMsg'), tb = document.getElementById('tbCentral'); msg.innerHTML = ''; tb.innerHTML = '';
      try {
        const v = await lerRef('pessoas');
        const itens = v ? Object.keys(v).map(k => Object.assign({ _k: k }, v[k])) : [];
        if (!itens.length) { msg.innerHTML = '<div class="empty">Nenhuma pessoa cadastrada ainda.</div>'; return; }
        tb.innerHTML = itens.sort((a, b) => String(a.nomeCompleto).localeCompare(String(b.nomeCompleto), 'pt')).map(p =>
          '<tr><td><b>' + esc(p.nomeExibicao || p.nomeCompleto) + '</b></td><td>' + esc(p.categoria) + '</td><td>' + esc((p.medico && p.medico.especialidade) || p.especialidade || '') + '</td><td>' +
          (p.ativo === false ? '<span class="tag t-mut">Inativo</span>' : '<span class="tag t-ok">Ativo</span>') + '</td><td class="mono">' + esc(p._k) + '</td><td style="white-space:nowrap;"><button class="btn-s" style="padding:5px 10px;font-size:12px;" onclick="pesEditar(\'' + esc(p._k) + '\')"><i class="fas fa-pen"></i> Editar</button> <button class="btn-s" style="padding:5px 10px;font-size:12px;" onclick="pesMesclar(\'' + esc(p._k) + '\')"><i class="fas fa-code-merge"></i> Mesclar</button></td></tr>').join('');
        CENTRAL = v || {};   // [v1.3]
      } catch (e) {
        msg.innerHTML = '<div class="note">' + (/permission/i.test(e.code || e.message) ? 'Ainda sem permissão para ler <span class="mono">pessoas</span>: as Rules desse nó ainda não foram publicadas.' : 'Erro: ' + esc(e.message)) + '</div>';
      }
    };


    /* ───────── [v1.3] editar e mesclar (só admin; sem apagar nada) ───────── */
    let CENTRAL = {};
    const eu = () => { const u = auth.currentUser; return { uid: u.uid, quem: String(u.email || '').slice(0, 120), agora: Date.now() }; };
    const abrirModal = h => { document.getElementById('modalPesBox').innerHTML = h; document.getElementById('modalPes').classList.add('open'); };
    window.pesFecharModal = () => document.getElementById('modalPes').classList.remove('open');
    const cpfLike = t => /[0-9]{3}[.]?[0-9]{3}[.]?[0-9]{3}/.test(t);   // mesma checagem das Rules
    const nomeDe = p => (p && (p.nomeExibicao || p.nomeCompleto)) || '?';

    /* valida e monta só os campos alterados (espelha as Rules v2) */
    window.pesMontarEdicao = function (atual, novo) {
      const erro = [], ch = {};
      const nc = String(novo.nomeCompleto || '').trim(), ne = String(novo.nomeExibicao || '').trim(), es = String(novo.especialidade || '').trim();
      if (nc.length < 3 || nc.length > 120 || cpfLike(nc)) erro.push('Nome completo: 3 a 120 caracteres e sem CPF.');
      if (ne.length < 1 || ne.length > 120 || cpfLike(ne)) erro.push('Nome de exibição: até 120 caracteres e sem CPF.');
      if (es.length > 80 || /[0-9]{9}/.test(es)) erro.push('Especialidade: até 80 caracteres e sem números longos.');
      if (['medico', 'colaborador', 'outro'].indexOf(novo.categoria) < 0) erro.push('Categoria inválida.');
      if (erro.length) return { erro };
      if (nc !== atual.nomeCompleto) ch.nomeCompleto = nc;
      if (ne !== (atual.nomeExibicao || atual.nomeCompleto)) ch.nomeExibicao = ne;
      if (novo.categoria !== atual.categoria) ch.categoria = novo.categoria;
      if (es !== (atual.especialidade || '')) ch.especialidade = es || null;
      if ((novo.ativo === true) !== (atual.ativo !== false)) ch.ativo = novo.ativo === true;
      return { erro: [], ch };
    };

    window.pesEditar = function (pid) {
      const p = CENTRAL[pid]; if (!p) return;
      abrirModal('<h3><i class="fas fa-pen"></i> Editar pessoa</h3>' +
        '<label class="fld">Nome completo<input id="edNome" value="' + esc(p.nomeCompleto) + '"></label>' +
        '<label class="fld">Nome de exibição<input id="edExib" value="' + esc(p.nomeExibicao || p.nomeCompleto) + '"></label>' +
        '<label class="fld">Categoria<select id="edCat"><option value="medico">médico</option><option value="colaborador">colaborador</option><option value="outro">outro</option></select></label>' +
        '<label class="fld">Especialidade<input id="edEsp" value="' + esc(p.especialidade || '') + '"></label>' +
        '<label class="fld">Situação<select id="edAtivo"><option value="1">Ativo</option><option value="0">Inativo (some das listas; histórico preservado)</option></select></label>' +
        '<p class="help" style="margin-top:10px;">Altera só o cadastro central. CPF, PIX e regime continuam sendo mantidos no Fechamento.</p>' +
        '<div class="bar"><button class="btn-p" onclick="pesSalvarEdicao(\'' + esc(pid) + '\')"><i class="fas fa-check"></i> Salvar</button><button class="btn-s" onclick="pesFecharModal()">Cancelar</button></div>');
      document.getElementById('edCat').value = p.categoria; document.getElementById('edAtivo').value = p.ativo === false ? '0' : '1';
    };
    window.pesSalvarEdicao = async function (pid) {
      const p = CENTRAL[pid]; if (!p) return;
      const r = window.pesMontarEdicao(p, { nomeCompleto: document.getElementById('edNome').value, nomeExibicao: document.getElementById('edExib').value,
        categoria: document.getElementById('edCat').value, especialidade: document.getElementById('edEsp').value, ativo: document.getElementById('edAtivo').value === '1' });
      if (r.erro.length) { toast(r.erro[0], 'error'); return; }
      if (!Object.keys(r.ch).length) { toast('Nada mudou.', 'info'); return; }
      const m = eu(), up = {}; Object.keys(r.ch).forEach(k => { up['pessoas/' + pid + '/' + k] = r.ch[k]; });
      up['pessoas/' + pid + '/atualizadoEm'] = m.agora; up['pessoas/' + pid + '/atualizadoPor'] = m.quem; up['pessoas/' + pid + '/atualizadoPorUid'] = m.uid;
      try { await update(ref(db), up); toast('Pessoa atualizada.', 'success'); window.pesFecharModal(); window.pesCarregarCentral(); }
      catch (e) { toast('Não foi possível salvar: ' + (e.code || e.message), 'error'); }
    };

    /* monta a mesclagem: A fica, B sai. Retorna { up, linhas } sem gravar */
    window.pesMontarMescla = function (pidA, A, pidB, B, finA, finB, medB) {
      const m = eu(), up = {}, linhas = [];
      if (pidA === pidB) return { erro: 'Escolha duas pessoas diferentes.' };
      if (!A || !B) return { erro: 'Pessoa não encontrada.' };
      const marca = (pid) => { up['pessoas/' + pid + '/atualizadoEm'] = m.agora; up['pessoas/' + pid + '/atualizadoPor'] = m.quem; up['pessoas/' + pid + '/atualizadoPorUid'] = m.uid; };
      // B sai (ativo:false); o motivo vai no campo de auditoria, que já existe nas Rules
      up['pessoas/' + pidB + '/ativo'] = false;
      up['pessoas/' + pidB + '/atualizadoEm'] = m.agora; up['pessoas/' + pidB + '/atualizadoPorUid'] = m.uid;
      up['pessoas/' + pidB + '/atualizadoPor'] = ('Mesclada em ' + nomeDe(A) + ' (' + pidA + ') por ' + m.quem).slice(0, 120);
      linhas.push('<b>' + esc(nomeDe(B)) + '</b> fica <b>inativa</b> (nada é apagado; o motivo fica no campo "atualizado por").');
      // vínculos legados: preenche só o que A não tem
      const la = A.legado || {}, lb = B.legado || {}; let temLeg = false;
      ['adminProfKey', 'cronoMedicoId', 'firestoreProfId'].forEach(k => { if (!la[k] && lb[k]) { up['pessoas/' + pidA + '/legado/' + k] = lb[k]; temLeg = true; linhas.push('Vínculo <span class="mono">' + k + '</span> passa para ' + esc(nomeDe(A)) + '.'); } });
      // cronograma: o médico de B passa a apontar para A (só se hoje aponta para B)
      if (lb.cronoMedicoId && medB && medB.pessoaId === pidB) { up['crono/medicos/' + lb.cronoMedicoId + '/pessoaId'] = pidA; linhas.push('Médico do cronograma <span class="mono">' + esc(lb.cronoMedicoId) + '</span> passa a apontar para ' + esc(nomeDe(A)) + '.'); }
      // CPFs: tudo que era de B vira "legado" de A; B mantém o próprio registro financeiro (sem apagar)
      let temFin = false;
      if (finB) {
        const dig = x => String(x == null ? '' : x).replace(/\D/g, '');
        const aCpfs = new Set([dig(finA && finA.documento)].concat(Object.keys((finA && finA.cpfsLegados) || {}).map(k => dig(finA.cpfsLegados[k]))).filter(Boolean));
        const deB = [dig(finB.documento)].concat(Object.keys(finB.cpfsLegados || {}).map(k => dig(finB.cpfsLegados[k]))).filter(c => c.length === 11);
        const novos = Array.from(new Set(deB.filter(c => !aCpfs.has(c))));
        if (novos.length) {
          temFin = true;
          if (!finA || !dig(finA.documento)) { up['pessoas_financeiro/' + pidA + '/documento'] = novos[0]; novos.shift(); linhas.push('CPF de ' + esc(nomeDe(B)) + ' vira o CPF principal de ' + esc(nomeDe(A)) + ' (que não tinha).'); }
          if (novos.length) {
            const atual = Object.keys((finA && finA.cpfsLegados) || {}).map(k => dig(finA.cpfsLegados[k])).filter(c => c.length === 11);
            up['pessoas_financeiro/' + pidA + '/cpfsLegados'] = atual.concat(novos);
            linhas.push(novos.length + ' CPF(s) de ' + esc(nomeDe(B)) + ' entram como <b>CPF anterior</b> de ' + esc(nomeDe(A)) + ' (mascarados: ' + novos.map(mask).join(', ') + ').');
          }
        }
      }
      marca(pidA); if (temFin) { up['pessoas_financeiro/' + pidA + '/atualizadoEm'] = m.agora; up['pessoas_financeiro/' + pidA + '/atualizadoPor'] = m.quem; up['pessoas_financeiro/' + pidA + '/atualizadoPorUid'] = m.uid; }
      linhas.push('Repasses e recibos antigos continuam com o ID de ' + esc(nomeDe(B)) + ' (histórico preservado).');
      if (A.categoria !== B.categoria) linhas.unshift('<span class="tag t-warn">Atenção</span> categorias diferentes (' + esc(A.categoria) + ' / ' + esc(B.categoria) + ').');
      return { up, linhas };
    };

    window.pesMesclar = function (pidA) {
      const A = CENTRAL[pidA]; if (!A) return;
      const ops = Object.keys(CENTRAL).filter(k => k !== pidA).sort((x, y) => nomeDe(CENTRAL[x]).localeCompare(nomeDe(CENTRAL[y]), 'pt'))
        .map(k => '<option value="' + esc(k) + '">' + esc(nomeDe(CENTRAL[k])) + (CENTRAL[k].ativo === false ? ' (inativa)' : '') + (CENTRAL[k].especialidade ? ' · ' + esc(CENTRAL[k].especialidade) : '') + '</option>').join('');
      abrirModal('<h3><i class="fas fa-code-merge"></i> Mesclar pessoas</h3>' +
        '<p class="help"><b>Fica:</b> ' + esc(nomeDe(A)) + '</p>' +
        '<label class="fld">Mesclar nela (esta ficha vai ficar inativa)<select id="mgB"><option value="">Escolha…</option>' + ops + '</select></label>' +
        '<div class="bar"><button class="btn-s" onclick="pesPreviaMescla(\'' + esc(pidA) + '\')"><i class="fas fa-eye"></i> Ver prévia</button><button class="btn-s" onclick="pesFecharModal()">Cancelar</button></div><div id="mgPrev"></div>');
    };
    window.pesPreviaMescla = async function (pidA) {
      const pidB = document.getElementById('mgB').value, box = document.getElementById('mgPrev'); if (!pidB) { toast('Escolha a pessoa que será mesclada.', 'error'); return; }
      box.innerHTML = '<p class="help">Lendo dados…</p>';
      try {
        const A = CENTRAL[pidA], B = CENTRAL[pidB], [finA, finB] = await Promise.all([lerRef('pessoas_financeiro/' + pidA), lerRef('pessoas_financeiro/' + pidB)]);
        const cid = B.legado && B.legado.cronoMedicoId, medB = cid ? await lerRef('crono/medicos/' + cid) : null;
        const r = window.pesMontarMescla(pidA, A, pidB, B, finA, finB, medB);
        if (r.erro) { box.innerHTML = '<div class="note">' + esc(r.erro) + '</div>'; return; }
        window._mescla = { pidA, pidB, up: r.up };
        box.innerHTML = '<div class="prev"><b>Prévia (nada foi gravado):</b><ul>' + r.linhas.map(l => '<li>' + l + '</li>').join('') + '</ul></div>' +
          '<div class="bar"><button class="btn-p" onclick="pesConfirmarMescla()"><i class="fas fa-check"></i> Confirmar mesclagem</button></div>';
      } catch (e) { box.innerHTML = '<div class="note">Erro: ' + esc(e.code || e.message) + '</div>'; }
    };
    window.pesConfirmarMescla = async function () {
      const M = window._mescla; if (!M) return;
      if (!confirm('Mesclar "' + nomeDe(CENTRAL[M.pidB]) + '" em "' + nomeDe(CENTRAL[M.pidA]) + '"?\nA primeira fica inativa. Nada é apagado.')) return;
      try { await update(ref(db), M.up); window._mescla = null; toast('Mesclagem concluída.', 'success'); window.pesFecharModal(); window.pesCarregarCentral(); }
      catch (e) { toast('Não foi possível mesclar (nada foi gravado): ' + (e.code || e.message), 'error'); }
    };

    window.pesTab = function (t) {
      document.getElementById('panRel').classList.toggle('active', t === 'rel'); document.getElementById('panCad').classList.toggle('active', t === 'cad');
      document.getElementById('tabRel').classList.toggle('active', t === 'rel'); document.getElementById('tabCad').classList.toggle('active', t === 'cad');
      document.getElementById('panUni').classList.toggle('active', t === 'uni'); document.getElementById('tabUni').classList.toggle('active', t === 'uni');   // [v10.5]
      if (t === 'cad') window.pesCarregarCentral();
    };

    /* ───────── [v10.5] unificação dos cadastros (só admin; nada é apagado) ───────── */
    let UNI_BACKUP = false, UNI_PREVIA = null;
    async function uniLer() {
      const obrig = ['admin/profissionais', 'fechamento/profissionais_extras', 'fechamento/profissionais_apagados', 'crono/medicos', 'pessoas', 'pessoas_financeiro'];
      const v = await Promise.all(obrig.map(lerRef));   // qualquer falha interrompe: não se unifica com dados pela metade
      const r = await fetch('fechamento.html', { cache: 'no-store' }); if (!r.ok) throw new Error('lista fixa: HTTP ' + r.status);
      const t = await r.text(), i = t.indexOf('const baseProfissionais'); if (i < 0) throw new Error('lista fixa não encontrada');
      const fixa = [], re = /\{\s*nome:\s*'((?:[^'\\]|\\.)*)'\s*,\s*documento:\s*'([^']*)'([^}]*)\}/g; let m;
      const bloco = t.slice(i, t.indexOf('];', i));
      while ((m = re.exec(bloco))) { const rg = /regime:\s*'([^']*)'/.exec(m[3]); fixa.push({ nome: m[1].replace(/\\'/g, "'"), documento: m[2], regime: rg ? rg[1] : '' }); }
      if (!fixa.length) throw new Error('lista fixa vazia');
      return { admin: v[0] || {}, extras: v[1] || [], apagados: v[2] || [], crono: v[3] || {}, pessoas: v[4] || {}, financeiro: v[5] || {}, fixa };
    }
    /* a mesma lista que o Fechamento mostra hoje */
    function uniListaFechamento(d) {
      const dig = window.medCentral.dig;
      const extras = lista(d.extras).filter(e => e && e.nome), apag = new Set(lista(d.apagados).map(dig));
      const cob = new Set(extras.map(e => e.overrideCpf).filter(Boolean).map(dig).concat(extras.map(e => dig(e.documento)).filter(Boolean)));
      const admin = Object.values(d.admin).filter(p => p && p.nome && p.documento);
      const base = window.medCentral.baseLegada(d.fixa, admin).filter(b => !apag.has(dig(b.documento)) && !cob.has(dig(b.documento)))
        .map(b => Object.assign({}, b, { regime: b.regime || 'pj-presumido' }));
      return base.concat(extras);
    }
    function uniPlano(d) {
      const quem = eu(), apag = lista(d.apagados);
      return window.medCentral.planoUnificacao({ pessoas: d.pessoas, financeiro: d.financeiro, crono: d.crono, apagados: apag, lista: uniListaFechamento(d) },
        { uid: quem.uid, quem: quem.quem, agora: quem.agora }, () => push(ref(db, 'pessoas')).key);
    }
    const uniResumo = p => JSON.stringify([p.mesclas.map(x => x.nome), p.criar.map(x => x.nome), p.completar.map(x => x.nome)]);
    const uniMsg = t => { document.getElementById('uniMsg').innerHTML = t ? '<div class="note">' + esc(t) + '</div>' : ''; };
    const uniBotao = () => { document.getElementById('btnUniAplicar').disabled = !(UNI_BACKUP && UNI_PREVIA && Object.keys(UNI_PREVIA.up).length); };
    window.pesBackup = async function () {
      uniMsg('');
      try {
        const d = await uniLer(), agora = new Date();
        try {
          const F = await import('https://www.gstatic.com/firebasejs/11.6.0/firebase-firestore.js');
          const s = await F.getDocs(F.collection(F.getFirestore(app), 'profissionais'));
          d.firestoreProfissionais = s.docs.map(x => Object.assign({ id: x.id }, x.data()));
        } catch (e) { d.firestoreProfissionais = 'não lido: ' + (e.code || e.message); }
        const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([JSON.stringify(Object.assign({ geradoEm: agora.toISOString() }, d), null, 2)], { type: 'application/json' }));
        a.download = 'backup-cadastros-' + agora.toISOString().slice(0, 16).replace(/[:T]/g, '-') + '.json'; document.body.appendChild(a); a.click(); a.remove();
        UNI_BACKUP = true; uniBotao(); toast('Backup baixado. Confira se o arquivo está na pasta de downloads.', 'success');
      } catch (e) { uniMsg('Não foi possível gerar o backup: ' + (e.code || e.message)); }
    };
    function uniBloco(titulo, itens, linha) {
      return '<h4 style="margin:16px 0 6px;">' + esc(titulo) + ' (' + itens.length + ')</h4>' +
        (itens.length ? '<ul style="margin:0 0 0 18px;line-height:1.7;">' + itens.map(x => '<li>' + linha(x) + '</li>').join('') + '</ul>' : '<div class="help">Nada.</div>');
    }
    window.pesUnificarPrevia = async function () {
      uniMsg(''); const box = document.getElementById('uniPrev'); box.innerHTML = '<p class="help">Lendo dados…</p>'; UNI_PREVIA = null; uniBotao();
      try {
        const p = uniPlano(await uniLer()); UNI_PREVIA = p;
        box.innerHTML = '<div class="prev"><b>Prévia (nada foi gravado)</b>' +
          uniBloco('Fichas repetidas que serão unidas', p.mesclas, x => '<b>' + esc(x.nome) + '</b>' + (x.agendas ? ' — a agenda passa para a ficha com os dados' : '')) +
          uniBloco('Fichas novas, vindas da lista do Fechamento', p.criar, x => esc(x.nome)) +
          uniBloco('Fichas que recebem CPF e dados de pagamento', p.completar, x => esc(x.nome)) +
          uniBloco('Para conferir depois', p.conferir, x => '<b>' + esc(x.nome) + '</b>: ' + esc(x.motivo)) +
          uniBloco('Ficam como estão', p.pendentes, x => '<b>' + esc(x.nome) + '</b>: ' + esc(x.motivo)) +
          '</div>' + (Object.keys(p.up).length ? (UNI_BACKUP ? '' : '<p class="help">Para liberar o botão Aplicar, baixe o backup.</p>') : '<p class="help">Não há nada para aplicar.</p>');
        uniBotao();
      } catch (e) { box.innerHTML = ''; uniMsg('Não foi possível montar a prévia: ' + (e.code || e.message)); }
    };
    window.pesUnificarAplicar = async function () {
      if (!UNI_BACKUP || !UNI_PREVIA) return;
      const btn = document.getElementById('btnUniAplicar'); btn.disabled = true; uniMsg('');
      try {
        const p = uniPlano(await uniLer());   // relê antes de gravar
        if (uniResumo(p) !== uniResumo(UNI_PREVIA)) { UNI_PREVIA = null; uniMsg('Os dados mudaram desde a prévia. Veja a prévia de novo.'); return; }
        if (!confirm('Unir ' + p.mesclas.length + ' ficha(s), criar ' + p.criar.length + ' e completar ' + p.completar.length + '?\nNada é apagado.')) { btn.disabled = false; return; }
        await update(ref(db), p.up);   // uma gravação só: ou entra tudo, ou nada
        UNI_PREVIA = null; document.getElementById('uniPrev').innerHTML = ''; toast('Cadastros unificados.', 'success'); window.pesUnificarPrevia();
      } catch (e) { btn.disabled = false; uniMsg('Nada foi gravado: ' + (e.code || e.message)); }
    };

    /* ───────── gate de acesso (mesmo padrão do admin.html / cadastros.html: só admin) ───────── */
    onAuthStateChanged(auth, async (user) => {
      if (!user) { voltarAoLogin(); return; }
      try {
        const snap = await get(ref(db, 'admin/usuarios/' + user.uid));
        if (auth.currentUser?.uid !== user.uid) return; // [v1.5] Ignora checagem de uma sessão encerrada.
        const perms = snap.exists() ? (snap.val().perms || {}) : {};
        if (!perms.admin) { irPara('../login.html'); return; }
      } catch (e) { irPara('../login.html'); return; }
      document.getElementById('loadingScreen').style.display = 'none';
    });

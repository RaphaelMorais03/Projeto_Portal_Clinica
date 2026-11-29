/*
 * medicos-central.js — [v10.5] regras únicas do cadastro central de médicos (pessoas/{pid}).
 * Só funções puras: quem lê e grava no Firebase é cada página. Nenhuma delas apaga dados.
 * Usado por fechamento.html, cronograma, cadastros.html e pessoas.html.
 */
(function (raiz) {
  'use strict';

  const dig = x => String(x == null ? '' : x).replace(/\D/g, '');
  const norm = s => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()
    .replace(/\b(dr|dra|prof|profa)\b\.?/g, ' ').replace(/[^a-z ]/g, ' ').replace(/\s+/g, ' ').trim();
  const PREP = { de: 1, da: 1, do: 1, dos: 1, das: 1, e: 1 };
  const palavras = s => norm(String(s || '').replace(/\([^)]*\)/g, ' ')).split(' ').filter(w => w && !PREP[w]);   // anotação entre parênteses não é nome
  const ativo = p => !!p && p.ativo !== false;
  const nomeDe = p => (p && (p.nomeCompleto || p.nomeExibicao)) || '';
  const cpfLike = t => /[0-9]{3}[.]?[0-9]{3}[.]?[0-9]{3}/.test(t);   // mesma checagem das Rules
  const nomeOk = n => n.length >= 3 && n.length <= 120 && !cpfLike(n);
  const fmtCpf = d => d.replace(/(\d{3})(\d{3})(\d{3})(\d{2})/, '$1.$2.$3-$4');
  const cpfsDe = f => [dig(f && f.documento)].concat(Object.keys((f && f.cpfsLegados) || {}).map(k => dig(f.cpfsLegados[k]))).filter(Boolean);
  const cpfValido = c => {
    c = dig(c); if (c.length !== 11 || /^(\d)\1+$/.test(c)) return false;
    for (let t = 9; t < 11; t++) { let s = 0; for (let i = 0; i < t; i++) s += +c[i] * (t + 1 - i); if (((s * 10) % 11) % 10 !== +c[t]) return false; }
    return true;
  };
  /* lançamentos que o Fechamento usa para pagar exames: não são uma pessoa */
  const naoEPessoa = n => /\b(teste|holter|mapa|ergometri\w*|exames?)\b/.test(norm(n));

  /* ficha mesclada aponta para a ficha que ficou */
  function destino(P, pid) {
    for (let i = 0; i < 5; i++) {
      const p = P[pid]; if (!p || ativo(p)) break;
      const m = String(p.atualizadoPor || '').match(/^Mesclada em .*\(([^()]+)\) por /);
      if (!m || !P[m[1]]) break; pid = m[1];
    }
    return pid;
  }

  function indiceCpf(P, F) {
    const idx = {}, pids = Object.keys(F || {});
    const marcar = (pid, alvo) => cpfsDe(F[pid]).forEach(c => { if (!idx[c]) idx[c] = alvo; });
    pids.filter(k => ativo(P[k])).forEach(k => { const c = dig(F[k].documento); if (c && !idx[c]) idx[c] = k; });
    pids.filter(k => ativo(P[k])).forEach(k => marcar(k, k));
    pids.filter(k => P[k] && !ativo(P[k])).forEach(k => marcar(k, destino(P, k)));
    return idx;
  }

  /* lista fixa do Fechamento + admin/profissionais (o Admin vale por cima; nunca substitui a lista inteira) */
  function baseLegada(fixa, admin) {
    const m = new Map();
    (fixa || []).forEach(p => { const c = dig(p.documento); if (c) m.set(c, p); });
    (admin || []).forEach(p => { const c = dig(p.documento); if (c) m.set(c, Object.assign({}, m.get(c), p)); });
    return Array.from(m.values());
  }

  /* Lista do Fechamento: a lista de hoje continua inteira; a central acrescenta o ID, o nome e quem só existe nela.
   * PIX e regime da lista de hoje têm prioridade (são os usados nos recibos). */
  function juntar(lista, P, F, apagados) {
    if (!P || !F) return lista;
    const idx = indiceCpf(P, F), vistos = {}, naLista = new Set(), apag = new Set((apagados || []).map(dig));
    const out = lista.map(p => {
      const c = dig(p.documento); naLista.add(c);
      const pid = idx[c]; if (!pid || !P[pid]) return p;
      vistos[pid] = true;
      const f = F[pid] || {};
      return Object.assign({}, p, { pessoaId: pid, nome: nomeDe(P[pid]) || p.nome, regime: p.regime || f.regime || 'pj-presumido', chavePix: p.chavePix || f.chavePix || '' });
    });
    Object.keys(P).forEach(pid => {
      const pe = P[pid], f = F[pid];
      if (vistos[pid] || !ativo(pe) || pe.categoria !== 'medico' || !f) return;
      const d = dig(f.documento), todos = cpfsDe(f);
      if (d.length !== 11 || todos.some(c => naLista.has(c) || apag.has(c))) return;
      naLista.add(d);
      out.push({ id: d, nome: nomeDe(pe), documento: fmtCpf(d), regime: f.regime || 'pj-presumido', categoria: 'repasse', chavePix: f.chavePix || '', pessoaId: pid, soCentral: true });
    });
    return out;
  }

  /* fichas ativas de médico com o mesmo nome (iguais) ou nome abreviado/parecido (parecidos) */
  function buscarPorNome(P, nome) {
    const k = norm(nome), t = palavras(nome), iguais = [], parecidos = [];
    if (!k) return { iguais, parecidos };
    Object.keys(P || {}).forEach(pid => {
      const p = P[pid]; if (!ativo(p) || p.categoria !== 'medico') return;
      const nomes = [p.nomeCompleto, p.nomeExibicao].filter(Boolean);
      if (nomes.some(n => norm(n) === k)) { iguais.push(pid); return; }
      if (nomes.some(n => {
        const o = palavras(n); if (!o.length || !t.length || o[0] !== t[0]) return false;
        const c = t.length <= o.length ? t : o, l = t.length <= o.length ? o : t;
        return c.length >= 2 && c.slice(1).every(w => l.slice(1).some(x => x === w || (w.length === 1 && x.charAt(0) === w) || (x.length === 1 && w.charAt(0) === x)));
      })) parecidos.push(pid);
    });
    return { iguais, parecidos };
  }

  const auditoria = (up, base, ctx) => { up[base + '/atualizadoEm'] = ctx.agora; up[base + '/atualizadoPor'] = ctx.quem; up[base + '/atualizadoPorUid'] = ctx.uid; };
  function fichaNova(nome, ctx, extra) {
    return Object.assign({ nomeCompleto: nome, nomeExibicao: nome, categoria: 'medico', ativo: true, criadoEm: ctx.agora, criadoPor: ctx.quem, criadoPorUid: ctx.uid,
      atualizadoEm: ctx.agora, atualizadoPor: ctx.quem, atualizadoPorUid: ctx.uid }, extra || {});
  }

  /* Gravação vinda do Fechamento (cadastro novo ou edição). Reaproveita a ficha existente em vez de criar outra. */
  function planoGravar(d, P, F, ctx, gerarId) {
    const nome = String(d.nome || '').trim(), doc = dig(d.doc), antigo = dig(d.docAntigo);
    if (!nomeOk(nome) || doc.length !== 11) return { aviso: 'o cadastro central exige nome válido e CPF com 11 dígitos' };
    const idx = indiceCpf(P, F);
    let pid = (d.pessoaId && P[d.pessoaId]) ? destino(P, d.pessoaId) : (idx[doc] || (antigo && idx[antigo]) || '');
    if (!pid) {
      const semCpf = buscarPorNome(P, nome).iguais.filter(k => !dig((F[k] || {}).documento));
      if (semCpf.length === 1) pid = semCpf[0];
    }
    const up = {}, regime = String(d.regime || '').slice(0, 40), pix = String(d.pix || '').trim().slice(0, 140);
    if (!pid || !P[pid]) {
      pid = gerarId();
      const f = { documento: doc, atualizadoEm: ctx.agora, atualizadoPor: ctx.quem, atualizadoPorUid: ctx.uid };
      if (regime) f.regime = regime; if (pix) f.chavePix = pix;
      up['pessoas/' + pid] = fichaNova(nome, ctx); up['pessoas_financeiro/' + pid] = f;
      return { pid, novo: true, up };
    }
    const p = P[pid], f = F[pid] || {}, b = 'pessoas_financeiro/' + pid;
    if (norm(p.nomeCompleto) !== norm(nome)) { up['pessoas/' + pid + '/nomeCompleto'] = nome; up['pessoas/' + pid + '/nomeExibicao'] = nome; }
    if (!ativo(p)) up['pessoas/' + pid + '/ativo'] = true;
    auditoria(up, 'pessoas/' + pid, ctx);
    up[b + '/documento'] = doc;
    if (regime) up[b + '/regime'] = regime;
    if (pix) up[b + '/chavePix'] = pix; else if (d.edicao) up[b + '/chavePix'] = null;
    const leg = Object.keys(f.cpfsLegados || {}).map(k => dig(f.cpfsLegados[k])).filter(c => c.length === 11 && c !== doc);
    const antes = leg.length;
    [antigo, dig(f.documento)].forEach(c => { if (c.length === 11 && c !== doc && leg.indexOf(c) < 0) leg.push(c); });   // mantém o vínculo com o histórico
    if (leg.length !== antes) up[b + '/cpfsLegados'] = leg;
    auditoria(up, b, ctx);
    return { pid, novo: false, up };
  }

  /* Limpeza única dos cadastros: une fichas repetidas e leva para a central quem só está na lista do Fechamento.
   * Nada é apagado: a ficha repetida fica inativa e as listas antigas continuam como estão. */
  function planoUnificacao(fontes, ctx, gerarId) {
    const P = JSON.parse(JSON.stringify(fontes.pessoas || {})), F = JSON.parse(JSON.stringify(fontes.financeiro || {}));
    const C = JSON.parse(JSON.stringify(fontes.crono || {})), up = {};
    const mesclas = [], criar = [], completar = [], pendentes = [], conferir = [];

    const grupos = {};
    Object.keys(P).forEach(k => { if (ativo(P[k])) { const n = norm(P[k].nomeCompleto); if (n) (grupos[n] = grupos[n] || []).push(k); } });
    Object.keys(grupos).filter(n => grupos[n].length > 1).forEach(n => {
      const g = grupos[n].slice().sort((a, b) => (P[a].criadoEm || 0) - (P[b].criadoEm || 0));
      const docs = Array.from(new Set(g.map(k => dig((F[k] || {}).documento)).filter(Boolean)));
      if (docs.length > 1) { pendentes.push({ nome: nomeDe(P[g[0]]), motivo: 'duas fichas com o mesmo nome e CPFs diferentes: conferir e usar Mesclar' }); return; }
      const fica = g.find(k => dig((F[k] || {}).documento)) || g[0], A = P[fica];
      g.filter(k => k !== fica).forEach(sai => {
        const B = P[sai], leg = A.legado || {}, legB = B.legado || {};
        ['adminProfKey', 'cronoMedicoId', 'firestoreProfId'].forEach(c => { if (!leg[c] && legB[c]) { up['pessoas/' + fica + '/legado/' + c] = legB[c]; leg[c] = legB[c]; A.legado = leg; } });
        if (!A.especialidade && B.especialidade) { up['pessoas/' + fica + '/especialidade'] = B.especialidade; A.especialidade = B.especialidade; }
        let agendas = 0;
        Object.keys(C).forEach(id => { if (C[id] && C[id].pessoaId === sai) { up['crono/medicos/' + id + '/pessoaId'] = fica; C[id].pessoaId = fica; agendas++; } });
        const fa = F[fica] || {}, fb = F[sai] || {};
        if (fb.chavePix && !fa.chavePix) { up['pessoas_financeiro/' + fica + '/chavePix'] = fb.chavePix; auditoria(up, 'pessoas_financeiro/' + fica, ctx); fa.chavePix = fb.chavePix; F[fica] = fa; }
        const marca = ('Mesclada em ' + nomeDe(A).slice(0, 40) + ' (' + fica + ') por ' + ctx.quem).slice(0, 120);
        up['pessoas/' + sai + '/ativo'] = false; up['pessoas/' + sai + '/atualizadoEm'] = ctx.agora; up['pessoas/' + sai + '/atualizadoPor'] = marca; up['pessoas/' + sai + '/atualizadoPorUid'] = ctx.uid;
        B.ativo = false; B.atualizadoPor = marca;
        auditoria(up, 'pessoas/' + fica, ctx);
        mesclas.push({ ficaId: fica, saiId: sai, nome: nomeDe(A), agendas });
      });
    });

    const vistos = new Set();
    (fontes.lista || []).forEach(p => {   // lista = a que o Fechamento mostra hoje (já sem os excluídos)
      const c = dig(p.documento), nome = String(p.nome || '').trim();
      if (!c || vistos.has(c)) return;
      vistos.add(c);
      const jaPid = indiceCpf(P, F)[c];
      if (jaPid) {
        const f = F[jaPid] || {};
        if (f.regime && p.regime && f.regime !== p.regime) conferir.push({ nome, motivo: 'tipo de pagamento diferente: Fechamento "' + p.regime + '" e cadastro central "' + f.regime + '". Vale o do Fechamento' });
        return;
      }
      if (naoEPessoa(nome)) { pendentes.push({ nome, motivo: 'lançamento de exame, não é uma pessoa: continua só no Fechamento' }); return; }
      if (!cpfValido(c)) { pendentes.push({ nome, motivo: 'CPF inválido no Fechamento: corrija em Fechamentos (editar) e a ficha é ligada sozinha' }); return; }
      if (!nomeOk(nome)) { pendentes.push({ nome, motivo: 'nome não aceito pelo cadastro central' }); return; }
      const achado = buscarPorNome(P, nome);
      if (achado.iguais.some(k => dig((F[k] || {}).documento))) { pendentes.push({ nome, motivo: 'já existe ficha com este nome e outro CPF: conferir antes' }); return; }
      const d = { nome, doc: c, regime: p.regime || 'pj-presumido', pix: p.chavePix || '' };
      const r = planoGravar(d, P, F, ctx, gerarId);
      if (r.aviso) { pendentes.push({ nome, motivo: r.aviso }); return; }
      Object.assign(up, r.up);
      const f = { documento: c, regime: d.regime }; if (d.pix) f.chavePix = d.pix;
      F[r.pid] = Object.assign({}, F[r.pid], f);
      if (r.novo) {
        P[r.pid] = r.up['pessoas/' + r.pid]; criar.push({ pid: r.pid, nome });
        achado.parecidos.forEach(k => conferir.push({ nome, motivo: 'parece com "' + nomeDe(P[k]) + '": se for a mesma pessoa, use Mesclar' }));
      } else completar.push({ pid: r.pid, nome });
    });

    /* agendas que continuam sem CPF na central e têm um nome parecido com uma ficha que tem CPF */
    Object.keys(P).forEach(k => {
      if (!ativo(P[k]) || dig((F[k] || {}).documento)) return;
      const t = palavras(P[k].nomeCompleto)[0];
      const par = Object.keys(P).filter(o => o !== k && ativo(P[o]) && dig((F[o] || {}).documento) && palavras(P[o].nomeCompleto)[0] === t);
      pendentes.push({ nome: nomeDe(P[k]), motivo: 'agenda sem CPF no cadastro' + (par.length ? '; mesmo primeiro nome de: ' + par.map(o => nomeDe(P[o])).join(', ') : '') });
    });
    return { up, mesclas, criar, completar, pendentes, conferir };
  }

  const api = { dig, norm, cpfValido, naoEPessoa, destino, indiceCpf, baseLegada, juntar, buscarPorNome, fichaNova, planoGravar, planoUnificacao };
  if (typeof module === 'object' && module.exports) module.exports = api;
  else raiz.medCentral = api;
})(typeof window === 'object' ? window : this);

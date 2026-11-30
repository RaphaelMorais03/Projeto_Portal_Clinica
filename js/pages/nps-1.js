/* [v9.0] Bloco movido da página para um arquivo estático. */
    /* ════════════════════════════════════════
       ESTADO
    ════════════════════════════════════════ */
    let _rawData     = [];
    let _headers     = [];
    let _colMap      = {};
    let _scale       = 5;
    let _allRanking  = [];
    let _viewRanking = [];
    let _chartInst   = null;
    let _openRow     = null;
    let _fileName    = '';
    let _aggregated  = null;   // resumo processado pronto para salvar
    let _histMode    = false;  // true quando visualizando dados do histórico
    let _activeTab   = 'importar';

    /* ════════════════════════════════════════
       DETECÇÃO DE COLUNAS
    ════════════════════════════════════════ */
    const ALIASES = {
      atendente: ['atendente','agente','operador','operadora','colaborador','nome',
                  'user','usuario','responsavel','agent','operator','nomeagente',
                  'nomeatendente','attendant','agentename','nomecompleto','atend'],
      resposta:  ['resposta','nota','score','avaliacao','rating','nps','pontuacao',
                  'satisfacao','grade','notanps','feedbackscore','notaatendimento',
                  'classificacao','avaliacaonps','notafinal','pontuacaonps','nota1a5',
                  'nota1a10','notapesquisa','codigorespostaagente'],
      data:      ['data','date','datetime','datahora','dataatendimento','criadoem',
                  'createdat','timestamp','horario','hora','datahorario','dtatend',
                  'dataabertura','dataresposta','dataenvio','datapesquisa',
                  'datapesquisanps','dataavaliacao','datacriacao','dataregistro'],
      comentario:['comentario','observacao','mensagem','message','feedback','comment',
                  'texto','notas','notes','justificativa','motivo','descricao','obs',
                  'comentariocliente','textorespostaaberta','resposta_aberta',
                  'feedbackcliente','textoaberto','respostaaberta'],
      idCaso:    ['id','caso','case','idcaso','caseid','numerocaso','protocolo','ticket',
                  'atendimento','numerodeatendimento','atendimentoid',
                  'idatendimento','codigoatendimento','numerochamado','idprotocolo',
                  'codigocaso','numeroproto','conversationid','casekey','casenumber',
                  'nroatendimento','numerodaocorrencia','identificador','idocorrencia']
    };

    function norm(s) {
      return (s || '').normalize('NFD').replace(/[̀-ͯ]/g, '')
        .toLowerCase().replace(/[^a-z0-9]/g, '');
    }

    function detectColumns(headers) {
      const found = { atendente:null, resposta:null, data:null, comentario:null, idCaso:null };
      headers.forEach(h => {
        const hn = norm(h);
        for (const [field, aliases] of Object.entries(ALIASES)) {
          if (found[field]) continue;
          if (aliases.includes(hn)) { found[field] = h; return; }
          // Parcial: só hn.includes(a) + alias >= 6 chars
          // Evita falsos positivos: 'Atendimento' não vira atendente pelo alias curto 'atend'
          if (aliases.some(a => a.length >= 6 && hn.length >= 5 && hn.includes(a))) {
            found[field] = h;
          }
        }
      });
      return found;
    }

    /* ════════════════════════════════════════
       ESCALA E NPS
    ════════════════════════════════════════ */
    function detectScale(data, col) {
      const vals = data.map(r => parseFloat(String(r[col]||'').replace(',','.')))
                       .filter(n => !isNaN(n));
      return Math.max(...vals) > 5 ? 10 : 5;
    }

    function classify(v, scale) {
      if (scale === 5) { if (v === 5) return 'p'; if (v === 4) return 's'; return 'd'; }
      if (v >= 9) return 'p'; if (v >= 7) return 's'; return 'd';
    }

    function calcNPS(p, d, t) { return t > 0 ? Math.round(((p - d) / t) * 100) : 0; }

    function zonaInfo(nps) {
      if (nps >= 75) return { label:'Zona de Excelência', bg:'var(--green-bg)', color:'var(--green)' };
      if (nps >= 50) return { label:'Zona de Qualidade',  bg:'var(--blue-bg)',  color:'var(--blue)'  };
      if (nps >= 0)  return { label:'Aperfeiçoamento',    bg:'var(--amber-bg)', color:'var(--amber)' };
      return               { label:'Zona Crítica',        bg:'#fee2e2',         color:'var(--red)'   };
    }

    function badgeZona(nps) {
      const z = zonaInfo(nps);
      const cls = nps>=75?'b-excel':nps>=50?'b-qual':nps>=0?'b-aper':'b-crit';
      return `<span class="badge ${cls}">${z.label.replace('Zona de ','').replace('Zona ','')}</span>`;
    }

    function pct(n, t) { return t > 0 ? Math.round(n / t * 100) : 0; }

    /* ════════════════════════════════════════
       LEITURA DO ARQUIVO
    ════════════════════════════════════════ */
    window.onFileChange = function(e) {
      const file = e.target.files[0]; if (!file) return;
      _fileName = file.name;
      parseFile(file);
    };

    let importacaoNps = 0;
    function parseFile(file) {
      // [v2.1] Ao ler outro arquivo, só o resultado da importação mais recente vale.
      const tentativa = ++importacaoNps;
      if (!window.Papa) { toast('O leitor de CSV não carregou. Atualize a página e tente novamente.', 'error'); return; }
      Papa.parse(file, {
        header: true,
        skipEmptyLines: true,
        transformHeader: h => h.replace(/^﻿/, '').trim(),
        complete(results) {
          if (tentativa !== importacaoNps) return;
          if (!results.data.length) { toast('Arquivo vazio ou sem dados reconhecíveis.','error'); return; }
          _rawData = results.data;
          _headers = results.meta.fields || [];
          const detected = detectColumns(_headers);
          if (!detected.atendente || !detected.resposta) {
            showMapper(detected);
          } else {
            _colMap = detected;
            processData();
          }
        },
        error(err) { if (tentativa === importacaoNps) toast('Erro ao ler o arquivo: ' + (err.message || err),'error'); }
      });
    }

    /* ── Drag & drop ── */
    const dropZone = document.getElementById('dropZone');
    dropZone.addEventListener('dragover',  e => { e.preventDefault(); dropZone.classList.add('drag'); });
    dropZone.addEventListener('dragleave', ()  => dropZone.classList.remove('drag'));
    dropZone.addEventListener('drop', e => {
      e.preventDefault(); dropZone.classList.remove('drag');
      const f = e.dataTransfer.files[0];
      if (f) { _fileName = f.name; parseFile(f); }
    });

    /* ════════════════════════════════════════
       MODAL DE MAPEAMENTO
    ════════════════════════════════════════ */
    function showMapper(detected) {
      const none = '<option value="">— não disponível —</option>';
      const opts = _headers.map(h => `<option value="${esc(h)}">${esc(h)}</option>`).join('');
      ['mapAtendente','mapResposta','mapIdCaso'].forEach(id => {
        document.getElementById(id).innerHTML = opts;
      });
      ['mapData','mapComentario','mapIdCaso'].forEach(id => {
        document.getElementById(id).innerHTML = none + opts;
      });
      if (detected.atendente)  document.getElementById('mapAtendente').value  = detected.atendente;
      if (detected.idCaso)     document.getElementById('mapIdCaso').value     = detected.idCaso;
      if (detected.resposta)   document.getElementById('mapResposta').value   = detected.resposta;
      if (detected.data)       document.getElementById('mapData').value       = detected.data;
      if (detected.comentario) document.getElementById('mapComentario').value = detected.comentario;
      const rows3 = _rawData.slice(0, 3);
      const head  = `<thead><tr>${_headers.map(h=>`<th>${esc(h)}</th>`).join('')}</tr></thead>`;
      const body  = `<tbody>${rows3.map(r=>`<tr>${_headers.map(h=>`<td>${esc(String(r[h]||''))}</td>`).join('')}</tr>`).join('')}</tbody>`;
      document.getElementById('previewTable').innerHTML = head + body;
      document.getElementById('mapperModal').style.display = 'flex';
    }

    window.cancelarMapeamento = function() {
      document.getElementById('mapperModal').style.display = 'none';
      document.getElementById('fileInput').value = '';
    };

    window.confirmarMapeamento = function() {
      const a = document.getElementById('mapAtendente').value;
      const r = document.getElementById('mapResposta').value;
      if (!a || !r) { toast('Selecione ao menos Atendente e Nota/Resposta.','error'); return; }
      _colMap = {
        atendente:  a,
        resposta:   r,
        data:       document.getElementById('mapData').value       || null,
        comentario: document.getElementById('mapComentario').value || null,
        idCaso:     document.getElementById('mapIdCaso').value     || null
      };
      document.getElementById('mapperModal').style.display = 'none';
      processData();
    };

    /* ════════════════════════════════════════
       PROCESSAMENTO
    ════════════════════════════════════════ */
    function processData() {
      const { atendente:cA, resposta:cR, data:cD, comentario:cC } = _colMap;
      _scale = detectScale(_rawData, cR);

      let tP=0, tS=0, tD=0, tT=0;
      const map   = {};
      const datas = [];

      _rawData.forEach(row => {
        const nome = (row[cA] || '').trim() || 'Desconhecido';
        const raw  = String(row[cR] || '').replace(',', '.').trim();
        const val  = parseFloat(raw);
        if (isNaN(val) || val < 0) return;
        tT++;
        if (!map[nome]) map[nome] = { nome, total:0, p:0, s:0, d:0, pesquisas:[] };
        map[nome].total++;
        const tipo = classify(val, _scale);
        if (tipo==='p') { tP++; map[nome].p++; }
        else if (tipo==='s') { tS++; map[nome].s++; }
        else { tD++; map[nome].d++; }
        const cI = _colMap.idCaso;
        map[nome].pesquisas.push({
          val, tipo,
          data:       cD ? (row[cD] || '') : null,
          comentario: cC ? (row[cC] || '') : null,
          idCaso:     cI ? (row[cI] || '') : null
        });
        if (cD && row[cD]) datas.push(row[cD]);
      });

      if (!tT) { toast('Nenhuma nota numérica válida encontrada na coluna selecionada.','error'); return; }

      _allRanking = Object.values(map)
        .map(a => ({ ...a, nps: calcNPS(a.p, a.d, a.total) }))
        .sort((a, b) => b.nps - a.nps || b.total - a.total);
      _viewRanking = [..._allRanking];

      // Armazenar resumo para salvar
      _aggregated = {
        npsGeral:       calcNPS(tP, tD, tT),
        totalPesquisas: tT,
        promotores:     tP,
        passivos:       tS,
        detratores:     tD,
        escala:         _scale,
        nomeArquivo:    _fileName,
        ranking:        _allRanking.map(({nome,total,p,s,d,nps}) => ({nome,total,p,s,d,nps}))
      };

      atualizarKPIs(tP, tS, tD, tT, datas);
      renderChart(_viewRanking);
      renderRanking(_viewRanking);
      if (_activeTab === 'atendente') renderPorAtendente();

      // Info bar
      document.getElementById('infoFile').textContent  = _fileName;
      document.getElementById('infoScale').textContent = 'Escala 1–' + _scale;
      document.getElementById('infoCount').textContent = tT + ' pesquisas · ' + _allRanking.length + ' atendentes';
      document.getElementById('infoHistChip').style.display = 'none';

      // Mostrar botão salvar
      const btnS = document.getElementById('btnSalvar');
      btnS.style.display   = 'inline-flex';
      btnS.disabled        = false;
      btnS.innerHTML       = '<i class="fas fa-cloud-arrow-up"></i> Salvar período';

      // Ocultar banner histórico
      document.getElementById('histBanner').style.display = 'none';
      _histMode = false;

      document.getElementById('uploadSection').style.display = 'none';
      document.getElementById('dashSection').style.display   = 'block';
      setTab('importar', true); // ativa aba sem esconder dashSection
    }

    function atualizarKPIs(tP, tS, tD, tT, datas) {
      const nps  = calcNPS(tP, tD, tT);
      const zona = zonaInfo(nps);
      document.getElementById('kpiNPS').textContent   = nps;
      document.getElementById('kpiNPS').style.color   = zona.color;
      const zEl = document.getElementById('kpiZone');
      zEl.textContent = zona.label; zEl.style.background = zona.bg; zEl.style.color = zona.color;
      document.getElementById('kpiTotal').textContent = tT;
      document.getElementById('kpiAtend').textContent = _allRanking.length + ' atendente(s)';
      document.getElementById('kpiProm').textContent  = tP;
      document.getElementById('kpiPass').textContent  = tS;
      document.getElementById('kpiDetr').textContent  = tD;
      document.getElementById('kpiPromPct').textContent = pct(tP,tT) + '% do total';
      document.getElementById('kpiPassPct').textContent = pct(tS,tT) + '% do total';
      document.getElementById('kpiDetrPct').textContent = pct(tD,tT) + '% do total';
      document.getElementById('distBar').innerHTML =
        `<div style="flex:${tP||1};background:var(--green);"></div>` +
        `<div style="flex:${tS||1};background:var(--blue);"></div>` +
        `<div style="flex:${tD||1};background:var(--red);"></div>`;
      if (datas && datas.length) {
        const sorted = [...datas].sort();
        document.getElementById('infoPeriodTxt').textContent = sorted[0] + ' → ' + sorted[sorted.length - 1];
        document.getElementById('infoPeriod').style.display = 'inline-flex';
      } else {
        document.getElementById('infoPeriod').style.display = 'none';
      }
    }

    /* ════════════════════════════════════════
       SALVAR PERÍODO
    ════════════════════════════════════════ */
    window.abrirSalvar = function() {
      if (!_aggregated) return;
      const now  = new Date();
      const yyyy = now.getFullYear();
      const mm   = String(now.getMonth()+1).padStart(2,'0');
      document.getElementById('savePeriodo').value = yyyy + '-' + mm;
      document.getElementById('saveLabel').value   = '';
      // Info resumo
      const inf = document.getElementById('saveInfo');
      document.getElementById('saveInfoTxt').textContent =
        `${_aggregated.totalPesquisas} pesquisas · NPS ${_aggregated.npsGeral} · ${_aggregated.ranking.length} atendentes · Escala 1–${_aggregated.escala}`;
      inf.style.display = 'block';
      document.getElementById('btnConfirmarSalvar').disabled = false;
      document.getElementById('saveModal').style.display = 'flex';
    };

    window.confirmarSalvar = async function() {
      const periodo = document.getElementById('savePeriodo').value;
      if (!periodo) { toast('Selecione o mês de referência','error'); return; }
      if (!_aggregated) return;
      if (!window.fbNpsPush) { toast('Firebase não inicializado','error'); return; }

      const label = document.getElementById('saveLabel').value.trim();
      const snap = {
        periodo,
        label:          label || null,
        importadoEm:    new Date().toISOString(),
        importadoPor:   sessionStorage.getItem('usuario') || '—',
        nomeArquivo:    _aggregated.nomeArquivo,
        escala:         _aggregated.escala,
        npsGeral:       _aggregated.npsGeral,
        totalPesquisas: _aggregated.totalPesquisas,
        promotores:     _aggregated.promotores,
        passivos:       _aggregated.passivos,
        detratores:     _aggregated.detratores,
        ranking:        _aggregated.ranking
      };

      document.getElementById('btnConfirmarSalvar').disabled = true;
      document.getElementById('btnConfirmarSalvar').innerHTML = '<i class="fas fa-spinner fa-spin"></i> Salvando...';

      try {
        await window.fbNpsPush('nps/' + periodo, snap);
        document.getElementById('saveModal').style.display = 'none';
        toast('Período salvo com sucesso! ✅','success');

        // Atualiza botão salvar
        const btnS = document.getElementById('btnSalvar');
        btnS.innerHTML = '<i class="fas fa-check"></i> Salvo';
        btnS.disabled  = true;

        // Mostra chip "Dados salvos"
        document.getElementById('infoHistChip').style.display = 'inline-flex';

        // Atualiza badge do histórico
        carregarContadorHistorico();
      } catch(e) {
        toast('Erro ao salvar: ' + e.message, 'error');
        document.getElementById('btnConfirmarSalvar').disabled = false;
        document.getElementById('btnConfirmarSalvar').innerHTML = '<i class="fas fa-cloud-arrow-up"></i> Salvar';
      }
    };

    /* ════════════════════════════════════════
       HISTÓRICO
    ════════════════════════════════════════ */
    function carregarContadorHistorico() {
      if (!window.fbNpsGet) return;
      window.fbNpsGet('nps').then(snap => {
        const data = snap.val() || {};
        let total = 0;
        Object.values(data).forEach(periodo => {
          total += Object.keys(periodo).length;
        });
        document.getElementById('histCount').textContent = total;
      }).catch(()=>{});
    }

    window.setTab = function(tab, preserveDash) {
      _activeTab = tab;
      document.getElementById('tabImportar').classList.toggle('active',   tab === 'importar');
      document.getElementById('tabHistorico').classList.toggle('active',  tab === 'historico');
      document.getElementById('tabAtendente').classList.toggle('active',  tab === 'atendente');

      document.getElementById('historicoSection').style.display  = tab === 'historico'  ? 'block' : 'none';
      document.getElementById('atendenteSection').style.display  = tab === 'atendente'  ? 'block' : 'none';

      if (tab === 'historico') {
        document.getElementById('uploadSection').style.display = 'none';
        document.getElementById('dashSection').style.display   = 'none';
        carregarHistorico();
      } else if (tab === 'atendente') {
        document.getElementById('uploadSection').style.display = 'none';
        document.getElementById('dashSection').style.display   = 'none';
        renderPorAtendente();
      } else {
        if (!preserveDash) {
          const temDados = _allRanking.length > 0;
          document.getElementById('dashSection').style.display   = temDados ? 'block' : 'none';
          document.getElementById('uploadSection').style.display = temDados ? 'none'  : 'block';
        }
      }
    };

    function carregarHistorico() {
      if (!window.fbNpsGet) {
        document.getElementById('histList').innerHTML =
          '<div class="empty-state"><i class="fas fa-wifi-slash"></i><p>Firebase não inicializado</p></div>';
        return;
      }
      document.getElementById('histList').innerHTML =
        '<div class="empty-state"><i class="fas fa-spinner fa-spin" style="opacity:.5;"></i><p>Carregando...</p></div>';

      window.fbNpsGet('nps').then(snap => {
        renderHistorico(snap.val() || {});
      }).catch(err => {
        document.getElementById('histList').innerHTML =
          `<div class="empty-state"><i class="fas fa-exclamation-circle"></i><p>Erro ao carregar: ${esc(err.message||'')}</p></div>`;
      });
    }

    function renderHistorico(data) {
      // data = { "2026-05": { pushId: {...}, ... }, ... }
      const periodos = Object.entries(data).sort((a,b) => b[0].localeCompare(a[0]));

      let total = 0;
      periodos.forEach(([, imp]) => total += Object.keys(imp).length);
      document.getElementById('histCount').textContent = total;

      if (!periodos.length) {
        document.getElementById('histList').innerHTML =
          '<div class="empty-state"><i class="fas fa-clock-rotate-left"></i><p>Nenhum período salvo ainda.<br>Importe um CSV e clique em "Salvar período".</p></div>';
        return;
      }

      let html = '';
      periodos.forEach(([periodo, imports]) => {
        const [yyyy, mm] = periodo.split('-');
        const mesNome = new Date(Number(yyyy), Number(mm)-1, 1)
          .toLocaleDateString('pt-BR', { month:'long', year:'numeric' });

        html += `<div class="month-group">
          <div class="hist-section-title">
            <i class="fas fa-calendar-alt"></i> ${mesNome}
          </div>`;

        Object.entries(imports)
          .sort((a,b) => (b[1].importadoEm||'').localeCompare(a[1].importadoEm||''))
          .forEach(([id, d]) => {
            const zona    = zonaInfo(d.npsGeral);
            const dataFmt = d.importadoEm
              ? new Date(d.importadoEm).toLocaleDateString('pt-BR',
                  {day:'2-digit',month:'2-digit',year:'numeric',hour:'2-digit',minute:'2-digit'})
              : '—';
            const tP = d.promotores||0, tS = d.passivos||0, tD = d.detratores||0, tT = d.totalPesquisas||0;

            html += `
            <div class="hist-card">
              <div class="hist-nps-block">
                <div class="hist-nps-val" style="color:${zona.color};">${d.npsGeral}</div>
                <div class="hist-zona-badge" style="background:${zona.bg};color:${zona.color};">
                  ${zona.label.replace('Zona de ','').replace('Zona ','')}
                </div>
                <div class="hist-dist" style="margin:6px auto 0;">
                  <div style="flex:${tP||1};background:var(--green);"></div>
                  <div style="flex:${tS||1};background:var(--blue);"></div>
                  <div style="flex:${tD||1};background:var(--red);"></div>
                </div>
              </div>
              <div class="hist-info">
                <div class="hist-title">${esc(d.label || d.nomeArquivo || periodo)}</div>
                <div class="hist-stats">
                  ${tT} pesquisas &nbsp;·&nbsp;
                  ${(d.ranking||[]).length} atendentes &nbsp;·&nbsp;
                  Escala 1–${d.escala||'?'} &nbsp;·&nbsp;
                  <span style="color:var(--green);">▮</span> ${tP} &nbsp;
                  <span style="color:var(--blue);">▮</span> ${tS} &nbsp;
                  <span style="color:var(--red);">▮</span> ${tD}
                </div>
                <div class="hist-meta">Salvo em ${dataFmt} por ${esc(d.importadoPor||'—')}</div>
              </div>
              <div class="hist-actions">
                <button class="btn-p" onclick="carregarSalvo('${esc(periodo)}','${esc(id)}')">
                  <i class="fas fa-eye"></i> Visualizar
                </button>
                <button class="btn-danger" onclick="deletarSalvo('${esc(periodo)}','${esc(id)}')" title="Excluir">
                  <i class="fas fa-trash"></i>
                </button>
              </div>
            </div>`;
          });

        html += '</div>';
      });

      document.getElementById('histList').innerHTML = html;
    }

    window.carregarSalvo = function(periodo, id) {
      if (!window.fbNpsGet) return;
      window.fbNpsGet('nps/' + periodo + '/' + id).then(snap => {
        const d = snap.val();
        if (!d) { toast('Dados não encontrados','error'); return; }

        // Carrega ranking (sem pesquisas individuais)
        _allRanking  = (d.ranking||[]).map(r => ({ ...r, pesquisas:[] }));
        _viewRanking = [..._allRanking];
        _scale       = d.escala || 10;
        _fileName    = d.nomeArquivo || periodo;
        _aggregated  = null; // não salvar novamente
        _histMode    = true;

        const tP=d.promotores||0, tS=d.passivos||0, tD=d.detratores||0, tT=d.totalPesquisas||0;
        const [yyyy,mm] = periodo.split('-');
        const mesNome = new Date(Number(yyyy),Number(mm)-1,1)
          .toLocaleDateString('pt-BR',{month:'long',year:'numeric'});

        atualizarKPIs(tP, tS, tD, tT, null);

        // Info bar
        document.getElementById('infoFile').textContent  = d.label || d.nomeArquivo || periodo;
        document.getElementById('infoScale').textContent = 'Escala 1–' + _scale;
        document.getElementById('infoCount').textContent = tT + ' pesquisas · ' + _allRanking.length + ' atendentes';
        document.getElementById('infoPeriod').style.display   = 'none';
        document.getElementById('infoHistChip').style.display = 'none';
        document.getElementById('btnSalvar').style.display    = 'none';

        // Banner
        const ban = document.getElementById('histBanner');
        document.getElementById('histBannerTxt').textContent =
          `Histórico: ${d.label ? esc(d.label) + ' — ' : ''}${mesNome}`;
        ban.style.display = 'flex';

        renderChart(_viewRanking);
        renderRanking(_viewRanking);

        // Muda para aba importar e exibe dash
        document.getElementById('historicoSection').style.display = 'none';
        document.getElementById('uploadSection').style.display    = 'none';
        document.getElementById('dashSection').style.display      = 'block';
        _activeTab = 'importar';
        document.getElementById('tabImportar').classList.add('active');
        document.getElementById('tabHistorico').classList.remove('active');

        toast('Período carregado: ' + (d.label || mesNome),'success');
      }).catch(e => toast('Erro: ' + esc(e.message||e),'error'));
    };

    window.deletarSalvo = function(periodo, id) {
      if (!confirm('Excluir este registro do histórico?\n\nEsta ação não pode ser desfeita.')) return;
      if (!window.fbNpsRemove) return;
      window.fbNpsRemove('nps/' + periodo + '/' + id).then(() => {
        toast('Registro excluído','success');
        carregarHistorico();
      }).catch(e => toast('Erro: ' + esc(e.message||e),'error'));
    };

    /* ════════════════════════════════════════
       GRÁFICO
    ════════════════════════════════════════ */
    // [v11.0] Cores do gráfico acompanham o modo escuro (canvas não segue o CSS).
    function npsEscuro() { return document.documentElement.getAttribute('data-modo') === 'escuro'; }
    function renderChart(ranking) {
      const top    = ranking.slice(0, Math.min(12, ranking.length));
      const labels = top.map(r => r.nome.split(' ').slice(0, 2).join(' '));
      const data   = top.map(r => r.nps);
      const colors = data.map(n =>
        n >= 75 ? 'rgba(21,128,61,.80)'
        : n >= 50 ? 'rgba(29,78,216,.80)'
        : n >= 0  ? 'rgba(180,83,9,.80)'
        : 'rgba(198,40,40,.80)'
      );
      document.getElementById('chartLabel').textContent = 'Top ' + top.length;
      const ctx = document.getElementById('npsChart').getContext('2d');
      if (_chartInst) _chartInst.destroy();
      _chartInst = new Chart(ctx, {
        type: 'bar',
        data: {
          labels,
          datasets: [{ label:'NPS', data, backgroundColor:colors, borderRadius:5, borderSkipped:false }]
        },
        options: {
          indexAxis: 'y',
          responsive: true,
          plugins: { legend: { display: false } },
          scales: {
            x: {
              min: -100, max: 100,
              grid: { color: () => npsEscuro() ? 'rgba(148,163,184,.18)' : 'rgba(0,0,0,.05)' },
              ticks: { font: { size:11, family:'Inter' } }
            },
            y: { ticks: { font: { size:11, family:'Inter' }, color: () => npsEscuro() ? '#cbd5e1' : '#334155' } }
          }
        }
      });
    }



    /* ════════════════════════════════════════
       EXPORTAR EXCEL — NPS POR COLABORADOR
    ════════════════════════════════════════ */
    window.exportarNpsExcel = function() {
      const ranking = _viewRanking || [];
      if (!ranking.length) { toast('Nenhum dado para exportar', 'error'); return; }

      // ── Monta CSV com BOM para Excel reconhecer UTF-8 ──
      const SEP = ';';
      const BOM = '\uFEFF';

      // Período (do infoPeriodTxt se disponível)
      const periodo = document.getElementById('infoPeriodTxt')
        ? document.getElementById('infoPeriodTxt').textContent || ''
        : '';
      const arquivo = document.getElementById('infoFile')
        ? document.getElementById('infoFile').textContent || 'NPS'
        : 'NPS';
      const agora = new Date().toLocaleString('pt-BR');

      // Cabeçalho
      const linhas = [
        ['Relatório NPS — SIM CLINICA MÉDICA E ODONTOLOGICA LTDA'],
        ['Gerado em: ' + agora + (periodo ? '  |  Período: ' + periodo : '')],
        [],
        [
          'Colaborador',
          'Total Avaliações',
          'Promotores',
          '% Promotores',
          'Passivos',
          '% Passivos',
          'Detratores',
          '% Detratores',
          'NPS'
        ]
      ];

      ranking.forEach(r => {
        const pct = v => r.total > 0 ? ((v / r.total) * 100).toFixed(1).replace('.', ',') + '%' : '0%';
        linhas.push([
          r.nome,
          r.total,
          r.p,
          pct(r.p),
          r.s,
          pct(r.s),
          r.d,
          pct(r.d),
          r.nps
        ]);
      });

      // Linha de totais
      const totP = ranking.reduce((s,r) => s+r.p, 0);
      const totS = ranking.reduce((s,r) => s+r.s, 0);
      const totD = ranking.reduce((s,r) => s+r.d, 0);
      const totT = ranking.reduce((s,r) => s+r.total, 0);
      const npsGeral = totT > 0 ? Math.round(((totP - totD) / totT) * 100) : 0;
      const pctG = v => totT > 0 ? ((v/totT)*100).toFixed(1).replace('.',',')+'%' : '0%';

      linhas.push([]);
      linhas.push([
        'TOTAL GERAL',
        totT,
        totP, pctG(totP),
        totS, pctG(totS),
        totD, pctG(totD),
        npsGeral
      ]);

      // Converte para CSV string
      const csv = BOM + linhas.map(row =>
        row.map(cell => {
          const s = String(cell ?? '');
          // Envolve em aspas se tiver separador, aspas ou quebra
          return s.includes(SEP) || s.includes('"') || s.includes('\n')
            ? '"' + s.replace(/"/g, '""') + '"'
            : s;
        }).join(SEP)
      ).join('\r\n');

      // Download
      const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
      const url  = URL.createObjectURL(blob);
      const a    = document.createElement('a');
      a.href     = url;
      a.download = 'NPS_Colaboradores_' + new Date().toISOString().slice(0,10) + '.csv';
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
      toast('Relatório exportado com sucesso!', 'success');
    };

    /* ════════════════════════════════════════
       ABA POR ATENDENTE
    ════════════════════════════════════════ */
    window.copiarId = function(id, e) {
      if (!id || id === '—') return;
      e && e.stopPropagation();
      navigator.clipboard.writeText(id).then(() => {
        toast('ID copiado: ' + id, 'success');
      }).catch(() => {
        const el = document.createElement('textarea');
        el.value = id; document.body.appendChild(el);
        el.select(); document.execCommand('copy');
        document.body.removeChild(el);
        toast('ID copiado: ' + id, 'success');
      });
    };

    window.copiarTodosIds = function() {
      const filtroTipo = document.getElementById('filtroTipoAtend').value;
      const busca = (document.getElementById('searchAtend').value || '').toLowerCase();
      let ids = [];
      (_viewRanking || []).forEach(r => {
        if (busca && !r.nome.toLowerCase().includes(busca)) return;
        (r.pesquisas || []).forEach(p => {
          if (!p.idCaso) return;
          if (filtroTipo && p.tipo !== filtroTipo) return;
          ids.push(p.idCaso);
        });
      });
      if (!ids.length) { toast('Nenhum ID encontrado com os filtros atuais', 'error'); return; }
      const txt = ids.join('\n');
      navigator.clipboard.writeText(txt).then(() => {
        toast(ids.length + ' IDs copiados!', 'success');
      }).catch(() => {
        const el = document.createElement('textarea');
        el.value = txt; document.body.appendChild(el);
        el.select(); document.execCommand('copy');
        document.body.removeChild(el);
        toast(ids.length + ' IDs copiados!', 'success');
      });
    };

    // Estado dos filtros individuais por atendente
    const _atendFiltros = {}; // { i: { tipo:'', busca:'' } }

    function getFiltroAtend(i) {
      return _atendFiltros[i] || { tipo: '', busca: '' };
    }

    window.setFiltroAtend = function(i, campo, valor) {
      if (!_atendFiltros[i]) _atendFiltros[i] = { tipo:'', busca:'' };
      _atendFiltros[i][campo] = valor;
      renderBodyAtend(i);
    };

    function renderBodyAtend(i) {
      const r = (_viewRanking || [])[i];
      if (!r) return;
      const f = getFiltroAtend(i);
      const buscaId = f.busca.toLowerCase().trim();

      // Filtra pesquisas deste atendente pelos filtros locais
      const pesquisasFilt = (r.pesquisas || []).filter(p => {
        if (f.tipo && p.tipo !== f.tipo) return false;
        if (buscaId && p.idCaso && !String(p.idCaso).toLowerCase().includes(buscaId)) return false;
        return true;
      });

      const hasId   = r.pesquisas.some(p => p.idCaso);
      const hasData = pesquisasFilt.some(p => p.data);
      const hasCom  = pesquisasFilt.some(p => p.comentario);
      const idsAtend = pesquisasFilt.filter(p => p.idCaso).map(p => p.idCaso);

      // Contagem total (sem filtro de tipo) para os badges do header
      const tots = (r.pesquisas||[]).reduce((acc,p)=>{ acc[p.tipo]=(acc[p.tipo]||0)+1; return acc; },{});

      const thStyle = 'padding:8px 10px;text-align:left;color:var(--gray-500);font-size:10px;font-weight:800;text-transform:uppercase;letter-spacing:.4px;background:var(--gray-50);border-bottom:1px solid var(--gray-200);position:sticky;top:0;';

      const rows = pesquisasFilt.slice(0,500).map(p => `<tr style="border-bottom:1px solid var(--gray-100);">
        <td style="padding:7px 10px;text-align:center;">
          <div style="display:flex;align-items:center;gap:6px;justify-content:center;">
            <span class="note-circle n-${p.tipo}">${p.val}</span>
            ${p.idCaso ? `<span style="font-size:10px;font-weight:700;color:var(--gray-500);font-family:monospace;background:var(--gray-100);border:1px solid var(--gray-200);border-radius:5px;padding:1px 6px;">${esc(String(p.idCaso))}</span>` : ''}
          </div>
        </td>
        <td style="padding:7px 10px;">${p.tipo==='p'?'<span class="badge b-excel">Promotor</span>':p.tipo==='d'?'<span class="badge b-crit">Detrator</span>':'<span class="badge b-qual">Passivo</span>'}</td>
        ${hasData ? `<td style="padding:7px 10px;color:var(--gray-500);white-space:nowrap;">${esc(p.data||'—')}</td>` : ''}
        ${hasCom  ? `<td style="padding:7px 10px;max-width:240px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${esc(p.comentario||'—')}</td>` : ''}
      </tr>`).join('');

      const overflow = pesquisasFilt.length > 500
        ? `<tr><td colspan="10" style="text-align:center;padding:8px;font-size:11px;color:var(--gray-400);">Exibindo 500 de ${pesquisasFilt.length}</td></tr>` : '';

      const body = document.getElementById('ab-' + i);
      if (!body) return;
      body.innerHTML = `<div style="padding:14px 18px 6px;">
        <!-- Filtros individuais -->
        <div style="display:flex;gap:8px;flex-wrap:wrap;margin-bottom:12px;align-items:center;">
          <div style="display:flex;border:1.5px solid var(--gray-200);border-radius:9px;overflow:hidden;">
            ${['','p','s','d'].map(t => {
              const labels = {'':`Todos (${r.total})`, p:`▲ Promotores (${tots.p||0})`, s:`▬ Passivos (${tots.s||0})`, d:`▼ Detratores (${tots.d||0})`};
              const colors = {p:'var(--green)', s:'var(--blue)', d:'var(--red)', '':'var(--navy)'};
              const active = f.tipo === t;
              return `<button onclick="setFiltroAtend(${i},'tipo','${t}')" style="padding:5px 11px;border:none;font-family:inherit;font-size:11px;font-weight:700;cursor:pointer;transition:all .15s;background:${active?(colors[t]||'var(--navy)'):'white'};color:${active?'white':(colors[t]||'var(--gray-600)')};">${labels[t]}</button>`;
            }).join('')}
          </div>


          <span style="font-size:11px;color:var(--gray-400);margin-left:auto;">${pesquisasFilt.length} resultado(s)</span>
        </div>
        <!-- Tabela -->
        <div style="overflow:auto;max-height:400px;border:1px solid var(--gray-200);border-radius:10px;">
          <table style="width:100%;border-collapse:collapse;font-size:12px;">
            <thead>
              <tr>
                <th style="${thStyle}text-align:center;">Nota${hasId?' · ID Caso':''}</th>
                <th style="${thStyle}">Tipo</th>
                ${hasData ? `<th style="${thStyle}">Data</th>` : ''}
                ${hasCom  ? `<th style="${thStyle}">Comentário</th>` : ''}
              </tr>
            </thead>
            <tbody>${rows}${overflow}</tbody>
          </table>
        </div>
      </div>`;
    }

    window.renderPorAtendente = function() {
      const c = document.getElementById('atendCardsContainer');
      if (!c) return;
      const ranking = _viewRanking || [];
      if (!ranking.length) {
        c.innerHTML = `<div style="text-align:center;padding:40px;color:var(--gray-400);">
          <i class="fas fa-file-import" style="font-size:2rem;display:block;margin-bottom:10px;opacity:.3;"></i>
          Importe um arquivo para visualizar por atendente.</div>`;
        return;
      }

      const busca = (document.getElementById('searchAtend').value || '').toLowerCase();
      let html = '';

      ranking.filter(r => !busca || r.nome.toLowerCase().includes(busca)).forEach((r, i) => {
        const npsColor = zonaInfo(r.nps).color;
        const tots = (r.pesquisas||[]).reduce((acc,p)=>{ acc[p.tipo]=(acc[p.tipo]||0)+1; return acc; },{});
        const hasId = (r.pesquisas||[]).some(p => p.idCaso);

        html += `<div class="atend-card" id="ac-${i}">
          <div class="atend-card-header" onclick="toggleAtendCard(${i})">
            <div>
              <div class="atend-nome">${esc(r.nome)}</div>
              <div style="font-size:11px;color:var(--gray-400);margin-top:2px;">${r.total} avaliação(ões)${hasId?' · com IDs':''}</div>
            </div>
            <div class="atend-stats">
              <span class="atend-nps-badge" style="background:${npsColor}20;color:${npsColor};">NPS ${r.nps}</span>
              ${(tots.p||0)>0?`<span style="font-size:11px;color:var(--green);font-weight:700;">▲ ${tots.p}</span>`:''}
              ${(tots.s||0)>0?`<span style="font-size:11px;color:var(--blue);font-weight:700;">▬ ${tots.s}</span>`:''}
              ${(tots.d||0)>0?`<span style="font-size:11px;color:var(--red);font-weight:700;">▼ ${tots.d}</span>`:''}
              <i class="fas fa-chevron-down" id="aci-${i}" style="font-size:11px;color:var(--gray-400);transition:transform .2s;margin-left:4px;"></i>
            </div>
          </div>
          <div class="atend-body" id="ab-${i}"></div>
        </div>`;
      });

      if (!html) html = '<div style="text-align:center;padding:30px;color:var(--gray-400);">Nenhum atendente encontrado.</div>';
      c.innerHTML = html;
    };

    window.toggleAtendCard = function(i) {
      const body = document.getElementById('ab-' + i);
      const icon = document.getElementById('aci-' + i);
      const isOpen = body.classList.contains('open');
      if (!isOpen) {
        body.classList.add('open');
        if (icon) icon.style.transform = 'rotate(180deg)';
        renderBodyAtend(i); // renderiza só quando abre
      } else {
        body.classList.remove('open');
        if (icon) icon.style.transform = '';
      }
    };

    window.copiarIdsAtend = function(i, e) {
      e && e.stopPropagation();
      const r = (_viewRanking||[])[i];
      if (!r) return;
      const f = getFiltroAtend(i);
      const ids = (r.pesquisas||[])
        .filter(p => p.idCaso && (!f.tipo || p.tipo === f.tipo) && (!f.busca || String(p.idCaso).toLowerCase().includes(f.busca.toLowerCase())))
        .map(p => String(p.idCaso));
      if (!ids.length) { toast('Nenhum ID para copiar', 'error'); return; }
      navigator.clipboard.writeText(ids.join('\n')).then(() => {
        toast(ids.length + ' IDs copiados!', 'success');
      }).catch(() => {
        const el = document.createElement('textarea');
        el.value = ids.join('\n'); document.body.appendChild(el);
        el.select(); document.execCommand('copy'); document.body.removeChild(el);
        toast(ids.length + ' IDs copiados!', 'success');
      });
    };

    /* ════════════════════════════════════════
       RANKING TABLE
    ════════════════════════════════════════ */
    function renderRanking(ranking) {
      _openRow = null;
      document.getElementById('rankLabel').textContent = ranking.length + ' atendente(s)';
      const tbody = document.getElementById('rankBody');
      if (!ranking.length) {
        tbody.innerHTML = `<tr><td colspan="6"><div class="empty-state">
          <i class="fas fa-user-slash"></i><p>Nenhum atendente encontrado</p>
        </div></td></tr>`;
        return;
      }

      const hasData = !!_colMap.data;
      const hasCom  = !!_colMap.comentario;
      const temPesquisas = ranking.some(r => r.pesquisas && r.pesquisas.length > 0);

      let html = '';
      ranking.forEach((r, i) => {
        const medal    = i===0?'🥇':i===1?'🥈':i===2?'🥉':'';
        const pos      = medal || `<span class="rank-num">#${i+1}</span>`;
        const npsColor = zonaInfo(r.nps).color;

        let detalheHtml = '';
        if (!temPesquisas || !r.pesquisas || !r.pesquisas.length) {
          // Modo histórico — sem pesquisas individuais
          detalheHtml = `<div style="text-align:center;padding:16px;font-size:12px;color:var(--gray-400);">
            <i class="fas fa-info-circle"></i>
            Pesquisas individuais não disponíveis — dados carregados do histórico.
            <div style="margin-top:8px;display:flex;justify-content:center;gap:20px;font-weight:700;">
              <span style="color:var(--green);">▲ ${r.p} promotores</span>
              <span style="color:var(--blue);">▬ ${r.s} passivos</span>
              <span style="color:var(--red);">▼ ${r.d} detratores</span>
            </div>
          </div>`;
        } else {
          const hasId  = r.pesquisas.some(p => p.idCaso);
          const dtHead = `<tr>
            ${hasId   ? '<th>ID Caso</th>' : ''}
            <th>Nota</th><th>Tipo</th>
            ${hasData ? '<th>Data</th>' : ''}
            ${hasCom  ? '<th>Comentário</th>' : ''}
          </tr>`;
          const detRows = r.pesquisas.slice(0,200).map(p => `<tr>
            ${hasId   ? `<td><span class="id-chip" onclick="copiarId('${esc(p.idCaso||'')}',event)" title="Clique para copiar">${esc(p.idCaso||'—')}</span></td>` : ''}
            <td><span class="note-circle n-${p.tipo}">${p.val}</span></td>
            <td>${p.tipo==='p'
              ? '<span class="badge b-excel">Promotor</span>'
              : p.tipo==='d'
              ? '<span class="badge b-crit">Detrator</span>'
              : '<span class="badge b-qual">Passivo</span>'
            }</td>
            ${hasData ? `<td style="color:var(--gray-500);">${esc(p.data||'—')}</td>` : ''}
            ${hasCom  ? `<td style="max-width:280px;overflow:hidden;text-overflow:ellipsis;">${esc(p.comentario||'—')}</td>` : ''}
          </tr>`).join('');
          const aviso = r.pesquisas.length > 200
            ? `<tr><td colspan="${2+(hasData?1:0)+(hasCom?1:0)}" style="text-align:center;font-size:11px;color:var(--gray-400);padding:8px;">
                Exibindo 200 de ${r.pesquisas.length} pesquisas</td></tr>` : '';
          detalheHtml = `<div class="det-table-wrap">
            <table class="det-table"><thead>${dtHead}</thead><tbody>${detRows}${aviso}</tbody></table>
          </div>`;
        }

        html += `
        <tr class="main-row" id="mrow-${i}" onclick="toggleDetail(${i})">
          <td>${pos}</td>
          <td style="font-weight:700;">${esc(r.nome)}</td>
          <td class="num">${r.total}</td>
          <td class="num"><span class="nps-num" style="color:${npsColor}">${r.nps}</span></td>
          <td>${badgeZona(r.nps)}</td>
          <td><button class="expand-btn" id="ebtn-${i}"><i class="fas fa-chevron-down" style="font-size:10px;" id="eico-${i}"></i></button></td>
        </tr>
        <tr class="detail-row" id="drow-${i}" style="display:none;">
          <td colspan="6">
            <div class="detail-inner">
              <div class="detail-ttl">
                <i class="fas fa-receipt"></i>
                ${esc(r.nome)} &middot; ${r.total} pesquisa(s) &middot; NPS <strong>${r.nps}</strong>
                &nbsp;·&nbsp;
                <span style="color:var(--green);">▮</span> ${r.p} prom &nbsp;
                <span style="color:var(--blue);">▮</span> ${r.s} pass &nbsp;
                <span style="color:var(--red);">▮</span> ${r.d} detr
              </div>
              ${detalheHtml}
            </div>
          </td>
        </tr>`;
      });
      tbody.innerHTML = html;
    }

    window.toggleDetail = function(i) {
      if (_openRow !== null && _openRow !== i) {
        const old  = document.getElementById('drow-' + _openRow);
        const oico = document.getElementById('eico-' + _openRow);
        const omrow= document.getElementById('mrow-' + _openRow);
        if (old)   old.style.display = 'none';
        if (oico)  oico.className    = 'fas fa-chevron-down';
        if (omrow) omrow.classList.remove('open');
      }
      const drow = document.getElementById('drow-' + i);
      const ico  = document.getElementById('eico-' + i);
      const mrow = document.getElementById('mrow-' + i);
      if (!drow) return;
      const isOpen = drow.style.display !== 'none';
      drow.style.display = isOpen ? 'none' : '';
      mrow.classList.toggle('open', !isOpen);
      if (ico) ico.className = isOpen ? 'fas fa-chevron-down' : 'fas fa-chevron-up';
      _openRow = isOpen ? null : i;
    };

    /* ════════════════════════════════════════
       FILTRO E RESET
    ════════════════════════════════════════ */
    window.filtrar = function(q) {
      const nq = (q || '').toLowerCase().trim();
      _viewRanking = nq
        ? _allRanking.filter(r => r.nome.toLowerCase().includes(nq))
        : [..._allRanking];
      renderChart(_viewRanking);
      renderRanking(_viewRanking);
      if (_activeTab === 'atendente') renderPorAtendente();
    };

    window.voltarUpload = function() {
      _rawData = []; _headers = []; _colMap = {};
      _allRanking = []; _viewRanking = []; _openRow = null; _aggregated = null; _histMode = false;
      if (_chartInst) { _chartInst.destroy(); _chartInst = null; }
      document.getElementById('dashSection').style.display    = 'none';
      document.getElementById('historicoSection').style.display = 'none';
      document.getElementById('uploadSection').style.display  = 'block';
      document.getElementById('fileInput').value  = '';
      document.getElementById('searchInput').value = '';
      document.getElementById('infoPeriod').style.display = 'none';
      document.getElementById('histBanner').style.display = 'none';
      document.getElementById('btnSalvar').style.display   = 'none';
      _activeTab = 'importar';
      document.getElementById('tabImportar').classList.add('active');
      document.getElementById('tabHistorico').classList.remove('active');
    };

    /* ── helper ── */
    function esc(s) {
      return String(s||'').replace(/&/g,'&amp;').replace(/</g,'&lt;')
                          .replace(/>/g,'&gt;').replace(/"/g,'&quot;');
    }

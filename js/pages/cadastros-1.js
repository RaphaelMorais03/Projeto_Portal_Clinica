/* [v9.0] Bloco movido da página para um arquivo estático. */
    import { initializeApp } from "https://www.gstatic.com/firebasejs/11.6.0/firebase-app.js";
    import { getAuth, onAuthStateChanged } from "https://www.gstatic.com/firebasejs/11.6.0/firebase-auth.js";
    import { getDatabase, ref, get } from "https://www.gstatic.com/firebasejs/11.6.0/firebase-database.js";
    import {
      getFirestore, collection, doc, getDocs, getDoc, setDoc, updateDoc, deleteDoc, query, orderBy
    } from "https://www.gstatic.com/firebasejs/11.6.0/firebase-firestore.js";

    const app  = initializeApp(window.FIREBASE_CONFIG);
    const auth = getAuth(app);
    const rtdb = getDatabase(app);
    const db   = getFirestore(app);
    window.initFirebaseUtils(rtdb, ref, get);

    let currentUser = null;
    let parceiros = [];       // [{id, nome, tipo, ativo, ...}]
    let profissionaisRTDB = []; // [{key, nome, especialidade}]
    let examesCache = [];     // exames do parceiro selecionado
    let editandoParceiroId = null;
    let editandoExameId = null;

    function slugify(s){
      return (s||'').normalize('NFD').replace(/[̀-ͯ]/g,'').toLowerCase()
        .replace(/[^a-z0-9]+/g,'_').replace(/^_+|_+$/g,'').slice(0,60) || ('x'+Date.now());
    }

    window.tab = function(name){
      document.querySelectorAll('.tab-btn').forEach(b=>b.classList.remove('active'));
      document.querySelectorAll('.tab-pane').forEach(p=>p.classList.remove('active'));
      const idx = ['parceiros','exames'].indexOf(name);
      if (idx>=0) document.querySelectorAll('.tab-btn')[idx].classList.add('active');
      document.getElementById('pane-'+name).classList.add('active');
    };

    // ───────── PARCEIROS ─────────
    async function carregarParceiros(){
      const snap = await getDocs(query(collection(db,'parceiros'), orderBy('nome')));
      parceiros = snap.docs.map(d=>({id:d.id, ...d.data()}));
      document.getElementById('countParceiros').textContent = parceiros.length;
      renderParceiros(parceiros);
      const sel = document.getElementById('selParceiroExames');
      sel.innerHTML = '<option value="">Selecione um parceiro...</option>' +
        parceiros.map(p=>`<option value="${p.id}">${esc(p.nome)} ${p.tipo==='interno'?'(interno)':''}</option>`).join('');
    }

    function renderParceiros(lista){
      const el = document.getElementById('listaParceiros');
      if (!lista.length){ el.innerHTML = '<div class="empty-state"><i class="fas fa-handshake"></i><p>Nenhum parceiro cadastrado.</p></div>'; return; }
      el.innerHTML = lista.map(p => `
        <div class="row">
          <div class="row-avatar">${esc((p.nome||'?')[0].toUpperCase())}</div>
          <div class="row-info">
            <div class="row-name">${esc(p.nome)}</div>
            <div class="row-sub">
              <span class="tag ${p.tipo==='interno'?'interno':''}">${p.tipo==='interno'?'Interno':'Externo'}</span>
              ${p.ativo===false ? '<span class="tag inativo">Inativo</span>' : ''}
              ${p.observacoes ? ' · '+esc(p.observacoes) : ''}
            </div>
          </div>
          <div style="display:flex;gap:6px;">
            <button class="btn-s" style="padding:6px 10px;" onclick="abrirModalParceiro('${p.id}')"><i class="fas fa-pen"></i></button>
            <button class="btn-r" style="padding:6px 10px;" onclick="excluirParceiro('${p.id}')"><i class="fas fa-trash"></i></button>
          </div>
        </div>`).join('');
    }

    window.filtrarParceiros = function(){
      const q = (document.getElementById('buscaParceiro').value||'').toLowerCase();
      renderParceiros(parceiros.filter(p => (p.nome||'').toLowerCase().includes(q)));
    };

    window.abrirModalParceiro = function(id){
      editandoParceiroId = id || null;
      document.getElementById('modalParceiroTitle').textContent = id ? 'Editar Parceiro' : 'Novo Parceiro';
      document.getElementById('pcNome').value = '';
      document.getElementById('pcTipo').value = 'interno';
      document.getElementById('pcObs').value = '';
      document.getElementById('pcAtivo').checked = true;
      if (id){
        const p = parceiros.find(x=>x.id===id);
        if (p){
          document.getElementById('pcNome').value = p.nome||'';
          document.getElementById('pcTipo').value = p.tipo||'interno';
          document.getElementById('pcObs').value = p.observacoes||'';
          document.getElementById('pcAtivo').checked = p.ativo!==false;
        }
      }
      document.getElementById('modalParceiro').classList.add('open');
    };
    window.fecharModalParceiro = function(){ document.getElementById('modalParceiro').classList.remove('open'); };

    window.salvarParceiro = async function(){
      const nome = document.getElementById('pcNome').value.trim();
      if (!nome){ toast('Informe o nome do parceiro','error'); return; }
      const now = new Date().toISOString();
      const data = {
        nome,
        tipo: document.getElementById('pcTipo').value,
        observacoes: document.getElementById('pcObs').value.trim(),
        ativo: document.getElementById('pcAtivo').checked,
        updatedAt: now, updatedBy: currentUser.email
      };
      try {
        if (editandoParceiroId){
          await updateDoc(doc(db,'parceiros',editandoParceiroId), data);
        } else {
          const id = 'p_' + slugify(nome) + '_' + Date.now().toString(36).slice(-4);
          await setDoc(doc(db,'parceiros',id), {...data, createdAt: now, createdBy: currentUser.email});
        }
        toast('Parceiro salvo!','success');
        fecharModalParceiro();
        await carregarParceiros();
      } catch(e){ toast('Erro: '+e.message,'error'); }
    };

    window.excluirParceiro = async function(id){
      const p = parceiros.find(x=>x.id===id);
      if (!confirm(`Remover o parceiro "${p?.nome||id}"? Os exames dele não serão apagados automaticamente — revise a aba Exames antes.`)) return;
      try { await deleteDoc(doc(db,'parceiros',id)); toast('Parceiro removido','success'); await carregarParceiros(); }
      catch(e){ toast('Erro: '+e.message,'error'); }
    };

    // ───────── PROFISSIONAIS (lidos da Realtime Database — cadastro já existente em admin.html) ─────────
    // [v10.5] médicos vêm do cadastro central (pessoas); admin/profissionais fica só para quem ainda não está nele
    let pessoasCentral = {};
    async function carregarProfissionaisRTDB(){
      const ler = async p => { try { const s = await get(ref(rtdb, p)); return s.exists() ? s.val() : {}; } catch(e){ return {}; } };
      const [obj, pes] = await Promise.all([ler('admin/profissionais'), ler('pessoas')]);
      profissionaisRTDB = Object.entries(obj).map(([key,p]) => ({key, ...p}));
      pessoasCentral = pes;
      const nomeP = p => p.nomeExibicao || p.nomeCompleto || '';
      const medicos = Object.entries(pes).filter(([,p]) => p && p.ativo !== false && p.categoria === 'medico')
        .sort((a,b) => nomeP(a[1]).localeCompare(nomeP(b[1]), 'pt'));
      const ligados = new Set(medicos.map(([,p]) => p.legado && p.legado.adminProfKey).filter(Boolean));
      const nomes = new Set(medicos.map(([,p]) => medCentral.norm(nomeP(p))));
      const sel = document.getElementById('exProfissional');
      const opt = (v, nome, esp) => `<option value="${esc(v)}">${esc(nome)}${esp?' — '+esc(esp):''}</option>`;
      sel.innerHTML = '<option value="">— Nenhum —</option>' +
        medicos.map(([k,p]) => opt('pes:'+k, nomeP(p), p.especialidade)).join('') +
        profissionaisRTDB.filter(p => !ligados.has(p.key) && !nomes.has(medCentral.norm(p.nome))).map(p => opt('rtdb:'+p.key, p.nome, p.especialidade)).join('') +
        '<option value="" disabled>Médico novo: cadastre no Cronograma ou em Fechamentos</option>';
    }
    // valor salvo no exame -> opção equivalente na lista de hoje (nunca perde o que já estava escolhido)
    function opcaoProfissional(profissionalId){
      if (!profissionalId) return '';
      let valor = profissionalId;
      if (valor.startsWith('pes:')) valor = 'pes:' + medCentral.destino(pessoasCentral, valor.slice(4));
      if (valor.startsWith('rtdb:')) {
        const pid = Object.keys(pessoasCentral).find(k => (pessoasCentral[k].legado || {}).adminProfKey === valor.slice(5));
        if (pid) valor = 'pes:' + medCentral.destino(pessoasCentral, pid);
      }
      const sel = document.getElementById('exProfissional');
      if (![...sel.options].some(o => o.value === valor)) sel.add(new Option((nomeProfissional(valor) || 'Profissional') + ' (atual)', valor));
      return valor;
    }
    function nomeProfissional(profissionalId){
      if (!profissionalId) return '';
      if (profissionalId.startsWith('pes:')){
        const p = pessoasCentral[medCentral.destino(pessoasCentral, profissionalId.slice(4))];
        return p ? (p.nomeExibicao || p.nomeCompleto) : '(profissional removido)';
      }
      if (profissionalId.startsWith('rtdb:')){
        const key = profissionalId.slice(5);
        const p = profissionaisRTDB.find(x=>x.key===key);
        return p ? p.nome : '(profissional removido)';
      }
      return '(profissional legado — reselecione)';
    }

    // ───────── EXAMES (subcoleção parceiros/{id}/exames) ─────────
    window.carregarExamesDoParceiro = async function(){
      const parceiroId = document.getElementById('selParceiroExames').value;
      document.getElementById('btnNovoExame').disabled = !parceiroId;
      if (!parceiroId){ examesCache = []; renderExames([]); document.getElementById('avisoDivergentes').style.display='none'; return; }
      const snap = await getDocs(query(collection(db,'parceiros',parceiroId,'exames'), orderBy('categoria')));
      examesCache = snap.docs.map(d=>({id:d.id, ...d.data()}));
      const divergentes = examesCache.filter(e=>e._precoDivergente).length;
      const avisoEl = document.getElementById('avisoDivergentes');
      if (divergentes){ avisoEl.style.display='inline-flex'; avisoEl.textContent = divergentes + ' exame(s) com preço divergente — revisar'; }
      else avisoEl.style.display = 'none';
      filtrarExames();
    };

    function renderExames(lista){
      const el = document.getElementById('listaExames');
      if (!document.getElementById('selParceiroExames').value){ el.innerHTML = '<div class="empty-state"><i class="fas fa-arrow-up"></i><p>Selecione um parceiro para ver os exames dele.</p></div>'; return; }
      if (!lista.length){ el.innerHTML = '<div class="empty-state"><i class="fas fa-stethoscope"></i><p>Nenhum exame cadastrado para este parceiro.</p></div>'; return; }
      el.innerHTML = lista.map(e => `
        <div class="row">
          <div class="row-avatar" style="background:${e._precoDivergente?'var(--red)':'var(--navy)'};"><i class="fas fa-stethoscope" style="font-size:13px;"></i></div>
          <div class="row-info">
            <div class="row-name">${esc(e.nome)}</div>
            <div class="row-sub">
              ${esc(e.categoria||'')} · Cartão R$ ${fmtMoeda(e.preco_ct)} · Particular R$ ${fmtMoeda(e.preco_pt)}
              ${e.profissionalId ? ' · '+esc(nomeProfissional(e.profissionalId)) : ''}
              ${e._precoDivergente ? ' <span class="tag divergente">preço divergente — revisar</span>' : ''}
              ${e.ativo===false ? ' <span class="tag inativo">Inativo</span>' : ''}
            </div>
          </div>
          <div style="display:flex;gap:6px;">
            <button class="btn-s" style="padding:6px 10px;" onclick="abrirModalExame('${e.id}')"><i class="fas fa-pen"></i></button>
            <button class="btn-r" style="padding:6px 10px;" onclick="excluirExame('${e.id}')"><i class="fas fa-trash"></i></button>
          </div>
        </div>`).join('');
    }

    window.filtrarExames = function(){
      const q = (document.getElementById('buscaExame').value||'').toLowerCase();
      renderExames(examesCache.filter(e => (e.nome||'').toLowerCase().includes(q) || (e.categoria||'').toLowerCase().includes(q)));
    };

    window.abrirModalExame = function(id){
      const parceiroId = document.getElementById('selParceiroExames').value;
      if (!parceiroId){ toast('Selecione um parceiro primeiro','error'); return; }
      editandoExameId = id || null;
      document.getElementById('modalExameTitle').textContent = id ? 'Editar Exame' : 'Novo Exame';
      document.getElementById('exNome').value = '';
      document.getElementById('exCategoria').value = '';
      document.getElementById('exPrecoCt').value = '';
      document.getElementById('exPrecoPt').value = '';
      document.getElementById('exProfissional').value = '';
      document.getElementById('exPreparo').value = '';
      document.getElementById('exObservacao').value = '';
      document.getElementById('exAtivo').checked = true;
      if (id){
        const e = examesCache.find(x=>x.id===id);
        if (e){
          document.getElementById('exNome').value = e.nome||'';
          document.getElementById('exCategoria').value = e.categoria||'';
          document.getElementById('exPrecoCt').value = e.preco_ct ?? '';
          document.getElementById('exPrecoPt').value = e.preco_pt ?? '';
          document.getElementById('exProfissional').value = opcaoProfissional(e.profissionalId); // [v10.5]
          document.getElementById('exPreparo').value = e.preparo||'';
          document.getElementById('exObservacao').value = e.observacao||'';
          document.getElementById('exAtivo').checked = e.ativo!==false;
        }
      }
      document.getElementById('modalExame').classList.add('open');
    };
    window.fecharModalExame = function(){ document.getElementById('modalExame').classList.remove('open'); };

    window.salvarExame = async function(){
      const parceiroId = document.getElementById('selParceiroExames').value;
      const nome = document.getElementById('exNome').value.trim();
      if (!nome){ toast('Informe o nome do exame','error'); return; }
      const now = new Date().toISOString();
      const ctVal = document.getElementById('exPrecoCt').value;
      const ptVal = document.getElementById('exPrecoPt').value;
      const data = {
        nome,
        categoria: document.getElementById('exCategoria').value.trim(),
        profissionalId: document.getElementById('exProfissional').value || null,
        preco_ct: ctVal === '' ? null : Number(ctVal),
        preco_pt: ptVal === '' ? null : Number(ptVal),
        preparo: document.getElementById('exPreparo').value.trim(),
        observacao: document.getElementById('exObservacao').value.trim(),
        ativo: document.getElementById('exAtivo').checked,
        updatedAt: now, updatedBy: currentUser.email
      };
      try {
        if (editandoExameId){
          // preserva flags de origem/divergencia ja existentes, so atualiza campos editaveis
          await updateDoc(doc(db,'parceiros',parceiroId,'exames',editandoExameId), data);
        } else {
          const id = 'e_' + slugify(nome) + '_' + Date.now().toString(36).slice(-4);
          await setDoc(doc(db,'parceiros',parceiroId,'exames',id), {
            ...data, caracteristica:'', beneficio:'', _precoDivergente:false, _origemIds:[],
            createdAt: now, createdBy: currentUser.email
          });
        }
        toast('Exame salvo!','success');
        fecharModalExame();
        await carregarExamesDoParceiro();
      } catch(e){ toast('Erro: '+e.message,'error'); }
    };

    window.excluirExame = async function(id){
      const parceiroId = document.getElementById('selParceiroExames').value;
      if (!confirm('Remover este exame?')) return;
      try { await deleteDoc(doc(db,'parceiros',parceiroId,'exames',id)); toast('Exame removido','success'); await carregarExamesDoParceiro(); }
      catch(e){ toast('Erro: '+e.message,'error'); }
    };

    // ───────── AUTH GATE (mesmo padrão do admin.html) ─────────
    onAuthStateChanged(auth, async (user) => {
      if (!user) { voltarAoLogin(); return; }
      try {
        const snap = await get(ref(rtdb, `admin/usuarios/${user.uid}`));
        const perms = snap.exists() ? (snap.val().perms || {}) : {};
        if (!perms.admin) { irPara('../login.html'); return; }
      } catch(e) { irPara('../login.html'); return; }

      currentUser = user;
      document.getElementById('loadingScreen').style.display = 'none';
      // [v1.2] Erros de uma fonte não bloqueiam os cadastros da outra.
      const resultados = await Promise.allSettled([carregarProfissionaisRTDB(), carregarParceiros()]);
      if (resultados[1].status === 'rejected') {
        console.error('[cadastros] parceiros:', resultados[1].reason);
        document.getElementById('listaParceiros').innerHTML =
          '<p class="empty-state" role="status">Não foi possível carregar os parceiros. Atualize a página para tentar novamente.</p>';
        toast('Falha ao carregar parceiros.', 'error');
      }
    });

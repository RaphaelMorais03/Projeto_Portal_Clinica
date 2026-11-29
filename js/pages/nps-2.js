/* [v9.0] Bloco movido da página para um arquivo estático. */
    import { initializeApp }               from "https://www.gstatic.com/firebasejs/11.6.0/firebase-app.js";
    import { getAuth, onAuthStateChanged } from "https://www.gstatic.com/firebasejs/11.6.0/firebase-auth.js";
    import { getDatabase, ref, get, push, remove }
                                           from "https://www.gstatic.com/firebasejs/11.6.0/firebase-database.js";

    const _app  = initializeApp(window.FIREBASE_CONFIG);
    const _auth = getAuth(_app);
    const _db   = getDatabase(_app);
    window.initFirebaseUtils(_db, ref, get);

    /* Operações Firebase expostas para o script principal */
    window.fbNpsGet    = (path)       => get(ref(_db, path));
    window.fbNpsPush   = (path, data) => push(ref(_db, path), data);
    window.fbNpsRemove = (path)       => remove(ref(_db, path));

    onAuthStateChanged(_auth, async user => {
      if (!user) { voltarAoLogin(); return; }
      try {
        const snap  = await get(ref(_db, 'admin/usuarios/' + user.uid));
        const dados = snap.exists() ? snap.val() : null;
        const perms = (dados && dados.perms) || {};
        if (!perms.admin && !perms.nps) {
          irPara('../login.html'); return;
        }
        if (!sessionStorage.getItem('usuario')) {
          const nome = (dados && dados.nomeCompleto) ? dados.nomeCompleto : (user.email || user.uid).split('@')[0];
          sessionStorage.setItem('usuario',      nome);
          sessionStorage.setItem('primeiroNome', nome.split(' ')[0]);
          sessionStorage.setItem('uid',          user.uid);
          sessionStorage.setItem('email',        user.email || '');
          sessionStorage.setItem('perms',        JSON.stringify(perms));
        }
      } catch(e) {
        irPara('../login.html'); return;
      }
      carregarLogoGlobal(['#headerLogo']);
      // Carrega contador do histórico ao entrar
      setTimeout(() => {
        if (window.fbNpsGet) {
          window.fbNpsGet('nps').then(snap => {
            const data = snap.val() || {};
            let total = 0;
            Object.values(data).forEach(p => total += Object.keys(p).length);
            document.getElementById('histCount').textContent = total;
          }).catch(()=>{});
        }
      }, 800);
    });

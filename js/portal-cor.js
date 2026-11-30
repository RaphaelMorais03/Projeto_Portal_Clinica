// [v11.0] Aparência do portal: cor (5 temas) e modo claro/escuro, por usuário.
// Aplica a escolha no <html> (data-cor, data-modo) assim que a página abre.
// A cópia fica neste navegador; a tela inicial e o Dashboard ligam a escolha ao banco
// (operacao/{uid}/preferencias) por window.portalAparencia.
(function () {
  var CHAVE = 'dash-theme-v8';        // cor (mesma chave do seletor v8.1)
  var CHAVE_MODO = 'portal-modo';     // 'claro' | 'escuro'
  var CHAVE_DONO = 'portal-pref-uid'; // de quem é a cópia deste navegador
  var CORES = ['azul', 'rosa', 'verde', 'laranja', 'roxo'];
  var MODOS = ['claro', 'escuro'];
  var html = document.documentElement;
  var gravar = null; // função que salva no banco (só existe depois do login)

  function ler(k) { try { return localStorage.getItem(k); } catch (e) { return null; } }
  function por(k, v) { try { localStorage.setItem(k, v); } catch (e) {} }
  function valida(v, lista) { return lista.indexOf(v) >= 0 ? v : lista[0]; }

  var atual = { cor: valida(ler(CHAVE), CORES), modo: valida(ler(CHAVE_MODO), MODOS) };

  function pintar() {
    html.setAttribute('data-cor', atual.cor);
    html.setAttribute('data-modo', atual.modo);
    marcar();
    try { window.dispatchEvent(new CustomEvent('portal:aparencia', { detail: { cor: atual.cor, modo: atual.modo } })); } catch (e) {}
  }
  // Marca o botão escolhido em qualquer seletor da página.
  function marcar() {
    var bts = document.querySelectorAll('[data-ap-cor],[data-ap-modo]');
    for (var i = 0; i < bts.length; i++) {
      var b = bts[i], on = b.hasAttribute('data-ap-cor') ? b.getAttribute('data-ap-cor') === atual.cor : b.getAttribute('data-ap-modo') === atual.modo;
      b.classList.toggle('on', on);
      b.setAttribute('aria-pressed', on ? 'true' : 'false');
    }
  }
  function aplicar(cor, modo) {
    var c = cor ? valida(cor, CORES) : atual.cor, m = modo ? valida(modo, MODOS) : atual.modo;
    var mudou = c !== atual.cor || m !== atual.modo;
    atual.cor = c; atual.modo = m;
    por(CHAVE, c); por(CHAVE_MODO, m);
    if (mudou) pintar(); else marcar();
    return mudou;
  }

  window.portalAparencia = {
    atual: function () { return { cor: atual.cor, modo: atual.modo }; },
    // Escolha feita pela pessoa: aplica e salva no usuário dela.
    escolher: function (o) {
      o = o || {};
      if (aplicar(o.cor, o.modo) && gravar) gravar({ cor: atual.cor, modo: atual.modo });
    },
    // Depois do login. salvas = o que está no banco (ou null); salvar = função que grava no banco.
    entrar: function (uid, salvas, salvar) {
      var dono = ler(CHAVE_DONO);
      gravar = null;
      if (salvas && (salvas.cor || salvas.modo)) aplicar(valida(salvas.cor, CORES), valida(salvas.modo, MODOS));
      else if (dono && dono !== uid) aplicar('azul', 'claro'); // computador compartilhado: não herda a escolha de outra pessoa
      por(CHAVE_DONO, uid);
      gravar = salvar || null;
    },
    sair: function () { gravar = null; },
  };

  pintar();
  // Escolha feita em outra aba ou no painel vale na hora para as telas abertas.
  window.addEventListener('storage', function (e) {
    if (e.key && e.key !== CHAVE && e.key !== CHAVE_MODO) return;
    var c = valida(ler(CHAVE), CORES), m = valida(ler(CHAVE_MODO), MODOS);
    if (c !== atual.cor || m !== atual.modo) { atual.cor = c; atual.modo = m; pintar(); }
  });
  // Botões com data-ap-cor / data-ap-modo, em qualquer tela.
  document.addEventListener('click', function (e) {
    var b = e.target && e.target.closest ? e.target.closest('[data-ap-cor],[data-ap-modo]') : null;
    if (!b || b === html) return;
    window.portalAparencia.escolher({ cor: b.getAttribute('data-ap-cor'), modo: b.getAttribute('data-ap-modo') });
  });
  // Abre e fecha o seletor da tela inicial (clique fora ou Esc fecham).
  function abrirSeletor(abrir) {
    var p = document.getElementById('apPop'), b = document.getElementById('apBtn');
    if (!p || !b) return;
    p.hidden = !abrir; b.setAttribute('aria-expanded', abrir ? 'true' : 'false');
  }
  document.addEventListener('click', function (e) {
    var p = document.getElementById('apPop'); if (!p || !e.target.closest) return;
    if (e.target.closest('#apBtn')) abrirSeletor(p.hidden);
    else if (!e.target.closest('#apBox')) abrirSeletor(false);
  });
  document.addEventListener('keydown', function (e) { if (e.key === 'Escape') abrirSeletor(false); });
  document.addEventListener('DOMContentLoaded', marcar);
})();

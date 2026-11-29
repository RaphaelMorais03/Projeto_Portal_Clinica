// [v10.0] Aplica nos módulos a cor escolhida no Dashboard (mesma chave do seletor v8.1).
// Só lê o localStorage deste navegador; não acessa o banco.
(function () {
  var CHAVE = 'dash-theme-v8';
  var CORES = ['azul', 'rosa', 'verde', 'laranja', 'roxo'];
  function pintar() {
    var cor = null;
    try { cor = localStorage.getItem(CHAVE); } catch (e) {}
    document.documentElement.setAttribute('data-cor', CORES.indexOf(cor) >= 0 ? cor : 'azul');
  }
  pintar();
  // Troca de cor no Dashboard vale na hora para os módulos abertos no painel.
  window.addEventListener('storage', function (e) { if (!e.key || e.key === CHAVE) pintar(); });
})();

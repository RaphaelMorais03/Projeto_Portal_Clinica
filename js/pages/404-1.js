/* [v9.0] Bloco movido da página para um arquivo estático. */
    // GitHub Pages SPA redirect — redireciona para login.html preservando o base path
    (function() {
      var path = window.location.pathname;
      var parts = path.split('/').filter(Boolean);
      var base;
      if (window.location.hostname.includes('github.io') && parts.length > 0) {
        base = '/' + parts[0] + '/';
      } else {
        base = '/';
      }
      window.location.replace(base + 'login.html');
    })();

/* [v9.0] Bloco movido da página para um arquivo estático. */
    // [v1.0] Em GitHub Pages, o projeto pode estar em um subdiretório.
    const base = location.pathname.match(/^\/Projeto_Portal_Clinica(?=\/|$)/i);
    if (base) document.getElementById('voltarPortal').href = base[0] + '/login.html';

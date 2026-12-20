// [v11.0] Leva a cor escolhida e o modo escuro a todas as telas.
// Não altera as folhas nem os atributos style da página: monta uma folha extra, só para a tela
// (@media screen, a impressão não muda), com as cores convertidas.
//   • modo claro: troca o azul-marinho fixo pela cor do tema;
//   • modo escuro: além disso, troca fundos claros, textos escuros e bordas pela paleta escura.
// Cores de status (verde, amarelo, vermelho) mantêm o tom. Imagens não são alteradas.
// Se algo falhar, a tela continua no visual normal.
(function () {
  'use strict';
  var html = document.documentElement;
  if (!window.CSSRule || !window.MutationObserver) return;

  var PROPS = ['color', 'background-color', 'background-image', 'border-top-color', 'border-right-color', 'border-bottom-color',
    'border-left-color', 'outline-color', 'box-shadow', 'text-shadow', 'fill', 'stroke', '-webkit-text-fill-color',
    'caret-color', 'text-decoration-color'];
  var LADOS = ['border-top-color', 'border-right-color', 'border-bottom-color', 'border-left-color'];
  var COR_RE = /#[0-9a-f]{3,8}\b|rgba?\([^()]*\)|\b(?:white|black)\b(?!-)/gi;
  // Azul-marinho e índigo de marca (viram a cor do tema).
  var MARCA = { '10,31,68': 'h', '18,43,94': 'a', '13,43,107': 'h', '26,58,124': 'a', '10,74,110': 'a', '30,58,138': 'h',
    '99,102,241': 'a', '79,70,229': 'a', '67,56,202': 'h', '10,20,41': 'f', '11,16,32': 'f', '10,20,40': 'f' };
  var VAR_MARCA = { '--navy': 'h', '--navy-mid': 'a', '--primary': 'h', '--primary-dark': 'a' };
  var VAR_TEMA = { '--pv-h': 'h', '--pv-a': 'a', '--accent': 'a', '--accent-h': 'h', '--accent-lt': 'a' };

  function escuro() { return html.getAttribute('data-modo') === 'escuro'; }

  // ── Cores ────────────────────────────────────────────────────────────────
  function parse(c) {
    c = c.trim().toLowerCase();
    if (c === 'white') return [255, 255, 255, 1];
    if (c === 'black') return [0, 0, 0, 1];
    if (c.charAt(0) === '#') {
      var h = c.slice(1);
      if (h.length === 3 || h.length === 4) h = h.replace(/./g, '$&$&');
      if (h.length !== 6 && h.length !== 8) return null;
      return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16), h.length === 8 ? parseInt(h.slice(6), 16) / 255 : 1];
    }
    var m = c.match(/^rgba?\(([^)]*)\)$/); if (!m) return null;
    var p = m[1].split(/[\s,\/]+/).filter(Boolean).map(function (x) { return x.slice(-1) === '%' ? parseFloat(x) * 2.55 : parseFloat(x); });
    if (p.length < 3 || p.some(isNaN)) return null;
    var a = p.length > 3 ? p[3] : 1; if (a > 1) a = a / 255;
    return [p[0], p[1], p[2], a];
  }
  function hsl(r, g, b) {
    r /= 255; g /= 255; b /= 255;
    var mx = Math.max(r, g, b), mn = Math.min(r, g, b), l = (mx + mn) / 2, d = mx - mn, h = 0, s = 0;
    if (d) {
      s = d / (1 - Math.abs(2 * l - 1));
      h = mx === r ? ((g - b) / d) % 6 : mx === g ? (b - r) / d + 2 : (r - g) / d + 4;
      h = Math.round(h * 60); if (h < 0) h += 360;
    }
    return [h, Math.min(1, s), l, d];
  }
  function hs(h, s, l, a) {
    var v = h + ' ' + Math.round(s * 100) + '% ' + Math.round(l * 100) + '%';
    return a < 1 ? 'hsl(' + v + ' / ' + (+a.toFixed(3)) + ')' : 'hsl(' + v + ')';
  }
  function rgbA(r, g, b, a) { return a < 1 ? 'rgba(' + r + ', ' + g + ', ' + b + ', ' + (+a.toFixed(3)) + ')' : 'rgb(' + r + ', ' + g + ', ' + b + ')'; }
  function mistura(v, a) { return a < 1 ? 'color-mix(in srgb, ' + v + ' ' + Math.round(a * 100) + '%, transparent)' : v; }

  function neutra(x, chroma) { return chroma < 0.06 || (x[0] >= 200 && x[0] <= 232 && x[1] < 0.45 && chroma < 0.2); }

  // Cor de marca ou do tema: devolve a variável certa para o papel.
  function doTema(tom, papel, a) {
    if (tom === 'f') return mistura(escuro() ? '#070c16' : 'color-mix(in srgb, var(--pv-h) 52%, #05070f)', a);
    if (papel === 'sombra') return escuro() ? rgbA(0, 0, 0, Math.min(1, a * 2)) : mistura('var(--pv-h)', a);
    // Véu atrás das janelas: continua escuro, para a janela se destacar.
    if (papel === 'fundo' && a >= 0.3 && a < 0.9) return escuro() ? rgbA(0, 0, 0, Math.min(0.85, a + 0.1)) : mistura('color-mix(in srgb, var(--pv-h) 35%, #000)', a);
    // [v11.1] texto de marca no escuro: branco-gelo com só um toque da cor (antes virava o azul-claro do tema e deixava tudo azul)
    if (escuro() && papel === 'texto') return mistura('color-mix(in srgb, var(--pv-claro) 14%, #f1f5f9)', a);
    if (escuro() && papel === 'borda') return mistura('var(--pv-a)', a);
    if (escuro() && papel === 'fundo' && a < 0.3) return mistura('var(--pv-claro)', a);
    return mistura(tom === 'a' ? 'var(--pv-a)' : 'var(--pv-h)', a);
  }

  function converterCor(lit, papel, ctx) {
    var c = parse(lit); if (!c) return lit;
    var r = c[0], g = c[1], b = c[2], a = c[3];
    var marca = MARCA[r + ',' + g + ',' + b];
    if (marca) {
      if (a === 0) return lit;
      return doTema(marca, papel, a);
    }
    if (!escuro() || a === 0) return lit;
    var x = hsl(r, g, b), h = x[0], s = x[1], l = x[2], n = neutra(x, x[3]);
    if (papel === 'fundo') {
      if (r === 255 && g === 255 && b === 255 && a < 0.5) return lit; // véu claro sobre cabeçalho colorido
      if (n) {
        if (l >= 0.985) return hs(218, 0.34, 0.135, a);
        if (l >= 0.965) return hs(218, 0.37, 0.115, a);
        if (l >= 0.93) return hs(218, 0.33, 0.165, a);
        if (l >= 0.85) return hs(218, 0.30, 0.215, a);
        if (l >= 0.70) return hs(218, 0.25, 0.30, a);
        return lit;
      }
      if (l >= 0.75) return hs(h, Math.min(s, 0.5), l >= 0.9 ? 0.17 : 0.24, a);
      return lit;
    }
    if (papel === 'texto') {
      if (ctx.fundoVivo || l >= 0.72) return lit;
      if (n || s < 0.2) return l < 0.28 ? hs(216, 0.44, 0.93, a) : l < 0.42 ? hs(216, 0.32, 0.84, a) : l < 0.55 ? hs(216, 0.24, 0.73, a) : hs(216, 0.18, 0.66, a);
      return hs(h, Math.min(s, 0.85), Math.max(l, 0.73), a);
    }
    if (papel === 'borda') {
      if (r === 255 && g === 255 && b === 255) return a < 0.5 ? lit : hs(218, 0.30, 0.24, a);
      if (n) return l >= 0.7 ? hs(217, 0.30, 0.25, a) : l < 0.45 ? hs(216, 0.18, 0.52, a) : lit;
      return l >= 0.7 ? hs(h, Math.min(s, 0.5), 0.34, a) : lit;
    }
    // sombra
    if (l > 0.9) return hs(218, 0.34, 0.135, a);
    return rgbA(0, 0, 0, Math.min(1, a * 2.2));
  }

  // ── var(--x) ─────────────────────────────────────────────────────────────
  var cacheVar = {};
  function valorVar(nome) {
    if (!(nome in cacheVar)) {
      var v = getComputedStyle(html).getPropertyValue(nome);
      if (!v && document.body) v = getComputedStyle(document.body).getPropertyValue(nome);
      cacheVar[nome] = (v || '').trim();
    }
    return cacheVar[nome];
  }
  // Separa "a b c" ou "a, b" no nível de fora dos parênteses.
  function partes(s) {
    var out = [], n = 0, at = '';
    for (var i = 0; i < s.length; i++) {
      var ch = s[i];
      if (ch === '(') n++; else if (ch === ')') n--;
      if (n === 0 && /\s/.test(ch)) { if (at) out.push(at); at = ''; } else at += ch;
    }
    if (at) out.push(at);
    return out;
  }
  function trocaVars(valor, papel, ctx, nivel) {
    var out = '', i = 0;
    while (i < valor.length) {
      var j = valor.indexOf('var(', i);
      if (j < 0) { out += trocaCores(valor.slice(i), papel, ctx); break; }
      out += trocaCores(valor.slice(i, j), papel, ctx);
      var n = 0, k = j + 3;
      for (; k < valor.length; k++) { if (valor[k] === '(') n++; else if (valor[k] === ')') { n--; if (!n) break; } }
      var dentro = valor.slice(j + 4, k), virg = dentro.indexOf(',');
      var nome = (virg < 0 ? dentro : dentro.slice(0, virg)).trim(), reserva = virg < 0 ? '' : dentro.slice(virg + 1).trim();
      var original = valor.slice(j, k + 1);
      if (VAR_MARCA[nome]) out += doTema(VAR_MARCA[nome], papel, 1);
      else if (VAR_TEMA[nome]) out += escuro() ? doTema(VAR_TEMA[nome], papel, 1) : original;
      else if (/^--pv-/.test(nome) || !escuro()) out += original;
      else {
        var res = valorVar(nome) || reserva;
        out += res && nivel < 4 ? trocaVars(res, papel, ctx, nivel + 1) : original;
      }
      i = k + 1;
    }
    return out;
  }
  function trocaCores(s, papel, ctx) { return s.replace(COR_RE, function (m) { return converterCor(m, papel, ctx); }); }
  function converter(prop, valor, ctx) {
    var papel = /shadow/.test(prop) ? 'sombra' : /^background/.test(prop) ? 'fundo' : /^(border|outline)/.test(prop) ? 'borda' : 'texto';
    if (/^url\(/.test(valor)) return valor;
    return trocaVars(valor, papel, ctx, 0);
  }

  // Fundo que continua vivo (ex.: botão amarelo): o texto escuro dele não deve clarear.
  function fundoVivo(decls) {
    for (var i = 0; i < decls.length; i++) {
      if (!/^background/.test(decls[i][0])) continue;
      var v = decls[i][1];
      if (v.indexOf('var(') >= 0) v = v.replace(/var\((--[\w-]+)[^)]*\)/g, function (m, n) { return VAR_MARCA[n] || VAR_TEMA[n] ? '' : valorVar(n); });
      var cores = v.match(COR_RE) || [];
      for (var j = 0; j < cores.length; j++) {
        var c = parse(cores[j]); if (!c || c[3] < 0.6) continue;
        var x = hsl(c[0], c[1], c[2]);
        if (x[2] >= 0.42 && x[2] < 0.75 && x[1] > 0.5 && x[0] >= 35 && x[0] <= 190) return true;
      }
    }
    return false;
  }

  // ── Declarações de uma regra ─────────────────────────────────────────────
  function eCor(token) {
    if (/^(#|rgb|hsl|color-mix|transparent$|currentcolor$|white$|black$)/i.test(token)) return true;
    var m = token.match(/^var\((--[\w-]+)/);
    if (!m) return false;
    if (VAR_MARCA[m[1]] || VAR_TEMA[m[1]]) return true;
    return /^(#|rgb|hsl|white|black|transparent)/i.test(valorVar(m[1]));
  }
  function eImagem(token) {
    if (/gradient\(|^url\(/i.test(token)) return true;
    var m = token.match(/^var\((--[\w-]+)/);
    return !!m && (/grad|--pv-bg|--bg/i.test(m[1]) && /gradient\(/.test(valorVar(m[1])) || /gradient\(/.test(valorVar(m[1])));
  }
  function declaracoes(st) {
    var out = [], i, v;
    for (i = 0; i < PROPS.length; i++) {
      v = st.getPropertyValue(PROPS[i]);
      if (v !== '') out.push([PROPS[i], v.trim(), st.getPropertyPriority(PROPS[i])]);
    }
    var texto = st.cssText;
    if (texto.indexOf('var(') < 0) return out;
    // Atalhos com var() não são expandidos pelo navegador: expande só a parte de cor.
    var itens = [], n = 0, at = '';
    for (i = 0; i < texto.length; i++) {
      var ch = texto[i];
      if (ch === '(') n++; else if (ch === ')') n--;
      if (ch === ';' && n === 0) { itens.push(at); at = ''; } else at += ch;
    }
    if (at.trim()) itens.push(at);
    itens.forEach(function (it) {
      var p = it.indexOf(':'); if (p < 0) return;
      var nome = it.slice(0, p).trim().toLowerCase(), val = it.slice(p + 1).trim(), pri = '';
      if (/!\s*important$/i.test(val)) { pri = 'important'; val = val.replace(/!\s*important$/i, '').trim(); }
      if (val.indexOf('var(') < 0) return;
      var tk = partes(val);
      if (nome === 'background') {
        var img = null, cor = null;
        if (tk.length && /,$/.test(tk[0])) img = val;
        else tk.forEach(function (t) { if (eImagem(t)) img = img ? img : t; else if (eCor(t)) cor = t; });
        if (!img && !cor) return;
        out.push(['background-color', cor || 'transparent', pri]);
        out.push(['background-image', img || 'none', pri]);
      } else if (/^border(-top|-right|-bottom|-left)?$/.test(nome) || nome === 'outline') {
        var c = null; tk.forEach(function (t) { if (eCor(t)) c = t; });
        if (!c) return;
        if (nome === 'border') LADOS.forEach(function (l) { out.push([l, c, pri]); });
        else out.push([nome === 'outline' ? 'outline-color' : nome + '-color', c, pri]);
      } else if (nome === 'border-color') {
        var q = [tk[0], tk[1] || tk[0], tk[2] || tk[0], tk[3] || tk[1] || tk[0]];
        LADOS.forEach(function (l, k) { out.push([l, q[k], pri]); });
      }
    });
    return out;
  }

  // ── Folha extra a partir das folhas da página ────────────────────────────
  var folha = null, folhaInline = null, ids = {}, prox = 1;

  function copiar(regras, saida, intacta) {
    for (var i = 0; i < regras.length; i++) {
      var r = regras[i];
      if (r.type === 1) { // regra de estilo
        var d = declaracoes(r.style); if (!d.length) continue;
        var ctx = { fundoVivo: fundoVivo(d) };
        var corpo = d.map(function (x) { return x[0] + ':' + (intacta ? x[1] : converter(x[0], x[1], ctx)) + (x[2] ? ' !important' : ''); }).join(';');
        saida.push(r.selectorText + '{' + corpo + '}');
      } else if (r.type === 4) { // @media
        var m = r.media.mediaText;
        if (/\bprint\b/i.test(m) && !/\bscreen\b/i.test(m)) continue;
        var dentro = []; copiar(r.cssRules, dentro, intacta);
        if (dentro.length) saida.push('@media ' + m + '{' + dentro.join('\n') + '}');
      } else if (r.type === 12) { // @supports
        var s = []; copiar(r.cssRules, s, intacta);
        if (s.length) saida.push('@supports ' + r.conditionText + '{' + s.join('\n') + '}');
      } else if (r.type === 3 && r.styleSheet) { // @import
        try { copiar(r.styleSheet.cssRules, saida, intacta); } catch (e) {}
      }
    }
  }
  // Conversões já feitas são reaproveitadas enquanto nada muda (modo, cor, folhas da página).
  var cacheFolha = null, cacheAttr = null, chaveAtual = '';
  function conferirCache() {
    var f = document.styleSheets, nomes = [];
    for (var i = 0; i < f.length; i++) {
      var d = f[i].ownerNode;
      if (d && d !== folha && d !== folhaInline) nomes.push(f[i].href || 'style:' + (d.textContent || '').length);
    }
    var chave = [html.getAttribute('data-modo'), html.getAttribute('data-cor'), !!document.body, nomes.join(',')].join('|');
    if (chave === chaveAtual) return false;
    chaveAtual = chave; cacheVar = {}; cacheFolha = new Map(); cacheAttr = new Map();
    return true;
  }
  function montarFolha() {
    conferirCache();
    var saida = [], folhas = document.styleSheets;
    for (var i = 0; i < folhas.length; i++) {
      var f = folhas[i], dono = f.ownerNode;
      if (!dono || dono === folha || dono === folhaInline || f.disabled) continue;
      var mt = f.media && f.media.mediaText || '';
      if (/\bprint\b/i.test(mt) && !/\bscreen\b/i.test(mt)) continue;
      var regras; try { regras = f.cssRules; } catch (e) { continue; } // folhas de outro domínio (ícones, fontes)
      var feito = cacheFolha.get(f);
      if (!feito || feito.n !== regras.length) {
        feito = { n: regras.length, parte: [] };
        copiar(regras, feito.parte, /portal-cores\.css/.test(f.href || ''));
        cacheFolha.set(f, feito);
      }
      var parte = feito.parte;
      if (!parte.length) continue;
      saida.push(mt && mt !== 'all' && mt !== 'screen' ? '@media ' + mt + '{' + parte.join('\n') + '}' : parte.join('\n'));
    }
    if (!folha) { folha = document.createElement('style'); folha.id = 'ptFolha'; folha.setAttribute('media', 'screen'); }
    var txt = saida.join('\n');
    if (folha.textContent !== txt) folha.textContent = txt;
    // Sempre depois das folhas da página, para valer em caso de empate (só move se precisar).
    var fim = folhaInline && folhaInline.parentNode === html ? folhaInline : folha;
    if (folha.parentNode !== html || html.lastChild !== fim || (fim !== folha && folha.nextSibling !== fim)) {
      html.appendChild(folha);
      if (folhaInline) html.appendChild(folhaInline);
    }
  }

  // ── Atributos style="" ───────────────────────────────────────────────────
  var INTERESSA = /color|background|border|shadow|fill|stroke|outline/i;
  function tratar(el) {
    var attr = el.getAttribute && el.getAttribute('style');
    if (!attr || !INTERESSA.test(attr) || !el.style) { if (el.removeAttribute) el.removeAttribute('data-pt'); return; }
    if (!cacheAttr) conferirCache();
    var corpo = cacheAttr.get(attr);
    if (corpo === undefined) {
      var d = declaracoes(el.style), ctx = { fundoVivo: fundoVivo(d) };
      var mud = [];
      d.forEach(function (x) { var v = converter(x[0], x[1], ctx); if (v !== x[1]) mud.push(x[0] + ':' + v + ' !important'); });
      corpo = mud.join(';');
      if (cacheAttr.size > 4000) cacheAttr.clear(); // estilos que mudam o tempo todo (barras, animações)
      cacheAttr.set(attr, corpo);
    }
    if (!corpo) { el.removeAttribute('data-pt'); return; }
    var id = ids[corpo];
    if (!id) {
      id = ids[corpo] = String(prox++);
      if (!folhaInline) { folhaInline = document.createElement('style'); folhaInline.id = 'ptInline'; folhaInline.setAttribute('media', 'screen'); html.appendChild(folhaInline); }
      folhaInline.appendChild(document.createTextNode('[data-pt="' + id + '"]{' + corpo + '}\n'));
    }
    if (el.getAttribute('data-pt') !== id) el.setAttribute('data-pt', id);
  }
  function tratarArvore(no) {
    if (no.nodeType !== 1) return;
    if (no.hasAttribute('style')) tratar(no);
    var l = no.querySelectorAll('[style]');
    for (var i = 0; i < l.length; i++) tratar(l[i]);
  }

  // ── Gráficos (canvas não segue CSS) ──────────────────────────────────────
  var graficoPadrao = null;
  function graficos() {
    var C = window.Chart; if (!C || !C.defaults) return;
    if (!graficoPadrao) graficoPadrao = { c: C.defaults.color, b: C.defaults.borderColor };
    C.defaults.color = escuro() ? '#c3cee0' : graficoPadrao.c;
    C.defaults.borderColor = escuro() ? 'rgba(148,163,184,.22)' : graficoPadrao.b;
    var inst = C.instances || {};
    Object.keys(inst).forEach(function (k) { try { inst[k].update('none'); } catch (e) {} });
  }

  // ── Ligar ────────────────────────────────────────────────────────────────
  var pendente = false;
  function agendar() {
    if (pendente) return; pendente = true;
    setTimeout(function () { pendente = false; try { montarFolha(); } catch (e) { console.warn('[portal-tema] folha', e); } }, 0);
  }
  function tudo() {
    try {
      montarFolha();
      ids = {}; prox = 1; if (folhaInline) folhaInline.textContent = '';
      tratarArvore(html);
      graficos();
    } catch (e) { console.warn('[portal-tema]', e); }
  }
  function minha(n) { return n === folha || n === folhaInline || (n.parentNode && (n.parentNode === folha || n.parentNode === folhaInline)); }
  function eFolha(n) { return n.nodeName === 'STYLE' || (n.nodeName === 'LINK' && /stylesheet/i.test(n.rel)); }

  var aparencia = null;
  new MutationObserver(function (lista) {
    var refazer = false, i, j, m;
    for (i = 0; i < lista.length; i++) {
      m = lista[i];
      if (m.type === 'attributes') {
        if (m.target === html && (m.attributeName === 'data-modo' || m.attributeName === 'data-cor')) {
          var agora = html.getAttribute('data-modo') + '|' + html.getAttribute('data-cor');
          if (agora !== aparencia) { aparencia = agora; tudo(); }
        }
        else if (m.attributeName === 'style') {
          if (m.target === html) { cacheVar = {}; if (cacheAttr) cacheAttr.clear(); }
          try { tratar(m.target); } catch (e) {}
        }
        continue;
      }
      if (minha(m.target)) continue;
      if (m.target.nodeName === 'STYLE') refazer = true;
      for (j = 0; j < m.addedNodes.length; j++) {
        var n = m.addedNodes[j];
        if (minha(n)) continue;
        if (eFolha(n)) { refazer = true; if (n.nodeName === 'LINK') n.addEventListener('load', agendar); }
        else if (n.nodeType === 1) {
          try { tratarArvore(n); } catch (e) {}
          if (n.querySelector && n.querySelector('style')) refazer = true;
        }
      }
    }
    if (refazer) agendar();
  }).observe(html, { subtree: true, childList: true, attributes: true, attributeFilter: ['style', 'data-modo', 'data-cor'] });

  aparencia = html.getAttribute('data-modo') + '|' + html.getAttribute('data-cor');
  tudo();
  document.addEventListener('DOMContentLoaded', tudo);
  window.addEventListener('load', function () { agendar(); graficos(); });
})();

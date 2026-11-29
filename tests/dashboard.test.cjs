const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { resolve } = require('node:path');
const test = require('node:test');
const { runInNewContext } = require('node:vm');

test('menu móvel move o foco e fecha por Escape e ao navegar', () => {
  const html = readFileSync(resolve(__dirname, '../pages/dashboard.html'), 'utf8');
  const start = html.indexOf('(function initSaasSidebar()');
  const end = html.indexOf('</script>', start);
  assert.ok(start >= 0 && end > start);

  const document = { nodes: [] };
  function element() {
    const attributes = new Map();
    const classes = new Set();
    return {
      events: {},
      classList: {
        add: cls => classes.add(cls),
        remove: cls => classes.delete(cls),
        contains: cls => classes.has(cls),
        toggle: (cls, on) => on ? classes.add(cls) : classes.delete(cls),
      },
      setAttribute: (key, value) => attributes.set(key, value),
      getAttribute: key => attributes.get(key),
      focus() { document.activeElement = this; },
      addEventListener(name, fn) { this.events[name] = fn; },
    };
  }

  const hoje = element();
  hoje.setAttribute('data-tab', 'hoje');
  const caixa = element();
  caixa.setAttribute('data-tab', 'caixa');
  document.createElement = tag => {
    const node = element();
    if (tag === 'aside') {
      node.querySelector = () => hoje;
      node.querySelectorAll = () => [hoje, caixa];
      node.contains = current => [hoje, caixa].includes(current);
    }
    return node;
  };
  document.getElementById = () => null;
  document.body = { appendChild: node => document.nodes.push(node) };
  const selected = [];
  const window = { innerWidth: 390, switchMainTab: tab => selected.push(tab) };

  runInNewContext(html.slice(start, end), {
    document,
    esc: String,
    window,
    localStorage: { getItem: () => null },
    matchMedia: () => ({ addEventListener() {} }),
  });
  const [menu, overlay, burger] = document.nodes;

  assert.equal(burger.getAttribute('aria-controls'), 'saasSidebar');
  assert.equal(burger.getAttribute('aria-expanded'), 'false');
  burger.onclick();
  assert.equal(burger.getAttribute('aria-expanded'), 'true');
  assert.equal(document.activeElement, hoje);
  assert.equal(overlay.classList.contains('show'), true);

  menu.events.keydown({ key: 'Escape', preventDefault() {} });
  assert.equal(burger.getAttribute('aria-expanded'), 'false');
  assert.equal(document.activeElement, burger);

  burger.onclick();
  caixa.focus();
  caixa.events.click.call(caixa);
  assert.deepEqual(selected, ['caixa']);
  assert.equal(burger.getAttribute('aria-expanded'), 'false');
  assert.equal(document.activeElement, burger);
});

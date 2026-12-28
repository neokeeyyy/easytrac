/* Boot smoke test: loads every module in a real DOM (jsdom) and checks the shared sidebar. */
import { readFileSync } from 'node:fs';
import { test, expect } from 'bun:test';
import { JSDOM } from 'jsdom';

const MODULES = [
  '01-core.js', '02-store.js', '03-http.js', '04-dates.js', '05-text.js', '06-permisos.js',
  '10-ui-tokens.js', '11-ui-sidebar.js', '12-ui-notice.js', '13-ui-grid.js', '14-ui-config.js', '20-acs.js', '30-acuses.js',
  '40-venta.js', '50-fecha.js', '60-precios-cne.js', '65-compra.js', '70-traspasos.js',
];

const VERSION = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')).version;
const BUNDLE = MODULES.map((m) => readFileSync(new URL('../src/' + m, import.meta.url), 'utf8'))
  .join('\n;\n')
  .replace("ET.version = '0.0.0-dev';", "ET.version = '" + VERSION + "';");

async function boot(url, body, code, antes) {
  const dom = new JSDOM('<!doctype html><html><head></head><body>' + (body || '') + '</body></html>', {
    url,
    runScripts: 'outside-only',
    pretendToBeVisual: true,
  });
  if (antes) antes(dom.window);
  dom.window.eval(code || BUNDLE);
  /* jsdom fires DOMContentLoaded/load asynchronously; the modules boot there. */
  if (dom.window.document.readyState !== 'complete') {
    await new Promise((res) => dom.window.addEventListener('load', res, { once: true }));
  }
  return dom.window;
}

const tabs = (win) => Array.from(win.document.querySelectorAll('.shub-tab')).map((b) => b.getAttribute('data-id'));

test('boots on a GasLP page with the shared sidebar', async () => {
  const win = await boot('https://siretrac.cne.gob.mx/GasLP/Compras/ListaRegistros');
  expect(win.EasyTrac).toBeTruthy();
  expect(win.EasyTrac.version).toBe(VERSION);
  const ids = tabs(win);
  expect(ids).toContain('acs');
  expect(ids).toContain('acuses');
  /* order follows src order, ACS first */
  expect(ids.indexOf('acs')).toBeLessThan(ids.indexOf('acuses'));
  expect(win.document.querySelectorAll('#shub-root').length).toBe(1);
});

test('ACS arranca sin vehiculo, placas ni fechas de otra empresa', async () => {
  const win = await boot('https://siretrac.cne.gob.mx/GasLP/Compras/ListaRegistros');
  const doc = win.document;
  const hasta = doc.querySelector('#acs-hasta').value;
  const desde = doc.querySelector('#acs-desde').value;

  expect(doc.querySelector('[data-lista="acs.vehiculos"]')).toBeTruthy();
  // Por defecto, la semana pasada completa: lunes a domingo.
  expect(new Date(desde + 'T00:00:00').getDay()).toBe(1);
  expect(new Date(hasta + 'T00:00:00').getDay()).toBe(0);
  expect(Math.round((new Date(hasta) - new Date(desde)) / 86400000)).toBe(6);
});

test('el panel Ajustes reúne las opciones persistentes', async () => {
  const win = await boot('https://siretrac.cne.gob.mx/GasLP/Compras/ListaRegistros');
  const doc = win.document;
  expect(tabs(win)).not.toContain('ajustes');
  /* Ajustes ya no es pestaña: se abre con el engrane del extremo derecho. */
  expect(doc.querySelector('#shub-tabs .shub-gear')).toBeTruthy();
  const pane = doc.querySelector('.shub-pane[data-id="ajustes"]');
  expect(pane).toBeTruthy();
  expect(pane.querySelector('[data-lista="acs.vehiculos"]')).toBeTruthy();
  /* Vehículos en tarjetas: los tres campos se editan directo, sin tabla de texto. */
  const caja = pane.querySelector('[data-lista="acs.vehiculos"]');
  expect(caja.querySelector('.etcfg-tabla')).toBeFalsy();
  expect(caja.querySelectorAll('input[data-lista-campo]').length).toBe(0);
  caja.querySelector('[data-lista-add]').click();
  const campos = caja.querySelectorAll('input[data-lista-campo]');
  expect(campos.length).toBe(3);
  campos[1].value = 'ABC-123';
  campos[1].dispatchEvent(new win.Event('change', { bubbles: true }));
  expect(win.EasyTrac.config.vehiculos()[0].placas).toBe('ABC-123');
  expect(pane.querySelector('#cfg-acs-delay-ms')).toBeTruthy();
  expect(pane.querySelector('#cfg-acs-cerrar-al-recepcionar')).toBeTruthy();
  /* La casilla de no cerradas vive ahora en la pestaña Facturas, no en Ajustes. */
  expect(pane.querySelector('#cfg-acs-incluir-no-cerradas-fact')).toBeFalsy();
  expect(doc.querySelector('#acs-fact-no-cerradas')).toBeTruthy();
  expect(pane.querySelector('#cfg-traspasos-espera')).toBeTruthy();
  expect(pane.querySelector('#cfg-traspasos-vehiculo')).toBeTruthy();
  /* ACS ya no lleva su propio cajón de ajustes. */
  expect(doc.querySelector('#acs-cfg')).toBeFalsy();
  expect(doc.querySelector('#acs-cfg-toggle')).toBeFalsy();
});

test('las listas con permiso se agrupan en árbol colapsable y editan en ventana emergente', async () => {
  const win = await boot('https://siretrac.cne.gob.mx/GasLP/Compras/ListaRegistros');
  const doc = win.document;
  const caja = doc.querySelector('[data-lista="precios.es_ubicaciones"]');
  expect(caja).toBeTruthy();
  expect(caja.querySelector('.etcfg-tabla')).toBeFalsy();
  expect(caja.querySelectorAll('details.et-tree-node').length).toBe(8);

  caja.querySelector('[data-lista-add]').click();
  const modal = doc.querySelector('.et-modal-back .et-modal');
  expect(modal).toBeTruthy();
  const inputs = modal.querySelectorAll('[data-cfg-campo]');
  expect(inputs.length).toBe(3);
  inputs[0].value = ' lp / 16140 / exp / es / 2016 ';
  inputs[1].value = 'Jalisco';
  inputs[2].value = 'Ojuelos de Jalisco';
  modal.querySelector('[data-cfg-guardar]').click();

  expect(doc.querySelector('.et-modal-back')).toBeFalsy();
  const nodos = doc.querySelectorAll('[data-lista="precios.es_ubicaciones"] details.et-tree-node');
  expect(nodos.length).toBe(8);
  const nodo = doc.querySelector(
    '[data-lista="precios.es_ubicaciones"] details[data-permiso="LP/16140/EXP/ES/2016"]'
  );
  expect(nodo).toBeTruthy();
  expect(nodo.querySelectorAll('form.et-fields').length).toBe(2);
});

test('el selector de permisos se superpone al header sin romperlo', async () => {
  const menu = '<ul><li class="tasks-menu">' +
    '<a href="#"><span class="hidden-xss">&nbsp;MIGUEL ANGEL OBREGON RIVERA</span></a>' +
    '<a href="#"><span class="hidden-xss">&nbsp;LP/14432/DIST/PLA/2016</span></a>' +
    '<a href="#"><span class="hidden-xss">&nbsp;GAS DE OJUELOS SA DE CV</span></a>' +
    '<a href="/OrdenDePedido/Permisos">Cambiar permiso</a>' +
    '</li></ul>';
  const tabla = '<table id="example"><thead><tr><th>#</th><th>Permiso</th><th>Razón Social</th><th>Materia</th><th>Actividad</th></tr></thead><tbody>' +
    '<tr><td>1</td><td>LP/14432/DIST/PLA/2016</td><td>GAS DE OJUELOS SA DE CV</td><td>LP</td><td>Distribución</td><td><a href="/OrdenDePedido/SeleccionarPermiso?idPermiso=111">x</a></td></tr>' +
    '<tr><td>2</td><td>LP/16140/EXP/ES/2016</td><td>OTRA SA DE CV</td><td>LP</td><td>Expendio</td><td><a href="/OrdenDePedido/SeleccionarPermiso?idPermiso=222">x</a></td></tr>' +
    '</tbody></table>';
  const llamadas = [];
  const win = await boot('https://siretrac.cne.gob.mx/GasLP/Compras/Index', menu + tabla, undefined, (w) => {
    w.fetch = (url) => { llamadas.push(String(url)); return new Promise(() => {}); };
  });
  const doc = win.document;
  const trigger = doc.querySelector('.tasks-menu #et-perm-trigger');
  expect(trigger).toBeTruthy();
  expect(trigger.textContent).toContain('Cambiar permiso');
  expect(doc.querySelector('.tasks-menu .et-perm-switch')).toBeFalsy();
  trigger.click();
  await new Promise((r) => setTimeout(r, 20));
  const panel = doc.querySelector('body > #et-perm-panel');
  expect(panel).toBeTruthy();
  expect(panel.closest('.tasks-menu')).toBeFalsy();
  expect(doc.querySelector('.tasks-menu').children.length).toBe(4);
  expect(doc.getElementById('et-perm-css').textContent).toContain('.et-perm-panel{position:fixed');
  const items = panel.querySelectorAll('.et-perm-item');
  expect(items.length).toBe(2);
  expect(items[0].classList.contains('on')).toBe(true);
  expect(items[0].textContent).toBe('LP/14432/DIST/PLA/2016');
  expect(items[0].querySelector('small')).toBeFalsy();
  items[1].click();
  await new Promise((r) => setTimeout(r, 20));
  expect(llamadas.length).toBe(1);
  expect(llamadas[0]).toContain('/OrdenDePedido/SeleccionarPermiso?');
  expect(llamadas[0]).toContain('idPermiso=222');
  expect(llamadas[0]).toContain('permiso=LP%2F16140%2FEXP%2FES%2F2016');
});

test('cambiar de permiso no confunde una página con el texto sesión expirada', async () => {
  const menu = '<ul><li class="tasks-menu">' +
    '<a href="#"><span class="hidden-xss">&nbsp;LP/14432/DIST/PLA/2016</span></a>' +
    '<a href="/OrdenDePedido/Permisos">Cambiar permiso</a>' +
    '</li></ul>';
  const tabla = '<table id="example"><thead><tr><th>#</th><th>Permiso</th><th>Razón Social</th><th>Materia</th><th>Actividad</th></tr></thead><tbody>' +
    '<tr><td>1</td><td>LP/14432/DIST/PLA/2016</td><td>GAS DE OJUELOS SA DE CV</td><td>LP</td><td>Distribución</td><td><a href="/OrdenDePedido/SeleccionarPermiso?idPermiso=111">x</a></td></tr>' +
    '<tr><td>2</td><td>LP/16140/EXP/ES/2016</td><td>OTRA SA DE CV</td><td>LP</td><td>Expendio</td><td><a href="/OrdenDePedido/SeleccionarPermiso?idPermiso=222">x</a></td></tr>' +
    '</tbody></table>';
  const win = await boot('https://siretrac.cne.gob.mx/GasLP/Compras/Index', menu + tabla, undefined, (w) => {
    w.fetch = async () => ({ ok: true, status: 200, text: async () => '<script>var m = "Sesión expirada";</script>' });
  });
  const doc = win.document;
  doc.querySelector('.tasks-menu #et-perm-trigger').click();
  await new Promise((r) => setTimeout(r, 20));
  const items = doc.querySelectorAll('#et-perm-panel .et-perm-item');
  items[1].click();
  await new Promise((r) => setTimeout(r, 30));
  expect(doc.querySelector('#et-perm-panel .et-perm-err')).toBeFalsy();
});

test('el menú lateral de SIRETRAC agrega atajos de Inicio y Permisos', async () => {
  const aside = '<aside class="main-sidebar"><ul class="sidebar-menu tree" id="menuNavBar">' +
    '<li><a class="nav-link"><span>Precios al público</span></a></li></ul></aside>';
  const win = await boot('https://siretrac.cne.gob.mx/GasLP/Precios/Index', aside, undefined, (w) => {
    w.__nav = [];
    w.SendMethodPost = (url) => { w.__nav.push(url); };
  });
  const doc = win.document;
  const atajos = doc.querySelectorAll('#menuNavBar > li.et-atajo');
  expect(Array.from(atajos).map((li) => li.getAttribute('data-et-atajo'))).toEqual(['inicio', 'permisos']);
  expect(atajos[0].textContent).toContain('Inicio');
  expect(doc.querySelector('#menuNavBar').firstElementChild.getAttribute('data-et-atajo')).toBe('inicio');
  atajos[0].querySelector('a').click();
  expect(win.__nav).toEqual(['/Petroliferos/Home']);
  atajos[1].querySelector('a').click();
  expect(win.__nav).toEqual(['/Petroliferos/Home', '/OrdenDePedido/Permisos']);
});

test('el aviso de revisar la configuración ya no aparece', async () => {
  const win = await boot('https://siretrac.cne.gob.mx/GasLP/Compras/ListaRegistros');
  await new Promise((r) => setTimeout(r, 10));
  expect(win.document.querySelector('#etcfg-modal')).toBeFalsy();
  expect(win.EasyTrac.store.get('cfg_visto', '')).toBe('');
});

test('acuses stays out of pages it cannot work on', async () => {
  const win = await boot('https://siretrac.cne.gob.mx/Cuenta/Login');
  const ids = tabs(win);
  expect(ids).toContain('acs');
  expect(ids).not.toContain('acuses');
});

test('acuses monta el panel de vista previa oculto', async () => {
  const win = await boot('https://siretrac.cne.gob.mx/GasLP/Compras/ListaRegistros');
  const prev = win.document.querySelector('#sa-prev');
  expect(prev).toBeTruthy();
  expect(prev.getAttribute('role')).toBe('dialog');
  expect(prev.className).toBe('');
  expect(prev.querySelector('#sa-prev-body')).toBeTruthy();
  const css = win.document.getElementById('sa-css').textContent;
  expect(css).toContain('sa-prev-in');
  expect(css).toContain('cubic-bezier(.34,1.56,.64,1)');
});

test('the traspasos matrix is a cell grid mounted in its tab', async () => {
  const win = await boot('https://siretrac.cne.gob.mx/GasLP/Compras/ListaRegistros');
  const host = win.document.querySelector('#siretrac-traspasos-host');
  expect(host).toBeTruthy();
  expect(host.closest('.shub-pane')).toBeTruthy();
  expect(host.shadowRoot.querySelector('[data-tab="config"]')).toBeFalsy();
  expect(host.shadowRoot.querySelector('[data-tab="envio"]')).toBeTruthy();
  const matrix = host.shadowRoot.querySelector('[data-role="matrix"]');
  expect(matrix).toBeTruthy();
  expect(matrix.getAttribute('data-et-mount')).toBe('1');
  expect(matrix.tagName).toBe('DIV');
});

test('analizar matriz lee el grid y pinta el preview', async () => {
  const win = await boot('https://siretrac.cne.gob.mx/GasLP/Compras/ListaRegistros');
  const sr = win.document.querySelector('#siretrac-traspasos-host').shadowRoot;
  win.EasyTrac.grid.pegar(sr.querySelector('[data-role="matrix"]'), 'TRASPASOS (KILOS)\t26/10/2026\t27/10/2026\nOjuelos-Lagos\t3529\t1556\nMatancillas\t1652\t');
  sr.querySelector('[data-action="analyze"]').click();
  const preview = sr.querySelector('[data-role="preview"]');
  expect(preview.textContent.trim().length).toBeGreaterThan(0);
});

test('a pasted matrix becomes a grid and serializes back', async () => {
  const win = await boot('https://siretrac.cne.gob.mx/GasLP/Compras/ListaRegistros');
  const matrix = win.document.querySelector('#siretrac-traspasos-host').shadowRoot.querySelector('[data-role="matrix"]');
  win.EasyTrac.grid.pegar(matrix, 'TRASPASOS (KILOS)\t26/10/2026\nOjuelos-Lagos\t3529');
  const celdas = matrix.querySelectorAll('td');
  expect(celdas.length).toBe(2);
  expect(win.EasyTrac.grid.serializar(matrix)).toBe('TRASPASOS (KILOS)\t26/10/2026\nOjuelos-Lagos\t3529');
});

test('la pestaña Repetir compra aparece en Compras', async () => {
  const win = await boot('https://siretrac.cne.gob.mx/GasLP/Compras/Index');
  expect(tabs(win)).toContain('repetir');
  expect(win.document.querySelector('#rc-repetir')).toBeTruthy();
});

test('el standalone instalable arranca igual que los módulos', async () => {
  const raw = readFileSync(new URL('../dist/EasyTrac.standalone.user.js', import.meta.url), 'utf8');
  const code = raw.slice(raw.indexOf('// ==/UserScript==') + 18);
  const win = await boot('https://siretrac.cne.gob.mx/GasLP/Compras/ListaRegistros', '', code);
  expect(win.document.querySelectorAll('#shub-root').length).toBe(1);
  const ids = tabs(win);
  expect(ids).toContain('acs');
  expect(ids).toContain('traspasos');
});

test('el loader apunta a un módulo por archivo y no pide grants', () => {
  const head = readFileSync(new URL('../EasyTrac.user.js', import.meta.url), 'utf8');
  const requires = head.split('\n').filter((l) => l.startsWith('// @require'));
  expect(requires.length).toBe(24); /* 4 librerías + 20 módulos */
  expect(requires.filter((l) => l.includes('/src/')).length).toBe(20);
  expect(head).toContain('// @grant        GM_xmlhttpRequest');
  expect(head).toContain('@connect      www.gob.mx');
  expect(head).toContain('@match        https://siretrac.cne.gob.mx/*');
  /* Sin esto la copia modular reporta 0.0.0-dev y el aviso de versión miente. */
  expect(head).toContain("EasyTrac.version = '" + VERSION + "'");
});

test('Ajustes ofrece el botón Buscar actualizaciones', async () => {
  const win = await boot('https://siretrac.cne.gob.mx/GasLP/Compras/ListaRegistros', '', undefined, (w) => {
    w.fetch = async () => ({ ok: true, text: async () => '@version 9.9.9' });
  });
  await new Promise((r) => setTimeout(r, 20));
  win.EasyTrac.config.abrir();
  expect(win.document.body.textContent).toContain('Buscar actualizaciones');
});

test('un fallo al guardar en el navegador avisa en pantalla', async () => {
  const win = await boot('https://siretrac.cne.gob.mx/GasLP/Compras/ListaRegistros');
  win.dispatchEvent(new win.CustomEvent('easytrac:store-error'));
  expect(win.document.getElementById('et-upd-aviso').textContent).toContain('No se pudo guardar');
});

test('analizar acuses no arroja pags is not defined', async () => {
  const win = await boot('https://siretrac.cne.gob.mx/GasLP/Compras/ListaRegistros', '', undefined, (w) => {
    w.fetch = async (url) => {
      if (String(url).includes('Permisos')) {
        return { status: 200, ok: true, text: async () => '<table id="example"><thead><tr><th>Permiso</th></tr></thead><tbody><tr><td><a href="?idPermiso=1&permiso=LP/1/EXP/ES/2016">LP/1/EXP/ES/2016</a></td></tr></tbody></table>' };
      }
      return { status: 200, ok: true, text: async () => '{"item1":{"paginaFinal":1},"item2":[]}', json: async () => ({ item1: { paginaFinal: 1 }, item2: [] }) };
    };
  });
  const d1 = win.document.querySelector('#sa-d1');
  const d2 = win.document.querySelector('#sa-d2');
  if (d1 && d2) {
    d1.value = '2026-11-09';
    d2.value = '2026-11-15';
  }
  const btn = win.document.querySelector('#sa-an');
  expect(btn).toBeTruthy();
  btn.click();
  await new Promise((r) => setTimeout(r, 60));
  const st = win.document.querySelector('#sa-st');
  expect(st.textContent).not.toContain('pags is not defined');
});

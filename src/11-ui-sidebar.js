/* EasyTrac sidebar: one copy for every feature.
   Expanded it floats over the page; collapsed it is a 44px rail that pushes content. */
(function () {
  'use strict';
  var ET = globalThis.EasyTrac;
  if (ET.ui && ET.ui.tab) return;

  var ICONOS = {
    acs: 'fa-clipboard-check',
    auditoria: 'fa-clock-rotate-left',
    acuses: 'fa-file-arrow-down',
    venta: 'fa-cart-shopping',
    plantillas: 'fa-file-excel',
    stoolkit: 'fa-calendar-days',
    traspasos: 'fa-right-left',
    'preciosCne': 'fa-tags',
    'preciosCne-bulk': 'fa-money-bill-trend-up',
    repetir: 'fa-rotate',
    ajustes: 'fa-gear',
  };
  function iconoDe(id) { return ICONOS[id] || 'fa-circle-dot'; }

  var CSS =
    ':root{--shub-spring:cubic-bezier(.2,.8,.2,1);--shub-ease:cubic-bezier(.2,.8,.2,1);--shub-rail:44px;}' +
    '#shub-root{position:fixed;top:0;right:0;bottom:0;width:var(--shub-w,420px);z-index:2147483000;display:grid;' +
    'grid-template-columns:var(--shub-rail) minmax(0,1fr);grid-template-rows:40px minmax(0,1fr);' +
    'background:var(--ui-bg);border-left:1px solid var(--ui-border-strong);font:400 14px/1.43 var(--ui-font);color:var(--ui-fg);' +
    'transition:width 200ms var(--shub-ease);}' +
    '#shub-root *{box-sizing:border-box;}' +
    '#shub-head{grid-column:2;grid-row:1;background:var(--ui-bg);color:var(--ui-fg);padding:8px 12px;font-size:14px;display:flex;' +
    'justify-content:space-between;align-items:center;user-select:none;min-height:40px;border-bottom:1px solid var(--ui-border);}' +
    '#shub-head button{background:none;border:1px solid var(--ui-border-input);color:var(--ui-muted);width:26px;height:22px;' +
    'cursor:pointer;border-radius:0;line-height:1;font:inherit;font-size:12px;}' +
    '#shub-head button:hover{color:var(--ui-fg);border-color:var(--ui-muted);}' +
    '#shub-tabs{grid-column:1;grid-row:1 / span 2;display:flex;flex-direction:column;justify-content:space-evenly;align-items:center;' +
    'gap:4px;padding:8px 0;background:var(--ui-bg);border-right:1px solid var(--ui-border);overflow:visible;min-height:0;}' +
    '.shub-tab,.shub-gear{position:relative;flex:0 0 auto;width:34px;height:34px;padding:0;margin:0;display:flex;align-items:center;' +
    'justify-content:center;background:none;border:1px solid transparent;border-radius:0;color:var(--ui-muted);font:inherit;' +
    'font-size:15px;line-height:1;cursor:pointer;}' +
    '.shub-tab i,.shub-gear i{pointer-events:none;}' +
    '.shub-tab:hover,.shub-gear:hover{background:var(--ui-border);color:var(--ui-fg);}' +
    '.shub-tab.on{color:var(--ui-fg);border-color:var(--ui-border-strong);box-shadow:inset 3px 0 0 var(--ui-primary);}' +
    '.shub-tab:focus-visible,.shub-gear:focus-visible{outline:1px solid var(--ui-focus);outline-offset:-1px;}' +
    '.shub-gear[aria-pressed="true"]{color:var(--ui-fg);}' +
    '.shub-tab::after,.shub-gear::after{content:attr(data-tip);position:absolute;left:calc(100% + 10px);top:50%;' +
    'transform:translateY(-50%);padding:5px 8px;background:var(--ui-fg);color:var(--ui-bg);font:400 13px/1.2 var(--ui-font);' +
    'white-space:nowrap;border-radius:0;pointer-events:none;opacity:0;visibility:hidden;transition:opacity 120ms linear;z-index:20;}' +
    '.shub-tab:hover::after,.shub-tab:focus-visible::after,.shub-gear:hover::after,.shub-gear:focus-visible::after{opacity:1;visibility:visible;}' +
    '#shub-panes{grid-column:2;grid-row:2;min-height:0;overflow:auto;}' +
    '.shub-pane{display:none;padding:12px 14px;}' +
    '.shub-pane.on{display:block;animation:shub-in 140ms ease both;}' +
    '@keyframes shub-in{from{opacity:0;}to{opacity:1;}}' +
    '#shub-root button:not(#shub-min){transition:background 120ms linear,color 120ms linear,border-color 120ms linear;}' +
    '#shub-root.shub-min{width:var(--shub-rail);grid-template-columns:var(--shub-rail);grid-template-rows:40px minmax(0,1fr);cursor:pointer;}' +
    '#shub-root.shub-min #shub-tabs,#shub-root.shub-min #shub-panes,#shub-root.shub-min #shub-head span{display:none;}' +
    '#shub-root.shub-min #shub-head{grid-column:1;grid-row:1;justify-content:center;padding:0;cursor:pointer;border-bottom:0;}' +
    'body.shub-rail .content-wrapper,body.shub-rail .right-side,body.shub-rail .main-footer{margin-right:calc(44px + 10px);}' +
    'body.shub-rail .main-header .navbar{margin-right:calc(44px + 10px);display:flex;flex-wrap:nowrap;align-items:center;}' +
    'body.shub-rail .main-header .navbar-header,body.shub-rail .main-header .siretrac_header{float:none;flex:1 1 auto;min-width:0;' +
    'overflow:hidden;white-space:nowrap;text-overflow:ellipsis;}' +
    'body.shub-rail .main-header .navbar-custom-menu,body.shub-rail .main-header .navbar-right{float:none;flex:0 0 auto;}' +
    'body .content-wrapper,body .right-side,body .main-footer,body .main-header .navbar{' +
    'transition:margin-right 200ms var(--shub-ease);}' +
    '@media (prefers-reduced-motion:reduce){#shub-root,.shub-pane.on,#shub-root button,.shub-tab,body .content-wrapper,' +
    'body .right-side,body .main-footer,body .main-header .navbar{transition:none;animation:none;}}' +
    /* Ventana emergente con fondo oscurecido y árboles colapsables. */
    '.et-modal-back{position:fixed;inset:0;background:rgba(0,0,0,.55);z-index:2147483600;display:flex;align-items:center;justify-content:center;padding:16px;}' +
    '.et-modal{width:min(680px,100%);max-height:90vh;display:flex;flex-direction:column;background:var(--ui-bg);border:1px solid var(--ui-border-strong);color:var(--ui-fg);font:400 14px/1.43 var(--ui-font);box-shadow:0 8px 32px rgba(0,0,0,.2);}' +
    '.et-modal *{box-sizing:border-box;}' +
    '.et-modal-head{display:flex;align-items:center;justify-content:space-between;gap:10px;padding:10px 12px;border-bottom:1px solid var(--ui-border);}' +
    '.et-modal-head strong{font-weight:400;font-size:14px;overflow-wrap:anywhere;}' +
    '.et-modal-x{width:28px;height:28px;padding:0;border:1px solid var(--ui-border-input);background:var(--ui-bg);color:var(--ui-muted);font:inherit;cursor:pointer;}' +
    '.et-modal-x:hover{background:var(--ui-border);color:var(--ui-fg);}' +
    '.et-modal-body{padding:12px;overflow:auto;min-height:0;flex:1;}' +
    '.et-modal-foot{display:flex;justify-content:flex-end;align-items:center;gap:8px;padding:10px 12px;border-top:1px solid var(--ui-border);}' +
    '.et-modal-foot button{padding:7px 12px;border:1px solid var(--ui-border-input);background:var(--ui-bg);color:var(--ui-fg);font:inherit;font-size:13px;cursor:pointer;}' +
    '.et-modal-foot button:hover{background:var(--ui-border);}' +
    '.et-modal-foot .et-primary{background:var(--ui-primary);border-color:var(--ui-primary);color:#fff;}' +
    '.et-modal-foot .et-primary:hover{background:var(--ui-primary-hover);}' +
    '.et-modal-foot .et-danger{border-color:var(--ui-danger);color:var(--ui-danger);}' +
    '.et-modal-foot .et-danger:hover{background:var(--ui-err-bg);}' +
    '.et-tree{display:grid;gap:8px;}' +
    '.et-tree>details{border:1px solid var(--ui-border);background:var(--ui-bg);}' +
    '.et-tree>details>summary{list-style:none;cursor:pointer;padding:8px 10px;display:flex;align-items:center;gap:8px;font-size:13px;line-height:1.35;}' +
    '.et-tree>details>summary::-webkit-details-marker{display:none;}' +
    '.et-tree>details>summary::before{content:"\\25B8";flex:0 0 auto;color:var(--ui-muted);}' +
    '.et-tree>details[open]>summary::before{content:"\\25BE";}' +
    '.et-tree>details>summary:hover{background:#f5f5f5;}' +
    '.et-tree .et-tree-meta{margin-left:auto;color:var(--ui-muted);font-size:12px;text-align:right;}' +
    '.et-tree-body{padding:10px;border-top:1px solid var(--ui-border);}' +
    '.et-fields{display:grid;gap:8px;}' +
    '.et-field{display:grid;grid-template-columns:minmax(96px,132px) minmax(0,1fr);gap:8px;align-items:center;font-size:13px;}' +
    '.et-field>label,.et-field>span:first-child{color:var(--ui-muted);font-size:12px;}' +
    '.et-field input,.et-field select,.et-field textarea{width:100%;min-width:0;padding:6px 7px;border:1px solid var(--ui-border-input);background:var(--ui-bg);color:var(--ui-fg);font:inherit;font-size:13px;}' +
    '.et-field input[readonly],.et-field .et-value{padding:6px 7px;border:1px solid var(--ui-border);background:#f5f5f5;color:var(--ui-fg);min-width:0;overflow-wrap:anywhere;}' +
    '.et-form-error{color:var(--ui-danger);font-size:12px;min-height:16px;}' +
    '.et-modal .etbtn{padding:6px 10px;border:1px solid var(--ui-border-input);background:var(--ui-bg);color:var(--ui-fg);font:inherit;font-size:13px;cursor:pointer;}' +
    '.et-modal .etbtn:hover{background:var(--ui-border);}' +
    '.et-modal .etbtn.et-danger{border-color:var(--ui-danger);color:var(--ui-danger);}' +
    '.et-modal .etbtn.et-primary{background:var(--ui-primary);border-color:var(--ui-primary);color:#fff;}' +
    '@media (prefers-reduced-motion:reduce){.et-modal,.et-tree>details{transition:none;animation:none;}}' +
    /* jQuery UI sets its own z-index inline; only !important wins here. */
    '#ui-datepicker-div{z-index:2147483647 !important;}';

  function style() {
    if (document.getElementById('shub-style')) return;
    var st = document.createElement('style');
    st.id = 'shub-style';
    st.textContent = CSS;
    (document.head || document.documentElement).appendChild(st);
  }

  var root = null, tabs = null, panes = null;

  function cargarIconos() {
    if (document.querySelector('link[href*="font-awesome"]')) return;
    var link = document.createElement('link');
    link.rel = 'stylesheet';
    link.href = 'https://cdnjs.cloudflare.com/ajax/libs/font-awesome/6.5.1/css/all.min.css';
    link.setAttribute('data-easytrac-fa', '1');
    (document.head || document.documentElement).appendChild(link);
  }

  function layout() {
    var min = root.classList.contains('shub-min');
    var on = root.querySelector('.shub-pane.on');
    var ancho = on ? +on.getAttribute('data-w') : 420;
    if (!isFinite(ancho) || ancho <= 0) ancho = 420;
    document.documentElement.style.setProperty('--shub-w', (min ? 44 : ancho + 44) + 'px');
    document.body.classList[min ? 'add' : 'remove']('shub-rail');
    var btn = root.querySelector('#shub-min');
    btn.textContent = min ? '\u00AB' : '\u00BB';
    btn.setAttribute('aria-expanded', min ? 'false' : 'true');
  }

  function activar(tid, guardar) {
    var els = root.querySelectorAll('.shub-tab,.shub-pane');
    for (var i = 0; i < els.length; i++) {
      els[i].classList[els[i].getAttribute('data-id') === tid ? 'add' : 'remove']('on');
    }
    if (guardar) ET.store.set('shub_tab', tid);
    var g = root.querySelector('.shub-gear');
    if (g) g.setAttribute('aria-pressed', String(!!gearTarget && gearTarget === tid));
    layout();
  }

  function crear() {
    style();
    cargarIconos();
    root = document.createElement('div');
    root.id = 'shub-root';
    root.innerHTML =
      '<div id="shub-head"><span>EasyTRAC</span>' +
      '<button id="shub-min" type="button" aria-expanded="true" title="Colapsar / expandir">\u00BB</button></div>' +
      '<div id="shub-tabs"></div><div id="shub-panes"></div>';
    document.body.appendChild(root);
    tabs = root.querySelector('#shub-tabs');
    panes = root.querySelector('#shub-panes');
    if (ET.store.get('shub_min', '') === '1') root.classList.add('shub-min');

    function toggle() {
      var min = root.classList.toggle('shub-min');
      if (!min && !root.querySelector('.shub-pane.on')) {
        var first = root.querySelector('.shub-tab');
        if (first) { activar(first.getAttribute('data-id'), false); return; }
      }
      ET.store.set('shub_min', min ? '1' : '0');
      layout();
    }
    root.querySelector('#shub-min').addEventListener('click', function (e) {
      e.stopPropagation();
      toggle();
    });
    /* The whole rail is a target when collapsed. */
    root.addEventListener('click', function () {
      if (root.classList.contains('shub-min')) toggle();
    });
    layout();
  }

  function tab(id, titulo, orden, ancho) {
    if (!root) crear();
    var existente = panes.querySelector('[data-id="' + id + '"]');
    if (existente) return existente;

    var o = String(orden || 99);
    var pane = document.createElement('div');
    pane.className = 'shub-pane';
    pane.setAttribute('data-id', id);
    pane.setAttribute('data-o', o);
    pane.setAttribute('data-w', String(ancho || 470));

    var btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'shub-tab';
    btn.innerHTML = '<i class="fa-solid ' + iconoDe(id) + '" aria-hidden="true"></i>';
    btn.setAttribute('data-id', id);
    btn.setAttribute('data-o', o);
    btn.setAttribute('data-tip', titulo);
    btn.setAttribute('aria-label', titulo);
    btn.addEventListener('click', function () { activar(id, true); });

    function insertar(cont, el) {
      var hijos = cont.children, ref = null;
      for (var i = 0; i < hijos.length; i++) {
        if (+hijos[i].getAttribute('data-o') > +o) { ref = hijos[i]; break; }
      }
      cont.insertBefore(el, ref);
      /* The gear always stays last, whatever order the tabs arrive in. */
      var g = tabs.querySelector('.shub-gear');
      if (g) tabs.appendChild(g);
    }
    insertar(tabs, btn);
    insertar(panes, pane);

    var guardada = ET.store.get('shub_tab', '') || '';
    if (!root.querySelector('.shub-pane.on') || guardada === id) activar(id, false);
    else layout();
    return pane;
  }

  /* Panel without a tab: opened from a button that lives elsewhere (the gear). */
  function pane(id, ancho) {
    if (!root) crear();
    var existente = panes.querySelector('[data-id="' + id + '"]');
    if (existente) return existente;
    var p = document.createElement('div');
    p.className = 'shub-pane';
    p.setAttribute('data-id', id);
    p.setAttribute('data-o', '99');
    p.setAttribute('data-w', String(ancho || 420));
    panes.appendChild(p);
    return p;
  }

  /* Gear at the right end of the tab strip; it opens a pane created with pane(). */
  var gearTarget = '';
  function engrane(titulo, alPulsar, id) {
    if (!root) crear();
    gearTarget = id || 'ajustes';
    var b = tabs.querySelector('.shub-gear');
    if (!b) {
      b = document.createElement('button');
      b.type = 'button';
      b.className = 'shub-gear';
      b.innerHTML = '<i class="fa-solid ' + iconoDe(gearTarget) + '" aria-hidden="true"></i>';
      tabs.appendChild(b);
    }
    b.setAttribute('aria-label', titulo || 'Ajustes');
    b.setAttribute('data-tip', titulo || 'Ajustes');
    b.onclick = function () {
      if (b.getAttribute('aria-pressed') === 'true' && alPulsar) { alPulsar(true); return; }
      if (alPulsar) alPulsar();
    };
    return b;
  }

  var modalAbiertos = [];
  function modal(opts) {
    opts = opts || {};
    if (!root) crear();
    var antes = document.activeElement;
    var back = document.createElement('div');
    back.className = 'et-modal-back';
    var box = document.createElement('div');
    box.className = 'et-modal';
    box.setAttribute('role', 'dialog');
    box.setAttribute('aria-modal', 'true');
    if (opts.ancho) box.style.width = 'min(' + opts.ancho + 'px,100%)';
    var head = document.createElement('div');
    head.className = 'et-modal-head';
    var titulo = document.createElement('strong');
    titulo.textContent = opts.titulo || '';
    var x = document.createElement('button');
    x.type = 'button'; x.className = 'et-modal-x'; x.textContent = '\u00D7'; x.setAttribute('aria-label', 'Cerrar');
    head.appendChild(titulo); head.appendChild(x);
    var cuerpo = document.createElement('div');
    cuerpo.className = 'et-modal-body';
    if (opts.cuerpo && opts.cuerpo.nodeType) cuerpo.appendChild(opts.cuerpo);
    else cuerpo.innerHTML = opts.cuerpo || '';
    var pie = document.createElement('div');
    pie.className = 'et-modal-foot';
    if (opts.pie && opts.pie.nodeType) pie.appendChild(opts.pie);
    else pie.innerHTML = opts.pie || '';
    box.appendChild(head); box.appendChild(cuerpo); box.appendChild(pie);
    back.appendChild(box);
    var cerrado = false;
    function alTeclado(e) {
      if (e.key === 'Escape' && modalAbiertos.length && modalAbiertos[modalAbiertos.length - 1] === cerradoObj) {
        e.preventDefault();
        cerrar();
      }
    }
    function cerrar() {
      if (cerrado) return;
      cerrado = true;
      document.removeEventListener('keydown', alTeclado);
      var i = modalAbiertos.indexOf(cerradoObj);
      if (i >= 0) modalAbiertos.splice(i, 1);
      if (back.parentNode) back.parentNode.removeChild(back);
      if (antes && typeof antes.focus === 'function') { try { antes.focus(); } catch (e) {} }
      if (typeof opts.alCerrar === 'function') opts.alCerrar();
    }
    var cerradoObj = { cerrar: cerrar, el: box, cuerpo: cuerpo, pie: pie };
    x.addEventListener('click', cerrar);
    back.addEventListener('mousedown', function (e) {
      if (e.target === back && opts.cerrarFondo !== false) cerrar();
    });
    document.addEventListener('keydown', alTeclado);
    document.body.appendChild(back);
    modalAbiertos.push(cerradoObj);
    var foco = cuerpo.querySelector('input, select, textarea, button') || x;
    setTimeout(function () { try { foco.focus(); } catch (e) {} }, 0);
    return cerradoObj;
  }

  /* Atajos de navegación en el menú lateral de SIRETRAC, con el mismo POST del sitio. */
  var ATAJOS = [
    { id: 'inicio', texto: 'Inicio', url: '/Petroliferos/Home', icono: 'fa-house' },
    { id: 'permisos', texto: 'Permisos', url: '/OrdenDePedido/Permisos', icono: 'fa-key' }
  ];
  function navegarSitio(url) {
    if (typeof window.SendMethodPost === 'function') { window.SendMethodPost(url); return; }
    window.location.href = url;
  }
  function inyectarAtajos() {
    if (typeof document === 'undefined') return;
    var menu = document.getElementById('menuNavBar') || document.querySelector('.main-sidebar .sidebar-menu');
    if (!menu || menu.querySelector('.et-atajo')) return;
    var frag = document.createDocumentFragment();
    ATAJOS.forEach(function (a) {
      var li = document.createElement('li');
      li.className = 'et-atajo';
      li.setAttribute('data-et-atajo', a.id);
      var link = document.createElement('a');
      link.href = a.url;
      link.className = 'nav-link';
      link.style.cursor = 'pointer';
      var icono = document.createElement('i');
      icono.className = 'fa-solid ' + a.icono;
      icono.setAttribute('aria-hidden', 'true');
      link.appendChild(icono);
      link.appendChild(document.createTextNode('\u00A0'));
      var span = document.createElement('span');
      span.textContent = a.texto;
      link.appendChild(span);
      link.addEventListener('click', function (ev) {
        if ((ev.button || 0) !== 0 || ev.ctrlKey || ev.metaKey || ev.shiftKey || ev.altKey) return;
        ev.preventDefault();
        navegarSitio(a.url);
      });
      li.appendChild(link);
      frag.appendChild(li);
    });
    menu.insertBefore(frag, menu.firstChild);
  }
  if (typeof document !== 'undefined' && typeof ET.ready === 'function') ET.ready(inyectarAtajos);

  ET.ui = ET.ui || {};
  ET.ui.tab = tab;
  ET.ui.pane = pane;
  ET.ui.engrane = engrane;
  ET.ui.activar = activar;
  ET.ui.modal = modal;
  ET.ui.root = function () { return root; };
  ET.ui.style = function (css) {
    style();
    var st = document.createElement('style');
    st.textContent = css;
    (document.head || document.documentElement).appendChild(st);
  };
})();

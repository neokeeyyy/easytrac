/* EasyTrac permisos
   Permission discovery shared by the features. */
(function () {
  'use strict';
  var ET = globalThis.EasyTrac;
  var matchInput = ET.core.text.matchInput, matchText = ET.core.text.matchText;

  /* Devuelve { id, codigo, url }: `id` es el idPermiso interno y `codigo` el LP/… que ve el usuario. */
  function escanearPermisos(html) {
    html = String(html || '');
    var lista = [];
    var vistos = {};
    function add(id, codigo, href) {
      if (!id || vistos[id] || !href) return;
      vistos[id] = true;
      var url = href.indexOf('http') === 0 ? href : href.indexOf('/') === 0 ? href : '/' + href;
      lista.push({ id: id, codigo: codigo || '', url: url });
    }
    // La tabla #example trae el código visible; el regex de hrefs es el respaldo.
    if (typeof DOMParser === 'function') {
      permisosDeDocumento(new DOMParser().parseFromString(html, 'text/html')).forEach(function (p) {
        add(p.id, p.nombre, p.href);
      });
    }
    var re = /href\s*=\s*["']([^"']*SeleccionarPermiso[^"']*)["']/gi;
    var m;
    while ((m = re.exec(html))) {
      var href = m[1].replace(/&amp;/gi, '&').replace(/&quot;/gi, '"').replace(/&#39;/g, "'");
      if (href.indexOf('idPermiso') === -1) continue;
      var idm = href.match(/idPermiso=(\d+)/);
      if (idm) add(idm[1], '', href);
    }
    return lista;
  }

  // Forma canónica: { id, nombre, href, razon, materia, actividad }; nombre = texto del permiso, href = enlace SeleccionarPermiso.
  function permisosDeDocumento(doc) {
    var tabla = doc.querySelector('#example');
    if (!tabla) return [];
    var norm = function (t) {
      return String(t == null ? '' : t).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
    };
    var cab = [].map.call(tabla.querySelectorAll('thead th'), function (x) { return norm(x.textContent || ''); });
    if (cab.length && (!cab.some(function (h) { return h.indexOf('permiso') !== -1; }) ||
      !cab.some(function (h) { return h.indexOf('razon social') !== -1; }))) return [];
    var lista = [], vistos = Object.create(null);
    var filas = tabla.querySelectorAll('tbody tr');
    for (var i = 0; i < filas.length; i++) {
      var tr = filas[i], tds = tr.cells || [];
      if (tds.length < 2) continue;
      var nombre = String(tds[1].textContent || '').trim();
      if (!nombre) continue;
      var a = tr.querySelector('a[href*="idPermiso="]');
      var href = a ? (a.getAttribute('href') || '') : '';
      var id = '';
      if (href) {
        try { id = new URL(href, 'https://siretrac.cne.gob.mx/').searchParams.get('idPermiso') || ''; }
        catch (e) { id = ''; }
      }
      if (!id) {
        var raw = String(tds[0] ? tds[0].textContent : '').trim();
        if (/^\d+$/.test(raw) && raw !== '0') id = raw;
      }
      if (!id || vistos[id]) continue;
      vistos[id] = true;
      lista.push({
        id: id,
        nombre: nombre,
        href: href,
        razon: String(tds[2] ? tds[2].textContent : '').trim(),
        materia: String(tds[3] ? tds[3].textContent : '').trim(),
        actividad: String(tds[4] ? tds[4].textContent : '').trim()
      });
    }
    return lista;
  }

  function permisoUrlPorId(id) {
    return '/OrdenDePedido/SeleccionarPermiso?idPermiso=' + encodeURIComponent(id) +
      '&permiso=&idPermisionario=0&idPermisoMateria=0&idPermisoActividad=0&razonSocial=&estatus=False&capacidadOperativa=0';
  }

  function permisoDeUrl(url) {
    try {
      var idx = String(url).indexOf('?');
      var params = new URLSearchParams(idx === -1 ? '' : url.substring(idx + 1));
      return params.get('permiso') || '';
    } catch (e) {
      return '';
    }
  }

  /* Código de permiso uniforme: mayúsculas y sin espacios alrededor de las diagonales. */
  function formatoPermiso(valor) {
    var txt = valor && typeof valor === 'object'
      ? (valor.nombre || valor.codigo || valor.permiso || valor.id || '')
      : valor;
    var s = String(txt == null ? '' : txt).trim();
    if (!s) return '';
    return s.toUpperCase().replace(/\s*\/\s*/g, '/').replace(/\s+/g, ' ');
  }

  function numeroPermiso(valor) {
    var partes = formatoPermiso(valor).split('/');
    for (var i = 0; i < partes.length; i++) {
      if (/^\d+$/.test(partes[i])) return partes[i];
    }
    return '';
  }

  /* Clave de agrupación: el número del permiso agrupa «16140» con «LP/16140/EXP/ES/2016». */
  function clavePermiso(valor) {
    return numeroPermiso(valor) || formatoPermiso(valor).replace(/[^A-Z0-9/]/g, '');
  }

  /* Permiso activo de SIRETRAC: #codigoregistro o el código visible del navbar. */
  function permisoActivo(doc) {
    doc = doc || (typeof document === 'undefined' ? null : document);
    if (!doc) return '';
    var textos = [];
    var oculto = doc.querySelector('#codigoregistro');
    if (oculto && oculto.value) textos.push(oculto.value);
    if (doc.querySelectorAll) {
      var nodos = doc.querySelectorAll('.hidden-xss, .navbar-custom-menu a, .tasks-menu a, #codigoregistro');
      for (var i = 0; i < nodos.length; i++) {
        var t = nodos[i].textContent || nodos[i].value || '';
        if (/\b(?:LP|H)\s*\/\s*\d+/i.test(t)) textos.push(t);
      }
    }
    for (var j = 0; j < textos.length; j++) {
      var m = String(textos[j]).match(/(?:LP|H)\s*\/\s*\d+(?:\s*\/\s*[A-Z0-9]+)*/i);
      if (m) return formatoPermiso(m[0]);
    }
    return '';
  }

  /* Selector rápido de permiso: panel flotante que se superpone al header. */
  var PERM_CSS =
    '.et-perm-panel{position:fixed;z-index:2147483200;min-width:250px;max-width:340px;padding:6px;' +
    'font:400 13px/1.35 var(--ui-font);color:var(--ui-fg);background:var(--ui-bg);' +
    'border:1px solid var(--ui-border-strong);box-shadow:0 8px 24px rgba(0,0,0,.18);}' +
    '.et-perm-list{display:grid;gap:4px;max-height:min(320px,calc(100vh - 24px));overflow:auto;}' +
    '.et-perm-item{display:grid;gap:1px;text-align:left;padding:6px 8px;border:1px solid var(--ui-border);' +
    'background:var(--ui-bg);color:var(--ui-fg);font:inherit;cursor:pointer;}' +
    '.et-perm-item:hover{background:#f5f5f5;}' +
    '.et-perm-item.on{border-color:var(--ui-primary);box-shadow:inset 3px 0 0 var(--ui-primary);}' +
    '.et-perm-item:disabled{opacity:.6;cursor:wait;}' +
    '.et-perm-item small{color:var(--ui-muted);font-size:11px;}' +
    '.et-perm-msg{padding:4px 6px;color:var(--ui-muted);font-size:12px;}' +
    '.et-perm-msg.et-perm-err{color:var(--ui-danger);}' +
    '#shub-root.shub-min #et-perm-trigger{display:none;}';

  var panelPermisos = null;

  function cerrarPanelPermisos() {
    if (!panelPermisos) return;
    var p = panelPermisos;
    panelPermisos = null;
    document.removeEventListener('mousedown', p.fuera, true);
    document.removeEventListener('keydown', p.tecla, true);
    window.removeEventListener('resize', p.colocar);
    window.removeEventListener('scroll', p.colocar, true);
    if (p.el.parentNode) p.el.parentNode.removeChild(p.el);
    if (p.alCerrar) p.alCerrar();
  }

  function abrirPanelPermisos(ancla, alCerrar) {
    if (panelPermisos) {
      var mismo = panelPermisos.ancla === ancla;
      cerrarPanelPermisos();
      if (mismo) return null;
    }
    var panel = document.createElement('div');
    panel.id = 'et-perm-panel';
    panel.className = 'et-perm-panel';
    panel.setAttribute('role', 'dialog');
    panel.setAttribute('aria-label', 'Cambiar permiso');
    var box = document.createElement('div');
    box.className = 'et-perm-list';
    var msg = document.createElement('div');
    msg.className = 'et-perm-msg';
    msg.textContent = 'Cargando permisos…';
    box.appendChild(msg);
    panel.appendChild(box);
    document.body.appendChild(panel);

    var cambiando = false;

    function colocar() {
      var r = ancla && ancla.getBoundingClientRect ? ancla.getBoundingClientRect() : { left: 8, top: 0, bottom: 0 };
      var vw = window.innerWidth || 1024;
      var vh = window.innerHeight || 768;
      var w = panel.offsetWidth || 260;
      var h = panel.offsetHeight || 0;
      var left = Math.min(Math.max(8, r.left), Math.max(8, vw - w - 8));
      var top = r.bottom + 4;
      if (h && top + h > vh - 8) top = Math.max(8, r.top - h - 4);
      panel.style.left = left + 'px';
      panel.style.top = Math.max(8, top) + 'px';
    }

    function pintar(lista) {
      box.innerHTML = '';
      if (!lista.length) {
        msg.className = 'et-perm-msg';
        msg.textContent = 'No hay permisos para cambiar.';
        box.appendChild(msg);
        colocar();
        return;
      }
      var activaClave = clavePermiso(permisoActivo(document));
      lista.forEach(function (p) {
        var nombre = formatoPermiso(p.nombre || p.codigo || p.id);
        var b = document.createElement('button');
        b.type = 'button';
        b.className = 'et-perm-item' + (clavePermiso(nombre) && clavePermiso(nombre) === activaClave ? ' on' : '');
        b.setAttribute('data-et-permiso-id', p.id);
        var c = document.createElement('span');
        c.textContent = nombre || p.id;
        b.appendChild(c);
        if (p.razon) {
          var r = document.createElement('small');
          r.textContent = p.razon;
          b.appendChild(r);
        }
        b.addEventListener('click', function () { activar(p); });
        box.appendChild(b);
      });
      colocar();
    }

    function cargar() {
      var local = typeof DOMParser === 'function' ? permisosDeDocumento(document) : [];
      if (local.length) { pintar(local); return; }
      fetch('/OrdenDePedido/Permisos', { credentials: 'include' })
        .then(function (r) { if (!r.ok) throw new Error('HTTP ' + r.status); return r.text(); })
        .then(function (html) {
          return typeof DOMParser === 'function'
            ? permisosDeDocumento(new DOMParser().parseFromString(html, 'text/html'))
            : [];
        })
        .then(pintar)
        .catch(function (e) {
          msg.className = 'et-perm-msg et-perm-err';
          msg.textContent = 'No se pudieron cargar los permisos: ' + ((e && e.message) || e);
        });
    }

    function activar(p) {
      if (cambiando) return;
      var nombre = formatoPermiso(p.nombre || p.codigo || p.id);
      var clave = clavePermiso(nombre);
      if (clave && clave === clavePermiso(permisoActivo(document))) { cerrarPanelPermisos(); return; }
      cambiando = true;
      var botones = box.querySelectorAll('button');
      for (var i = 0; i < botones.length; i++) botones[i].disabled = true;
      var qs = new URLSearchParams({
        idPermiso: p.id,
        permiso: p.nombre || p.codigo || nombre,
        idPermisionario: '0',
        idPermisoMateria: '0',
        idPermisoActividad: '0',
        razonSocial: p.razon || '',
        estatus: 'False',
        capacidadOperativa: '0'
      });
      fetch('/OrdenDePedido/SeleccionarPermiso?' + qs.toString(), { credentials: 'include' })
        .then(function (r) { if (!r.ok) throw new Error('HTTP ' + r.status); return r.text(); })
        .then(function (txt) {
          if (/sesi[oó]n\s+expirada/i.test(txt)) throw new Error('Sesión expirada');
          location.reload();
        })
        .catch(function (e) {
          cambiando = false;
          for (var j = 0; j < botones.length; j++) botones[j].disabled = false;
          var err = document.createElement('div');
          err.className = 'et-perm-msg et-perm-err';
          err.textContent = 'No se pudo cambiar el permiso: ' + ((e && e.message) || e);
          box.appendChild(err);
          colocar();
        });
    }

    var estado = { el: panel, ancla: ancla, alCerrar: alCerrar };
    estado.colocar = colocar;
    estado.fuera = function (ev) {
      if (panel.contains(ev.target)) return;
      if (ancla && ancla.contains && ancla.contains(ev.target)) return;
      cerrarPanelPermisos();
    };
    estado.tecla = function (ev) {
      if (ev.key === 'Escape') { ev.preventDefault(); cerrarPanelPermisos(); }
    };
    panelPermisos = estado;
    document.addEventListener('mousedown', estado.fuera, true);
    document.addEventListener('keydown', estado.tecla, true);
    window.addEventListener('resize', colocar);
    window.addEventListener('scroll', colocar, true);
    colocar();
    cargar();
    return estado;
  }

  function enlazarTriggerPermisos() {
    if (typeof document === 'undefined' || document.getElementById('et-perm-trigger')) return true;
    var ancla = null;
    var scopes = ['.tasks-menu', '.main-header', '.navbar', '.main-sidebar', '.sidebar'];
    for (var s = 0; s < scopes.length && !ancla; s++) {
      var enlaces = document.querySelectorAll(scopes[s] + ' a');
      for (var i = 0; i < enlaces.length; i++) {
        if (/cambiar\s+permiso/i.test(enlaces[i].textContent || '')) { ancla = enlaces[i]; break; }
      }
    }
    if (!ancla) return false;
    ancla.id = 'et-perm-trigger';
    ancla.setAttribute('aria-haspopup', 'dialog');
    ancla.setAttribute('aria-expanded', 'false');
    ancla.addEventListener('click', function (ev) {
      ev.preventDefault();
      ev.stopPropagation();
      abrirPanelPermisos(ancla, function () { ancla.setAttribute('aria-expanded', 'false'); });
      ancla.setAttribute('aria-expanded', panelPermisos ? 'true' : 'false');
    });
    return true;
  }

  function iniciarSelectorPermisos() {
    if (typeof document === 'undefined') return;
    if (enlazarTriggerPermisos()) return;
    setTimeout(function () {
      if (enlazarTriggerPermisos()) return;
      if (document.getElementById('et-perm-trigger')) return;
      var head = document.getElementById('shub-head');
      if (!head) return;
      var b = document.createElement('button');
      b.type = 'button';
      b.id = 'et-perm-trigger';
      b.textContent = 'Permiso';
      b.title = 'Cambiar de permiso sin salir de esta página';
      b.style.cssText = 'width:auto;padding:0 6px;margin-left:auto;';
      b.addEventListener('click', function (ev) {
        ev.preventDefault();
        ev.stopPropagation();
        abrirPanelPermisos(b, null);
      });
      var min = head.querySelector('#shub-min');
      head.insertBefore(b, min || null);
    }, 0);
  }

  ET.core = ET.core || {};
  ET.core.permisos = {
    escanearPermisos: escanearPermisos,
    permisosDeDocumento: permisosDeDocumento,
    permisoUrlPorId: permisoUrlPorId,
    permisoDeUrl: permisoDeUrl,
    permisoActivo: permisoActivo,
    formatoPermiso: formatoPermiso,
    numeroPermiso: numeroPermiso,
    clavePermiso: clavePermiso
  };

  if (typeof document !== 'undefined' && typeof ET.ready === 'function') {
    ET.ready(function () {
      if (!document.getElementById('et-perm-css')) {
        var st = document.createElement('style');
        st.id = 'et-perm-css';
        st.textContent = PERM_CSS;
        (document.head || document.documentElement).appendChild(st);
      }
      iniciarSelectorPermisos();
    });
  }
})();

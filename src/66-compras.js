/* EasyTrac compras: estado de las solicitudes de compra.
   Lee GetRegistrosCompras, agrupa por estado, exporta CSV/TSV para Excel y
   graba las peticiones de las acciones (recibir, despachar, cerrar, factura)
   para poder conectarlas después sin adivinar endpoints. */
(function () {
  'use strict';
  var ET = globalThis.EasyTrac;
  var W = (typeof unsafeWindow !== 'undefined') ? unsafeWindow : (typeof window !== 'undefined' ? window : globalThis);

  var URL_LISTA = '/GasLP/Compras/GetRegistrosCompras';
  var CLAVE_GRABAR = 'compras_grabar';
  var CLAVE_CAPTURAS = 'compras_capturas';
  var MAX_CAPTURAS = 40;
  var ARCHIVO = 'siretrac-compras-estado.csv';

  function esc(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;')
      .replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }

  function norm(s) {
    return String(s == null ? '' : s).normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
  }

  function num(v) {
    var n = parseFloat(String(v == null ? '' : v).replace(/,/g, ''));
    return isFinite(n) ? n : 0;
  }

  function dos(n) { return String(n).padStart(2, '0'); }

  function ahora() {
    var d = new Date();
    return dos(d.getHours()) + ':' + dos(d.getMinutes());
  }

  /* El folio LP/14432/2026/00160 trae el permiso del comprador en los dos primeros tramos. */
  function permisoDe(registro) {
    return String(registro || '').split('/').slice(0, 2).join('/');
  }

  function esTransito(r) {
    if (norm(r.estatus).indexOf('transit') !== -1) return true;
    /* Mismo criterio que ACS: idEstatus 4 = en tránsito. */
    return Number(r.idEstatus) === 4 || Number(r.transito) > 0 || Number(r.idEntregaTransito) > 0;
  }

  function fila(r) {
    return {
      id: r.idCompra,
      registro: String(r.codigoRegistro || ''),
      permiso: permisoDe(r.codigoRegistro),
      fechaCompra: String(r.fechaCompra || ''),
      fechaRegistro: String(r.fechaRegistro || ''),
      vendedor: String(r.razonSocial_Vendedor || ''),
      permisoVendedor: String(r.permiso_Vendedor || ''),
      solicitado: num(r.volumen_Solicitado),
      entregado: num(r.volumen_Entregado),
      precio: num(r.precioAcordado),
      estado: String(r.estatus || ''),
      idEstatus: Number(r.idEstatus),
      parcial: String(r.entregaParcial || ''),
      transito: esTransito(r)
    };
  }

  function normalizar(datos) {
    return (Array.isArray(datos) ? datos : [])
      .map(fila)
      .filter(function (f) { return !!f.registro; });
  }

  function grupos(filas) {
    var cuenta = Object.create(null), orden = [];
    (filas || []).forEach(function (f) {
      var k = f.estado || '(sin estado)';
      if (!(k in cuenta)) { cuenta[k] = 0; orden.push(k); }
      cuenta[k] += 1;
    });
    return orden.map(function (k) { return { estado: k, total: cuenta[k] }; });
  }

  function filtrar(filas, f) {
    var lista = Array.isArray(filas) ? filas : [];
    if (f === 'aceptadas') {
      return lista.filter(function (x) { return norm(x.estado).indexOf('acept') !== -1; });
    }
    if (f === 'transito') {
      return lista.filter(function (x) { return x.transito; });
    }
    if (f === 'solicitadas') {
      return lista.filter(function (x) { return norm(x.estado).indexOf('solicit') !== -1; });
    }
    return lista;
  }

  function csvCell(v) {
    var t = String(v == null ? '' : v);
    return /[",\r\n]/.test(t) ? '"' + t.replace(/"/g, '""') + '"' : t;
  }

  var COLUMNAS = ['registro', 'permiso', 'fechaCompra', 'fechaRegistro', 'vendedor', 'permisoVendedor',
    'volumenSolicitado', 'volumenEntregado', 'precioAcordado', 'estado', 'idEstatus', 'entregaParcial', 'transito'];

  function aCSV(filas) {
    var lineas = [COLUMNAS.join(',')];
    (filas || []).forEach(function (f) {
      lineas.push([
        f.registro, f.permiso, f.fechaCompra, f.fechaRegistro, f.vendedor, f.permisoVendedor,
        f.solicitado, f.entregado, f.precio, f.estado, f.idEstatus, f.parcial, f.transito ? 1 : 0
      ].map(csvCell).join(','));
    });
    return lineas.join('\r\n');
  }

  function aTSV(filas) {
    return [COLUMNAS.join('\t')].concat((filas || []).map(function (f) {
      return [f.registro, f.permiso, f.fechaCompra, f.fechaRegistro, f.vendedor, f.permisoVendedor,
        f.solicitado, f.entregado, f.precio, f.estado, f.idEstatus, f.parcial, f.transito ? 1 : 0].join('\t');
    })).join('\n');
  }

  /* ---------- grabador: aprende los endpoints de las acciones ---------- */

  function grabando() {
    try { return !!ET.store.get(CLAVE_GRABAR, false); } catch (e) { return false; }
  }

  function capturar(url, cuerpo, status, respuesta) {
    if (!grabando()) return;
    var u = String(url || '');
    if (u.indexOf('/GasLP/Compras/') === -1) return;
    if (u.indexOf('GetRegistrosCompras') !== -1) return;
    var lista = [];
    try { lista = ET.store.get(CLAVE_CAPTURAS, []) || []; } catch (e) { lista = []; }
    var cuerpoTxt = String(cuerpo == null ? '' : cuerpo).slice(0, 400);
    var nueva = {
      t: ahora(),
      url: u,
      cuerpo: cuerpoTxt,
      status: Number(status) || 0,
      respuesta: String(respuesta == null ? '' : respuesta).replace(/\s+/g, ' ').slice(0, 300)
    };
    lista = lista.filter(function (x) { return !(x.url === nueva.url && x.cuerpo === nueva.cuerpo); });
    lista.unshift(nueva);
    try { ET.store.set(CLAVE_CAPTURAS, lista.slice(0, MAX_CAPTURAS)); } catch (e) {}
    pintarCapturas();
  }

  function leerCuerpo(cuerpo) {
    try {
      if (typeof cuerpo === 'string') return cuerpo;
      if (cuerpo && typeof URLSearchParams === 'function' && cuerpo instanceof URLSearchParams) return cuerpo.toString();
      return '';
    } catch (e) { return ''; }
  }

  function parchearRed() {
    if (W.__etComprasRed) return;
    W.__etComprasRed = true;
    if (typeof W.fetch === 'function') {
      var f = W.fetch;
      W.fetch = function () {
        var args = arguments;
        var p = f.apply(this, args);
        try {
          var u = args[0];
          var url = typeof u === 'string' ? u : (u && u.url) || '';
          if (grabando() && String(url).indexOf('/GasLP/Compras/') !== -1) {
            var cuerpo = args[1] && args[1].body;
            p.then(function (r) {
              r.clone().text().then(function (t) { capturar(url, leerCuerpo(cuerpo), r.status, t); }).catch(function () {});
            }).catch(function () {});
          }
        } catch (e) {}
        return p;
      };
    }
    var X = W.XMLHttpRequest;
    if (X && X.prototype) {
      var open = X.prototype.open, send = X.prototype.send;
      X.prototype.open = function (m, u) { this.__etUrl = u; return open.apply(this, arguments); };
      X.prototype.send = function (cuerpo) {
        var xhr = this;
        if (grabando() && String(xhr.__etUrl || '').indexOf('/GasLP/Compras/') !== -1) {
          xhr.addEventListener('load', function () {
            capturar(xhr.__etUrl, leerCuerpo(cuerpo), xhr.status, xhr.responseText);
          });
        }
        return send.apply(this, arguments);
      };
    }
  }

  /* ---------- panel ---------- */

  var estado = { filas: [], filtro: 'todas', cargando: false, error: '', visto: '' };

  function decir(t, err) {
    var m = document.getElementById('cp-msg');
    if (!m) return;
    m.textContent = t;
    m.style.color = err ? 'var(--ui-danger,#C60C0E)' : 'var(--ui-muted,#706F6F)';
  }

  function pintarResumen() {
    var box = document.getElementById('cp-resumen');
    if (!box) return;
    var g = grupos(estado.filas);
    var partes = g.map(function (x) { return esc(x.estado) + ' ' + x.total; });
    var permiso = estado.filas.length ? estado.filas[0].permiso : '';
    box.textContent = (permiso ? permiso + ' · ' : '') + estado.filas.length + ' registro(s)' +
      (partes.length ? ' — ' + partes.join(' · ') : '') +
      (estado.visto ? ' · ' + estado.visto : '');
  }

  function formatoPermiso(v) {
    var core = ET && ET.core && ET.core.permisos;
    if (core && core.formatoPermiso) return core.formatoPermiso(v);
    return String(v == null ? '' : v).trim().toUpperCase().replace(/\s*\/\s*/g, '/');
  }

  function clavePermiso(v) {
    var core = ET && ET.core && ET.core.permisos;
    if (core && core.clavePermiso) return core.clavePermiso(v);
    return formatoPermiso(v);
  }

  function pintarTabla() {
    var box = document.getElementById('cp-tabla');
    if (!box) return;
    var filas = filtrar(estado.filas, estado.filtro);
    if (!filas.length) {
      box.innerHTML = '<div style="font-size:12px;color:var(--ui-muted,#706F6F)">Sin registros con este filtro.</div>';
      return;
    }
    var grupos = [], porClave = {};
    filas.forEach(function (f) {
      var valor = formatoPermiso(f.permiso);
      var clave = clavePermiso(valor) || 'SIN PERMISO';
      if (!porClave[clave]) {
        porClave[clave] = { permiso: valor || 'Sin permiso', items: [] };
        grupos.push(porClave[clave]);
      }
      porClave[clave].items.push(f);
    });
    var html = '<div class="et-tree" role="tree">';
    grupos.forEach(function (g) {
      html += '<details class="et-tree-node"><summary><span>Permiso ' + esc(g.permiso) + '</span>' +
        '<span class="et-tree-meta">' + g.items.length + ' registro(s)</span></summary><div class="et-tree-body">';
      g.items.forEach(function (f) {
        html += '<form class="et-fields" style="margin-bottom:8px">' +
          '<div class="et-field"><span>Registro</span><div class="et-value">' + esc(f.registro) + '</div></div>' +
          '<div class="et-field"><span>Compra</span><div class="et-value">' + esc(f.fechaCompra) + '</div></div>' +
          '<div class="et-field"><span>Vendedor</span><div class="et-value">' + esc(f.vendedor) + '</div></div>' +
          '<div class="et-field"><span>Solicitado</span><div class="et-value">' + f.solicitado.toFixed(2) + '</div></div>' +
          '<div class="et-field"><span>Entregado</span><div class="et-value">' + f.entregado.toFixed(2) + '</div></div>' +
          '<div class="et-field"><span>Precio</span><div class="et-value">' + f.precio.toFixed(2) + '</div></div>' +
          '<div class="et-field"><span>Estado</span><div class="et-value">' + esc(f.estado) +
          (f.transito ? ' · tránsito' : '') + '</div></div>' +
          '<div class="et-field"><span>Permiso vendedor</span><div class="et-value">' +
          (f.permisoVendedor ? esc(formatoPermiso(f.permisoVendedor)) : '—') + '</div></div>' +
          '</form>';
      });
      html += '</div></details>';
    });
    box.innerHTML = html + '</div>';
  }

  function pintarFiltros() {
    var botones = document.querySelectorAll('#cp-filtros [data-filtro]');
    for (var i = 0; i < botones.length; i++) {
      var on = botones[i].getAttribute('data-filtro') === estado.filtro;
      botones[i].style.background = on ? 'var(--ui-fg,#333)' : 'transparent';
      botones[i].style.color = on ? 'var(--ui-bg,#fff)' : 'var(--ui-fg,#333)';
    }
  }

  function pintarCapturas() {
    var box = document.getElementById('cp-capturas');
    if (!box) return;
    var lista = [];
    try { lista = ET.store.get(CLAVE_CAPTURAS, []) || []; } catch (e) {}
    box.value = lista.map(function (x) {
      return x.t + ' ' + x.status + ' POST ' + x.url + '\n  ' + x.cuerpo +
        (x.respuesta ? '\n  -> ' + x.respuesta : '');
    }).join('\n\n');
  }

  function cargar() {
    if (estado.cargando) return;
    if (!ET.core || !ET.core.http) { decir('Sin acceso HTTP de EasyTrac.', true); return; }
    estado.cargando = true;
    decir('Leyendo registros…', false);
    Promise.resolve().then(function () {
      /* Mismo POST que la página de SIRETRAC: /GasLP/Compras/GetRegistrosCompras con idEstatus=-2. */
      return ET.core.http.datosDe(URL_LISTA);
    }).then(function (datos) {
      estado.filas = normalizar(datos);
      estado.error = '';
      estado.visto = ahora();
      decir(estado.filas.length + ' registro(s) leídos.', false);
      pintarResumen(); pintarTabla(); pintarFiltros();
    }).catch(function (e) {
      estado.error = e && e.message ? e.message : 'error';
      decir('No pude leer los registros: ' + estado.error, true);
    }).then(function () {
      estado.cargando = false;
    });
  }

  function descargar(nombre, texto, tipo) {
    try {
      var blob = new Blob(['\ufeff' + texto], { type: tipo });
      var url = URL.createObjectURL(blob);
      var a = document.createElement('a');
      a.href = url; a.download = nombre;
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(function () { URL.revokeObjectURL(url); }, 4000);
    } catch (e) { decir('No pude descargar el archivo.', true); }
  }

  function copiar(texto) {
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(texto).then(function () { decir('Copiado.', false); },
          function () { decir('No pude copiar; usa Exportar CSV.', true); });
        return;
      }
    } catch (e) {}
    decir('No pude copiar; usa Exportar CSV.', true);
  }

  function montar() {
    var panel = ET.ui.tab('compras', 'Compras: estado', 63, 820);
    if (document.getElementById('cp-cargar')) return;
    panel.innerHTML =
      '<div style="display:flex;gap:6px;align-items:center;margin:0 0 6px">' +
      '<button id="cp-cargar" type="button" style="border:0;background:var(--ui-fg,#333);color:var(--ui-bg,#fff);padding:6px 12px;font:inherit;cursor:pointer">Actualizar</button>' +
      '<button id="cp-csv" type="button" style="border:1px solid var(--ui-border-input,#ccc);background:none;color:inherit;padding:6px 10px;font:inherit;cursor:pointer">Exportar CSV</button>' +
      '<button id="cp-tsv" type="button" style="border:1px solid var(--ui-border-input,#ccc);background:none;color:inherit;padding:6px 10px;font:inherit;cursor:pointer">Copiar para Excel</button>' +
      '<label style="margin-left:auto;font-size:12px;display:flex;gap:4px;align-items:center"><input id="cp-grabar" type="checkbox"> Grabar acciones</label>' +
      '</div>' +
      '<div id="cp-resumen" style="font-size:12px;color:var(--ui-muted,#706F6F);padding:0 0 6px"></div>' +
      '<div id="cp-filtros" style="display:flex;gap:4px;margin:0 0 6px">' +
      ['todas|Todas', 'aceptadas|Aceptadas', 'transito|En tránsito', 'solicitadas|Solicitadas'].map(function (p) {
        var v = p.split('|');
        return '<button type="button" data-filtro="' + v[0] + '" style="border:1px solid var(--ui-border-input,#ccc);background:none;color:inherit;padding:4px 8px;font:inherit;font-size:12px;cursor:pointer">' + v[1] + '</button>';
      }).join('') +
      '</div>' +
      '<div id="cp-tabla" style="max-height:52vh;overflow:auto"></div>' +
      '<div id="cp-msg" style="font-size:12px;color:var(--ui-muted,#706F6F);padding:4px 0"></div>' +
      '<details style="margin-top:8px"><summary style="cursor:pointer;font-size:12px">Peticiones capturadas</summary>' +
      '<textarea id="cp-capturas" readonly style="width:100%;height:140px;font:11px/1.4 monospace;margin-top:4px"></textarea></details>';

    document.getElementById('cp-cargar').addEventListener('click', cargar);
    document.getElementById('cp-csv').addEventListener('click', function () {
      var filas = filtrar(estado.filas, estado.filtro);
      if (!filas.length) { decir('Nada que exportar.', true); return; }
      descargar(ARCHIVO, aCSV(filas), 'text/csv;charset=utf-8');
      decir(filas.length + ' fila(s) exportadas a ' + ARCHIVO + '.', false);
    });
    document.getElementById('cp-tsv').addEventListener('click', function () {
      var filas = filtrar(estado.filas, estado.filtro);
      if (!filas.length) { decir('Nada que copiar.', true); return; }
      copiar(aTSV(filas));
    });
    var chk = document.getElementById('cp-grabar');
    chk.checked = grabando();
    chk.addEventListener('change', function () {
      try { ET.store.set(CLAVE_GRABAR, !!chk.checked); } catch (e) {}
      decir(chk.checked ? 'Grabando: haz la acción una vez en la página.' : 'Grabador apagado.', false);
    });
    document.getElementById('cp-filtros').addEventListener('click', function (e) {
      var b = e.target && e.target.closest ? e.target.closest('[data-filtro]') : null;
      if (!b) return;
      estado.filtro = b.getAttribute('data-filtro');
      pintarTabla(); pintarFiltros();
    });
    pintarResumen(); pintarTabla(); pintarFiltros(); pintarCapturas();
    cargar();
  }

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = {
      normalizar: normalizar, filtrar: filtrar, grupos: grupos,
      aCSV: aCSV, aTSV: aTSV, csvCell: csvCell, esTransito: esTransito,
      permisoDe: permisoDe, num: num
    };
  }

  if (typeof document !== 'undefined') {
    var iniciar = function () {
      if (!/\/GasLP\/Compras\//i.test(location.href)) return;
      parchearRed();
      montar();
    };
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', iniciar);
    else iniciar();
  }
})();

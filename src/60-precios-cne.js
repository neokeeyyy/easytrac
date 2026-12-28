/* EasyTrac PRECIOS CNE
   Llena los precios nuevos de Agregar Precios con la tabla máxima vigente de la CNE. */
(function () {
  'use strict';
  var ET = globalThis.EasyTrac;

  var ART = 'https://www.gob.mx/cne/articulos/precios-maximos-de-gas-lp-399035';
  var WORKER = 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js';
  var MES = { enero: 1, febrero: 2, marzo: 3, abril: 4, mayo: 5, junio: 6, julio: 7, agosto: 8, septiembre: 9, setiembre: 9, octubre: 10, noviembre: 11, diciembre: 12 };
  var LISTAS = [
    { lista: 'listaPreciosVigentesAutoTanque', tabla: 'idtblPreciosNuevosAutotanque', modo: 'litro', fecha: 'idFechaPrecioNuevoAll', hora: 'idHorasMinutosNuevoAll' },
    { lista: 'listaPreciosXaplicarAutoTanque', tabla: 'idtblPreciosXaplicarAutoTanque', modo: 'litro', fecha: 'idFechaPrecioNuevoAll', hora: 'idHorasMinutosNuevoAll' },
    { lista: 'listaPreciosVigentesRecipiente', tabla: 'idtblPreciosNuevosRecipiente', modo: 'kg', fecha: 'idFechaPrecioNuevoAllRecipiente', hora: 'idHorasMinutosNuevoAllRecipiente' },
    { lista: 'listaPreciosXaplicarRecipiente', tabla: 'idtblPreciosXaplicarRecipiente', modo: 'kg', fecha: 'idFechaPrecioNuevoAllRecipiente', hora: 'idHorasMinutosNuevoAllRecipiente' }
  ];

  var ES_UBICACIONES = 'precios.es_ubicaciones';
  var ES_UBICACIONES_DEFECTO = [
    { permiso: '16140', estado: 'Jalisco', municipio: 'Ojuelos de Jalisco' },
    { permiso: '16385', estado: 'San Luis Potosí', municipio: 'Villa de Arriaga' },
    { permiso: '16723', estado: 'Guanajuato', municipio: 'San Felipe' },
    { permiso: '17331', estado: 'San Luis Potosí', municipio: 'Villa de Arriaga' },
    { permiso: '17563', estado: 'Jalisco', municipio: 'Ojuelos de Jalisco' },
    { permiso: '17590', estado: 'Jalisco', municipio: 'Ojuelos de Jalisco' },
    { permiso: '17718', estado: 'Jalisco', municipio: 'Ojuelos de Jalisco' },
    { permiso: '20517', estado: 'Guanajuato', municipio: 'San Felipe' }
  ];

  // ---------- funciones puras (probadas en test/precios-cne.test.js) ----------

  function norm(s) {
    return String(s == null ? '' : s).normalize('NFD').replace(/[\u0300-\u036f]/g, '')
      .toUpperCase().replace(/\s+/g, ' ').trim();
  }

  function estadoKey(s) {
    var x = norm(s).replace(/^ESTADO DE /, '');
    x = x.replace(/ DE ZARAGOZA$/, '').replace(/ DE OCAMPO$/, '')
      .replace(/ DE IGNACIO DE LA LLAVE$/, '').replace(/ DE LA LLAVE$/, '');
    if (x === 'DISTRITO FEDERAL') x = 'CIUDAD DE MEXICO';
    return x;
  }

  function muniKey(s) {
    return norm(s).replace(/\s*\([^)]*\)\s*$/, '');
  }

  function clave(estado, muni) {
    return estadoKey(estado) + '|' + muniKey(muni);
  }

  function num(s) {
    var n = parseFloat(String(s).replace(/[^0-9.,-]/g, '').replace(/,/g, ''));
    return isNaN(n) ? null : n;
  }

  var COLS = [
    { k: 'region', min: -1e9, max: 100 },
    { k: 'estado', min: 100, max: 250 },
    { k: 'municipio', min: 250, max: 400 },
    { k: 'kg', min: 400, max: 490 },
    { k: 'litro', min: 490, max: 1e9 }
  ];

  // Las filas del PDF están separadas ~15 pt y el precio está 0.4 pt arriba:
  // agrupar por banda de 3 pt y luego repartir cada texto por su columna x.
  function parseCneItems(items) {
    var bandas = new Map();
    for (var i = 0; i < (items || []).length; i++) {
      var it = items[i];
      var s = String(it.str || '').replace(/\s+/g, ' ').trim();
      var tr = it.transform;
      if (!s || !tr) continue;
      var band = Math.round(tr[5] / 3);
      if (!bandas.has(band)) bandas.set(band, []);
      bandas.get(band).push({ s: s, x: tr[4] });
    }
    var filas = [];
    bandas.forEach(function (arr) {
      var c = { region: '', estado: '', municipio: '', kg: '', litro: '' };
      arr.sort(function (a, b) { return a.x - b.x; });
      for (var j = 0; j < arr.length; j++) {
        var col = null;
        for (var k = 0; k < COLS.length; k++) {
          if (arr[j].x >= COLS[k].min && arr[j].x < COLS[k].max) { col = COLS[k]; break; }
        }
        if (col) c[col.k] += (c[col.k] ? ' ' : '') + arr[j].s;
      }
      var region = parseInt(c.region, 10);
      var kg = num(c.kg), litro = num(c.litro);
      if (!region || !c.estado || !c.municipio || kg == null || litro == null) return;
      filas.push({ region: region, estado: c.estado.trim(), municipio: c.municipio.trim(), kg: kg, litro: litro });
    });
    return filas;
  }

  function mapaCne(filas) {
    var m = new Map();
    for (var i = 0; i < (filas || []).length; i++) {
      var f = filas[i];
      m.set(clave(f.estado, f.municipio), f);
    }
    return m;
  }

  function precioDe(m, estado, muni) {
    return m.get(clave(estado, muni))
      || m.get(clave(estado, String(muni).replace(/\s*\([^)]*\).*$/, '')))
      || null;
  }

  function campoNorm(k) {
    return norm(k).replace(/[^A-Z0-9]/g, '');
  }

  function esCampoEstado(k) {
    var x = campoNorm(k);
    return /(ESTADO|ENTIDAD)/.test(x);
  }

  function esCampoMunicipio(k) {
    var x = campoNorm(k);
    return /(MUNICIPIO|MUNICIPALIDAD|DELEGACION|ALCALDIA)/.test(x);
  }

  function unicos(arr) {
    var vistos = new Set(), out = [];
    for (var i = 0; i < arr.length; i++) {
      var k = norm(arr[i]);
      if (!k || vistos.has(k)) continue;
      vistos.add(k);
      out.push(String(arr[i]).trim());
    }
    return out;
  }

  // Busca un par estado/municipio del PDF entre los valores capturados.
  function ubicarEnMapa(mapa, estados, municipios) {
    var est = unicos(estados), muni = unicos(municipios);
    var hallados = [];
    for (var i = 0; i < est.length; i++) {
      for (var j = 0; j < muni.length; j++) {
        var p = precioDe(mapa, est[i], muni[j]);
        if (!p) continue;
        var k = clave(p.estado, p.municipio);
        if (hallados.indexOf(k) < 0) hallados.push(k);
      }
    }
    if (hallados.length !== 1) return null;
    var v = mapa.get(hallados[0]);
    return { estado: v.estado, municipio: v.municipio };
  }

  function ubicacionesEs() {
    var v;
    try {
      if (ET && ET.config && ET.config.valor) v = ET.config.valor(ES_UBICACIONES, ES_UBICACIONES_DEFECTO);
      else if (ET && ET.store) v = ET.store.get(ES_UBICACIONES, ES_UBICACIONES_DEFECTO);
    } catch (e) {}
    return Array.isArray(v) ? v : ES_UBICACIONES_DEFECTO;
  }

  // Acepta el número del permiso (16140) o el código completo (LP/16140/EXP/ES/2016).
  function coincidePermiso(valor, p) {
    var k = norm(valor).replace(/^\/+|\/+$/g, '');
    if (!k || !p) return false;
    var vals = [];
    if (typeof p === 'object') {
      if (p.id != null) vals.push(String(p.id));
      if (p.nombre) vals.push(String(p.nombre));
    } else vals.push(String(p));
    for (var i = 0; i < vals.length; i++) {
      var v = norm(vals[i]);
      if (!v) continue;
      if (v === k || v.split('/').indexOf(k) >= 0) return true;
    }
    return false;
  }

  // Del nombre configurado (p. ej. "San Felipe Guanajuato") al municipio exacto del PDF.
  function resolverUbicacion(mapa, estado, municipio) {
    var p = precioDe(mapa, estado, municipio);
    if (p) return { estado: p.estado, municipio: p.municipio };
    var ek = estadoKey(estado), mk = muniKey(municipio);
    if (!ek || !mk) return null;
    var hallados = [];
    mapa.forEach(function (v) {
      if (estadoKey(v.estado) !== ek) return;
      var k = muniKey(v.municipio);
      if (k !== mk && mk.indexOf(k + ' ') !== 0 && k.indexOf(mk + ' ') !== 0) return;
      var ck = clave(v.estado, v.municipio);
      if (hallados.indexOf(ck) < 0) hallados.push(ck);
    });
    if (hallados.length !== 1) return null;
    var f = mapa.get(hallados[0]);
    return { estado: f.estado, municipio: f.municipio };
  }

  function ubicacionDePermiso(p, mapa, lista) {
    var filas = Array.isArray(lista) ? lista : ubicacionesEs();
    for (var i = 0; i < filas.length; i++) {
      var f = filas[i];
      if (!f || !coincidePermiso(f.permiso, p)) continue;
      var u = resolverUbicacion(mapa, f.estado, f.municipio);
      if (u) return u;
      throw new Error('Precio CNE no encontrado para ' + (f.municipio || '') + ', ' + (f.estado || '') +
        ' (permiso ' + f.permiso + ')');
    }
    return null;
  }

  function ubicacionEnJson(j, mapa) {
    var estados = [], municipios = [], vistos = new Set();
    function recorrer(v, ctx) {
      if (v == null) return;
      if (typeof v === 'string') {
        if (ctx === 'estado') estados.push(v);
        else if (ctx === 'municipio') municipios.push(v);
        return;
      }
      if (typeof v !== 'object' || vistos.has(v)) return;
      vistos.add(v);
      if (Array.isArray(v)) { v.forEach(function (x) { recorrer(x, ctx); }); return; }
      Object.keys(v).forEach(function (k) {
        var c = esCampoEstado(k) ? 'estado' : (esCampoMunicipio(k) ? 'municipio' : ctx);
        recorrer(v[k], c);
      });
    }
    recorrer(j, '');
    return ubicarEnMapa(mapa, estados, municipios);
  }

  function ubicacionEnDoc(doc, mapa) {
    var estados = [], municipios = [];
    var campos = doc.querySelectorAll('input, select, textarea');
    for (var i = 0; i < campos.length; i++) {
      var el = campos[i];
      var ce = esCampoEstado(el.id || '') || esCampoEstado(el.name || '');
      var cm = esCampoMunicipio(el.id || '') || esCampoMunicipio(el.name || '');
      if (!ce && !cm) continue;
      var val = el.value;
      if (el.tagName === 'SELECT' && el.selectedIndex >= 0 && el.options[el.selectedIndex]) {
        val = el.options[el.selectedIndex].textContent || val;
      }
      if (!val) continue;
      (cm ? municipios : estados).push(val);
    }
    var nodos = doc.querySelectorAll('[id], [name]');
    for (var n = 0; n < nodos.length; n++) {
      var el2 = nodos[n];
      if (/^(INPUT|SELECT|TEXTAREA)$/.test(el2.tagName)) continue;
      var ne = esCampoEstado(el2.id || '') || esCampoEstado(el2.name || '');
      var nm = esCampoMunicipio(el2.id || '') || esCampoMunicipio(el2.name || '');
      if (!ne && !nm) continue;
      var t2 = String(el2.textContent || '').replace(/\s+/g, ' ').trim();
      if (!t2 || t2.length > 80) continue;
      (nm ? municipios : estados).push(t2.replace(/^(ESTADO|ENTIDAD FEDERATIVA|MUNICIPIO)\s*:?\s*/i, ''));
    }
    var ubi = ubicarEnMapa(mapa, estados, municipios);
    if (ubi) return ubi;
    var etiquetas = doc.querySelectorAll('label, th, dt');
    for (var l = 0; l < etiquetas.length; l++) {
      var et = norm(etiquetas[l].textContent);
      var ce2 = /^(ESTADO|ENTIDAD)/.test(et);
      var cm2 = /^MUNICIPIO/.test(et);
      if (!ce2 && !cm2) continue;
      var control = etiquetas[l].htmlFor ? doc.getElementById(etiquetas[l].htmlFor) : etiquetas[l].querySelector('input, select, textarea');
      var v2 = '';
      if (control) {
        v2 = control.value;
        if (control.tagName === 'SELECT' && control.selectedIndex >= 0 && control.options[control.selectedIndex]) {
          v2 = control.options[control.selectedIndex].textContent || v2;
        }
      } else {
        var sig = etiquetas[l].nextElementSibling;
        v2 = String(sig ? sig.textContent : etiquetas[l].textContent).replace(/\s+/g, ' ').trim();
        if (sig) v2 = v2.replace(/^(ESTADO|ENTIDAD FEDERATIVA|MUNICIPIO)\s*:?\s*/i, '');
      }
      if (v2 && v2.length <= 80) (cm2 ? municipios : estados).push(v2);
    }
    return ubicarEnMapa(mapa, estados, municipios);
  }

  function fechaPdf(href, texto) {
    // Los archivos de la CNE traen la fecha con guiones bajos: DEL_22_AL_28...
    var s = norm(href + ' ' + (texto || '')).replace(/_/g, ' ');
    var m = /DEL (\d{1,2}) AL (\d{1,2}) DE ([A-Z]+) DE (\d{4})/.exec(s)
      || /(\d{1,2}) AL (\d{1,2}) DE ([A-Z]+) DE (\d{4})/.exec(s);
    if (!m) return null;
    var mes = MES[m[3].toLowerCase()];
    if (!mes) return null;
    return new Date(+m[4], mes - 1, +m[1]);
  }

  // ---------- fechas ----------

  function dos(n) { return String(n).padStart(2, '0'); }
  function fechaLocal(d) { return d.getFullYear() + '-' + dos(d.getMonth() + 1) + '-' + dos(d.getDate()); }
  function horaLocal(d) { return dos(d.getHours()) + ':' + dos(d.getMinutes()); }
  function fechaTxt(d) { return dos(d.getDate()) + '/' + dos(d.getMonth() + 1) + '/' + d.getFullYear(); }
  var MINUTO_MINIMO = 60; // la pantalla exige al menos 60 min de diferencia
var MARGEN_MIN = 10;    // margen de seguridad: 1 h 10 min en total
function porDefecto() { var d = new Date(Date.now() + (MINUTO_MINIMO + MARGEN_MIN) * 60e3); d.setSeconds(0, 0); return d; }

  // ---------- red ----------

  function pedir(url, tipo) {
    if (typeof GM_xmlhttpRequest === 'function') {
      return new Promise(function (res, rej) {
        GM_xmlhttpRequest({
          method: 'GET', url: url, timeout: 90000, responseType: tipo,
          onload: function (r) {
            if (r.status < 200 || r.status >= 300) return rej(new Error('HTTP ' + r.status));
            res(typeof r.response === 'string' || tipo === 'arraybuffer' ? r.response : r.responseText);
          },
          onerror: function (r) { rej(new Error((r && r.error) || 'Error de red')); },
          ontimeout: function () { rej(new Error('Tiempo agotado')); }
        });
      });
    }
    if (typeof GM !== 'undefined' && GM && GM.xmlHttpRequest) {
      return GM.xmlHttpRequest({ method: 'GET', url: url, timeout: 90000, responseType: tipo }).then(function (r) {
        if (r.status < 200 || r.status >= 300) throw new Error('HTTP ' + r.status);
        return r.response != null ? r.response : r.responseText;
      });
    }
    return fetch(url).then(function (r) {
      if (!r.ok) throw new Error('HTTP ' + r.status);
      return tipo === 'arraybuffer' ? r.arrayBuffer() : r.text();
    });
  }

  function csrf() {
    var i = document.querySelector('input[name="__RequestVerificationToken"]');
    return i && i.value ? i.value : '';
  }

  async function postJson(url, body) {
    var headers = { 'Content-Type': 'application/x-www-form-urlencoded' };
    var t = csrf();
    if (t) headers.RequestVerificationToken = t;
    var r = await fetch(url, {
      method: 'POST',
      headers: headers,
      body: body,
      credentials: 'include'
    });
    if (!r.ok) throw new Error('HTTP ' + r.status);
    var j = await r.json();
    if (!j || !j.success) throw new Error((j && (j.mensaje || j.message)) || 'La respuesta no trae success');
    return j;
  }

  function listasPrecios(fecha) {
    return postJson('/GasLP/Precios/GetListaPreciosXpermiso', 'fecha=' + encodeURIComponent(fecha));
  }

  function listasPreciosEs(fecha) {
    return postJson('/GasLP/Precios/GetListaPreciosEstacionServicioXpermiso', 'fecha=' + encodeURIComponent(fecha));
  }

  async function urlPdf() {
    var html = await pedir(ART, 'text');
    var doc = new DOMParser().parseFromString(String(html), 'text/html');
    var vistos = new Set();
    var links = [];
    var as = doc.querySelectorAll('a[href*="/cms/uploads/attachment/file/"]');
    for (var i = 0; i < as.length; i++) {
      var href = new URL(as[i].getAttribute('href'), 'https://www.gob.mx').href;
      if (vistos.has(href)) continue;
      vistos.add(href);
      if (!/\.pdf($|\?)/i.test(href) || !/precios.*maximos.*vigentes/i.test(norm(href))) continue;
      links.push({ href: href, fecha: fechaPdf(href, as[i].textContent) });
    }
    if (!links.length) throw new Error('No encontré el PDF de precios vigentes en la CNE');
    links.sort(function (a, b) { return (b.fecha ? b.fecha.getTime() : 0) - (a.fecha ? a.fecha.getTime() : 0); });
    return links[0];
  }

  async function filasPdf(url) {
    var pdfjs = window.pdfjsLib || (typeof pdfjsLib !== 'undefined' ? pdfjsLib : null);
    if (!pdfjs) throw new Error('pdf.js no cargó; revisa el @require');
    if (!pdfjs.GlobalWorkerOptions.workerSrc) pdfjs.GlobalWorkerOptions.workerSrc = WORKER;
    /* pdf.js no puede leer la URL directa (CORS): bajamos los bytes con GM_xmlhttpRequest. */
    var data = await pedir(url, 'arraybuffer');
    var pdf = await pdfjs.getDocument({ data: data }).promise;
    var filas = [];
    for (var p = 1; p <= pdf.numPages; p++) {
      var page = await pdf.getPage(p);
      var tc = await page.getTextContent();
      filas.push.apply(filas, parseCneItems(tc.items));
    }
    return filas;
  }

  // ---------- tabla de SIRETRAC ----------

  function indices(tabla) {
    var trs = tabla.querySelectorAll('thead tr');
    var ths = Array.prototype.map.call((trs.length ? trs[trs.length - 1].children : []), function (x) { return norm(x.textContent); });
    function buscar(re) {
      for (var i = 0; i < ths.length; i++) if (re.test(ths[i])) return i;
      return -1;
    }
    return { estado: buscar(/^(ESTADO|ENTIDAD)/), muni: buscar(/MUNICIPIO/), loc: buscar(/LOCALIDAD/) };
  }

  function textoDe(td) {
    if (!td) return '';
    var inp = td.querySelector('input, select');
    return (inp ? inp.value : td.textContent).replace(/\s+/g, ' ').trim();
  }

  function texto(tr, i) { return textoDe(tr.children[i]); }

  function setVal(inp, v) {
    // Vacía primero: algunos campos con máscara conservan el texto anterior.
    inp.value = '';
    inp.dispatchEvent(new Event('input', { bubbles: true }));
    inp.value = v;
    inp.dispatchEvent(new Event('input', { bubbles: true }));
    inp.dispatchEvent(new Event('change', { bubbles: true }));
    inp.dispatchEvent(new Event('blur', { bubbles: true }));
  }

  // Llena las filas visibles de una tabla. No depende del listado del permiso:
  // si la tabla está en pantalla, sus datos ya vienen del servidor.
  function llenarTabla(tabla, idx, mapa, modo, fTxt, hTxt, respetar) {
    var cuenta = { ok: 0, sin: 0, sinCampo: 0, faltan: new Set() };
    var trs = tabla.querySelectorAll('tbody tr');
    for (var i = 0; i < trs.length; i++) {
      var tr = trs[i];
      // Clases fijas de SIRETRAC; los índices del thead quedan como respaldo.
      var estado = textoDe(tr.querySelector('td.id-bodega')) || texto(tr, idx.estado);
      var muni = textoDe(tr.querySelector('td.capacidad-recipiente')) || texto(tr, idx.muni);
      if (!estado || !muni) continue;
      var p = precioDe(mapa, estado, muni);
      if (!p) { cuenta.sin++; cuenta.faltan.add(estado + ' / ' + muni); continue; }
      var inp = tr.querySelector('input[name^="PrecioNuevo"]:not([type="hidden"]), input[id^="PrecioNuevo-"]:not([type="hidden"]), input[id*="PrecioNuevo"]:not([type="hidden"])');
      if (!inp) { cuenta.sinCampo++; continue; }
      // El servidor prefija el precio vigente: eso no es un capturado manual.
      var vigente = num(textoDe(tr.querySelector('td.cantidad-vendida')));
      if (respetar && num(inp.value) > 0 && num(inp.value) !== vigente) continue;
      setVal(inp, (modo === 'kg' ? p.kg : p.litro).toFixed(2));
      var f = tr.querySelector('input[id^="FechaNueva-"], input[name^="FechaNueva"]');
      var h = tr.querySelector('input[id^="HoraNueva-"], input[name^="HoraNueva"]');
      if (f) setVal(f, fTxt);
      if (h) setVal(h, hTxt);
      cuenta.ok++;
    }
    return cuenta;
  }

  function fechaUS(txt) {
    var w = (typeof unsafeWindow !== 'undefined') ? unsafeWindow : (typeof window !== 'undefined' ? window : null);
    if (w && typeof w.GetFechaFormatUS === 'function') { try { return w.GetFechaFormatUS(txt); } catch (e) {} }
    var p = String(txt).split('/');
    return p.length === 3 ? p[2] + '-' + p[1] + '-' + p[0] : txt;
  }

  function fechaHoraServidor(d) {
    var w = (typeof unsafeWindow !== 'undefined') ? unsafeWindow : (typeof window !== 'undefined' ? window : null);
    if (w && typeof w.GetFechaHoraBrowser === 'function') { try { return w.GetFechaHoraBrowser(1); } catch (e) {} }
    return fechaLocal(d) + ' ' + horaLocal(d) + ':' + dos(d.getSeconds());
  }

  function formatoFecha(d) {
    return {
      aplicaTxt: fechaTxt(d),
      aplicaUS: fechaUS(fechaTxt(d)),
      hora: horaLocal(d),
      registro: fechaHoraServidor(d)
    };
  }

  function mismoPrecio(a, b) {
    var x = num(a), y = num(b);
    return x != null && y != null && Math.abs(x - y) < 0.005;
  }

  function mismaUbi(a, b) {
    if (a.idEstado && b.idEstado && String(a.idEstado) !== '0' && String(b.idEstado) !== '0') {
      return String(a.idEstado) === String(b.idEstado) && String(a.idMunicipio) === String(b.idMunicipio) &&
        String(a.idLocalidad) === String(b.idLocalidad);
    }
    return norm(a.estado) === norm(b.estado) && norm(a.municipio) === norm(b.municipio) &&
      norm(a.localidad) === norm(b.localidad);
  }

  function cadenaPendiente(x, modo) {
    var s = '|Entidad Federativa=' + x.estado + '|Municipio=' + x.municipio + '|Localidad=' + x.localidad;
    if (modo === 'kg') s += '|Precio vigente por Kg=' + x.precio + '|Capacidad Kg=' + x.capacidadKg;
    else s += '|Precio vigente por litro=' + x.precio;
    return s + '|Precio Nuevo=' + x.precioNuevo + '|Fecha nuevo precio=' + x.fechaNuevoPrecio + ' ' + x.horaNuevoPrecio;
  }

  function nuevaCuenta() {
    return { sinPrecio: 0, sinUbicacion: 0, yaPendiente: 0, igual: 0, reemplazar: 0 };
  }

  function fila(municipio, actual, nuevo, fecha, modo, situacion) {
    return { municipio: municipio, actual: actual, nuevo: nuevo, fecha: fecha, modo: modo, situacion: situacion };
  }

  // Arma los items de guardado de un permiso a partir de las listas vigentes.
  // Los precios por aplicar se comparan: si ya coinciden se conservan; si difieren se borran y se programan de nuevo.
  function planPermiso(j, permiso, fmt, mapa) {
    var items = [], filas = [], faltan = [], cadena = '';
    var borrar = [], cadenaBorrar = '';
    var cuenta = nuevaCuenta();
    var fechaBase = fmt.aplicaTxt + ' ' + fmt.hora;
    var listas = [
      { nombre: 'listaPreciosVigentesAutoTanque', pend: 'listaPreciosXaplicarAutoTanque', modo: 'litro' },
      { nombre: 'listaPreciosVigentesRecipiente', pend: 'listaPreciosXaplicarRecipiente', modo: 'kg' }
    ];
    for (var li = 0; li < listas.length; li++) {
      var L = listas[li];
      var lista = Array.isArray(j[L.nombre]) ? j[L.nombre] : [];
      var pendientes = Array.isArray(j[L.pend]) ? j[L.pend] : [];
      for (var ri = 0; ri < lista.length; ri++) {
        var row = lista[ri];
        if (!row.estado || !row.municipio) { cuenta.sinUbicacion++; continue; }
        var p = precioDe(mapa, row.estado, row.municipio);
        var nuevo = p ? (L.modo === 'kg' ? p.kg : p.litro) : null;
        if (nuevo == null || isNaN(nuevo)) {
          cuenta.sinPrecio++; faltan.push(row.estado + ' / ' + row.municipio);
          filas.push(fila(row.municipio, row.precio, null, '', L.modo, 'sin precio'));
          continue;
        }
        var txtNuevo = Number(nuevo).toFixed(2);
        var conserva = false, borro = false, pendIgual = null;
        for (var pi = 0; pi < pendientes.length; pi++) {
          var pend = pendientes[pi];
          if (!mismaUbi(pend, row)) continue;
          if (mismoPrecio(pend.precioNuevo, nuevo)) {
            conserva = true;
            if (!pendIgual) pendIgual = pend;
            continue;
          }
          borrar.push({ idPrecio: pend.idPrecio });
          cadenaBorrar += cadenaPendiente(pend, L.modo);
          borro = true;
        }
        if (borro) cuenta.reemplazar++;
        var lugar = row.municipio + (L.modo === 'kg' ? ' · recipiente' : '');
        if (conserva) {
          filas.push(fila(lugar, row.precio, txtNuevo,
            pendIgual ? pendIgual.fechaNuevoPrecio + ' ' + pendIgual.horaNuevoPrecio : fechaBase, L.modo, 'programado'));
          cuenta.yaPendiente++;
          continue;
        }
        var actual = num(row.precio);
        if (actual != null && Math.abs(actual - nuevo) < 0.005) {
          filas.push(fila(lugar, row.precio, txtNuevo, '', L.modo, borro ? 'reemplaza' : 'igual'));
          cuenta.igual++;
          continue;
        }
        if (num(row.precioNuevo) > 0 && !borro) {
          filas.push(fila(lugar, row.precio, row.precioNuevo || txtNuevo,
            (row.fechaNuevoPrecio || '') + ' ' + (row.horaNuevoPrecio || ''), L.modo, 'programado'));
          cuenta.yaPendiente++;
          continue;
        }
        var item = {
          idPrecio: row.idPrecio,
          idPermiso: row.idPermiso ? row.idPermiso : permiso.id,
          idEstatus: 2,
          idEstado: row.idEstado,
          idMunicipio: row.idMunicipio,
          idLocalidad: row.idLocalidad,
          fechaRegistro: fmt.registro,
          autotanque: L.modo === 'litro',
          recipiente: L.modo === 'kg',
          fechaNuevoPrecio: fmt.aplicaUS,
          horaNuevoPrecio: fmt.hora,
          precioNuevo: txtNuevo
        };
        if (L.modo === 'kg') item.capacidadKg = row.capacidadKg;
        items.push(item);
        filas.push(fila(lugar, row.precio, txtNuevo, fechaBase, L.modo, borro ? 'reemplaza' : 'nuevo'));
        if (L.modo === 'kg') {
          cadena += '|Entidad Federativa=' + row.estado + '|Municipio=' + row.municipio + '|Localidad=' + row.localidad +
            '|Precio vigente por Kg=' + row.precio + '|Capacidad Kg=' + row.capacidadKg +
            '|Precio Nuevo=' + txtNuevo + '|Fecha nuevo precio=' + fmt.aplicaTxt + ' ' + fmt.hora;
        } else {
          cadena += '|Entidad Federativa=' + row.estado + '|Municipio=' + row.municipio + '|Localidad=' + row.localidad +
            '|Precio vigente por litro=' + row.precio +
            '|Precio Nuevo=' + txtNuevo + '|Fecha nuevo precio=' + fmt.aplicaTxt + ' ' + fmt.hora;
        }
      }
    }
    return { items: items, filas: filas, cadena: cadena, borrar: borrar, cadenaBorrar: cadenaBorrar, faltan: faltan, cuenta: cuenta };
  }

  // Estaciones de servicio: un solo precio por vehículo (y otro por recipiente si aplica).
  function planEs(j, permiso, fmt, precios) {
    var items = [], filas = [], borrar = [], cadena = '', cadenaBorrar = '';
    var cuenta = nuevaCuenta();
    var fechaBase = fmt.aplicaTxt + ' ' + fmt.hora;
    precios = precios || {};
    var tipos = [
      { etq: 'Vehiculo', vig: 'registroPrecioVigenteVehiculo', pend: 'listaPreciosXaplicarVehiculo', vehiculo: true, recipiente: false, precio: precios.vehiculo },
      { etq: 'Recipiente', vig: 'registroPrecioVigenteRecipiente', pend: 'listaPreciosXaplicarRecipiente', vehiculo: false, recipiente: true, precio: precios.recipiente }
    ];
    for (var ti = 0; ti < tipos.length; ti++) {
      var T = tipos[ti];
      var vig = j[T.vig];
      if (!vig || !vig.idPrecio) continue;
      var modo = T.vehiculo ? 'litro' : 'kg';
      var pendientes = Array.isArray(j[T.pend]) ? j[T.pend] : [];
      /* SIRETRAC devuelve un recipiente con precio 0 cuando la estación solo maneja litro. */
      if (T.recipiente && !(num(vig.precio) > 0) && !(num(vig.precioNuevo) > 0) && !pendientes.length) continue;
      if (T.precio == null || isNaN(T.precio)) {
        cuenta.sinPrecio++;
        filas.push(fila(T.etq, vig.precio, null, '', modo, 'sin precio'));
        continue;
      }
      var txtNuevo = Number(T.precio).toFixed(2);
      var conserva = false, borro = false, pendIgual = null;
      for (var pi = 0; pi < pendientes.length; pi++) {
        var pend = pendientes[pi];
        if (mismoPrecio(pend.precioNuevo, T.precio)) {
          conserva = true;
          if (!pendIgual) pendIgual = pend;
          continue;
        }
        borrar.push({ idPrecio: pend.idPrecio });
        cadenaBorrar += '|' + T.etq + '|Precio nuevo=' + pend.precioNuevo +
          '|Fecha y hora de aplicación:' + pend.fechaNuevoPrecio + ' ' + pend.horaNuevoPrecio;
        borro = true;
      }
      if (borro) cuenta.reemplazar++;
      var etq = T.vehiculo ? 'Vehículo' : 'Recipiente';
      if (conserva) {
        filas.push(fila(etq, vig.precio, txtNuevo,
          pendIgual ? pendIgual.fechaNuevoPrecio + ' ' + pendIgual.horaNuevoPrecio : fechaBase, modo, 'programado'));
        cuenta.yaPendiente++;
        continue;
      }
      var actual = num(vig.precio);
      if (actual != null && Math.abs(actual - T.precio) < 0.005) {
        filas.push(fila(etq, vig.precio, txtNuevo, '', modo, borro ? 'reemplaza' : 'igual'));
        cuenta.igual++;
        continue;
      }
      if (num(vig.precioNuevo) > 0 && !borro) {
        filas.push(fila(etq, vig.precio, vig.precioNuevo || txtNuevo,
          (vig.fechaNuevoPrecio || '') + ' ' + (vig.horaNuevoPrecio || ''), modo, 'programado'));
        cuenta.yaPendiente++;
        continue;
      }
      items.push({
        idPrecio: vig.idPrecio,
        idEstatus: 2,
        fechaRegistro: fmt.registro,
        vehiculo: T.vehiculo,
        recipiente: T.recipiente,
        fechaNuevoPrecio: fmt.aplicaUS,
        horaNuevoPrecio: fmt.hora,
        precioNuevo: txtNuevo
      });
      filas.push(fila(etq, vig.precio, txtNuevo, fechaBase, modo, borro ? 'reemplaza' : 'nuevo'));
      cadena += '|' + T.etq + '|Precio Vigente=' + vig.precio + '|Precio nuevo=' + txtNuevo +
        '|Fecha de aplicación=' + fmt.aplicaTxt + '|Hora de Aplicación=' + fmt.hora;
    }
    return { items: items, filas: filas, cadena: cadena, borrar: borrar, cadenaBorrar: cadenaBorrar, faltan: [], cuenta: cuenta };
  }

  // ---------- interfaz ----------

  var cargando = false;

  function decir(t, err) {
    var msg = document.getElementById('cne-msg');
    if (!msg) return;
    msg.textContent = t;
    msg.style.color = err ? '#C60C0E' : '#706F6F';
  }

  async function llenar() {
    if (cargando) return;
    var btn = document.getElementById('cne-run');
    cargando = true;
    if (btn) btn.disabled = true;
    try {
      decir('Leyendo el artículo de la CNE…');
      var r = await urlPdf();
      decir('Leyendo el PDF de la CNE…');
      var filas = await filasPdf(r.href);
      if (!filas.length) throw new Error('El PDF no devolvió filas con precio');
      var mapa = mapaCne(filas);
      var fInp = document.getElementById('cne-fecha');
      var hInp = document.getElementById('cne-hora');
      var d = new Date(fInp.value + 'T' + hInp.value + ':00');
      if (isNaN(d)) throw new Error('Fecha u hora inválida');
      var fTxt = fechaTxt(d), hTxt = horaLocal(d);
      decir('Llenando precios…');
      var respetar = document.getElementById('cne-skip').checked;
      var ok = 0, sin = 0, sinCampo = 0, tablas = 0;
      var faltan = new Set();
      var puestos = new Set();
      for (var li = 0; li < LISTAS.length; li++) {
        var L = LISTAS[li];
        var tabla = document.getElementById(L.tabla);
        if (!tabla) continue;
        tablas++;
        var idx = indices(tabla);
        if (idx.estado < 0 || idx.muni < 0) { sinCampo++; continue; }
        if (!puestos.has(L.modo)) {
          puestos.add(L.modo);
          var fAll = document.getElementById(L.fecha), hAll = document.getElementById(L.hora);
          if (fAll) setVal(fAll, fTxt);
          if (hAll) setVal(hAll, hTxt);
        }
        var cuenta = llenarTabla(tabla, idx, mapa, L.modo, fTxt, hTxt, respetar);
        ok += cuenta.ok; sin += cuenta.sin; sinCampo += cuenta.sinCampo;
        cuenta.faltan.forEach(function (x) { faltan.add(x); });
      }
      if (!tablas) throw new Error('No encontré las tablas de precios; la página cambió');
      if (sin) console.warn('CNE sin coincidencia:', Array.from(faltan));
      var muestra = Array.from(faltan).slice(0, 3).join('; ');
      decir('Listo: ' + ok + ' filas · ' + sin + ' sin coincidencia · ' + sinCampo + ' sin campo' + (sin ? ' (' + muestra + '…)' : ''));
      if (r.fecha && fechaTxt(r.fecha) !== fTxt) console.info('Semana CNE:', fechaTxt(r.fecha), 'elegida:', fTxt);
    } catch (e) {
      decir('Error: ' + e.message, true);
      console.error(e);
    } finally {
      cargando = false;
      if (btn) btn.disabled = false;
    }
  }

  function iniciar() {
    if (typeof document === 'undefined' || !/\/GasLP\/Precios/i.test(location.href)) return;
    if (document.getElementById('cne-run')) return;
    var d = porDefecto();
    var panel = ET.ui.tab('precios-cne', 'Precios CNE', 60, 300);
    panel.innerHTML =
      '<label style="display:flex;align-items:center;gap:8px;padding:2px 0">' +
        '<span style="width:46px;font-weight:400">Fecha</span>' +
        '<input id="cne-fecha" type="date" value="' + fechaLocal(d) + '" style="flex:1;min-width:0;padding:4px 6px;border:1px solid #ccc;font:inherit">' +
      '</label>' +
      '<label style="display:flex;align-items:center;gap:8px;padding:2px 0">' +
        '<span style="width:46px;font-weight:400">Hora</span>' +
        '<input id="cne-hora" type="time" value="' + horaLocal(d) + '" style="flex:1;min-width:0;padding:4px 6px;border:1px solid #ccc;font:inherit">' +
      '</label>' +
      '<label style="display:flex;align-items:center;gap:8px;padding:2px 0;cursor:pointer;user-select:none">' +
        '<input id="cne-skip" type="checkbox" checked style="width:16px;height:16px;margin:0;accent-color:#2EA836">' +
        '<span style="font-weight:400">Respetar capturados</span>' +
      '</label>' +
      '<button id="cne-run" type="button" style="width:100%;border:0;background:#2EA836;color:#fff;padding:6px 14px;font:inherit;cursor:pointer;margin:4px 0">Llenar con CNE</button>' +
      '<div id="cne-msg" style="color:#706F6F;font-size:12px">Listo para leer la CNE.</div>';
    document.getElementById('cne-run').addEventListener('click', llenar);
  }

  // ---------- bulk desde el selector de permisos ----------

  var bulkCargando = false;
  var bulkPlanes = [];
  var bulkMapa = null;
  var bulkVisto = 0;

  function esc(s) {
    return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }

  // Clasifica permisos de Gas LP: 'displa' (planta) o 'es' (estación); vacío si no aplica.
  function tipoPermiso(p) {
    var act = norm(p.actividad || '');
    var mat = norm(p.materia || '');
    var cod = norm(p.nombre || '');
    var gas = /(^|\s)(GAS LP|LP|H)(\s|$)/.test(mat) || /(^|\/)(LP|H)(\/|$)/.test(cod);
    if (!gas) return '';
    if (/EXPENDIO|ESTACION|CARBURACION/.test(act) || /\/EXP\/ES(\/|$)/.test(cod)) return 'es';
    if (/DISTRIBUCION|PLANTA/.test(act) || /\/DIST\/PLA(\/|$)/.test(cod)) return 'displa';
    return '';
  }

  async function preciosEs(mapa, j, permiso) {
    var ubi = permiso ? ubicacionDePermiso(permiso, mapa) : null;
    if (!ubi) ubi = ubicacionEnJson(j, mapa);
    if (!ubi) {
      var r = await fetch('/GasLP/Precios/RegistroPrecioES', { credentials: 'include' });
      if (!r.ok) throw new Error('RegistroPrecioES: HTTP ' + r.status);
      var doc = new DOMParser().parseFromString(await r.text(), 'text/html');
      ubi = ubicacionEnDoc(doc, mapa);
    }
    if (!ubi) throw new Error('No pude ubicar estado/municipio de la estación');
    var p = precioDe(mapa, ubi.estado, ubi.municipio);
    if (!p) throw new Error('La estación ' + ubi.municipio + ', ' + ubi.estado + ' no está en el PDF de la CNE');
    return { vehiculo: p.litro, recipiente: p.kg, ubicacion: ubi };
  }

  async function leerPermiso(p, tipo, mapa) {
    var consulta = fechaHoraServidor(new Date());
    if (tipo === 'es') {
      var je = await listasPreciosEs(consulta);
      return { j: je, precios: await preciosEs(mapa, je, p) };
    }
    return { j: await listasPrecios(consulta), precios: null };
  }

  function permisoActivo() {
    var el = document.getElementById('codigoregistro');
    if (el && el.value) return el.value.trim();
    var n = document.querySelector('.navbar-custom-menu .hidden-xss');
    return n ? n.textContent.trim() : '';
  }

  async function activaPermiso(p) {
    var qs = new URLSearchParams({
      idPermiso: p.id,
      permiso: p.nombre || '',
      idPermisionario: '0',
      idPermisoMateria: '0',
      idPermisoActividad: '0',
      razonSocial: p.razon || '',
      estatus: 'False',
      capacidadOperativa: '0'
    });
    var r = await fetch('/OrdenDePedido/SeleccionarPermiso?' + qs, { credentials: 'include' });
    if (!r.ok) throw new Error('No se pudo activar ' + (p.nombre || p.id) + ' (HTTP ' + r.status + ')');
  }

  async function listaPermisos() {
    var lista = ET.core.permisos.permisosDeDocumento(document);
    if (!lista.length) {
      var html = await (await fetch('/OrdenDePedido/Permisos', { credentials: 'include' })).text();
      lista = ET.core.permisos.permisosDeDocumento(new DOMParser().parseFromString(html, 'text/html'));
    }
    return lista;
  }

  function decirBulk(t, err) {
    var m = document.getElementById('cne-bulk-msg');
    if (!m) return;
    m.textContent = t;
    m.style.color = err ? '#C60C0E' : '#706F6F';
  }

  function formatoDePermiso(p) {
    var core = ET && ET.core && ET.core.permisos;
    if (core && core.formatoPermiso) return core.formatoPermiso(p);
    return String((p && (p.nombre || p.codigo || p.id)) || '').toUpperCase();
  }

  function totalBulk() {
    return bulkPlanes.reduce(function (n, x) {
      if (!x.plan || x.enviado) return n;
      return n + x.plan.items.length + x.plan.borrar.length;
    }, 0);
  }

  function mxn(v) {
    var n = num(v);
    return n == null ? '—' : '$' + n.toFixed(2);
  }

  function camposFila(f) {
    var fecha = f.situacion === 'sin precio' ? 'sin precio CNE' : (f.fecha || '—');
    return '<form class="et-fields" data-cne-fila>' +
      '<div class="et-field"><span>Lugar</span><div class="et-value">' + esc(f.municipio) + '</div></div>' +
      '<div class="et-field"><span>Precio actual</span><div class="et-value">' + mxn(f.actual) + ' MXN</div></div>' +
      '<div class="et-field"><span>Precio nuevo</span><div class="et-value">' + (f.nuevo == null ? '—' : mxn(f.nuevo) + ' MXN') + '</div></div>' +
      '<div class="et-field"><span>Aplica</span><div class="et-value">' + esc(fecha) + '</div></div>' +
      '</form>';
  }

  function renderBulk(fmt) {
    var box = document.getElementById('cne-bulk-list');
    if (!box) return;
    var total = totalBulk();
    var nuevos = 0, iguales = 0, reemplazos = 0;
    bulkPlanes.forEach(function (x) {
      if (!x.plan) return;
      nuevos += x.plan.items.length;
      iguales += x.plan.cuenta.igual + x.plan.cuenta.yaPendiente;
      reemplazos += x.plan.borrar.length;
    });
    var html = '';
    if (!bulkPlanes.length) html = '<div class="et-form-error" style="color:var(--ui-muted)">No hay permisos de Gas LP en la tabla.</div>';
    else html += '<div class="et-tree" role="tree">';
    bulkPlanes.forEach(function (x, i) {
      var p = x.permiso, plan = x.plan;
      var tipo = x.tipo === 'es' ? 'Estación' : (x.tipo === 'displa' ? 'Planta' : '');
      var meta = '';
      if (x.error) meta = 'Error';
      else if (plan) {
        var n = plan.items.length, b = plan.borrar.length, igual = plan.cuenta.igual + plan.cuenta.yaPendiente;
        meta = (n ? n + ' por programar' : '') + (b ? (meta ? ' · ' : '') + b + ' por reemplazar' : '') +
          (igual ? (meta ? ' · ' : '') + igual + ' ya iguales' : '');
        if (x.enviado) meta = 'Enviado';
      }
      if (!meta) meta = 'Sin cambios';
      html += '<details class="et-tree-node"' + (x.error ? ' open' : '') + ' data-permiso="' + esc(formatoDePermiso(p)) + '">' +
        '<summary><span>' + esc(formatoDePermiso(p)) + '</span>' +
        (tipo ? '<span style="color:var(--ui-muted)">· ' + tipo + '</span>' : '') +
        '<span class="et-tree-meta">' + esc(meta) + '</span></summary>' +
        '<div class="et-tree-body">';
      if (x.error) {
        html += '<div class="et-form-error">Error: ' + esc(x.error) + '</div>';
      } else {
        plan.filas.forEach(function (f) {
          html += camposFila(f);
        });
        if (!x.enviado && (plan.items.length || plan.borrar.length)) {
          html += '<form class="et-fields" data-cne-accion="' + i + '">' +
            '<div class="et-field"><span>Permiso</span><div class="et-value">' + esc(formatoDePermiso(p)) +
              (tipo ? ' · ' + tipo : '') + '</div></div>' +
            '<div class="et-field"><span>Acción</span><div class="et-value">' +
              (plan.items.length ? 'Programar ' + plan.items.length + ' precio(s)' : '') +
              (plan.items.length && plan.borrar.length ? ' y ' : '') +
              (plan.borrar.length ? 'reemplazar ' + plan.borrar.length + ' programado(s)' : '') +
              '</div></div>' +
            '<div class="et-field"><span>Fecha de aplicación</span><div class="et-value">' + esc(fmt.aplicaTxt) + ' ' + esc(fmt.hora) + '</div></div>' +
            '</form>' +
            '<button type="button" class="etbtn" style="margin-top:8px;padding:6px 10px;border:1px solid var(--ui-border-input);background:var(--ui-bg);color:var(--ui-fg);font:inherit;font-size:13px;cursor:pointer" data-cne-enviar="' + i + '">Programar este permiso</button>';
        }
      }
      html += '</div></details>';
    });
    if (bulkPlanes.length) html += '</div>';
    box.innerHTML = html;
    var btn = document.getElementById('cne-bulk-send');
    if (btn) btn.style.display = total ? 'block' : 'none';
    decirBulk('Revisados ' + bulkPlanes.length + ' permisos · ' + nuevos + ' por programar' +
      (reemplazos ? ' · ' + reemplazos + ' por reemplazar' : '') +
      (iguales ? ' · ' + iguales + ' ya iguales' : '') + ' · MXN · ' + fmt.aplicaTxt + ' ' + fmt.hora);
  }

  function abrirEnvio(lista, fmt, titulo) {
    if (!Array.isArray(lista) || !lista.length || !ET.ui || !ET.ui.modal) return;
    var codigos = lista.map(function (x) { return formatoDePermiso(x.permiso); }).join(', ');
    var items = lista.reduce(function (n, x) { return n + x.plan.items.length; }, 0);
    var borrar = lista.reduce(function (n, x) { return n + x.plan.borrar.length; }, 0);
    var cuerpo = '<form class="et-fields" data-cne-form>' +
      '<div class="et-field"><label>Permiso</label><div class="et-value">' + esc(codigos) + '</div></div>' +
      '<div class="et-field"><label>Acción</label><div class="et-value">' +
        (items ? 'Programar ' + items + ' precio(s)' : '') + (items && borrar ? ' y ' : '') +
        (borrar ? 'reemplazar ' + borrar + ' ya programado(s)' : '') + '</div></div>' +
      '<div class="et-field"><label>Fecha de aplicación</label><div class="et-value">' + esc(fmt.aplicaTxt) + '</div></div>' +
      '<div class="et-field"><label>Hora</label><div class="et-value">' + esc(fmt.hora) + '</div></div>' +
      '<p class="et-form-error" data-cne-error></p>' +
      '</form>';
    var m = ET.ui.modal({
      titulo: titulo || 'Confirmar envío',
      cuerpo: cuerpo,
      pie: '<button type="button" data-cne-cancelar>Cancelar</button>' +
        '<button type="button" class="et-primary" data-cne-confirmar>Programar</button>',
      alCerrar: function () {}
    });
    m.pie.querySelector('[data-cne-cancelar]').addEventListener('click', m.cerrar);
    m.pie.querySelector('[data-cne-confirmar]').addEventListener('click', function () {
      if (bulkCargando) return;
      m.cerrar();
      enviarLista(lista, fmt);
    });
  }

  function planDe(x, estado, fmt) {
    return x.tipo === 'es' ? planEs(estado.j, x.permiso, fmt, estado.precios) : planPermiso(estado.j, x.permiso, fmt, bulkMapa);
  }

  async function revisarBulk() {
    if (bulkCargando) return;
    var btn = document.getElementById('cne-bulk-run');
    bulkCargando = true;
    if (btn) btn.disabled = true;
    bulkPlanes = [];
    try {
      decirBulk('Leyendo el PDF de la CNE…');
      var r = await urlPdf();
      var filas = await filasPdf(r.href);
      if (!filas.length) throw new Error('El PDF no devolvió filas con precio');
      bulkMapa = mapaCne(filas);
      var todos = await listaPermisos();
      var permisos = todos.map(function (p) { return { p: p, tipo: tipoPermiso(p) }; })
        .filter(function (x) { return x.tipo; });
      if (!permisos.length) throw new Error('No hay permisos de Gas LP en la tabla');
      var origen = permisoActivo();
      var fmt = formatoFecha(porDefecto());
      try {
        for (var i = 0; i < permisos.length; i++) {
          var p = permisos[i].p, tipo = permisos[i].tipo;
          decirBulk('Revisando ' + (p.nombre || p.id) + ' (' + (i + 1) + '/' + permisos.length + ')…');
          try {
            await activaPermiso(p);
            var estado = await leerPermiso(p, tipo, bulkMapa);
            var plan = planDe({ tipo: tipo, permiso: p }, estado, fmt);
            bulkPlanes.push({ permiso: p, tipo: tipo, plan: plan });
          } catch (e) {
            bulkPlanes.push({ permiso: p, tipo: tipo, error: e.message });
            console.error(e);
          }
        }
      } finally {
        var back = todos.find(function (x) { return x.nombre === origen; });
        if (back) { try { await activaPermiso(back); } catch (e) { console.error(e); } }
      }
      renderBulk(fmt);
      bulkVisto = Date.now();
    } catch (e) {
      decirBulk('Error: ' + e.message, true);
      console.error(e);
    } finally {
      bulkCargando = false;
      if (btn) btn.disabled = false;
    }
  }

  async function postForm(url, body) {
    var headers = { 'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8', 'X-Requested-With': 'XMLHttpRequest' };
    var t = csrf();
    if (t) headers.RequestVerificationToken = t;
    var res = await fetch(url, { method: 'POST', headers: headers, body: body, credentials: 'include' });
    if (!res.ok) throw new Error('HTTP ' + res.status);
    var out = await res.json();
    if (!out || !out.success) throw new Error((out && (out.mensaje || out.message)) || 'sin success');
    return out;
  }

  function esForm(items, cadena) {
    var parts = [];
    items.forEach(function (it, i) {
      Object.keys(it).forEach(function (k) {
        parts.push('datos[' + i + '][' + k + ']=' + encodeURIComponent(String(it[k])));
      });
    });
    parts.push('cadenaAcuse=' + encodeURIComponent(cadena));
    return parts.join('&');
  }

  async function aplicarPlan(tipo, plan) {
    if (plan.items.length) {
      if (tipo === 'es') {
        await postForm('/GasLP/Precios/InsertaPreciosNuevosES', esForm(plan.items, plan.cadena));
      } else {
        await postForm('/GasLP/Precios/InsertaPreciosNuevos2',
          'datos=' + encodeURIComponent(JSON.stringify(plan.items)) + '&cadenaAcuse=' + encodeURIComponent(plan.cadena));
      }
    }
    if (plan.borrar.length) {
      await postForm('/GasLP/Precios/DeletePreciosXaplicar2',
        'datos=' + encodeURIComponent(JSON.stringify(plan.borrar)) + '&cadenaAcuse=' + encodeURIComponent(plan.cadenaBorrar));
    }
  }

  async function enviarLista(lista, fmt) {
    if (bulkCargando) return;
    if (!Array.isArray(lista) || !lista.length) return;
    var btn = document.getElementById('cne-bulk-send');
    bulkCargando = true;
    if (btn) btn.disabled = true;
    var todos = [], origen = '';
    var okPerm = 0, okFilas = 0, okBorrar = 0, fallos = [];
    try {
      todos = await listaPermisos();
      origen = permisoActivo();
      for (var i = 0; i < lista.length; i++) {
        var x = lista[i], p = x.permiso;
        decirBulk('Enviando ' + formatoDePermiso(p) + ' (' + (i + 1) + '/' + lista.length + ')…');
        try {
          await activaPermiso(p);
          var estado = await leerPermiso(p, x.tipo, bulkMapa);
          var plan = planDe(x, estado, fmt);
          if (!plan.items.length && !plan.borrar.length) { fallos.push(formatoDePermiso(p) + ': sin cambios'); continue; }
          await aplicarPlan(x.tipo, plan);
          x.enviado = true;
          okPerm++;
          okFilas += plan.items.length;
          okBorrar += plan.borrar.length;
        } catch (e) {
          fallos.push(formatoDePermiso(p) + ': ' + e.message);
        }
      }
    } catch (e) {
      decirBulk('Error: ' + e.message, true);
      console.error(e);
    } finally {
      var back = todos.find(function (y) { return y.nombre === origen; });
      if (back) { try { await activaPermiso(back); } catch (e) { console.error(e); } }
      bulkCargando = false;
      if (btn) btn.disabled = false;
    }
    renderBulk(fmt);
    decirBulk('Enviado: ' + okPerm + ' permisos · ' + okFilas + ' precios · ' + okBorrar + ' reemplazados' +
      (fallos.length ? ' · fallos: ' + fallos.join('; ') : ''), fallos.length > 0);
    console.log('CNE bulk', { okPerm: okPerm, okFilas: okFilas, okBorrar: okBorrar, fallos: fallos });
  }

  function enviarBulk() {
    if (bulkCargando) return;
    var total = totalBulk();
    if (!total) return;
    if (Date.now() - bulkVisto > 30 * 60e3) { decirBulk('La revisión tiene más de 30 min; vuelve a revisar.', true); return; }
    var fmt = formatoFecha(porDefecto());
    var enviables = bulkPlanes.filter(function (x) {
      return !x.error && !x.enviado && x.plan && (x.plan.items.length || x.plan.borrar.length);
    });
    if (!enviables.length) return;
    abrirEnvio(enviables, fmt, 'Confirmar envío de ' + enviables.length + ' permiso(s)');
  }

  function iniciarBulk() {
    if (typeof document === 'undefined' || !/\/OrdenDePedido\/Permisos/i.test(location.href)) return;
    if (document.getElementById('cne-bulk-run')) return;
    var panel = ET.ui.tab('precios-cne-bulk', 'Precios CNE', 61, 380);
    panel.innerHTML =
      '<div style="font-size:12px;color:var(--ui-muted);padding:2px 0">Actualiza todos los permisos de Gas LP (planta y estación) con la CNE.</div>' +
      '<button id="cne-bulk-run" type="button" style="width:100%;border:0;background:var(--ui-primary);color:#fff;padding:7px 14px;font:inherit;cursor:pointer;margin:4px 0">Revisar permisos</button>' +
      '<div id="cne-bulk-msg" style="color:var(--ui-muted);font-size:12px">Listo para revisar.</div>' +
      '<div id="cne-bulk-list" style="margin-top:8px"></div>' +
      '<button id="cne-bulk-send" type="button" style="display:none;width:100%;border:0;background:var(--ui-danger);color:#fff;padding:7px 14px;font:inherit;cursor:pointer;margin:8px 0">Confirmar y enviar</button>';
    document.getElementById('cne-bulk-run').addEventListener('click', revisarBulk);
    document.getElementById('cne-bulk-send').addEventListener('click', enviarBulk);
    document.getElementById('cne-bulk-list').addEventListener('click', function (ev) {
      var b = ev.target && ev.target.closest ? ev.target.closest('[data-cne-enviar]') : null;
      if (!b) return;
      var x = bulkPlanes[+b.getAttribute('data-cne-enviar')];
      if (!x || !x.plan || bulkCargando) return;
      if (Date.now() - bulkVisto > 30 * 60e3) { decirBulk('La revisión tiene más de 30 min; vuelve a revisar.', true); return; }
      abrirEnvio([x], formatoFecha(porDefecto()), 'Programar permiso ' + formatoDePermiso(x.permiso));
    });
  }

  if (ET && ET.config && typeof ET.config.add === 'function') {
    ET.config.add({
      seccion: 'Precios CNE',
      clave: ES_UBICACIONES,
      etiqueta: 'Ubicaciones de estaciones (permiso, estado, municipio)',
      tipo: 'lista',
      defecto: ES_UBICACIONES_DEFECTO,
      columnas: [
        { clave: 'permiso', etiqueta: 'Permiso', ancho: '22%' },
        { clave: 'estado', etiqueta: 'Estado', ancho: '34%' },
        { clave: 'municipio', etiqueta: 'Municipio', ancho: '44%' }
      ]
    });
  }

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = { norm: norm, estadoKey: estadoKey, muniKey: muniKey, clave: clave, num: num, parseCneItems: parseCneItems, mapaCne: mapaCne, precioDe: precioDe, fechaPdf: fechaPdf, llenarTabla: llenarTabla, planPermiso: planPermiso, planEs: planEs, tipoPermiso: tipoPermiso, ubicacionEnJson: ubicacionEnJson, ubicacionEnDoc: ubicacionEnDoc, ES_UBICACIONES_DEFECTO: ES_UBICACIONES_DEFECTO, coincidePermiso: coincidePermiso, resolverUbicacion: resolverUbicacion, ubicacionDePermiso: ubicacionDePermiso };
  }

  if (typeof document !== 'undefined') {
    var arranque = function () { iniciar(); iniciarBulk(); };
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', arranque);
    else arranque();
  }
})();

/* EasyTrac ACS
   Accept, dispatch, receive, close purchases and build the transfer PDF. */
(function () {
  'use strict';
  var ET = globalThis.EasyTrac;
  var pad2 = ET.core.dates.pad2, toISO = ET.core.dates.toISO, isoToDMA = ET.core.dates.isoToDMA,
    parseDia = ET.core.dates.parseDia, parseISO = ET.core.dates.parseISO, ahoraHora = ET.core.dates.ahoraHora,
    semanaAnterior = ET.core.dates.semanaAnterior, semanaDe = ET.core.dates.semanaDe;
  var limpiarHtml = ET.core.text.limpiarHtml, pick = ET.core.text.pick,
    matchInput = ET.core.text.matchInput, matchText = ET.core.text.matchText;
  var esperarMs = ET.core.http.esperarMs, textoRespuesta = ET.core.http.textoRespuesta,
    apiPost = ET.core.http.apiPost, respuestaReintentable = ET.core.http.respuestaReintentable,
    conReintentos = ET.core.http.conReintentos, apiPostDatos = ET.core.http.apiPostDatos,
    getJsonDatos = ET.core.http.getJsonDatos, datosDe = ET.core.http.datosDe,
    postMultipart = ET.core.http.postMultipart;
  var escanearPermisos = ET.core.permisos.escanearPermisos,
    permisoUrlPorId = ET.core.permisos.permisoUrlPorId, permisoDeUrl = ET.core.permisos.permisoDeUrl;
  /* ============ CONFIGURACIÓN ============ */
  var DEFAULTS = {
    DESDE: '',                  // rango de fechaCompra (Aceptar/Despachar) y fechaDespacho (Recepcionar)
    HASTA: '',                  // vacío = últimos 7 días, ver cargarConfig
    VEHICULO: '',               // compatibilidad: vehículo único de versiones anteriores
    PLACAS: '',                 // compatibilidad: placas del vehículo único
    VEHICULOS: '',              // lista: una línea por vehículo, `nombre|placas` o `placas`
    DELAY_MS: 800,              // espera entre operaciones
    DATA_RETRIES: 3,            // reintentos solo para consultas
    DATA_RETRY_BASE_MS: 100,    // backoff inicial de consultas
    CERRAR_AL_RECEPCIONAR: true,// cierra la compra (EsCierre, Destino=13) al recepcionar
    RECORRER_PERMISOS: true,    // recorre todos los permisos de la sesión (si los descubre)
    PERMISOS: [],               // [] = descubrir del sitio; o forzar: [id, id, ...]
    PERMISO_FILTRO: '',         // permiso vendedor específico; vacío = todos
    INCLUIR_NO_CERRADAS_FACT: false, // Facturas: incluir compras de cualquier estatus, no solo cerradas
    VERBOSE: true,               // diagnóstico detallado en consola y estado del panel
    EMISOR: '',                  // razón social que firma el formato de traspaso
    EMISOR_DIR: ''               // domicilio del emisor en el PDF, dos líneas como máximo
  };

  var CONFIG = {};
  ET.core.http.config = CONFIG;

  function cargarConfig() {
    try { Object.assign(CONFIG, DEFAULTS, ET.store.get('acs_cfg', {})); }
    catch (e) { Object.assign(CONFIG, DEFAULTS); }
    /* Sin fechas guardadas, la semana pasada completa (lunes a domingo). */
    if (!CONFIG.DESDE || !CONFIG.HASTA) {
      var sem = semanaAnterior();
      CONFIG.DESDE = CONFIG.DESDE || sem.lunes;
      CONFIG.HASTA = CONFIG.HASTA || sem.domingo;
    }
  }
  function guardarConfig() { ET.store.set('acs_cfg', CONFIG); }

  /* Estado de la UI (colapsada + pestaña activa), persistido entre navegaciones */
  var UI_STATE = { min: false, tab: 'inicio' };
  function cargarUI() {
    try { UI_STATE = Object.assign({ min: false, tab: 'inicio' }, ET.store.get('acs_ui', {})); }
    catch (e) { UI_STATE = { min: false, tab: 'inicio' }; }
  }
  function guardarUI() { ET.store.set('acs_ui', UI_STATE); }

  function verboseLog(tipo, datos) {
    if (!CONFIG.VERBOSE) return;
    var prefijo = '[ACS][' + tipo + ']';
    try {
      console.log(prefijo + ' ' + JSON.stringify(datos, null, 2));
    } catch (e) {
      console.log(prefijo, datos);
    }
  }
  ET.core.log = verboseLog;



  /* ============ HELPERS DE FECHA ============ */






  function enRango(fechaDMA, cfg) {
    cfg = cfg || CONFIG;
    try { var fc = parseDia(fechaDMA); return fc >= parseISO(cfg.DESDE) && fc <= parseISO(cfg.HASTA); }
    catch (e) { return false; }
  }
  function pasaFiltroPermiso(compra, cfg) {
    cfg = cfg || CONFIG;
    if (cfg.PERMISO_FILTRO && String(compra && compra.permiso_Vendedor || '').trim() !== String(cfg.PERMISO_FILTRO).trim()) return false;
    return true;
  }
  /* La compra pertenece al permiso activo en el rol indicado: comprador o vendedor. */
  function esCompraDelPermiso(compra, permiso, campo) {
    /* Sin permiso activo no se puede atribuir la compra al comprador: no cerrar/facturar. */
    if (!permiso || !permiso.id) return campo !== 'idComprador';
    var id = String(compra && compra[campo] || '').trim();
    if (id) return id === String(permiso.id).trim();
    /* Si la lista no trae el id del vendedor, se compara el código visible. */
    if (campo === 'idVendedor') {
      var codigo = String(permiso.codigo || permisoDeUrl(permiso.url) || '').trim().toUpperCase();
      var texto = String(compra && compra.permiso_Vendedor || '').trim().toUpperCase();
      return !codigo || !texto || texto === codigo;
    }
    return true;
  }
  /* ¿Entra la compra en la lista `tipo`? Estatus + fecha (y permiso vendedor si hay filtro). */
  function esCompraVisible(compra, tipo, cfg) {
    cfg = cfg || CONFIG;
    if (!compra || !pasaFiltroPermiso(compra, cfg)) return false;
    var estatus = Number(compra.idEstatus);
    var rechazada = compra.estatus === 'Rechazada';
    if (tipo === 'solicitadas') return estatus === 0 && enRango(compra.fechaCompra, cfg);
    if (tipo === 'aceptadas') return estatus === 1 && enRango(compra.fechaCompra, cfg);
    if (tipo === 'enTransito') return estatus === 4 && enRango(compra.fechaDespacho, cfg);
    if (tipo === 'cerrables') return (estatus === 1 || compra.estatus === 'Aceptada') && !compra.fechaCierre && enRango(compra.fechaCompra, cfg);
    if (tipo === 'listado') return compra.idEstatus !== 4 && !rechazada && enRango(compra.fechaCompra, cfg);
    if (tipo === 'facturas') return !rechazada && enRango(compra.fechaCompra, cfg) &&
      (cfg.INCLUIR_NO_CERRADAS_FACT || estatus === 2 || String(compra.fechaCierre || '').trim() !== '');
    return false;
  }
  function actualizarFiltroPermisos(data) {
    var select = document.querySelector('#acs-permiso');
    if (!select) return;
    var actual = CONFIG.PERMISO_FILTRO || select.value || '';
    var vistos = {};
    (data || []).forEach(function (c) {
      var permiso = String(c.permiso_Vendedor || '').trim();
      if (permiso) vistos[permiso] = true;
    });
    select.innerHTML = '<option value="">Todos los permisos</option>';
    Object.keys(vistos).sort().forEach(function (permiso) {
      var option = document.createElement('option');
      option.value = permiso;
      option.textContent = permiso;
      select.appendChild(option);
    });
    select.value = actual;
    if (select.value !== actual) {
      CONFIG.PERMISO_FILTRO = '';
      guardarConfig();
    }
  }
  function fechaRegistroSQL(fdISO) {
    return fdISO + ' ' + ahoraHora();
  }

  /* ============ FETCH ============ */















  function secuencia(items, fn) {
    var seq = Promise.resolve();
    items.forEach(function (item, i) {
      seq = seq.then(function () {
        if (STOP) return undefined;
        if (ET.core.http.caida && ET.core.http.caida()) {
          STOP = true;
          progRender('Operación cancelada: SIRETRAC no responde.');
          return undefined;
        }
        return fn(item, i);
      }).then(espera);
    });
    return seq;
  }

  /* ============ ESTADO / PROGRESO ============ */
  var STOP = false;
  var PROG = { total: 0, hecho: 0 };

  function detener() { STOP = true; }

  function progReset() { PROG = { total: 0, hecho: 0 }; progRender(''); }
  function progAdd(n) { PROG.total += (n || 0); progRender(''); }
  function progStep(msg) { PROG.hecho++; progRender(msg); }
  function progRender(msg) {
    var bar = document.getElementById('acs-bar-fill');
    var text = document.getElementById('acs-prog-text');
    var status = document.getElementById('acs-status');
    var pct = PROG.total ? Math.min(100, Math.round(PROG.hecho * 100 / PROG.total)) : 0;
    if (bar) bar.style.width = pct + '%';
    if (text) text.textContent = PROG.hecho + ' / ' + PROG.total;
    if (status && msg) status.textContent = msg;
  }
  function actualizarResumen() {
    var summary = document.querySelector('#acs-summary');
    if (!summary) return;
    var tbodies = document.querySelectorAll('.acs-tabla-sec tbody');
    var rows = 0, selected = 0;
    for (var i = 0; i < tbodies.length; i++) {
      rows += tbodies[i].querySelectorAll('tr').length;
      selected += tbodies[i].querySelectorAll('input[type="checkbox"]:checked').length;
    }
    summary.textContent = rows + ' visibles · ' + selected + ' de ' + rows + ' seleccionadas';
  }

  /* ============ ACUSES ============ */


  function acuseDespacho(dc, ds, opt) {
    return '|Permiso Comprador=' + pick(dc, ['permiso_Comprador', 'permisoComprador', 'permiso']) +
      '|Razón Social Comprador=' + pick(dc, ['razonSocial_Comprador', 'razonSocialComprador', 'razonSocial']) +
      '|Dirección Comprador=' + pick(dc, ['direccion_Comprador', 'direccionComprador', 'direccion']) +
      '|Permiso Suministrador=' + pick(ds, ['permiso_Vendedor', 'permisoVendedor', 'permiso']) +
      '|Razón Social Suministrador=' + pick(ds, ['razonSocial_Vendedor', 'razonSocialVendedor', 'razonSocial']) +
      '|Dirección Suministrador=' + pick(ds, ['direccion_Vendedor', 'direccionVendedor', 'direccion']) +
      '|Representante legal=|RFC Representante legal=' +
      '|Fecha Registro=' + opt.fechaRegistro +
      '|Fecha de Despacho=' + opt.fechaDespacho +
      '|Número de Registro de Compra=' + opt.codigo +
      '|Volumen=' + opt.volumen +
      '|ID de Vehículo=' + opt.idVehiculo +
      '|Placas=' + opt.placas;
  }

  function acuseRecepcion(o) {
    return '|Permiso Comprador=' + o.permC +
      '|Razón Social Comprador=' + o.rsC +
      '|Dirección Comprador=' + o.dirC +
      '|Permiso Suministrador=' + o.permS +
      '|Razón Social Suministrador=' + o.rsS +
      '|Dirección Suministrador=' + o.dirS +
      '|Representante legal=|RFC Representante legal=' +
      '|Fecha Registro=' + o.fechaRegistro +
      '|Fecha de Recepción=' + o.fechaRecepcion +
      '|Número de Registro de Compra=' + o.numReg +
      '|Volumen=' + o.volumen +
      '|ID de Vehículo=' + o.idVehiculo +
      '|Placas=' + o.placas;
  }

  /* ============ EXTRACCIÓN DE HTML ============ */




  /* ============ PERMISOS ============ */


  function obtenerPermisos() {
    var lista = escanearPermisos(document.documentElement.outerHTML);
    if (lista.length) return Promise.resolve(lista);
    return fetch('/OrdenDePedido/SeleccionarPermiso', { credentials: 'same-origin' })
      .then(function (r) { return r.text(); })
      .then(function (html) { return escanearPermisos(html); })
      .then(function (encontrados) { return encontrados.length ? encontrados : permisosDeConfig(); })
      .catch(permisosDeConfig);
  }



  function permisosDeConfig() {
    return CONFIG.PERMISOS.map(function (id) { return { id: String(id), url: permisoUrlPorId(id) }; });
  }



  var despachosFallback = [];

  function obtenerPermisosDespacho() {
    return obtenerPermisos().then(function (permisosComprador) {
      var encontrados = {};
      despachosFallback = [];
      var vistosFallback = {};
      var permisosPorTexto = {};
      permisosComprador.forEach(function (permiso) {
        var texto = permisoDeUrl(permiso.url).trim().toUpperCase();
        if (texto) permisosPorTexto[texto] = permiso;
      });
      var secuencia = Promise.resolve();
      permisosComprador.forEach(function (permisoComprador) {
        secuencia = secuencia.then(function () {
          return cambiarPermiso(permisoComprador).then(function () {
            return apiPostDatos('/GasLP/Compras/GetRegistrosCompras', 'idEstatus=-1')
              .then(function (res) {
                var data = (res.json && res.json.data) || [];
                data.forEach(function (compra) {
                  if (Number(compra.idEstatus) === 1 && !vistosFallback[compra.idCompra]) {
                    vistosFallback[compra.idCompra] = true;
                    despachosFallback.push(compra);
                  }
                  var proveedor = String(compra.permiso_Vendedor || '').trim();
                  var m = proveedor.match(/^(?:LP|H)\/(\d+)/i);
                  if (!m) return;
                  var permisoOriginal = permisosPorTexto[proveedor.toUpperCase()];
                  var clave = permisoOriginal ? permisoOriginal.id : proveedor.toUpperCase();
                  if (encontrados[clave]) return;
                  encontrados[clave] = {
                    id: permisoOriginal ? permisoOriginal.id : m[1],
                    url: permisoOriginal ? permisoOriginal.url : permisoUrlPorId(m[1]),
                    permiso: proveedor
                  };
                });
              });
          });
        });
      });
      return secuencia.then(function () {
        return Object.keys(encontrados).map(function (id) { return encontrados[id]; });
      });
    }).then(function (permisosPlanta) {
      verboseLog('PERMISOS DESPACHO', permisosPlanta);
      return permisosPlanta;
    });
  }

  function cambiarPermiso(p) {
    var idx = p.url.indexOf('?');
    var path = idx === -1 ? p.url : p.url.substring(0, idx);
    var qs = idx === -1 ? '' : p.url.substring(idx + 1);
    verboseLog('CAMBIO PERMISO', { id: p.id, permiso: p.permiso || '', url: p.url });
    return fetch(path, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: qs, credentials: 'same-origin' }).catch(function (e) {
      progRender('No se pudo cambiar al permiso ' + nombrePermiso(p) + ': ' + e.message);
    });
  }

  function cerrarEntrega(opts) {
    var qs = 'Destino=13&numero=' + opts.idEntrega + '&codigo=' + encodeURIComponent(opts.codigo) + '&idCompra=' + opts.idCompra;
    var url = opts.base + '?' + qs;
    return apiPost(url, '').then(function (res) {
      var ok = res.status === 200 && res.text.indexOf('SesionExpirada') === -1;
      if (ok && res.json && res.json.result === false) ok = false;
      return { ok: ok, detalle: 'HTTP ' + res.status };
    });
  }

  /* ============ CIERRE MANUAL REAL (Compras: CerrarCompra + GuardarCerrarCompra) ============ */


  function cadenaCierreCompra(html) {
    var heads = [];
    var m;
    var reTh = /<th[^>]*>([\s\S]*?)<\/th>/gi;
    while ((m = reTh.exec(html))) heads.push(limpiarHtml(m[1]));
    var cells = [];
    var body = html.match(/<tbody>[\s\S]*?<tr[^>]*>([\s\S]*?)<\/tr>/i);
    if (body) {
      var reTd = /<td[^>]*>([\s\S]*?)<\/td>/gi;
      while ((m = reTd.exec(body[1]))) cells.push(limpiarHtml(m[1]));
    }
    var cadena = '';
    for (var i = 0; i < heads.length; i++) {
      var val = cells[i] !== undefined ? cells[i] : '';
      if (val === '') continue;
      cadena += (heads[i] === 'Estado' ? heads[i] + '=Cerrada' : heads[i] + '=' + val) + '|';
    }
    return cadena;
  }

  function cerrarCompraManual(c) {
    return apiPost('/GasLP/Compras/CerrarCompra', 'idCompra=' + encodeURIComponent(c.idCompra), true)
      .then(function (det) {
        var h = det.text;
        var mc = h.match(/idComprador:\s*(\d+)/);
        var mv = h.match(/idVendedor:\s*(\d+)/);
        var mco = h.match(/CodigoRegistro:\s*['"]([^'"]+)['"]/);
        if (!mc || !mv) {
          var expirada = h.indexOf('/Home/SesionExpiradaPage') !== -1 && h.indexOf('CerrarCompraAceptada') === -1;
          throw new Error(expirada ? 'Sesión expirada' : 'CerrarCompra sin idComprador/idVendedor');
        }
        var idCompra = matchInput(h, 'id-compra') || c.idCompra;
        var codigo = mco ? mco[1] : (c.codigo || '');
        var mostrarMotivo = matchInput(h, 'mostrar-motivo-cierre') === '1';
        var motivo = mostrarMotivo ? String(c.motivo || '') : '';
        if (mostrarMotivo && motivo.trim().length < 5) {
          throw new Error('motivo de cierre: escribe al menos 5 caracteres en la fila');
        }
        var volCierre = matchInput(h, 'idVolumenCierre') || '';
        var body = cuerpoCerrarCompra({
          contenidoAcuse: cadenaCierreCompra(h),
          idCompra: idCompra,
          motivo: motivo,
          codigo: codigo,
          idComprador: mc[1],
          idVendedor: mv[1],
          volumenCierre: volCierre
        });
        return apiPost('/GasLP/Compras/GuardarCerrarCompra', body);
      })
      .then(function (res) {
        var j = res.json || {};
        if (j.result === true) return { ok: true, msg: '' };
        if (j.mensaje === 'SC') throw new Error('Sesión expirada');
        return { ok: false, msg: j.mensaje || res.text.slice(0, 200) };
      });
  }

  /* ============ FORMATO DE TRASPASO ============ */
  function numeroPositivo(valor) {
    var n = parseFloat(String(valor == null ? '' : valor).replace(/[,\s]/g, ''));
    return n > 0 ? n : 0;
  }

  function volumenKg(compra) {
    return numeroPositivo(compra && compra.volumen_Entregado);
  }

  /* Volumen a declarar al recepcionar: el de la página si es > 0; si no, el despachado. */
  function volumenRecepcion(html, item) {
    var pagina = String(matchInput(html, 'idVolumenCompra') || '').trim();
    if (numeroPositivo(pagina)) return pagina;
    var despacho = String(item && item.cantidadDespachada || '').trim();
    return numeroPositivo(despacho) ? despacho : '';
  }

  function generarFormatoTraspaso(compra) {
    var kg = volumenKg(compra);
    if (!(kg > 0)) throw new Error('volumen de entrega vacío');
    var litros = (kg / 0.515).toFixed(0);
    var fecha = compra.fechaCompra || '';
    var diasSemana = ['domingo', 'lunes', 'martes', 'miercoles', 'jueves', 'viernes', 'sabado'];
    var meses = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
    var p = String(fecha).split('/');
    var d = p.length === 3 ? new Date(+p[2], +p[1] - 1, +p[0]) : new Date();
    var fechaLarga = diasSemana[d.getDay()] + ', ' + d.getDate() + ' de ' + meses[d.getMonth()] + ' de ' + d.getFullYear();
    var litrosFmt = Number(litros).toLocaleString('es-MX');

    var doc = new jspdf.jsPDF({ unit: 'mm', orientation: 'portrait', format: 'letter' });

    var W = 215.9;
    var originalW = 215.9;
    var shift = (W - originalW) / 2;
    var ptToMm = function (pt) { return pt * 25.4 / 72 + shift; };
    var xCenter = function (left, right) { return ptToMm((left + right) / 2); };
    var xRight = function (right) { return ptToMm(right); };

    if (CONFIG.EMISOR) {
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(11);
      doc.text(CONFIG.EMISOR, xCenter(190.13, 349.20), 25, { align: 'center' });
    }

    if (CONFIG.EMISOR_DIR) {
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(6.5);
      doc.text(String(CONFIG.EMISOR_DIR).split('\n').slice(0, 2), xCenter(195.65, 374.04), 34, { align: 'center' });
    }

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(9);
    doc.text('PERMISO CRE:', xCenter(92.05, 151.95), 58, { align: 'center' });
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7.5);
    doc.text(compra.permiso_Vendedor || '', xCenter(200.69, 308.64), 58, { align: 'center' });

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(9);
    doc.text('PRODUCTO GAS LP', xCenter(180.98, 260.56), 72, { align: 'center' });

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(9);
    doc.text('FECHA:', xCenter(105.74, 135.53), 81, { align: 'center' });
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.5);
    doc.text(fechaLarga, xRight(368.25), 81, { align: 'right' });

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(9);
    doc.text('LITROS TOTALES:', ptToMm(80.66), 95, { align: 'left' });
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(14);
    doc.text(litrosFmt, xRight(296.50), 95, { align: 'right' });

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7);
    doc.text('GRACIAS.', xRight(304.37), 105, { align: 'right' });
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(9);
    doc.text('FIN DEL REPORTE', xCenter(137.66, 208.87), 114, { align: 'center' });

    return doc;
  }

  /* LP/[XXXXX]/[DIST|EXP]/[ES|PLA]/[AAAA] → LP-XXXXX-DIST-ES-AAAA.pdf.
     Acepta de 3 a 5 segmentos para no romper códigos viejos. */
  function nombreArchivoTraspaso(codigoRegistro) {
    var m = String(codigoRegistro || '').match(/LP\/(?:[A-Za-z0-9._-]+\/){1,4}[A-Za-z0-9._-]+/i);
    if (!m) return 'formato_traspaso.pdf';
    return m[0].replace(/[^A-Za-z0-9]+/g, '-') + '.pdf';
  }

  function descargarFormato(compra) {
    var doc = generarFormatoTraspaso(compra);
    var filename = nombreArchivoTraspaso(compra.codigoRegistro || '');
    var blob = doc.output('blob');
    var url = URL.createObjectURL(blob);
    try {
      var a = document.createElement("a");
      a.href = url; a.download = filename;
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(function () { URL.revokeObjectURL(url); }, 10000);
      return true;
    } catch (e) {
      doc.save(filename);
      return true;
    }
  }



  function aplanarNodos(nodos, salida) {
    salida = salida || [];
    (nodos || []).forEach(function (n) {
      salida.push(n);
      aplanarNodos(n.children || [], salida);
    });
    return salida;
  }

  function buscarNodoFactura(compra, nodos) {
    var todos = aplanarNodos(nodos, []);
    var objetivo = todos.filter(function (n) {
      if (n.tipo !== 'RegistroCompra') return false;
      var d = n.datos && n.datos[0];
      return d && (String(d.idCompra) === String(compra.idCompra) || d.codigoRegistro === compra.codigoRegistro);
    })[0];
    if (!objetivo) return null;

    var datos = objetivo.datos && objetivo.datos[0] || {};
    var entregas = aplanarNodos(objetivo.children || [], []).filter(function (n) {
      return n.tipo === 'RegistroEntrega' && n.datos && n.datos[0];
    }).map(function (n) {
      return String(n.datos[0].idEntrega || n.id || '');
    }).filter(Boolean);

    return {
      rfc: objetivo.rfc || datos.rfc || '',
      idsEntrega: entregas
    };
  }

  function subirFormatoTraspaso(compra) {
    return fetch('/GasLP/Facturas/Index', { credentials: 'same-origin' }).then(function () {
      return getJsonDatos('/GasLP/Facturas/GetNodosDespachosSinFactura?traspaso=true');
    }).then(function (nodos) {
      var referencia = buscarNodoFactura(compra, nodos);
      if (!referencia) throw new Error('compra sin nodo de factura: ' + compra.codigoRegistro);
      if (!referencia.idsEntrega.length) throw new Error('compra sin entrega para asignar: ' + compra.codigoRegistro);

      var doc = generarFormatoTraspaso(compra);
      var filename = nombreArchivoTraspaso(compra.codigoRegistro || '');
      var pdf = doc.output('blob');
      var validar = new FormData();
      validar.append('file', pdf, filename);
      validar.append('RFCcompra', referencia.rfc);

      return postMultipart('/GasLP/Facturas/UploadFiles', validar).then(function (res) {
        var j = res.json || {};
        if (res.status < 200 || res.status >= 300 || j.success !== true) {
          throw new Error(j.mensaje || j.message || 'UploadFiles rechazó el PDF');
        }

        var asignar = new FormData();
        asignar.append('file', pdf, filename);
        asignar.append('FechaRegistro', toISO(new Date()));
        asignar.append('DatosAcuse', 'Traspaso=SI');
        asignar.append('IdsEntrega', referencia.idsEntrega.join(','));
        return postMultipart('/GasLP/Facturas/GuardarAsignacionFactura', asignar).then(function (respuesta) {
          var resultado = respuesta.json || {};
          if (respuesta.status < 200 || respuesta.status >= 300 || resultado.success !== true) {
            throw new Error(resultado.mensaje || resultado.message || 'GuardarAsignacionFactura rechazó la asignación');
          }
          return { ok: true, idsEntrega: referencia.idsEntrega };
        });
      });
    });
  }

  /* ============ CUERPOS DE PETICIÓN ============ */
  function cuerpoAceptar(c) {
    return 'idCompra=' + c.idCompra + '&CodigoRegistro=' + encodeURIComponent(c.codigoRegistro);
  }
  function cuerpoGuardarAceptar(c, idComprador, idVendedor) {
    return 'idCompra=' + c.idCompra + '&CodigoRegistro=' + encodeURIComponent(c.codigoRegistro) +
      '&idComprador=' + idComprador + '&idVendedor=' + idVendedor + '&cadenaAcuse=';
  }
  function cuerpoVerificaCompra(codigoRegistro) {
    return 'prefixCodigoRegistro=' + encodeURIComponent(codigoRegistro) + '&proceso=2';
  }
  function cuerpoCerrarCompra(o) {
    return 'contenidoAcuse=' + encodeURIComponent(o.contenidoAcuse) +
      '&idCompra=' + encodeURIComponent(o.idCompra) +
      '&strMotivoCierre=' + encodeURIComponent(o.motivo) +
      '&CodigoRegistro=' + encodeURIComponent(o.codigo) +
      '&idComprador=' + o.idComprador +
      '&idVendedor=' + o.idVendedor +
      (o.volumenCierre ? '&volumenCierre=' + encodeURIComponent(o.volumenCierre) : '');
  }
  function cuerpoDespacho(o) {
    return 'de[fechaRegistro]=' + encodeURIComponent(o.fechaRegistro) +
      '&de[FechaDespacho]=' + encodeURIComponent(o.fechaRegistro) +
      '&de[idCompra]=' + o.idCompra +
      '&de[CantidadDespachada]=' + o.cantidadDespachada +
      '&de[IdVehiculo]=' + o.idVehiculo +
      '&de[TransportePlaca]=' + encodeURIComponent(o.placas) +
      '&CodigoRegistro=' + encodeURIComponent(o.codigoRegistro) +
      '&idComprador=' + o.idComprador +
      '&idVendedor=' + o.idVendedor +
      '&complementoAcuse=' + encodeURIComponent(o.acuse) +
      '&regCompraFlete=false';
  }
  function cuerpoRecepcion(o) {
    return 'idBodega=-1' +
      '&idEntrega=' + o.idEntrega +
      '&FechaRegistro=' + encodeURIComponent(o.fechaRegistro) +
      '&CostoFlete=*' +
      '&CantidadRecibida=' + encodeURIComponent(o.volumen) +
      '&CodigoRegistro=' + encodeURIComponent(o.codigoRegistro) +
      '&idComprador=' + o.idComprador +
      '&idVendedor=' + o.idVendedor +
      '&dataAcuse=' + encodeURIComponent(o.acuse);
  }

  /* ============ LOTES ============ */
  function filtroSolicitadas(f) { return esCompraVisible(f, 'solicitadas'); }
  function filtroAceptadas(f) { return esCompraVisible(f, 'aceptadas'); }
  function filtroEnTransito(it) { return esCompraVisible(it, 'enTransito'); }
  /* En Recepcionar el permiso activo es el comprador; el vendedor es otro permiso. */
  function filtroRecepcion(it, permiso, cfg) {
    if (!esCompraVisible(it, 'enTransito', cfg)) return false;
    if (!permiso || !permiso.id) return true;
    return esCompraDelPermiso(it, permiso, 'idComprador');
  }
  function filtroCerrables(c) { return esCompraVisible(c, 'cerrables'); }

  function procesarLote(items, accion, verbo, modulo, permiso) {
    return secuencia(items, function (x) {
      var fila = modulo ? nuevaFila(modulo, permiso, x.codigoRegistro) : null;
      return accion(x).then(function (r) {
        if (fila) fila.set(r.ok ? 'OK' : 'FALLO', r.msg);
        progStep(verbo + ' ' + x.codigoRegistro + ' → ' + (r.ok ? 'OK' : 'FALLO') + (r.msg ? ' · ' + r.msg : ''));
      }).catch(function (e) {
        if (fila) fila.set('FALLO', e.message);
        progStep(verbo + ' ' + x.codigoRegistro + ' → ERROR');
      });
    });
  }

  function lote(listar, filtro, accion, verbo, modulo, permiso) {
    return listar().then(function (data) {
      var pend = data.filter(filtro);
      progAdd(pend.length);
      progRender((permiso ? 'Permiso ' + nombrePermiso(permiso) : 'Permisos') + ': ' + pend.length + ' de ' + data.length + ' · ' + verbo);
      return procesarLote(pend, accion, verbo, modulo, permiso);
    });
  }

  /* ============ MÓDULO: ACEPTAR ============ */
  function listarAceptar() { return datosDe('/GasLP/AceptarRechazarCompras/GetRegistrosCompras'); }

  function aceptarUna(f) {
    return apiPost('/GasLP/AceptarRechazarCompras/Aceptar', cuerpoAceptar(f))
      .then(function (det) {
        var mv = det.text.match(/var idVendedor\s*=\s*"(\d+)"/);
        var mc = det.text.match(/var idComprador\s*=\s*"(\d+)"/);
        if (!mv || !mc) throw new Error('detalle sin idVendedor/idComprador');
        return apiPost('/GasLP/AceptarRechazarCompras/Guardar_AceptarCompra',
          cuerpoGuardarAceptar(f, mc[1], mv[1]));
      })
      .then(function (res) {
        if (res.json && res.json.result === true) {
          /* Aceptar no define volumen: el entregado se captura al despachar.
             Marcar "0" aquí daba falsos positivos en toda aceptación. */
          return { ok: true, msg: '' };
        }
        return { ok: false, msg: (res.json && (res.json.mensaje || res.json.message)) || res.text.slice(0, 200) };
      });
  }

  function moduloAceptar(permiso) {
    /* El listado del permiso activo ya trae las solicitudes que le corresponden;
       GetRegistrosCompras no incluye idVendedor y permiso_Vendedor puede ser otro permiso. */
    return lote(listarAceptar, filtroSolicitadas, aceptarUna, 'Aceptando', 'Aceptar', permiso);
  }

  /* ============ MÓDULO: DESPACHAR ============ */
  function listarDespacho(permiso) {
    return apiPostDatos('/GasLP/Despacho/GetRegistrosComprasDespacho', 'idEstatus=-2')
      .then(function (res) {
        var data = (res.json && res.json.data) || [];
        if (data.length) return data;
        var textoPermiso = String(permiso && (permiso.permiso || permisoDeUrl(permiso.url)) || '').trim().toUpperCase();
        var respaldo = textoPermiso ? despachosFallback.filter(function (compra) {
          return String(compra.permiso_Vendedor || '').trim().toUpperCase() === textoPermiso;
        }) : despachosFallback;
        verboseLog('RESPALDO DESPACHO', { permiso: textoPermiso || 'actual', registros: respaldo.length });
        return respaldo;
      });
  }

  function despacharUna(f) {
    var veh = vehiculoActual();
    return apiPost('/GasLP/Despacho/VerificaRegistroCompra', cuerpoVerificaCompra(f.codigoRegistro))
      .then(function (v) {
        var j = v.json || {};
        var d = j.data || j;
        var dc = d.datosCompra;
        var ds = d.datosSuministrador;
        if (!dc) throw new Error('VerificaRegistroCompra sin datosCompra');
        if (!veh) throw new Error('No hay vehículo configurado: añade al menos uno en Ajustes antes de despachar.');
        var idActComp = pick(dc, [
          'idPermisoActividad_Comprador',
          'idPermisoActividadComprador',
          'idPermisoActividad',
          'idActComp',
          'idActividad',
          'idPermisoActividad_Vendedor',
          'idPermisoActividadVendedor'
        ]);
        return apiPost('/GasLP/Despacho/VerificaRegistroVehiculo2',
          'vehiculo=' + encodeURIComponent(veh.nombre || veh.placas) +
          '&CompradorId=' + dc.idComprador +
          '&idActComp=' + encodeURIComponent(idActComp) +
          '&idVendedor=' + dc.idVendedor +
          '&showIRE=false').then(function (vv) {
            var vvj = vv.json || {};
            var idVehiculo = vvj.idVehiculo ||
              (vvj.datos && vvj.datos.idVehiculo) ||
              (vvj.data && vvj.data.idVehiculo) ||
              (vvj.data && vvj.data.VehiculoId);
            if (!idVehiculo) throw new Error('VerificaRegistroVehiculo2 sin idVehiculo (' + vv.text.slice(0, 120) + ')');
            return { dc: dc, ds: ds, idVehiculo: idVehiculo };
          });
      })
      .then(function (ctx) {
        var dc = ctx.dc;
        var fd = fechaRegistroSQL(toISO(parseDia(f.fechaCompra || dc.fechaCompra)));
        var acuse = acuseDespacho(dc, ctx.ds, {
          fechaRegistro: fd,
          fechaDespacho: isoToDMA(fd.split(' ')[0]),
          codigo: f.codigoRegistro,
          volumen: dc.volumen_Solicitado,
          idVehiculo: ctx.idVehiculo,
          placas: veh.placas
        });
        var body = cuerpoDespacho({
          fechaRegistro: fd,
          idCompra: dc.idCompra,
          cantidadDespachada: dc.volumen_Solicitado,
          idVehiculo: ctx.idVehiculo,
          placas: veh.placas,
          codigoRegistro: f.codigoRegistro,
          idComprador: dc.idComprador,
          idVendedor: dc.idVendedor,
          acuse: acuse
        });
        return apiPost('/GasLP/Despacho/Guardar_CompraDespacho', body);
      })
      .then(function (res) {
        var j = res.json || {};
        if (j.result === true || j.success === true || j.result === 'true') {
          return { ok: true, msg: 'Vehículo ' + (veh.nombre || veh.placas) + ' · ' + veh.placas };
        }
        return { ok: false, msg: (j.mensaje || j.message) || res.text.slice(0, 200) };
      });
  }

  function moduloDespachar(permiso) {
    return lote(function () { return listarDespacho(permiso); }, function (f) {
      return filtroAceptadas(f) && esCompraDelPermiso(f, permiso, 'idVendedor');
    }, despacharUna, 'Despachando', 'Despachar', permiso);
  }

  /* ============ MÓDULO: RECEPCIONAR (+ cierre EsCierre) ============ */
  function listarRecepcion() { return datosDe('/GasLP/Recepcion/GetListaDespachoRecepcion'); }

  function recepcionarConCierre(it) {
    return recepcionarUna(it).then(function (r) {
      if (!r.ok || !CONFIG.CERRAR_AL_RECEPCIONAR) return r;
      if (!r.idCompra) {
        r.msg = 'sin idCompra, usar pestaña Cerrar';
        return r;
      }
      return cerrarEntrega({ idEntrega: r.idEntrega, codigo: r.codigo, idCompra: r.idCompra, base: '/GasLP/Recepcion/PaginaConfirmacion' })
        .then(function (c) {
          if (c.ok === false) r.ok = false;
          r.msg = 'cierre: ' + (c.ok ? 'OK' : 'FALLO ' + c.detalle);
          return r;
        });
    });
  }

  function confirmarRecepcionCero(it) {
    var codigo = (it && it.codigoRegistro) || 'sin folio';
    var win = typeof window !== 'undefined' ? window : globalThis;
    return !!win.confirm('La compra ' + codigo + ' no trae volumen despachado. Si continúas se recepcionará y cerrará con 0. ¿Registrarla así?');
  }

  function recepcionarUna(it) {
    return apiPost('/GasLP/Recepcion/AceptarRecepcion', 'idEntrega=' + it.idEntrega + '&CodigoRegistro=' + encodeURIComponent(it.codigoRegistro))
      .then(function (det) {
        var h = det.text;
        var volumen = volumenRecepcion(h, it);
        if (!volumen) {
          if (!confirmarRecepcionCero(it)) throw new Error('recepción cancelada: volumen 0');
          volumen = '0';
        }
        var placas = matchInput(h, 'idPlacas') || CONFIG.PLACAS;
        var idVehiculo = matchInput(h, 'idVehiculo') || it.idVehiculo || '';
        var numReg = matchInput(h, 'idNoRegistroCompra') || it.codigoRegistro;
        var fd = matchInput(h, 'fecha-despacho') || it.fechaDespacho;
        var fdISO = toISO(parseDia(fd));
        var fechaReg = fechaRegistroSQL(fdISO);
        var acuse = acuseRecepcion({
          permC: matchText(h, 'datos-comprador-permiso'),
          rsC: matchText(h, 'datos-comprador-razon-social'),
          dirC: matchText(h, 'datos-comprador-direccion'),
          permS: matchText(h, 'datos-suministrador-permiso'),
          rsS: matchText(h, 'datos-suministrador-razon-social'),
          dirS: matchText(h, 'datos-suministrador-direccion'),
          fechaRegistro: fechaReg,
          fechaRecepcion: isoToDMA(fdISO),
          numReg: numReg,
          volumen: volumen,
          idVehiculo: idVehiculo,
          placas: placas
        });
        var body = cuerpoRecepcion({
          idEntrega: it.idEntrega,
          fechaRegistro: fechaReg,
          volumen: volumen,
          codigoRegistro: it.codigoRegistro,
          idComprador: it.idComprador,
          idVendedor: it.idVendedor,
          acuse: acuse
        });
        return apiPost('/GasLP/Recepcion/Guardar_AceptarRecepcionRegistroDespacho', body)
          .then(function (res) {
            var j = res.json || {};
            if (j.result !== true) {
              return { ok: false, msg: (j.mensaje || j.message) || res.text.slice(0, 200), idCompra: j.idCompra };
            }
            var idCompra = String(j.idCompra || '').replace(/^"+|"+$/g, '').trim();
            if (idCompra && idCompra !== '0') {
              return { ok: true, msg: '', idCompra: idCompra, idEntrega: it.idEntrega, codigo: it.codigoRegistro };
            }
            return apiPost('/GasLP/Despacho/VerificaRegistroCompra',
              cuerpoVerificaCompra(it.codigoRegistro))
              .then(function (verificacion) {
                var datos = verificacion.json && verificacion.json.datosCompra;
                var recuperado = datos && datos.idCompra ? String(datos.idCompra) : '';
                verboseLog('ID COMPRA RECEPCION', { codigo: it.codigoRegistro, idCompra: recuperado || null });
                return { ok: true, msg: '', idCompra: recuperado || null, idEntrega: it.idEntrega, codigo: it.codigoRegistro };
              });
          });
      });
  }

  function moduloRecepcionar(permiso) {
    return lote(listarRecepcion, function (it) {
      return filtroRecepcion(it, permiso);
    }, recepcionarConCierre, 'Recepcionando', 'Recepcionar', permiso);
  }

  /* ============ MÓDULO: LISTAR TODO ============ */
  function moduloListarTodo(permiso) {
    return apiPostDatos('/GasLP/Compras/GetRegistrosCompras', 'idEstatus=-1').then(function (res) {
      var data = (res.json && res.json.data) || [];
      actualizarFiltroPermisos(data);
      var cand = data.filter(function (c) { return esCompraVisible(c, 'listado'); });
      progAdd(cand.length);
      cand.forEach(function (c) {
        agregarCandidato(c, permiso);
        progStep(c.codigoRegistro + ' · ' + (c.estatus || c.idEstatus));
      });
      progRender(cand.length ? cand.length + ' compra' + (cand.length > 1 ? 's' : '') + ' en rango.' : 'Sin resultados.');
    }).catch(function (e) { progRender('ERROR: ' + e.message); });
  }

  /* ============ MÓDULO: FACTURAS DE TRASPASO ============ */
  var facturasCandidatas = [];
  var ESTADO_FACTURA = {
    pendiente: 'Traspaso pendiente',
    'sin-nodo': 'Sin traspaso pendiente',
    abierta: 'Abierta'
  };

  function listarNodosFacturasTraspaso() {
    return getJsonDatos('/GasLP/Facturas/GetNodosDespachosSinFactura?traspaso=true');
  }

  /* Estado de una compra en la lista de facturas; `referencia` es el nodo de factura o null. */
  function clasificarFactura(compra, referencia) {
    var cerrada = Number(compra && compra.idEstatus) === 2 || String(compra && compra.fechaCierre || '').trim() !== '';
    if (!cerrada) return 'abierta';
    return referencia ? 'pendiente' : 'sin-nodo';
  }

  function agregarFacturaCandidata(compra, permiso, referencia) {
    for (var i = 0; i < facturasCandidatas.length; i++) {
      if (String(facturasCandidatas[i].compra.idCompra) === String(compra.idCompra)) return i;
    }
    facturasCandidatas.push({ compra: compra, permisoUrl: permiso ? permiso.url : null, referencia: referencia || null });
    var idx = facturasCandidatas.length - 1;
    filaCompra(compra, idx, 'acs-factura-check', { estado: ESTADO_FACTURA[clasificarFactura(compra, referencia)] });
    return idx;
  }

  function marcarFilaFactura(idx, ok) {
    var ch = document.querySelector('#acs-tabla-facturas .acs-factura-check[data-idx="' + idx + '"]');
    if (!ch) return;
    ch.checked = false;
    ch.disabled = true;
    var tr = ch.closest('tr');
    if (tr) tr.classList.add(ok ? 'acs-factura-ok' : 'acs-fail');
  }

  function comprasCerradas(permiso) {
    return fetch('/GasLP/Compras/Index', { credentials: 'same-origin' })
      .then(function () { return apiPostDatos('/GasLP/Compras/GetRegistrosCompras', 'idEstatus=-1'); })
      .then(function (res) {
        var data = (res.json && res.json.data) || [];
        actualizarFiltroPermisos(data);
        return data.filter(function (c) {
          return esCompraVisible(c, 'facturas') && esCompraDelPermiso(c, permiso, 'idComprador');
        });
      });
  }

  function moduloFacturas(permiso) {
    return comprasCerradas(permiso).then(function (cand) {
      return fetch('/GasLP/Facturas/Index', { credentials: 'same-origin' })
        .then(listarNodosFacturasTraspaso)
        .then(function (nodos) {
          var pendientes = 0;
          cand.forEach(function (c) {
            var ref = buscarNodoFactura(c, nodos);
            agregarFacturaCandidata(c, permiso, ref);
            if (ref) pendientes++;
          });
          progRender('Facturas: ' + cand.length + ' compra(s) en rango, ' + pendientes + ' con traspaso pendiente.');
        });
    }).catch(function (e) { progRender('ERROR: ' + e.message); });
  }

  function escanearFacturas() {
    return runModulo('Facturas', moduloFacturas, '/GasLP/Compras/Index', true);
  }

  function descargarFormatosRango() {
    var ok = 0;
    var sinVolumen = 0;
    function moduloDescarga(permiso) {
      return comprasCerradas(permiso).then(function (cand) {
        cand = cand.filter(function (c) {
          if (clasificarFactura(c, null) === 'abierta') return false;
          /* Cerrada sin volumen entregado: no se ha recepcionado, no hay traspaso que imprimir. */
          if (!(volumenKg(c) > 0)) { sinVolumen++; return false; }
          return true;
        });
        progAdd(cand.length);
        return secuencia(cand, function (c) {
          var idx = agregarFacturaCandidata(c, permiso);
          progRender('Generando formato · ' + c.codigoRegistro + '...');
          var pdfOk = false;
          try { pdfOk = descargarFormato(c) !== false; } catch (e) { verboseLog('ERROR FORMATO', { registro: c.codigoRegistro, error: e.message }); }
          marcarFilaFactura(idx, pdfOk);
          if (pdfOk) ok++;
          progStep((pdfOk ? 'PDF guardado · ' : 'FALLO PDF · ') + c.codigoRegistro);
        });
      }).catch(function (e) { verboseLog('ERROR MODULO DESCARGA', { error: e.message }); progRender('ERROR: ' + e.message); });
    }
    return runModulo('Formatos', moduloDescarga, '/GasLP/Compras/Index', true).then(function () {
      if (!STOP) {
        progRender('✔ Descarga terminada · ' + ok + ' formato(s) guardado(s)' +
          (sinVolumen ? ' · ' + sinVolumen + ' sin volumen entregado (no recepcionadas)' : '') + '.');
      }
    });
  }

  function subirFacturasSeleccionadas() {
    var checks = Array.prototype.slice.call(document.querySelectorAll('.acs-factura-check:checked'));
    if (!checks.length) { progRender('Selecciona traspasos para subir.'); return Promise.resolve(); }
    progReset();
    progAdd(checks.length);
    return secuencia(checks, function (ch) {
      var item = facturasCandidatas[+ch.dataset.idx];
      if (!item) { progStep('Registro no disponible'); return; }
      if (!item.referencia) {
        progStep('Omitida · sin traspaso pendiente · ' + item.compra.codigoRegistro);
        return;
      }
      if (clasificarFactura(item.compra, item.referencia) !== 'pendiente') {
        progStep('Omitida · compra no cerrada · ' + item.compra.codigoRegistro);
        return;
      }
      progRender('Subiendo ' + item.compra.codigoRegistro + '...');
      return (item.permisoUrl ? cambiarPermiso({ url: item.permisoUrl }) : Promise.resolve())
        .then(function () { return subirFormatoTraspaso(item.compra); })
        .then(function () {
          marcarFilaFactura(+ch.dataset.idx, true);
          progStep('Traspaso subido · ' + item.compra.codigoRegistro);
        })
        .catch(function (e) { progStep('FALLO · ' + item.compra.codigoRegistro + (e.message ? ' · ' + e.message : '')); });
    });
  }

  /* ============ MÓDULO: CERRAR ============ */
  var candidatos = [];

  function moduloCerrar(permiso) {
    return apiPostDatos('/GasLP/Compras/GetRegistrosCompras', 'idEstatus=-2').then(function (res) {
      var data = (res.json && res.json.data) || [];
      actualizarFiltroPermisos(data);
      var cand = data.filter(function (c) {
        return filtroCerrables(c) && esCompraDelPermiso(c, permiso, 'idComprador');
      });
      progAdd(cand.length);
      cand.forEach(function (c) { agregarCandidato(c, permiso); });
      progRender(cand.length ? 'Compra del dia ' + cand[0].fechaCompra + ' · ' + cand.length + ' pendiente' + (cand.length > 1 ? 's' : '') : 'Sin compras sin cerrar.');
    }).catch(function (e) { progRender('ERROR: ' + e.message); });
  }

  function agregarCandidato(c, permiso) {
    if (candidatos.some(function (x) { return x.idCompra === c.idCompra; })) return;
    candidatos.push({ compra: c, idCompra: c.idCompra, permisoUrl: permiso ? permiso.url : null });
    filaCompra(c, candidatos.length - 1, 'acs-cand-check', { motivo: true });
  }

  function marcarFilaCierre(tr, msg) {
    if (!tr) return;
    tr.classList.toggle('acs-fail', !!msg);
    var el = tr.querySelector('.acs-motivo-msg');
    if (el) el.textContent = msg || '';
  }

  function cerrarConFormato(c, motivo, tr) {
    return cerrarCompraManual({ idCompra: c.idCompra, codigo: c.codigoRegistro, motivo: motivo || '' }).then(function (r) {
      if (!r.ok) { marcarFilaCierre(tr, r.msg); progStep('FALLO ' + r.msg + ' · ' + c.codigoRegistro); return false; }
      marcarFilaCierre(tr, '');
      try { descargarFormato(c); } catch (e) {}
      return subirFormatoTraspaso(c).then(function () {
        progStep('Cerrada + PDF + traspaso subido · ' + c.codigoRegistro);
        return true;
      }, function () {
        progStep('Cerrada + PDF; traspaso pendiente · ' + c.codigoRegistro);
        return true;
      });
    }).catch(function (e) { marcarFilaCierre(tr, e.message); progStep('ERROR · ' + c.codigoRegistro + ' · ' + e.message); return false; });
  }

  function cerrarTodas(permiso) {
    return apiPostDatos('/GasLP/Compras/GetRegistrosCompras', 'idEstatus=-1').then(function (res) {
      var data = (res.json && res.json.data) || [];
      actualizarFiltroPermisos(data);
      var cand = data.filter(function (c) {
        return filtroCerrables(c) && esCompraDelPermiso(c, permiso, 'idComprador');
      });
      progAdd(cand.length);
      progRender('Cerrando ' + cand.length + '...');
      var ok = 0;
      return secuencia(cand, function (c) {
        return cerrarConFormato(c).then(function (r) { if (r) ok++; });
      }).then(function () { return { cerradas: ok, formatos: ok }; });
    });
  }

  function cerrarSeleccionadas() {
    var checks = Array.prototype.slice.call(document.querySelectorAll('.acs-cand-check:checked'));
    if (!checks.length) { progRender('Selecciona compras para cerrar.'); return Promise.resolve(); }
    progReset();
    progAdd(checks.length);
    var items = checks.map(function (ch) {
      var idx = +ch.dataset.idx;
      var input = document.querySelector('.acs-motivo[data-idx="' + idx + '"]');
      return { c: candidatos[idx], motivo: input ? input.value : '', tr: ch.closest('tr') };
    }).filter(function (it) { return it.c && it.c.idCompra; });
    return secuencia(items, function (it) {
      return (it.c.permisoUrl ? cambiarPermiso({ url: it.c.permisoUrl }) : Promise.resolve())
        .then(function () { return cerrarConFormato(it.c.compra, it.motivo, it.tr); });
    });
  }

  /* ============ TABLA ============ */
  function filaCompra(c, idx, clase, opts) {
    opts = opts || {};
    var estatusTxt = c.estatus || (Number(c.idEstatus) === 1 ? 'Aceptada' : Number(c.idEstatus) === 0 ? 'Solicitada' : String(c.idEstatus));
    var tr = document.createElement('tr');
    tr.tabIndex = 0;
    tr.setAttribute('aria-selected', 'true');

    // Rechazada o volumen que no cuadra: la fila va en rojo y negrita.
    // Aceptada con entregado 0 es lo normal: el volumen llega al despachar.
    var solicitado = numeroPositivo(c.volumen_Solicitado);
    var entregado = numeroPositivo(c.volumen_Entregado);
    var rechazada = /rechaz/i.test(String(c.estatus || ''));
    var volumenIncoherente = solicitado > 0 && entregado > 0 && solicitado !== entregado;
    if (rechazada || volumenIncoherente) tr.classList.add('acs-problema');

    var tdCheck = document.createElement('td');
    var chk = document.createElement('input');
    chk.type = 'checkbox';
    chk.checked = true;
    chk.className = clase;
    chk.setAttribute('data-idx', String(idx));
    tdCheck.appendChild(chk);
    tr.appendChild(tdCheck);

    tr.appendChild(celdaTexto(c.codigoRegistro));
    tr.appendChild(celdaTexto(estatusTxt));
    tr.appendChild(celdaTexto((c.volumen_Solicitado || '?') + ' / ' + (c.volumen_Entregado || '?')));
    tr.appendChild(celdaTexto(c.fechaCompra || ''));
    tr.appendChild(celdaTexto(c.permiso_Vendedor || ''));

    if (opts.motivo) {
      var tdMotivo = document.createElement('td');
      var input = document.createElement('input');
      input.type = 'text';
      input.className = 'acs-motivo';
      input.setAttribute('data-idx', String(idx));
      input.setAttribute('aria-label', 'Motivo de cierre');
      input.placeholder = 'Mínimo 5 caracteres';
      var msg = document.createElement('span');
      msg.className = 'acs-motivo-msg';
      msg.setAttribute('role', 'alert');
      tdMotivo.appendChild(input);
      tdMotivo.appendChild(msg);
      tr.appendChild(tdMotivo);
    }
    if (opts.estado) tr.appendChild(celdaTexto(opts.estado, 'acs-fact-estado'));

    var tb = tbodyActivo() || document.querySelector('.acs-tabla-sec tbody');
    if (tb) tb.appendChild(tr);
    actualizarResumen();
    return tr;
  }

  /* Celda de texto plano: los datos de la API nunca se interpretan como HTML. */
  function celdaTexto(texto, clase) {
    var td = document.createElement('td');
    if (clase) td.className = clase;
    td.textContent = texto == null ? '' : String(texto);
    return td;
  }

  /* Fila a la que salta el teclado; -1 = tecla no manejada. */
  function filaDestino(idx, total, tecla) {
    if (!total || idx < 0) return -1;
    if (tecla === 'ArrowDown') return Math.min(idx + 1, total - 1);
    if (tecla === 'ArrowUp') return Math.max(idx - 1, 0);
    if (tecla === 'Home') return 0;
    if (tecla === 'End') return total - 1;
    return -1;
  }

  /* Código visible del permiso (LP/…); el id interno solo como respaldo. */
  function nombrePermiso(p) { return p ? (p.codigo || p.id) : ''; }

  function nuevaFila(modulo, permiso, registro) {
    var tr = document.createElement('tr');
    tr.innerHTML = '<td>' + modulo + '</td><td>' + (permiso ? nombrePermiso(permiso) : 'actual') + '</td><td>' + registro + '</td>' +
      '<td class="acs-est pend">…</td><td class="acs-det"></td>';
    var tb = tbodyActivo() || document.querySelector('.acs-tabla-sec tbody');
    if (tb) tb.appendChild(tr);
    var est = tr.querySelector('.acs-est');
    var det = tr.querySelector('.acs-det');
    return {
      tr: tr,
      set: function (e, d) {
        est.textContent = e;
        est.className = 'acs-est ' + (e === 'OK' ? 'ok' : e === 'FALLO' ? 'fail' : 'pend');
        det.textContent = d || '';
      }
    };
  }

  function limpiarTabla(tab) {
    /* Sin argumento limpia todas las tablas de la sección activa. */
    var sels = tab ? ['#acs-tabla-' + (TABLA_POR_TAB[tab] || tab) + ' tbody'] :
      ['#acs-tabla-inicio tbody', '#acs-tabla-aceptar tbody', '#acs-tabla-cerrar tbody', '#acs-tabla-facturas tbody'];
    sels.forEach(function (s) { var el = document.querySelector(s); if (el) el.innerHTML = ''; });
    candidatos = [];
    facturasCandidatas = [];
    actualizarResumen();
  }

  function espera() {
    return new Promise(function (res) { setTimeout(res, CONFIG.DELAY_MS); });
  }

  /* ============ ORQUESTADOR ============ */
  function runModulo(nombre, fn, contextUrl, forzar) {
    STOP = false;
    return (contextUrl ? fetch(contextUrl, { credentials: 'same-origin' }) : Promise.resolve()).then(function () {
      // Despachar y Recepcionar no deben borrar la lista ni sus selecciones al iniciar.
      if (nombre !== 'Despachar' && nombre !== 'Recepcionar') limpiarTabla(tabActiva);
      progReset();
      progRender('Iniciando ' + nombre + ' | ' + CONFIG.DESDE + ' a ' + CONFIG.HASTA);
      verboseLog('MODULO', { nombre: nombre, desde: CONFIG.DESDE, hasta: CONFIG.HASTA, permiso: CONFIG.PERMISO_FILTRO || 'Todos' });
      if (!forzar && !CONFIG.RECORRER_PERMISOS && nombre !== 'Despachar') {
        return fn(null).then(function () { progRender('✔ Módulo ' + nombre + ' terminado.'); });
      }
      var obtener = nombre === 'Despachar' ? obtenerPermisosDespacho : obtenerPermisos;
      return obtener().then(function (perms) {
        if (!perms.length) {
          return fn(null).then(function () { progRender('✔ Módulo ' + nombre + ' terminado (permiso actual).'); });
        }
        progRender('Permisos: ' + perms.map(function (p) { return p.id; }).join(', '));
        return secuencia(perms, function (p) {
          progRender('── Permiso ' + nombrePermiso(p) + ' ──');
          return cambiarPermiso(p).then(function () { return fn(p); });
        }).then(function () { progRender('✔ Módulo ' + nombre + ' terminado.'); });
      });
    });
  }

  function ejecutarActivo() {
    STOP = false;
    var tab = tabActiva;
    var trabajos = {
      inicio: flujoCompleto,
      aceptar: function () { return runModulo('Aceptar', moduloAceptar, '/GasLP/AceptarRechazarCompras/Index'); },
      despachar: function () { return runModulo('Despachar', moduloDespachar, '/GasLP/Despacho/Index'); },
      recepcionar: function () { return runModulo('Recepcionar', moduloRecepcionar, '/GasLP/Recepcion/Index'); },
      facturas: escanearFacturas,
      cerrar: function () { return runModulo('Cerrar', moduloCerrar, '/GasLP/Compras/Index'); }
    };
    Promise.resolve((trabajos[tab] || flujoCompleto)()).then(function () {
      if (tab === 'cerrar' && !STOP) progRender('Listo. Selecciona y usa "Cerrar seleccionadas".');
    }).catch(function (e) {
      verboseLog('ERROR MODULO', { modulo: tab, error: e.message, stack: e.stack });
      progRender('ERROR ' + tab + ': ' + e.message);
    });
  }

  function flujoCompleto() {
    STOP = false;
    progReset();
    var total = { cerradas: 0, formatos: 0 };
    var PASOS = [
      ['Aceptar', function () {
        return lote(listarAceptar, filtroSolicitadas, aceptarUna, 'Aceptando');
      }, '/GasLP/AceptarRechazarCompras/Index'],
      ['Despachar', function (permiso) {
        return lote(function () { return listarDespacho(permiso); }, function (f) {
          return filtroAceptadas(f) && esCompraDelPermiso(f, permiso, 'idVendedor');
        }, despacharUna, 'Despachando');
      }, '/GasLP/Despacho/Index'],
      ['Recepcionar', function (permiso) {
        return lote(listarRecepcion, function (it) {
          return filtroRecepcion(it, permiso);
        }, recepcionarConCierre, 'Recepcionando');
      }, '/GasLP/Recepcion/Index'],
      ['Cerrar', cerrarTodas, '/GasLP/Compras/Index']
    ];

    function pipeline(permiso) {
      var seq = Promise.resolve();
      PASOS.forEach(function (p) {
        seq = seq.then(function () {
          if (STOP) return;
          progRender(p[0] + '...');
          return fetch(p[2], { credentials: 'same-origin' })
            .then(function () { return p[1](permiso); })
            .then(function (r) {
              if (r && r.cerradas) total.cerradas += r.cerradas;
              if (r && r.formatos) total.formatos += r.formatos;
              if (!STOP) progRender(p[0] + ' OK.');
              return espera();
            });
        });
      });
      return seq;
    }

    function fin(extra) {
      if (!STOP) progRender('Terminado' + (extra || '') + '. Cerradas: ' + total.cerradas + '. Formatos: ' + total.formatos + '.');
    }

    if (!CONFIG.RECORRER_PERMISOS) return pipeline(null).then(function () { fin(); });
    return obtenerPermisos().then(function (perms) {
      if (!perms.length) return pipeline(null).then(function () { fin(); });
      progRender('Permisos: ' + perms.map(function (p) { return p.id; }).join(', '));
      return secuencia(perms, function (p) {
        progRender('── Permiso ' + p.id + ' ──');
        return cambiarPermiso(p).then(function () { return pipeline(p); });
      }).then(function () { fin(' (' + perms.length + ' permisos)'); });
    });
  }

  /* ============ UI ============ */
  var tabActiva = 'inicio';
  /* Tabla activa según tab; cada sección tiene su propio tbody. */
  var TABLA_POR_TAB = {
    inicio: 'inicio', aceptar: 'aceptar', despachar: 'aceptar',
    recepcionar: 'aceptar', cerrar: 'cerrar', facturas: 'facturas'
  };
  function tablaActiva() { return 'acs-tabla-' + (TABLA_POR_TAB[tabActiva] || 'inicio'); }
  function tbodyActivo() { return document.querySelector('#' + tablaActiva() + ' tbody'); }

  function buildUI() {
    cargarUI();
    tabActiva = UI_STATE.tab;
    var panel = document.createElement('div');
    panel.id = 'acs-side';
    panel.innerHTML =
      '<div id="acs-topbar">' +
      '  <label for="acs-desde">Desde</label><input type="date" id="acs-desde" value="' + CONFIG.DESDE + '" title="Fecha de compra; en Recepcionar es la fecha de despacho">' +
      '  <label for="acs-hasta">Hasta</label><input type="date" id="acs-hasta" value="' + CONFIG.HASTA + '" title="Fecha de compra; en Recepcionar es la fecha de despacho">' +
      '  <label for="acs-permiso">Permiso</label><select id="acs-permiso" title="Permiso vendedor; Todos = sin filtro"><option value="">Todos los permisos</option></select>' +
      '  <span id="acs-vehiculo-wrap" style="display:none"><label for="acs-vehiculo">Vehículo</label><select id="acs-vehiculo" title="Vehículo que despacha"></select></span>' +
      '  <label class="acs-opt" title="Recorre cada permiso de la sesión en lugar de solo el actual"><input type="checkbox" id="acs-permisos" ' + (CONFIG.RECORRER_PERMISOS ? 'checked' : '') + '> Recorrer permisos</label>' +
      '</div>' +
      '<ul id="acs-tabs" role="tablist">' +
      '  <li data-tab="inicio" class="on" role="tab" aria-selected="true">Inicio</li>' +
      '  <li data-tab="aceptar" role="tab">Aceptar</li>' +
      '  <li data-tab="despachar" role="tab">Despachar</li>' +
      '  <li data-tab="recepcionar" role="tab">Recepcionar</li>' +
      '  <li data-tab="cerrar" role="tab">Cerrar</li>' +
      '  <li data-tab="facturas" role="tab">Facturas</li>' +
      '</ul>' +
      '<div id="acs-body">' +
      '  <div class="acs-pane" id="acs-pane-inicio"></div>' +
      '  <div class="acs-pane" id="acs-pane-aceptar" style="display:none">Acepta compras <b>Solicitadas</b> en el rango de fechas.</div>' +
      '  <div class="acs-pane" id="acs-pane-despachar" style="display:none">Despacha compras <b>Aceptadas</b> con el vehículo elegido en la barra superior.</div>' +
      '  <div class="acs-pane" id="acs-pane-recepcionar" style="display:none">Recepciona entregas <b>En tránsito</b>. Si está activo, cierra la compra al recepcionar.</div>' +
      '  <div class="acs-pane" id="acs-pane-cerrar" style="display:none">Lista compras <b>Aceptadas</b> sin cerrar. Selecciona y usa <b>Cerrar seleccionadas</b>.</div>' +
      '  <div class="acs-pane" id="acs-pane-facturas" style="display:none"><div>Sube formatos de traspaso de compras cerradas sin factura y descarga los formatos PDF de las compras cerradas dentro del rango.</div></div>' +
      '  <div id="acs-facturas-acciones" style="display:none">' +
      '    <label class="acs-opt" title="Lista también compras abiertas dentro del rango"><input type="checkbox" id="acs-fact-no-cerradas" ' + (CONFIG.INCLUIR_NO_CERRADAS_FACT ? 'checked' : '') + '> Incluir compras no cerradas</label>' +
      '    <button id="acs-refrescar-facturas" class="acs-btn"><i class="fa-solid fa-rotate"></i> Actualizar</button>' +
      '    <button id="acs-subir-facturas" class="acs-btn"><i class="fa-solid fa-cloud-arrow-up"></i> Subir</button>' +
      '    <button id="acs-descargar-formatos" class="acs-btn"><i class="fa-solid fa-file-arrow-down"></i> Descargar PDFs</button>' +
      '    <button id="acs-detener-facturas" class="acs-btn"><i class="fa-solid fa-stop"></i> Detener</button>' +
      '  </div>' +
      '  <div id="acs-acciones">' +
      '    <button id="acs-ejecutar" class="acs-btn acs-btn-principal"><i class="fa-solid fa-play"></i> Procesar todo el rango</button>' +
      '    <button id="acs-detener" class="acs-btn">Detener</button>' +
      '    <button id="acs-refrescar" class="acs-btn">Actualizar lista</button>' +
      '    <button id="acs-cerrar-sel" class="acs-btn">Cerrar seleccionadas</button>' +
      '    <button id="acs-formato-sel" class="acs-btn"><i class="fa-solid fa-file-pdf"></i> Generar PDFs</button>' +
      '  </div>' +
      '  <div id="acs-status" role="status" aria-live="polite">Listo.</div>' +
      '  <div id="acs-prog"><div id="acs-bar-fill"></div><span id="acs-prog-text">0 / 0</span></div>' +
      '  <div id="acs-summary">0 visibles · 0 de 0 seleccionadas</div>' +
      '  <div id="acs-tabla-wrap">' +
      '    <table id="acs-tabla-inicio" class="acs-tabla-sec"><thead id="acs-thead-inicio"></thead><tbody></tbody></table>' +
      '    <table id="acs-tabla-aceptar" class="acs-tabla-sec" style="display:none"><thead id="acs-thead-aceptar"></thead><tbody></tbody></table>' +
      '    <table id="acs-tabla-cerrar" class="acs-tabla-sec" style="display:none"><thead id="acs-thead-cerrar"></thead><tbody></tbody></table>' +
      '    <table id="acs-tabla-facturas" class="acs-tabla-sec" style="display:none"><thead id="acs-thead-facturas"></thead><tbody></tbody></table>' +
      '  </div>' +
      '</div>';
    var hubPane = ET.ui.tab('acs', 'ACS', 10, 470);
    hubPane.appendChild(panel);

    function pintarVehiculos() {
      var lista = vehiculosDisponibles();
      var sel = panel.querySelector('#acs-vehiculo');
      var wrap = panel.querySelector('#acs-vehiculo-wrap');
      if (!sel || !wrap) return;
      var previo = sel.value;
      sel.innerHTML = lista.map(function (v) {
        return '<option value="' + escaparAtributo(v.placas) + '">' +
          escaparHtml((v.nombre ? v.nombre + ' — ' : '') + v.placas) + '</option>';
      }).join('');
      if (lista.some(function (v) { return v.placas === previo; })) sel.value = previo;
      wrap.style.display = lista.length > 1 ? 'inline-flex' : 'none';
    }
    pintarVehiculos();

    var fa = document.createElement('link');
    fa.rel = 'stylesheet';
    fa.href = 'https://cdnjs.cloudflare.com/ajax/libs/font-awesome/6.5.1/css/all.min.css';
    document.head.appendChild(fa);

    var BOTONES = {
      inicio: [null, null, 0, 1, 1, 0, 1],
      aceptar: ['<i class="fa-solid fa-check"></i> Aceptar pendientes', 'principal', 1, 1, 0, 0, 0],
      despachar: ['<i class="fa-solid fa-truck"></i> Despachar pendientes', 'principal', 1, 1, 0, 0, 0],
      recepcionar: ['<i class="fa-solid fa-box"></i> Recepcionar pendientes', 'principal', 1, 1, 0, 0, 0],
      cerrar: ['<i class="fa-solid fa-rotate"></i> Actualizar lista', '', 1, 0, 0, 1, 1],
      facturas: [null, null, 0, 1, 0, 0, 0]
    };
    var IDS_BOTON = ['ejecutar', 'detener', 'refrescar', 'cerrar-sel', 'formato-sel'];

    function actualizarBotones(tab) {
      var cfg = BOTONES[tab] || BOTONES.inicio;
      for (var i = 0; i < IDS_BOTON.length; i++) {
        var el = panel.querySelector('#acs-' + IDS_BOTON[i]);
        if (el) el.style.display = cfg[i + 2] ? 'inline-block' : 'none';
      }
      if (cfg[0]) {
        var ejecutar = panel.querySelector('#acs-ejecutar');
        if (ejecutar) {
          ejecutar.innerHTML = cfg[0];
          ejecutar.className = cfg[1] ? 'acs-btn acs-btn-principal' : 'acs-btn';
        }
      }
      /* Cabeceras: cada tabla tiene su propio thead. */
      var tablaId = TABLA_POR_TAB[tab] || 'inicio';
      var extra = tab === 'facturas' ? '<th>Factura</th>' : tab === 'cerrar' ? '<th>Motivo de cierre</th>' : '';
      var theadCompras = '<tr><th></th><th>Registro</th><th>Estatus</th><th>Volumen</th><th>Fecha</th><th>Permiso</th>' + extra + '</tr>';
      var theadAcciones = '<tr><th>Módulo</th><th>Permiso</th><th>Registro</th><th>Estado</th><th>Detalle</th></tr>';
      var thead = panel.querySelector('#acs-thead-' + tablaId);
      if (thead) thead.innerHTML = (tab === 'inicio' || tab === 'cerrar' || tab === 'facturas') ? theadCompras : theadAcciones;
      /* Mostrar solo la tabla del tab activo. */
      var tablas = panel.querySelectorAll('.acs-tabla-sec');
      for (var t = 0; t < tablas.length; t++) {
        tablas[t].style.display = tablas[t].id === 'acs-tabla-' + tablaId ? 'table' : 'none';
      }
      panel.querySelector('#acs-acciones').style.display = tab === 'facturas' ? 'none' : 'grid';
      panel.querySelector('#acs-facturas-acciones').style.display = tab === 'facturas' ? 'flex' : 'none';
    }

    var tabs = panel.querySelectorAll('#acs-tabs li');
    var panes = panel.querySelectorAll('.acs-pane');

    function setTab(tab, guardar) {
      tabActiva = tab;
      for (var i = 0; i < tabs.length; i++) {
        var on = tabs[i].dataset.tab === tab;
        tabs[i].className = on ? 'on' : '';
        tabs[i].setAttribute('aria-selected', on ? 'true' : 'false');
      }
      for (var k = 0; k < panes.length; k++) panes[k].style.display = panes[k].id === 'acs-pane-' + tab ? 'block' : 'none';
      if (tab === 'despachar') pintarVehiculos();
      actualizarBotones(tab);
      if (guardar) guardarUI();
    }

    for (var i = 0; i < tabs.length; i++) {
      (function (li) { li.addEventListener('click', function () { setTab(li.dataset.tab, true); }); })(tabs[i]);
    }

    panel.querySelector('#acs-ejecutar').addEventListener('click', ejecutarActivo);
    panel.querySelector('#acs-detener').addEventListener('click', detener);
    panel.querySelector('#acs-refrescar').addEventListener('click', function () {
      runModulo('Lista', moduloListarTodo, '/GasLP/Compras/Index', true).then(function () {
        if (!STOP) progRender(candidatos.length + ' compras listadas en total.');
      });
    });
    panel.querySelector('#acs-refrescar-facturas').addEventListener('click', function () {
      escanearFacturas().then(function () {
        if (!STOP) progRender(facturasCandidatas.length + ' compra(s) en la lista de facturas.');
      });
    });
    panel.querySelector('#acs-fact-no-cerradas').addEventListener('change', function () {
      CONFIG.INCLUIR_NO_CERRADAS_FACT = this.checked;
      guardarConfig();
      escanearFacturas().then(function () {
        if (!STOP) progRender(facturasCandidatas.length + ' compra(s) en la lista de facturas.');
      });
    });
    panel.querySelector('#acs-subir-facturas').addEventListener('click', function () {
      subirFacturasSeleccionadas().then(function () {
        if (!STOP) progRender('Subida de traspasos terminada.');
      });
    });
    panel.querySelector('#acs-descargar-formatos').addEventListener('click', function () {
      descargarFormatosRango();
    });
    panel.querySelector('#acs-detener-facturas').addEventListener('click', detener);
    var tablaWrap = panel.querySelector('#acs-tabla-wrap');
    function filasConCheckbox() {
      var tb = tbodyActivo();
      return tb ? Array.prototype.slice.call(tb.querySelectorAll('tr')).filter(function (tr) {
        return tr.querySelector('input[type="checkbox"]');
      }) : [];
    }
    tablaWrap.addEventListener('change', function (ev) {
      var tr = ev.target.closest('tr');
      if (tr && ev.target.type === 'checkbox') tr.setAttribute('aria-selected', ev.target.checked ? 'true' : 'false');
      actualizarResumen();
    });
    tablaWrap.addEventListener('keydown', function (ev) {
      var tr = ev.target.closest('tr');
      if (!tr) return;
      var filasVisibles = filasConCheckbox();
      var idx = filasVisibles.indexOf(tr);
      if (idx === -1) return;
      if ((ev.key === ' ' || ev.key === 'Spacebar') && ev.target.tagName !== 'INPUT') {
        ev.preventDefault();
        var ch = tr.querySelector('input[type="checkbox"]');
        if (ch && !ch.disabled) {
          ch.checked = !ch.checked;
          ch.dispatchEvent(new Event('change', { bubbles: true }));
        }
        return;
      }
      if (ev.target.tagName === 'INPUT' && ev.target.type !== 'checkbox') return;
      var destino = filaDestino(idx, filasVisibles.length, ev.key);
      if (destino < 0) return;
      ev.preventDefault();
      filasVisibles[destino].focus();
    });
    panel.querySelector('#acs-cerrar-sel').addEventListener('click', function () {
      STOP = false;
      cerrarSeleccionadas().then(function () { progRender('Cierres terminados.'); });
    });
    panel.querySelector('#acs-formato-sel').addEventListener('click', function () {
      if (tabActiva === 'inicio') {
        if (!candidatos.length) { progRender('Actualiza la lista primero.'); return; }
        candidatos.forEach(function (c) { try { descargarFormato(c.compra); } catch (e) {} });
        progRender(candidatos.length + ' formato(s) generado(s).');
        return;
      }
      var checks = Array.prototype.slice.call(document.querySelectorAll('.acs-cand-check:checked'));
      if (!checks.length) { progRender('Selecciona compras.'); return; }
      checks.forEach(function (ch) {
        var c = candidatos[+ch.dataset.idx];
        if (c) { try { descargarFormato(c.compra); } catch (e) {} }
      });
      progRender(checks.length + ' formato(s) generado(s).');
    });

    function aplicarUI() {
      setTab(tabActiva, false);
    }

    panel.querySelector('#acs-permisos').addEventListener('change', function () { CONFIG.RECORRER_PERMISOS = this.checked; guardarConfig(); });
    panel.querySelector('#acs-permiso').addEventListener('change', function () { CONFIG.PERMISO_FILTRO = this.value; guardarConfig(); });

    var CAMPOS = { 'acs-desde': 'DESDE', 'acs-hasta': 'HASTA' };
    Object.keys(CAMPOS).forEach(function (id) {
      panel.querySelector('#' + id).addEventListener('change', function () {
        /* Desde siempre lunes, hasta siempre domingo: se ajusta a la semana elegida. */
        if (id === 'acs-desde' && this.value) this.value = semanaDe(this.value).lunes;
        if (id === 'acs-hasta' && this.value) this.value = semanaDe(this.value).domingo;
        CONFIG[CAMPOS[id]] = this.value;
        guardarConfig();
      });
    });
    progRender('Listo.');
    aplicarUI();
  }

  /* ============ CSS ============ */
  /* house-ui (skills/house-ui/tokens.css): Geist Pixel 400, plano, esquinas rectas, paleta --ui-*.
     Tokens copiados aquí porque el userscript no puede cargar un CSS local. */
  if (typeof document !== 'undefined' && ET.ui) ET.ui.style(
    '#acs-side{' +
    'position:static;width:auto;min-height:100%;display:flex;flex-direction:column;background:var(--ui-bg);color:var(--ui-fg);font-family:var(--ui-font);font-weight:400;font-size:14px;line-height:1.43;}' +
    '#acs-side *{box-sizing:border-box;}' +
    '#acs-tabs{list-style:none;margin:-10px -15px 0 -10px;padding:0;display:flex;flex-wrap:wrap;overflow-x:visible;background:var(--ui-bg);border-bottom:1px solid var(--ui-border-strong);}' +
    '#acs-tabs li{flex:0 0 auto;padding:8px 8px;cursor:pointer;color:var(--ui-muted);font-size:11px;font-weight: 400;text-transform:uppercase;letter-spacing:.02em;border-bottom:2px solid transparent;transition:background 120ms linear,color 120ms linear;}' +
    '#acs-tabs li:hover{background:#f5f5f5;color:var(--ui-fg);}' +
    '#acs-tabs li.on{background:#f5f5f5;color:var(--ui-fg);border-bottom-color:var(--ui-muted);}' +
    '#acs-body{flex:1;background:var(--ui-bg);}' +
    '#acs-topbar{display:flex;align-items:center;gap:8px;padding:8px 12px;background:var(--ui-bg);border-bottom:1px solid var(--ui-border);flex-wrap:wrap;}' +
    '#acs-topbar label{font-size:13px;color:var(--ui-muted);margin:0;font-weight: 400;}' +
    '#acs-topbar input[type=date],#acs-topbar select{border:1px solid var(--ui-border-input);background:var(--ui-bg);color:var(--ui-fg);font:inherit;font-size:13px;padding:4px 6px;max-width:180px;cursor:pointer;}' +
    '#acs-vehiculo-wrap{display:inline-flex;align-items:center;gap:6px;min-width:0;}' +
    '#acs-topbar #acs-vehiculo{max-width:220px;}' +
    '#acs-topbar .acs-opt{margin-left:8px;}' +
    '#acs-topbar input:focus,#acs-topbar select:focus{border-color:var(--ui-focus);box-shadow:0 0 8px rgba(102,175,233,.6);outline:0;}' +
    '.acs-opt{color:var(--ui-fg);display:flex;align-items:center;gap:6px;font-size:13px;}' +
    '.acs-opt input{width:14px;height:14px;margin:0;cursor:pointer;}' +
    '.acs-pane{padding:10px 12px;font-size:13px;color:var(--ui-muted);background:var(--ui-bg);border-bottom:1px solid var(--ui-border);}' +
    '#acs-acciones,#acs-facturas-acciones{display:grid;grid-template-columns:1fr 1fr;gap:8px;padding:10px 12px;background:var(--ui-bg);border-bottom:1px solid var(--ui-border-strong);}' +
    '#acs-acciones{position:sticky;top:0;z-index:100;}' +
    '.acs-btn{width:100%;margin:0;padding:9px 10px;font:inherit;font-size:13px;color:var(--ui-fg);background:#f5f5f5;border:1px solid var(--ui-border-input);border-radius:0;cursor:pointer;white-space:nowrap;}' +
    '.acs-btn:hover{background:#e9e9e9;}' +
    '.acs-btn:active{background:#dfdfdf;}' +
    '.acs-btn:focus-visible{outline:2px solid var(--ui-focus);outline-offset:1px;}' +
    '.acs-btn:disabled{color:var(--ui-muted);background:#f5f5f5;border-color:var(--ui-border);cursor:not-allowed;}' +
    '.acs-btn i{margin-right:6px;}' +
    '.acs-btn-principal{border-color:var(--ui-muted);font-weight: 400;}' +
    '#acs-status{padding:8px 12px;color:var(--ui-fg);font-size:13px;background:#f5f5f5;border-bottom:1px solid var(--ui-border);}' +
    '#acs-prog{position:relative;height:22px;margin:8px 12px;background:var(--ui-bg);border:1px solid var(--ui-border);overflow:hidden;}' +
    '#acs-bar-fill{width:0;height:100%;background:var(--ui-muted);transition:width .3s;}' +
    '@media (prefers-reduced-motion:reduce){#acs-bar-fill{transition:none;}}' +
    '#acs-prog-text{position:absolute;top:0;right:8px;line-height:20px;font-size:13px;color:var(--ui-fg);}' +
    '#acs-summary{padding:6px 12px;color:var(--ui-muted);font-size:13px;background:var(--ui-bg);border-bottom:1px solid var(--ui-border);}' +
    '#acs-tabla-wrap{max-height:clamp(200px,40vh,480px);overflow:auto;background:var(--ui-bg);border-top:1px solid var(--ui-border);}' +
    '.acs-tabla-sec{width:100%;border-collapse:collapse;font-size:13px;font-variant-numeric:tabular-nums;}' +
    '.acs-tabla-sec th{background:var(--ui-bg);color:var(--ui-fg);border-bottom:1px solid var(--ui-border-strong);padding:6px;text-align:left;font-weight: 400;position:sticky;top:0;z-index:1;}' +
    '.acs-tabla-sec td{border-bottom:1px solid var(--ui-border);padding:6px;color:var(--ui-fg);overflow-wrap:anywhere;}' +
    '.acs-tabla-sec tbody tr:nth-child(even){background:#f5f5f5;}' +
    '.acs-tabla-sec tbody tr:focus-visible{outline:2px solid var(--ui-focus);outline-offset:-2px;}' +
    '.acs-motivo{width:100%;min-width:120px;border:1px solid var(--ui-border-input);background:var(--ui-bg);color:var(--ui-fg);font:inherit;font-size:13px;padding:3px 5px;border-radius:0;}' +
    '.acs-motivo:focus{border-color:var(--ui-focus);box-shadow:0 0 8px rgba(102,175,233,.6);outline:0;}' +
    '.acs-motivo-msg{display:block;color:var(--ui-err-fg);font-size:12px;}' +
    '#acs-facturas-acciones{flex-wrap:wrap;}' +
    '#acs-facturas-acciones .acs-opt{flex:1 1 100%;}' +
    '.acs-tabla-sec tbody tr.acs-factura-ok{background:var(--ui-ok-bg);}' +
    '.acs-est.ok{color:var(--ui-ok-fg);}' +
    '.acs-est.fail,.acs-fail{color:var(--ui-err-fg);}' +
    '.acs-tabla-sec tbody tr.acs-problema,.acs-tabla-sec tbody tr.acs-problema td{color:var(--ui-err-fg);font-weight:bold;}'
  );

  // Export para pruebas en Node. En el navegador se ignora.
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = {
      enRango: enRango,
      pasaFiltroPermiso: pasaFiltroPermiso,
      esCompraDelPermiso: esCompraDelPermiso,
      esCompraVisible: esCompraVisible,
      filtroSolicitadas: filtroSolicitadas,
      filtroAceptadas: filtroAceptadas,
      filtroEnTransito: filtroEnTransito,
      filtroRecepcion: filtroRecepcion,
      filtroCerrables: filtroCerrables,
      cuerpoAceptar: cuerpoAceptar,
      cuerpoGuardarAceptar: cuerpoGuardarAceptar,
      cuerpoVerificaCompra: cuerpoVerificaCompra,
      cuerpoCerrarCompra: cuerpoCerrarCompra,
      cuerpoDespacho: cuerpoDespacho,
      cuerpoRecepcion: cuerpoRecepcion,
      volumenRecepcion: volumenRecepcion,
      confirmarRecepcionCero: confirmarRecepcionCero,
      nombreArchivoTraspaso: nombreArchivoTraspaso,
      generarFormatoTraspaso: generarFormatoTraspaso,
      clasificarFactura: clasificarFactura,
      filaDestino: filaDestino,
      elegirVehiculo: elegirVehiculo,
      cerrarEntrega: cerrarEntrega,
      subirFacturasSeleccionadas: subirFacturasSeleccionadas,
      agregarFacturaCandidata: agregarFacturaCandidata,
      filaCompra: filaCompra
    };
  }

  /* Vehículos configurados; si la lista está vacía se conserva el vehículo único anterior. */
  function escaparHtml(s) {
    return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  }
  function escaparAtributo(s) {
    return escaparHtml(s).replace(/"/g, '&quot;');
  }

  /* Elige el vehículo de la lista por sus placas; si no está, el primero (por defecto). */
  function elegirVehiculo(lista, placas) {
    lista = lista || [];
    for (var i = 0; i < lista.length; i++) {
      if (lista[i].placas === placas) return lista[i];
    }
    return lista[0] || null;
  }

  function vehiculosDisponibles() {
    var lista = ET.config && ET.config.vehiculos ? ET.config.vehiculos() : [];
    if (!lista.length && CONFIG.VEHICULO) {
      lista = [{ nombre: CONFIG.VEHICULO, placas: CONFIG.PLACAS, id: '' }];
    }
    return lista;
  }

  function vehiculoActual() {
    var sel = typeof document !== 'undefined' ? document.getElementById('acs-vehiculo') : null;
    return elegirVehiculo(vehiculosDisponibles(), sel ? sel.value : '');
  }

  /* ============ INICIO ============ */
  cargarConfig();

  /* Ajustes persistentes: mismos valores de acs_cfg, editados desde la pestaña Ajustes. */
  if (ET.config) {
    [
      ['DELAY_MS', 'Espera entre operaciones (ms)', 'number'],
      ['CERRAR_AL_RECEPCIONAR', 'Cerrar al recepcionar', 'check'],
      ['VERBOSE', 'Registro detallado', 'check'],
      ['EMISOR', 'Razón social que firma el traspaso (PDF)', 'text'],
      ['EMISOR_DIR', 'Domicilio del emisor (PDF)', 'textarea']
    ].forEach(function (f) {
      ET.config.add({
        seccion: 'ACS',
        clave: 'acs.' + f[0].toLowerCase(),
        etiqueta: f[1],
        tipo: f[2],
        defecto: DEFAULTS[f[0]],
        leer: function () { return CONFIG[f[0]]; },
        guardar: function (v) { CONFIG[f[0]] = v; guardarConfig(); }
      });
    });

    ET.config.add({
      seccion: 'ACS',
      clave: 'acs.vehiculos',
      etiqueta: 'Vehículos (el ID es opcional)',
      tipo: 'lista',
      modo: 'tarjetas',
      defecto: DEFAULTS.VEHICULOS,
      columnas: [
        { clave: 'nombre', etiqueta: 'Nombre', ancho: '30%' },
        { clave: 'placas', etiqueta: 'Placas', ancho: '28%' },
        { clave: 'id', etiqueta: 'ID', ancho: '12%' }
      ],
      leer: function () { return CONFIG.VEHICULOS; },
      guardar: function (v) { CONFIG.VEHICULOS = v; guardarConfig(); }
    });
  }

  if (typeof document !== 'undefined') {
    if (document.body) buildUI();
    else window.addEventListener('DOMContentLoaded', buildUI);
  }

  ET.acs = ET.acs || {};
  ET.acs.vehiculos = vehiculosDisponibles;
})();

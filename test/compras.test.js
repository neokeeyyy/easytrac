const test = require('node:test');
const assert = require('node:assert/strict');
const { normalizar, filtrar, grupos, aCSV, aTSV, csvCell, esTransito, permisoDe, num } =
  require('../src/66-compras.js');

const crudo = (extra) => Object.assign({
  idCompra: 1,
  codigoRegistro: 'LP/14432/2026/00160',
  fechaCompra: '2026-11-20',
  fechaRegistro: '2026-11-21',
  razonSocial_Vendedor: 'GAS BUTANO DEL BAJIO SA DE CV',
  permiso_Vendedor: 'H/20179/COM/2017',
  volumen_Solicitado: '1000',
  volumen_Entregado: '0',
  precioAcordado: '9.5',
  entregaParcial: '',
  traspaso: false,
  idEstatus: 0,
  estatus: 'Solicitada',
  transito: 0,
  idEntregaTransito: 0
}, extra || {});

test('permisoDe toma los dos primeros tramos del folio', () => {
  assert.equal(permisoDe('LP/14432/2026/00160'), 'LP/14432');
  assert.equal(permisoDe(''), '');
  assert.equal(permisoDe(null), '');
});

test('num tolera vacíos, comas y basura', () => {
  assert.equal(num('1,234.5'), 1234.5);
  assert.equal(num(''), 0);
  assert.equal(num(null), 0);
  assert.equal(num('x'), 0);
});

test('esTransito detecta por estatus, idEstatus 4 y por banderas', () => {
  assert.equal(esTransito({ estatus: 'En tránsito' }), true);
  assert.equal(esTransito({ estatus: 'EN TRANSITO' }), true);
  assert.equal(esTransito({ estatus: '', idEstatus: 4 }), true);
  assert.equal(esTransito({ estatus: 'Aceptada', transito: 1 }), true);
  assert.equal(esTransito({ estatus: 'Aceptada', idEntregaTransito: 7 }), true);
  assert.equal(esTransito({ estatus: 'Aceptada', idEstatus: 1 }), false);
});

test('normalizar descarta registros sin folio y convierte números', () => {
  const filas = normalizar([crudo(), crudo({ idCompra: 2, codigoRegistro: '' })]);
  assert.equal(filas.length, 1);
  assert.equal(filas[0].id, 1);
  assert.equal(filas[0].permiso, 'LP/14432');
  assert.equal(filas[0].solicitado, 1000);
  assert.equal(filas[0].precio, 9.5);
  assert.equal(filas[0].estado, 'Solicitada');
  assert.deepEqual(normalizar(null), []);
});

test('filtrar separa aceptadas, tránsito y solicitadas', () => {
  const filas = normalizar([
    crudo({ idCompra: 1, estatus: 'Solicitada', idEstatus: 0 }),
    crudo({ idCompra: 2, estatus: 'Aceptada', idEstatus: 1 }),
    crudo({ idCompra: 3, estatus: 'En tránsito', idEstatus: 1, transito: 1 })
  ]);
  assert.deepEqual(filtrar(filas, 'todas').map((f) => f.id), [1, 2, 3]);
  assert.deepEqual(filtrar(filas, 'aceptadas').map((f) => f.id), [2]);
  assert.deepEqual(filtrar(filas, 'transito').map((f) => f.id), [3]);
  assert.deepEqual(filtrar(filas, 'solicitadas').map((f) => f.id), [1]);
  assert.deepEqual(filtrar(null, 'todas'), []);
});

test('grupos cuenta por estado conservando el orden de aparición', () => {
  const filas = normalizar([
    crudo({ estatus: 'Aceptada' }),
    crudo({ estatus: 'Solicitada' }),
    crudo({ estatus: 'Aceptada' }),
    crudo({ estatus: '' })
  ]);
  assert.deepEqual(grupos(filas), [
    { estado: 'Aceptada', total: 2 },
    { estado: 'Solicitada', total: 1 },
    { estado: '(sin estado)', total: 1 }
  ]);
  assert.deepEqual(grupos([]), []);
});

test('csvCell escapa comas, comillas y saltos de línea', () => {
  assert.equal(csvCell('simple'), 'simple');
  assert.equal(csvCell('a,b'), '"a,b"');
  assert.equal(csvCell('di "hola"'), '"di ""hola"""');
  assert.equal(csvCell('l1\nl2'), '"l1\nl2"');
  assert.equal(csvCell(null), '');
});

test('aCSV y aTSV emiten encabezado y una línea por fila', () => {
  const filas = normalizar([crudo({ razonSocial_Vendedor: 'GAS, S.A.' })]);
  const csv = aCSV(filas).split('\r\n');
  assert.equal(csv.length, 2);
  assert.match(csv[0], /^registro,permiso,/);
  assert.ok(csv[1].indexOf('"GAS, S.A."') !== -1);

  const tsv = aTSV(filas).split('\n');
  assert.equal(tsv.length, 2);
  assert.match(tsv[0], /^registro\tpermiso\t/);
  assert.equal(tsv[1].split('\t').length, tsv[0].split('\t').length);
});

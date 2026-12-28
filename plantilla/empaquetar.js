// Arma el ZIP de la plantilla a partir del código de Hito Zero.
//
//   node plantilla/empaquetar.js salida/                 arma la carpeta sistema-comercial/ y la revisa
//   node plantilla/empaquetar.js salida/ --huellas       además acepta las versiones neutras de archivos/ como vigentes
//
// Comprueba tres cosas, y se detiene si alguna falla:
//   1. Que al rellenar la plantilla con los datos de Hito Zero salga exactamente el código original.
//   2. Que no quede nada de Hito Zero, ni claves, ni datos personales.
//   3. Que las versiones neutras (archivos/) correspondan a la última versión de su original.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { execFileSync } = require('child_process');
const R = require('./reglas');
const { valores, llenar, archivos, esTexto } = require('./kit/instalar');

const raiz = path.join(__dirname, '..');
const salida = process.argv[2];
if (!salida) { console.error('Uso: node plantilla/empaquetar.js carpeta-de-salida [--huellas]'); process.exit(2); }
const paquete = path.join(path.resolve(salida), 'sistema-comercial');
const leer = (a) => fs.readFileSync(path.join(raiz, a), 'utf8');
const enRegex = (t) => t.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&');
const problemas = [];
const ICONO = /^(sistema\/)?panel\/iconos\/[\w-]+\.webp$/; // dibujos genéricos del panel, sin marca: se copian tal cual

// Datos de Hito Zero. El RUT y el domicilio no se repiten aquí: se leen de donde ya están.
const ficha = JSON.parse(leer('plantilla/hitozero.json'));
const dato = (k) => leer('api/_lib/plantillas.js').match(new RegExp('^  ' + k + ": '(.+)',$", 'm'))[1];
ficha.responsable.rut = dato('rut');
ficha.empresa.domicilio = dato('domicilio');
const hz = { v: valores(ficha).v, crudo: {} };
R.generales.unshift([ficha.responsable.rut, '⟦rut⟧'], [ficha.empresa.domicilio, '⟦domicilio⟧']);
const privados = [enRegex(ficha.responsable.rut), enRegex(ficha.empresa.domicilio)].map((t) => new RegExp(t, 'i'));

// Saca de un reemplazo cuánto vale cada ⟦!clave⟧ en Hito Zero, para poder reconstruir el original.
function anotar(archivo, original, plantilla) {
  const claves = [];
  const re = plantilla.split(/(⟦!\w+⟧)/).map((t) => {
    const m = /^⟦!(\w+)⟧$/.exec(t);
    if (!m) return enRegex(llenar(t, archivo, hz));
    claves.push(m[1]);
    return '([\\s\\S]*?)';
  }).join('');
  const m = new RegExp('^' + re + '$').exec(original);
  if (!m) throw new Error(archivo + ': el reemplazo no reconstruye el original: ' + plantilla.slice(0, 80));
  claves.forEach((k, i) => {
    if (hz.crudo[k] !== undefined && hz.crudo[k] !== m[i + 1]) throw new Error('⟦!' + k + '⟧ tiene dos valores distintos');
    hz.crudo[k] = m[i + 1];
  });
}

function separar(archivo, texto, conNeutros) {
  const una = (buscar) => {
    const n = texto.split(buscar).length - 1;
    if (n !== 1) throw new Error(archivo + ': se esperaba una vez y aparece ' + n + ': ' + buscar.slice(0, 90));
  };
  for (const [a, buscar, poner, tipo] of R.puntuales) {
    if (a !== archivo || (tipo === 'neutro' && !conNeutros)) continue;
    una(buscar);
    if (tipo !== 'neutro') anotar(a, buscar, poner);
    texto = texto.replace(buscar, () => poner);
  }
  for (const [a, desde, hasta, poner] of R.tramos) {
    if (a !== archivo) continue;
    una(desde); una(hasta);
    const i = texto.indexOf(desde), f = texto.indexOf(hasta);
    anotar(a, texto.slice(i, f), poner);
    texto = texto.slice(0, i) + poner + texto.slice(f);
  }
  if (R.etapa.includes(archivo)) texto = texto.split('Diagnóstico').join('⟦etapa⟧');
  for (const [buscar, poner] of R.generales) texto = texto.split(buscar).join(poner);
  // Dentro de $skill$…$skill$ SQL no usa comillas dobladas.
  if (archivo.endsWith('.sql')) texto = texto.replace(/\$skill\$[\s\S]*?\$skill\$/g, (t) => t.replace(/⟦(\w+)⟧/g, '⟦$1|crudo⟧'));
  return texto;
}

fs.rmSync(paquete, { recursive: true, force: true });
const sistema = path.join(paquete, 'sistema');
const escribir = (a, contenido) => { fs.mkdirSync(path.dirname(path.join(sistema, a)), { recursive: true }); fs.writeFileSync(path.join(sistema, a), contenido); };

// 1. Código de Hito Zero → plantilla, y de vuelta para comprobar que nada se rompió.
const todos = execFileSync('git', ['ls-files', '-z'], { cwd: raiz, encoding: 'utf8' }).split('\0').filter(Boolean);
let iguales = 0;
for (const a of todos) {
  if (R.omitir.some((re) => re.test(a))) continue;
  if (!esTexto(a)) {
    if (a !== '.gitignore' && !ICONO.test(a) && !/^(panel\/vendor|licencias)\//.test(a)) problemas.push('Archivo que no se sabe tratar: ' + a);
    escribir(a, fs.readFileSync(path.join(raiz, a)));
    continue;
  }
  const original = leer(a);
  const vuelta = llenar(separar(a, original, false), a, hz);
  if (vuelta !== original) {
    const i = [...original].findIndex((c, j) => vuelta[j] !== c);
    problemas.push('No se reconstruye igual: ' + a + ' cerca de "' + original.slice(Math.max(0, i - 40), i + 60).replace(/\n/g, ' ') + '"');
  } else iguales++;
  escribir(a, separar(a, original, true));
}

// 2. Versiones neutras de lo que es propio de Hito Zero.
const neutros = path.join(__dirname, 'archivos');
archivos(neutros).forEach((a) => escribir(a, fs.readFileSync(path.join(neutros, a))));
const huella = (a) => crypto.createHash('sha256').update(leer(a)).digest('hex').slice(0, 16);
const rutaHuellas = path.join(__dirname, 'huellas.json');
const vigentes = Object.fromEntries(R.conVersionNeutra.map((a) => [a, huella(a)]));
if (process.argv.includes('--huellas')) fs.writeFileSync(rutaHuellas, JSON.stringify(vigentes, null, 2) + '\n');
const vistas = fs.existsSync(rutaHuellas) ? JSON.parse(fs.readFileSync(rutaHuellas, 'utf8')) : {};
R.conVersionNeutra.forEach((a) => { if (vistas[a] !== vigentes[a]) problemas.push(a + ' cambió desde que se hizo su versión neutra: revisar plantilla/archivos/ y correr con --huellas'); });

// 3. Instalador e instrucciones.
archivos(path.join(__dirname, 'kit')).forEach((a) => {
  const destino = path.join(paquete, a === 'LEEME.md' ? a : 'instalar/' + a);
  fs.mkdirSync(path.dirname(destino), { recursive: true });
  fs.copyFileSync(path.join(__dirname, 'kit', a), destino);
});
fs.writeFileSync(path.join(paquete, 'VERSION'), execFileSync('git', ['log', '-1', '--format=%cs'], { cwd: raiz, encoding: 'utf8' }));

// 4. Revisión: nada de Hito Zero, ninguna clave, ningún dato personal.
const nombres = archivos(paquete);
for (const a of nombres) {
  if (ICONO.test(a)) continue;
  const terceros = /^sistema\/(panel\/vendor|licencias)\//.test(a) || a.endsWith('package-lock.json');
  const contenido = fs.readFileSync(path.join(paquete, a), 'utf8');
  const reglas = terceros ? R.prohibido.slice(0, 5).concat(privados) : R.prohibido.concat(R.secretos, privados);
  contenido.split('\n').forEach((l, i) => reglas.forEach((re) => {
    const m = re.exec(l);
    if (m) problemas.push('Quedó en ' + a + ':' + (i + 1) + ' ' + re + ' → …' + l.slice(Math.max(0, m.index - 30), m.index + 50).trim() + '…');
  }));
  if (/hito|felipe/i.test(a)) problemas.push('Nombre de archivo: ' + a);
}

console.log(iguales + ' archivos se reconstruyen idénticos a los de Hito Zero.');
console.log(nombres.length + ' archivos en el paquete.');
if (problemas.length) { console.error('\n' + problemas.length + ' problemas:\n' + problemas.join('\n')); process.exit(1); }
console.log('Revisión sin hallazgos: no quedan datos de Hito Zero ni claves.');

// Genera api/_lib/sitio.js con el texto de hitozero.cl (index.html) para que la asistente
// de WhatsApp responda con la misma información del sitio.
// Uso: node scripts/generar-sitio.js   (correrlo cada vez que cambie index.html)
const fs = require('fs');
const path = require('path');

const raiz = path.join(__dirname, '..');
let s = fs.readFileSync(path.join(raiz, 'index.html'), 'utf8');

// Solo el contenido entre "Desafíos comunes" y el formulario de contacto (sin menú,
// ilustraciones ni formulario).
s = s.replace(/<(script|style|svg|head|form)[^>]*>[\s\S]*?<\/\1>/g, ' ')
  .replace(/<br\s*\/?>/g, '\n')
  .replace(/<\/(p|h\d|li|div|section|summary|dt|dd)>/g, '\n')
  .replace(/<[^>]+>/g, ' ');
const ent = { amp: '&', lt: '<', gt: '>', quot: '"', nbsp: ' ', '#39': "'" };
s = s.replace(/&(#?\w+);/g, (m, k) => ent[k] || (k[0] === '#' ? String.fromCharCode(+k.slice(1)) : m));
s = s.split('\n').map((l) => l.replace(/\s+/g, ' ').trim()).filter(Boolean).join('\n');

const ini = s.indexOf('Desafíos comunes');
const fin = s.lastIndexOf('Contacto\nAgenda tu consultoría gratuita');
if (ini < 0 || fin < 0) throw new Error('No se encontraron las secciones esperadas en index.html');
const texto = s.slice(ini, fin).trim();

const salida = '// GENERADO por scripts/generar-sitio.js a partir de index.html. No editar a mano.\n' +
  'module.exports = ' + JSON.stringify(texto) + ';\n';
fs.writeFileSync(path.join(raiz, 'api', '_lib', 'sitio.js'), salida);
console.log('api/_lib/sitio.js:', texto.length, 'caracteres');

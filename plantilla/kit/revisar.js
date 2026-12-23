// Revisa la copia de un cliente antes de subirla.
//   node revisar.js carpeta-de-la-copia
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');
const { archivos, esTexto } = require('./instalar');

const dir = process.argv[2];
if (!dir) { console.error('Uso: node revisar.js carpeta-de-la-copia'); process.exit(2); }
const errores = [], avisos = [];
const lista = archivos(dir).filter((a) => !/^(\.git|node_modules)\//.test(a));
const existe = (r) => fs.existsSync(path.join(dir, r));

const redirigidas = JSON.parse(fs.readFileSync(path.join(dir, 'vercel.json'), 'utf8')).redirects.map((r) => r.source);
const SECRETOS = /sb_secret_\w{6}|sk-ant-\w{8}|EAA[A-Za-z0-9]{20}|\bre_[A-Za-z0-9]{12}|GOCSPX-\w{6}|eyJ[A-Za-z0-9_-]{15}/;
for (const a of lista) {
  if (!esTexto(a) || a === 'api/_lib/logo.js') continue;
  const t = fs.readFileSync(path.join(dir, a), 'utf8');
  if (/⟦|⟧/.test(t)) errores.push(a + ': quedó una marca sin completar');
  if (SECRETOS.test(t)) errores.push(a + ': parece tener una clave secreta');
  if (a.endsWith('.js')) {
    try { execFileSync(process.execPath, ['--check', path.join(dir, a)], { stdio: 'pipe' }); } catch (e) { errores.push(a + ': ' + String(e.stderr).split('\n').slice(0, 5).join(' ')); }
  }
  if (/\.(json|webmanifest)$/.test(a)) { try { JSON.parse(t); } catch (e) { errores.push(a + ': ' + e.message); } }
  if (/\.(html|webmanifest)$/.test(a)) {
    for (const [, r] of t.matchAll(/(?:src|href|"src")\s*[=:]\s*"([^"#?]+)/g)) {
      if (/^(https?:|mailto:|tel:|data:)/.test(r) || r.endsWith('/') || redirigidas.includes(r)) continue;
      if (!existe(r.startsWith('/') ? r.slice(1) : path.posix.join(path.posix.dirname(a), r))) errores.push(a + ': falta el archivo ' + r);
    }
  }
}
['assets/logo-firma.png', 'assets/aviso-96.png', 'api/_lib/logo.js', 'api/_lib/empresa.json', '.vercelignore'].forEach((r) => { if (!existe(r)) errores.push('Falta ' + r); });
if (/https:\/\/pendiente\.supabase/.test(fs.readFileSync(path.join(dir, 'panel/panel.js'), 'utf8'))) avisos.push('Falta conectar la base de datos: el panel todavía no funciona.');

avisos.forEach((a) => console.log('Aviso  ' + a));
errores.forEach((e) => console.log('ERROR  ' + e));
console.log(errores.length ? errores.length + ' errores.' : 'Copia revisada: ' + lista.length + ' archivos, sin errores.');
process.exit(errores.length ? 1 : 0);

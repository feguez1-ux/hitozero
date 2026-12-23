// Tarjeta "Proyectos y cobros" del Resumen: solo cifras, el detalle está en Clientes.
// Lee la sesión que ya guardó supabase-js, igual que aviso-alertas.js.
(function () {
  'use strict';
  var cont = document.getElementById('rs-proyectos');
  var fmt = new Intl.NumberFormat('es-CL', { style: 'currency', currency: 'CLP', maximumFractionDigits: 0 });
  var db = window.supabase.createClient('https://oyrveduzpclurohzqfsp.supabase.co', 'sb_publishable_oZMUcBuuPNbNmFetXhnsKw_rrSyWz8q',
    { auth: { persistSession: true, autoRefreshToken: false } });

  function cifra(titulo, valor, alerta) {
    var d = document.createElement('div'), dt = document.createElement('dt'), dd = document.createElement('dd');
    dt.textContent = titulo;
    dd.textContent = valor;
    if (alerta) dd.className = 'vencida';
    d.append(dt, dd);
    cont.appendChild(d);
  }
  db.from('proyectos_detalle').select('etapa,pausado,proxima_fecha,por_cobrar,vencido').then(function (r) {
    if (r.error) { cifra('No se pudieron cargar los proyectos', '—'); return; }
    var hoy = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Santiago' }).format(new Date());
    var activos = r.data.filter(function (p) { return p.etapa !== 'cerrado' && !p.pausado; });
    var atrasados = activos.filter(function (p) { return p.proxima_fecha && p.proxima_fecha < hoy; }).length;
    var total = function (c) { return r.data.reduce(function (s, p) { return s + Number(p[c]); }, 0); };
    cifra('Proyectos activos', activos.length);
    cifra('Con entregas atrasadas', atrasados, atrasados);
    cifra('Por cobrar', fmt.format(total('por_cobrar')));
    cifra('Vencido', fmt.format(total('vencido')), total('vencido'));
  });
})();

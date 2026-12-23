// Recibe los avisos de mensajes nuevos aunque el panel esté cerrado (ver api/_lib/avisos.js).
// No guarda páginas ni datos: el panel siempre se carga desde internet.
self.addEventListener('install', function () { self.skipWaiting(); });
self.addEventListener('activate', function (e) { e.waitUntil(self.clients.claim()); });

self.addEventListener('push', function (e) {
  var a = e.data ? e.data.json() : {};
  e.waitUntil(self.registration.showNotification(a.titulo || 'Hito Zero', {
    body: a.cuerpo || '',
    icon: '/assets/icon-192.png',
    badge: '/assets/aviso-96.png',
    tag: a.grupo || 'hitozero', // un solo aviso por cliente: el nuevo reemplaza al anterior
    renotify: !a.silencio,
    silent: !!a.silencio,
    data: { url: a.url || '/panel/' }
  }));
});

self.addEventListener('notificationclick', function (e) {
  e.notification.close();
  // Ventana nueva, para no perder lo que se esté escribiendo en otra.
  e.waitUntil(self.clients.openWindow(e.notification.data.url));
});

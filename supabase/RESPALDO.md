# Respaldo y recuperación de datos

**Qué hay:** cada noche, cerca de las 22:00, un script en el Google Drive de frodriguez@hitozero.cl guarda una copia cifrada de todas las tablas de `public` en la carpeta "Respaldos Hito Zero". Se conservan los últimos 30 días y la primera copia de cada uno de los últimos 12 meses.

**Quién puede abrirla:** solo quien tenga la clave que creó Felipe en `/panel/respaldo.html`. No está guardada en el sistema ni la conoce Claude. No hay otra forma de abrir las copias.

## Si se borró o dañó algo

1. En Drive, descargar una copia de antes del problema.
2. En `hitozero.cl/panel/respaldo.html`, abrirla con la clave. La tabla muestra en rojo lo que falta.
3. Elegir "Traer solo lo que falta" (caso normal) o "Dejar todo como en la copia", y descargar el archivo.
4. Pegar su contenido en el editor SQL de Supabase y ejecutar. Es una sola operación: si algo no calza, no cambia nada.
5. Borrar el archivo descargado: tiene datos de clientes sin cifrar.

## Si se perdió el proyecto de Supabase

1. Crear un proyecto nuevo y aplicar `supabase/migrations/` en orden (la copia también trae las migraciones aplicadas).
2. Crear el usuario frodriguez@hitozero.cl en Authentication → Users.
3. Cambiar la URL y las llaves en el panel y en Vercel.
4. Recuperar con "Dejar todo como en la copia". El usuario nuevo se enlaza solo, por correo.
5. Activar de nuevo el respaldo.

Si el panel no está disponible, el campo `datos` de la copia se abre con GnuPG usando `llave_privada` y la clave.

## Qué no incluye

- Archivos de Supabase Storage. La página avisa si aparecen archivos en espacios privados.
- La contraseña de ingreso al panel y los secretos de Vault y Vercel.
- Tablas fuera del esquema `public`.

Las tablas nuevas de `public` entran solas.

## Avisos si falla

- El script reintenta 3 veces y manda un correo con el motivo.
- Si pasan más de 30 horas sin una copia confirmada, aparece en Alertas y en el correo de pendientes de las 8:30, de lunes a viernes, mientras ese correo esté activado.

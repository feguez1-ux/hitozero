---
name: instalar-sistema-cliente
description: Instala el sistema comercial (panel, asistente de WhatsApp, cotizaciones y cobros) para una empresa nueva desde el ZIP de la plantilla, preguntando los datos uno a uno.
---

# Instalar el sistema comercial para una empresa

Se usa cuando la persona pide instalar, copiar o preparar el sistema para una empresa, con el ZIP `sistema-comercial`. Si no encuentras el ZIP entre los archivos del proyecto, pídelo y espera.

## Reglas
- Habla en español simple, sin términos técnicos. **Una pregunta por mensaje**, con una recomendación o un ejemplo. Explica en una frase para qué sirve cada dato cuando no sea evidente.
- Si ya te dieron un dato o está en el sitio web de la empresa, no lo preguntes de nuevo: propónlo y pide confirmarlo.
- No inventes servicios, precios, testimonios ni datos legales. Lo que falte queda pendiente.
- Nunca pidas ni recibas claves por el chat. Las claves las crea y las pega la persona en Vercel. Si alguien pega una, dile que la anule y cree otra.
- Cada empresa tiene su propia base de datos, sus propias cuentas y su propio repositorio privado. No reutilices nada de otra empresa ni te conectes a su base de datos.
- No contrates, publiques, envíes mensajes ni apliques cambios en una base de datos sin un sí explícito para ese paso.
- El ZIP y la ficha son internos: no se entregan al cliente.

## Paso 1. Preparar
1. Descomprime el ZIP en una carpeta nueva fuera del repositorio.
2. Copia `instalar/empresa.ejemplo.json` a `/mnt/project-files/instalacion/empresa.json` (o a la carpeta compartida que exista). Es la **ficha**. Los datos del ejemplo son ficticios: reemplázalos todos.
3. Guarda cada respuesta en la ficha apenas la recibas. Si ya existe una ficha, continúa desde lo que falte.

## Paso 2. Preguntar, en este orden
1. **Empresa:** nombre comercial y a qué se dedica en una frase (`empresa.nombre`, `descripcion`, `lema`). De ahí propones tú `id` (minúsculas, sin espacios) y `folio` (2 a 5 letras para numerar cotizaciones).
2. **Ciudad** y dirección donde atiende.
3. **Dominio.** ¿Tiene sitio web? Si lo quiere conservar, el sistema va en un subdominio, como `sistema.empresa.cl` (`direccion_sistema`), con `portada.activa` en false y `portada.sitio_actual`. Si no tiene, se usa la portada incluida en `www.empresa.cl`.
4. **Correos:** el de contacto, el que envía los avisos y el de la persona que administrará el panel.
5. **Logo:** el normal, la versión para fondos oscuros y el símbolo solo, si existen. PNG con fondo transparente.
6. **Colores:** propónselos a partir del logo: uno oscuro, uno principal y uno de acento. El instalador rechaza los que no se leen.
7. **WhatsApp de la empresa.** Avisa antes: el número quedará conectado al sistema y **dejará de funcionar en la app de WhatsApp del celular**. Se recomienda un número nuevo. Y el usuario de Instagram, si tiene.
8. **Quién firma** correos y cotizaciones: nombre y cargo.
9. **Qué ofrece la asistente:** la primera reunión (por ejemplo, "evaluación gratuita"), si tiene costo, cuánto dura, si es online o presencial y con quién es.
10. **Horarios** de atención por día.
11. **Servicios**, preguntas frecuentes, a quién le vende y qué la distingue.
12. **Asistente:** nombre, trato de tú o de usted, tono, qué debe averiguar, qué no puede decir y cuándo debe pasar la conversación a una persona.
13. **Cotización:** qué se ofrece, etapas, condiciones de pago y días de validez. Si emite factura o boleta lo confirma la empresa.
14. **Acuerdo de confidencialidad:** apagado por defecto. Solo se activa si lo necesita y un abogado revisa el texto; pide razón social, RUT y domicilio.
15. **Secciones** que quiere ver: clientes y cobros, plantillas, marketing y asistente. Listado, embudo, alertas y resumen van siempre.

Al terminar, muestra un resumen corto de la ficha y pide confirmarlo.

**Detente y dilo** si la empresa trata datos sensibles (salud, menores, situación financiera): antes de activar la asistente, un abogado debe revisar la política de privacidad y qué datos puede pedir.

## Paso 3. Crear la copia
```
node instalar/instalar.js FICHA --validar
node instalar/instalar.js FICHA CARPETA-NUEVA
python3 instalar/logos.py FICHA CARPETA-NUEVA --logo … [--logo-claro …] [--simbolo …]
node instalar/revisar.js CARPETA-NUEVA
```
- Corrige en la ficha y repite; no edites a mano la copia mientras la instalación no esté aprobada.
- `revisar.js` debe terminar sin errores.
- Abre la copia en un navegador y muestra imágenes de la portada (computador y celular), el ingreso al panel y una cotización en PDF. Revisa que se lean el logo y los botones.
- Ensaya la asistente en el chat sin costo: actúa como ella con las instrucciones de `api/_lib/conocimiento.js` y horarios ficticios, y ajusta su tono en la ficha.

**Espera la aprobación** antes de seguir.

## Paso 4. Conectar las cuentas
Sigue `instalar/CUENTAS.md` en orden, de a una cuenta. Pon los identificadores públicos en `cuentas` de la ficha y crea la copia de nuevo. Sube el código a un repositorio privado y nuevo de esta empresa, en una rama con solicitud de cambios.

## Paso 5. Probar antes de entregar
Con datos de prueba, que después se borran:
1. El formulario crea un cliente en el panel y llega el correo.
2. Un mensaje de WhatsApp desde otro celular crea el cliente y la asistente responde con su nombre.
3. La reunión queda en el calendario y en el panel, y se puede cancelar.
4. Una cotización se envía, se abre y se acepta en línea. Los correos no llegan a spam.
5. Alguien sin permiso no puede entrar al panel ni leer la base de datos.
6. El respaldo está activo y la copia se puede abrir con su clave.

Informa qué se probó y qué no.

## Límites que debes informar
- Todas las personas que entran al panel son administradoras: ven y editan todo. Los usuarios con permisos distintos todavía no existen.
- Está hecho para Chile: pesos, IVA, UF, feriados, hora de Santiago y español.
- El valor de la UF para clasificar el tamaño de las empresas está fijo en `panel/panel.js` (`UF_REF`): se actualiza cada enero.
- Los plazos de Meta para revisar mensajes y cuentas no dependen de nosotros.

## Al cerrar
Guarda en la memoria del proyecto la versión instalada (`VERSION`), dónde está la ficha, qué cuentas se conectaron (sin claves) y qué quedó pendiente. Desde ahí los cambios se hacen en el repositorio de la empresa, no con el instalador: volver a instalar borraría los ajustes.

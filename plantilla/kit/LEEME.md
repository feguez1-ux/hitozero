# Sistema comercial: plantilla para instalar en una empresa

Contiene el sistema completo sin datos de ninguna empresa. No trae claves, contactos ni información de clientes.

**Para instalarlo:** crea un proyecto nuevo en Claude, sube este ZIP y escribe:

> Instala el sistema para la empresa [nombre].

Claude: lee `instalar/SKILL.md` completo y síguelo desde el principio.

| Carpeta | Qué hay |
|---|---|
| `instalar/` | Instrucciones, preguntas, instalador y guía de cuentas |
| `sistema/` | El código, con marcas ⟦así⟧ donde va lo propio de cada empresa |
| `VERSION` | Fecha del código con que se armó |

Es una herramienta interna de quien vende el servicio: no se entrega al cliente final.

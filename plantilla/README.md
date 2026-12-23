# Plantilla del sistema para otras empresas

Arma el ZIP `sistema-comercial` a partir del código de Hito Zero, sin tocarlo. El sistema de Hito Zero sigue siendo el original: cada mejora se hace ahí y después se vuelve a armar el ZIP.

```
node plantilla/empaquetar.js /tmp/salida
cd /tmp/salida && zip -r sistema-comercial.zip sistema-comercial
```

- `reglas.js`: qué es propio de Hito Zero y con qué marca se reemplaza. Si agregas un texto, dato o color propio, va aquí.
- `hitozero.json`: los datos de Hito Zero. El RUT y el domicilio se leen de `api/_lib/plantillas.js`.
- `archivos/`: versiones neutras de la portada, la privacidad, las instrucciones de la asistente y el plan de marketing. Si cambia el original, `empaquetar.js` avisa: se revisa la versión neutra y se corre con `--huellas`.
- `kit/`: lo que va en el ZIP para instalar (instrucciones, ficha de ejemplo ficticia, instalador, logos y revisión).

`empaquetar.js` se detiene si la plantilla no reconstruye exactamente el código original, o si queda algún dato de Hito Zero, una clave o un dato personal.

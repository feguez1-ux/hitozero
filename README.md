# Hito Zero

Sistemas comerciales a medida, potenciados con inteligencia artificial.

Hito Zero (hitozero.cl) es una consultora independiente que diseña y desarrolla software personalizado por industria. Visitamos la empresa, diagnosticamos sus problemas y combinamos experiencia comercial y financiera con IA para hacer sus procesos más eficientes.

## Qué hacemos

**Diagnóstico:** levantamiento de procesos comerciales y operativos en terreno.

**Sistemas a medida:** CRM, tubos de proceso, paneles de control y automatizaciones adaptadas a cada industria.

**IA aplicada:** lectura automática de documentos y correos, clasificación y seguimiento por etapas.

**Asesoría financiera:** apoyo en decisiones comerciales y financieras.

## Contacto

Sitio web: hitozero.cl

Correo: feguez1@gmail.com

## Sitio web

Sitio estático sin frameworks: `index.html`, `styles.css`, `script.js` y la carpeta `assets/` (favicon e imagen Open Graph).

### Probar en local

```bash
python3 -m http.server 8000
```

Luego abrir http://localhost:8000.

### Publicar en GitHub Pages

1. Fusionar los cambios en la rama `main`.
2. En GitHub: **Settings → Pages**.
3. En **Build and deployment**, elegir **Deploy from a branch**, rama `main` y carpeta `/ (root)`. Guardar.
4. El archivo `CNAME` ya contiene `hitozero.cl`. En **Custom domain** verificar que aparezca ese dominio y activar **Enforce HTTPS**.
5. En el proveedor del dominio (NIC Chile u otro), configurar el DNS:
   - Registros `A` para `hitozero.cl` hacia `185.199.108.153`, `185.199.109.153`, `185.199.110.153` y `185.199.111.153`.
   - Registro `CNAME` para `www` hacia `<usuario>.github.io`.
6. Esperar la propagación del DNS (puede tardar hasta 24 horas).

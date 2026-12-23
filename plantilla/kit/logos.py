"""Prepara todos los tamaños del logo que usa el sistema.

  python3 logos.py empresa.json carpeta-de-la-copia --logo logo.png [--logo-claro blanco.png] [--simbolo simbolo.png]

--logo        el logo normal, que se ve bien sobre fondo blanco (PNG, idealmente con fondo transparente)
--logo-claro  versión para fondos oscuros. Si no hay, se usa el logo normal sobre una placa blanca.
--simbolo     solo el símbolo, cuadrado, para el ícono. Si no hay, se usa la inicial de la empresa.
Sin --logo se escribe el nombre de la empresa como logo provisorio.
Requiere Pillow (pip install pillow).
"""
import argparse
import base64
import json
import os

from PIL import Image, ImageDraw, ImageFont


def rgb(h):
    return tuple(int(h[i:i + 2], 16) for i in (1, 3, 5))


def abrir(ruta):
    im = Image.open(ruta).convert("RGBA")
    caja = im.getchannel("A").getbbox()
    return im.crop(caja) if caja else im


def fuente(tam):
    for r in ("DejaVuSans-Bold.ttf", "LiberationSans-Bold.ttf", "arialbd.ttf"):
        try:
            return ImageFont.truetype(r, tam)
        except OSError:
            pass
    return ImageFont.load_default(tam)


def escribir(texto, color, tam=160):
    f = fuente(tam)
    x0, y0, x1, y1 = f.getbbox(texto)
    im = Image.new("RGBA", (x1 - x0, y1 - y0), (0, 0, 0, 0))
    ImageDraw.Draw(im).text((-x0, -y0), texto, font=f, fill=color + (255,))
    return im


def centrar(im, ancho, alto, fondo=None, margen=0.0, izquierda=False):
    lienzo = Image.new("RGBA", (ancho, alto), (fondo + (255,)) if fondo else (0, 0, 0, 0))
    w, h = ancho * (1 - 2 * margen), alto * (1 - 2 * margen)
    k = min(w / im.width, h / im.height)
    m = im.resize((max(1, round(im.width * k)), max(1, round(im.height * k))), Image.LANCZOS)
    x = round(ancho * margen) if izquierda else (ancho - m.width) // 2
    lienzo.alpha_composite(m, (x, (alto - m.height) // 2))
    return lienzo


def placa(im):
    """El logo normal sobre una placa blanca, para que se lea en fondos oscuros."""
    borde = round(im.height * 0.18)
    p = Image.new("RGBA", (im.width + 4 * borde, im.height + 2 * borde), (0, 0, 0, 0))
    ImageDraw.Draw(p).rounded_rectangle((0, 0, p.width - 1, p.height - 1), radius=borde, fill=(255, 255, 255, 255))
    p.alpha_composite(im, (2 * borde, borde))
    return p


def main():
    a = argparse.ArgumentParser()
    a.add_argument("ficha")
    a.add_argument("destino")
    a.add_argument("--logo")
    a.add_argument("--logo-claro")
    a.add_argument("--simbolo")
    o = a.parse_args()
    c = json.load(open(o.ficha, encoding="utf-8"))
    nombre, oscuro, principal = c["empresa"]["nombre"], rgb(c["colores"]["oscuro"]), rgb(c["colores"]["principal"])

    normal = abrir(o.logo) if o.logo else escribir(nombre, oscuro)
    claro = abrir(o.logo_claro) if o.logo_claro else placa(normal) if o.logo else escribir(nombre, (255, 255, 255))
    inicial = escribir(nombre[0].upper(), (255, 255, 255))
    simbolo = abrir(o.simbolo) if o.simbolo else None

    carpeta = os.path.join(o.destino, "assets")
    os.makedirs(carpeta, exist_ok=True)

    def guardar(im, archivo, plano=False):
        (im.convert("RGB") if plano else im).save(os.path.join(carpeta, archivo))

    def icono(tam, margen):
        """Cuadrado: el símbolo sobre blanco, o la inicial sobre el color principal."""
        return centrar(simbolo, tam, tam, (255, 255, 255), margen) if simbolo else centrar(inicial, tam, tam, principal, margen + 0.1)

    guardar(centrar(claro, 640, 131, izquierda=True), "logo-%s.png" % c["empresa"]["id"])
    guardar(centrar(claro, 696, 187, oscuro, 0.12, izquierda=True), "logo-firma.png", True)
    documentos = centrar(normal, 480, 98)
    guardar(documentos, "logo-documentos.png")
    guardar(simbolo and centrar(simbolo, 332, 332) or icono(332, 0.1), "isotipo.png")
    guardar(icono(192, 0.12), "icon-192.png")
    guardar(icono(512, 0.12), "icon-512.png")
    guardar(icono(512, 0.22), "icon-celular-512.png", True)
    guardar(icono(32, 0.02), "icon-32.png")
    guardar(centrar(claro, 1200, 630, oscuro, 0.2), "og-image.png", True)
    # Ícono de los avisos del celular: Android solo usa la silueta, en blanco.
    s = centrar(simbolo or inicial, 96, 96, margen=0.12)
    silueta = Image.new("RGBA", (96, 96), (255, 255, 255, 0))
    silueta.putalpha(s.getchannel("A"))
    guardar(silueta, "aviso-96.png")
    icono(256, 0.04).save(os.path.join(o.destino, "favicon.ico"), sizes=[(16, 16), (32, 32), (48, 48)])

    perfil = os.path.join(o.destino, "publicaciones", "marca")
    os.makedirs(perfil, exist_ok=True)
    icono(320, 0.16).save(os.path.join(perfil, "perfil.png"))

    with open(os.path.join(carpeta, "logo-documentos.png"), "rb") as f:
        b64 = base64.b64encode(f.read()).decode()
    with open(os.path.join(o.destino, "api", "_lib", "logo.js"), "w", encoding="utf-8") as f:
        f.write("// Logo para fondos claros (PNG en base64), usado en los PDF.\n// Original: assets/logo-documentos.png\nmodule.exports = '%s';\n" % b64)
    print("Logos listos en " + carpeta)


if __name__ == "__main__":
    main()

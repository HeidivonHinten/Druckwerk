#!/usr/bin/env python3
"""DruckWerk-Symbol (von Nutzer gewählt, v2.10.0): orange Werkstatt
mit geschlossenem 3D-Drucker, Filamentspulen auf Regalen an einer
Lochwand und Werkzeug. Quelle: icon-source.webp (1600x1600).

Adaptives Icon: Das Bild liegt mit 80 % der 432er-Fläche zentriert
als Vordergrund auf orangefarbenem Hintergrund (#E78A40, Randfarbe
des Bildes, siehe res/drawable/ic_launcher_background.xml). Der
Launcher zeigt die mittleren 288 px; darin sind Spulen, Regale und
Drucker komplett sichtbar, nur die gleichfarbigen Bildränder liegen
außerhalb, sodass runde/eckige Masken nichts Wichtiges abschneiden
und keine Kante zum Hintergrund entsteht.
Legacy-Mipmaps: vollflächiges Bild.
Monochrome (Themed Icons): vereinfachte, eigens gezeichnete
Silhouette (Drucker mit Fenster, Druckkopf, Bett und Füßen, darüber
drei Filamentspulen auf einem Regal) in Weiß auf Transparent,
komplett in der sicheren Zone. Aus dem Foto abgeleitet wäre sie
wegen des hellen Orange fast ein weißes Rechteck, deshalb gezeichnet.
Zusätzlich assets/www/icon.png für App, Handbuch und Server-Web.
"""
from pathlib import Path
from PIL import Image, ImageDraw

ROOT = Path(__file__).resolve().parent
SRC = Image.open(ROOT / "icon-source.webp").convert("RGB")
SIZES = {"mdpi": 48, "hdpi": 72, "xhdpi": 96, "xxhdpi": 144,
         "xxxhdpi": 192}
BG = (231, 138, 64, 255)  # #E78A40, Randfarbe des Bildes


def legacy(size):
    return SRC.resize((size, size), Image.LANCZOS)


def foreground(size=432, scale=0.80):
    canvas = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    inner = int(size * scale)
    img = SRC.resize((inner, inner), Image.LANCZOS).convert("RGBA")
    off = (size - inner) // 2
    canvas.paste(img, (off, off), img)
    return canvas


def monochrome(size=432):
    """Drucker-Silhouette, 4x supersampled gezeichnet.

    Alles liegt im mittleren 288er-Sichtbereich (72..360) und
    innerhalb des Kreises der sicheren Zone, damit auch runde
    Themed-Icon-Masken Spulen und Füße nicht abschneiden.
    """
    ss = 4
    img = Image.new("RGBA", (size * ss, size * ss), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)
    white = (255, 255, 255, 255)
    clear = (0, 0, 0, 0)

    def rr(box, radius, fill):
        d.rounded_rectangle([v * ss for v in box],
                            radius=radius * ss, fill=fill)

    def rect(box, fill):
        d.rectangle([v * ss for v in box], fill=fill)

    def ellipse(box, fill):
        d.ellipse([v * ss for v in box], fill=fill)

    # Drei Filamentspulen auf dem Regal über dem Drucker
    for cx in (160, 216, 272):
        ellipse((cx - 20, 82, cx + 20, 122), white)
        ellipse((cx - 7, 95, cx + 7, 109), clear)
    rr((112, 126, 320, 138), 6, white)          # Regalbrett
    # Geschlossener Drucker
    rr((96, 148, 336, 338), 40, white)          # Gehäuse
    rr((134, 184, 298, 302), 22, clear)         # Fenster
    rect((196, 184, 236, 228), white)           # Druckkopf
    d.polygon([(202 * ss, 228 * ss), (230 * ss, 228 * ss),
               (216 * ss, 248 * ss)], fill=white)  # Düse
    rr((152, 280, 280, 292), 5, white)          # Druckbett
    rect((168, 292, 182, 302), white)
    rect((250, 292, 264, 302), white)
    rr((124, 338, 168, 352), 6, white)          # Füße
    rr((264, 338, 308, 352), 6, white)
    ellipse((300, 312, 318, 330), clear)        # Drehknopf
    rr((122, 318, 152, 324), 3, clear)          # Lüftungsschlitze
    rr((122, 328, 152, 334), 3, clear)
    # Auf 85 % verkleinert zentrieren, damit auch Füße und Spulen
    # innerhalb der runden sicheren Zone bleiben.
    small = img.resize((int(size * 0.85), int(size * 0.85)),
                       Image.LANCZOS)
    canvas = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    off = (size - small.width) // 2
    canvas.paste(small, (off, off), small)
    return canvas


for density, size in SIZES.items():
    out = ROOT / "res" / ("mipmap-" + density) / "ic_launcher.png"
    out.parent.mkdir(parents=True, exist_ok=True)
    legacy(size).save(out)
    print(out, size)

drawable = ROOT / "res" / "drawable"
drawable.mkdir(exist_ok=True)
foreground().save(drawable / "ic_launcher_foreground.png")
monochrome().save(drawable / "ic_launcher_monochrome.png")
print("adaptiv: Vordergrund 80 % auf #E78A40 + Monochrome-Silhouette")

# In-App / Handbuch / Server-Weboberfläche
www_icon = ROOT / "assets" / "www" / "icon.png"
SRC.resize((256, 256), Image.LANCZOS).save(www_icon)
print(www_icon, 256)

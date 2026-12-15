"""Gabarit de numérotation en quatre coins adhésifs (A, B, C, D), échelle 1:1, unités en mm.

Pourquoi : une feuille entière posée sous les clous reste prisonnière du fil une
fois le portrait tendu. Ici le centre est évidé : chaque coin s'arrête à
CUT_MARGIN_MM à l'extérieur du cercle des clous, donc ni le papier ni la colle
ne passent sous un clou ou sous le fil. Les quatre coins se collent sur la
planche, clous déjà posés, en s'alignant sur les bords et les angles.

Les positions viennent de la géométrie du moteur (source de vérité unique) :
services/engine/boards/board-50x50-240-v1.json. Les frontières entre secteurs
tombent exactement sur les axes (9 h, 12 h, 3 h, 6 h) grâce au demi-pas de
décalage des clous, et le milieu de chaque secteur (entre X30 et X31) tombe
sur la diagonale : on coupe donc entre deux numéros, jamais à travers.

Usage : python scripts/coins-adhesifs.py DOSSIER_SORTIE
Produit :
  coins-A3-page-{A,B,C,D}.svg       un coin entier par feuille A3 (297 x 420 mm)
  coins-A4-page-{A,B,C,D}.svg       un coin par feuille A4, en deux moitiés (1-30 et 31-60)
  coins-assemblage.svg              aperçu des quatre coins en place sur la planche
Le PDF multipage est tiré des SVG par scripts/coins-adhesifs-pdf.cjs.
"""

from __future__ import annotations

import json
import math
import sys
from dataclasses import dataclass
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "services" / "engine"))
from stringart.geometry import BoardGeometry  # noqa: E402

INK = "#161412"
PAPER = "#ffffff"
CUT = "#8a8580"  # trait de coupe, visible sur fond noir comme sur fond blanc
FONT = "DejaVu Sans, Arial, Helvetica, sans-serif"
SERIF = "Georgia, DejaVu Serif, serif"

# Écart entre le centre d'un clou et le bord évidé du papier. Le clou fait
# 1,5 mm et le fil s'enroule à sa surface (≈ 0,9 mm du centre) : 3,5 mm laisse
# plus de 2,5 mm de marge, papier légèrement décalé compris.
CUT_MARGIN_MM = 3.5
TICK_MM = 1.6  # petit trait qui pointe vers chaque clou depuis le bord évidé
LABEL_GAP_MM = 8.5  # centre du numéro, au-delà du cercle des clous

PAGES = {"A3": (297.0, 420.0), "A4": (210.0, 297.0)}
PAGE_MARGIN_MM = 10.0
SCALE_BAR_MM = 100.0

CORNER_NAMES = {
    "fr": ["en haut à gauche", "en haut à droite", "en bas à droite", "en bas à gauche"],
}


@dataclass(frozen=True)
class Piece:
    """Un morceau adhésif : secteur, plage de clous et contour (coordonnées planche)."""

    sector: int
    first: int  # numéro du premier clou couvert (1..60)
    last: int
    outline: list[tuple[float, float]]


def _pt(g: BoardGeometry, radius: float, angle_deg: float) -> tuple[float, float]:
    c = g.board_size_mm / 2
    a = math.radians(angle_deg)
    return (c + radius * math.cos(a), c - radius * math.sin(a))


def sector_backgrounds(g: BoardGeometry) -> list[str]:
    """Fond de chaque secteur, lu dans le fichier de géométrie (A et C noirs)."""
    data = json.loads((ROOT / "services" / "engine" / "boards" / f"{g.id}.json").read_text(encoding="utf-8"))
    return list(data.get("sector_backgrounds", ["black", "white", "black", "white"]))


def cut_radius(g: BoardGeometry) -> float:
    return g.circle_diameter_mm / 2 + CUT_MARGIN_MM


def _outline(g: BoardGeometry, a_from: float, a_to: float, corner: bool) -> list[tuple[float, float]]:
    """Contour d'un morceau entre deux angles (sens horaire, a_from > a_to).

    Les frontières sont des rayons qui vont du bord évidé jusqu'au bord de la
    planche : axe horizontal/vertical, ou diagonale jusqu'à l'angle.
    """
    c = g.board_size_mm / 2
    rc = cut_radius(g)
    half = c

    def edge(angle: float) -> tuple[float, float]:
        a = math.radians(angle)
        dx, dy = math.cos(a), -math.sin(a)
        t = half / max(abs(dx), abs(dy))
        return (c + t * dx, c + t * dy)

    pts = [_pt(g, rc, a_from), edge(a_from)]
    if corner:
        mid = (a_from + a_to) / 2  # l'angle de la planche est sur la diagonale
        pts.append(edge(mid))
    pts.append(edge(a_to))
    # Arc évidé, du bout a_to au bout a_from, un point par quart de degré.
    steps = max(2, int(round(abs(a_from - a_to) * 4)))
    pts += [_pt(g, rc, a_to + (a_from - a_to) * k / steps) for k in range(steps + 1)]
    return pts


def pieces(g: BoardGeometry, split: bool) -> list[Piece]:
    """Quatre coins entiers, ou huit moitiés (coupées sur la diagonale) si split."""
    n = g.nails_per_sector
    out: list[Piece] = []
    for k in range(len(g.sectors)):
        start = g.start_angle_deg - 90.0 * k  # frontière d'entrée du secteur
        end = start - 90.0
        if not split:
            out.append(Piece(k, 1, n, _outline(g, start, end, corner=True)))
        else:
            mid = start - 45.0
            out.append(Piece(k, 1, n // 2, _outline(g, start, mid, corner=False)))
            out.append(Piece(k, n // 2 + 1, n, _outline(g, mid, end, corner=False)))
    return out


def _path(points: list[tuple[float, float]]) -> str:
    return "M " + " L ".join(f"{x:.3f} {y:.3f}" for x, y in points) + " Z"


def piece_svg(g: BoardGeometry, p: Piece, uid: str) -> list[str]:
    """Contenu d'un morceau en coordonnées planche (fond, repères, numéros, lettre, coupe)."""
    dark = sector_backgrounds(g)[p.sector] == "black"
    bg, ink = (INK, PAPER) if dark else (PAPER, INK)
    c = g.board_size_mm / 2
    r = g.circle_diameter_mm / 2
    rc = cut_radius(g)
    d = _path(p.outline)
    out = [f'<clipPath id="{uid}"><path d="{d}"/></clipPath>', f'<g clip-path="url(#{uid})">', f'<path d="{d}" fill="{bg}"/>']
    ang = g.angles_rad()
    base = p.sector * g.nails_per_sector
    for num in range(p.first, p.last + 1):
        a = ang[base + num - 1]
        ca, sa = math.cos(a), math.sin(a)
        x1, y1 = c + rc * ca, c - rc * sa
        x2, y2 = c + (rc + TICK_MM) * ca, c - (rc + TICK_MM) * sa
        out.append(f'<line x1="{x1:.3f}" y1="{y1:.3f}" x2="{x2:.3f}" y2="{y2:.3f}" stroke="{ink}" stroke-width="0.45"/>')
        tx, ty = c + (r + LABEL_GAP_MM) * ca, c - (r + LABEL_GAP_MM) * sa
        rot = -math.degrees(a) + (180 if ca < 0 else 0)
        strong = num == 1 or num % 10 == 0
        out.append(
            f'<text x="{tx:.3f}" y="{ty:.3f}" transform="rotate({rot:.3f} {tx:.3f} {ty:.3f})" fill="{ink}" '
            f'font-size="{3.6 if strong else 2.9}" font-weight="{700 if strong else 400}" '
            f'text-anchor="middle" dominant-baseline="central" font-family="{FONT}">{num}</text>'
        )
    # Lettre du secteur (et plage de numéros pour une moitié), toujours droite.
    centre = g.start_angle_deg - 90.0 * p.sector - 45.0
    letter = g.sectors[p.sector]
    if p.first == 1 and p.last == g.nails_per_sector:
        lx, ly = _pt(g, 318.0, centre)
        sub = ""
    else:
        lx, ly = _pt(g, 270.0, centre + (12.0 if p.first == 1 else -12.0))
        sub = f"{letter}{p.first} à {letter}{p.last}"
    out.append(
        f'<text x="{lx:.2f}" y="{ly + 7:.2f}" fill="{ink}" font-size="20" font-family="{SERIF}" text-anchor="middle">{letter}</text>'
    )
    if sub:
        out.append(
            f'<text x="{lx:.2f}" y="{ly + 13:.2f}" fill="{ink}" font-size="3.4" font-family="{FONT}" text-anchor="middle">{sub}</text>'
        )
    out.append("</g>")
    out.append(f'<path d="{d}" fill="none" stroke="{CUT}" stroke-width="0.3" stroke-dasharray="2 1"/>')
    return out


def _rotate(points: list[tuple[float, float]], deg: float) -> list[tuple[float, float]]:
    a = math.radians(deg)
    ca, sa = math.cos(a), math.sin(a)
    return [(x * ca - y * sa, x * sa + y * ca) for x, y in points]


def _bbox(points: list[tuple[float, float]]) -> tuple[float, float, float, float]:
    xs, ys = [p[0] for p in points], [p[1] for p in points]
    return min(xs), min(ys), max(xs), max(ys)


def layout(p: Piece, rotation: float, x: float, y: float) -> tuple[str, tuple[float, float, float, float]]:
    """Transformation SVG qui tourne le morceau puis place son coin haut-gauche en (x, y)."""
    x0, y0, x1, y1 = _bbox(_rotate(p.outline, rotation))
    tf = f"translate({x - x0:.3f} {y - y0:.3f}) rotate({rotation:g})"
    return tf, (x, y, x + x1 - x0, y + y1 - y0)


def _upright_rotation(p: Piece) -> float:
    """Rotation (multiple de 90°) qui met le morceau à la verticale, le plus compact en largeur."""
    def width(r: float) -> float:
        x0, _, x1, _ = _bbox(_rotate(p.outline, r))
        return round(x1 - x0, 1)

    # À largeur égale on préfère ne pas tourner (0°), puis un quart de tour (90°).
    return min((0.0, 90.0, 270.0, 180.0), key=lambda r: (width(r), (0.0, 90.0, 270.0, 180.0).index(r)))


def page_svg(g: BoardGeometry, fmt: str, sector: int) -> tuple[str, list[tuple[float, float, float, float]]]:
    """Une feuille par coin. Renvoie le SVG et les boîtes des morceaux (pour les tests)."""
    w, h = PAGES[fmt]
    m = PAGE_MARGIN_MM
    letter = g.sectors[sector]
    body: list[str] = [f'<rect width="{w}" height="{h}" fill="#fff"/>']
    boxes = []
    if fmt == "A3":
        (p,) = [q for q in pieces(g, split=False) if q.sector == sector]
        # On garde l'orientation de la planche : le coin se lit tel qu'il sera collé.
        tf, box = layout(p, 0.0, (w - (_bbox(p.outline)[2] - _bbox(p.outline)[0])) / 2, m + 14)
        body += [f'<g transform="{tf}">', *piece_svg(g, p, f"p{letter}"), "</g>"]
        boxes.append(box)
    else:
        halves = [q for q in pieces(g, split=True) if q.sector == sector]
        rots = [_upright_rotation(q) for q in halves]
        widths = [(lambda b: b[2] - b[0])(_bbox(_rotate(q.outline, r))) for q, r in zip(halves, rots)]
        gap = 14.0
        x = (w - sum(widths) - gap) / 2
        for i, (q, r) in enumerate(zip(halves, rots)):
            tf, box = layout(q, r, x, m + 14)
            body += [f'<g transform="{tf}">', *piece_svg(g, q, f"p{letter}{i}"), "</g>"]
            boxes.append(box)
            x = box[2] + gap
    corner = CORNER_NAMES["fr"][sector]
    count = "1 morceau" if fmt == "A3" else "2 morceaux (à coller bord à bord sur la diagonale)"
    body.append(
        f'<text x="{m}" y="{m + 4}" font-size="5" font-weight="700" font-family="{FONT}" fill="#000">'
        f"Coin {letter} · {corner} de la planche</text>"
    )
    body.append(
        f'<text x="{m}" y="{m + 9.5}" font-size="3" font-family="{FONT}" fill="#000">'
        f"Papier adhésif {fmt} · imprimer à 100 % (taille réelle) · {count} · découper sur les pointillés</text>"
    )
    # Barre de contrôle d'échelle en bas de page.
    by = h - m - 8
    body.append(f'<g stroke="#000" stroke-width="0.3"><line x1="{m}" y1="{by}" x2="{m + SCALE_BAR_MM}" y2="{by}"/>')
    for k in range(0, int(SCALE_BAR_MM) + 1, 10):
        tick = 3 if k % 50 == 0 else 1.5
        body.append(f'<line x1="{m + k}" y1="{by - tick}" x2="{m + k}" y2="{by}"/>')
    body.append("</g>")
    body.append(
        f'<text x="{m}" y="{by + 5}" font-size="3" font-family="{FONT}" fill="#000">'
        f"Contrôle : cette règle doit mesurer exactement 10 cm. Sinon, réimprimer sans « ajuster à la page ».</text>"
    )
    body.append(
        f'<text x="{w - m}" y="{h - m}" font-size="2.6" font-family="{FONT}" fill="#555" text-anchor="end">'
        f"{g.id} · bord évidé à {CUT_MARGIN_MM:g} mm à l'extérieur des clous · échelle 1:1</text>"
    )
    return svg(w, h, body), boxes


def assembly_svg(g: BoardGeometry) -> str:
    """Aperçu : la planche, ses clous et les quatre coins collés."""
    size = g.board_size_mm
    body = [f'<rect width="{size}" height="{size}" fill="#c9a77a"/>']
    for p in pieces(g, split=False):
        body += piece_svg(g, p, f"a{p.sector}")
    for x, y in g.positions_mm():
        body.append(f'<circle cx="{x:.3f}" cy="{y:.3f}" r="{g.nail_diameter_mm / 2:.3f}" fill="#b08d3c" stroke="#5a4a20" stroke-width="0.2"/>')
    return svg(size, size, body)


def svg(width: float, height: float, body: list[str]) -> str:
    return (
        f'<svg xmlns="http://www.w3.org/2000/svg" width="{width}mm" height="{height}mm" viewBox="0 0 {width} {height}">\n'
        + "\n".join(body)
        + "\n</svg>\n"
    )


def main(out_dir: Path) -> None:
    g = BoardGeometry.load()
    out_dir.mkdir(parents=True, exist_ok=True)
    for fmt in PAGES:
        for k, letter in enumerate(g.sectors):
            content, _ = page_svg(g, fmt, k)
            (out_dir / f"coins-{fmt}-page-{letter}.svg").write_text(content, encoding="utf-8")
    (out_dir / "coins-assemblage.svg").write_text(assembly_svg(g), encoding="utf-8")
    print("ok", out_dir)


if __name__ == "__main__":
    main(Path(sys.argv[1]))

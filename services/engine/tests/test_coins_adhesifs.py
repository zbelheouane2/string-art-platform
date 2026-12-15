"""Gabarit en quatre coins adhésifs (scripts/coins-adhesifs.py)."""

from __future__ import annotations

import importlib.util
import math
import sys
from pathlib import Path

import pytest

from stringart.geometry import BoardGeometry

SCRIPT = Path(__file__).resolve().parents[3] / "scripts" / "coins-adhesifs.py"
spec = importlib.util.spec_from_file_location("coins_adhesifs", SCRIPT)
coins = importlib.util.module_from_spec(spec)
sys.modules[spec.name] = coins  # requis par @dataclass
spec.loader.exec_module(coins)


def inside(pt, poly) -> bool:
    x, y = pt
    hit = False
    for (x1, y1), (x2, y2) in zip(poly, poly[1:] + poly[:1]):
        if (y1 > y) != (y2 > y) and x < x1 + (y - y1) * (x2 - x1) / (y2 - y1):
            hit = not hit
    return hit


def area(poly) -> float:
    return abs(sum(x1 * y2 - x2 * y1 for (x1, y1), (x2, y2) in zip(poly, poly[1:] + poly[:1]))) / 2


@pytest.fixture(scope="module")
def g() -> BoardGeometry:
    return BoardGeometry.load()


@pytest.mark.parametrize("split", [False, True])
def test_paper_never_reaches_the_nails(g, split):
    c = g.board_size_mm / 2
    nail_outer = g.circle_diameter_mm / 2 + g.nail_diameter_mm / 2
    for p in coins.pieces(g, split):
        nearest = min(math.hypot(x - c, y - c) for x, y in p.outline)
        assert nearest >= nail_outer + 2.5  # ni papier ni colle sous un clou ou sous le fil
        for x, y in p.outline:
            assert -1e-6 <= x <= g.board_size_mm + 1e-6 and -1e-6 <= y <= g.board_size_mm + 1e-6


@pytest.mark.parametrize("split", [False, True])
def test_each_number_sits_on_exactly_its_own_piece(g, split):
    c = g.board_size_mm / 2
    r = g.circle_diameter_mm / 2 + coins.LABEL_GAP_MM
    ps = coins.pieces(g, split)
    for i, a in enumerate(g.angles_rad()):
        sector, n = divmod(i, g.nails_per_sector)
        # centre du numéro et ses extrémités tangentielles (± 2 mm) : jamais coupés
        for dt in (-2.0, 0.0, 2.0):
            pt = (c + r * math.cos(a) - dt * math.sin(a), c - r * math.sin(a) - dt * math.cos(a))
            owners = [p for p in ps if inside(pt, p.outline)]
            assert len(owners) == 1, g.label(i)
            assert owners[0].sector == sector and owners[0].first <= n + 1 <= owners[0].last


@pytest.mark.parametrize("split", [False, True])
def test_pieces_cover_the_board_outside_the_cut(g, split):
    expected = g.board_size_mm**2 - math.pi * coins.cut_radius(g) ** 2
    total = sum(area(p.outline) for p in coins.pieces(g, split))
    assert total == pytest.approx(expected, rel=2e-3)


@pytest.mark.parametrize("fmt", ["A3", "A4"])
def test_pieces_fit_their_page(g, fmt):
    w, h = coins.PAGES[fmt]
    for k in range(4):
        svg, boxes = coins.page_svg(g, fmt, k)
        assert svg.startswith(f'<svg xmlns="http://www.w3.org/2000/svg" width="{w}mm" height="{h}mm"')
        for x0, y0, x1, y1 in boxes:
            assert x0 >= 8 and y0 >= 8 and x1 <= w - 8 and y1 <= h - 20  # marge imprimante + règle de contrôle
        for a, b in zip(boxes, boxes[1:]):
            assert a[2] < b[0]  # les deux moitiés ne se chevauchent pas

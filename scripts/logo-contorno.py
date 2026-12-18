"""Logo B em contorno (pendência da marca): troca o <text> "DRAFT RIVALS" dos SVGs do logo por
caminhos (paths) tirados da própria fonte do jogo, Barlow Condensed 900 (licença OFL, em
public/fonts). Assim o logo não depende da fonte instalada para aparecer igual.

Uso (precisa do fontTools com suporte a woff2, só para gerar; não é dependência do jogo):
    python3 -m venv /tmp/ft && /tmp/ft/bin/pip install "fonttools[woff]" brotli
    /tmp/ft/bin/python scripts/logo-contorno.py
"""
import re
from pathlib import Path

from fontTools.pens.svgPathPen import SVGPathPen
from fontTools.pens.transformPen import TransformPen
from fontTools.ttLib import TTFont

ROOT = Path(__file__).resolve().parent.parent
FONT = TTFont(ROOT / 'public/fonts/barlow-condensed-latin-900-normal.woff2')
GLYPHS = FONT.getGlyphSet()
CMAP = FONT.getBestCmap()
UPM = FONT['head'].unitsPerEm
FILES = ['brand/propostas/b-nome.svg', 'brand/propostas/b-horizontal.svg', 'brand/propostas/b-empilhado.svg']
TEXT_RE = re.compile(r'<text x="([\d.]+)" y="([\d.]+)" font-size="([\d.]+)" font-weight="900" letter-spacing="([\d.]+)em" '
                     r'text-anchor="(start|middle)" fill="currentColor">DRAFT<tspan fill="([^"]+)" dx="([\d.]+)">RIVALS</tspan></text>')


def kern(left, right):
    """Ajuste do par (recurso "kern" do GPOS, como o navegador aplica), em unidades da fonte.
    Pega o primeiro subtable que cobre o par (formatos 1 e 2 do PairPos)."""
    if left is None:
        return 0
    a, b = CMAP[ord(left)], CMAP[ord(right)]
    gpos = FONT['GPOS'].table
    idx = sorted({i for fr in gpos.FeatureList.FeatureRecord if fr.FeatureTag == 'kern' for i in fr.Feature.LookupListIndex})
    for i in idx:
        lk = gpos.LookupList.Lookup[i]
        if lk.LookupType != 2:
            continue
        for st in lk.SubTable:
            if a not in st.Coverage.glyphs:
                continue
            if st.Format == 1:
                ps = st.PairSet[st.Coverage.glyphs.index(a)]
                for rec in ps.PairValueRecord:
                    if rec.SecondGlyph == b:
                        return getattr(rec.Value1, 'XAdvance', 0) or 0
            else:
                c1 = st.ClassDef1.classDefs.get(a, 0)
                c2 = st.ClassDef2.classDefs.get(b, 0)
                v = st.Class1Record[c1].Class2Record[c2].Value1
                adj = getattr(v, 'XAdvance', 0) or 0 if v else 0
                if adj:
                    return adj
    return 0


def advance(ch, size, spacing, nxt=None):
    k = kern(ch, nxt) if nxt else 0
    return (FONT['hmtx'][CMAP[ord(ch)]][0] + k) * size / UPM + spacing * size


def word_path(word, x, baseline, size, spacing):
    """Caminho SVG de uma palavra a partir de x (linha de base em baseline). Devolve (d, x final)."""
    k = size / UPM
    parts = []
    for i, ch in enumerate(word):
        pen = SVGPathPen(GLYPHS)
        GLYPHS[CMAP[ord(ch)]].draw(TransformPen(pen, (k, 0, 0, -k, x, baseline)))
        parts.append(pen.getCommands())
        nxt = word[i + 1] if i + 1 < len(word) else None
        x += advance(ch, size, spacing, nxt)
    return ' '.join(parts), x


def outline(m):
    x, y, size, spacing, anchor, grey, dx = m.groups()
    x, y, size, spacing, dx = float(x), float(y), float(size), float(spacing), float(dx)
    width = lambda w: sum(advance(c, size, spacing, w[i + 1] if i + 1 < len(w) else None) for i, c in enumerate(w))
    total = width('DRAFT') + dx + width('RIVALS')
    start = x - total / 2 if anchor == 'middle' else x
    d1, end1 = word_path('DRAFT', start, y, size, spacing)
    d2, _ = word_path('RIVALS', end1 + dx, y, size, spacing)
    return (f'<g aria-label="DRAFT RIVALS"><path fill="currentColor" d="{d1}"/>'
            f'<path fill="{grey}" d="{d2}"/></g>')


for rel in FILES:
    p = ROOT / rel
    svg = p.read_text(encoding='utf-8')
    new, n = TEXT_RE.subn(outline, svg)
    if n != 1:
        raise SystemExit(f'{rel}: esperava 1 texto do logo, achei {n}')
    if '<text' not in new:  # sem texto, a fonte embutida não é mais necessária
        new = re.sub(r'<style>@font-face.*?</style>', '', new, flags=re.S)
    p.write_text(new, encoding='utf-8')
    print(f'{rel}: texto convertido em contorno')

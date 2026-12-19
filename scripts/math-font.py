"""The font the formulas are set in (docs/specs/formulas-for-people.md, item 30): STIX Two Math, under the
SIL Open Font Licence, cut to the letters a formula uses. It writes three files that must agree:

- apps/web/src/board/fonts/stix-two-math.woff2, which the page loads with the first formula;
- crates/applied-server/fonts/StixTwoMath.ttf, the same, for the thumbnails;
- crates/applied-formulas/src/font.rs, the widths and the boxes of its letters, which the layout reads.

The taller brackets, the taller roots and the larger sums are letters of the font without a code: they are
given one here, from U+F100, and font.rs lists them by the letter they are a taller one of.

Run once, and again only to add letters: python scripts/math-font.py <stix-two-math-latin-400-normal.woff2>
(from the package @fontsource/stix-two-math), with fonttools and brotli installed.
"""

import sys
from pathlib import Path

from fontTools.pens.boundsPen import BoundsPen
from fontTools.subset import Options, Subsetter
from fontTools.ttLib import TTFont

ROOT = Path(__file__).resolve().parent.parent
LETTERS = [
    *range(0x20, 0x7F),
    *range(0xA0, 0x180),
    *range(0x391, 0x3CA),
    0x3D1, 0x3D5, 0x3D6, 0x3F1, 0x3F5,
    0x2013, 0x2014, 0x2018, 0x2019, 0x201C, 0x201D, 0x2026, 0x2032, 0x210E,
    0x2190, 0x2192, 0x21D2, 0x2202, 0x2207, 0x2208, 0x220F, 0x2211, 0x2212, 0x221A, 0x221E, 0x222B,
    0x2248, 0x2260, 0x2264, 0x2265, 0x22C5, 0x25A1,
]
# The letters that have taller ones, and the first code given to those
# The slanted letters and the accents drawn alone are given a code of three bytes too: an accent by its own
# code would be drawn over what comes before it, whatever its place. The slanted A is U+F241, the slanted
# alpha U+F331 (layout.rs, slanted)
SLANTED = {
    **{0xF200 + 0x41 + i: 0x1D434 + i for i in range(26)},
    **{0xF200 + 0x61 + i: 0x1D44E + i for i in range(26)},
    0xF200 + 0x68: 0x210E,
    **{0xF300 + 0x11 + i: 0x1D6E2 + i for i in range(17)},
    **{0xF300 + 0x23 + i: 0x1D6F4 + i for i in range(7)},
    **{0xF300 + 0x31 + i: 0x1D6FC + i for i in range(25)},
}
ACCENTS = {0xF1F0: 0x302, 0xF1F1: 0x307, 0xF1F2: 0x20D7}
TALL = [0x28, 0x29, 0x5B, 0x5D, 0x7C, 0x221A, 0x2211, 0x220F, 0x222B, 0x302, 0x20D7]
FIRST_TALL = 0xF100


def main() -> None:
    font = TTFont(sys.argv[1])
    cmap = font.getBestCmap()
    variants = font["MATH"].table.MathVariants
    glyph_set = font.getGlyphSet()
    tall: list[tuple[int, list[int]]] = []
    code = FIRST_TALL

    def construction(coverage, constructions, name):
        if coverage and name in coverage.glyphs:
            return constructions[coverage.glyphs.index(name)]
        return None

    for letter in TALL:
        name = cmap[letter]
        found = construction(
            variants.VertGlyphCoverage, variants.VertGlyphConstruction, name
        ) or construction(variants.HorizGlyphCoverage, variants.HorizGlyphConstruction, name)
        codes = []
        for record in (found.MathGlyphVariantRecord if found else [])[:8]:
            if record.VariantGlyph == name:
                continue
            for table in font["cmap"].tables:
                if table.isUnicode() and table.format in (4, 12):
                    table.cmap[code] = record.VariantGlyph
            codes.append(code)
            code += 1
        tall.append((next((mine for mine, c in ACCENTS.items() if c == letter), letter), codes))

    cmap = dict(cmap)
    for mine, letter in {**SLANTED, **ACCENTS}.items():
        if letter in cmap:
            for table in font["cmap"].tables:
                if table.isUnicode() and table.format in (4, 12):
                    table.cmap[mine] = cmap[letter]

    kept = [*SLANTED, *ACCENTS] + [c for c in LETTERS if c in cmap] + [c for _, codes in tall for c in codes]
    options = Options()
    options.layout_features = []
    options.drop_tables += ["MATH", "DSIG"]
    options.hinting = False
    options.name_IDs = [0, 1, 2, 4, 6, 13, 14]
    subsetter = Subsetter(options)
    subsetter.populate(unicodes=kept)
    subsetter.subset(font)

    web = ROOT / "apps/web/src/board/fonts"
    web.mkdir(exist_ok=True)
    font.flavor = None
    font.save(ROOT / "crates/applied-server/fonts/StixTwoMath.ttf")
    font.flavor = "woff2"
    font.save(web / "stix-two-math.woff2")

    cmap = font.getBestCmap()
    glyph_set = font.getGlyphSet()
    rows = []

    for c in sorted(set(kept)):
        name = cmap[c]
        pen = BoundsPen(glyph_set)
        glyph_set[name].draw(pen)
        left, bottom, right, top = (round(v) for v in pen.bounds or (0, 0, 0, 0))
        rows.append((c, font["hmtx"][name][0], left, bottom, right, top))

    written = "\n".join(
        f"    ('\\u{{{c:X}}}', [{', '.join(map(str, row))}])," for c, *row in rows
    )
    taller = "\n".join(
        f"    ('\\u{{{letter:X}}}', &[{', '.join(f"'\\u{{{c:X}}}'" for c in codes)}]),"
        for letter, codes in tall
    )
    (ROOT / "crates/applied-formulas/src/font.rs").write_text(
        f"""// The letters of the font the formulas are set in, written by scripts/math-font.py: STIX Two Math cut to
// what a formula uses. Each letter has its advance, then its box's left, bottom, right and top, in
// thousandths of the font's size from the pen on the baseline, upward positive.

#[rustfmt::skip]
pub(crate) const LETTERS: &[(char, [i16; 5])] = &[
{written}
];

/// The taller ones of a letter, each taller than the last.
#[rustfmt::skip]
pub(crate) const TALLER: &[(char, &[char])] = &[
{taller}
];
""",
        encoding="utf-8",
        newline="\n",
    )
    print(len(rows), "letters")


main()

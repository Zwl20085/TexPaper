"""Subsets Liberation fonts for text inside vector figures: python3 scripts/build-figure-fonts.py. Needs fonttools."""
import subprocess, pathlib
from fontTools import subset
from fontTools.ttLib import TTFont
U = "0020-007E,00A0-017F,0370-03FF,2010-2027,2030-203A,2070-209F,20AC,2100-2126,2190-21FF,2200-22FF,25A0-25FF"
files = [l.split(':')[0] for l in subprocess.check_output(['fc-list'], text=True).splitlines() if 'Liberation' in l]
out = pathlib.Path(__file__).parent.parent / 'public/fonts'
for fam in ('Sans', 'Serif'):
    for style, o in (('Regular', 'r'), ('Bold', 'b'), ('Italic', 'i'), ('BoldItalic', 'z')):
        f = TTFont(next(x for x in files if x.endswith(f'Liberation{fam}-{style}.ttf')))
        opt = subset.Options(hinting=False, glyph_names=True, notdef_outline=True, layout_features=[], drop_tables=['FFTM', 'GPOS', 'GSUB', 'GDEF', 'kern'])
        s = subset.Subsetter(opt); s.populate(unicodes=[c for r in U.split(',') for c in (lambda a: range(int(a[0], 16), int(a[-1], 16) + 1))(r.split('-'))]); s.subset(f)
        # The licence reserves the name Liberation for unmodified fonts.
        for n in f['name'].names:
            if n.nameID in (1, 3, 4, 6, 16): n.string = f'Paper{fam}' + ('' if n.nameID in (1, 16) else f'-{style}')
        f.save(out / f'{fam.lower()}-{o}.ttf')

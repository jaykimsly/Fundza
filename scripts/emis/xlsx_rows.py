"""Minimal, dependency-free reader for the DBE EMIS master list (.xlsx).

Streams the first worksheet and yields each row as a list of cell strings.
Only handles what the EMIS export uses: shared strings, inline strings and numbers.
"""
import re
import sys
import zipfile
import xml.etree.ElementTree as ET

NS = '{http://schemas.openxmlformats.org/spreadsheetml/2006/main}'


def _col_index(ref):
    letters = re.match(r'[A-Z]+', ref).group(0)
    n = 0
    for ch in letters:
        n = n * 26 + (ord(ch) - 64)
    return n - 1


def rows(path):
    with zipfile.ZipFile(path) as z:
        shared = []
        if 'xl/sharedStrings.xml' in z.namelist():
            for _, el in ET.iterparse(z.open('xl/sharedStrings.xml')):
                if el.tag == NS + 'si':
                    shared.append(''.join(t.text or '' for t in el.iter(NS + 't')))
                    el.clear()
        sheet = 'xl/worksheets/sheet1.xml'
        for _, el in ET.iterparse(z.open(sheet)):
            if el.tag != NS + 'row':
                continue
            out = []
            for c in el.findall(NS + 'c'):
                i = _col_index(c.get('r'))
                while len(out) < i:
                    out.append('')
                t = c.get('t')
                v = c.find(NS + 'v')
                if t == 's' and v is not None:
                    out.append(shared[int(v.text)])
                elif t == 'inlineStr':
                    out.append(''.join(x.text or '' for x in c.iter(NS + 't')))
                else:
                    out.append(v.text if v is not None and v.text is not None else '')
            yield out
            el.clear()


if __name__ == '__main__':
    for n, r in enumerate(rows(sys.argv[1])):
        print(r)
        if n >= int(sys.argv[2] if len(sys.argv) > 2 else 3):
            break

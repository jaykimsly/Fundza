"""Build SQL that loads the DBE EMIS national school master list into public.schools.

Usage:
    python3 -I scripts/emis/build_schools_sql.py <National.xlsx> <out.sql> [--source-date YYYY-MM-DD] [--label "DBE EMIS Masterlist Q3 2025"]

Source: https://www.education.gov.za/Programmes/EMIS/EMISDownloads.aspx ("National" file).
The output upserts on emis_number, so re-running with a newer quarter updates schools in place.
It also refreshes public.education_districts with school counts per district.
"""
import argparse
import collections
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from xlsx_rows import rows  # noqa: E402

PROVINCES = {
    'EC': 'Eastern Cape', 'FS': 'Free State', 'GT': 'Gauteng', 'KZN': 'KwaZulu-Natal', 'LP': 'Limpopo',
    'MP': 'Mpumalanga', 'NW': 'North West', 'NC': 'Northern Cape', 'WC': 'Western Cape',
}
# The master list has a phase, not a grade list. 0 = Grade R.
PHASE_GRADES = {
    'PRIMARY SCHOOL': list(range(0, 8)),
    'INTERMEDIATE SCHOOL': list(range(4, 10)),
    'SECONDARY SCHOOL': list(range(8, 13)),
    'COMBINED SCHOOL': list(range(0, 13)),
    'SPECIAL NEEDS EDUCATION SCHOOL': list(range(0, 13)),
    'HOSPITAL SCHOOL': list(range(0, 13)),
    'SCHOOL OF SKILLS': [],
    'ECD': [0],
}
UNKNOWN = {'', '99', 'UNKNOWN', 'Unknown', 'unknown', 'N/A', 'NA', '0', 'NULL', 'null', 'None', '-'}
SMALL_WORDS = {'of', 'and', 'the', 'for', 'in', 'van', 'der', 'de'}
KEEP_UPPER = {'ss', 'ps', 'js', 'hs', 'lsen', 'cps', 'sss', 'ii', 'iii', 'iv', 'nhs', 'jss'}


def clean(value):
    v = ' '.join(str(value or '').split())
    return None if v in UNKNOWN else v


def nice(name):
    words = ' '.join(str(name or '').split()).lower().split(' ')
    out = []
    for i, w in enumerate(words):
        if w in KEEP_UPPER:
            out.append(w.upper())
        elif i > 0 and w in SMALL_WORDS:
            out.append(w)
        else:
            out.append('-'.join(p[:1].upper() + p[1:] for p in w.split('-')))
    return ' '.join(out)


def sql(v):
    if v is None:
        return 'null'
    if isinstance(v, (int, float)):
        return str(v)
    if isinstance(v, list):
        return "'{" + ','.join(str(x) for x in v) + "}'::integer[]"
    return "'" + str(v).replace("'", "''") + "'"


def num(v):
    v = clean(v)
    try:
        return float(v) if v is not None else None
    except ValueError:
        return None


def integer(v):
    f = num(v)
    return int(f) if f is not None else None


COLUMNS = [
    'emis_number', 'name', 'province', 'town', 'area', 'suburb', 'district', 'municipality', 'circuit', 'phase',
    'sector', 'type', 'school_type', 'specialisation', 'status', 'active', 'grades_offered', 'curriculum',
    'latitude', 'longitude', 'phone', 'email', 'street_address', 'postal_address', 'quintile', 'no_fee_school',
    'urban_rural', 'exam_number', 'exam_centre', 'section21', 'learners_2025', 'educators_2025',
    'data_source', 'data_source_date', 'data_year',
]


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('xlsx')
    ap.add_argument('out')
    ap.add_argument('--source-date', default='2025-09-30')
    ap.add_argument('--label', default='DBE EMIS Masterlist Q3 2025')
    args = ap.parse_args()

    it = rows(args.xlsx)
    head = next(it)
    idx = {h: i for i, h in enumerate(head)}
    g = lambda r, k: r[idx[k]] if idx[k] < len(r) else ''

    records = []
    districts = collections.Counter()
    for r in it:
        emis = clean(g(r, 'NatEmis'))
        name = clean(g(r, 'Official_Institution_Name'))
        prov = PROVINCES.get((g(r, 'Province') or '').strip().upper())
        if not emis or not name or not prov:
            continue
        phase = (g(r, 'Phase_PED') or '').strip().upper()
        status = (g(r, 'Status') or '').strip().upper()
        district = clean(g(r, 'EIDistrict'))
        district = nice(district) if district else None
        if district:
            districts[(prov, district)] += 1
        records.append({
            'emis_number': emis,
            'name': nice(name),
            'province': prov,
            'town': nice(clean(g(r, 'Town_City'))) if clean(g(r, 'Town_City')) else None,
            'area': nice(clean(g(r, 'Township_Village'))) if clean(g(r, 'Township_Village')) else None,
            'suburb': nice(clean(g(r, 'Suburb'))) if clean(g(r, 'Suburb')) else None,
            'district': district,
            'municipality': nice(clean(g(r, 'LMunName'))) if clean(g(r, 'LMunName')) else None,
            'circuit': nice(clean(g(r, 'EICircuit'))) if clean(g(r, 'EICircuit')) else None,
            'phase': nice(phase) if phase else None,
            'sector': (clean(g(r, 'Sector')) or '').lower() or None,
            'type': (clean(g(r, 'Sector')) or 'public').lower(),
            'school_type': nice(clean(g(r, 'Type_DoE'))) if clean(g(r, 'Type_DoE')) else None,
            'specialisation': nice(clean(g(r, 'Specialisation'))) if clean(g(r, 'Specialisation')) else None,
            'status': status.lower() or None,
            'active': status in ('OPEN', 'PENDING OPEN'),
            'grades_offered': PHASE_GRADES.get(phase, []),
            'curriculum': 'CAPS',
            'latitude': num(g(r, 'GIS_Lat')),
            'longitude': num(g(r, 'GIS_Long')),
            'phone': clean(g(r, 'Telephone')),
            'email': clean(g(r, 'Email')),
            'street_address': clean(g(r, 'StreetAddress')),
            'postal_address': clean(g(r, 'PostalAddress')),
            'quintile': clean(g(r, 'Quintile')),
            'no_fee_school': clean(g(r, 'NoFeeSchool')),
            'urban_rural': clean(g(r, 'Urban_Rural')),
            'exam_number': clean(g(r, 'ExamNo')),
            'exam_centre': clean(g(r, 'ExamCentre')),
            'section21': clean(g(r, 'Section21')),
            'learners_2025': integer(g(r, 'Learners2025')),
            'educators_2025': integer(g(r, 'Educators2025')),
            'data_source': args.label,
            'data_source_date': args.source_date,
            'data_year': integer(g(r, 'DataYear')),
        })

    with open(args.out, 'w') as f:
        f.write(f'-- Generated by scripts/emis/build_schools_sql.py from {os.path.basename(args.xlsx)} ({args.label}).\n')
        f.write(f'-- {len(records)} schools, {len(districts)} districts.\nbegin;\n')
        updates = ', '.join(f'{c} = excluded.{c}' for c in COLUMNS if c != 'emis_number')
        for start in range(0, len(records), 500):
            batch = records[start:start + 500]
            values = ',\n'.join('(' + ', '.join(sql(rec[c]) for c in COLUMNS) + ')' for rec in batch)
            f.write(f'insert into public.schools ({", ".join(COLUMNS)}) values\n{values}\n'
                    f'on conflict (emis_number) do update set {updates}, updated_at = now();\n')
        f.write('insert into public.education_districts (province, name, school_count, data_source, data_source_date) values\n')
        f.write(',\n'.join(f'({sql(p)}, {sql(d)}, {n}, {sql(args.label)}, {sql(args.source_date)})' for (p, d), n in sorted(districts.items())))
        f.write('\non conflict (province, name) do update set school_count = excluded.school_count, '
                'data_source = excluded.data_source, data_source_date = excluded.data_source_date, updated_at = now();\n')
        f.write('commit;\n')

    by_prov = collections.Counter(r['province'] for r in records)
    fet = sum(1 for r in records if r['active'] and set(r['grades_offered']) & {10, 11, 12})
    print(f'{len(records)} schools ({fet} active schools offering Grades 10-12), {len(districts)} districts')
    for p, n in sorted(by_prov.items()):
        print(f'  {p}: {n}')


if __name__ == '__main__':
    main()

# NSC exam timetables

`exam_timetable` holds per-paper dates. National NSC timetables come from the official DBE PDFs:

- Oct/Nov 2026 NSC: https://www.education.gov.za/Portals/0/Documents/Publications/2026/2026%20Nov%20NSC%20Timetable.pdf (233 papers)
- May/June 2026 SC/NSC: https://www.education.gov.za/LinkClick.aspx?fileticket=obK1Kqw2cms%3d&tabid=627&portalid=0&mid=1647 (231 papers)
- May/June 2027: not published yet (check early 2027).
- Provincial trial (preparatory) timetables are not published on education.gov.za; add them per province with
  `scope = 'provincial'` (or per district with `scope = 'district'`) when a provincial department publishes them.

Transcribe a PDF into the JSON shape described in `build_timetable_sql.py`, then:

```bash
python3 -I scripts/exams/build_timetable_sql.py timetable.json /tmp/timetable.sql
docker exec -i supabase_db_Fundza psql -U postgres -d postgres -v ON_ERROR_STOP=1 < /tmp/timetable.sql
```

Subject names stay exactly as DBE prints them ("siSwati HL", "English FAL"); `lib/exam-dates.ts` expands
HL/FAL/SAL when matching them to a learner's subjects.

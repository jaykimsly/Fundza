'use client';

import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import AppLoader from '@/components/AppLoader';
import ProfileMediaUploader from '@/components/ProfileMediaUploader';
import GradeYearField, { type GradeYear } from '@/components/GradeYearField';
import { loadEnrolmentYears } from '@/lib/enrolment-history';
import { Badge, Button, FormError, PageHeader, Panel, SelectField, TextField } from '@/components/ui';
import { supabase } from '@/lib/supabase';
import type { Grade, School, SubjectCatalog } from '@/types';
import { gradeYearChoice, schoolYear } from '@/lib/school-calendar';
import { MIN_SUBJECTS, gradeYearErrorMessage } from '@/lib/school-progress';
import { isMissingSchema } from '@/lib/schema-guard';

const PROVINCES = ['Eastern Cape', 'Free State', 'Gauteng', 'KwaZulu-Natal', 'Limpopo', 'Mpumalanga', 'North West', 'Northern Cape', 'Western Cape'];
const UNLISTED = '__unlisted__';

type SubjectRow = {
  subject_id: string;
  name: string;
  is_compulsory: boolean;
  current: number;
  target: number;
  selected: boolean;
};

const clampMark = (value: number) => Math.min(100, Math.max(0, Number.isFinite(value) ? Math.round(value) : 0));

export default function EditProfilePage() {
  const router = useRouter();
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [student, setStudent] = useState<any>(null);
  const [name, setName] = useState('');
  const [schools, setSchools] = useState<School[]>([]);
  const [grades, setGrades] = useState<Grade[]>([]);
  const [schoolChoice, setSchoolChoice] = useState('');
  const [unlistedSchoolName, setUnlistedSchoolName] = useState('');
  const [province, setProvince] = useState('');
  const [selectedGrade, setSelectedGrade] = useState('');
  // From Term 4 to the next school year, a changed grade may be for the year ending or the next one.
  const [yearChoice] = useState(() => gradeYearChoice());
  const [gradeYear, setGradeYear] = useState<GradeYear>('');
  const [hasNextYear, setHasNextYear] = useState(false);
  const [careerPathway, setCareerPathway] = useState('university');
  const [targetDegree, setTargetDegree] = useState('');
  const [targetUni, setTargetUni] = useState('');
  const [subjects, setSubjects] = useState<SubjectRow[]>([]);
  const [savedSubjectIds, setSavedSubjectIds] = useState<string[]>([]);
  const [showAddSubjects, setShowAddSubjects] = useState(false);
  const [avatarUrl, setAvatarUrl] = useState('');
  const [backgroundUrl, setBackgroundUrl] = useState('');

  const loadSubjects = async (gradeId: string, studentId?: string) => {
    const [{ data: catalog }, { data: saved }] = await Promise.all([
      supabase.from('subjects_catalog').select('*').eq('grade_id', gradeId).eq('curriculum', 'CAPS').order('is_compulsory', { ascending: false }).order('name'),
      studentId ? supabase.from('student_subjects').select('subject_id, current_percentage, target_percentage').eq('student_id', studentId) : Promise.resolve({ data: [] as any[] }),
    ]);
    const savedMap = new Map((saved || []).map((s: any) => [s.subject_id, s]));
    setSavedSubjectIds((saved || []).map((s: any) => s.subject_id));
    setSubjects((catalog || []).map((subject: SubjectCatalog) => {
      const existing: any = savedMap.get(subject.id);
      return {
        subject_id: subject.id,
        name: subject.name,
        is_compulsory: Boolean(subject.is_compulsory),
        current: existing?.current_percentage ?? 0,
        target: existing?.target_percentage ?? 60,
        selected: Boolean(existing) || Boolean(subject.is_compulsory),
      };
    }));
  };

  const loadMedia = async (studentId: string) => {
    const { data: media } = await supabase.from('student_profile_media').select('avatar_path, background_path').eq('student_id', studentId).maybeSingle();
    if (!media) return;
    const paths = [media.avatar_path, media.background_path].filter(Boolean) as string[];
    const signed = await Promise.all(paths.map((path) => supabase.storage.from('student-identity').createSignedUrl(path, 3600)));
    const urls = signed.map((result) => result.data?.signedUrl || '');
    if (media.avatar_path) setAvatarUrl(urls[paths.indexOf(media.avatar_path)] || '');
    if (media.background_path) setBackgroundUrl(urls[paths.indexOf(media.background_path)] || '');
  };

  useEffect(() => {
    const load = async () => {
      const { data: { session } } = await supabase.auth.getSession();
      if (!session) { router.push('/login'); return; }
      const [{ data: currentStudent, error: studentError }, { data: schoolsData }, { data: gradesData }] = await Promise.all([
        supabase.from('students').select('*').eq('auth_user_id', session.user.id).maybeSingle(),
        supabase.from('schools').select('id, name, district, emis_number, province').order('name'),
        supabase.from('grades').select('*').order('grade_number'),
      ]);
      if (studentError) throw studentError;
      if (!currentStudent) { router.push('/setup'); return; }
      setStudent(currentStudent);
      setName(currentStudent.full_name || '');
      setSchoolChoice(currentStudent.school_id || (currentStudent.unlisted_school_name ? UNLISTED : ''));
      setUnlistedSchoolName(currentStudent.unlisted_school_name || '');
      setProvince(currentStudent.school_province || '');
      setSelectedGrade(currentStudent.grade_id || '');
      // Already enrolled for next year (gave next year's grade at setup or here): keep editing that year.
      const enrolments = yearChoice ? await loadEnrolmentYears(supabase, currentStudent.id) : null;
      if (yearChoice && enrolments?.some((e) => e.academic_year === yearChoice.next.year)) { setHasNextYear(true); setGradeYear('next'); }
      setCareerPathway(currentStudent.career_pathway || 'university');
      setTargetDegree(currentStudent.target_degree || '');
      setTargetUni(currentStudent.target_university || '');
      setSchools((schoolsData as unknown as School[]) || []);
      setGrades(gradesData || []);
      if (currentStudent.grade_id) await loadSubjects(currentStudent.grade_id, currentStudent.id);
      await loadMedia(currentStudent.id);
      setLoading(false);
    };
    load().catch((loadError) => { console.error(loadError); setError('We could not load your profile. Please refresh the page.'); setLoading(false); });
  }, [router, yearChoice]);

  const changeGrade = async (gradeId: string) => {
    setSelectedGrade(gradeId);
    await loadSubjects(gradeId, student?.id);
  };

  const updateSubject = (subjectId: string, changes: Partial<SubjectRow>) => {
    setError('');
    setSubjects((prev) => prev.map((subject) => (subject.subject_id === subjectId ? { ...subject, ...changes } : subject)));
  };

  const chosen = useMemo(() => subjects.filter((s) => s.selected), [subjects]);
  // Ask when the grade changes in the window, or when the learner is already enrolled for next year.
  const askGradeYear = !!yearChoice && (hasNextYear || (!!student && selectedGrade !== (student.grade_id || '')));
  const available = useMemo(() => subjects.filter((s) => !s.selected), [subjects]);

  const validate = () => {
    if (!name.trim()) return 'Enter your full name.';
    if (!selectedGrade) return 'Choose your grade.';
    if (askGradeYear && !gradeYear) return 'Choose which school year your grade is for.';
    if (schoolChoice === UNLISTED) {
      if (unlistedSchoolName.trim().length < 3) return 'Type the name of your school.';
      if (!province) return "Choose your school's province.";
    }
    if (chosen.length < MIN_SUBJECTS) return `Select at least ${MIN_SUBJECTS} subjects. Currently selected: ${chosen.length}.`;
    return '';
  };

  const handleSave = async () => {
    const problem = validate();
    if (problem) { setError(problem); return; }
    setSaving(true);
    setError('');
    try {
      const listed = schoolChoice && schoolChoice !== UNLISTED;
      const gradeNumber = grades.find((g) => g.id === selectedGrade)?.grade_number ?? null;
      const subjectMarks = chosen.map((s) => ({ subject_id: s.subject_id, current_percentage: clampMark(s.current), target_percentage: clampMark(s.target) }));
      const nextYear = askGradeYear && gradeYear === 'next' && yearChoice ? yearChoice.next.year : null;
      // Next year's grade is saved first and checked by the server (the same grade or one up), so a
      // refused grade changes nothing. It also sets the current grade and subjects.
      if (nextYear && gradeNumber) {
        const { error: nextError } = await supabase.rpc('confirm_enrolment', { p_year: nextYear, p_grade: gradeNumber, p_passed: null, p_source: 'profile', p_subjects: subjectMarks });
        if (nextError && !isMissingSchema(nextError)) { console.error('Next-year enrolment failed', nextError); setError(gradeYearErrorMessage(nextError, nextYear, gradeNumber)); return; }
      }
      const { data: updated, error: studentError } = await supabase.from('students').update({
        full_name: name.trim(),
        school_id: listed ? schoolChoice : null,
        unlisted_school_name: schoolChoice === UNLISTED ? unlistedSchoolName.trim() : null,
        school_province: province || null,
        grade_id: selectedGrade,
        grade: gradeNumber,
        career_pathway: careerPathway,
        target_degree: targetDegree.trim() || null,
        target_university: targetUni.trim() || null,
        profile_completed: true,
        updated_at: new Date().toISOString(),
      }).eq('id', student.id).select().single();
      if (studentError || !updated) throw studentError || new Error('Failed to save profile');

      // Save chosen subjects first, then remove deselected ones, so a failure never wipes the learner's subjects.
      const rows = chosen.map((s) => ({
        student_id: student.id,
        subject_id: s.subject_id,
        current_percentage: clampMark(s.current),
        target_percentage: clampMark(s.target),
        priority: s.current < 50 ? 'critical' : s.current < 60 ? 'high' : 'medium',
      }));
      const { error: upsertError } = await supabase.from('student_subjects').upsert(rows, { onConflict: 'student_id,subject_id' });
      if (upsertError) throw upsertError;
      const removed = savedSubjectIds.filter((id) => !chosen.some((s) => s.subject_id === id));
      if (removed.length) {
        const { error: deleteError } = await supabase.from('student_subjects').delete().eq('student_id', student.id).in('subject_id', removed);
        if (deleteError) throw deleteError;
      }

      // Keep this school year's enrolment in step. Only an existing row is updated (or a next-year
      // answer replaced), so editing the profile never stands in for the start-of-year "Did you
      // pass?" question (decision 0039).
      const year = schoolYear()?.year;
      const { data: enrolment } = year && !nextYear ? await supabase.from('enrolments').select('academic_year').eq('student_id', student.id).eq('academic_year', year).not('confirmed_at', 'is', null).maybeSingle() : { data: null };
      if (year && !nextYear && (enrolment || hasNextYear) && gradeNumber) {
        const { error: enrolError } = await supabase.rpc('confirm_enrolment', { p_year: year, p_grade: gradeNumber, p_passed: null, p_source: 'profile', p_subjects: rows.map((r) => ({ subject_id: r.subject_id, current_percentage: r.current_percentage, target_percentage: r.target_percentage })) });
        if (enrolError && !isMissingSchema(enrolError)) console.error('Enrolment update failed', enrolError);
      }

      localStorage.setItem('fundza_student', JSON.stringify(updated));
      localStorage.setItem('fundza_student_id', updated.id);
      router.push('/profile');
    } catch (saveError: any) {
      console.error(saveError);
      setError(`We couldn't save your profile. Please try again. (${saveError?.message || 'unknown error'})`);
    } finally {
      setSaving(false);
    }
  };

  if (loading) return <AppLoader message="Loading profile editor..." />;
  if (!student) return <div className="fd-shell-content"><FormError>{error || 'We could not load your profile.'}</FormError></div>;

  return (
    <div className="fd-shell-content fd-profile-edit">
      <PageHeader
        eyebrow="Profile settings"
        title="Edit your profile"
        description="Your details, school and subjects shape your study plan, practice and exam countdowns."
        actions={<Button href="/profile" variant="secondary">Back to profile</Button>}
      />

      <div className="fd-profile-edit-stack">
        <ProfileMediaUploader studentId={student.id} initialAvatarUrl={avatarUrl} initialBackgroundUrl={backgroundUrl} />

        <Panel eyebrow="Learner details" title="About you" action={<Badge tone="brand">Account</Badge>}>
          <div className="fd-form-two">
            <TextField id="edit-name" label="Full name" required value={name} onChange={(e) => { setName(e.target.value); setError(''); }} autoComplete="name" />
            <SelectField id="edit-grade" label="Grade" required value={selectedGrade} onChange={(e) => void changeGrade(e.target.value)}>
              <option value="">Choose grade</option>
              {grades.map((grade) => <option key={grade.id} value={grade.id}>Grade {grade.grade_number}</option>)}
            </SelectField>
            {askGradeYear && yearChoice && <GradeYearField id="edit-grade-year" choice={yearChoice} value={gradeYear} onChange={(value) => { setGradeYear(value); setError(''); }} />}
            <SelectField id="edit-school" label="School" value={schoolChoice} onChange={(e) => {
              const value = e.target.value;
              setSchoolChoice(value);
              const record = schools.find((s) => s.id === value) as (School & { province?: string }) | undefined;
              if (record?.province && PROVINCES.includes(record.province)) setProvince(record.province);
              setError('');
            }} hint={schools.length ? undefined : 'The school list is still being loaded into Fundza. Choose "My school isn’t listed" for now.'}>
              <option value="">Not selected</option>
              {schools.map((school) => <option key={school.id} value={school.id}>{school.name}</option>)}
              <option value={UNLISTED}>My school isn&apos;t listed</option>
            </SelectField>
            <SelectField id="edit-province" label="Province" required={schoolChoice === UNLISTED} value={province} onChange={(e) => { setProvince(e.target.value); setError(''); }}>
              <option value="">Choose province</option>
              {PROVINCES.map((p) => <option key={p} value={p}>{p}</option>)}
            </SelectField>
            {schoolChoice === UNLISTED && (
              <TextField id="edit-unlisted-school" label="School name" required maxLength={160} value={unlistedSchoolName} onChange={(e) => { setUnlistedSchoolName(e.target.value); setError(''); }} placeholder="e.g. Mbombela High School" hint="We'll match it to the official school list later." />
            )}
          </div>
        </Panel>

        <Panel eyebrow="Your goal" title="Where you're heading">
          <div className="fd-form-two">
            <SelectField id="edit-pathway" label="Aiming for" value={careerPathway} onChange={(e) => setCareerPathway(e.target.value)}>
              <option value="university">University (Bachelor&apos;s degree)</option>
              <option value="college">College / TVET (Diploma or Certificate)</option>
              <option value="both">Keep both options open</option>
              <option value="next_grade">Pass to the next grade</option>
            </SelectField>
            <TextField id="edit-degree" label="Target degree or course" value={targetDegree} onChange={(e) => setTargetDegree(e.target.value)} placeholder="Optional" />
            <TextField id="edit-uni" label="Target institution" value={targetUni} onChange={(e) => setTargetUni(e.target.value)} placeholder="Optional" />
          </div>
        </Panel>

        <Panel eyebrow="Subjects" title="Your subjects and marks" action={<Badge tone={chosen.length >= MIN_SUBJECTS ? 'success' : 'warning'}>{chosen.length} selected</Badge>}>
          <p className="fd-field-hint" style={{ marginTop: 0 }}>Enter your latest mark and the mark you&apos;re aiming for. Choose at least {MIN_SUBJECTS} subjects.</p>
          <div className="fd-mark-head" aria-hidden="true"><span>Subject</span><span>Now %</span><span>Goal %</span></div>
          <div className="fd-subject-pick-list">
            {chosen.map((subject) => (
              <div key={subject.subject_id} className="fd-subject-pick is-selected">
                <label>
                  <input type="checkbox" checked disabled={subject.is_compulsory} onChange={() => updateSubject(subject.subject_id, { selected: false })} aria-label={`Remove ${subject.name}`} />
                  <span>{subject.name}{subject.is_compulsory ? <small> · compulsory</small> : null}</span>
                </label>
                <input type="number" inputMode="numeric" min={0} max={100} aria-label={`${subject.name} current mark`} value={subject.current} onChange={(e) => updateSubject(subject.subject_id, { current: clampMark(Number(e.target.value)) })} />
                <input type="number" inputMode="numeric" min={0} max={100} aria-label={`${subject.name} goal mark`} value={subject.target} onChange={(e) => updateSubject(subject.subject_id, { target: clampMark(Number(e.target.value)) })} />
              </div>
            ))}
          </div>

          <button type="button" className="fd-add-subjects-toggle" aria-expanded={showAddSubjects} onClick={() => setShowAddSubjects((open) => !open)}>
            {showAddSubjects ? 'Hide other subjects' : `Add a subject (${available.length} more)`}
          </button>
          {showAddSubjects && (
            <div className="fd-subject-add-grid">
              {available.map((subject) => (
                <button key={subject.subject_id} type="button" className="fd-subject-add" onClick={() => updateSubject(subject.subject_id, { selected: true })}>
                  <span aria-hidden="true">+</span> {subject.name}
                </button>
              ))}
            </div>
          )}
        </Panel>

        {error && <FormError>{error}</FormError>}

        <div className="fd-form-actions fd-profile-edit-actions">
          <Button onClick={handleSave} disabled={saving}>{saving ? 'Saving…' : 'Save profile'}</Button>
          <Link href="/profile" className="fd-button fd-button-ghost">Cancel</Link>
        </div>
      </div>
    </div>
  );
}

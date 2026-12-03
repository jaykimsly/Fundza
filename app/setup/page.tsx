'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { supabase } from '@/lib/supabase';
import { apsFromMarks } from '@/lib/student-data';
import { gradeYearChoice, signUpSchoolYear } from '@/lib/school-calendar';
import { MIN_SUBJECTS } from '@/lib/school-progress';
import { isMissingSchema } from '@/lib/schema-guard';
import type { School, Grade, SubjectCatalog } from '@/types';
import AppLoader from '@/components/AppLoader';
import GradeYearField, { type GradeYear } from '@/components/GradeYearField';
import { Button, Card, FormError, SelectField, TextField } from '@/components/ui';

const PROVINCES = ['Eastern Cape', 'Free State', 'Gauteng', 'KwaZulu-Natal', 'Limpopo', 'Mpumalanga', 'North West', 'Northern Cape', 'Western Cape'];

export default function SetupPage() {
  const router = useRouter();
  const [authUser, setAuthUser] = useState<any>(null);
  const [step, setStep] = useState(1);
  const [name, setName] = useState('');
  const [schools, setSchools] = useState<School[]>([]);
  const [selectedSchool, setSelectedSchool] = useState('');
  const [schoolSearch, setSchoolSearch] = useState('');
  const [schoolSearchOpen, setSchoolSearchOpen] = useState(false);
  const [schoolSearching, setSchoolSearching] = useState(false);
  // The school catalogue can be incomplete, so learners can name an unlisted school.
  const [schoolUnlisted, setSchoolUnlisted] = useState(false);
  const [unlistedSchoolName, setUnlistedSchoolName] = useState('');
  const [province, setProvince] = useState('');
  const [formError, setFormError] = useState('');
  const [grades, setGrades] = useState<Grade[]>([]);
  const [selectedGrade, setSelectedGrade] = useState('');
  // From Term 4 to the next school year: is the grade for the year ending or the next one?
  const [yearChoice] = useState(() => gradeYearChoice());
  const [gradeYear, setGradeYear] = useState<GradeYear>('');
  const [careerPathway, setCareerPathway] = useState('university');
  const [targetDegree, setTargetDegree] = useState('');
  const [targetUni, setTargetUni] = useState('');
  const [availableSubjects, setAvailableSubjects] = useState<SubjectCatalog[]>([]);
  const [studentSubjects, setStudentSubjects] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    const init = async () => {
      const { data: { session } } = await supabase.auth.getSession();
      if (!session) { router.push('/login'); return; }
      setAuthUser(session.user);
      const fullName = session.user.user_metadata?.full_name || session.user.user_metadata?.name || '';
      if (fullName) setName(fullName);
      const { data: gradesData } = await supabase.from('grades').select('*').order('grade_number');
      setGrades(gradesData || []);
      setLoading(false);
    };
    init();
  }, [router]);

  useEffect(() => {
    if (!selectedGrade) return;
    const loadSubjects = async () => {
      const { data } = await supabase.from('subjects_catalog').select('*').eq('grade_id', selectedGrade).eq('curriculum', 'CAPS').order('is_compulsory', { ascending: false }).order('name');
      if (data) setStudentSubjects(data.map((s: SubjectCatalog) => ({ subject_id: s.id, name: s.name, code: s.code, category: s.category, is_compulsory: s.is_compulsory, current: s.is_compulsory ? 50 : 0, target: s.is_compulsory ? 60 : 50, selected: s.is_compulsory })));
      setAvailableSubjects(data || []);
    };
    loadSubjects();
  }, [selectedGrade]);

  // The national catalogue has ~25 000 schools, so search on the server as the learner types.
  const searchGrade = grades.find(g => g.id === selectedGrade)?.grade_number ?? 10;
  useEffect(() => {
    const term = schoolSearch.trim();
    if (term.length < 2 || selectedSchool) return;
    let cancelled = false;
    const timer = window.setTimeout(async () => {
      setSchoolSearching(true);
      const { data, error } = await supabase.rpc('search_schools', { search_term: term, selected_grade: searchGrade, result_limit: 25, selected_province: province || null });
      if (cancelled) return;
      if (error) console.error('School search failed', error);
      setSchools((data as School[]) || []);
      setSchoolSearching(false);
    }, 250);
    return () => { cancelled = true; window.clearTimeout(timer); };
  }, [schoolSearch, province, searchGrade, selectedSchool]);

  const filteredSchools = schoolSearch.trim().length >= 2 ? schools : [];
  const selectedSchoolRecord = schools.find(s => s.id === selectedSchool);
  const toggleSubject = (idx: number) => setStudentSubjects(prev => prev.map((s, i) => i === idx ? { ...s, selected: !s.selected } : s));
  const updateMark = (idx: number, field: 'current' | 'target', value: number) => setStudentSubjects(prev => prev.map((s, i) => i === idx ? { ...s, [field]: Math.min(100, Math.max(0, value)) } : s));

  const schoolStepError = () => {
    if (!name.trim()) return 'Enter your full name.';
    if (schoolUnlisted) {
      if (unlistedSchoolName.trim().length < 3) return 'Type the name of your school.';
      if (!province) return "Choose your school's province.";
    } else if (!selectedSchool) {
      return "Choose your school from the list, or tap \"My school isn't listed\".";
    }
    if (!selectedGrade) return 'Choose your grade.';
    if (yearChoice && !gradeYear) return 'Choose which school year your grade is for.';
    return '';
  };

  const handleSave = async () => {
    setFormError('');
    const stepOneError = schoolStepError();
    if (stepOneError) { setFormError(stepOneError); setStep(1); return; }
    const selectedCount = studentSubjects.filter(s => s.selected).length;
    if (selectedCount < MIN_SUBJECTS) { setFormError(`Select at least ${MIN_SUBJECTS} subjects. Currently selected: ${selectedCount}.`); setStep(2); return; }
    setSaving(true);
    try {
      const gradeNumber = grades.find(g => g.id === selectedGrade)?.grade_number ?? null;
      const { data: student, error: studentErr } = await supabase.from('students').upsert({
        auth_user_id: authUser.id, full_name: name.trim(), email: authUser.email,
        school_id: schoolUnlisted ? null : selectedSchool,
        unlisted_school_name: schoolUnlisted ? unlistedSchoolName.trim() : null,
        school_province: province || null,
        grade_id: selectedGrade, grade: gradeNumber, career_pathway: careerPathway,
        target_degree: targetDegree || null, target_university: targetUni || null, profile_completed: true,
      }, { onConflict: 'auth_user_id' }).select().single();
      if (studentErr || !student) throw studentErr || new Error('Failed to save profile');
      const subjectsToInsert = studentSubjects.filter(s => s.selected).map(s => ({ student_id: student.id, subject_id: s.subject_id, current_percentage: s.current, target_percentage: s.target, priority: s.current < 50 ? 'critical' : s.current < 60 ? 'high' : 'medium' }));
      // Upsert so retrying after a partial failure never duplicates subjects.
      const { error: subjectErr } = await supabase.from('student_subjects').upsert(subjectsToInsert, { onConflict: 'student_id,subject_id' });
      if (subjectErr) throw subjectErr;
      // The enrolment for this school year, or for next year when the learner gave next year's grade
      // (decision 0039). The profile is already saved, so a failure here only logs, and before
      // migration 20261203130000 there is nothing to record.
      const year = yearChoice && gradeYear === 'next' ? yearChoice.next.year : signUpSchoolYear()?.year;
      if (year && gradeNumber) {
        const { error: enrolError } = await supabase.rpc('confirm_enrolment', { p_year: year, p_grade: gradeNumber, p_passed: null, p_source: 'setup', p_subjects: subjectsToInsert.map(s => ({ subject_id: s.subject_id, current_percentage: s.current_percentage, target_percentage: s.target_percentage })) });
        if (enrolError && !isMissingSchema(enrolError)) console.error('Enrolment save failed', enrolError);
      }
      localStorage.setItem('fundza_student', JSON.stringify({ id: student.id, name, email: authUser.email, school_id: selectedSchool, grade_id: selectedGrade, career_pathway: careerPathway, target_degree: targetDegree, target_university: targetUni }));
      localStorage.setItem('fundza_student_id', student.id);
      router.push('/');
    } catch (err: any) {
      console.error('Profile save failed', err);
      setFormError(`We couldn't save your profile. Please try again. (${err?.message || 'unknown error'})`);
    } finally { setSaving(false); }
  };

  const handleLogout = async () => { await supabase.auth.signOut(); localStorage.clear(); router.push('/login'); };
  if (loading) return <AppLoader message="Preparing your profile..." />;
  const selectedGradeNum = grades.find(g => g.id === selectedGrade)?.grade_number;
  const aps = apsFromMarks(studentSubjects.filter(s => s.selected).map(s => ({ code: s.code, percentage: s.current })));
  const selectedCount = studentSubjects.filter(s => s.selected).length;
  const stepNames = ['About you', 'Your subjects', 'Review'];

  return (
    <main className="fd-setup">
      <header className="fd-setup-head">
        <div>
          <p className="fd-section-label">Step {step} of 3</p>
          <h1>Create your profile</h1>
          <p>Signed in as {authUser?.email}</p>
        </div>
        <Button variant="ghost" size="sm" onClick={handleLogout}>Log out</Button>
      </header>

      <ol className="fd-steps" aria-label="Setup progress">
        {stepNames.map((label, i) => (
          <li key={label} className={`fd-step${i + 1 < step ? ' is-done' : ''}${i + 1 === step ? ' is-active' : ''}`} aria-current={i + 1 === step ? 'step' : undefined}><i />{label}</li>
        ))}
      </ol>

      {step === 1 && (
        <Card className="fd-setup-card">
          <h2>About you</h2>
          <p>We use your school and grade to match your calendar, subjects and exams.</p>
          <div className="fd-form-stack">
            <TextField id="full-name" label="Full name" required value={name} onChange={e => { setName(e.target.value); setFormError(''); }} autoComplete="name" />

            <div className="fd-field" style={{ position: 'relative' }}>
              <label htmlFor="school-search">School *</label>
              <input id="school-search" type="search" value={schoolUnlisted ? "My school isn't listed" : selectedSchoolRecord ? `${selectedSchoolRecord.name}${(selectedSchoolRecord as any).emis_number ? ` (EMIS ${(selectedSchoolRecord as any).emis_number})` : ''}` : schoolSearch} onChange={e => { setSelectedSchool(''); setSchoolUnlisted(false); setSchoolSearch(e.target.value); setSchoolSearchOpen(true); setFormError(''); }} onFocus={() => setSchoolSearchOpen(true)} placeholder="Search school name or EMIS number..." autoComplete="off" />
              {schoolSearchOpen && <>
                <div onClick={() => setSchoolSearchOpen(false)} style={{ position: 'fixed', inset: 0, zIndex: 10 }} />
                <div className="fd-school-menu">
                  {filteredSchools.length > 0
                    ? filteredSchools.map((s: any) => (
                      <button type="button" key={s.id} className="fd-school-option" onClick={() => { setSelectedSchool(s.id); setSchoolSearch(s.name); setSchoolUnlisted(false); if (PROVINCES.includes(s.province)) setProvince(s.province); setSchoolSearchOpen(false); setFormError(''); }}>
                        <strong>{s.name}</strong>
                        <small>{[s.district, s.municipality, s.province].filter(Boolean).join(' · ')}{s.emis_number ? ` · EMIS ${s.emis_number}` : ''}</small>
                      </button>
                    ))
                    : <div className="fd-school-empty">{schoolSearch.trim().length < 2 ? 'Type at least 2 letters of your school name, or its EMIS number.' : schoolSearching ? 'Searching…' : 'No school found for that search.'}</div>}
                  <button type="button" className="fd-school-unlisted" onClick={() => { setSelectedSchool(''); setSchoolUnlisted(true); if (schoolSearch.trim() && !unlistedSchoolName) setUnlistedSchoolName(schoolSearch.trim()); setSchoolSearchOpen(false); setFormError(''); }}>My school isn&apos;t listed</button>
                </div>
              </>}
              <p className="fd-field-hint">Search by name or EMIS number. If your school isn&apos;t listed, choose &quot;My school isn&apos;t listed&quot; and type it in.</p>
            </div>

            {schoolUnlisted && (
              <div className="fd-unlisted-box">
                <TextField id="unlisted-school" label="School name" required maxLength={160} value={unlistedSchoolName} onChange={e => { setUnlistedSchoolName(e.target.value); setFormError(''); }} placeholder="e.g. Mbombela High School" hint="We'll match your school to the official list later. You can carry on now." />
              </div>
            )}

            <div className="fd-form-two">
              <SelectField id="school-province" label="Province" required={schoolUnlisted} value={province} onChange={e => { setProvince(e.target.value); setFormError(''); }}>
                <option value="">Select province</option>
                {PROVINCES.map(p => <option key={p} value={p}>{p}</option>)}
              </SelectField>
              <SelectField id="grade" label="Current grade" required value={selectedGrade} onChange={e => { setSelectedGrade(e.target.value); setFormError(''); }}>
                <option value="">Select grade</option>
                {grades.map(g => <option key={g.id} value={g.id}>Grade {g.grade_number}</option>)}
              </SelectField>
            </div>

            {yearChoice && <GradeYearField id="grade-year" choice={yearChoice} value={gradeYear} onChange={(value) => { setGradeYear(value); setFormError(''); }} />}

            <SelectField id="pathway" label="What are you aiming for?" required value={careerPathway} onChange={e => setCareerPathway(e.target.value)}>
              <option value="university">University (Bachelor&apos;s degree)</option>
              <option value="college">College / TVET (Diploma or certificate)</option>
              <option value="both">Keep both options open</option>
              {selectedGradeNum && selectedGradeNum < 12 && <option value="next_grade">Just pass to next grade</option>}
            </SelectField>

            {careerPathway !== 'next_grade' && (
              <div className="fd-form-two">
                <TextField id="target-degree" label="Target degree (optional)" value={targetDegree} onChange={e => setTargetDegree(e.target.value)} />
                <TextField id="target-university" label="Target university (optional)" value={targetUni} onChange={e => setTargetUni(e.target.value)} />
              </div>
            )}

            <FormError>{formError}</FormError>
            <div className="fd-form-actions">
              <Button onClick={() => { const error = schoolStepError(); if (error) { setFormError(error); return; } setFormError(''); setStep(2); }}>Continue</Button>
            </div>
          </div>
        </Card>
      )}

      {step === 2 && (
        <Card className="fd-setup-card">
          <h2>Your subjects</h2>
          <p>Select at least {MIN_SUBJECTS} subjects and add your latest mark for each. Leave a mark at 0 if you don&apos;t have one yet.</p>
          <div className="fd-mark-head" aria-hidden="true"><span>Subject</span><span>Now %</span><span>Target %</span></div>
          <div className="fd-subject-pick-list">
            {studentSubjects.map((s, i) => (
              <div key={s.subject_id} className={`fd-subject-pick${s.selected ? ' is-selected' : ''}`}>
                <label><input type="checkbox" checked={s.selected} onChange={() => { toggleSubject(i); setFormError(''); }} /> <span>{s.name}{s.is_compulsory && <small> · Compulsory</small>}</span></label>
                <input aria-label={`${s.name} current mark`} type="number" min="0" max="100" value={s.current} onChange={e => updateMark(i, 'current', Number(e.target.value))} />
                <input aria-label={`${s.name} target mark`} type="number" min="0" max="100" value={s.target} onChange={e => updateMark(i, 'target', Number(e.target.value))} />
              </div>
            ))}
          </div>
          <div className="fd-aps-banner"><span>{selectedCount} subjects selected</span><span>APS from these marks: {aps}</span></div>
          <FormError>{formError}</FormError>
          <div className="fd-form-actions">
            <Button variant="secondary" onClick={() => { setFormError(''); setStep(1); }}>Back</Button>
            <Button onClick={() => { if (selectedCount < MIN_SUBJECTS) { setFormError(`Select at least ${MIN_SUBJECTS} subjects. Currently selected: ${selectedCount}.`); return; } setFormError(''); setStep(3); }}>Continue</Button>
          </div>
        </Card>
      )}

      {step === 3 && (
        <Card className="fd-setup-card">
          <h2>Review</h2>
          <p>Check your details. You can change all of this later in your profile.</p>
          <dl className="fd-review-list">
            <div className="fd-review-row"><dt>Name</dt><dd>{name}</dd></div>
            <div className="fd-review-row"><dt>School</dt><dd>{schoolUnlisted ? `${unlistedSchoolName.trim()} (to be matched)` : selectedSchoolRecord?.name}{province ? `, ${province}` : ''}</dd></div>
            <div className="fd-review-row"><dt>Grade</dt><dd>{selectedGradeNum}</dd></div>
            <div className="fd-review-row"><dt>Aiming for</dt><dd>{careerPathway === 'university' ? 'University' : careerPathway === 'college' ? 'College / TVET' : careerPathway === 'both' ? 'Both options' : 'Next grade'}</dd></div>
            <div className="fd-review-row"><dt>Subjects</dt><dd>{selectedCount}</dd></div>
            <div className="fd-review-row"><dt>APS from your marks</dt><dd>{aps}</dd></div>
          </dl>
          <FormError>{formError}</FormError>
          <div className="fd-form-actions">
            <Button variant="secondary" onClick={() => { setFormError(''); setStep(2); }}>Back</Button>
            <Button onClick={handleSave} disabled={saving}>{saving ? 'Saving…' : 'Create profile'}</Button>
          </div>
        </Card>
      )}
    </main>
  );
}

'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { supabase } from '@/lib/supabase';
import { getCurrentStudent, type StudentSubjectWithCatalog } from '@/lib/student-data';
import { loadQuestStats, type QuestStats } from '@/lib/quest-data';
import { LEGAL_DOCUMENTS } from '@/lib/legal';
import AppIcon from '@/components/AppIcon';
import AppLoader from '@/components/AppLoader';
import RewritesPanel from '@/components/RewritesPanel';
import { Avatar, Badge, Button, Panel, ProgressBar, StatTile, ThemePicker } from '@/components/ui';


type ProfileStudent = {
  id: string;
  full_name: string | null;
  email: string | null;
  career_pathway: string | null;
  target_degree: string | null;
  target_university: string | null;
  unlisted_school_name: string | null;
  school_province: string | null;
  grades: { grade_number: number } | null;
  schools: { name: string; province: string | null } | null;
};

const PATHWAY_LABEL: Record<string, string> = { university: 'University', college: 'College / TVET', both: 'Keeping options open', next_grade: 'Pass to next grade' };

export default function ProfilePage() {
  const router = useRouter();
  const [student, setStudent] = useState<ProfileStudent | null>(null);
  const [subjects, setSubjects] = useState<StudentSubjectWithCatalog[]>([]);
  const [stats, setStats] = useState<QuestStats | null>(null);
  const [avatarUrl, setAvatarUrl] = useState('');
  const [hasIdentityPhotos, setHasIdentityPhotos] = useState(false);
  const [legalComplete, setLegalComplete] = useState(false);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const load = async () => {
      try {
        const { session, student: current, subjects: currentSubjects } = await getCurrentStudent();
        if (!session) { router.push('/login'); return; }
        if (!current) { router.push('/setup'); return; }
        setStudent(current as ProfileStudent);
        setSubjects(currentSubjects);

        const [questStats, { data: acceptances }, { data: identity }, { data: media }] = await Promise.all([
          loadQuestStats(current.id),
          supabase.from('legal_acceptances').select('document_type, document_version').eq('user_id', session.user.id),
          supabase.from('student_identity_photos').select('student_id').eq('student_id', current.id).maybeSingle(),
          supabase.from('student_profile_media').select('avatar_path').eq('student_id', current.id).maybeSingle(),
        ]);
        setStats(questStats);
        setHasIdentityPhotos(Boolean(identity));
        setLegalComplete(Object.values(LEGAL_DOCUMENTS).every((doc) => (acceptances || []).some((a) => a.document_type === doc.type && a.document_version === doc.version)));
        if (media?.avatar_path) {
          const { data } = await supabase.storage.from('student-identity').createSignedUrl(media.avatar_path, 3600);
          setAvatarUrl(data?.signedUrl || '');
        }
      } catch (error) {
        console.error('Could not load profile', error);
      } finally {
        setLoading(false);
      }
    };
    void load();
  }, [router]);

  // Links such as /profile#rewrites arrive before the sections exist, so jump there once they render.
  useEffect(() => {
    if (loading || !window.location.hash) return;
    document.getElementById(decodeURIComponent(window.location.hash.slice(1)))?.scrollIntoView({ block: 'start' });
  }, [loading]);

  const handleLogout = async () => {
    await supabase.auth.signOut();
    localStorage.removeItem('fundza_student');
    localStorage.removeItem('fundza_student_id');
    router.push('/login');
  };

  if (loading) return <AppLoader message="Loading your profile..." />;
  if (!student || !stats) return null;

  const grade = student.grades?.grade_number;
  const school = student.schools?.name || student.unlisted_school_name;
  const province = student.schools?.province || student.school_province;
  const allMarked = subjects.length > 0 && subjects.every((s) => Number(s.current_percentage || 0) > 0);
  const achievements = [
    { icon: 'bolt' as const, name: 'First quest', detail: 'Complete your first practice quiz', unlocked: stats.quizzesCompleted >= 1 },
    { icon: 'flame' as const, name: 'On fire', detail: 'Practise 7 days in a row', unlocked: stats.streak >= 7 },
    { icon: 'target' as const, name: 'Know your marks', detail: 'Add a mark for every subject', unlocked: allMarked },
    { icon: 'trophy' as const, name: 'Level 5', detail: 'Reach level 5', unlocked: stats.level.level >= 5 },
    { icon: 'shield' as const, name: 'Account ready', detail: 'Sign the current legal documents', unlocked: legalComplete },
  ];

  return (
    <div className="fd-shell-content fd-profile-page fd-profile-v3">
      <section className="fd-card fd-profile-head">
        <Avatar name={student.full_name} src={avatarUrl} size={84} />
        <div className="fd-profile-head-copy">
          <p className="fd-section-label">Learner profile</p>
          <h1>{student.full_name}</h1>
          <p>{[grade ? `Grade ${grade}` : null, school, province].filter(Boolean).join(' · ')}</p>
          <div className="fd-profile-badges">
            <Badge tone="brand"><AppIcon name="trophy" size={13} /> Level {stats.level.level}</Badge>
            <Badge tone="neutral">{PATHWAY_LABEL[student.career_pathway || ''] || 'Pathway not set'}</Badge>
          </div>
        </div>
        <div className="fd-page-actions">
          <Button href="/profile/edit" variant="secondary"><AppIcon name="settings" size={16} /> Edit profile</Button>
          <Button variant="ghost" onClick={handleLogout}><AppIcon name="logout" size={16} /> Log out</Button>
        </div>
      </section>

      <div className="fd-profile-grid">
        <Panel eyebrow="Appearance" title="Choose your theme" className="fd-profile-wide">
          <p className="fd-muted-text">Pick the look that helps you focus. It changes colours, fonts and style everywhere in Fundza and is saved to your profile.</p>
          <ThemePicker />
        </Panel>

        <Panel eyebrow="Progress" title={`Level ${stats.level.level}`}>
          <div className="fd-xp-row"><span>{stats.level.intoLevel} / {stats.level.levelSize} XP</span><span>{stats.level.toNext} XP to level {stats.level.level + 1}</span></div>
          <ProgressBar value={(stats.level.intoLevel / stats.level.levelSize) * 100} tone="xp" label="XP towards next level" />
          <div className="fd-stat-grid" style={{ marginTop: '1rem' }}>
            <StatTile label="Total XP" value={stats.xp} tone="xp" />
            <StatTile label="Streak" value={stats.streak} tone="streak" detail={stats.streak === 1 ? 'day' : 'days'} />
            <StatTile label="Quizzes" value={stats.quizzesCompleted} detail="completed" />
          </div>
          <p className="fd-muted-text" style={{ marginTop: '.9rem' }}>You earn 10 XP for every correct answer and 20 XP for every quiz you finish.</p>
        </Panel>

        <Panel eyebrow="Achievements" title={`${achievements.filter((a) => a.unlocked).length} of ${achievements.length} unlocked`}>
          <div className="fd-achievement-list">
            {achievements.map((a) => (
              <div key={a.name} className={`fd-achievement${a.unlocked ? ' is-unlocked' : ''}`}>
                <span className="fd-achievement-icon" aria-hidden="true"><AppIcon name={a.icon} size={18} /></span>
                <span><strong>{a.name}</strong><small>{a.detail}</small></span>
                {a.unlocked ? <Badge tone="success">Unlocked</Badge> : <Badge tone="neutral">Locked</Badge>}
              </div>
            ))}
          </div>
        </Panel>

        <Panel eyebrow="Subjects" title={`${subjects.length} subjects`} action={<Button href="/profile/edit" variant="ghost" size="sm">Manage</Button>}>
          <div className="fd-profile-subjects">
            {subjects.map((s) => {
              const current = Number(s.current_percentage || 0);
              const target = Number(s.target_percentage || 0);
              return (
                <div key={s.id} className="fd-profile-subject">
                  <div><strong>{s.subjects_catalog?.name || 'Subject'}</strong><small>{current > 0 ? `${current}% now · target ${target}%` : `No mark yet · target ${target}%`}</small></div>
                  <ProgressBar value={current} target={target} label={`${s.subjects_catalog?.name}: ${current}%`} />
                </div>
              );
            })}
          </div>
        </Panel>

        <Panel eyebrow="Goal" title={student.target_degree || 'Set your study goal'}>
          <p className="fd-muted-text">{student.target_university ? `Aiming for ${student.target_university}.` : 'Add the programme and institution you are aiming for so Fundza can keep it in view.'}</p>
          <Button href="/profile/edit" variant="secondary" size="sm">Update goal</Button>
        </Panel>

        {grade === 12 && <div id="rewrites"><RewritesPanel /></div>}

        <Panel eyebrow="Account" title="Access and privacy">
          <div className="fd-account-rows">
            <Link href="/legal/accept" className="fd-account-row"><span>Legal documents</span>{legalComplete ? <Badge tone="success">Signed</Badge> : <Badge tone="warning">Action needed</Badge>}</Link>
            <Link href="/profile/edit" className="fd-account-row"><span>Profile photo and background</span><Badge tone="neutral">{avatarUrl ? 'Added' : 'Not added'}</Badge></Link>
            <Link href="/landing" className="fd-account-row"><span>Identity photos</span><Badge tone="neutral">{hasIdentityPhotos ? 'Added' : 'Optional'}</Badge></Link>
            <Link href="/legal" className="fd-account-row"><span>Terms, privacy and copyright</span><AppIcon name="arrow" size={15} /></Link>
          </div>
        </Panel>
      </div>
    </div>
  );
}

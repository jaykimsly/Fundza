'use client';

import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { supabase } from '@/lib/supabase';
import AppLoader from '@/components/AppLoader';
import AppIcon from '@/components/AppIcon';
import ServiceStatusDot from '@/components/ServiceStatusDot';
import ThemeMenu from '@/components/ThemeMenu';
import AlertsMenu from '@/components/AlertsMenu';
import { applyTheme, isThemeId, readAppliedTheme } from '@/lib/themes';
import { loadEnrolmentYears, type EnrolmentYear } from '@/lib/enrolment-history';
import { useToday } from '@/lib/use-today';
import { dayKey } from '@/lib/quest';
import { calendarStatus, currentTerm, formatDay, formatShortDay, matricStage, nextTerm, ownPapersDone } from '@/lib/school-calendar';

const PUBLIC_ROUTES = ['/login', '/auth', '/legal', '/landing', '/privacy', '/terms', '/copyright'];
const REQUIRED_DOCUMENTS = ['terms', 'privacy', 'copyright', 'legal'] as const;

const primaryLinks = [
  { href: '/', label: 'Home', icon: 'home' },
  { href: '/study', label: 'Study', icon: 'book' },
  { href: '/quiz', label: 'Practice', icon: 'quiz' },
  { href: '/exams', label: 'Exams', icon: 'exam' },
  { href: '/progress', label: 'Progress', icon: 'progress' },
  { href: '/upload', label: 'Review', icon: 'upload' },
] as const;

const mobileLinks = primaryLinks.slice(0, 5);

function isPublicRoute(pathname: string) {
  return PUBLIC_ROUTES.some((route) => pathname === route || pathname.startsWith(`${route}/`));
}

function isActivePath(pathname: string, href: string) {
  return href === '/' ? pathname === '/' : pathname === href || pathname.startsWith(`${href}/`);
}

export default function AppShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const [checkingLegal, setCheckingLegal] = useState(true);
  const [showNav, setShowNav] = useState(false);
  // undefined while the profile loads (no label yet, so a matric never sees a teaching week first); null with no profile.
  const [learner, setLearner] = useState<{ grade: number | null; joinedAt: string | null; enrolments: EnrolmentYear[] | null } | null | undefined>(undefined);
  // Whether the learner's own NSC papers are done, and on which day that was read (B7).
  const [ownPapers, setOwnPapers] = useState<{ day: string; done: boolean } | null>(null);
  const isLegalRoute = useMemo(() => pathname === '/legal' || pathname.startsWith('/legal/'), [pathname]);

  useEffect(() => {
    let cancelled = false;
    const checkAccess = async () => {
      if (isPublicRoute(pathname)) {
        setShowNav(false);
        setCheckingLegal(false);
        return;
      }

      const { data: { user }, error: userError } = await supabase.auth.getUser();
      if (cancelled) return;
      if (!user) {
        // A deleted or revoked account leaves its session in cookies, and pages that only read the
        // cookie (getSession) would treat it as signed in. Clear it and send the learner to sign in.
        // Network failures keep the page as it is, so being offline never signs anyone out.
        const rejected = userError?.status === 401 || userError?.status === 403;
        if (rejected) await supabase.auth.signOut({ scope: 'local' });
        if (!userError || rejected || userError.name === 'AuthSessionMissingError') {
          router.replace('/login');
          return;
        }
        setShowNav(false);
        setCheckingLegal(false);
        return;
      }

      // Apply the theme saved on the profile (e.g. first visit on a new device); grade drives the term label.
      void supabase.from('students').select('id, theme, grade, created_at, grades(grade_number)').eq('auth_user_id', user.id).maybeSingle().then(async ({ data }) => {
        if (data && isThemeId(data.theme) && data.theme !== readAppliedTheme()) applyTheme(data.theme);
        if (!cancelled && data) {
          const grades = data.grades as { grade_number?: number } | { grade_number?: number }[] | null;
          const gradeNumber = Array.isArray(grades) ? grades[0]?.grade_number : grades?.grade_number;
          // Enrolments tell a matric who wrote this year's NSC from one who just moved up to Grade 12.
          const enrolments = await loadEnrolmentYears(supabase, data.id);
          if (!cancelled) setLearner({ grade: gradeNumber ?? data.grade ?? null, joinedAt: data.created_at ?? null, enrolments });
        } else if (!cancelled) {
          setLearner(null);
        }
      });

      const { data: docs, error: docsError } = await supabase.from('legal_documents').select('document_type, version').eq('required', true);
      if (docsError) {
        console.error('Unable to verify legal compliance', docsError);
        setShowNav(true);
        setCheckingLegal(false);
        return;
      }

      const { data: acceptances, error: acceptanceError } = await supabase.from('legal_acceptances').select('document_type, document_version').eq('user_id', user.id);
      if (acceptanceError) {
        console.error('Unable to load legal acceptances', acceptanceError);
        setShowNav(true);
        setCheckingLegal(false);
        return;
      }

      const accepted = new Set((acceptances || []).map((item) => `${item.document_type}:${item.document_version}`));
      const missing = REQUIRED_DOCUMENTS.some((type) => {
        const doc = (docs || []).find((item) => item.document_type === type);
        return !doc || !accepted.has(`${type}:${doc.version}`);
      });

      if (missing && !isLegalRoute && pathname !== '/profile') {
        router.replace(`/legal/accept?returnTo=${encodeURIComponent(pathname)}`);
        return;
      }

      setShowNav(!isLegalRoute);
      setCheckingLegal(false);
    };

    checkAccess();
    return () => { cancelled = true; };
  }, [pathname, router, isLegalRoute]);

  useEffect(() => {
    const { data: { subscription } } = supabase.auth.onAuthStateChange((event, session) => {
      if (event === 'SIGNED_OUT' || !session) {
        if (!isPublicRoute(pathname)) router.replace('/login');
      }
    });
    return () => subscription.unsubscribe();
  }, [pathname, router]);

  // Re-renders at midnight, so the label and date move on while the app stays open.
  const today = useToday();
  const day = dayKey(today);
  const term = currentTerm(today);
  // A matric whose own papers are done waits for results, as on the home page (B7). Only a Grade 12
  // in Term 4 can finish before the last NSC paper; exam dates are read again when the day changes.
  const examTerm = learner?.grade === 12 && term?.term === 4;
  useEffect(() => {
    if (!examTerm) return;
    let cancelled = false;
    void fetch('/api/exam-dates', { cache: 'no-store' }).then((r) => (r.ok ? r.json() : null))
      .then((d) => { if (!cancelled) setOwnPapers({ day, done: !!d && ownPapersDone(d) }); })
      // A failed read counts as papers not done, so the label still appears.
      .catch(() => { if (!cancelled) setOwnPapers({ day, done: false }); });
    return () => { cancelled = true; };
  }, [day, examTerm]);
  const papersDone = examTerm && ownPapers?.day === day && ownPapers.done;
  const upcoming = term ? null : nextTerm(today);
  const matric = matricStage(learner?.grade, { today, joinedAt: learner?.joinedAt, enrolments: learner?.enrolments, papersDone });
  // Holidays and finished year-end exams replace the teaching-week label; matric stages come first.
  const calendar = calendarStatus(learner?.grade, today);
  // No label until the grade (and, for a Grade 12 in Term 4, their own papers) are known, so nobody
  // sees a teaching week that turns into a matric stage a moment later.
  const loadingLabel = learner === undefined || (examTerm && ownPapers?.day !== day);
  const termLabel = loadingLabel ? ''
    : matric
    ? matric.stage === 'results_pending'
      ? `NSC done · results in ${matric.daysToResults} day${matric.daysToResults === 1 ? '' : 's'}`
      : matric.stage === 'finished'
        ? `NSC ${matric.examYear} completed`
        : `NSC results out · re-marks until ${formatDay(matric.remarkClose)}`
    : calendar ? calendar.label
    : term ? `Term ${term.term} · Week ${Math.min(term.week, term.weeks)} of ${term.weeks}` : upcoming ? `Holidays · Term ${upcoming.term} starts ${formatShortDay(upcoming.start)}` : 'Keep your streak going';
  const todayLabel = today.toLocaleDateString('en-ZA', { weekday: 'long', day: 'numeric', month: 'long' });

  if (checkingLegal && !isPublicRoute(pathname)) return <AppLoader message="Checking your account and preparing Fundza..." />;

  const shell = showNav ? (
    <div className="fd-app-shell">
      {/* Only where there is navigation to skip past (signed-in pages). */}
      <a className="skip-link" href="#main-content">Skip to content</a>
      <aside className="fd-desktop-sidebar" aria-label="Fundza navigation">
        <div className="fd-sidebar-inner">
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '.75rem' }}>
            <Link href="/" className="fd-shell-brand fd-sidebar-brand" aria-label="Fundza home"><span className="fd-shell-logo" aria-hidden="true">F</span><span>Fundza</span></Link>
            <ServiceStatusDot />
          </div>
          <p className="fd-sidebar-group-label">Learn</p>
          <nav className="fd-sidebar-nav" aria-label="Primary navigation">
            {primaryLinks.map((item) => {
              const active = isActivePath(pathname, item.href);
              return <Link key={item.href} href={item.href} className={`fd-sidebar-link${active ? ' active' : ''}`} aria-current={active ? 'page' : undefined}><span className="fd-sidebar-icon" aria-hidden="true"><AppIcon name={item.icon} size={18} /></span><span>{item.label}</span></Link>;
            })}
          </nav>
          <div className="fd-sidebar-spacer" />
          <div className="fd-sidebar-promo">
            <strong>{termLabel}</strong>
            {matric ? (
              <>
                <p>{matric.stage === 'results_pending' ? `You've finished writing. Results come out on ${formatDay(matric.released)}.` : matric.stage === 'finished' ? 'Rewrites (supplementary exams) are in May/June.' : 'Add your NSC results to see your final APS.'}</p>
                {matric.stage === 'finished'
                  ? <Link href="/profile#rewrites"><AppIcon name="bolt" size={14} /> Rewrite options</Link>
                  : <Link href={matric.stage === 'results_pending' ? '/progress' : '/upload'}><AppIcon name="bolt" size={14} /> {matric.stage === 'results_pending' ? 'Check your APS' : 'Add your results'}</Link>}
              </>
            ) : (
              <>
                <p>Every practice question earns XP and keeps your streak alive.</p>
                <Link href="/quiz"><AppIcon name="bolt" size={14} /> Practise now</Link>
              </>
            )}
          </div>
          <div className="fd-sidebar-footer"><Link href="/profile"><span className="fd-sidebar-icon" aria-hidden="true"><AppIcon name="user" size={18} /></span><span>Profile & settings</span></Link></div>
        </div>
      </aside>

      <header className="fd-mobile-header"><Link href="/" className="fd-shell-brand" aria-label="Fundza home"><span className="fd-shell-logo" aria-hidden="true">F</span><span>Fundza</span></Link><div style={{ display: 'flex', alignItems: 'center', gap: '.6rem' }}><ServiceStatusDot /><AlertsMenu /><ThemeMenu /><Link href="/profile" className="fd-shell-profile" aria-label="Open profile"><AppIcon name="user" size={17} /></Link></div></header>

      <div className="fd-main-frame">
        <div className="fd-topbar">
          <div className="fd-topbar-date"><strong>{todayLabel}</strong>{termLabel}</div>
          <div className="fd-topbar-actions">
            <AlertsMenu /><ThemeMenu />
            <Link href="/profile" className="fd-topbar-avatar" aria-label="Open profile"><AppIcon name="user" size={18} /></Link>
          </div>
        </div>
        <main id="main-content" tabIndex={-1}>{children}</main>
      </div>

      <nav className="fd-mobile-bottom mobile-nav" aria-label="Mobile navigation">
        {mobileLinks.map((item) => {
          const active = isActivePath(pathname, item.href);
          return <Link key={item.href} href={item.href} className={`fd-mobile-link${active ? ' active' : ''}`} aria-current={active ? 'page' : undefined}><span className="fd-mobile-icon" aria-hidden="true"><AppIcon name={item.icon} size={18} /></span><span className="fd-mobile-label">{item.label}</span></Link>;
        })}
      </nav>
    </div>
  ) : <main id="main-content" tabIndex={-1}>{children}</main>;

  return shell;
}

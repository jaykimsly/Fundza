'use client';

import { useState, useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { supabase } from '@/lib/supabase';
import AppIcon from '@/components/AppIcon';
import { Button, Card } from '@/components/ui';

export default function LoginPage() {
  const router = useRouter();
  const [email, setEmail] = useState('');
  const [otp, setOtp] = useState('');
  const [otpSent, setOtpSent] = useState(false);
  const [showCode, setShowCode] = useState(false);
  const [loading, setLoading] = useState(false);
  const [message, setMessage] = useState('');

  useEffect(() => {
    supabase.auth.getSession().then(({ data: { session } }) => {
      if (session) router.push('/');
    });
  }, [router]);

  const handleGoogleLogin = async () => {
    setLoading(true);
    const { error } = await supabase.auth.signInWithOAuth({ provider: 'google', options: { redirectTo: `${window.location.origin}/auth/callback` } });
    if (error) setMessage(error.message);
    setLoading(false);
  };

  const sendOtp = async () => {
    const address = email.trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(address)) { setMessage('Please enter a valid email address.'); return; }
    setLoading(true);
    // New learners register the same way: the account is created on first sign-in.
    const { error } = await supabase.auth.signInWithOtp({ email: address, options: { shouldCreateUser: true, emailRedirectTo: `${window.location.origin}/auth/callback` } });
    if (error) setMessage(error.message);
    else { setEmail(address); setOtpSent(true); setMessage(''); }
    setLoading(false);
  };

  const verifyOtp = async () => {
    if (otp.length < 6) { setMessage('Enter the 6-digit code.'); return; }
    setLoading(true);
    const { error } = await supabase.auth.verifyOtp({ email, token: otp, type: 'email' });
    if (error) setMessage(error.message);
    else router.push('/');
    setLoading(false);
  };

  return (
    <main className="fd-shell-content fd-auth-page">
      <div className="fd-auth-split">
      <section className="fd-auth-showcase" aria-label="What Fundza gives you">
        <div>
          <span className="fd-mission-tag"><AppIcon name="graduation" size={14} /> Grade 12 · CAPS aligned</span>
          <h2>Study like it&apos;s a game you can win.</h2>
          <p>Real past papers, daily quests and a plan that follows the South African school calendar.</p>
        </div>
        <div className="fd-auth-showcase-cards">
          <div className="fd-auth-showcase-card"><span><AppIcon name="target" size={16} /></span>Today&apos;s mission, built from your marks<em>+400 XP</em></div>
          <div className="fd-auth-showcase-card"><span><AppIcon name="exam" size={16} /></span>Official DBE past papers and memos</div>
          <div className="fd-auth-showcase-card"><span><AppIcon name="sword" size={16} /></span>Countdowns to tests, trials and finals</div>
        </div>
      </section>
      <div className="fd-auth-container">
        <header className="fd-auth-header">
          <div className="fd-shell-logo" aria-hidden="true">F</div>
          <p className="fd-section-label">Fundza</p>
          <h1>Welcome to Fundza.</h1>
          <p>Sign in, or create your free account with your email.</p>
        </header>

        <Card className="fd-auth-card">
          <Button variant="secondary" block className="fd-auth-google" onClick={handleGoogleLogin} disabled={loading}>
            <span aria-hidden="true" className="fd-auth-google-mark">G</span>
            Continue with Google
          </Button>

          <div className="fd-auth-divider"><span>or</span></div>

          {!otpSent ? (
            <form onSubmit={(event) => { event.preventDefault(); void sendOtp(); }} className="fd-auth-form">
              <label htmlFor="email">Email address</label>
              <input id="email" type="email" value={email} onChange={event => setEmail(event.target.value)} placeholder="student@gmail.com" autoComplete="email" />
              <Button type="submit" block disabled={loading}>{loading ? 'Sending…' : 'Email me a sign-in link'}</Button>
            </form>
          ) : (
            <form onSubmit={(event) => { event.preventDefault(); void verifyOtp(); }} className="fd-auth-form">
              <div className="fd-auth-success">Sign-in link sent to <strong>{email}</strong></div>
              {/* PKCE: the link only works in the browser that asked for it, where the verifier is stored. */}
              <p className="fd-auth-hint">Open the email and tap <strong>Sign in</strong>. Open it on this device, in this browser, or the link won&apos;t work.</p>
              {showCode ? (
                <>
                  <label htmlFor="otp">6-digit login code</label>
                  <input id="otp" type="text" inputMode="numeric" maxLength={6} value={otp} onChange={event => setOtp(event.target.value.replace(/\D/g, ''))} placeholder="123456" autoComplete="one-time-code" className="fd-auth-otp" />
                  <Button type="submit" block disabled={loading}>{loading ? 'Verifying…' : 'Verify & log in'}</Button>
                </>
              ) : (
                <button type="button" className="fd-auth-text-button" onClick={() => setShowCode(true)}>Got a 6-digit code instead? Enter it</button>
              )}
              <button type="button" className="fd-auth-text-button" onClick={() => { setOtpSent(false); setShowCode(false); setOtp(''); setMessage(''); }}>Use a different email</button>
            </form>
          )}

          {message && <div className="fd-auth-message is-error" role="status">{message}</div>}
        </Card>

        <p className="fd-auth-legal">By continuing, you agree to Fundza&apos;s student data policy and applicable terms.</p>
        <p className="fd-auth-support"><AppIcon name="shield" size={14} /> Your account is protected by secure authentication.</p>
      </div>
      </div>
    </main>
  );
}

'use client';

import { useEffect, useState } from 'react';
import { supabase } from '@/lib/supabase';
import { THEMES, applyTheme, readAppliedTheme, type ThemeId } from '@/lib/themes';

/** Saves the theme on the learner's profile so it follows them to other devices. */
export async function saveThemeToProfile(id: ThemeId) {
  const { data: { session } } = await supabase.auth.getSession();
  if (!session) return;
  const { error } = await supabase.from('students').update({ theme: id }).eq('auth_user_id', session.user.id);
  if (error) console.error('Could not save theme to profile', error);
}

type ThemePickerProps = { compact?: boolean; onPicked?: (id: ThemeId) => void };

/** Grid of the 12 Fundza themes with live previews. Applies instantly and saves to the profile. */
export default function ThemePicker({ compact = false, onPicked }: ThemePickerProps) {
  const [active, setActive] = useState<ThemeId>('classroom');

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- sync with the theme already on <html>
    setActive(readAppliedTheme());
    const onChange = (event: Event) => setActive((event as CustomEvent<ThemeId>).detail);
    window.addEventListener('fundza:theme', onChange);
    return () => window.removeEventListener('fundza:theme', onChange);
  }, []);

  const pick = (id: ThemeId) => {
    applyTheme(id);
    setActive(id);
    void saveThemeToProfile(id);
    onPicked?.(id);
  };

  return (
    <div className={`fd-theme-grid${compact ? ' is-compact' : ''}`} role="radiogroup" aria-label="Choose a theme">
      {THEMES.map((theme) => {
        const [bg, surface, brand, accent] = theme.swatch;
        const selected = theme.id === active;
        return (
          <button
            key={theme.id}
            type="button"
            role="radio"
            aria-checked={selected}
            className={`fd-theme-card${selected ? ' is-selected' : ''}`}
            onClick={() => pick(theme.id)}
          >
            <span className="fd-theme-preview" style={{ background: bg }} aria-hidden="true">
              <span className="fd-theme-preview-hero" style={{ background: `linear-gradient(135deg, ${brand}, ${accent})` }} />
              <span className="fd-theme-preview-card" style={{ background: surface }}>
                <i style={{ background: brand }} />
                <i style={{ background: accent, width: '45%' }} />
              </span>
            </span>
            <span className="fd-theme-meta">
              <strong>{theme.name}</strong>
              {!compact && <small>{theme.description}</small>}
              <small className="fd-theme-font">{theme.font} · {theme.mode === 'dark' ? 'Dark' : 'Light'}</small>
            </span>
          </button>
        );
      })}
    </div>
  );
}

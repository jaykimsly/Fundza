'use client';

import { useState } from 'react';
import AppIcon from '@/components/AppIcon';
import ThemePicker from '@/components/ui/ThemePicker';

/** Top-bar button that opens a compact theme picker. */
export default function ThemeMenu() {
  const [open, setOpen] = useState(false);
  return (
    <div className="fd-theme-menu">
      <button type="button" className="fd-icon-button" aria-label="Change theme" title="Change theme" aria-expanded={open} onClick={() => setOpen((v) => !v)}>
        <AppIcon name="spark" size={18} />
      </button>
      {open && (
        <>
          <div className="fd-theme-backdrop" onClick={() => setOpen(false)} />
          <div className="fd-theme-popover" role="dialog" aria-label="Themes">
            <h2>Choose your theme</h2>
            <p>Changes the colours, fonts and style of Fundza. Saved to your profile.</p>
            <ThemePicker compact />
          </div>
        </>
      )}
    </div>
  );
}

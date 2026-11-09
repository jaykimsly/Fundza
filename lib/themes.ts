/**
 * Learner-selectable themes. Tokens for each live in styles/themes.css under
 * :root[data-theme="<id>"]. Keep this list and that file in step.
 */

export type ThemeId =
  | 'classroom' | 'cinema' | 'nebula' | 'midnight' | 'arcane' | 'matcha'
  | 'mocha' | 'zenith' | 'nova' | 'pixel' | 'pastel' | 'elegant';

export type ThemeOption = {
  id: ThemeId;
  name: string;
  description: string;
  mode: 'light' | 'dark';
  font: string;
  /** background, surface, brand, accent — for the picker preview */
  swatch: [string, string, string, string];
};

export const DEFAULT_THEME: ThemeId = 'classroom';
export const THEME_STORAGE_KEY = 'fundza_theme';

export const THEMES: ThemeOption[] = [
  { id: 'classroom', name: 'Classroom', description: 'Bright study dashboard in Fundza purple.', mode: 'light', font: 'Plus Jakarta Sans', swatch: ['#f4f2fd', '#ffffff', '#6c4ef2', '#ff8a3d'] },
  { id: 'pastel', name: 'Pastel', description: 'Airy white with blue and soft pastels.', mode: 'light', font: 'DM Sans', swatch: ['#f5f7fc', '#ffffff', '#1f5eff', '#ff8fab'] },
  { id: 'zenith', name: 'Zenith', description: 'Calm lavender with spaced capitals.', mode: 'light', font: 'Montserrat', swatch: ['#f3f2f9', '#ffffff', '#6b5cf6', '#c9c3ff'] },
  { id: 'matcha', name: 'Matcha', description: 'Soft greens, round and friendly.', mode: 'light', font: 'Nunito', swatch: ['#eef3e2', '#ffffff', '#6b7d2a', '#a7c957'] },
  { id: 'mocha', name: 'Mocha', description: 'Warm cream and coffee brown.', mode: 'light', font: 'Nunito', swatch: ['#f6ecdf', '#fffdf9', '#7a5244', '#d9a273'] },
  { id: 'elegant', name: 'Elegant Dark', description: 'Charcoal with violet and coral.', mode: 'dark', font: 'Poppins', swatch: ['#1d1c26', '#262532', '#7c5cff', '#ff7a45'] },
  { id: 'nebula', name: 'Nebula', description: 'Deep indigo with sunset gradients.', mode: 'dark', font: 'Poppins', swatch: ['#1a1b2e', '#24253d', '#6e66ff', '#ff6fae'] },
  { id: 'midnight', name: 'Midnight', description: 'Sleek dark with electric blue.', mode: 'dark', font: 'Inter', swatch: ['#121318', '#1b1d24', '#2f6bff', '#ffc23d'] },
  { id: 'cinema', name: 'Cinema', description: 'Black and red, made for focus.', mode: 'dark', font: 'Poppins', swatch: ['#111014', '#1b1a1f', '#f2283d', '#ffb020'] },
  { id: 'nova', name: 'Nova', description: 'Black and gold, spaced capitals.', mode: 'dark', font: 'Montserrat', swatch: ['#0c0c0e', '#151517', '#e6b54a', '#f6d488'] },
  { id: 'arcane', name: 'Arcane', description: 'Glowing violet runes on black.', mode: 'dark', font: 'Cinzel', swatch: ['#0d0b14', '#15121f', '#a855f7', '#f0abfc'] },
  { id: 'pixel', name: 'Pixel Quest', description: 'Retro arcade, square and bold.', mode: 'dark', font: 'Press Start 2P', swatch: ['#120f2b', '#1c1840', '#ff4fd8', '#3df58f'] },
];

export function isThemeId(value: unknown): value is ThemeId {
  return typeof value === 'string' && THEMES.some((t) => t.id === value);
}

/** Apply a theme to the page immediately and remember it on this device. */
export function applyTheme(id: ThemeId) {
  document.documentElement.setAttribute('data-theme', id);
  try { localStorage.setItem(THEME_STORAGE_KEY, id); } catch { /* storage unavailable */ }
  window.dispatchEvent(new CustomEvent('fundza:theme', { detail: id }));
}

export function readAppliedTheme(): ThemeId {
  const current = typeof document !== 'undefined' ? document.documentElement.getAttribute('data-theme') : null;
  return isThemeId(current) ? current : DEFAULT_THEME;
}

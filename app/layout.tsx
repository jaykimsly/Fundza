import { Cinzel, DM_Sans, Inter, Montserrat, Nunito, Plus_Jakarta_Sans, Poppins, Press_Start_2P } from "next/font/google";
import "../styles/globals.css";
import "../styles/design-system.css";
import "../styles/shell.css";
import "../styles/dashboard.css";
import "../styles/landing.css";
import "../styles/consistency.css";
import "../styles/profile.css";
import "../styles/auth.css";
import "../styles/learning.css";
import "../styles/responsive.css";
import "../styles/themes.css";
import "../styles/theme.css";
import AppShell from "@/components/AppShell";
import { THEMES, THEME_STORAGE_KEY } from "@/lib/themes";

// Default theme font is preloaded; the other theme fonts load only when a theme uses them.
const jakarta = Plus_Jakarta_Sans({ subsets: ['latin'], weight: ['400', '500', '600', '700', '800'], variable: '--fd-font-jakarta', display: 'swap' });
const poppins = Poppins({ subsets: ['latin'], weight: ['400', '500', '600', '700', '800'], variable: '--fd-font-poppins', display: 'swap', preload: false });
const inter = Inter({ subsets: ['latin'], variable: '--fd-font-inter', display: 'swap', preload: false });
const montserrat = Montserrat({ subsets: ['latin'], variable: '--fd-font-montserrat', display: 'swap', preload: false });
const nunito = Nunito({ subsets: ['latin'], variable: '--fd-font-nunito', display: 'swap', preload: false });
const dmSans = DM_Sans({ subsets: ['latin'], variable: '--fd-font-dmsans', display: 'swap', preload: false });
const cinzel = Cinzel({ subsets: ['latin'], weight: ['600', '700'], variable: '--fd-font-cinzel', display: 'swap', preload: false });
const pixel = Press_Start_2P({ subsets: ['latin'], weight: '400', variable: '--fd-font-pixel', display: 'swap', preload: false });
const fontVariables = [jakarta, poppins, inter, montserrat, nunito, dmSans, cinzel, pixel].map((f) => f.variable).join(' ');

export const metadata = {
  title: 'Fundza — Study smarter. Aim higher.',
  description: 'Fundza is a study companion for South African learners.',
  copyright: '© 2026 Fundza. All rights reserved.',
};

export const viewport = {
  width: 'device-width',
  initialScale: 1,
  viewportFit: 'cover',
};

// Applies the learner's saved theme before first paint (no flash).
const themeIds = THEMES.map((t) => t.id);
const themeScript = `try{var t=localStorage.getItem('${THEME_STORAGE_KEY}');if(${JSON.stringify(themeIds)}.indexOf(t)>-1)document.documentElement.setAttribute('data-theme',t)}catch(e){}`;

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={fontVariables} data-theme="classroom" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: themeScript }} />
      </head>
      <body>
        <a className="skip-link" href="#main-content">Skip to content</a>
        <AppShell>{children}</AppShell>
      </body>
    </html>
  );
}

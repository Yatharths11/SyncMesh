import { Platform, type TextStyle } from 'react-native';

/**
 * Design tokens.
 *
 * One accent, a deep ink-green ("Spruce"), on warm paper neutrals. Dark mode
 * is not an inversion: surfaces are warm charcoal, and the accent is lifted
 * so it keeps its contrast without glowing.
 */
export interface ColorTokens {
  background: string;
  surface: string;
  surfaceMuted: string;
  border: string;
  borderStrong: string;
  text: string;
  textMuted: string;
  textFaint: string;
  accent: string;
  accentPressed: string;
  accentSoft: string;
  onAccent: string;
  danger: string;
  dangerSoft: string;
  /** Sync indicator tones. Muted on purpose: status, not alarm. */
  status: {
    synced: string;
    syncing: string;
    offline: string;
    merged: string;
    attention: string;
  };
  overlay: string;
}

export const lightColors: ColorTokens = {
  background: '#F7F5F0',
  surface: '#FFFFFF',
  surfaceMuted: '#EFECE5',
  border: '#E3DFD6',
  borderStrong: '#CBC5B8',
  text: '#1D1C1A',
  textMuted: '#5E5A52',
  textFaint: '#8E897F',
  accent: '#2F5D50',
  accentPressed: '#244A40',
  accentSoft: '#E1EBE7',
  onAccent: '#FFFFFF',
  danger: '#A63D32',
  dangerSoft: '#F6E4E1',
  status: {
    synced: '#3D7A68',
    syncing: '#A77A2B',
    offline: '#77726A',
    merged: '#5C5AA8',
    attention: '#A63D32',
  },
  overlay: 'rgba(29, 28, 26, 0.35)',
};

export const darkColors: ColorTokens = {
  background: '#151514',
  surface: '#1E1E1C',
  surfaceMuted: '#262624',
  border: '#2F2F2C',
  borderStrong: '#45443F',
  text: '#ECE9E2',
  textMuted: '#ABA69C',
  textFaint: '#7A766E',
  accent: '#86BFAE',
  accentPressed: '#9DCDBF',
  accentSoft: '#22332E',
  onAccent: '#10201B',
  danger: '#E08A7F',
  dangerSoft: '#3A2522',
  status: {
    synced: '#86BFAE',
    syncing: '#D7AE62',
    offline: '#9C978D',
    merged: '#A6A4E6',
    attention: '#E08A7F',
  },
  overlay: 'rgba(0, 0, 0, 0.55)',
};

/** Display serif for titles only; everything else uses the system font. */
const displayFamily = Platform.select({ ios: 'Georgia', android: 'serif', default: 'serif' });

export const typography = {
  display: { fontFamily: displayFamily, fontSize: 34, lineHeight: 40, letterSpacing: -0.4 },
  title: { fontFamily: displayFamily, fontSize: 24, lineHeight: 30, letterSpacing: -0.2 },
  rowTitle: { fontFamily: displayFamily, fontSize: 18, lineHeight: 24 },
  headline: { fontSize: 17, lineHeight: 22, fontWeight: '600' },
  body: { fontSize: 17, lineHeight: 26 },
  callout: { fontSize: 15, lineHeight: 21 },
  footnote: { fontSize: 13, lineHeight: 18 },
  caption: { fontSize: 12, lineHeight: 16, letterSpacing: 0.2 },
  label: { fontSize: 12, lineHeight: 16, fontWeight: '600', letterSpacing: 0.8, textTransform: 'uppercase' },
} satisfies Record<string, TextStyle>;

export type TypographyVariant = keyof typeof typography;

export const spacing = { xxs: 2, xs: 4, sm: 8, md: 12, lg: 16, xl: 24, xxl: 32, xxxl: 48 } as const;
export const radii = { sm: 6, md: 10, lg: 16, pill: 999 } as const;

/** Text column width for the editor on tablets: long lines are hard to read. */
export const READING_WIDTH = 680;

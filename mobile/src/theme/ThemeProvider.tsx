import { DarkTheme, DefaultTheme, type Theme as NavigationTheme } from '@react-navigation/native';
import React, { createContext, useContext, useMemo } from 'react';
import { useColorScheme } from 'react-native';
import { useAppSelector } from '../store/hooks';
import { type ColorTokens, darkColors, lightColors, radii, spacing, typography } from './tokens';

export interface AppTheme {
  dark: boolean;
  colors: ColorTokens;
  typography: typeof typography;
  spacing: typeof spacing;
  radii: typeof radii;
  navigation: NavigationTheme;
}

function buildTheme(dark: boolean): AppTheme {
  const colors = dark ? darkColors : lightColors;
  const base = dark ? DarkTheme : DefaultTheme;
  return {
    dark,
    colors,
    typography,
    spacing,
    radii,
    navigation: {
      ...base,
      colors: {
        ...base.colors,
        primary: colors.accent,
        background: colors.background,
        card: colors.background,
        text: colors.text,
        border: colors.border,
        notification: colors.accent,
      },
    },
  };
}

const light = buildTheme(false);
const dark = buildTheme(true);
const ThemeContext = createContext<AppTheme>(light);

/** Follows the system appearance unless the user picked one in Settings. */
export function ThemeProvider({ children }: { children: React.ReactNode }) {
  const system = useColorScheme();
  const preference = useAppSelector(s => s.settings.theme);
  const isDark = preference === 'system' ? system === 'dark' : preference === 'dark';
  return <ThemeContext.Provider value={isDark ? dark : light}>{children}</ThemeContext.Provider>;
}

export function useTheme(): AppTheme {
  return useContext(ThemeContext);
}

/** Memoised StyleSheet factory bound to the current theme. */
export function useThemedStyles<T>(factory: (theme: AppTheme) => T): T {
  const theme = useTheme();
  return useMemo(() => factory(theme), [factory, theme]);
}

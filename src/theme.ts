import { ThemeId } from './types';

export const PASTEL_THEMES: Record<ThemeId, { name: string; color: string; soft: string }> = {
  mint: { name: 'Bạc hà', color: '#c2e3e1', soft: '#e8f5f4' },
  sage: { name: 'Matcha', color: '#cfe3be', soft: '#eff6e8' },
  butter: { name: 'Vàng bơ', color: '#f7dba0', soft: '#fef6e4' },
  blush: { name: 'Hồng phấn', color: '#f2c4c4', soft: '#fdf0f0' },
};

export function getPalette(darkMode: boolean, themeId: ThemeId) {
  const accent = PASTEL_THEMES[themeId] ?? PASTEL_THEMES.mint;
  if (darkMode) {
    return {
      paper: '#23272e',
      card: '#2c313a',
      subtle: '#353b45',
      ink: '#eef0f4',
      inkMuted: '#aeb6c2',
      border: '#eef0f4',
      shadow: '#12151a',
      accent: accent.color,
      accentSoft: accent.soft,
      butter: '#f7dba0',
      mint: '#c2e3e1',
      sage: '#cfe3be',
      blush: '#f2c4c4',
    };
  }
  return {
    paper: '#faf8f2',
    card: '#fffefb',
    subtle: '#f5f2e9',
    ink: '#3d434c',
    inkMuted: '#69707a',
    border: '#3d434c',
    shadow: '#3d434c',
    accent: accent.color,
    accentSoft: accent.soft,
    butter: '#f7dba0',
    mint: '#c2e3e1',
    sage: '#cfe3be',
    blush: '#f2c4c4',
  };
}

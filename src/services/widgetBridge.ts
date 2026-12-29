import { NativeModules, Platform } from 'react-native';
import { getPalette } from '../theme';
import { AppSettings, VocabWord } from '../types';

export interface WidgetWordEntry {
  hour: number;
  id: string;
  word: string;
  ipa: string;
  pos: string;
  band: string;
  topic: string;
  isPinned?: boolean;
  meaning: string;
  writingExample: string;
  writingExampleVi: string;
}

export function wordToWidgetEntry(hour: number, w: VocabWord, isPinned = false): WidgetWordEntry {
  return {
    hour,
    id: w.id,
    word: w.word,
    ipa: w.ipa,
    pos: w.pos,
    band: String(w.band),
    topic: w.topic,
    isPinned,
    meaning: w.meaning,
    writingExample: w.writingExample || '',
    writingExampleVi: w.writingExampleVi || '',
  };
}

export async function syncWidgetData(
  settings: AppSettings,
  days?: Record<string, WidgetWordEntry[]>
): Promise<boolean> {
  if (Platform.OS !== 'android') return false;
  const mod = NativeModules.IeltsWidget;
  if (!mod?.saveWidgetData) return false;

  const p = getPalette(settings.darkMode, settings.themeId);
  const payload: any = {
    theme: {
      card: p.card,
      accent: p.accent,
      ink: p.ink,
      inkMuted: p.inkMuted,
      border: p.border,
      shadow: p.shadow,
    },
  };
  if (days) {
    payload.days = days;
  }

  try {
    await mod.saveWidgetData(JSON.stringify(payload));
    return true;
  } catch {
    return false;
  }
}

export async function refreshNativeWidget(): Promise<boolean> {
  if (Platform.OS !== 'android') return false;
  const mod = NativeModules.IeltsWidget;
  if (!mod?.refreshWidget) return false;
  try {
    await mod.refreshWidget();
    return true;
  } catch {
    return false;
  }
}

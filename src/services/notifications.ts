import * as Notifications from 'expo-notifications';
import { Platform } from 'react-native';
import { clearExpiredPins, getPinnedWordsForDate, getWordsForDate } from '../db/database';
import { AppSettings } from '../types';
import { addDaysToDateKey, getLocalDateKey } from '../utils/parseNoteFile';
import { syncWidgetData, WidgetWordEntry, wordToWidgetEntry } from './widgetBridge';

const HOURLY_CHANNEL_ID = 'ielts-hourly';
const PINNED_CHANNEL_ID = 'ielts-pinned';
const PASTEL_ACCENT = '#c2e3e1';

Notifications.setNotificationHandler({
  handleNotification: async () => ({
    shouldShowAlert: true,
    shouldPlaySound: true,
    shouldSetBadge: true,
  }),
});

export async function requestNotificationPermission(): Promise<boolean> {
  if (Platform.OS === 'android') {
    await Notifications.setNotificationChannelAsync(HOURLY_CHANNEL_ID, {
      name: 'IELTS Pulse · Nhắc từ vựng mỗi giờ',
      importance: Notifications.AndroidImportance.HIGH,
      vibrationPattern: [0, 160, 90, 160],
      lightColor: PASTEL_ACCENT,
    });
    // Separate quiet ongoing channel for non-dismissible pinned repeat words
    await Notifications.setNotificationChannelAsync(PINNED_CHANNEL_ID, {
      name: 'IELTS Pulse · Từ ghim ôn lại cả ngày',
      importance: Notifications.AndroidImportance.LOW,
      enableVibrate: false,
      sound: null,
      lockscreenVisibility: Notifications.AndroidNotificationVisibility.PUBLIC,
    });
  }
  const { status: existing } = await Notifications.getPermissionsAsync();
  if (existing === 'granted') return true;
  const { status } = await Notifications.requestPermissionsAsync();
  return status === 'granted';
}

export async function getScheduledCount(): Promise<number> {
  const items = await Notifications.getAllScheduledNotificationsAsync();
  return items.length;
}

export async function sendTestNotification(): Promise<{ ok: boolean; message: string }> {
  try {
    const granted = await requestNotificationPermission();
    if (!granted) {
      return { ok: false, message: 'Chưa có quyền thông báo trên máy.' };
    }
    const today = getLocalDateKey();
    const list = await getWordsForDate(today, 1);
    const sample = list[0];

    const title = sample ? `${sample.word}  ${sample.ipa}` : 'IELTS Pulse · Test';
    const subtitle = sample
      ? `Band ${sample.band} · ${sample.topic}`
      : 'Chạm để mở thẻ Flashcard pastel';
    const body = sample
      ? `📖 ${sample.meaning}\n✍️ "${sample.writingExample}"${
          sample.writingExampleVi ? `\n🇻🇳 ${sample.writingExampleVi}` : ''
        }`
      : 'Thông báo hoạt động tốt! Chạm vào để mở thẻ Flashcard.';

    await Notifications.scheduleNotificationAsync({
      content: {
        title,
        subtitle,
        body,
        color: PASTEL_ACCENT,
        data: { type: 'test', wordId: sample?.id },
      },
      trigger: {
        type: Notifications.SchedulableTriggerInputTypes.TIME_INTERVAL,
        seconds: 5,
        repeats: false,
        ...(Platform.OS === 'android' ? { channelId: HOURLY_CHANNEL_ID } : {}),
      },
    });
    const pending = await getScheduledCount();
    return {
      ok: true,
      message: `Đã hẹn nổ sau 5 giây! Chạm vào thông báo để mở thẻ pastel. (Hiện có ${pending} lịch trong máy)`,
    };
  } catch (e: any) {
    return { ok: false, message: `Lỗi: ${e?.message || String(e)}` };
  }
}

/**
 * Displays non-dismissible sticky pinned notifications for words the user swiped LEFT
 * ("Học lại ngày mai 📌"). These NEVER push or displace tomorrow's scheduled hourly words!
 */
export async function syncPinnedNotifications(todayKey: string = getLocalDateKey(), startHour = 7) {
  const granted = await requestNotificationPermission();
  if (!granted) return 0;

  await clearExpiredPins(todayKey);

  // Dismiss only previous pinned notifications (shown now or queued for tomorrow)
  const presented = await Notifications.getPresentedNotificationsAsync();
  for (const n of presented) {
    const data = n.request.content.data as any;
    if (data?.type === 'pinned') {
      await Notifications.dismissNotificationAsync(n.request.identifier).catch(() => {});
    }
  }
  const queued = await Notifications.getAllScheduledNotificationsAsync();
  for (const n of queued) {
    if ((n.content.data as any)?.type === 'pinned') {
      await Notifications.cancelScheduledNotificationAsync(n.identifier).catch(() => {});
    }
  }

  const tomorrowKey = addDaysToDateKey(todayKey, 1);
  const [y, m, d] = tomorrowKey.split('-').map(Number);
  const tomorrowStart = new Date(y, m - 1, d, startHour, 0, 0, 0);

  // Today's pins appear now; tomorrow's pins are queued so they show even if the app stays closed.
  let shown = 0;
  for (const dateKey of [todayKey, tomorrowKey]) {
    const pinned = await getPinnedWordsForDate(dateKey);
    // Show up to 5 individual sticky notifications cleanly so the shade stays readable
    for (const w of pinned.slice(0, 5)) {
      const exLine = w.writingExample
        ? `\n✍️ "${w.writingExample}"${w.writingExampleVi ? `\n🇻🇳 ${w.writingExampleVi}` : ''}`
        : '';
      await Notifications.scheduleNotificationAsync({
        identifier: `pinned-${dateKey}-${w.id}`,
        content: {
          title: `📌 Ghim ôn lại · ${w.word} ${w.ipa}`,
          subtitle: `Band ${w.band} · ${w.topic} (không đẩy lịch mới)`,
          body: `📖 ${w.meaning}${exLine}`,
          color: '#f2c4c4',
          sticky: true,
          autoDismiss: false,
          data: { type: 'pinned', wordId: w.id },
        },
        trigger:
          dateKey === todayKey
            ? Platform.OS === 'android'
              ? { channelId: PINNED_CHANNEL_ID }
              : null
            : {
                type: Notifications.SchedulableTriggerInputTypes.DATE as const,
                date: tomorrowStart,
                ...(Platform.OS === 'android' ? { channelId: PINNED_CHANNEL_ID } : {}),
              },
      });
      shown++;
    }
  }
  return shown;
}

/**
 * Schedules daily word notifications strictly from each day's scheduled deck (`scheduledDate`).
 * Pinned repeat words stay on a separate sticky channel and NEVER displace tomorrow's words.
 * Also mirrors each day's hourly deck into the Android Home Screen Flashcard Widget.
 */
export async function rescheduleAllNotifications(settings: AppSettings) {
  await Notifications.cancelAllScheduledNotificationsAsync();

  const start = Math.max(5, Math.min(22, settings.startHour || 7));
  const end = Math.max(start + 1, Math.min(24, settings.endHour || 24));
  const now = new Date();
  const todayKey = getLocalDateKey(now);

  const widgetDays: Record<string, WidgetWordEntry[]> = {};
  const todayDeck = await getWordsForDate(todayKey, end - start + 1);
  const tomorrowKey = addDaysToDateKey(todayKey, 1);
  const tomorrowDeck = await getWordsForDate(tomorrowKey, end - start + 1);
  const decks = [
    { key: todayKey, words: todayDeck },
    { key: tomorrowKey, words: tomorrowDeck },
  ];

  // Build widget hourly decks for today & tomorrow
  for (const d of decks) {
    if (!d.words.length) continue;
    const entries: WidgetWordEntry[] = [];
    let idx = 0;
    for (let h = start; h <= end; h++) {
      if (h === settings.quizStartHour) continue;
      const w = d.words[idx % d.words.length];
      idx++;
      entries.push(wordToWidgetEntry(h === 24 ? 23 : h, w, false));
    }
    widgetDays[d.key] = entries;
  }

  await syncWidgetData(settings, widgetDays);
  await syncPinnedNotifications(todayKey, start).catch(() => {});

  if (!settings.autoNotify) return 0;

  const granted = await requestNotificationPermission();
  if (!granted) return 0;

  let scheduled = 0;
  for (let dayOffset = 0; dayOffset < decks.length; dayOffset++) {
    const deck = decks[dayOffset];
    const entries = widgetDays[deck.key] || [];
    let entryIdx = 0;

    for (let h = start; h <= end; h++) {
      if (scheduled >= 60) break;
      const fireDate = new Date(now);
      fireDate.setDate(now.getDate() + dayOffset);
      fireDate.setHours(h === 24 ? 23 : h, h === 24 ? 59 : 0, 0, 0);

      if (h === settings.quizStartHour) {
        if (fireDate <= now) continue;
        await Notifications.scheduleNotificationAsync({
          content: {
            title: '🌙 IELTS Pulse · Quẹt thẻ & Kiểm tra tối',
            subtitle: `Lịch ${settings.quizStartHour}:00`,
            body: `📝 Đã đến giờ quẹt thẻ ${deck.words.length} từ hôm nay (Quẹt trái để ghim học lại ngày mai, không đẩy lịch mới!).`,
            color: PASTEL_ACCENT,
            data: { type: 'quiz' },
          },
          trigger: {
            type: Notifications.SchedulableTriggerInputTypes.DATE as const,
            date: fireDate,
            ...(Platform.OS === 'android' ? { channelId: HOURLY_CHANNEL_ID } : {}),
          },
        });
        scheduled++;
      } else {
        const entry = entries[entryIdx++];
        if (!entry || fireDate <= now) continue;
        const exLine = entry.writingExample
          ? `\n✍️ "${entry.writingExample}"${entry.writingExampleVi ? `\n🇻🇳 ${entry.writingExampleVi}` : ''}`
          : '';
        await Notifications.scheduleNotificationAsync({
          content: {
            title: `${entry.word}  ${entry.ipa}`,
            subtitle: `Band ${entry.band} · ${entry.topic}`,
            body: `📖 ${entry.meaning}${exLine}`,
            color: PASTEL_ACCENT,
            data: { type: 'word', wordId: entry.id },
          },
          trigger: {
            type: Notifications.SchedulableTriggerInputTypes.DATE as const,
            date: fireDate,
            ...(Platform.OS === 'android' ? { channelId: HOURLY_CHANNEL_ID } : {}),
          },
        });
        scheduled++;
      }
    }
  }
  return scheduled;
}

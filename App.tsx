import React, { useCallback, useEffect, useState } from 'react';
import {
  Alert,
  FlatList,
  Modal,
  Platform,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
import { StatusBar } from 'expo-status-bar';
import * as Speech from 'expo-speech';
import * as DocumentPicker from 'expo-document-picker';
import * as FileSystem from 'expo-file-system';
import * as Sharing from 'expo-sharing';
import * as Notifications from 'expo-notifications';

import {
  DEFAULT_SETTINGS,
  SCHEMA_VERSION,
  exportFullBackup,
  getDistinctFilters,
  getPinnedWordsForDate,
  getStats,
  getWordById,
  getWordsForDate,
  loadActiveRoadmapPack,
  loadSettings,
  queryWords,
  recordDailyStudy,
  restoreFullBackup,
  saveActiveRoadmapPack,
  saveSettings,
  setWordSwipeDecision,
  updateWordProgress,
  upsertWordPack,
} from './src/db/database';
import {
  rescheduleAllNotifications,
  sendTestNotification,
  syncPinnedNotifications,
} from './src/services/notifications';
import { pullSyncSnapshot, pushSyncSnapshot } from './src/services/syncService';
import { syncWidgetData } from './src/services/widgetBridge';
import { getPalette, PASTEL_THEMES } from './src/theme';
import { StickerCard } from './src/components/StickerCard';
import { TinderSwipeDeck } from './src/components/TinderSwipeDeck';
import {
  addDaysToDateKey,
  formatShortDate,
  getLocalDateKey,
  parseNoteJson,
} from './src/utils/parseNoteFile';
import { getQuoteForDate } from './src/data/quotes';
import { AppSettings, RoadmapQuizPack, ThemeId, VocabWord } from './src/types';

type TabKey = 'today' | 'library' | 'import' | 'quiz' | 'settings';

export default function App() {
  const [ready, setReady] = useState(false);
  const [tab, setTab] = useState<TabKey>('today');
  const [settings, setSettings] = useState<AppSettings>(DEFAULT_SETTINGS);
  const [stats, setStats] = useState({ total: 0, mastered: 0, todayCount: 0, pinnedToday: 0, missed: 0 });
  const [todayDeck, setTodayDeck] = useState<VocabWord[]>([]);
  const [pinnedToday, setPinnedToday] = useState<VocabWord[]>([]);
  const [topics, setTopics] = useState<string[]>(['Tất cả']);
  const [sources, setSources] = useState<string[]>(['Tất cả nguồn']);
  const [roadmapPack, setRoadmapPack] = useState<RoadmapQuizPack | null>(null);

  // Library pagination & filters
  const [libWords, setLibWords] = useState<VocabWord[]>([]);
  const [libOffset, setLibOffset] = useState(0);
  const [libHasMore, setLibHasMore] = useState(true);
  const [search, setSearch] = useState('');
  const [filterTopic, setFilterTopic] = useState('Tất cả');
  const [filterSource, setFilterSource] = useState('Tất cả nguồn');
  const [filterStage, setFilterStage] = useState(0);

  // Modal & Quiz state
  const [activeWord, setActiveWord] = useState<VocabWord | null>(null);
  const [quizMode, setQuizMode] = useState<'swipe' | 'mcq' | 'cloze' | 'passage'>('swipe');
  const [mcqIdx, setMcqIdx] = useState(0);
  const [mcqPicked, setMcqPicked] = useState<number | null>(null);
  const [clozeIdx, setClozeIdx] = useState(0);
  const [clozeInput, setClozeInput] = useState('');
  const [clozeResult, setClozeResult] = useState<null | boolean>(null);
  const [passageAnswers, setPassageAnswers] = useState<Record<number, number>>({});

  // Import source tag
  const [sourceTag, setSourceTag] = useState('');
  const [syncBusy, setSyncBusy] = useState(false);

  const p = getPalette(settings.darkMode, settings.themeId);
  const todayKey = getLocalDateKey();
  const tomorrowKey = addDaysToDateKey(todayKey, 1);
  const dailyQuote = getQuoteForDate(todayKey);
  const last7Days = Array.from({ length: 7 }, (_, i) => {
    const dk = addDaysToDateKey(todayKey, i - 6);
    const done = (settings.streakHistory || []).includes(dk);
    return { key: dk, label: dk === todayKey ? 'Nay' : dk.slice(8, 10), done };
  });

  const refreshCore = useCallback(async () => {
    const tk = getLocalDateKey();
    const [s, st, td, pn, flt, rp] = await Promise.all([
      loadSettings(),
      getStats(tk),
      getWordsForDate(tk, 18),
      getPinnedWordsForDate(tk),
      getDistinctFilters(),
      loadActiveRoadmapPack(),
    ]);
    setSettings(s);
    setStats(st);
    setTodayDeck(td);
    setPinnedToday(pn);
    setTopics(flt.topics);
    setSources(flt.sources);
    setRoadmapPack(rp);
    await rescheduleAllNotifications(s).catch(() => {});
  }, []);

  const refreshLibrary = useCallback(
    async (reset = true) => {
      const nextOffset = reset ? 0 : libOffset;
      const rows = await queryWords({
        search,
        topic: filterTopic,
        source: filterSource,
        stage: filterStage,
        limit: 50,
        offset: nextOffset,
      });
      if (reset) {
        setLibWords(rows);
        setLibOffset(rows.length);
      } else {
        setLibWords(prev => [...prev, ...rows]);
        setLibOffset(nextOffset + rows.length);
      }
      setLibHasMore(rows.length === 50);
    },
    [search, filterTopic, filterSource, filterStage, libOffset]
  );

  useEffect(() => {
    (async () => {
      await refreshCore();
      await refreshLibrary(true);
      setReady(true);
    })();

    // Tap notification -> open pastel flashcard or jump straight to Tinder/Quiz review!
    const handleNotificationOpen = async (resp: Notifications.NotificationResponse | null) => {
      if (!resp) return;
      const data = resp.notification.request.content.data as any;
      if (data?.type === 'quiz') {
        setTab('quiz');
        setQuizMode('swipe');
      } else if (data?.wordId) {
        if (data?.type !== 'test') {
          await updateWordProgress(String(data.wordId), { seenToday: true });
        }
        const found = await getWordById(String(data.wordId));
        if (found) setActiveWord(found);
        await refreshCore();
      }
    };

    Notifications.getLastNotificationResponseAsync().then(handleNotificationOpen);
    const sub = Notifications.addNotificationResponseReceivedListener(handleNotificationOpen);
    return () => sub.remove();
  }, []);

  useEffect(() => {
    if (ready) refreshLibrary(true);
  }, [search, filterTopic, filterSource, filterStage]);

  const speak = (text: string) => {
    Speech.stop();
    Speech.speak(text, { language: 'en-GB', rate: 0.9 });
  };

  const applySettings = async (patch: Partial<AppSettings>) => {
    const updated = { ...settings, ...patch };
    setSettings(updated);
    await saveSettings(updated);
    if (
      patch.startHour !== undefined ||
      patch.endHour !== undefined ||
      patch.quizStartHour !== undefined ||
      patch.autoNotify !== undefined
    ) {
      await rescheduleAllNotifications(updated).catch(() => {});
    } else if (patch.themeId !== undefined || patch.darkMode !== undefined) {
      await syncWidgetData(updated).catch(() => {});
    }
  };

  /**
   * Unified file-note uploader (.json / .txt / .md) — eliminates phone copy-paste limits!
   * Auto-detects backup snapshots, roadmap+quiz packs, or vocab schedule arrays.
   */
  const handlePickNoteFile = async (mode: 'vocab' | 'quiz' | 'backup') => {
    try {
      const res = await DocumentPicker.getDocumentAsync({
        type: ['application/json', 'text/plain', 'text/*', '*/*'],
        copyToCacheDirectory: true,
      });
      if (res.canceled || !res.assets?.[0]) return;
      const file = res.assets[0];
      const raw = await FileSystem.readAsStringAsync(file.uri, {
        encoding: FileSystem.EncodingType.UTF8,
      });
      const parsed = parseNoteJson(raw);

      if (mode === 'backup') {
        const count = await restoreFullBackup(parsed);
        await refreshCore();
        await refreshLibrary(true);
        Alert.alert('Khôi phục thành công', `Đã khôi phục ${count} từ vựng và cài đặt.`);
        return;
      }

      const fallbackSource = sourceTag.trim() || file.name?.replace(/\.(json|txt|md)$/i, '') || 'File note';
      let summary: string[] = [];

      if (Array.isArray(parsed)) {
        const r = await upsertWordPack(parsed, fallbackSource, todayKey);
        summary.push(`Đã nhập ${r.added} từ mới, cập nhật ${r.enriched} từ (lịch ${r.days} ngày).`);
      } else {
        if (parsed.quizzes || parsed.roadmap) {
          await saveActiveRoadmapPack(parsed as RoadmapQuizPack);
          setRoadmapPack(parsed as RoadmapQuizPack);
          setMcqIdx(0);
          setMcqPicked(null);
          setClozeIdx(0);
          setClozeInput('');
          setClozeResult(null);
          setPassageAnswers({});
          summary.push(`Đã nạp lộ trình & đề kiểm tra "${parsed.packName || fallbackSource}".`);
        }
        const wordsList = Array.isArray(parsed.words) ? parsed.words : [];
        if (wordsList.length > 0) {
          const r = await upsertWordPack(
            wordsList,
            parsed.source || parsed.packName || fallbackSource,
            parsed.startDate || todayKey
          );
          summary.push(`Đã xếp lịch ${r.added} từ mới, cập nhật ${r.enriched} từ (${r.days} ngày).`);
        }
      }

      if (!summary.length) {
        Alert.alert('Không tìm thấy dữ liệu', 'File chưa có mảng "words" hoặc "quizzes/roadmap".');
        return;
      }

      await refreshCore();
      await refreshLibrary(true);
      setSourceTag('');
      Alert.alert('Nhập file note thành công', summary.join('\n'));
      if (mode === 'quiz') {
        setTab('quiz');
      }
    } catch (e: any) {
      Alert.alert('Lỗi đọc file note', e?.message || 'Vui lòng kiểm tra lại file .json / .txt / .md.');
    }
  };

  const handleSwipeDecision = async (word: VocabWord, decision: 'remember' | 'repeat_tomorrow') => {
    await setWordSwipeDecision(word.id, decision, tomorrowKey);
    const updatedSettings = await recordDailyStudy(todayKey);
    setSettings(updatedSettings);
    const st = await getStats(todayKey);
    setStats(st);
    // Keep pinned preview accurate right away
    setPinnedToday(await getPinnedWordsForDate(todayKey));
    // Queue (or cancel) tomorrow's sticky notification immediately
    await syncPinnedNotifications(todayKey, updatedSettings.startHour).catch(() => {});
  };

  const handleExportBackup = async () => {
    try {
      const payload = await exportFullBackup();
      const fileUri = `${FileSystem.documentDirectory}ielts_pulse_backup_v7_${todayKey}.json`;
      await FileSystem.writeAsStringAsync(fileUri, JSON.stringify(payload, null, 2));
      if (await Sharing.isAvailableAsync()) {
        await Sharing.shareAsync(fileUri);
      } else {
        Alert.alert('Đã lưu sao lưu', fileUri);
      }
    } catch (e: any) {
      Alert.alert('Lỗi sao lưu', e?.message || 'Không thể xuất file.');
    }
  };

  const handlePushSync = async () => {
    setSyncBusy(true);
    try {
      await pushSyncSnapshot(settings);
      Alert.alert('Đồng bộ thành công', 'Đã đẩy kho từ vựng và tiến độ lên Cloud.');
    } catch (e: any) {
      Alert.alert('Lỗi đồng bộ', e?.message || 'Kiểm tra lại URL/Key Supabase.');
    } finally {
      setSyncBusy(false);
    }
  };

  const handlePullSync = async () => {
    setSyncBusy(true);
    try {
      const n = await pullSyncSnapshot(settings);
      await refreshCore();
      await refreshLibrary(true);
      Alert.alert('Tải đồng bộ xong', `Đã hợp nhất ${n} từ vựng về máy.`);
    } catch (e: any) {
      Alert.alert('Lỗi đồng bộ', e?.message || 'Không tải được dữ liệu Cloud.');
    } finally {
      setSyncBusy(false);
    }
  };

  const mcqList = roadmapPack?.quizzes?.mcq || [];
  const clozeList = roadmapPack?.quizzes?.cloze || [];
  const passage = roadmapPack?.quizzes?.passage;

  return (
    <SafeAreaProvider>
      <SafeAreaView style={[styles.safe, { backgroundColor: p.paper }]}>
        <StatusBar style={settings.darkMode ? 'light' : 'dark'} />

        {/* Header */}
        <View style={[styles.header, { borderBottomColor: p.border }]}>
          <View>
            <Text style={[styles.brand, { color: p.ink }]}>IELTS Pulse</Text>
            <Text style={[styles.subBrand, { color: p.inkMuted }]}>
              Lịch ngày {formatShortDate(todayKey)} · {stats.total} từ · Ghim {pinnedToday.length}
            </Text>
          </View>
          <View style={[styles.streakPill, { backgroundColor: p.butter, borderColor: p.border }]}>
            <Text style={styles.streakText}>🔥 {settings.streak} ngày</Text>
          </View>
        </View>

        <View style={{ flex: 1 }}>
          {/* TAB: HÔM NAY */}
          {tab === 'today' && (
            <ScrollView contentContainerStyle={styles.scrollPad}>
              <Text style={[styles.heroTitle, { color: p.ink }]}>Lịch học hôm nay</Text>

              <View style={styles.statRow}>
                <StickerCard stripeColor={p.mint} borderColor={p.border} cardColor={p.card} shadowColor={p.shadow} style={{ flex: 1 }}>
                  <Text style={[styles.statNum, { color: p.ink }]}>{todayDeck.length}</Text>
                  <Text style={[styles.statLbl, { color: p.inkMuted }]}>Từ hôm nay</Text>
                </StickerCard>
                <StickerCard stripeColor={p.blush} borderColor={p.border} cardColor={p.card} shadowColor={p.shadow} style={{ flex: 1 }}>
                  <Text style={[styles.statNum, { color: p.ink }]}>{pinnedToday.length}</Text>
                  <Text style={[styles.statLbl, { color: p.inkMuted }]}>Đang ghim 📌</Text>
                </StickerCard>
                <StickerCard stripeColor={p.sage} borderColor={p.border} cardColor={p.card} shadowColor={p.shadow} style={{ flex: 1 }}>
                  <Text style={[styles.statNum, { color: p.ink }]}>{stats.mastered}</Text>
                  <Text style={[styles.statLbl, { color: p.inkMuted }]}>Đã nhớ</Text>
                </StickerCard>
              </View>

              {/* Duolingo-style Streak & Bilingual Motivational Quote */}
              <StickerCard stripeColor={p.butter} borderColor={p.border} cardColor={p.card} shadowColor={p.shadow}>
                <View style={styles.rowBetween}>
                  <Text style={[styles.cardHeading, { color: p.ink }]}>
                    🔥 Chuỗi học {settings.streak} ngày liên tiếp
                  </Text>
                  <Text style={[styles.smallMuted, { color: p.inkMuted, fontWeight: '800' }]}>
                    Kỷ lục: {Math.max(settings.longestStreak || 0, settings.streak || 1)} ngày
                  </Text>
                </View>

                <View style={styles.weekRow}>
                  {last7Days.map(d => (
                    <View
                      key={d.key}
                      style={[
                        styles.dayBubble,
                        {
                          borderColor: p.border,
                          backgroundColor: d.done ? p.butter : p.paper,
                        },
                      ]}>
                      <Text style={{ fontSize: 13 }}>{d.done ? '🔥' : '·'}</Text>
                      <Text style={{ fontSize: 10, fontWeight: '800', color: '#3d434c' }}>{d.label}</Text>
                    </View>
                  ))}
                </View>

                <View style={[styles.quoteBox, { backgroundColor: p.subtle, borderColor: p.border }]}>
                  <Text style={[styles.quoteEn, { color: p.ink }]}>“{dailyQuote.en}”</Text>
                  <Text style={[styles.quoteVi, { color: p.inkMuted }]}>{dailyQuote.vi}</Text>
                </View>
              </StickerCard>

              {/* Non-displacing pinned repeat section */}
              {pinnedToday.length > 0 && (
                <StickerCard stripeColor={p.blush} borderColor={p.border} cardColor={p.card} shadowColor={p.shadow}>
                  <Text style={[styles.cardHeading, { color: p.ink }]}>
                    📌 Từ ghim ôn lại hôm nay ({pinnedToday.length})
                  </Text>
                  <Text style={[styles.smallMuted, { color: p.inkMuted, marginTop: 2, marginBottom: 8 }]}>
                    Giữ cố định trên thanh thông báo — không đẩy từ mới hôm nay ra khỏi lịch.
                  </Text>
                  {pinnedToday.map(w => (
                    <TouchableOpacity
                      key={w.id}
                      onPress={() => setActiveWord(w)}
                      style={[styles.wordRow, { borderColor: p.border, backgroundColor: p.subtle }]}>
                      <View style={{ flex: 1 }}>
                        <Text style={[styles.wordTitle, { color: p.ink }]}>
                          📌 {w.word} <Text style={{ fontWeight: '500', fontSize: 13 }}>{w.ipa}</Text>
                        </Text>
                        <Text style={[styles.smallMuted, { color: p.inkMuted }]} numberOfLines={1}>
                          {w.meaning}
                        </Text>
                      </View>
                      <TouchableOpacity
                        onPress={async () => {
                          await updateWordProgress(w.id, { pinnedDate: '', status: 'mastered', missed: false });
                          await syncPinnedNotifications(todayKey, settings.startHour).catch(() => {});
                          await refreshCore();
                        }}
                        style={[styles.miniBtn, { backgroundColor: p.sage, borderColor: p.border }]}>
                        <Text style={styles.miniBtnText}>Đã nhớ</Text>
                      </TouchableOpacity>
                    </TouchableOpacity>
                  ))}
                </StickerCard>
              )}

              {/* Today's scheduled deck */}
              <StickerCard stripeColor={p.accent} borderColor={p.border} cardColor={p.card} shadowColor={p.shadow}>
                <View style={styles.rowBetween}>
                  <Text style={[styles.cardHeading, { color: p.ink }]}>
                    Bộ từ ngày {formatShortDate(todayKey)} ({todayDeck.length})
                  </Text>
                  <TouchableOpacity
                    onPress={() => {
                      setTab('quiz');
                      setQuizMode('swipe');
                    }}
                    style={[styles.miniBtn, { backgroundColor: p.butter, borderColor: p.border }]}>
                    <Text style={styles.miniBtnText}>Quẹt thẻ ngay →</Text>
                  </TouchableOpacity>
                </View>

                {todayDeck.map(w => (
                  <TouchableOpacity
                    key={w.id}
                    onPress={() => setActiveWord(w)}
                    style={[styles.wordRow, { borderColor: p.border, backgroundColor: p.paper }]}>
                    <View style={{ flex: 1 }}>
                      <Text style={[styles.wordTitle, { color: p.ink }]}>
                        {w.word} <Text style={{ fontWeight: '500', fontSize: 12 }}>{w.ipa}</Text>
                      </Text>
                      <Text style={[styles.smallMuted, { color: p.inkMuted }]} numberOfLines={1}>
                        {w.meaning}
                      </Text>
                    </View>
                    <Text style={[styles.tagPill, { backgroundColor: p.mint, borderColor: p.border }]}>
                      B{w.band}
                    </Text>
                  </TouchableOpacity>
                ))}
              </StickerCard>
            </ScrollView>
          )}

          {/* TAB: KHO TỪ */}
          {tab === 'library' && (
            <View style={{ flex: 1, paddingHorizontal: 14, paddingTop: 12 }}>
              <TextInput
                value={search}
                onChangeText={setSearch}
                placeholder="Tìm từ, nghĩa, chủ đề, nguồn..."
                placeholderTextColor={p.inkMuted}
                style={[styles.input, { color: p.ink, backgroundColor: p.card, borderColor: p.border }]}
              />

              <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.chipBar} contentContainerStyle={styles.chipBarContent}>
                {sources.map(srcName => (
                  <TouchableOpacity
                    key={srcName}
                    onPress={() => setFilterSource(srcName)}
                    style={[
                      styles.chip,
                      {
                        borderColor: p.border,
                        backgroundColor: filterSource === srcName ? p.butter : p.card,
                      },
                    ]}>
                    <Text style={[styles.chipText, { color: filterSource === srcName ? '#3d434c' : p.ink }]}>
                      {srcName}
                    </Text>
                  </TouchableOpacity>
                ))}
              </ScrollView>

              <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.chipBar} contentContainerStyle={styles.chipBarContent}>
                {topics.map(tp => (
                  <TouchableOpacity
                    key={tp}
                    onPress={() => setFilterTopic(tp)}
                    style={[
                      styles.chip,
                      {
                        borderColor: p.border,
                        backgroundColor: filterTopic === tp ? p.accent : p.card,
                      },
                    ]}>
                    <Text style={[styles.chipText, { color: filterTopic === tp ? '#3d434c' : p.ink }]}>
                      {tp}
                    </Text>
                  </TouchableOpacity>
                ))}
              </ScrollView>

              <FlatList
                data={libWords}
                keyExtractor={item => item.id}
                contentContainerStyle={{ paddingVertical: 10 }}
                onEndReached={() => {
                  if (libHasMore) refreshLibrary(false);
                }}
                onEndReachedThreshold={0.4}
                renderItem={({ item }) => (
                  <TouchableOpacity
                    onPress={() => setActiveWord(item)}
                    style={[styles.libCard, { backgroundColor: p.card, borderColor: p.border }]}>
                    <View style={styles.rowBetween}>
                      <Text style={[styles.wordTitle, { color: p.ink }]}>
                        {item.pinnedDate === todayKey ? '📌 ' : ''}
                        {item.word}
                      </Text>
                      <Text style={[styles.smallMuted, { color: p.inkMuted, fontWeight: '700' }]}>
                        {item.scheduledDate ? formatShortDate(item.scheduledDate) : 'Chưa xếp ngày'} · B{item.band}
                      </Text>
                    </View>
                    <Text style={[styles.smallMuted, { color: p.inkMuted, marginTop: 2 }]} numberOfLines={2}>
                      {item.meaning}
                    </Text>
                    <Text style={[styles.tinyMeta, { color: p.inkMuted, marginTop: 4 }]}>
                      Giai đoạn {item.stage} · {item.topic} · {item.source}
                    </Text>
                  </TouchableOpacity>
                )}
              />
            </View>
          )}

          {/* TAB: NHẬP TỪ (UPLOAD FILE NOTE) */}
          {tab === 'import' && (
            <ScrollView contentContainerStyle={styles.scrollPad}>
              <Text style={[styles.heroTitle, { color: p.ink }]}>Tải file note</Text>

              <StickerCard stripeColor={p.mint} borderColor={p.border} cardColor={p.card} shadowColor={p.shadow}>
                <Text style={[styles.cardHeading, { color: p.ink }]}>Nhập từ vựng & lịch học theo ngày</Text>
                <Text style={[styles.smallMuted, { color: p.inkMuted, marginTop: 6, lineHeight: 19 }]}>
                  Chọn trực tiếp file <Text style={{ fontWeight: '800' }}>.json, .txt hoặc .md</Text> xuất từ Gemini/Claude hoặc ứng dụng Ghi chú — không còn giới hạn sao chép trên điện thoại. App tự động sửa dấu phẩy thừa và khung markdown.
                </Text>

                <TextInput
                  value={sourceTag}
                  onChangeText={setSourceTag}
                  placeholder="Nhãn nguồn tùy chọn (vd: Writing Task 2 PDF)"
                  placeholderTextColor={p.inkMuted}
                  style={[styles.input, { color: p.ink, backgroundColor: p.paper, borderColor: p.border, marginTop: 12 }]}
                />

                <TouchableOpacity
                  onPress={() => handlePickNoteFile('vocab')}
                  style={[styles.bigBtn, { backgroundColor: p.sage, borderColor: p.border, marginTop: 12 }]}>
                  <Text style={styles.bigBtnText}>📂 Tải file note từ vựng (.json / .txt / .md)</Text>
                </TouchableOpacity>

                <TouchableOpacity
                  onPress={() => handlePickNoteFile('quiz')}
                  style={[styles.bigBtn, { backgroundColor: p.butter, borderColor: p.border, marginTop: 10 }]}>
                  <Text style={styles.bigBtnText}>📝 Tải file lộ trình & đề kiểm tra</Text>
                </TouchableOpacity>
              </StickerCard>

              <StickerCard stripeColor={p.blush} borderColor={p.border} cardColor={p.card} shadowColor={p.shadow}>
                <Text style={[styles.cardHeading, { color: p.ink }]}>Lịch học hiện hành (không còn 5 bậc P)</Text>
                <Text style={[styles.smallMuted, { color: p.inkMuted, marginTop: 6, lineHeight: 19 }]}>
                  Mỗi ngày app tự bắn thông báo đúng bộ từ xếp cho ngày đó (`07:00–24:00`). Cuối ngày bạn vào tab <Text style={{ fontWeight: '800' }}>Kiểm tra → Quẹt thẻ</Text>: từ nào quẹt trái sẽ thành <Text style={{ fontWeight: '800' }}>thông báo ghim cố định</Text> vào ngày mai mà <Text style={{ fontWeight: '800' }}>không đẩy từ mới</Text> của ngày mai ra khỏi lịch trình.
                </Text>
              </StickerCard>
            </ScrollView>
          )}

          {/* TAB: KIỂM TRA (TINDER SWIPE + QUIZ) */}
          {tab === 'quiz' && (
            <ScrollView contentContainerStyle={styles.scrollPad}>
              <View style={styles.rowBetween}>
                <Text style={[styles.heroTitle, { color: p.ink }]}>Ôn & Kiểm tra</Text>
                <TouchableOpacity
                  onPress={() => handlePickNoteFile('quiz')}
                  style={[styles.miniBtn, { backgroundColor: p.butter, borderColor: p.border }]}>
                  <Text style={styles.miniBtnText}>📂 Tải file đề</Text>
                </TouchableOpacity>
              </View>

              <ScrollView horizontal showsHorizontalScrollIndicator={false} style={[styles.chipBar, { marginBottom: 10 }]} contentContainerStyle={styles.chipBarContent}>
                {[
                  ['swipe', 'Quẹt thẻ tối'],
                  ['mcq', `Trắc nghiệm (${mcqList.length})`],
                  ['cloze', `Đục lỗ (${clozeList.length})`],
                  ['passage', 'Đọc hiểu'],
                ].map(([k, lbl]) => (
                  <TouchableOpacity
                    key={k}
                    onPress={() => setQuizMode(k as any)}
                    style={[
                      styles.chip,
                      {
                        borderColor: p.border,
                        backgroundColor: quizMode === k ? p.accent : p.card,
                      },
                    ]}>
                    <Text style={[styles.chipText, { color: quizMode === k ? '#3d434c' : p.ink }]}>
                      {lbl}
                    </Text>
                  </TouchableOpacity>
                ))}
              </ScrollView>

              {quizMode === 'swipe' && (
                <TinderSwipeDeck
                  words={todayDeck}
                  palette={p}
                  onSpeak={speak}
                  onSwipeDecision={handleSwipeDecision}
                />
              )}

              {quizMode === 'mcq' && mcqList.length > 0 && (() => {
                const q = mcqList[mcqIdx % mcqList.length];
                return (
                  <StickerCard stripeColor={p.butter} borderColor={p.border} cardColor={p.card} shadowColor={p.shadow}>
                    <Text style={[styles.smallMuted, { color: p.inkMuted, fontWeight: '700' }]}>
                      Câu {(mcqIdx % mcqList.length) + 1}/{mcqList.length} · Band {q.band || 7.0}
                    </Text>
                    <Text style={[styles.cardHeading, { color: p.ink, marginTop: 6 }]}>{q.prompt}</Text>
                    {q.options.map((opt, oi) => {
                      const picked = mcqPicked === oi;
                      const isCorrect = oi === q.correct;
                      const bg =
                        mcqPicked === null
                          ? p.paper
                          : isCorrect
                            ? p.sage
                            : picked
                              ? p.blush
                              : p.paper;
                      return (
                        <TouchableOpacity
                          key={oi}
                          onPress={() => setMcqPicked(oi)}
                          style={[styles.optBtn, { backgroundColor: bg, borderColor: p.border }]}>
                          <Text style={{ color: '#3d434c', fontWeight: '700', fontSize: 13 }}>{opt}</Text>
                        </TouchableOpacity>
                      );
                    })}
                    {mcqPicked !== null && (
                      <View style={{ marginTop: 10 }}>
                        {!!q.explanation && (
                          <Text style={[styles.smallMuted, { color: p.inkMuted, lineHeight: 19 }]}>
                            💡 {q.explanation}
                          </Text>
                        )}
                        <TouchableOpacity
                          onPress={() => {
                            setMcqIdx(i => i + 1);
                            setMcqPicked(null);
                          }}
                          style={[styles.btn, { backgroundColor: p.mint, borderColor: p.border, marginTop: 10 }]}>
                          <Text style={styles.btnText}>Câu tiếp theo →</Text>
                        </TouchableOpacity>
                      </View>
                    )}
                  </StickerCard>
                );
              })()}

              {quizMode === 'cloze' && clozeList.length > 0 && (() => {
                const c = clozeList[clozeIdx % clozeList.length];
                return (
                  <StickerCard stripeColor={p.mint} borderColor={p.border} cardColor={p.card} shadowColor={p.shadow}>
                    <Text style={[styles.smallMuted, { color: p.inkMuted, fontWeight: '700' }]}>
                      Điền từ {(clozeIdx % clozeList.length) + 1}/{clozeList.length} · Gợi ý: {c.hint || c.pos}
                    </Text>
                    <Text style={[styles.cardHeading, { color: p.ink, marginTop: 6 }]}>{c.sentence}</Text>
                    <Text style={[styles.smallMuted, { color: p.inkMuted, marginTop: 6 }]}>Nghĩa: {c.meaning}</Text>
                    <TextInput
                      value={clozeInput}
                      onChangeText={setClozeInput}
                      placeholder="Nhập từ tiếng Anh..."
                      placeholderTextColor={p.inkMuted}
                      autoCapitalize="none"
                      style={[styles.input, { color: p.ink, backgroundColor: p.paper, borderColor: p.border, marginTop: 10 }]}
                    />
                    <View style={{ flexDirection: 'row', gap: 8, marginTop: 10 }}>
                      <TouchableOpacity
                        onPress={() => setClozeResult(clozeInput.trim().toLowerCase() === c.word.trim().toLowerCase())}
                        style={[styles.btn, { flex: 1, backgroundColor: p.sage, borderColor: p.border }]}>
                        <Text style={styles.btnText}>Kiểm tra</Text>
                      </TouchableOpacity>
                      <TouchableOpacity
                        onPress={() => {
                          setClozeIdx(i => i + 1);
                          setClozeInput('');
                          setClozeResult(null);
                        }}
                        style={[styles.btn, { flex: 1, backgroundColor: p.butter, borderColor: p.border }]}>
                        <Text style={styles.btnText}>Câu tiếp →</Text>
                      </TouchableOpacity>
                    </View>
                    {clozeResult !== null && (
                      <Text style={[styles.smallMuted, { color: p.ink, marginTop: 10, fontWeight: '700' }]}>
                        {clozeResult ? `✅ Chính xác: ${c.word}` : `❌ Đáp án đúng: ${c.word}`}
                        {c.explanation ? `\n💡 ${c.explanation}` : ''}
                      </Text>
                    )}
                  </StickerCard>
                );
              })()}

              {quizMode === 'passage' && passage && (
                <StickerCard stripeColor={p.sage} borderColor={p.border} cardColor={p.card} shadowColor={p.shadow}>
                  <Text style={[styles.cardHeading, { color: p.ink }]}>{passage.title}</Text>
                  <Text style={[styles.smallMuted, { color: p.ink, marginTop: 8, lineHeight: 21 }]}>
                    {passage.text}
                  </Text>
                  {passage.questions.map((pq, qi) => (
                    <View key={qi} style={{ marginTop: 14 }}>
                      <Text style={{ color: p.ink, fontWeight: '800', fontSize: 13 }}>
                        {qi + 1}. {pq.prompt}
                      </Text>
                      {pq.options.map((opt, oi) => {
                        const ans = passageAnswers[qi];
                        const bg =
                          ans === undefined
                            ? p.paper
                            : oi === pq.correct
                              ? p.sage
                              : ans === oi
                                ? p.blush
                                : p.paper;
                        return (
                          <TouchableOpacity
                            key={oi}
                            onPress={() => setPassageAnswers(prev => ({ ...prev, [qi]: oi }))}
                            style={[styles.optBtn, { backgroundColor: bg, borderColor: p.border }]}>
                            <Text style={{ color: '#3d434c', fontSize: 13, fontWeight: '600' }}>{opt}</Text>
                          </TouchableOpacity>
                        );
                      })}
                    </View>
                  ))}
                </StickerCard>
              )}
            </ScrollView>
          )}

          {/* TAB: CÀI ĐẶT */}
          {tab === 'settings' && (
            <ScrollView contentContainerStyle={styles.scrollPad}>
              <Text style={[styles.heroTitle, { color: p.ink }]}>Cài đặt</Text>

              <StickerCard stripeColor={p.accent} borderColor={p.border} cardColor={p.card} shadowColor={p.shadow}>
                <View style={styles.rowBetween}>
                  <Text style={[styles.cardHeading, { color: p.ink }]}>Màu pastel & Giao diện tối</Text>
                  <Switch value={settings.darkMode} onValueChange={v => applySettings({ darkMode: v })} />
                </View>
                <View style={{ flexDirection: 'row', gap: 8, marginTop: 10 }}>
                  {(Object.keys(PASTEL_THEMES) as ThemeId[]).map(tid => (
                    <TouchableOpacity
                      key={tid}
                      onPress={() => applySettings({ themeId: tid })}
                      style={[
                        styles.btn,
                        {
                          flex: 1,
                          backgroundColor: PASTEL_THEMES[tid].color,
                          borderColor: p.border,
                          opacity: settings.themeId === tid ? 1 : 0.65,
                        },
                      ]}>
                      <Text style={styles.btnText}>{PASTEL_THEMES[tid].name}</Text>
                    </TouchableOpacity>
                  ))}
                </View>
              </StickerCard>

              <StickerCard stripeColor={p.sage} borderColor={p.border} cardColor={p.card} shadowColor={p.shadow}>
                <View style={styles.rowBetween}>
                  <Text style={[styles.cardHeading, { color: p.ink }]}>
                    Tự động báo đúng giờ ({settings.startHour}–{settings.endHour}h)
                  </Text>
                  <Switch value={settings.autoNotify} onValueChange={v => applySettings({ autoNotify: v })} />
                </View>
                <Text style={[styles.smallMuted, { color: p.inkMuted, marginTop: 6 }]}>
                  Mỗi giờ nổ đúng bộ từ xếp cho ngày hôm nay. Từ quẹt trái sẽ ghim cố định ở kênh riêng ngày mai.
                </Text>
                <TouchableOpacity
                  onPress={async () => {
                    const res = await sendTestNotification();
                    Alert.alert(res.ok ? 'Đã hẹn thông báo test' : 'Không hẹn được', res.message);
                  }}
                  style={[styles.btn, { backgroundColor: p.mint, borderColor: p.border, marginTop: 10 }]}>
                  <Text style={styles.btnText}>Test thông báo (nổ sau 5 giây)</Text>
                </TouchableOpacity>
                {Platform.OS === 'android' && (
                  <TouchableOpacity
                    onPress={async () => {
                      await rescheduleAllNotifications(settings).catch(() => {});
                      Alert.alert(
                        'Đã cập nhật Widget',
                        'Theme pastel, lịch hôm nay và từ ghim đã được đồng bộ ra Widget màn hình chính!'
                      );
                    }}
                    style={[styles.btn, { backgroundColor: p.butter, borderColor: p.border, marginTop: 8 }]}>
                    <Text style={styles.btnText}>Đồng bộ Widget màn hình chính</Text>
                  </TouchableOpacity>
                )}
              </StickerCard>

              <StickerCard stripeColor={p.mint} borderColor={p.border} cardColor={p.card} shadowColor={p.shadow}>
                <Text style={[styles.cardHeading, { color: p.ink }]}>Lưu trữ SQLite v{SCHEMA_VERSION} (Vô hạn)</Text>
                <View style={{ flexDirection: 'row', gap: 8, marginTop: 10 }}>
                  <TouchableOpacity onPress={handleExportBackup} style={[styles.btn, { flex: 1, backgroundColor: p.butter, borderColor: p.border }]}>
                    <Text style={styles.btnText}>Xuất sao lưu</Text>
                  </TouchableOpacity>
                  <TouchableOpacity onPress={() => handlePickNoteFile('backup')} style={[styles.btn, { flex: 1, backgroundColor: p.card, borderColor: p.border }]}>
                    <Text style={[styles.btnText, { color: p.ink }]}>Khôi phục file</Text>
                  </TouchableOpacity>
                </View>
                <TouchableOpacity onPress={() => handlePickNoteFile('vocab')} style={[styles.btn, { backgroundColor: p.sage, borderColor: p.border, marginTop: 8 }]}>
                  <Text style={styles.btnText}>Tải gói note từ vựng (.json / .txt / .md)</Text>
                </TouchableOpacity>
              </StickerCard>

              <StickerCard stripeColor={p.blush} borderColor={p.border} cardColor={p.card} shadowColor={p.shadow}>
                <Text style={[styles.cardHeading, { color: p.ink }]}>Đồng bộ Cloud (Tùy chọn)</Text>
                <TextInput
                  value={settings.syncUrl}
                  onChangeText={v => applySettings({ syncUrl: v })}
                  placeholder="Supabase / REST Sync URL"
                  placeholderTextColor={p.inkMuted}
                  style={[styles.input, { color: p.ink, backgroundColor: p.paper, borderColor: p.border, marginTop: 8 }]}
                />
                <TextInput
                  value={settings.syncKey}
                  onChangeText={v => applySettings({ syncKey: v })}
                  placeholder="API Key"
                  placeholderTextColor={p.inkMuted}
                  secureTextEntry
                  style={[styles.input, { color: p.ink, backgroundColor: p.paper, borderColor: p.border, marginTop: 8 }]}
                />
                <View style={{ flexDirection: 'row', gap: 8, marginTop: 10 }}>
                  <TouchableOpacity disabled={syncBusy} onPress={handlePushSync} style={[styles.btn, { flex: 1, backgroundColor: p.mint, borderColor: p.border }]}>
                    <Text style={styles.btnText}>Đẩy lên Cloud</Text>
                  </TouchableOpacity>
                  <TouchableOpacity disabled={syncBusy} onPress={handlePullSync} style={[styles.btn, { flex: 1, backgroundColor: p.card, borderColor: p.border }]}>
                    <Text style={[styles.btnText, { color: p.ink }]}>Tải về máy</Text>
                  </TouchableOpacity>
                </View>
              </StickerCard>
            </ScrollView>
          )}
        </View>

        {/* Bottom Navigation */}
        <View style={[styles.nav, { backgroundColor: p.card, borderTopColor: p.border }]}>
          {[
            ['today', 'Hôm nay'],
            ['library', 'Kho từ'],
            ['import', 'Nhập từ'],
            ['quiz', 'Kiểm tra'],
            ['settings', 'Cài đặt'],
          ].map(([k, lbl]) => (
            <TouchableOpacity
              key={k}
              onPress={() => setTab(k as TabKey)}
              style={[
                styles.navItem,
                tab === k && { backgroundColor: p.accent, borderColor: p.border, borderWidth: 1.5 },
              ]}>
              <Text style={[styles.navText, { color: tab === k ? '#3d434c' : p.inkMuted }]}>{lbl}</Text>
            </TouchableOpacity>
          ))}
        </View>

        {/* Word Detail Modal (Pastel Flashcard — NO P1-P5!) */}
        <Modal visible={!!activeWord} transparent animationType="slide" onRequestClose={() => setActiveWord(null)}>
          <View style={styles.modalBg}>
            {activeWord && (
              <StickerCard
                stripeColor={p.accent}
                borderColor={p.border}
                cardColor={p.card}
                shadowColor={p.shadow}
                style={{ width: '92%' }}>
                <View style={styles.rowBetween}>
                  <Text style={[styles.smallMuted, { color: p.inkMuted, fontWeight: '800' }]}>
                    Band {activeWord.band} · {activeWord.topic}
                  </Text>
                  <TouchableOpacity onPress={() => setActiveWord(null)}>
                    <Text style={{ fontSize: 18, fontWeight: '900', color: p.ink }}>✕</Text>
                  </TouchableOpacity>
                </View>
                <Text style={[styles.modalWord, { color: p.ink }]}>{activeWord.word}</Text>
                <Text style={[styles.smallMuted, { color: p.inkMuted, fontWeight: '700' }]}>
                  {activeWord.ipa} · ({activeWord.pos})
                  {activeWord.scheduledDate ? ` · Lịch: ${formatShortDate(activeWord.scheduledDate)}` : ''}
                </Text>
                <Text style={[styles.modalMeaning, { color: p.ink }]}>{activeWord.meaning}</Text>

                {!!activeWord.writingExample && (
                  <View style={[styles.exBox, { backgroundColor: p.subtle, borderColor: p.border }]}>
                    <Text style={[styles.exLabel, { color: p.inkMuted }]}>WRITING</Text>
                    <Text style={{ color: p.ink, fontSize: 13, fontWeight: '700' }}>{activeWord.writingExample}</Text>
                    {!!activeWord.writingExampleVi && (
                      <Text style={{ color: p.inkMuted, fontSize: 12, marginTop: 4 }}>{activeWord.writingExampleVi}</Text>
                    )}
                  </View>
                )}

                {!!activeWord.speakingExample && (
                  <View style={[styles.exBox, { backgroundColor: p.subtle, borderColor: p.border }]}>
                    <Text style={[styles.exLabel, { color: p.inkMuted }]}>SPEAKING</Text>
                    <Text style={{ color: p.ink, fontSize: 13, fontWeight: '700' }}>{activeWord.speakingExample}</Text>
                    {!!activeWord.speakingExampleVi && (
                      <Text style={{ color: p.inkMuted, fontSize: 12, marginTop: 4 }}>{activeWord.speakingExampleVi}</Text>
                    )}
                  </View>
                )}

                <View style={{ flexDirection: 'row', gap: 8, marginTop: 12 }}>
                  <TouchableOpacity
                    onPress={() => speak(activeWord.word)}
                    style={[styles.btn, { flex: 1, backgroundColor: p.mint, borderColor: p.border }]}>
                    <Text style={styles.btnText}>🔊 Nghe</Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    onPress={async () => {
                      await setWordSwipeDecision(activeWord.id, 'repeat_tomorrow', tomorrowKey);
                      await syncPinnedNotifications(todayKey, settings.startHour).catch(() => {});
                      setActiveWord(null);
                      await refreshCore();
                      Alert.alert('Đã ghim cho ngày mai', `"${activeWord.word}" sẽ hiện cố định ngày mai mà không đẩy từ mới.`);
                    }}
                    style={[styles.btn, { flex: 1, backgroundColor: p.blush, borderColor: p.border }]}>
                    <Text style={styles.btnText}>📌 Ghim mai</Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    onPress={async () => {
                      await setWordSwipeDecision(activeWord.id, 'remember', tomorrowKey);
                      await syncPinnedNotifications(todayKey, settings.startHour).catch(() => {});
                      setActiveWord(null);
                      await refreshCore();
                    }}
                    style={[styles.btn, { flex: 1, backgroundColor: p.sage, borderColor: p.border }]}>
                    <Text style={styles.btnText}>✓ Đã nhớ</Text>
                  </TouchableOpacity>
                </View>
              </StickerCard>
            )}
          </View>
        </Modal>
      </SafeAreaView>
    </SafeAreaProvider>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1 },
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderBottomWidth: 2,
  },
  brand: { fontSize: 22, fontWeight: '900' },
  subBrand: { fontSize: 12, fontWeight: '600', marginTop: 1 },
  streakPill: { borderWidth: 2, borderRadius: 999, paddingHorizontal: 12, paddingVertical: 5 },
  streakText: { fontSize: 12, fontWeight: '900', color: '#3d434c' },
  scrollPad: { padding: 14, paddingBottom: 28 },
  heroTitle: { fontSize: 20, fontWeight: '900', marginBottom: 10 },
  statRow: { flexDirection: 'row', gap: 8, marginBottom: 10 },
  statNum: { fontSize: 22, fontWeight: '900', textAlign: 'center' },
  statLbl: { fontSize: 11, fontWeight: '700', textAlign: 'center', marginTop: 2 },
  cardHeading: { fontSize: 15, fontWeight: '900' },
  smallMuted: { fontSize: 12.5 },
  tinyMeta: { fontSize: 11, fontWeight: '600' },
  rowBetween: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  wordRow: {
    flexDirection: 'row',
    alignItems: 'center',
    borderWidth: 1.5,
    borderRadius: 12,
    padding: 10,
    marginTop: 8,
    gap: 8,
  },
  wordTitle: { fontSize: 15, fontWeight: '900' },
  tagPill: { borderWidth: 1.5, borderRadius: 8, paddingHorizontal: 8, paddingVertical: 3, fontSize: 11, fontWeight: '800', color: '#3d434c' },
  miniBtn: { borderWidth: 1.5, borderRadius: 10, paddingHorizontal: 10, paddingVertical: 6 },
  miniBtnText: { fontSize: 11, fontWeight: '900', color: '#3d434c' },
  input: { borderWidth: 2, borderRadius: 12, paddingHorizontal: 12, paddingVertical: 9, fontSize: 13 },
  chipBar: { flexGrow: 0, flexShrink: 0, marginTop: 8 },
  chipBarContent: { alignItems: 'center', paddingVertical: 4, paddingRight: 12 },
  chip: {
    borderWidth: 1.5,
    borderRadius: 999,
    paddingHorizontal: 14,
    paddingVertical: 8,
    minHeight: 36,
    justifyContent: 'center',
    alignItems: 'center',
    marginRight: 8,
  },
  weekRow: { flexDirection: 'row', justifyContent: 'space-between', marginTop: 10, gap: 6 },
  dayBubble: {
    flex: 1,
    borderWidth: 1.5,
    borderRadius: 12,
    paddingVertical: 6,
    alignItems: 'center',
    justifyContent: 'center',
  },
  quoteBox: { borderWidth: 1.5, borderRadius: 12, padding: 10, marginTop: 10 },
  quoteEn: { fontSize: 13, fontWeight: '800', fontStyle: 'italic', lineHeight: 18 },
  quoteVi: { fontSize: 12, marginTop: 4, lineHeight: 17 },
  chipText: { fontSize: 12, fontWeight: '800' },
  libCard: { borderWidth: 2, borderRadius: 14, padding: 12, marginBottom: 8 },
  bigBtn: { borderWidth: 2, borderRadius: 14, paddingVertical: 14, alignItems: 'center' },
  bigBtnText: { fontSize: 14, fontWeight: '900', color: '#3d434c' },
  btn: { borderWidth: 2, borderRadius: 12, paddingVertical: 10, alignItems: 'center' },
  btnText: { fontSize: 12.5, fontWeight: '900', color: '#3d434c' },
  optBtn: { borderWidth: 1.5, borderRadius: 10, padding: 10, marginTop: 8 },
  nav: { flexDirection: 'row', borderTopWidth: 2, paddingHorizontal: 8, paddingVertical: 8, gap: 4 },
  navItem: { flex: 1, alignItems: 'center', paddingVertical: 8, borderRadius: 12 },
  navText: { fontSize: 11, fontWeight: '900' },
  modalBg: { flex: 1, backgroundColor: 'rgba(0,0,0,0.45)', alignItems: 'center', justifyContent: 'center' },
  modalWord: { fontSize: 28, fontWeight: '900', marginTop: 6 },
  modalMeaning: { fontSize: 16, fontWeight: '800', marginTop: 8 },
  exBox: { borderWidth: 1.5, borderRadius: 12, padding: 10, marginTop: 10 },
  exLabel: { fontSize: 10, fontWeight: '900', marginBottom: 3 },
});

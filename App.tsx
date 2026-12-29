import React, { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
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
  exportFullBackup,
  getDistinctFilters,
  getPrioritizedQueue,
  getStats,
  loadActiveRoadmapPack,
  loadSettings,
  promoteMissedWordsToP5,
  queryWords,
  restoreFullBackup,
  saveActiveRoadmapPack,
  saveSettings,
  SCHEMA_VERSION,
  updateWordProgress,
  upsertWordPack,
} from './src/db/database';
import { rescheduleAllNotifications, sendTestNotification } from './src/services/notifications';
import { syncWidgetData } from './src/services/widgetBridge';
import { pullSyncSnapshot, pushSyncSnapshot } from './src/services/syncService';
import { getPalette, PASTEL_THEMES, PRIORITY_META } from './src/theme';
import { StickerCard } from './src/components/StickerCard';
import { AppSettings, PriorityLevel, RoadmapQuizPack, ThemeId, VocabWord } from './src/types';

type TabKey = 'today' | 'library' | 'import' | 'quiz' | 'settings';

export default function App() {
  const [ready, setReady] = useState(false);
  const [tab, setTab] = useState<TabKey>('today');
  const [settings, setSettings] = useState<AppSettings>(DEFAULT_SETTINGS);
  const [stats, setStats] = useState({ total: 0, mastered: 0, review: 0, missed: 0, seen: 0 });
  const [queue, setQueue] = useState<VocabWord[]>([]);
  const [missedWords, setMissedWords] = useState<VocabWord[]>([]);
  const [roadmapPack, setRoadmapPack] = useState<RoadmapQuizPack | null>(null);

  // Library state (paginated for UNLIMITED SQLite vocabulary!)
  const [libWords, setLibWords] = useState<VocabWord[]>([]);
  const [libOffset, setLibOffset] = useState(0);
  const [libHasMore, setLibHasMore] = useState(true);
  const [topics, setTopics] = useState<string[]>(['Tất cả']);
  const [sources, setSources] = useState<string[]>(['Tất cả nguồn']);
  const [filterTopic, setFilterTopic] = useState('Tất cả');
  const [filterSource, setFilterSource] = useState('Tất cả nguồn');
  const [filterStage, setFilterStage] = useState(0);
  const [filterBand, setFilterBand] = useState('Tất cả');
  const [search, setSearch] = useState('');

  // Detail modal
  const [activeWord, setActiveWord] = useState<VocabWord | null>(null);

  // Import state
  const [jsonInput, setJsonInput] = useState('');
  const [sourceTag, setSourceTag] = useState('Tự nhập JSON');

  // Quiz state
  const [quizMode, setQuizMode] = useState<'mcq' | 'cloze' | 'passage'>('mcq');
  const [quizIndex, setQuizIndex] = useState(0);
  const [quizSelected, setQuizSelected] = useState<number | null>(null);
  const [quizAnswered, setQuizAnswered] = useState(false);
  const [quizScore, setQuizScore] = useState(0);
  const [clozeInput, setClozeInput] = useState('');
  const [clozeResult, setClozeResult] = useState<{ ok: boolean; msg: string } | null>(null);
  const [passageAnswers, setPassageAnswers] = useState<Record<number, number>>({});
  const [passageChecked, setPassageChecked] = useState(false);
  const [quizJsonText, setQuizJsonText] = useState('');
  const [showQuizImporter, setShowQuizImporter] = useState(false);

  const p = getPalette(settings.darkMode, settings.themeId);

  const refreshCore = useCallback(async (nextSettings?: AppSettings) => {
    const s = nextSettings ?? (await loadSettings());
    const [st, q, m, flt, rp] = await Promise.all([
      getStats(),
      getPrioritizedQueue(18),
      queryWords({ onlyMissed: true, limit: 30 }),
      getDistinctFilters(),
      loadActiveRoadmapPack(),
    ]);
    setSettings(s);
    setStats(st);
    setQueue(q);
    setMissedWords(m);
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
        band: filterBand,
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
    [search, filterTopic, filterSource, filterStage, filterBand, libOffset]
  );

  useEffect(() => {
    (async () => {
      await refreshCore();
      await refreshLibrary(true);
      setReady(true);
    })();

    // Tap notification -> open pastel flashcard or jump straight to 23:00 Quiz!
    const handleNotificationOpen = async (resp: Notifications.NotificationResponse | null) => {
      if (!resp) return;
      const data = resp.notification.request.content.data as any;
      if (data?.type === 'quiz') {
        setTab('quiz');
      } else if (data?.wordId) {
        if (data?.type !== 'test') {
          await updateWordProgress(String(data.wordId), { seenToday: true, missed: false });
        }
        const found = (await getPrioritizedQueue(200)).find(w => w.id === data.wordId);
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
  }, [search, filterTopic, filterSource, filterStage, filterBand]);

  const speak = (text: string) => {
    Speech.stop();
    Speech.speak(text, { language: 'en-GB', rate: 0.9 });
  };

  const applySettings = async (patch: Partial<AppSettings>) => {
    const updated = { ...settings, ...patch };
    setSettings(updated);
    await saveSettings(updated);
    if (patch.startHour !== undefined || patch.endHour !== undefined || patch.quizStartHour !== undefined || patch.autoNotify !== undefined) {
      await rescheduleAllNotifications(updated).catch(() => {});
    } else if (patch.themeId !== undefined || patch.darkMode !== undefined) {
      await syncWidgetData(updated).catch(() => {});
    }
  };

  const handleImportJson = async () => {
    try {
      const parsed = JSON.parse(jsonInput);
      const list = Array.isArray(parsed) ? parsed : parsed.words || [parsed];
      const tag = parsed.source || parsed.packName || sourceTag || 'Tự nhập JSON';
      const { added, enriched } = await upsertWordPack(list, tag);
      await refreshCore();
      await refreshLibrary(true);
      setJsonInput('');
      Alert.alert('Nhập thành công', `Đã thêm ${added} từ mới và bổ sung ${enriched} bản dịch vào "${tag}". Tiến độ cũ giữ nguyên 100%!`);
    } catch {
      Alert.alert('Lỗi JSON', 'Vui lòng kiểm tra lại dấu ngoặc/phẩy của chuỗi JSON.');
    }
  };

  const handlePickJsonFile = async (mode: 'pack' | 'backup' | 'quiz') => {
    const res = await DocumentPicker.getDocumentAsync({ type: 'application/json', copyToCacheDirectory: true });
    if (res.canceled || !res.assets?.length) return;
    try {
      const raw = await FileSystem.readAsStringAsync(res.assets[0].uri);
      const parsed = JSON.parse(raw);
      if (mode === 'backup') {
        const changed = await restoreFullBackup(parsed);
        Alert.alert('Khôi phục thành công', `Đã khôi phục/gộp ${changed} mục dữ liệu.`);
      } else if (mode === 'quiz') {
        await saveActiveRoadmapPack(parsed);
        Alert.alert('Đã nạp đề & lộ trình', parsed.packName || 'Gói đề kiểm tra mới');
        setQuizIndex(0); setQuizAnswered(false); setShowQuizImporter(false);
      } else {
        const list = Array.isArray(parsed) ? parsed : parsed.words || [];
        const name = parsed.source || parsed.packName || res.assets[0].name;
        const { added, enriched } = await upsertWordPack(list, name);
        await applySettings({ lastPackName: name });
        Alert.alert('Cập nhật gói thành công', `+${added} từ mới, bổ sung ${enriched} bản dịch. Toàn bộ từ cũ & lịch ôn giữ nguyên!`);
      }
      await refreshCore();
      await refreshLibrary(true);
    } catch {
      Alert.alert('Không đọc được file', 'File JSON không đúng định dạng.');
    }
  };

  const handleExportBackup = async () => {
    try {
      const data = await exportFullBackup();
      const fileUri = `${FileSystem.cacheDirectory}ielts_pulse_backup_${Date.now()}.json`;
      await FileSystem.writeAsStringAsync(fileUri, JSON.stringify(data, null, 2));
      if (await Sharing.isAvailableAsync()) {
        await Sharing.shareAsync(fileUri, { mimeType: 'application/json', dialogTitle: 'Xuất bản sao lưu IELTS Pulse' });
      } else {
        Alert.alert('Đã xuất file', fileUri);
      }
    } catch {
      Alert.alert('Lỗi', 'Không thể xuất file sao lưu lúc này.');
    }
  };

  const handleApplyQuizJson = async () => {
    try {
      const parsed = JSON.parse(quizJsonText);
      if (!parsed?.quizzes) {
        Alert.alert('Thiếu dữ liệu', 'JSON cần có trường "quizzes".');
        return;
      }
      await saveActiveRoadmapPack(parsed);
      await refreshCore();
      await refreshLibrary(true);
      setQuizIndex(0); setQuizAnswered(false); setPassageAnswers({}); setPassageChecked(false);
      setShowQuizImporter(false);
      Alert.alert('Đã áp dụng', 'Lộ trình & bộ đề kiểm tra khó đã sẵn sàng!');
    } catch {
      Alert.alert('Lỗi cú pháp JSON', 'Vui lòng kiểm tra lại định dạng JSON từ Gemini.');
    }
  };

  if (!ready) {
    return (
      <View style={[styles.center, { backgroundColor: p.paper }]}>
        <ActivityIndicator size="large" color="#3d434c" />
        <Text style={[styles.bodyBold, { color: p.ink, marginTop: 10 }]}>Đang mở sổ tay SQLite...</Text>
      </View>
    );
  }

  return (
    <SafeAreaProvider>
      <SafeAreaView style={[styles.root, { backgroundColor: p.paper }]}>
        <StatusBar style={settings.darkMode ? 'light' : 'dark'} />

        <View style={{ flex: 1 }}>
          {/* TAB 1: HÔM NAY */}
          {tab === 'today' && (
            <ScrollView contentContainerStyle={styles.scrollPad}>
              <Text style={[styles.heroTitle, { color: p.ink }]}>Hôm nay học gì?</Text>
              <Text style={[styles.subText, { color: p.inkMuted }]}>
                Nhắc tự động {settings.startHour}:00–{settings.endHour}:00 · {settings.quizStartHour}:00 kiểm tra tối · Kho SQLite vô hạn
              </Text>

              {missedWords.length > 0 && (
                <StickerCard stripeColor={p.blush} borderColor={p.border} cardColor={p.card} shadowColor={p.shadow}>
                  <View style={styles.rowBetween}>
                    <Text style={[styles.cardHeading, { color: p.ink }]}>Bỏ lỡ hôm nay ({missedWords.length})</Text>
                    <TouchableOpacity
                      onPress={async () => {
                        const c = await promoteMissedWordsToP5();
                        await refreshCore();
                        Alert.alert('Đã đẩy ưu tiên', `Đã chuyển ${c} từ bỏ lỡ lên P5 cho ngày mai!`);
                      }}>
                      <Text style={[styles.linkText, { color: p.ink }]}>Đẩy lên P5 →</Text>
                    </TouchableOpacity>
                  </View>
                  <Text style={[styles.subText, { color: p.inkMuted, marginTop: 4 }]}>
                    {missedWords.slice(0, 6).map(w => w.word).join(', ')}
                  </Text>
                </StickerCard>
              )}

              <StickerCard stripeColor={p.mint} borderColor={p.border} cardColor={p.card} shadowColor={p.shadow}>
                <Text style={[styles.cardHeading, { color: p.ink }]}>Tiến độ sổ tay (v6.0)</Text>
                <Text style={[styles.bigNum, { color: p.ink }]}>{stats.mastered}/{stats.total} từ</Text>
                <Text style={[styles.subText, { color: p.inkMuted }]}>
                  {stats.review} ưu tiên P5 · {stats.seen} đã xem hôm nay · Chuỗi {settings.streak} ngày
                </Text>
              </StickerCard>

              {roadmapPack?.roadmap?.length ? (
                <StickerCard stripeColor={p.blush} borderColor={p.border} cardColor={p.card} shadowColor={p.shadow}>
                  <View style={styles.rowBetween}>
                    <Text style={[styles.cardHeading, { color: p.ink }]}>{roadmapPack.packName}</Text>
                    <TouchableOpacity onPress={() => setTab('quiz')}>
                      <Text style={[styles.linkText, { color: p.ink }]}>Làm đề →</Text>
                    </TouchableOpacity>
                  </View>
                  {roadmapPack.roadmap.slice(0, 3).map(r => (
                    <View key={r.id} style={[styles.miniBox, { borderColor: p.border, marginTop: 8 }]}>
                      <Text style={[styles.bodyBold, { color: p.ink }]}>{r.week} · {r.label}</Text>
                      <Text style={[styles.smallMuted, { color: p.inkMuted }]}>{r.targetWords.join(', ')}</Text>
                    </View>
                  ))}
                </StickerCard>
              ) : null}

              <Text style={[styles.sectionTitle, { color: p.ink }]}>Hàng chờ thông báo theo 5 bậc (P5 → P1)</Text>
              {queue.slice(0, 12).map((w, i) => {
                const hr = settings.startHour + i;
                const label = hr >= 24 ? '24:00' : `${String(hr).padStart(2, '0')}:00`;
                return (
                  <TouchableOpacity key={w.id} onPress={() => setActiveWord(w)} activeOpacity={0.8}>
                    <StickerCard stripeColor={PRIORITY_META[w.priority].color} borderColor={p.border} cardColor={p.card} shadowColor={p.shadow} style={{ marginBottom: 8 }}>
                      <View style={styles.rowBetween}>
                        <Text style={[styles.pillText, { color: '#3d434c', backgroundColor: PRIORITY_META[w.priority].color, borderColor: p.border }]}>
                          {label} · P{w.priority}
                        </Text>
                        <Text style={[styles.smallMuted, { color: p.inkMuted }]}>Band {w.band} · {w.topic}</Text>
                      </View>
                      <Text style={[styles.wordTitle, { color: p.ink, marginTop: 6 }]}>{w.word}  <Text style={[styles.smallMuted, { color: p.inkMuted }]}>{w.ipa}</Text></Text>
                      <Text style={[styles.bodyText, { color: p.ink }]}>{w.meaning}</Text>
                      <Text style={[styles.smallMuted, { color: p.inkMuted, marginTop: 4 }]} numberOfLines={2}>
                        Writing: "{w.writingExample}"
                      </Text>
                      {w.writingExampleVi ? (
                        <Text style={[styles.smallMuted, { color: p.inkMuted }]} numberOfLines={2}>
                          Nghĩa: {w.writingExampleVi}
                        </Text>
                      ) : null}
                    </StickerCard>
                  </TouchableOpacity>
                );
              })}
            </ScrollView>
          )}

          {/* TAB 2: KHO TỪ (UNLIMITED SQLITE + FLATLIST + DUAL FILTER) */}
          {tab === 'library' && (
            <View style={{ flex: 1, paddingHorizontal: 14, paddingTop: 10 }}>
              <Text style={[styles.heroTitle, { color: p.ink }]}>Kho từ ({stats.total})</Text>
              <TextInput
                value={search}
                onChangeText={setSearch}
                placeholder="Tìm từ, nghĩa, chủ đề hoặc nhóm nguồn..."
                placeholderTextColor={p.inkMuted}
                style={[styles.input, { borderColor: p.border, backgroundColor: p.card, color: p.ink, marginTop: 8 }]}
              />

              {/* Stage filter */}
              <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ maxHeight: 40, marginTop: 8 }}>
                {[0, 1, 2, 3, 4].map(st => (
                  <TouchableOpacity
                    key={st}
                    onPress={() => setFilterStage(st)}
                    style={[styles.chip, { borderColor: p.border, backgroundColor: filterStage === st ? p.butter : p.card }]}>
                    <Text style={[styles.chipText, { color: filterStage === st ? '#3d434c' : p.ink }]}>
                      {st === 0 ? 'Mọi GĐ' : `GĐ ${st}`}
                    </Text>
                  </TouchableOpacity>
                ))}
              </ScrollView>

              {/* Dual Filter: Source Group */}
              <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ maxHeight: 40, marginTop: 4 }}>
                {sources.map(src => (
                  <TouchableOpacity
                    key={src}
                    onPress={() => setFilterSource(src)}
                    style={[styles.chip, { borderColor: p.border, backgroundColor: filterSource === src ? p.mint : p.card }]}>
                    <Text style={[styles.chipText, { color: filterSource === src ? '#3d434c' : p.ink }]}>{src}</Text>
                  </TouchableOpacity>
                ))}
              </ScrollView>

              {/* Dual Filter: Topic */}
              <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ maxHeight: 40, marginTop: 4, marginBottom: 8 }}>
                {topics.map(tp => (
                  <TouchableOpacity
                    key={tp}
                    onPress={() => setFilterTopic(tp)}
                    style={[styles.chip, { borderColor: p.border, backgroundColor: filterTopic === tp ? p.sage : p.card }]}>
                    <Text style={[styles.chipText, { color: filterTopic === tp ? '#3d434c' : p.ink }]}>{tp}</Text>
                  </TouchableOpacity>
                ))}
              </ScrollView>

              <FlatList
                data={libWords}
                keyExtractor={item => item.id}
                onEndReached={() => { if (libHasMore) refreshLibrary(false); }}
                onEndReachedThreshold={0.4}
                renderItem={({ item }) => (
                  <TouchableOpacity onPress={() => setActiveWord(item)} activeOpacity={0.8}>
                    <StickerCard stripeColor={PRIORITY_META[item.priority].color} borderColor={p.border} cardColor={p.card} shadowColor={p.shadow} style={{ marginBottom: 8 }}>
                      <View style={styles.rowBetween}>
                        <Text style={[styles.wordTitle, { color: p.ink }]}>{item.word}</Text>
                        <Text style={[styles.smallMuted, { color: p.inkMuted }]}>B{item.band} · P{item.priority}</Text>
                      </View>
                      <Text style={[styles.bodyText, { color: p.ink }]}>{item.meaning}</Text>
                      <Text style={[styles.smallMuted, { color: p.inkMuted, marginTop: 4 }]}>
                        GĐ {item.stage} · {item.topic} · {item.source}
                      </Text>
                    </StickerCard>
                  </TouchableOpacity>
                )}
              />
            </View>
          )}

          {/* TAB 3: NHẬP TỪ & GÓI CẬP NHẬT */}
          {tab === 'import' && (
            <ScrollView contentContainerStyle={styles.scrollPad}>
              <Text style={[styles.heroTitle, { color: p.ink }]}>Nhập & cập nhật gói</Text>
              <Text style={[styles.subText, { color: p.inkMuted, marginBottom: 10 }]}>
                Dán JSON từ workflow Gemini `ielts-vocab-extractor` hoặc nạp file `.json` — lưu không giới hạn vào SQLite và giữ nguyên tiến độ cũ.
              </Text>
              <StickerCard stripeColor={p.butter} borderColor={p.border} cardColor={p.card} shadowColor={p.shadow}>
                <Text style={[styles.bodyBold, { color: p.ink, marginBottom: 6 }]}>Nhãn nguồn/thư mục mới (source)</Text>
                <TextInput
                  value={sourceTag}
                  onChangeText={setSourceTag}
                  style={[styles.input, { borderColor: p.border, backgroundColor: p.paper, color: p.ink, marginBottom: 10 }]}
                />
                <TextInput
                  value={jsonInput}
                  onChangeText={setJsonInput}
                  multiline
                  numberOfLines={8}
                  placeholder='[{"word":"pragmatic","ipa":"/præɡˈmæt.ɪk/","band":8.0,"topic":"Society","source":"Tuần 1","priority":4,"meaning":"Thực tế","writingExample":"...","writingExampleVi":"..."}]'
                  placeholderTextColor={p.inkMuted}
                  style={[styles.input, { borderColor: p.border, backgroundColor: p.paper, color: p.ink, minHeight: 150, textAlignVertical: 'top' }]}
                />
                <TouchableOpacity onPress={handleImportJson} style={[styles.btn, { backgroundColor: p.sage, borderColor: p.border, marginTop: 10 }]}>
                  <Text style={styles.btnText}>Thêm JSON vào SQLite</Text>
                </TouchableOpacity>
                <TouchableOpacity onPress={() => handlePickJsonFile('pack')} style={[styles.btn, { backgroundColor: p.mint, borderColor: p.border, marginTop: 8 }]}>
                  <Text style={styles.btnText}>Chọn file gói cập nhật .json</Text>
                </TouchableOpacity>
              </StickerCard>
            </ScrollView>
          )}

          {/* TAB 4: KIỂM TRA CUỐI NGÀY */}
          {tab === 'quiz' && (
            <ScrollView contentContainerStyle={styles.scrollPad}>
              <View style={styles.rowBetween}>
                <Text style={[styles.heroTitle, { color: p.ink }]}>Kiểm tra tối</Text>
                <TouchableOpacity onPress={() => setShowQuizImporter(v => !v)} style={[styles.chip, { borderColor: p.border, backgroundColor: p.butter }]}>
                  <Text style={styles.chipText}>{showQuizImporter ? 'Ẩn ô dán' : 'Nạp đề JSON'}</Text>
                </TouchableOpacity>
              </View>
              <Text style={[styles.subText, { color: p.inkMuted, marginBottom: 8 }]}>
                Điểm: {quizScore} · {roadmapPack?.packName}
              </Text>

              {showQuizImporter && (
                <StickerCard stripeColor={p.butter} borderColor={p.border} cardColor={p.card} shadowColor={p.shadow}>
                  <TextInput
                    value={quizJsonText}
                    onChangeText={setQuizJsonText}
                    multiline
                    placeholder="Dán JSON từ workflow ielts-quiz-roadmap-builder..."
                    placeholderTextColor={p.inkMuted}
                    style={[styles.input, { borderColor: p.border, backgroundColor: p.paper, color: p.ink, minHeight: 120, textAlignVertical: 'top' }]}
                  />
                  <TouchableOpacity onPress={handleApplyQuizJson} style={[styles.btn, { backgroundColor: p.sage, borderColor: p.border, marginTop: 8 }]}>
                    <Text style={styles.btnText}>Áp dụng đề & lộ trình</Text>
                  </TouchableOpacity>
                  <TouchableOpacity onPress={() => handlePickJsonFile('quiz')} style={[styles.btn, { backgroundColor: p.mint, borderColor: p.border, marginTop: 8 }]}>
                    <Text style={styles.btnText}>Tải file đề .json</Text>
                  </TouchableOpacity>
                </StickerCard>
              )}

              <View style={{ flexDirection: 'row', gap: 6, marginBottom: 10 }}>
                {(['mcq', 'cloze', 'passage'] as const).map(m => (
                  <TouchableOpacity
                    key={m}
                    onPress={() => { setQuizMode(m); setQuizAnswered(false); setClozeResult(null); setPassageChecked(false); }}
                    style={[styles.btn, { flex: 1, paddingVertical: 8, backgroundColor: quizMode === m ? p.butter : p.card, borderColor: p.border }]}>
                    <Text style={styles.btnText}>{m === 'mcq' ? 'Trắc nghiệm' : m === 'cloze' ? 'Điền đục lỗ' : 'Đọc hiểu'}</Text>
                  </TouchableOpacity>
                ))}
              </View>

              {quizMode === 'mcq' && roadmapPack?.quizzes?.mcq?.length ? (() => {
                const q = roadmapPack.quizzes.mcq[quizIndex % roadmapPack.quizzes.mcq.length];
                return (
                  <StickerCard stripeColor={p.mint} borderColor={p.border} cardColor={p.card} shadowColor={p.shadow}>
                    <Text style={[styles.wordTitle, { color: p.ink, textAlign: 'center' }]}>{q.word}</Text>
                    <Text style={[styles.bodyBold, { color: p.ink, marginVertical: 10 }]}>{q.prompt}</Text>
                    {q.options.map((opt, oi) => {
                      const bg = !quizAnswered ? p.card : oi === q.correct ? p.sage : oi === quizSelected ? p.blush : p.card;
                      return (
                        <TouchableOpacity
                          key={oi}
                          disabled={quizAnswered}
                          onPress={async () => {
                            setQuizSelected(oi);
                            setQuizAnswered(true);
                            if (oi === q.correct) {
                              setQuizScore(s => s + 15);
                            } else {
                              const target = queue.find(w => w.word.toLowerCase() === q.word.toLowerCase());
                              if (target) await updateWordProgress(target.id, { priority: 5, status: 'review', missed: true });
                              await refreshCore();
                            }
                          }}
                          style={[styles.optBtn, { borderColor: p.border, backgroundColor: bg }]}>
                          <Text style={{ color: quizAnswered && (oi === q.correct || oi === quizSelected) ? '#3d434c' : p.ink, fontWeight: '700', fontSize: 13 }}>
                            {String.fromCharCode(65 + oi)}. {opt}
                          </Text>
                        </TouchableOpacity>
                      );
                    })}
                    {quizAnswered && (
                      <>
                        <Text style={[styles.smallMuted, { color: p.inkMuted, marginTop: 8 }]}>Giải thích: {q.explanation}</Text>
                        <TouchableOpacity onPress={() => { setQuizIndex(i => i + 1); setQuizAnswered(false); setQuizSelected(null); }} style={[styles.btn, { backgroundColor: p.butter, borderColor: p.border, marginTop: 10 }]}>
                          <Text style={styles.btnText}>Câu tiếp theo →</Text>
                        </TouchableOpacity>
                      </>
                    )}
                  </StickerCard>
                );
              })() : null}

              {quizMode === 'cloze' && roadmapPack?.quizzes?.cloze?.length ? (() => {
                const c = roadmapPack.quizzes.cloze[quizIndex % roadmapPack.quizzes.cloze.length];
                return (
                  <StickerCard stripeColor={p.butter} borderColor={p.border} cardColor={p.card} shadowColor={p.shadow}>
                    <Text style={[styles.bodyBold, { color: p.ink }]}>Nghĩa: {c.meaning}</Text>
                    <Text style={[styles.bodyText, { color: p.ink, marginVertical: 10 }]}>"{c.sentence}"</Text>
                    <Text style={[styles.smallMuted, { color: p.inkMuted, marginBottom: 6 }]}>Gợi ý: {c.hint}</Text>
                    <TextInput
                      value={clozeInput}
                      onChangeText={setClozeInput}
                      placeholder="Gõ từ tiếng Anh còn thiếu..."
                      placeholderTextColor={p.inkMuted}
                      style={[styles.input, { borderColor: p.border, backgroundColor: p.paper, color: p.ink }]}
                    />
                    {clozeResult && (
                      <Text style={[styles.bodyBold, { color: clozeResult.ok ? '#2f6f3e' : '#a12f2f', marginTop: 8 }]}>{clozeResult.msg}</Text>
                    )}
                    <View style={{ flexDirection: 'row', gap: 8, marginTop: 10 }}>
                      <TouchableOpacity
                        onPress={() => {
                          const ok = clozeInput.trim().toLowerCase() === c.word.toLowerCase();
                          setClozeResult({ ok, msg: ok ? `Đúng! ${c.explanation || ''}` : `Sai rồi — đáp án là "${c.word}". ${c.explanation || ''}` });
                          if (ok) setQuizScore(s => s + 15);
                        }}
                        style={[styles.btn, { flex: 1, backgroundColor: p.sage, borderColor: p.border }]}>
                        <Text style={styles.btnText}>Chấm đáp án</Text>
                      </TouchableOpacity>
                      <TouchableOpacity
                        onPress={() => { setQuizIndex(i => i + 1); setClozeInput(''); setClozeResult(null); }}
                        style={[styles.btn, { paddingHorizontal: 16, backgroundColor: p.card, borderColor: p.border }]}>
                        <Text style={[styles.btnText, { color: p.ink }]}>Tiếp</Text>
                      </TouchableOpacity>
                    </View>
                  </StickerCard>
                );
              })() : null}

              {quizMode === 'passage' && roadmapPack?.quizzes?.passage ? (
                <StickerCard stripeColor={p.blush} borderColor={p.border} cardColor={p.card} shadowColor={p.shadow}>
                  <Text style={[styles.cardHeading, { color: p.ink }]}>{roadmapPack.quizzes.passage.title}</Text>
                  <Text style={[styles.bodyText, { color: p.ink, lineHeight: 22, marginVertical: 10 }]}>{roadmapPack.quizzes.passage.text}</Text>
                  {roadmapPack.quizzes.passage.questions.map((pq, qi) => (
                    <View key={qi} style={{ marginTop: 10 }}>
                      <Text style={[styles.bodyBold, { color: p.ink, marginBottom: 6 }]}>Câu {qi + 1}: {pq.prompt}</Text>
                      {pq.options.map((opt, oi) => {
                        const sel = passageAnswers[qi] === oi;
                        const bg = passageChecked ? (oi === pq.correct ? p.sage : sel ? p.blush : p.card) : (sel ? p.mint : p.card);
                        return (
                          <TouchableOpacity key={oi} onPress={() => !passageChecked && setPassageAnswers(prev => ({ ...prev, [qi]: oi }))} style={[styles.optBtn, { borderColor: p.border, backgroundColor: bg }]}>
                            <Text style={{ color: sel || (passageChecked && oi === pq.correct) ? '#3d434c' : p.ink, fontSize: 12, fontWeight: '700' }}>
                              {String.fromCharCode(65 + oi)}. {opt}
                            </Text>
                          </TouchableOpacity>
                        );
                      })}
                    </View>
                  ))}
                  <TouchableOpacity onPress={() => setPassageChecked(true)} style={[styles.btn, { backgroundColor: p.butter, borderColor: p.border, marginTop: 10 }]}>
                    <Text style={styles.btnText}>Chấm điểm đọc hiểu</Text>
                  </TouchableOpacity>
                </StickerCard>
              ) : null}
            </ScrollView>
          )}

          {/* TAB 5: CÀI ĐẶT, SAO LƯU & ĐỒNG BỘ PC <-> PHONE */}
          {tab === 'settings' && (
            <ScrollView contentContainerStyle={styles.scrollPad}>
              <Text style={[styles.heroTitle, { color: p.ink }]}>Cài đặt</Text>

              <StickerCard stripeColor={p.accent} borderColor={p.border} cardColor={p.card} shadowColor={p.shadow}>
                <View style={styles.rowBetween}>
                  <Text style={[styles.cardHeading, { color: p.ink }]}>Màu pastel & Giao diện</Text>
                  <Switch value={settings.darkMode} onValueChange={v => applySettings({ darkMode: v })} />
                </View>
                <View style={{ flexDirection: 'row', gap: 8, marginTop: 10 }}>
                  {(Object.keys(PASTEL_THEMES) as ThemeId[]).map(tid => (
                    <TouchableOpacity
                      key={tid}
                      onPress={() => applySettings({ themeId: tid })}
                      style={[styles.btn, { flex: 1, backgroundColor: PASTEL_THEMES[tid].color, borderColor: p.border, opacity: settings.themeId === tid ? 1 : 0.65 }]}>
                      <Text style={styles.btnText}>{PASTEL_THEMES[tid].name}</Text>
                    </TouchableOpacity>
                  ))}
                </View>
              </StickerCard>

              <StickerCard stripeColor={p.sage} borderColor={p.border} cardColor={p.card} shadowColor={p.shadow}>
                <View style={styles.rowBetween}>
                  <Text style={[styles.cardHeading, { color: p.ink }]}>Tự động báo đúng giờ ({settings.startHour}–{settings.endHour}h)</Text>
                  <Switch value={settings.autoNotify} onValueChange={v => applySettings({ autoNotify: v })} />
                </View>
                <Text style={[styles.smallMuted, { color: p.inkMuted, marginTop: 6 }]}>
                  Dùng local notifications của {Platform.OS === 'ios' ? 'iOS' : 'Android'} — tự nổ đúng giờ cả khi khóa màn hình.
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
                      Alert.alert('Đã cập nhật Widget', 'Theme pastel và danh sách từ vựng theo giờ đã được đẩy ra Widget màn hình chính!');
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
                  <TouchableOpacity onPress={() => handlePickJsonFile('backup')} style={[styles.btn, { flex: 1, backgroundColor: p.card, borderColor: p.border }]}>
                    <Text style={[styles.btnText, { color: p.ink }]}>Khôi phục file</Text>
                  </TouchableOpacity>
                </View>
                <TouchableOpacity onPress={() => handlePickJsonFile('pack')} style={[styles.btn, { backgroundColor: p.sage, borderColor: p.border, marginTop: 8 }]}>
                  <Text style={styles.btnText}>Nạp gói cập nhật từ vựng .json</Text>
                </TouchableOpacity>
              </StickerCard>

              <StickerCard stripeColor={p.butter} borderColor={p.border} cardColor={p.card} shadowColor={p.shadow}>
                <Text style={[styles.cardHeading, { color: p.ink }]}>Đồng bộ PC ↔ Điện thoại (Cloud)</Text>
                <TextInput
                  value={settings.syncUrl}
                  onChangeText={v => applySettings({ syncUrl: v })}
                  placeholder="Sync URL (Supabase / REST endpoint)"
                  placeholderTextColor={p.inkMuted}
                  style={[styles.input, { borderColor: p.border, backgroundColor: p.paper, color: p.ink, marginTop: 8 }]}
                />
                <TextInput
                  value={settings.syncKey}
                  onChangeText={v => applySettings({ syncKey: v })}
                  placeholder="API Key / Bearer Token (tùy chọn)"
                  placeholderTextColor={p.inkMuted}
                  secureTextEntry
                  style={[styles.input, { borderColor: p.border, backgroundColor: p.paper, color: p.ink, marginTop: 8 }]}
                />
                <View style={{ flexDirection: 'row', gap: 8, marginTop: 8 }}>
                  <TouchableOpacity
                    onPress={async () => {
                      try { Alert.alert('Thành công', await pushSyncSnapshot(settings)); }
                      catch (e: any) { Alert.alert('Lỗi', e.message); }
                    }}
                    style={[styles.btn, { flex: 1, backgroundColor: p.mint, borderColor: p.border }]}>
                    <Text style={styles.btnText}>Đẩy lên Cloud</Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    onPress={async () => {
                      try {
                        Alert.alert('Thành công', await pullSyncSnapshot(settings));
                        await refreshCore();
                        await refreshLibrary(true);
                      } catch (e: any) { Alert.alert('Lỗi', e.message); }
                    }}
                    style={[styles.btn, { flex: 1, backgroundColor: p.sage, borderColor: p.border }]}>
                    <Text style={styles.btnText}>Kéo về máy</Text>
                  </TouchableOpacity>
                </View>
              </StickerCard>
            </ScrollView>
          )}
        </View>

        {/* Bottom Navigation */}
        <View style={[styles.tabBar, { backgroundColor: p.card, borderTopColor: p.border }]}>
          {([
            ['today', 'Hôm nay'],
            ['library', 'Kho từ'],
            ['import', 'Nhập từ'],
            ['quiz', 'Kiểm tra'],
            ['settings', 'Cài đặt'],
          ] as [TabKey, string][]).map(([k, lbl]) => (
            <TouchableOpacity
              key={k}
              onPress={() => setTab(k)}
              style={[styles.tabItem, { backgroundColor: tab === k ? p.accent : 'transparent', borderColor: tab === k ? p.border : 'transparent' }]}>
              <Text style={[styles.tabText, { color: tab === k ? '#3d434c' : p.inkMuted }]}>{lbl}</Text>
            </TouchableOpacity>
          ))}
        </View>

        {/* Word Detail Modal with 5-Tier Priority Picker */}
        <Modal visible={!!activeWord} transparent animationType="slide" onRequestClose={() => setActiveWord(null)}>
          <View style={styles.modalBackdrop}>
            <View style={[styles.modalCard, { backgroundColor: p.card, borderColor: p.border }]}>
              {activeWord && (
                <ScrollView>
                  <View style={styles.rowBetween}>
                    <Text style={[styles.heroTitle, { color: p.ink }]}>{activeWord.word}</Text>
                    <TouchableOpacity onPress={() => setActiveWord(null)} style={[styles.chip, { borderColor: p.border, backgroundColor: p.paper }]}>
                      <Text style={{ color: p.ink, fontWeight: '800' }}>Đóng</Text>
                    </TouchableOpacity>
                  </View>
                  <TouchableOpacity onPress={() => speak(activeWord.word)}>
                    <Text style={[styles.subText, { color: p.inkMuted }]}>{activeWord.ipa} · {activeWord.pos} · Band {activeWord.band} (Chạm để nghe)</Text>
                  </TouchableOpacity>
                  <Text style={[styles.bodyBold, { color: p.ink, marginTop: 10, fontSize: 16 }]}>{activeWord.meaning}</Text>

                  <View style={[styles.miniBox, { borderColor: p.border, marginTop: 12 }]}>
                    <Text style={[styles.smallMuted, { color: p.inkMuted }]}>IELTS Writing</Text>
                    <Text style={[styles.bodyBold, { color: p.ink }]}>{activeWord.writingExample}</Text>
                    {activeWord.writingExampleVi ? <Text style={[styles.smallMuted, { color: p.inkMuted, marginTop: 4 }]}>Nghĩa: {activeWord.writingExampleVi}</Text> : null}
                  </View>

                  {activeWord.speakingExample ? (
                    <View style={[styles.miniBox, { borderColor: p.border, marginTop: 10 }]}>
                      <Text style={[styles.smallMuted, { color: p.inkMuted }]}>IELTS Speaking</Text>
                      <Text style={[styles.bodyBold, { color: p.ink }]}>{activeWord.speakingExample}</Text>
                      {activeWord.speakingExampleVi ? <Text style={[styles.smallMuted, { color: p.inkMuted, marginTop: 4 }]}>Nghĩa: {activeWord.speakingExampleVi}</Text> : null}
                    </View>
                  ) : null}

                  <Text style={[styles.smallMuted, { color: p.inkMuted, marginTop: 12, marginBottom: 6 }]}>Mức ưu tiên (P5 cao nhất):</Text>
                  <View style={{ flexDirection: 'row', gap: 6 }}>
                    {([5, 4, 3, 2, 1] as PriorityLevel[]).map(lv => (
                      <TouchableOpacity
                        key={lv}
                        onPress={async () => {
                          const status = lv === 1 ? 'mastered' : lv === 5 ? 'review' : 'learning';
                          await updateWordProgress(activeWord.id, { priority: lv, status, seenToday: true, missed: false });
                          setActiveWord({ ...activeWord, priority: lv, status });
                          await refreshCore();
                          await refreshLibrary(true);
                        }}
                        style={[styles.btn, { flex: 1, backgroundColor: PRIORITY_META[lv].color, borderColor: p.border, opacity: activeWord.priority === lv ? 1 : 0.6 }]}>
                        <Text style={styles.btnText}>P{lv}</Text>
                      </TouchableOpacity>
                    ))}
                  </View>
                </ScrollView>
              )}
            </View>
          </View>
        </Modal>
      </SafeAreaView>
    </SafeAreaProvider>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  scrollPad: { padding: 14, paddingBottom: 30 },
  heroTitle: { fontSize: 28, fontWeight: '900' },
  sectionTitle: { fontSize: 18, fontWeight: '900', marginTop: 6, marginBottom: 8 },
  cardHeading: { fontSize: 15, fontWeight: '800' },
  bigNum: { fontSize: 30, fontWeight: '900', marginVertical: 4 },
  wordTitle: { fontSize: 18, fontWeight: '900' },
  bodyText: { fontSize: 14, fontWeight: '600' },
  bodyBold: { fontSize: 14, fontWeight: '800' },
  subText: { fontSize: 12, fontWeight: '700' },
  smallMuted: { fontSize: 11, fontWeight: '600' },
  linkText: { fontSize: 12, fontWeight: '800', textDecorationLine: 'underline' },
  rowBetween: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  pillText: { fontSize: 11, fontWeight: '800', borderWidth: 1.5, borderRadius: 999, paddingHorizontal: 8, paddingVertical: 2 },
  miniBox: { borderWidth: 1.5, borderRadius: 12, padding: 10 },
  input: { borderWidth: 2, borderRadius: 14, paddingHorizontal: 12, paddingVertical: 9, fontSize: 13, fontWeight: '700' },
  chip: { borderWidth: 1.8, borderRadius: 999, paddingHorizontal: 12, paddingVertical: 6, marginRight: 6, justifyContent: 'center' },
  chipText: { fontSize: 11, fontWeight: '800' },
  btn: { borderWidth: 2, borderRadius: 14, paddingVertical: 11, alignItems: 'center', justifyContent: 'center' },
  btnText: { fontSize: 12, fontWeight: '900', color: '#3d434c' },
  optBtn: { borderWidth: 1.8, borderRadius: 12, padding: 11, marginBottom: 7 },
  tabBar: { flexDirection: 'row', borderTopWidth: 2, paddingVertical: 8, paddingHorizontal: 6, justifyContent: 'space-around' },
  tabItem: { paddingHorizontal: 10, paddingVertical: 6, borderRadius: 12, borderWidth: 1.8 },
  tabText: { fontSize: 11, fontWeight: '800' },
  modalBackdrop: { flex: 1, backgroundColor: 'rgba(61,67,76,0.55)', justifyContent: 'flex-end' },
  modalCard: { borderTopLeftRadius: 26, borderTopRightRadius: 26, borderWidth: 2.5, padding: 18, maxHeight: '85%' },
});

import * as SQLite from 'expo-sqlite';
import { AppSettings, RoadmapQuizPack, VocabWord, WordFilter } from '../types';
import { addDaysToDateKey, getLocalDateKey } from '../utils/parseNoteFile';
import masterPack from '../../assets/data/ielts_master_pack_120_words.json';
import sampleRoadmap from '../../assets/data/sample_roadmap_pack.json';

export const DB_NAME = 'ielts_pulse_unlimited.db';
export const SCHEMA_VERSION = 7;

export const DEFAULT_SETTINGS: AppSettings = {
  startHour: 7,
  endHour: 24,
  quizStartHour: 23,
  autoNotify: true,
  autoIncludeSpeaking: true,
  themeId: 'mint',
  darkMode: false,
  streak: 1,
  longestStreak: 1,
  lastStudyDate: '',
  streakHistory: [],
  monthlyTarget: 320,
  monthlyDone: 0,
  syncUrl: '',
  syncKey: '',
  lastPackName: '',
};

let dbPromise: Promise<SQLite.SQLiteDatabase> | null = null;

// Cache the promise so concurrent callers (e.g. cold start from a notification) open and seed once.
export function getDb(): Promise<SQLite.SQLiteDatabase> {
  if (!dbPromise) {
    dbPromise = (async () => {
      const db = await SQLite.openDatabaseAsync(DB_NAME);
      await db.execAsync('PRAGMA journal_mode = WAL;');
      await migrateDatabase(db);
      return db;
    })().catch(e => {
      dbPromise = null;
      throw e;
    });
  }
  return dbPromise;
}

/**
 * Schema migrations keep 100% of existing user data intact across app updates!
 * v7 removes P1-P5 ordering and adds daily schedule (`scheduled_date`, `day_index`)
 * plus non-displacing sticky repeat pins (`pinned_date`).
 */
async function migrateDatabase(db: SQLite.SQLiteDatabase) {
  await db.execAsync(`
    CREATE TABLE IF NOT EXISTS words (
      id TEXT PRIMARY KEY NOT NULL,
      word TEXT NOT NULL UNIQUE COLLATE NOCASE,
      ipa TEXT DEFAULT '',
      pos TEXT DEFAULT 'word',
      band REAL DEFAULT 7.0,
      stage INTEGER DEFAULT 2,
      topic TEXT DEFAULT 'Tùy chỉnh',
      source TEXT DEFAULT 'Kho chuẩn 120 từ',
      scheduled_date TEXT DEFAULT '',
      day_index INTEGER DEFAULT 0,
      pinned_date TEXT DEFAULT '',
      meaning TEXT NOT NULL,
      writing_example TEXT DEFAULT '',
      writing_example_vi TEXT DEFAULT '',
      speaking_example TEXT DEFAULT '',
      speaking_example_vi TEXT DEFAULT '',
      status TEXT DEFAULT 'learning',
      imported_at INTEGER DEFAULT 0,
      missed INTEGER DEFAULT 0,
      seen_today INTEGER DEFAULT 0
    );

    CREATE TABLE IF NOT EXISTS settings (
      key TEXT PRIMARY KEY NOT NULL,
      value TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS roadmap_packs (
      id TEXT PRIMARY KEY NOT NULL,
      json_payload TEXT NOT NULL,
      updated_at INTEGER NOT NULL
    );
  `);

  // Safe column additions when upgrading from v6 (keeps every existing word & note!)
  const cols = await db.getAllAsync<{ name: string }>('PRAGMA table_info(words);');
  const colNames = new Set(cols.map(c => c.name));
  if (!colNames.has('scheduled_date')) {
    await db.execAsync("ALTER TABLE words ADD COLUMN scheduled_date TEXT DEFAULT '';");
  }
  if (!colNames.has('day_index')) {
    await db.execAsync('ALTER TABLE words ADD COLUMN day_index INTEGER DEFAULT 0;');
  }
  if (!colNames.has('pinned_date')) {
    await db.execAsync("ALTER TABLE words ADD COLUMN pinned_date TEXT DEFAULT '';");
  }

  await db.execAsync(`
    CREATE INDEX IF NOT EXISTS idx_words_sched ON words(scheduled_date, day_index, stage, word);
    CREATE INDEX IF NOT EXISTS idx_words_pinned ON words(pinned_date);
    CREATE INDEX IF NOT EXISTS idx_words_topic ON words(topic);
    CREATE INDEX IF NOT EXISTS idx_words_source ON words(source);
    CREATE INDEX IF NOT EXISTS idx_words_stage ON words(stage);
    CREATE INDEX IF NOT EXISTS idx_words_band ON words(band);
  `);

  const verRow = await db.getFirstAsync<{ user_version: number }>('PRAGMA user_version;');
  const currentVersion = verRow?.user_version ?? 0;

  // Seed core 120 words on first install ONLY (auto-spread 10 words/day starting today)
  const countRow = await db.getFirstAsync<{ cnt: number }>('SELECT COUNT(*) as cnt FROM words;');
  if ((countRow?.cnt ?? 0) === 0) {
    const today = getLocalDateKey();
    await db.withTransactionAsync(async () => {
      let idx = 0;
      for (const w of masterPack.words as any[]) {
        const dayIdx = Math.floor(idx / 10) + 1;
        const schedDate = addDaysToDateKey(today, dayIdx - 1);
        idx++;
        await db.runAsync(
          `INSERT OR IGNORE INTO words
            (id, word, ipa, pos, band, stage, topic, source, scheduled_date, day_index, pinned_date,
             meaning, writing_example, writing_example_vi, speaking_example, speaking_example_vi,
             status, imported_at, missed, seen_today)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, '', ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            w.id, w.word, w.ipa || '', w.pos || 'word', w.band || 7.0, w.stage || 2,
            w.topic || 'Society', w.source || 'Kho chuẩn 120 từ',
            schedDate, dayIdx,
            w.meaning, w.writingExample || '', w.writingExampleVi || '',
            w.speakingExample || '', w.speakingExampleVi || '',
            w.status || 'learning', w.importedAt || 0, w.missed ? 1 : 0, w.seenToday ? 1 : 0,
          ]
        );
      }
    });
  }

  // Seed sample roadmap pack if empty
  const packRow = await db.getFirstAsync<{ cnt: number }>('SELECT COUNT(*) as cnt FROM roadmap_packs;');
  if ((packRow?.cnt ?? 0) === 0) {
    await db.runAsync(
      'INSERT OR REPLACE INTO roadmap_packs (id, json_payload, updated_at) VALUES (?, ?, ?)',
      ['active', JSON.stringify(sampleRoadmap), Date.now()]
    );
  }

  if (currentVersion < SCHEMA_VERSION) {
    await db.execAsync(`PRAGMA user_version = ${SCHEMA_VERSION};`);
  }
}

function rowToWord(r: any): VocabWord {
  return {
    id: r.id,
    word: r.word,
    ipa: r.ipa || '',
    pos: r.pos || 'word',
    band: Number(r.band || 7.0),
    stage: Number(r.stage || 2),
    topic: r.topic || 'Tùy chỉnh',
    source: r.source || 'Tự nhập',
    scheduledDate: r.scheduled_date || '',
    dayIndex: Number(r.day_index || 0),
    pinnedDate: r.pinned_date || '',
    meaning: r.meaning || '',
    writingExample: r.writing_example || '',
    writingExampleVi: r.writing_example_vi || '',
    speakingExample: r.speaking_example || '',
    speakingExampleVi: r.speaking_example_vi || '',
    status: r.status || 'learning',
    importedAt: Number(r.imported_at || 0),
    missed: Boolean(r.missed),
    seenToday: Boolean(r.seen_today),
  };
}

export async function queryWords(filter: WordFilter = {}): Promise<VocabWord[]> {
  const db = await getDb();
  const clauses: string[] = [];
  const params: any[] = [];

  if (filter.search?.trim()) {
    const q = `%${filter.search.trim().toLowerCase()}%`;
    clauses.push('(LOWER(word) LIKE ? OR LOWER(meaning) LIKE ? OR LOWER(topic) LIKE ? OR LOWER(source) LIKE ?)');
    params.push(q, q, q, q);
  }
  if (filter.topic && filter.topic !== 'Tất cả') {
    clauses.push('topic = ?');
    params.push(filter.topic);
  }
  if (filter.source && filter.source !== 'Tất cả nguồn') {
    clauses.push('source = ?');
    params.push(filter.source);
  }
  if (filter.stage && filter.stage > 0) {
    clauses.push('stage = ?');
    params.push(filter.stage);
  }
  if (filter.band && filter.band !== 'Tất cả') {
    clauses.push('band = ?');
    params.push(Number(filter.band));
  }
  if (filter.scheduledDate) {
    clauses.push('scheduled_date = ?');
    params.push(filter.scheduledDate);
  }
  if (filter.onlyMissed) {
    clauses.push('missed = 1');
  }
  if (filter.onlyPinned) {
    clauses.push("pinned_date != '' AND pinned_date IS NOT NULL");
  }

  const where = clauses.length ? `WHERE ${clauses.join(' AND ')}` : '';
  const limit = filter.limit ?? 100;
  const offset = filter.offset ?? 0;

  const rows = await db.getAllAsync(
    `SELECT * FROM words ${where}
     ORDER BY
       CASE WHEN scheduled_date = '' OR scheduled_date IS NULL THEN 1 ELSE 0 END ASC,
       scheduled_date ASC,
       day_index ASC,
       imported_at DESC,
       word ASC
     LIMIT ? OFFSET ?`,
    [...params, limit, offset]
  );
  return rows.map(rowToWord);
}

/**
 * Returns the exact daily deck for a specific date (`YYYY-MM-DD`).
 * Never displaced by pinned repeat words!
 */
export async function getWordsForDate(dateKey: string, fallbackLimit = 12): Promise<VocabWord[]> {
  const scheduled = await queryWords({ scheduledDate: dateKey, limit: 50, offset: 0 });
  if (scheduled.length > 0) return scheduled;

  // Fallback for days without an explicit schedule yet (shows unscheduled/core backlog)
  const db = await getDb();
  const rows = await db.getAllAsync(
    `SELECT * FROM words
     WHERE (scheduled_date = '' OR scheduled_date IS NULL)
     ORDER BY stage ASC, word ASC
     LIMIT ?`,
    [fallbackLimit]
  );
  return rows.map(rowToWord);
}

export async function getPinnedWordsForDate(dateKey: string): Promise<VocabWord[]> {
  const db = await getDb();
  const rows = await db.getAllAsync(
    `SELECT * FROM words WHERE pinned_date = ? ORDER BY imported_at DESC, word ASC;`,
    [dateKey]
  );
  return rows.map(rowToWord);
}

export async function clearExpiredPins(todayKey: string) {
  const db = await getDb();
  await db.runAsync(
    "UPDATE words SET pinned_date = '' WHERE pinned_date != '' AND pinned_date < ?;",
    [todayKey]
  );
}

export async function setWordSwipeDecision(
  id: string,
  decision: 'remember' | 'repeat_tomorrow',
  tomorrowKey: string
) {
  const db = await getDb();
  if (decision === 'remember') {
    await db.runAsync(
      "UPDATE words SET status = 'mastered', missed = 0, seen_today = 1, pinned_date = '' WHERE id = ?;",
      [id]
    );
  } else {
    await db.runAsync(
      "UPDATE words SET status = 'review', missed = 1, seen_today = 1, pinned_date = ? WHERE id = ?;",
      [tomorrowKey, id]
    );
  }
}

export async function getWordById(id: string): Promise<VocabWord | null> {
  const db = await getDb();
  const row = await db.getFirstAsync('SELECT * FROM words WHERE id = ?;', [id]);
  return row ? rowToWord(row) : null;
}

export async function getStats(todayKey: string = getLocalDateKey()) {
  const db = await getDb();
  const row = await db.getFirstAsync<{
    total: number;
    mastered: number;
    todayCount: number;
    pinnedToday: number;
    missed: number;
  }>(
    `SELECT
      COUNT(*) as total,
      SUM(CASE WHEN status = 'mastered' THEN 1 ELSE 0 END) as mastered,
      SUM(CASE WHEN scheduled_date = ? THEN 1 ELSE 0 END) as todayCount,
      SUM(CASE WHEN pinned_date = ? THEN 1 ELSE 0 END) as pinnedToday,
      SUM(CASE WHEN missed = 1 THEN 1 ELSE 0 END) as missed
     FROM words;`,
    [todayKey, todayKey]
  );
  return {
    total: row?.total ?? 0,
    mastered: row?.mastered ?? 0,
    todayCount: row?.todayCount ?? 0,
    pinnedToday: row?.pinnedToday ?? 0,
    missed: row?.missed ?? 0,
  };
}

export async function getDistinctFilters() {
  const db = await getDb();
  const topics = await db.getAllAsync<{ topic: string }>('SELECT DISTINCT topic FROM words ORDER BY topic ASC;');
  const sources = await db.getAllAsync<{ source: string }>('SELECT DISTINCT source FROM words ORDER BY source ASC;');
  return {
    topics: ['Tất cả', ...topics.map(t => t.topic)],
    sources: ['Tất cả nguồn', ...sources.map(s => s.source)],
  };
}

export async function updateWordProgress(
  id: string,
  patch: Partial<Pick<VocabWord, 'status' | 'missed' | 'seenToday' | 'scheduledDate' | 'pinnedDate'>>
) {
  const db = await getDb();
  const fields: string[] = [];
  const params: any[] = [];
  if (patch.status !== undefined) { fields.push('status = ?'); params.push(patch.status); }
  if (patch.missed !== undefined) { fields.push('missed = ?'); params.push(patch.missed ? 1 : 0); }
  if (patch.seenToday !== undefined) { fields.push('seen_today = ?'); params.push(patch.seenToday ? 1 : 0); }
  if (patch.scheduledDate !== undefined) { fields.push('scheduled_date = ?'); params.push(patch.scheduledDate); }
  if (patch.pinnedDate !== undefined) { fields.push('pinned_date = ?'); params.push(patch.pinnedDate); }
  if (!fields.length) return;
  params.push(id);
  await db.runAsync(`UPDATE words SET ${fields.join(', ')} WHERE id = ?`, params);
}

/**
 * Non-destructive upsert for uploaded note packs (.json / .txt / .md).
 * Supports explicit `scheduledDate` ("YYYY-MM-DD") or relative `dayIndex` (1, 2, 3...)
 * anchored to `startDate` (defaults to today).
 */
export async function upsertWordPack(
  items: any[],
  defaultSource = 'File note tải lên',
  startDate = getLocalDateKey()
): Promise<{ added: number; enriched: number; days: number }> {
  const db = await getDb();
  let added = 0;
  let enriched = 0;
  const now = Date.now();
  const seenDays = new Set<string>();

  await db.withTransactionAsync(async () => {
    for (let i = 0; i < items.length; i++) {
      const it = items[i];
      if (!it || !it.word || !it.meaning) continue;
      const wordClean = String(it.word).trim();
      const dayIdx = Number(it.dayIndex || Math.floor(i / 8) + 1);
      const schedDate = it.scheduledDate
        ? String(it.scheduledDate).trim()
        : addDaysToDateKey(startDate, Math.max(0, dayIdx - 1));
      if (schedDate) seenDays.add(schedDate);

      const existing = await db.getFirstAsync<any>(
        'SELECT * FROM words WHERE LOWER(word) = LOWER(?);',
        [wordClean]
      );

      if (existing) {
        await db.runAsync(
          `UPDATE words SET
            ipa = COALESCE(NULLIF(ipa, ''), ?),
            writing_example = COALESCE(NULLIF(writing_example, ''), ?),
            writing_example_vi = COALESCE(NULLIF(writing_example_vi, ''), ?),
            speaking_example = COALESCE(NULLIF(speaking_example, ''), ?),
            speaking_example_vi = COALESCE(NULLIF(speaking_example_vi, ''), ?),
            scheduled_date = ?,
            day_index = ?,
            source = ?
           WHERE id = ?`,
          [
            it.ipa || '',
            it.writingExample || '',
            it.writingExampleVi || '',
            it.speakingExample || '',
            it.speakingExampleVi || '',
            schedDate,
            dayIdx,
            it.source || defaultSource,
            existing.id,
          ]
        );
        enriched++;
      } else {
        const id = `u_${now}_${i}`;
        await db.runAsync(
          `INSERT OR IGNORE INTO words
            (id, word, ipa, pos, band, stage, topic, source, scheduled_date, day_index, pinned_date,
             meaning, writing_example, writing_example_vi, speaking_example, speaking_example_vi,
             status, imported_at, missed, seen_today)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, '', ?, ?, ?, ?, ?, 'learning', ?, 0, 0)`,
          [
            id,
            wordClean,
            it.ipa || '',
            it.pos || 'word',
            Number(it.band || 7.0),
            Number(it.stage || 2),
            it.topic || 'Tùy chỉnh',
            it.source || defaultSource,
            schedDate,
            dayIdx,
            it.meaning,
            it.writingExample || '',
            it.writingExampleVi || '',
            it.speakingExample || '',
            it.speakingExampleVi || '',
            now - i,
          ]
        );
        added++;
      }
    }
  });

  return { added, enriched, days: seenDays.size };
}

export async function loadSettings(): Promise<AppSettings> {
  const db = await getDb();
  const rows = await db.getAllAsync<{ key: string; value: string }>('SELECT key, value FROM settings;');
  const map: Record<string, any> = {};
  for (const r of rows) {
    try { map[r.key] = JSON.parse(r.value); } catch { map[r.key] = r.value; }
  }
  const { app: legacy, ...current } = map;
  return { ...DEFAULT_SETTINGS, ...(legacy || {}), ...current };
}

export async function saveSettings(settings: AppSettings) {
  const db = await getDb();
  await db.withTransactionAsync(async () => {
    for (const [k, v] of Object.entries(settings)) {
      await db.runAsync('INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)', [k, JSON.stringify(v)]);
    }
  });
}

export async function loadActiveRoadmapPack(): Promise<RoadmapQuizPack | null> {
  const db = await getDb();
  const row = await db.getFirstAsync<{ json_payload: string }>(
    "SELECT json_payload FROM roadmap_packs WHERE id = 'active';"
  );
  if (!row) return null;
  try { return JSON.parse(row.json_payload); } catch { return null; }
}

export async function saveActiveRoadmapPack(pack: RoadmapQuizPack) {
  const db = await getDb();
  await db.runAsync(
    'INSERT OR REPLACE INTO roadmap_packs (id, json_payload, updated_at) VALUES (?, ?, ?)',
    ['active', JSON.stringify(pack), Date.now()]
  );
}

export async function exportFullBackup() {
  const db = await getDb();
  const allRows = await db.getAllAsync('SELECT * FROM words ORDER BY scheduled_date ASC, imported_at DESC;');
  const settings = await loadSettings();
  const pack = await loadActiveRoadmapPack();
  return {
    schemaVersion: SCHEMA_VERSION,
    appVersion: '7.0.0',
    exportedAt: new Date().toISOString(),
    settings,
    activeRoadmapPack: pack,
    words: allRows.map(rowToWord),
  };
}

export async function restoreFullBackup(payload: any): Promise<number> {
  if (payload?.settings) {
    await saveSettings({ ...DEFAULT_SETTINGS, ...payload.settings });
  }
  if (payload?.activeRoadmapPack) {
    await saveActiveRoadmapPack(payload.activeRoadmapPack);
  }
  const words = Array.isArray(payload?.words) ? payload.words : [];
  if (words.length) {
    const res = await upsertWordPack(words, 'Khôi phục sao lưu');
    return res.added + res.enriched;
  }
  return 0;
}

/**
 * Updates Duolingo-style consecutive day streak & 7-day history.
 * Automatically called when the user studies/swipes/marks a word.
 */
export async function recordDailyStudy(todayKey: string = getLocalDateKey()): Promise<AppSettings> {
  const s = await loadSettings();
  if (s.lastStudyDate === todayKey) return s;

  const yesterdayKey = addDaysToDateKey(todayKey, -1);
  const nextStreak = s.lastStudyDate === yesterdayKey ? Math.max(1, (s.streak || 0) + 1) : 1;
  const nextLongest = Math.max(s.longestStreak || 0, nextStreak);
  const historySet = new Set(Array.isArray(s.streakHistory) ? s.streakHistory : []);
  historySet.add(todayKey);
  const sortedHistory = Array.from(historySet).sort().slice(-30);

  const updated: AppSettings = {
    ...s,
    streak: nextStreak,
    longestStreak: nextLongest,
    lastStudyDate: todayKey,
    streakHistory: sortedHistory,
  };
  await saveSettings(updated);
  return updated;
}

import * as SQLite from 'expo-sqlite';
import { AppSettings, PriorityLevel, RoadmapQuizPack, VocabWord, WordFilter } from '../types';
import masterPack from '../../assets/data/ielts_master_pack_120_words.json';
import sampleRoadmap from '../../assets/data/sample_roadmap_pack.json';

export const DB_NAME = 'ielts_pulse_unlimited.db';
export const SCHEMA_VERSION = 6;

export const DEFAULT_SETTINGS: AppSettings = {
  startHour: 7,
  endHour: 24,
  quizStartHour: 23,
  autoNotify: true,
  autoIncludeSpeaking: true,
  themeId: 'mint',
  darkMode: false,
  streak: 1,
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
 * SQLite supports unlimited vocabulary rows (hundreds of thousands of entries on disk).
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
      priority INTEGER DEFAULT 2,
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
    CREATE INDEX IF NOT EXISTS idx_words_priority ON words(priority DESC, imported_at DESC, stage ASC);
    CREATE INDEX IF NOT EXISTS idx_words_topic ON words(topic);
    CREATE INDEX IF NOT EXISTS idx_words_source ON words(source);
    CREATE INDEX IF NOT EXISTS idx_words_stage ON words(stage);
    CREATE INDEX IF NOT EXISTS idx_words_band ON words(band);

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

  const verRow = await db.getFirstAsync<{ user_version: number }>('PRAGMA user_version;');
  const currentVersion = verRow?.user_version ?? 0;

  // Seed core 120 words on first install ONLY (INSERT OR IGNORE never overwrites user edits!)
  const countRow = await db.getFirstAsync<{ cnt: number }>('SELECT COUNT(*) as cnt FROM words;');
  if ((countRow?.cnt ?? 0) === 0) {
    await db.withTransactionAsync(async () => {
      for (const w of masterPack.words as VocabWord[]) {
        await db.runAsync(
          `INSERT OR IGNORE INTO words
            (id, word, ipa, pos, band, stage, topic, source, priority, meaning,
             writing_example, writing_example_vi, speaking_example, speaking_example_vi,
             status, imported_at, missed, seen_today)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            w.id, w.word, w.ipa || '', w.pos || 'word', w.band || 7.0, w.stage || 2,
            w.topic || 'Society', w.source || 'Kho chuẩn 120 từ',
            w.priority ?? (w.status === 'review' ? 5 : w.status === 'mastered' ? 1 : 2),
            w.meaning, w.writingExample || '', w.writingExampleVi || '',
            w.speakingExample || '', w.speakingExampleVi || '',
            w.status || 'learning', w.importedAt || 0, w.missed ? 1 : 0, w.seenToday ? 1 : 0,
          ]
        );
      }
    });
  }

  // Seed sample challenging roadmap pack if empty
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
    ipa: r.ipa,
    pos: r.pos,
    band: Number(r.band),
    stage: Number(r.stage),
    topic: r.topic,
    source: r.source,
    priority: Math.max(1, Math.min(5, Number(r.priority || 2))) as PriorityLevel,
    meaning: r.meaning,
    writingExample: r.writing_example,
    writingExampleVi: r.writing_example_vi,
    speakingExample: r.speaking_example,
    speakingExampleVi: r.speaking_example_vi,
    status: r.status,
    importedAt: Number(r.imported_at || 0),
    missed: Boolean(r.missed),
    seenToday: Boolean(r.seen_today),
  };
}

/**
 * Paginated query — handles unlimited vocabulary banks smoothly in FlatList.
 */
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
  if (filter.onlyMissed) {
    clauses.push('missed = 1');
  }

  const where = clauses.length ? `WHERE ${clauses.join(' AND ')}` : '';
  const limit = filter.limit ?? 100;
  const offset = filter.offset ?? 0;

  const rows = await db.getAllAsync(
    `SELECT * FROM words ${where}
     ORDER BY priority DESC, imported_at DESC, stage ASC, word ASC
     LIMIT ? OFFSET ?`,
    [...params, limit, offset]
  );
  return rows.map(rowToWord);
}

export async function getPrioritizedQueue(count: number): Promise<VocabWord[]> {
  return queryWords({ limit: count, offset: 0 });
}

export async function getStats() {
  const db = await getDb();
  const row = await db.getFirstAsync<{
    total: number;
    mastered: number;
    review: number;
    missed: number;
    seen: number;
  }>(`
    SELECT
      COUNT(*) as total,
      SUM(CASE WHEN status = 'mastered' THEN 1 ELSE 0 END) as mastered,
      SUM(CASE WHEN status = 'review' OR priority = 5 THEN 1 ELSE 0 END) as review,
      SUM(CASE WHEN missed = 1 THEN 1 ELSE 0 END) as missed,
      SUM(CASE WHEN seen_today = 1 THEN 1 ELSE 0 END) as seen
    FROM words;
  `);
  return {
    total: row?.total ?? 0,
    mastered: row?.mastered ?? 0,
    review: row?.review ?? 0,
    missed: row?.missed ?? 0,
    seen: row?.seen ?? 0,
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
  patch: Partial<Pick<VocabWord, 'status' | 'priority' | 'missed' | 'seenToday'>>
) {
  const db = await getDb();
  const fields: string[] = [];
  const params: any[] = [];
  if (patch.status !== undefined) { fields.push('status = ?'); params.push(patch.status); }
  if (patch.priority !== undefined) { fields.push('priority = ?'); params.push(patch.priority); }
  if (patch.missed !== undefined) { fields.push('missed = ?'); params.push(patch.missed ? 1 : 0); }
  if (patch.seenToday !== undefined) { fields.push('seen_today = ?'); params.push(patch.seenToday ? 1 : 0); }
  if (!fields.length) return;
  await db.runAsync(`UPDATE words SET ${fields.join(', ')} WHERE id = ?`, [...params, id]);
}

export async function promoteMissedWordsToP5(): Promise<number> {
  const db = await getDb();
  const res = await db.runAsync(
    `UPDATE words SET priority = 5, status = 'review', missed = 0, imported_at = ? WHERE missed = 1`,
    [Date.now()]
  );
  return res.changes ?? 0;
}

/**
 * Safely merges an update pack or JSON array into SQLite WITHOUT overwriting user SRS progress.
 */
export async function upsertWordPack(
  items: Partial<VocabWord>[],
  defaultSource = 'Tự nhập JSON'
): Promise<{ added: number; enriched: number }> {
  const db = await getDb();
  const now = Date.now();
  let added = 0;
  let enriched = 0;

  await db.withTransactionAsync(async () => {
    for (let i = 0; i < items.length; i++) {
      const item = items[i];
      if (!item?.word || !item?.meaning) continue;
      const cleanWord = String(item.word).trim();
      const existing = await db.getFirstAsync<any>(
        'SELECT * FROM words WHERE LOWER(word) = LOWER(?) LIMIT 1',
        [cleanWord]
      );
      if (!existing) {
        await db.runAsync(
          `INSERT INTO words
            (id, word, ipa, pos, band, stage, topic, source, priority, meaning,
             writing_example, writing_example_vi, speaking_example, speaking_example_vi,
             status, imported_at, missed, seen_today)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, 0)`,
          [
            item.id || `imp_${now}_${i}`,
            cleanWord,
            item.ipa || '/.../',
            item.pos || 'word',
            Number(item.band) || 7.5,
            Number(item.stage) || (Number(item.band) >= 8 ? 4 : Number(item.band) >= 7.5 ? 3 : Number(item.band) >= 6.5 ? 2 : 1),
            item.topic || 'Tùy chỉnh',
            item.source || defaultSource,
            Math.max(1, Math.min(5, Number(item.priority) || 4)),
            String(item.meaning).trim(),
            item.writingExample || `Using "${cleanWord}" effectively strengthens IELTS Writing clarity.`,
            item.writingExampleVi || '',
            item.speakingExample || '',
            item.speakingExampleVi || '',
            item.status || 'learning',
            now + i,
          ]
        );
        added++;
      } else {
        // Enrich missing translations/examples without wiping user progress!
        const wVi = existing.writing_example_vi || item.writingExampleVi || '';
        const sEx = existing.speaking_example || item.speakingExample || '';
        const sVi = existing.speaking_example_vi || item.speakingExampleVi || '';
        if (wVi !== existing.writing_example_vi || sEx !== existing.speaking_example || sVi !== existing.speaking_example_vi) {
          await db.runAsync(
            'UPDATE words SET writing_example_vi = ?, speaking_example = ?, speaking_example_vi = ? WHERE id = ?',
            [wVi, sEx, sVi, existing.id]
          );
          enriched++;
        }
      }
    }
  });
  return { added, enriched };
}

export async function loadSettings(): Promise<AppSettings> {
  const db = await getDb();
  const row = await db.getFirstAsync<{ value: string }>('SELECT value FROM settings WHERE key = ?', ['app']);
  if (!row) return DEFAULT_SETTINGS;
  try {
    return { ...DEFAULT_SETTINGS, ...JSON.parse(row.value) };
  } catch {
    return DEFAULT_SETTINGS;
  }
}

export async function saveSettings(s: AppSettings) {
  const db = await getDb();
  await db.runAsync('INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)', ['app', JSON.stringify(s)]);
}

export async function loadActiveRoadmapPack(): Promise<RoadmapQuizPack> {
  const db = await getDb();
  const row = await db.getFirstAsync<{ json_payload: string }>('SELECT json_payload FROM roadmap_packs WHERE id = ?', ['active']);
  if (!row) return sampleRoadmap as RoadmapQuizPack;
  try {
    return JSON.parse(row.json_payload);
  } catch {
    return sampleRoadmap as RoadmapQuizPack;
  }
}

export async function saveActiveRoadmapPack(pack: RoadmapQuizPack) {
  const db = await getDb();
  await db.runAsync(
    'INSERT OR REPLACE INTO roadmap_packs (id, json_payload, updated_at) VALUES (?, ?, ?)',
    ['active', JSON.stringify(pack), Date.now()]
  );
  if (pack.words?.length) {
    await upsertWordPack(pack.words, pack.source || pack.packName || 'Roadmap JSON');
  }
}

export async function exportFullBackup() {
  const db = await getDb();
  const allRows = await db.getAllAsync('SELECT * FROM words ORDER BY imported_at DESC;');
  const settings = await loadSettings();
  const pack = await loadActiveRoadmapPack();
  return {
    schemaVersion: SCHEMA_VERSION,
    appVersion: '6.0.0',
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
  if (payload?.activeRoadmapPack?.quizzes) {
    await saveActiveRoadmapPack(payload.activeRoadmapPack);
  }
  if (Array.isArray(payload?.words)) {
    const res = await upsertWordPack(payload.words, 'Bản sao lưu');
    return res.added + res.enriched;
  }
  return 0;
}

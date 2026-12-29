import { exportFullBackup, restoreFullBackup } from '../db/database';
import { AppSettings } from '../types';

/**
 * Optional PC <-> Phone cloud sync via Supabase REST or any JSON endpoint.
 * User enters URL + anon key inside Settings -> works seamlessly alongside offline SQLite!
 */
export async function pushSyncSnapshot(settings: AppSettings): Promise<string> {
  if (!settings.syncUrl?.trim()) throw new Error('Chưa nhập Sync URL trong Cài đặt');
  const snapshot = await exportFullBackup();
  const res = await fetch(settings.syncUrl.trim(), {
    method: 'PUT',
    headers: {
      'Content-Type': 'application/json',
      ...(settings.syncKey ? { Authorization: `Bearer ${settings.syncKey}`, apikey: settings.syncKey } : {}),
    },
    body: JSON.stringify(snapshot),
  });
  if (!res.ok) throw new Error(`Đồng bộ lên thất bại (HTTP ${res.status})`);
  return `Đã đẩy ${snapshot.words.length} từ lên cloud!`;
}

export async function pullSyncSnapshot(settings: AppSettings): Promise<string> {
  if (!settings.syncUrl?.trim()) throw new Error('Chưa nhập Sync URL trong Cài đặt');
  const res = await fetch(settings.syncUrl.trim(), {
    method: 'GET',
    headers: {
      ...(settings.syncKey ? { Authorization: `Bearer ${settings.syncKey}`, apikey: settings.syncKey } : {}),
    },
  });
  if (!res.ok) throw new Error(`Kéo dữ liệu thất bại (HTTP ${res.status})`);
  const data = await res.json();
  const changed = await restoreFullBackup(data);
  return `Đã đồng bộ xuống (+${changed} mục cập nhật, giữ nguyên tiến độ cũ)!`;
}

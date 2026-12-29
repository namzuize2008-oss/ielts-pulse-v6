/**
 * Parses uploaded .json, .txt, or .md note files cleanly.
 * Automatically strips UTF-8 BOM, markdown ```json fences, trailing commas,
 * and wraps bare comma-separated objects (`{...},{...}`) into a JSON array.
 */
export function parseNoteJson(rawText: string): any {
  let text = (rawText || '').replace(/^\uFEFF/, '').trim();
  if (!text) {
    throw new Error('File trống, không có dữ liệu JSON.');
  }

  // Strip ```json ... ``` markdown fences if pasted/saved from an AI note
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fenced && fenced[1]) {
    text = fenced[1].trim();
  }

  // Fast path: already valid JSON
  try {
    return JSON.parse(text);
  } catch {
    // Fall through to gentle repair
  }

  // Remove trailing commas before } or ] and at EOF
  let cleaned = text.replace(/,\s*([}\]])/g, '$1').replace(/,\s*$/, '').trim();

  // If user saved a sequence of objects without outer [ ], wrap them
  if (cleaned.startsWith('{') && /\}\s*,\s*\{/.test(cleaned) && !cleaned.endsWith(']')) {
    cleaned = `[${cleaned}]`;
  }

  try {
    return JSON.parse(cleaned);
  } catch (e: any) {
    throw new Error(`Không đọc được cấu trúc JSON trong file note (${e?.message || 'lỗi cú pháp'}).`);
  }
}

export function getLocalDateKey(d: Date = new Date()): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function addDaysToDateKey(dateKey: string, deltaDays: number): string {
  const parts = dateKey.split('-').map(Number);
  const dt =
    parts.length === 3 && !parts.some(Number.isNaN)
      ? new Date(parts[0], parts[1] - 1, parts[2])
      : new Date();
  dt.setDate(dt.getDate() + deltaDays);
  return getLocalDateKey(dt);
}

export function formatShortDate(dateKey: string): string {
  const today = getLocalDateKey();
  const tomorrow = addDaysToDateKey(today, 1);
  if (dateKey === today) return 'Hôm nay';
  if (dateKey === tomorrow) return 'Ngày mai';
  const parts = dateKey.split('-');
  if (parts.length === 3) return `${parts[2]}/${parts[1]}`;
  return dateKey;
}

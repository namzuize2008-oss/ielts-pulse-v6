# IELTS Pulse v5.0 (React Native / Expo)

Ứng dụng học từ vựng IELTS theo giờ (07:00–24:00) giao diện sổ tay pastel, lưu trữ **SQLite vô hạn**, hỗ trợ cập nhật không mất dữ liệu cũ, thông báo đẩy có sẵn ví dụ tiếng Anh + nghĩa tiếng Việt, ưu tiên 5 bậc (`P5 → P1`), theo dõi từ bỏ lỡ và đồng bộ PC ↔ Điện thoại.

## 1. Chạy thử ngay trên điện thoại (Android / iPhone)
```bash
npm install
npx expo start
```
Tải ứng dụng **Expo Go** trên điện thoại rồi quét mã QR hiện trên màn hình máy tính.

## 2. Đóng gói file cài đặt `.apk` / `.ipa` (không mất dữ liệu khi cập nhật)
```bash
npm install -g eas-cli
eas login
eas build -p android --profile preview
```
**Quan trọng để cập nhật không mất dữ liệu cũ:** Luôn giữ nguyên:
- `android.package`: `"com.ieltspulse.notebook"`
- `ios.bundleIdentifier`: `"com.ieltspulse.notebook"`
- Cùng tài khoản EAS / keystore ký ứng dụng.
Khi nâng cấp phiên bản mới, chỉ tăng `version`, `versionCode`, `buildNumber` trong `app.json` — SQLite và `migrateDatabase()` (`PRAGMA user_version`) sẽ giữ nguyên **100% từ vựng & lịch sử học cũ**.

## 3. Giới hạn lưu trữ
Dùng **SQLite (`expo-sqlite`)** trực tiếp trên bộ nhớ máy (không giới hạn 5 MB như web), hỗ trợ hàng chục đến hàng trăm nghìn từ vựng mượt mà nhờ phân trang `LIMIT/OFFSET` + `FlatList` + chỉ mục (index).

## 4. Kết hợp 2 workflow Gemini
- **Trích xuất từ vựng:** `ielts-vocab-extractor` → dán vào tab **Nhập từ** (hoặc chọn file `.json`).
- **Tạo lộ trình & đề kiểm tra khó:** `ielts-quiz-roadmap-builder` → dán vào tab **Kiểm tra → Nạp đề JSON**.

## 5. Đồng bộ thời gian thật PC ↔ Điện thoại (tùy chọn)
Trong tab **Cài đặt → Đồng bộ PC ↔ Điện thoại**, nhập Sync URL (Supabase REST / endpoint JSON cá nhân) và API Key để **Đẩy lên Cloud** từ máy tính và **Kéo về máy** trên điện thoại.

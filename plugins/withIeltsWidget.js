const { withAndroidManifest, withDangerousMod, withMainApplication } = require('expo/config-plugins');
const fs = require('fs');
const path = require('path');

const PACKAGE_NAME = 'com.ieltspulse.notebook';
const PACKAGE_DIR = path.join('android', 'app', 'src', 'main', 'java', 'com', 'ieltspulse', 'notebook');

const WIDGET_INFO_XML = `<?xml version="1.0" encoding="utf-8"?>
<appwidget-provider xmlns:android="http://schemas.android.com/apk/res/android"
    android:minWidth="250dp"
    android:minHeight="160dp"
    android:targetCellWidth="4"
    android:targetCellHeight="3"
    android:minResizeWidth="220dp"
    android:minResizeHeight="120dp"
    android:updatePeriodMillis="1800000"
    android:initialLayout="@layout/ielts_flashcard_widget"
    android:resizeMode="horizontal|vertical"
    android:widgetCategory="home_screen"
    android:description="@string/app_name" />
`;

const WIDGET_LAYOUT_XML = `<?xml version="1.0" encoding="utf-8"?>
<FrameLayout xmlns:android="http://schemas.android.com/apk/res/android"
    android:id="@+id/widget_root"
    android:layout_width="match_parent"
    android:layout_height="match_parent"
    android:padding="4dp">

    <ImageView
        android:id="@+id/widget_bg_image"
        android:layout_width="match_parent"
        android:layout_height="match_parent"
        android:scaleType="fitXY"
        android:contentDescription="IELTS Pulse Card" />

    <LinearLayout
        android:layout_width="match_parent"
        android:layout_height="match_parent"
        android:orientation="vertical"
        android:paddingLeft="14dp"
        android:paddingRight="14dp"
        android:paddingTop="18dp"
        android:paddingBottom="12dp">

        <!-- Top bar: Day switcher + hour/count badges -->
        <LinearLayout
            android:layout_width="match_parent"
            android:layout_height="wrap_content"
            android:orientation="horizontal"
            android:gravity="center_vertical">

            <TextView
                android:id="@+id/widget_btn_prev_day"
                android:layout_width="28dp"
                android:layout_height="26dp"
                android:gravity="center"
                android:text="◀"
                android:textSize="12sp"
                android:textStyle="bold" />

            <TextView
                android:id="@+id/widget_date_label"
                android:layout_width="wrap_content"
                android:layout_height="wrap_content"
                android:paddingLeft="4dp"
                android:paddingRight="4dp"
                android:text="Hôm nay"
                android:textSize="12sp"
                android:textStyle="bold" />

            <TextView
                android:id="@+id/widget_btn_next_day"
                android:layout_width="28dp"
                android:layout_height="26dp"
                android:gravity="center"
                android:text="▶"
                android:textSize="12sp"
                android:textStyle="bold" />

            <TextView
                android:layout_width="0dp"
                android:layout_height="wrap_content"
                android:layout_weight="1" />

            <TextView
                android:id="@+id/widget_badge_meta"
                android:layout_width="wrap_content"
                android:layout_height="wrap_content"
                android:text="07:00 · 1/1"
                android:textSize="11sp"
                android:textStyle="bold" />
        </LinearLayout>

        <!-- Center tap-to-flip flashcard content -->
        <LinearLayout
            android:id="@+id/widget_card_tap_area"
            android:layout_width="match_parent"
            android:layout_height="0dp"
            android:layout_weight="1"
            android:orientation="vertical"
            android:gravity="center"
            android:paddingTop="6dp"
            android:paddingBottom="6dp">

            <TextView
                android:id="@+id/widget_card_kicker"
                android:layout_width="match_parent"
                android:layout_height="wrap_content"
                android:gravity="center"
                android:text="MẶT 1/3 · CHẠM ĐỂ XEM PHIÊN ÂM &amp; NGHĨA"
                android:textSize="10sp"
                android:textStyle="bold"
                android:maxLines="1"
                android:ellipsize="end" />

            <TextView
                android:id="@+id/widget_card_title"
                android:layout_width="match_parent"
                android:layout_height="wrap_content"
                android:gravity="center"
                android:paddingTop="4dp"
                android:text="IELTS Pulse"
                android:textSize="22sp"
                android:textStyle="bold"
                android:maxLines="2"
                android:ellipsize="end" />

            <TextView
                android:id="@+id/widget_card_body"
                android:layout_width="match_parent"
                android:layout_height="wrap_content"
                android:gravity="center"
                android:paddingTop="4dp"
                android:text="Mở app để nạp bộ từ vựng hôm nay"
                android:textSize="13sp"
                android:lineSpacingMultiplier="1.15"
                android:maxLines="5"
                android:ellipsize="end" />
        </LinearLayout>

        <!-- Bottom bar: Prev word / Flip pill / Next word -->
        <LinearLayout
            android:layout_width="match_parent"
            android:layout_height="wrap_content"
            android:orientation="horizontal"
            android:gravity="center_vertical">

            <TextView
                android:id="@+id/widget_btn_prev_word"
                android:layout_width="wrap_content"
                android:layout_height="30dp"
                android:paddingLeft="10dp"
                android:paddingRight="10dp"
                android:gravity="center"
                android:text="‹ Mới hơn"
                android:textSize="11sp"
                android:textStyle="bold" />

            <TextView
                android:id="@+id/widget_btn_flip"
                android:layout_width="0dp"
                android:layout_height="30dp"
                android:layout_weight="1"
                android:gravity="center"
                android:text="Lật thẻ (1/3)"
                android:textSize="11sp"
                android:textStyle="bold" />

            <TextView
                android:id="@+id/widget_btn_next_word"
                android:layout_width="wrap_content"
                android:layout_height="30dp"
                android:paddingLeft="10dp"
                android:paddingRight="10dp"
                android:gravity="center"
                android:text="Cũ hơn ›"
                android:textSize="11sp"
                android:textStyle="bold" />
        </LinearLayout>
    </LinearLayout>
</FrameLayout>
`;

const WIDGET_PROVIDER_KT = `package ${PACKAGE_NAME}

import android.app.PendingIntent
import android.appwidget.AppWidgetManager
import android.appwidget.AppWidgetProvider
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Paint
import android.graphics.RectF
import android.widget.RemoteViews
import org.json.JSONArray
import org.json.JSONObject
import java.text.SimpleDateFormat
import java.util.Calendar
import java.util.Date
import java.util.Locale

class IeltsFlashcardWidgetProvider : AppWidgetProvider() {

    override fun onUpdate(context: Context, manager: AppWidgetManager, widgetIds: IntArray) {
        widgetIds.forEach { id -> updateWidget(context, manager, id) }
    }

    override fun onReceive(context: Context, intent: Intent) {
        super.onReceive(context, intent)
        val action = intent.action ?: return
        val prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
        val manager = AppWidgetManager.getInstance(context)
        val todayKey = todayDateKey()

        val allDays = getSortedDayKeys(prefs, todayKey)
        var currentDay = prefs.getString(KEY_SELECTED_DAY, todayKey) ?: todayKey
        if (!allDays.contains(currentDay)) currentDay = todayKey

        var wordIndex = prefs.getInt(KEY_WORD_INDEX, 0)
        var flipStep = prefs.getInt(KEY_FLIP_STEP, 0)

        when (action) {
            ACTION_FLIP -> {
                flipStep = (flipStep + 1) % 3
                prefs.edit().putInt(KEY_FLIP_STEP, flipStep).apply()
                updateAll(context, manager)
            }
            ACTION_PREV_WORD -> {
                val list = getAccumulatedWordsForDay(prefs, currentDay, todayKey)
                if (list.isNotEmpty()) {
                    wordIndex = if (wordIndex - 1 < 0) list.size - 1 else wordIndex - 1
                    flipStep = 0
                    prefs.edit().putInt(KEY_WORD_INDEX, wordIndex).putInt(KEY_FLIP_STEP, flipStep).apply()
                }
                updateAll(context, manager)
            }
            ACTION_NEXT_WORD -> {
                val list = getAccumulatedWordsForDay(prefs, currentDay, todayKey)
                if (list.isNotEmpty()) {
                    wordIndex = (wordIndex + 1) % list.size
                    flipStep = 0
                    prefs.edit().putInt(KEY_WORD_INDEX, wordIndex).putInt(KEY_FLIP_STEP, flipStep).apply()
                }
                updateAll(context, manager)
            }
            ACTION_PREV_DAY -> {
                val idx = allDays.indexOf(currentDay)
                if (idx > 0) {
                    prefs.edit()
                        .putString(KEY_SELECTED_DAY, allDays[idx - 1])
                        .putInt(KEY_WORD_INDEX, 0)
                        .putInt(KEY_FLIP_STEP, 0)
                        .apply()
                }
                updateAll(context, manager)
            }
            ACTION_NEXT_DAY -> {
                val idx = allDays.indexOf(currentDay)
                if (idx in 0 until allDays.size - 1) {
                    prefs.edit()
                        .putString(KEY_SELECTED_DAY, allDays[idx + 1])
                        .putInt(KEY_WORD_INDEX, 0)
                        .putInt(KEY_FLIP_STEP, 0)
                        .apply()
                }
                updateAll(context, manager)
            }
            ACTION_REFRESH -> updateAll(context, manager)
        }
    }

    companion object {
        const val PREFS_NAME = "ielts_pulse_widget_prefs"
        const val KEY_PAYLOAD = "widget_payload_json"
        const val KEY_SELECTED_DAY = "selected_day_key"
        const val KEY_WORD_INDEX = "selected_word_index"
        const val KEY_FLIP_STEP = "selected_flip_step"
        const val KEY_LAST_TODAY = "last_seen_today_key"

        const val ACTION_FLIP = "${PACKAGE_NAME}.WIDGET_FLIP"
        const val ACTION_PREV_WORD = "${PACKAGE_NAME}.WIDGET_PREV_WORD"
        const val ACTION_NEXT_WORD = "${PACKAGE_NAME}.WIDGET_NEXT_WORD"
        const val ACTION_PREV_DAY = "${PACKAGE_NAME}.WIDGET_PREV_DAY"
        const val ACTION_NEXT_DAY = "${PACKAGE_NAME}.WIDGET_NEXT_DAY"
        const val ACTION_REFRESH = "${PACKAGE_NAME}.WIDGET_REFRESH"

        fun todayDateKey(): String {
            val fmt = SimpleDateFormat("yyyy-MM-dd", Locale.US)
            return fmt.format(Date())
        }

        private fun formatDateLabel(dateKey: String, todayKey: String): String {
            if (dateKey == todayKey) return "Hôm nay"
            return try {
                val parts = dateKey.split("-")
                "\${parts[2]}/\${parts[1]}"
            } catch (_: Exception) {
                dateKey
            }
        }

        private fun getPayload(prefs: android.content.SharedPreferences): JSONObject {
            val raw = prefs.getString(KEY_PAYLOAD, null) ?: return JSONObject()
            return try {
                JSONObject(raw)
            } catch (_: Exception) {
                JSONObject()
            }
        }

        private fun getSortedDayKeys(prefs: android.content.SharedPreferences, todayKey: String): List<String> {
            val payload = getPayload(prefs)
            val daysObj = payload.optJSONObject("days") ?: return listOf(todayKey)
            val keys = mutableListOf<String>()
            val iter = daysObj.keys()
            while (iter.hasNext()) {
                val k = iter.next()
                if (k <= todayKey) keys.add(k)
            }
            if (!keys.contains(todayKey)) keys.add(todayKey)
            keys.sort()
            return keys
        }

        /**
         * For today: accumulates only words whose scheduled hour <= current hour,
         * sorted newest hour first (e.g. at 08:10 -> [08:00, 07:00]).
         * For past days: returns all words saved for that day (newest hour first).
         */
        private fun getAccumulatedWordsForDay(
            prefs: android.content.SharedPreferences,
            dateKey: String,
            todayKey: String
        ): List<JSONObject> {
            val payload = getPayload(prefs)
            val daysObj = payload.optJSONObject("days") ?: return emptyList()
            val arr: JSONArray = daysObj.optJSONArray(dateKey) ?: return emptyList()
            val currentHour = Calendar.getInstance().get(Calendar.HOUR_OF_DAY)
            val isToday = dateKey == todayKey

            val list = mutableListOf<JSONObject>()
            for (i in 0 until arr.length()) {
                val item = arr.optJSONObject(i) ?: continue
                val h = item.optInt("hour", 7)
                if (!isToday || h <= currentHour) {
                    list.add(item)
                }
            }
            // If it's early morning before 07:00 and nothing has fired yet today, return empty
            // so the UI nicely displays "Bắt đầu tích lũy từ 07:00".
            list.sortByDescending { it.optInt("hour", 0) }
            return list
        }

        private fun parseColorSafe(hex: String?, fallback: String): Int {
            return try {
                Color.parseColor(if (!hex.isNullOrBlank()) hex else fallback)
            } catch (_: Exception) {
                Color.parseColor(fallback)
            }
        }

        private fun renderPastelCardBitmap(
            cardColor: Int,
            accentColor: Int,
            borderColor: Int,
            shadowColor: Int
        ): Bitmap {
            val w = 720
            val h = 440
            val bmp = Bitmap.createBitmap(w, h, Bitmap.Config.ARGB_8888)
            val canvas = Canvas(bmp)

            val radius = 34f
            val stroke = 5f
            val offset = 8f

            // Hard offset shadow matching app StickerCard
            val shadowPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
                color = shadowColor
                style = Paint.Style.FILL
            }
            canvas.drawRoundRect(RectF(offset, offset, w.toFloat(), h.toFloat()), radius, radius, shadowPaint)

            // Main pastel card fill
            val cardRect = RectF(stroke / 2f, stroke / 2f, w - offset - stroke / 2f, h - offset - stroke / 2f)
            val fillPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
                color = cardColor
                style = Paint.Style.FILL
            }
            canvas.drawRoundRect(cardRect, radius, radius, fillPaint)

            // Top pastel accent stripe
            canvas.save()
            val clipPath = android.graphics.Path().apply {
                addRoundRect(cardRect, radius, radius, android.graphics.Path.Direction.CW)
            }
            canvas.clipPath(clipPath)
            val stripePaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
                color = accentColor
                style = Paint.Style.FILL
            }
            canvas.drawRect(0f, 0f, w.toFloat(), 24f, stripePaint)
            canvas.restore()

            // Crisp border
            val borderPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
                color = borderColor
                style = Paint.Style.STROKE
                strokeWidth = stroke
            }
            canvas.drawRoundRect(cardRect, radius, radius, borderPaint)

            return bmp
        }

        private fun makeBroadcast(context: Context, action: String, reqCode: Int): PendingIntent {
            val intent = Intent(context, IeltsFlashcardWidgetProvider::class.java).apply {
                this.action = action
            }
            return PendingIntent.getBroadcast(
                context,
                reqCode,
                intent,
                PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
            )
        }

        fun updateAll(context: Context, manager: AppWidgetManager = AppWidgetManager.getInstance(context)) {
            val ids = manager.getAppWidgetIds(ComponentName(context, IeltsFlashcardWidgetProvider::class.java))
            ids.forEach { updateWidget(context, manager, it) }
        }

        fun updateWidget(context: Context, manager: AppWidgetManager, widgetId: Int) {
            val prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
            val payload = getPayload(prefs)
            val theme = payload.optJSONObject("theme")

            val cardColor = parseColorSafe(theme?.optString("card"), "#fffefb")
            val accentColor = parseColorSafe(theme?.optString("accent"), "#c2e3e1")
            val inkColor = parseColorSafe(theme?.optString("ink"), "#3d434c")
            val mutedColor = parseColorSafe(theme?.optString("inkMuted"), "#69707a")
            val borderColor = parseColorSafe(theme?.optString("border"), "#3d434c")
            val shadowColor = parseColorSafe(theme?.optString("shadow"), "#3d434c")

            val todayKey = todayDateKey()
            // Auto reset view to today whenever a new day begins!
            val lastToday = prefs.getString(KEY_LAST_TODAY, "")
            if (lastToday != todayKey) {
                prefs.edit()
                    .putString(KEY_LAST_TODAY, todayKey)
                    .putString(KEY_SELECTED_DAY, todayKey)
                    .putInt(KEY_WORD_INDEX, 0)
                    .putInt(KEY_FLIP_STEP, 0)
                    .apply()
            }

            val allDays = getSortedDayKeys(prefs, todayKey)
            var selectedDay = prefs.getString(KEY_SELECTED_DAY, todayKey) ?: todayKey
            if (!allDays.contains(selectedDay)) selectedDay = todayKey

            val words = getAccumulatedWordsForDay(prefs, selectedDay, todayKey)
            var wordIdx = prefs.getInt(KEY_WORD_INDEX, 0)
            if (words.isEmpty()) wordIdx = 0 else wordIdx = wordIdx.coerceIn(0, words.size - 1)
            val flipStep = prefs.getInt(KEY_FLIP_STEP, 0).coerceIn(0, 2)

            val views = RemoteViews(context.packageName, R.layout.ielts_flashcard_widget)
            views.setImageViewBitmap(
                R.id.widget_bg_image,
                renderPastelCardBitmap(cardColor, accentColor, borderColor, shadowColor)
            )

            // Apply synced theme text colors
            listOf(
                R.id.widget_date_label,
                R.id.widget_btn_prev_day,
                R.id.widget_btn_next_day,
                R.id.widget_card_title,
                R.id.widget_btn_prev_word,
                R.id.widget_btn_flip,
                R.id.widget_btn_next_word
            ).forEach { id -> views.setTextColor(id, inkColor) }
            views.setTextColor(R.id.widget_card_kicker, mutedColor)
            views.setTextColor(R.id.widget_card_body, inkColor)
            views.setTextColor(R.id.widget_badge_meta, mutedColor)

            views.setTextViewText(R.id.widget_date_label, formatDateLabel(selectedDay, todayKey))

            val dayPos = allDays.indexOf(selectedDay)
            views.setTextColor(R.id.widget_btn_prev_day, if (dayPos > 0) inkColor else mutedColor)
            views.setTextColor(R.id.widget_btn_next_day, if (dayPos < allDays.size - 1) inkColor else mutedColor)

            if (words.isEmpty()) {
                views.setTextViewText(R.id.widget_badge_meta, "0/0")
                views.setTextViewText(R.id.widget_card_kicker, "CHƯA ĐẾN GIỜ NHẮC HÔM NAY")
                views.setTextViewText(R.id.widget_card_title, "IELTS Pulse")
                views.setTextViewText(
                    R.id.widget_card_body,
                    if (selectedDay == todayKey)
                        "Từ vựng sẽ tự tích lũy từ 07:00 đến 24:00 mỗi khi thông báo đến. Bấm ◀ để xem lại ngày cũ!"
                    else
                        "Chưa có dữ liệu từ vựng lưu cho ngày này."
                )
                views.setTextViewText(R.id.widget_btn_flip, "Mở app")
            } else {
                val w = words[wordIdx]
                val hourStr = String.format(Locale.US, "%02d:00", w.optInt("hour", 7))
                val word = w.optString("word", "")
                val ipa = w.optString("ipa", "")
                val pos = w.optString("pos", "")
                val band = w.optString("band", "")
                val topic = w.optString("topic", "")
                val isPinned = w.optBoolean("isPinned", false)
                val meaning = w.optString("meaning", "")
                val exEn = w.optString("writingExample", "")
                val exVi = w.optString("writingExampleVi", "")

                views.setTextViewText(R.id.widget_badge_meta, "$hourStr · \${wordIdx + 1}/\${words.size}")

                when (flipStep) {
                    0 -> {
                        val pinTag = if (isPinned) "📌 GHIM · " else ""
                        views.setTextViewText(R.id.widget_card_kicker, "\${pinTag}MẶT 1/3 · BAND $band · $topic")
                        views.setTextViewText(R.id.widget_card_title, word)
                        views.setTextViewText(R.id.widget_card_body, "Chạm để xem phiên âm & nghĩa tiếng Việt")
                        views.setTextViewText(R.id.widget_btn_flip, "Lật → Phiên âm")
                    }
                    1 -> {
                        views.setTextViewText(R.id.widget_card_kicker, "MẶT 2/3 · PHIÊN ÂM & NGHĨA")
                        views.setTextViewText(R.id.widget_card_title, "$word  $ipa")
                        val posPrefix = if (pos.isNotBlank()) "($pos) " else ""
                        views.setTextViewText(R.id.widget_card_body, "$posPrefix$meaning")
                        views.setTextViewText(R.id.widget_btn_flip, "Lật → Ví dụ")
                    }
                    else -> {
                        views.setTextViewText(R.id.widget_card_kicker, "MẶT 3/3 · VÍ DỤ WRITING")
                        views.setTextViewText(R.id.widget_card_title, word)
                        val exText = buildString {
                            if (exEn.isNotBlank()) append("\\"$exEn\\"")
                            if (exVi.isNotBlank()) {
                                if (isNotEmpty()) append("\\n\\n")
                                append(exVi)
                            }
                            if (isEmpty()) append("Chưa có ví dụ cho từ này.")
                        }
                        views.setTextViewText(R.id.widget_card_body, exText)
                        views.setTextViewText(R.id.widget_btn_flip, "Về mặt 1")
                    }
                }
            }

            // Wire up all tap actions
            views.setOnClickPendingIntent(R.id.widget_card_tap_area, makeBroadcast(context, ACTION_FLIP, 101))
            views.setOnClickPendingIntent(R.id.widget_btn_flip, makeBroadcast(context, ACTION_FLIP, 102))
            views.setOnClickPendingIntent(R.id.widget_btn_prev_word, makeBroadcast(context, ACTION_PREV_WORD, 103))
            views.setOnClickPendingIntent(R.id.widget_btn_next_word, makeBroadcast(context, ACTION_NEXT_WORD, 104))
            views.setOnClickPendingIntent(R.id.widget_btn_prev_day, makeBroadcast(context, ACTION_PREV_DAY, 105))
            views.setOnClickPendingIntent(R.id.widget_btn_next_day, makeBroadcast(context, ACTION_NEXT_DAY, 106))

            manager.updateAppWidget(widgetId, views)
        }
    }
}
`;

const WIDGET_MODULE_KT = `package ${PACKAGE_NAME}

import android.content.Context
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod
import org.json.JSONObject

class IeltsWidgetModule(reactContext: ReactApplicationContext) : ReactContextBaseJavaModule(reactContext) {
    override fun getName(): String = "IeltsWidget"

    @ReactMethod
    fun saveWidgetData(jsonPayload: String, promise: Promise) {
        try {
            val prefs = reactApplicationContext.getSharedPreferences(
                IeltsFlashcardWidgetProvider.PREFS_NAME,
                Context.MODE_PRIVATE
            )
            // Merge new days into existing history so past days stay browsable!
            val existingRaw = prefs.getString(IeltsFlashcardWidgetProvider.KEY_PAYLOAD, null)
            val incoming = JSONObject(jsonPayload)
            val merged = if (!existingRaw.isNullOrBlank()) {
                try { JSONObject(existingRaw) } catch (_: Exception) { JSONObject() }
            } else {
                JSONObject()
            }

            if (incoming.has("theme")) {
                merged.put("theme", incoming.getJSONObject("theme"))
            }
            if (incoming.has("days")) {
                val mergedDays = merged.optJSONObject("days") ?: JSONObject()
                val incomingDays = incoming.getJSONObject("days")
                val keys = incomingDays.keys()
                while (keys.hasNext()) {
                    val dayKey = keys.next()
                    mergedDays.put(dayKey, incomingDays.getJSONArray(dayKey))
                }
                // Keep last 30 days so SharedPreferences stays lightweight
                val allKeys = mutableListOf<String>()
                val mIter = mergedDays.keys()
                while (mIter.hasNext()) allKeys.add(mIter.next())
                allKeys.sort()
                while (allKeys.size > 30) {
                    val oldest = allKeys.removeAt(0)
                    mergedDays.remove(oldest)
                }
                merged.put("days", mergedDays)
            }

            prefs.edit().putString(IeltsFlashcardWidgetProvider.KEY_PAYLOAD, merged.toString()).apply()
            IeltsFlashcardWidgetProvider.updateAll(reactApplicationContext)
            promise.resolve(true)
        } catch (e: Exception) {
            promise.reject("WIDGET_SAVE_ERROR", e.message, e)
        }
    }

    @ReactMethod
    fun refreshWidget(promise: Promise) {
        try {
            IeltsFlashcardWidgetProvider.updateAll(reactApplicationContext)
            promise.resolve(true)
        } catch (e: Exception) {
            promise.reject("WIDGET_REFRESH_ERROR", e.message, e)
        }
    }
}
`;

const WIDGET_PACKAGE_KT = `package ${PACKAGE_NAME}

import com.facebook.react.ReactPackage
import com.facebook.react.bridge.NativeModule
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.uimanager.ViewManager

class IeltsWidgetPackage : ReactPackage {
    override fun createNativeModules(reactContext: ReactApplicationContext): List<NativeModule> =
        listOf(IeltsWidgetModule(reactContext))

    override fun createViewManagers(reactContext: ReactApplicationContext): List<ViewManager<*, *>> =
        emptyList()
}
`;

function writeFileEnsureDir(filePath, content) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(filePath, content, 'utf8');
}

function withIeltsWidget(config) {
  // 1. Register widget receiver in AndroidManifest.xml
  config = withAndroidManifest(config, mod => {
    const app = mod.modResults.manifest.application?.[0];
    if (!app) return mod;
    app.receiver = app.receiver || [];
    const receiverName = `${PACKAGE_NAME}.IeltsFlashcardWidgetProvider`;
    const exists = app.receiver.some(r => r.$?.['android:name'] === receiverName);
    if (!exists) {
      app.receiver.push({
        $: {
          'android:name': receiverName,
          'android:exported': 'true',
          'android:label': 'IELTS Pulse · Flashcard',
        },
        'intent-filter': [
          {
            action: [
              { $: { 'android:name': 'android.appwidget.action.APPWIDGET_UPDATE' } },
              { $: { 'android:name': `${PACKAGE_NAME}.WIDGET_FLIP` } },
              { $: { 'android:name': `${PACKAGE_NAME}.WIDGET_PREV_WORD` } },
              { $: { 'android:name': `${PACKAGE_NAME}.WIDGET_NEXT_WORD` } },
              { $: { 'android:name': `${PACKAGE_NAME}.WIDGET_PREV_DAY` } },
              { $: { 'android:name': `${PACKAGE_NAME}.WIDGET_NEXT_DAY` } },
              { $: { 'android:name': `${PACKAGE_NAME}.WIDGET_REFRESH` } },
            ],
          },
        ],
        'meta-data': [
          {
            $: {
              'android:name': 'android.appwidget.provider',
              'android:resource': '@xml/ielts_flashcard_widget_info',
            },
          },
        ],
      });
    }
    return mod;
  });

  // 2. Register IeltsWidgetPackage in MainApplication.kt
  config = withMainApplication(config, mod => {
    let src = mod.modResults.contents;
    if (!src.includes('IeltsWidgetPackage')) {
      const applyRe = /PackageList\(this\)\.packages\.apply\s*\{/;
      const valRe = /^([ \t]*)val packages = PackageList\(this\)\.packages[ \t]*$/m;
      const returnRe = /return PackageList\(this\)\.packages[ \t]*$/m;
      if (applyRe.test(src)) {
        src = src.replace(applyRe, m => `${m}\n              add(IeltsWidgetPackage())`);
      } else if (valRe.test(src)) {
        src = src.replace(valRe, (m, indent) => `${m}\n${indent}packages.add(IeltsWidgetPackage())`);
      } else if (returnRe.test(src)) {
        src = src.replace(returnRe, 'return PackageList(this).packages.apply { add(IeltsWidgetPackage()) }');
      } else {
        throw new Error('withIeltsWidget: cannot register IeltsWidgetPackage in MainApplication.kt');
      }
      mod.modResults.contents = src;
    }
    return mod;
  });

  // 3. Write Kotlin files + XML layout/provider resources
  config = withDangerousMod(config, [
    'android',
    async mod => {
      const root = mod.modRequest.projectRoot;
      writeFileEnsureDir(path.join(root, PACKAGE_DIR, 'IeltsFlashcardWidgetProvider.kt'), WIDGET_PROVIDER_KT);
      writeFileEnsureDir(path.join(root, PACKAGE_DIR, 'IeltsWidgetModule.kt'), WIDGET_MODULE_KT);
      writeFileEnsureDir(path.join(root, PACKAGE_DIR, 'IeltsWidgetPackage.kt'), WIDGET_PACKAGE_KT);
      writeFileEnsureDir(
        path.join(root, 'android', 'app', 'src', 'main', 'res', 'xml', 'ielts_flashcard_widget_info.xml'),
        WIDGET_INFO_XML
      );
      writeFileEnsureDir(
        path.join(root, 'android', 'app', 'src', 'main', 'res', 'layout', 'ielts_flashcard_widget.xml'),
        WIDGET_LAYOUT_XML
      );
      return mod;
    },
  ]);

  return config;
}

module.exports = withIeltsWidget;

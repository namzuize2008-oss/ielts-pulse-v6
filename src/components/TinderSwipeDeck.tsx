import React, { useMemo, useRef, useState } from 'react';
import { Animated, PanResponder, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { VocabWord } from '../types';

interface TinderSwipeDeckProps {
  words: VocabWord[];
  palette: any;
  onSpeak: (text: string) => void;
  onSwipeDecision: (word: VocabWord, decision: 'remember' | 'repeat_tomorrow') => void;
}

const SWIPE_THRESHOLD = 95;

export function TinderSwipeDeck({ words, palette, onSpeak, onSwipeDecision }: TinderSwipeDeckProps) {
  const [index, setIndex] = useState(0);
  const [flipStep, setFlipStep] = useState(0);
  const position = useRef(new Animated.ValueXY()).current;

  const current = words[index];

  const resetCard = () => {
    Animated.spring(position, {
      toValue: { x: 0, y: 0 },
      useNativeDriver: true,
      friction: 6,
    }).start();
  };

  const commitSwipe = (decision: 'remember' | 'repeat_tomorrow') => {
    if (!current) return;
    const toX = decision === 'remember' ? 420 : -420;
    Animated.timing(position, {
      toValue: { x: toX, y: 20 },
      duration: 210,
      useNativeDriver: true,
    }).start(() => {
      position.setValue({ x: 0, y: 0 });
      setFlipStep(0);
      setIndex(i => i + 1);
      onSwipeDecision(current, decision);
    });
  };

  const panResponder = useMemo(
    () =>
      PanResponder.create({
        onMoveShouldSetPanResponder: (_, g) => Math.abs(g.dx) > 12 && Math.abs(g.dx) > Math.abs(g.dy),
        onPanResponderMove: (_, g) => {
          position.setValue({ x: g.dx, y: g.dy * 0.25 });
        },
        onPanResponderRelease: (_, g) => {
          if (g.dx > SWIPE_THRESHOLD) {
            commitSwipe('remember');
          } else if (g.dx < -SWIPE_THRESHOLD) {
            commitSwipe('repeat_tomorrow');
          } else {
            resetCard();
          }
        },
      }),
    [current, index]
  );

  if (!words.length) {
    return (
      <View style={[styles.emptyBox, { backgroundColor: palette.card, borderColor: palette.border }]}>
        <Text style={[styles.emptyTitle, { color: palette.ink }]}>Chưa có từ nào trong lịch hôm nay</Text>
        <Text style={[styles.emptySub, { color: palette.inkMuted }]}>
          Hãy tải file note từ vựng/lộ trình (.json / .txt / .md) ở tab Nhập từ để bắt đầu quẹt thẻ mỗi tối!
        </Text>
      </View>
    );
  }

  if (index >= words.length) {
    return (
      <View style={[styles.emptyBox, { backgroundColor: palette.sage, borderColor: palette.border }]}>
        <Text style={[styles.emptyTitle, { color: '#3d434c' }]}>Đã quẹt xong {words.length}/{words.length} từ hôm nay!</Text>
        <Text style={[styles.emptySub, { color: '#3d434c' }]}>
          Những từ bạn quẹt trái sẽ được ghim thành thông báo cố định ngày mai (không đẩy các từ mới của ngày mai).
        </Text>
        <TouchableOpacity
          onPress={() => {
            setIndex(0);
            setFlipStep(0);
          }}
          style={[styles.resetBtn, { backgroundColor: palette.card, borderColor: palette.border }]}>
          <Text style={[styles.resetBtnText, { color: palette.ink }]}>Quẹt lại bộ hôm nay</Text>
        </TouchableOpacity>
      </View>
    );
  }

  const rotate = position.x.interpolate({
    inputRange: [-220, 0, 220],
    outputRange: ['-10deg', '0deg', '10deg'],
  });
  const likeOpacity = position.x.interpolate({
    inputRange: [20, 100],
    outputRange: [0, 1],
    extrapolate: 'clamp',
  });
  const repeatOpacity = position.x.interpolate({
    inputRange: [-100, -20],
    outputRange: [1, 0],
    extrapolate: 'clamp',
  });

  return (
    <View>
      <View style={styles.counterRow}>
        <Text style={[styles.counterText, { color: palette.inkMuted }]}>
          Thẻ {index + 1} / {words.length} · Chạm thẻ để lật 3 mặt
        </Text>
        <Text style={[styles.counterText, { color: palette.inkMuted }]}>Band {current.band}</Text>
      </View>

      <Animated.View
        {...panResponder.panHandlers}
        style={[
          styles.card,
          {
            backgroundColor: palette.card,
            borderColor: palette.border,
            shadowColor: palette.shadow,
            transform: [{ translateX: position.x }, { translateY: position.y }, { rotate }],
          },
        ]}>
        <View style={[styles.stripe, { backgroundColor: palette.accent }]} />

        {/* Swipe direction stamps */}
        <Animated.View style={[styles.stamp, styles.stampRight, { opacity: likeOpacity, backgroundColor: palette.sage, borderColor: '#3d434c' }]}>
          <Text style={styles.stampText}>ĐÃ NHỚ ✓</Text>
        </Animated.View>
        <Animated.View style={[styles.stamp, styles.stampLeft, { opacity: repeatOpacity, backgroundColor: palette.blush, borderColor: '#3d434c' }]}>
          <Text style={styles.stampText}>GHIM MAI 📌</Text>
        </Animated.View>

        <TouchableOpacity
          activeOpacity={0.92}
          onPress={() => setFlipStep(s => (s + 1) % 3)}
          style={styles.cardBody}>
          <Text style={[styles.kicker, { color: palette.inkMuted }]}>
            {flipStep === 0
              ? `MẶT 1/3 · ${current.topic.toUpperCase()}`
              : flipStep === 1
                ? 'MẶT 2/3 · PHIÊN ÂM & NGHĨA'
                : 'MẶT 3/3 · VÍ DỤ WRITING'}
          </Text>

          <Text style={[styles.word, { color: palette.ink }]}>{current.word}</Text>

          {flipStep === 0 && (
            <Text style={[styles.hint, { color: palette.inkMuted }]}>
              Chạm để xem phiên âm IPA & nghĩa tiếng Việt
            </Text>
          )}

          {flipStep === 1 && (
            <View style={{ alignItems: 'center', marginTop: 8 }}>
              <Text style={[styles.ipa, { color: palette.inkMuted }]}>
                {current.ipa} · ({current.pos})
              </Text>
              <Text style={[styles.meaning, { color: palette.ink }]}>{current.meaning}</Text>
            </View>
          )}

          {flipStep === 2 && (
            <View style={{ marginTop: 8, width: '100%' }}>
              <Text style={[styles.exEn, { color: palette.ink }]}>"{current.writingExample}"</Text>
              {!!current.writingExampleVi && (
                <Text style={[styles.exVi, { color: palette.inkMuted }]}>{current.writingExampleVi}</Text>
              )}
            </View>
          )}

          <TouchableOpacity
            onPress={() => onSpeak(current.word)}
            style={[styles.speakChip, { backgroundColor: palette.subtle, borderColor: palette.border }]}>
            <Text style={[styles.speakText, { color: palette.ink }]}>🔊 Nghe phát âm</Text>
          </TouchableOpacity>
        </TouchableOpacity>
      </Animated.View>

      <View style={styles.btnRow}>
        <TouchableOpacity
          onPress={() => commitSwipe('repeat_tomorrow')}
          style={[styles.actionBtn, { backgroundColor: palette.blush, borderColor: palette.border }]}>
          <Text style={styles.actionText}>← Học lại mai (Ghim)</Text>
        </TouchableOpacity>
        <TouchableOpacity
          onPress={() => commitSwipe('remember')}
          style={[styles.actionBtn, { backgroundColor: palette.sage, borderColor: palette.border }]}>
          <Text style={styles.actionText}>Đã nhớ →</Text>
        </TouchableOpacity>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  counterRow: { flexDirection: 'row', justifyContent: 'space-between', marginBottom: 8 },
  counterText: { fontSize: 12, fontWeight: '700' },
  card: {
    borderWidth: 2.5,
    borderRadius: 20,
    overflow: 'hidden',
    minHeight: 270,
    elevation: 4,
    shadowOffset: { width: 4, height: 4 },
    shadowOpacity: 1,
    shadowRadius: 0,
  },
  stripe: { height: 14, width: '100%' },
  cardBody: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 20 },
  kicker: { fontSize: 11, fontWeight: '800', letterSpacing: 0.6 },
  word: { fontSize: 30, fontWeight: '900', textAlign: 'center', marginTop: 10 },
  ipa: { fontSize: 15, fontWeight: '700', marginBottom: 8 },
  meaning: { fontSize: 18, fontWeight: '800', textAlign: 'center', lineHeight: 25 },
  hint: { fontSize: 13, marginTop: 12, textAlign: 'center' },
  exEn: { fontSize: 15, fontWeight: '700', textAlign: 'center', lineHeight: 22 },
  exVi: { fontSize: 13, textAlign: 'center', marginTop: 8, lineHeight: 19 },
  speakChip: { borderWidth: 1.5, borderRadius: 999, paddingHorizontal: 14, paddingVertical: 6, marginTop: 16 },
  speakText: { fontSize: 12, fontWeight: '800' },
  btnRow: { flexDirection: 'row', gap: 10, marginTop: 14 },
  actionBtn: { flex: 1, borderWidth: 2, borderRadius: 14, paddingVertical: 13, alignItems: 'center' },
  actionText: { fontSize: 13, fontWeight: '800', color: '#3d434c' },
  stamp: { position: 'absolute', top: 24, zIndex: 10, borderWidth: 2, borderRadius: 10, paddingHorizontal: 10, paddingVertical: 4 },
  stampRight: { left: 16 },
  stampLeft: { right: 16 },
  stampText: { fontSize: 12, fontWeight: '900', color: '#3d434c' },
  emptyBox: { borderWidth: 2, borderRadius: 18, padding: 20, alignItems: 'center' },
  emptyTitle: { fontSize: 16, fontWeight: '900', textAlign: 'center' },
  emptySub: { fontSize: 13, textAlign: 'center', marginTop: 6, lineHeight: 19 },
  resetBtn: { borderWidth: 2, borderRadius: 12, paddingHorizontal: 16, paddingVertical: 10, marginTop: 12 },
  resetBtnText: { fontSize: 13, fontWeight: '800' },
});

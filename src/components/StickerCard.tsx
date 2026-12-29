import React from 'react';
import { StyleSheet, View, ViewStyle } from 'react-native';

interface Props {
  stripeColor?: string;
  borderColor?: string;
  cardColor?: string;
  shadowColor?: string;
  children: React.ReactNode;
  style?: ViewStyle;
}

export function StickerCard({
  stripeColor = '#c2e3e1',
  borderColor = '#3d434c',
  cardColor = '#fffefb',
  shadowColor = '#3d434c',
  children,
  style,
}: Props) {
  return (
    <View style={[styles.shadowWrap, { backgroundColor: shadowColor }, style]}>
      <View style={[styles.card, { borderColor, backgroundColor: cardColor }]}>
        <View style={[styles.stripe, { backgroundColor: stripeColor, borderBottomColor: borderColor }]} />
        <View style={styles.body}>{children}</View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  shadowWrap: {
    borderRadius: 18,
    paddingRight: 3,
    paddingBottom: 3,
    marginBottom: 12,
  },
  card: {
    borderRadius: 16,
    borderWidth: 2,
    overflow: 'hidden',
  },
  stripe: {
    height: 12,
    borderBottomWidth: 2,
  },
  body: {
    padding: 14,
  },
});

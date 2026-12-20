import type { ReactNode } from 'react';
import { Pressable, StyleSheet, Text, type TextStyle, View, type ViewStyle } from 'react-native';
import { colors, radius, space } from '../theme';

export function Button({
  title,
  onPress,
  kind = 'primary',
  disabled,
  style,
}: {
  title: string;
  onPress(): void;
  kind?: 'primary' | 'secondary' | 'ghost';
  disabled?: boolean;
  style?: ViewStyle;
}) {
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      accessibilityRole="button"
      accessibilityState={{ disabled: !!disabled }}
      style={({ pressed }) => [
        styles.button,
        kind === 'primary' && styles.primary,
        kind === 'secondary' && styles.secondary,
        kind === 'ghost' && styles.ghost,
        (pressed || disabled) && { opacity: disabled ? 0.4 : 0.75 },
        style,
      ]}
    >
      <Text style={[styles.buttonText, kind === 'primary' && { color: colors.accentInk }]}>{title}</Text>
    </Pressable>
  );
}

export function Panel({ children, style }: { children: ReactNode; style?: ViewStyle }) {
  return <View style={[styles.panel, style]}>{children}</View>;
}

export function Label({ children, style }: { children: ReactNode; style?: TextStyle }) {
  return <Text style={[styles.label, style]}>{children}</Text>;
}

export function Banner({ text, tone = 'info' }: { text: string; tone?: 'info' | 'error' }) {
  return (
    <View style={[styles.banner, tone === 'error' && { backgroundColor: '#5B1A1A' }]} accessibilityLiveRegion="polite">
      <Text style={styles.bannerText}>{text}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  button: {
    minHeight: 48,
    paddingHorizontal: space(2),
    borderRadius: radius.md,
    alignItems: 'center',
    justifyContent: 'center',
  },
  primary: { backgroundColor: colors.accent },
  secondary: { backgroundColor: colors.feltLight, borderWidth: 1, borderColor: colors.inkMuted },
  ghost: { backgroundColor: 'transparent' },
  buttonText: { color: colors.ink, fontSize: 16, fontWeight: '700' },
  panel: { backgroundColor: colors.panel, borderRadius: radius.lg, padding: space(2) },
  label: { color: colors.inkMuted, fontSize: 13, fontWeight: '600', marginBottom: 6, textTransform: 'uppercase' },
  banner: { backgroundColor: '#2E3B33', paddingVertical: 10, paddingHorizontal: space(2), borderRadius: radius.md },
  bannerText: { color: colors.ink, fontSize: 14, textAlign: 'center' },
});

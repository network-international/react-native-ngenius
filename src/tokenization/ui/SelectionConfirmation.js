import React, { useEffect, useRef } from 'react';
import { View, Text, Animated } from 'react-native';
import useReducedMotion from './useReducedMotion';

export default function SelectionConfirmation({ styles, color, backgroundColor, title, detail }) {
  const reducedMotion = useReducedMotion(null);
  const progress = useRef(new Animated.Value(0.75)).current;
  useEffect(() => {
    if (reducedMotion === null) return undefined;
    if (reducedMotion) {
      progress.setValue(1);
      return undefined;
    }
    progress.setValue(0.75);
    const animation = Animated.timing(progress, { toValue: 1, duration: 300, useNativeDriver: true });
    animation.start();
    return () => { animation.stop(); progress.stopAnimation?.(); };
  }, [progress, reducedMotion]);
  return (
    <View style={styles.statusContainer} testID="selection-status-confirmed" accessibilityLiveRegion="polite">
      <Animated.View style={{ width: 80, height: 80, borderRadius: 40, marginBottom: 24,
        alignItems: 'center', justifyContent: 'center', backgroundColor,
        transform: [{ scale: progress }] }} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
        <Text style={{ color, fontSize: 44, lineHeight: 56 }}>✓</Text>
      </Animated.View>
      <Text accessibilityRole="header" style={styles.statusTitle}>{title}</Text>
      {detail ? <Text testID="selection-status-card" style={styles.pageSubtitle}>{detail}</Text> : null}
    </View>
  );
}

import { useRef } from 'react';
import { PanResponder, StyleSheet, Text, View } from 'react-native';

type StarRatingProps = {
  rating: number;
  onChange: (rating: number) => void;
  starSize?: number;
  starGap?: number;
  starCount?: number;
};

export default function StarRating({
  rating,
  onChange,
  starSize = 40,
  starGap = 8,
  starCount = 5,
}: StarRatingProps) {
  const containerRef = useRef<View>(null);
  const containerLeft = useRef(0);
  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;

  function ratingFromX(x: number) {
    const cellWidth = starSize + starGap;
    const totalWidth = starCount * starSize + (starCount - 1) * starGap;
    const position = Math.max(0, Math.min(totalWidth, x));

    if (position >= totalWidth) return starCount;

    const index = Math.floor(position / cellWidth);
    const inside = position - index * cellWidth;

    const fraction = Math.min(1, inside / starSize);
    const result = index + fraction;

    return Math.max(0, Math.min(starCount, Math.round(result * 2) / 2));
  }

  const panResponder = useRef(
    PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onMoveShouldSetPanResponder: () => true,
      onStartShouldSetPanResponderCapture: () => true,
      onMoveShouldSetPanResponderCapture: () => true,
      onPanResponderTerminationRequest: () => false,

      onPanResponderGrant: (evt) => {
        onChangeRef.current(ratingFromX(evt.nativeEvent.locationX));

        containerRef.current?.measureInWindow((x) => {
          containerLeft.current = x;
        });
      },

      onPanResponderMove: (_, gesture) => {
        onChangeRef.current(ratingFromX(gesture.moveX - containerLeft.current));
      },
    })
  ).current;

  return (
    <View
      ref={containerRef}
      style={styles.row}
      {...panResponder.panHandlers}
      onLayout={() => {
        containerRef.current?.measureInWindow((x) => {
          containerLeft.current = x;
        });
      }}
    >
      {Array.from({ length: starCount }, (_, i) => {
        const value = i + 1;
        const filled = rating >= value;
        const half = !filled && rating >= value - 0.5;

        return (
          <View
            key={value}
            style={{
              width: starSize,
              height: starSize,
              marginRight: value === starCount ? 0 : starGap,
            }}
          >
            <Text selectable={false} style={[styles.star, { fontSize: starSize * 0.9 }]}>★</Text>
            {(filled || half) && (
              <View
                style={[
                  StyleSheet.absoluteFillObject,
                  {
                    overflow: 'hidden',
                    width: filled ? starSize : starSize / 2,
                    backgroundColor: 'transparent',
                  },
                ]}
              >
                <Text selectable={false} style={[styles.starActive, { fontSize: starSize * 0.9 }]}>★</Text>
              </View>
            )}
          </View>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', backgroundColor: 'transparent' },
  star: { color: '#6B4C56', textAlign: 'center' },
  starActive: { color: '#FFC2D4', textAlign: 'center' },
});

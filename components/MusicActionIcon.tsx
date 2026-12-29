import Svg, { Circle, Path } from 'react-native-svg';

type MusicActionIconProps = {
  type: 'listened' | 'liked' | 'want';
  color?: string;
  size?: number;
  fillColor?: string;
};

export default function MusicActionIcon({
  type,
  color = '#D5DADF',
  size = 23,
  fillColor = 'transparent',
}: MusicActionIconProps) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      {type === 'liked' ? (
        <Path
          d="M20.4 8.6c0 4.1-8.4 10-8.4 10S3.6 12.7 3.6 8.6A4.1 4.1 0 0 1 12 6.9a4.1 4.1 0 0 1 8.4 1.7Z"
          stroke={color}
          strokeWidth={1.55}
          strokeLinecap="round"
          strokeLinejoin="round"
          fill={fillColor}
        />
      ) : type === 'want' ? (
        <>
          <Circle cx="12" cy="12" r="8.6" stroke={color} strokeWidth={1.55} fill={fillColor} />
          <Path
            d="M12 7.2v5.1l3.3 2"
            stroke={fillColor !== 'transparent' ? '#FFFFFF' : color}
            strokeWidth={1.55}
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </>
      ) : (
        <Circle
          cx="12"
          cy="12"
          r="8"
          stroke={color}
          strokeWidth={1.6}
          fill={fillColor}
        />
      )}
    </Svg>
  );
}

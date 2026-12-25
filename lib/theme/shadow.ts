import type { ViewStyle } from 'react-native';

/** Quiet card elevation: a very soft, wide shadow on iOS/web and minimal `elevation` on Android.
 * Cards mostly separate from the page through their surface color and a hairline border, so the
 * shadow is only a hint of depth rather than a lifted, floating look. */
export const cardShadow: ViewStyle = {
  shadowColor: '#000000',
  shadowOffset: { width: 0, height: 1 },
  shadowOpacity: 0.05,
  shadowRadius: 10,
  elevation: 1,
};

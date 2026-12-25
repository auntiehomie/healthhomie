export type ThemeColors = {
  background: string;
  surface: string;
  surfaceAlt: string;
  border: string;
  text: string;
  textMuted: string;
  /** Calm accent for primary actions (buttons, focus, links). */
  primary: string;
  onPrimary: string;
  /** Tinted accent surface for selected chips/segments and hero cards — quieter than a solid fill. */
  accentSoft: string;
  /** Text and icons placed on `accentSoft`. */
  accentText: string;
  danger: string;
  success: string;
  warning: string;
  chipBackground: string;
  chipText: string;
  /** Muted data-series colors for charts, macro rings and calendar dots. */
  chart: {
    protein: string;
    carbs: string;
    fat: string;
    weight: string;
    steps: string;
    readiness: string;
    mood: string;
  };
};

// Muted, warm-neutral palette with one calm accent (dusty slate blue). Neutrals are soft
// stone grays rather than pure white/black, so surfaces sit quietly and the accent only
// appears where it means something (primary actions, the current selection). Status colors
// keep their conventional meaning (red/green/amber) but are desaturated to match.
export const lightColors: ThemeColors = {
  background: '#f6f5f2',
  surface: '#ffffff',
  surfaceAlt: '#efede8',
  border: '#e4e1da',
  text: '#2b2a27',
  textMuted: '#6f6b63',
  primary: '#5c6b8a',
  onPrimary: '#ffffff',
  accentSoft: '#e5e8ef',
  accentText: '#44516c',
  danger: '#b4574e',
  success: '#5e8466',
  warning: '#b0843c',
  chipBackground: '#efede8',
  chipText: '#4a4740',
  chart: {
    protein: '#5c6b8a',
    carbs: '#b0843c',
    fat: '#b8735f',
    weight: '#857598',
    steps: '#5f8a8b',
    readiness: '#5e8466',
    mood: '#b0843c',
  },
};

export const darkColors: ThemeColors = {
  background: '#161615',
  surface: '#1f1f1d',
  surfaceAlt: '#292927',
  border: '#33322f',
  text: '#ebe9e4',
  textMuted: '#9b978e',
  primary: '#9aa8c6',
  onPrimary: '#161615',
  accentSoft: '#2a2f3a',
  accentText: '#c4cde0',
  danger: '#d48a82',
  success: '#8fb394',
  warning: '#d4ae6c',
  chipBackground: '#292927',
  chipText: '#d6d3cc',
  chart: {
    protein: '#9aa8c6',
    carbs: '#d4ae6c',
    fat: '#d49a86',
    weight: '#b3a6c4',
    steps: '#8fb7b7',
    readiness: '#8fb394',
    mood: '#d4ae6c',
  },
};

/** 4-point spacing scale. Use these instead of raw numbers for padding, margin and gap. */
export const spacing = {
  xxs: 2,
  xs: 4,
  sm: 8,
  md: 12,
  lg: 16,
  xl: 20,
  xxl: 24,
  xxxl: 32,
} as const;

/** Corner radius scale: small controls, inputs/rows, cards, large sheets, and full pills. */
export const radius = {
  xs: 4,
  sm: 8,
  md: 12,
  lg: 16,
  xl: 20,
  pill: 999,
} as const;

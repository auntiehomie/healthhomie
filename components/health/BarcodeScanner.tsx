import { CameraView, useCameraPermissions } from 'expo-camera';
import { useMemo, useState } from 'react';
import { Platform, StyleSheet, Text, View } from 'react-native';
import { PressableFeedback as Pressable } from '@/components/ui/PressableFeedback';
import { lookupBarcode } from '@/lib/services/nutritionApi';
import { useTheme } from '@/lib/theme/ThemeContext';
import type { ThemeColors } from '@/lib/theme/tokens';
import { typography } from '@/lib/theme/typography';
import type { FoodItem } from '@/types/healthhomie';

import { radius, spacing } from '@/lib/theme/tokens';
/** Camera + barcode lookup (Open Food Facts, falling back to USDA's branded database). Calls onFound once per distinct barcode; a miss or error un-blocks that barcode so the same one can be retried. */
export function BarcodeScanner({ onFound }: { onFound: (food: FoodItem) => void }) {
  const { colors } = useTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const [permission, requestPermission] = useCameraPermissions();
  // Web's permission pre-check opens a throwaway getUserMedia stream just to test for
  // permission, then immediately stops it — on iOS Safari, opening a second stream right after
  // closing the first can leave the camera stuck with no frames. Skip that pre-check on web and
  // let CameraView's own single getUserMedia call both prompt for permission and open the real
  // stream; native still needs the explicit permission gate before it'll mount the camera at all.
  const [webCameraRequested, setWebCameraRequested] = useState(false);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [lastBarcode, setLastBarcode] = useState<string | null>(null);
  const [looking, setLooking] = useState(false);
  const [status, setStatus] = useState('Point the camera at a barcode.');

  const showCamera = Platform.OS === 'web' ? webCameraRequested : !!permission?.granted;

  if (!showCamera) {
    if (Platform.OS !== 'web' && !permission) {
      return <View style={styles.container}><Text style={styles.subtitle}>Loading camera permission…</Text></View>;
    }
    return (
      <View style={styles.container}>
        <Text style={styles.subtitle}>Camera access lets Howdy Morning look up barcodes through Open Food Facts and USDA.</Text>
        {cameraError && <Text style={styles.error}>{cameraError}</Text>}
        <Pressable
          style={styles.button}
          onPress={() => (Platform.OS === 'web' ? setWebCameraRequested(true) : requestPermission())}
        >
          <Text style={styles.buttonText}>Allow camera</Text>
        </Pressable>
      </View>
    );
  }

  async function handleBarcodeScanned({ data }: { data: string }) {
    if (data === lastBarcode || looking) return;
    setLastBarcode(data);
    setLooking(true);
    setStatus(`Found barcode ${data}. Looking up nutrition…`);
    try {
      const food = await lookupBarcode(data);
      if (food) {
        onFound(food);
        setStatus('Point the camera at a barcode.');
        setLastBarcode(null);
      } else {
        setStatus('No match for that barcode in Open Food Facts or USDA yet. Try another.');
        // Camera keeps re-detecting a barcode still in frame many times a second - clearing
        // lastBarcode right away let a failed lookup fire again immediately, over and over,
        // which hammered Open Food Facts hard enough to get us rate-limited (confirmed via 26
        // requests for one barcode in 10 seconds in production logs). A cooldown lets the same
        // barcode be retried, just not on literally the next frame.
        setTimeout(() => setLastBarcode((current) => (current === data ? null : current)), 4000);
      }
    } catch (error) {
      setStatus(error instanceof Error ? error.message : 'Lookup failed. Try again.');
      setTimeout(() => setLastBarcode((current) => (current === data ? null : current)), 4000);
    } finally {
      setLooking(false);
    }
  }

  return (
    <View style={styles.container}>
      <View style={styles.cameraWrapper}>
        <CameraView
          style={StyleSheet.absoluteFill}
          facing="back"
          barcodeScannerSettings={{ barcodeTypes: ['ean13', 'ean8', 'upc_a', 'upc_e'] }}
          onBarcodeScanned={handleBarcodeScanned}
          onMountError={(event) => {
            setCameraError(event.message || 'Could not access the camera. Check your browser or device camera permission and try again.');
            setWebCameraRequested(false);
          }}
        />
      </View>
      <Text style={styles.status}>{status}</Text>
    </View>
  );
}

const createStyles = (colors: ThemeColors) =>
  StyleSheet.create({
    container: { gap: spacing.md },
    // A plain (non-flex) wrapper with a real height: CameraView's own web implementation sets
    // flex-basis:0 on its root View, which — per CSS flexbox rules for a column container —
    // makes the browser ignore any `height` passed via CameraView's own `style` prop. Giving
    // the height to this ordinary wrapper instead, and letting CameraView absolutely-fill it,
    // sidesteps that fight entirely.
    cameraWrapper: { height: 340, borderRadius: radius.xl, overflow: 'hidden', position: 'relative' },
    subtitle: { ...typography.bodyMedium, color: colors.textMuted },
    error: { color: colors.danger, fontWeight: '600' },
    button: { backgroundColor: colors.primary, padding: spacing.lg, borderRadius: radius.lg, alignItems: 'center' },
    buttonText: { color: colors.onPrimary, fontWeight: '600' },
    status: { color: colors.text, lineHeight: 20, backgroundColor: colors.surface, padding: spacing.lg, borderRadius: radius.lg },
  });

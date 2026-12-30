import React, { useState, useRef, useEffect } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  ActivityIndicator,
  Alert,
  Image,
  ScrollView,
} from 'react-native';
import { CameraView, useCameraPermissions } from 'expo-camera';
import * as ImagePicker from 'expo-image-picker';
import { Ionicons } from '@expo/vector-icons';
import { useTheme } from '../../lib/ThemeContext';
import { HAIRLINE } from '../../lib/theme';
import * as http from '../../lib/http';

export interface ScannedCardData {
  business_name?: string;
  first_name?: string;
  last_name?: string;
  email?: string;
  phone?: string;
  website?: string;
  address?: string;
  title?: string;
}

interface Tag {
  id: string;
  name: string;
  displayName?: string;
  color?: string;
  icon?: string;
  group?: string;
  is_system: boolean;
}

interface Props {
  onScanComplete: (data: ScannedCardData, tags: Tag[]) => void;
  onClose: () => void;
  availableTags: Tag[];
  // The plan door. A workspace whose plan's card-scan allowance is used up is not a broken
  // scanner: the server says so in a sentence and names the plan that raises the ceiling.
  onUpgrade?: () => void;
}

export default function BusinessCardScanner({ onScanComplete, onClose, availableTags, onUpgrade }: Props) {
  const [permission, requestPermission] = useCameraPermissions();
  const [scanning, setScanning] = useState(false);
  const [imageUri, setImageUri] = useState<string | null>(null);
  const [processing, setProcessing] = useState(false);
  const [scannedData, setScannedData] = useState<ScannedCardData | null>(null);
  const [selectedTags, setSelectedTags] = useState<Tag[]>([]);
  const [showTagSelector, setShowTagSelector] = useState(false);
  const cameraRef = useRef<CameraView>(null);
  const { colors } = useTheme();

  useEffect(() => {
    if (!permission?.granted) {
      requestPermission();
    }
  }, [permission]);

  async function takePicture() {
    if (!cameraRef.current) return;
    setScanning(true);
    try {
      // Take photo with low quality to keep it fast — no in-memory base64
      const photo = await cameraRef.current.takePictureAsync({
        base64: false,
        quality: 0.5,
      });
      if (photo?.uri) {
        setImageUri(photo.uri);
        // Compress from URI instead of loading full-res base64 in memory
        const compressedBase64 = await http.compressAndEncode(photo.uri);
        await processImage(compressedBase64);
      }
    } catch (err) {
      Alert.alert('Error', 'Failed to capture image');
    }
    setScanning(false);
  }

  async function pickFromGallery() {
    const result = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ImagePicker.MediaTypeOptions.Images,
      quality: 0.5,
      base64: false,
    });
    if (!result.canceled && result.assets[0]?.uri) {
      setImageUri(result.assets[0].uri);
      const compressedBase64 = await http.compressAndEncode(result.assets[0].uri);
      await processImage(compressedBase64);
    }
  }

  async function processImage(base64: string) {
    setProcessing(true);
    try {
      // The shared client, not a hand-rolled fetch: this call used to hardcode the production URL,
      // repeat the token key, and discard the server's own error — so an exhausted card-scan
      // allowance (a 402 that names the plan raising it) was reported as "OCR service
      // unavailable", i.e. the customer was told the scanner is broken when they had simply used
      // their plan's scans (measured 2026-12-02). `request()` also handles a dead session (401).
      const result = await http.ocrParseCard(base64);
      // Backend returns: { name, email, phone, company, title, raw_text }
      if (result && (result.name || result.email || result.phone || result.company)) {
        const nameParts = (result.name || '').split(' ');
        const data: ScannedCardData = {
          business_name: result.company || '',
          first_name: nameParts[0] || '',
          last_name: nameParts.slice(1).join(' ') || '',
          email: result.email || '',
          phone: result.phone || '',
          title: result.title || '',
        };
        setScannedData(data);
        setShowTagSelector(true);
        return;
      }

      throw new Error('OCR service unavailable');
    } catch (err: any) {
      if (err?.status === 402) {
        // The plan gate, in the server's own words (it names the plan and its price). The customer
        // can act on it, so give them the door instead of blaming the scanner.
        Alert.alert(
          'Card scans used up',
          err.message || 'Your plan’s card-scan allowance is used up.',
          [
            ...(onUpgrade ? [{ text: 'Open website', onPress: onUpgrade }] : []),
            {
              text: 'Enter manually',
              onPress: () => {
                onScanComplete({ first_name: 'Scanned' }, []);
                onClose();
              },
            },
          ]
        );
        return;
      }
      // Let user fill manually
      Alert.alert(
        'Scan Failed',
        err.name === 'AbortError'
          ? 'The scan took too long. Try again with better lighting or a clearer card.'
          : 'Could not read the business card. You can fill in the details manually.',
        [{ text: 'OK', onPress: () => {
          onScanComplete({ first_name: 'Scanned' }, []);
          onClose();
        }}]
      );
    } finally {
      setProcessing(false);
    }
  }

  function parseCardText(text: string): ScannedCardData {
    const lines = text.split('\n').map(l => l.trim()).filter(Boolean);
    const data: ScannedCardData = {};

    for (const line of lines) {
      // Email detection
      if (/[\w.-]+@[\w.-]+\.\w+/.test(line)) {
        data.email = line;
      }
      // Phone detection
      else if (/\+?\d[\d\s\-().]{7,}\d/.test(line)) {
        data.phone = line;
      }
      // URL detection
      else if (/^(https?:\/\/)?[\w.-]+\.\w{2,}(\/\S*)?$/.test(line)) {
        data.website = line;
      }
    }

    // First line is likely the name
    if (lines.length > 0 && !data.email && !data.website) {
      const nameParts = lines[0].split(' ');
      if (nameParts.length >= 2) {
        data.first_name = nameParts[0];
        data.last_name = nameParts.slice(1).join(' ');
      } else {
        data.first_name = lines[0];
      }
    }

    // Company is often the second line
    if (lines.length > 1 && !lines[1].includes('@') && !lines[1].includes('.com') && !lines[1].match(/\d/)) {
      data.business_name = lines[1];
    }

    // Look for title (often after company)
    for (let i = 2; i < Math.min(lines.length, 5); i++) {
      const keywords = ['manager', 'director', 'president', 'ceo', 'cto', 'founder', 'engineer', 'developer', 'lead', 'head of', 'vp', 'vice president', 'owner'];
      if (keywords.some(k => lines[i].toLowerCase().includes(k))) {
        data.title = lines[i];
        break;
      }
    }

    return data;
  }

  const toggleTag = (tag: Tag) => {
    const exists = selectedTags.find(t => t.id === tag.id);
    if (exists) {
      setSelectedTags(selectedTags.filter(t => t.id !== tag.id));
    } else {
      setSelectedTags([...selectedTags, tag]);
    }
  };

  const handleSave = () => {
    if (scannedData) {
      onScanComplete(scannedData, selectedTags);
    }
  };

  if (!permission?.granted) {
    return (
      <View style={[styles.container, { backgroundColor: colors.background }]}>
        <ActivityIndicator size="large" color={colors.link} />
        <Text style={[styles.permissionText, { color: colors.text }]}>
          Requesting camera permission...
        </Text>
      </View>
    );
  }

  if (processing) {
    return (
      <View style={[styles.container, { backgroundColor: colors.background }]}>
        <ActivityIndicator size="large" color={colors.link} />
        <Text style={[styles.processingText, { color: colors.text }]}>
          Processing business card...
        </Text>
        <Text style={[styles.processingSubtext, { color: colors.textMuted }]}>
          Extracting contact information
        </Text>
      </View>
    );
  }

  // Tag Selector Screen
  if (showTagSelector && scannedData) {
    return (
      <View style={[styles.container, { backgroundColor: colors.background }]}>
        <View style={styles.header}>
          <TouchableOpacity onPress={onClose}>
            <Ionicons name="close" size={28} color={colors.text} />
          </TouchableOpacity>
          <Text style={[styles.headerTitle, { color: colors.text }]}>
            Select Tags
          </Text>
          <TouchableOpacity 
            onPress={handleSave}
            disabled={selectedTags.length === 0}
          >
            <Text style={[
              styles.saveText, 
              { color: selectedTags.length > 0 ? colors.link : colors.textMuted }
            ]}>
              Save ({selectedTags.length})
            </Text>
          </TouchableOpacity>
        </View>

        <View style={styles.scannedInfo}>
          <Text style={[styles.scannedName, { color: colors.text }]}>
            {scannedData.first_name} {scannedData.last_name}
          </Text>
          <Text style={[styles.scannedCompany, { color: colors.textMuted }]}>
            {scannedData.business_name}
          </Text>
        </View>

        <Text style={[styles.sectionTitle, { color: colors.textMuted }]}>
          Select tags to apply:
        </Text>

        <ScrollView style={styles.tagList}>
          {availableTags.map(tag => (
            <TouchableOpacity
              key={tag.id}
              style={[
                styles.tagItem,
                {
                  backgroundColor: selectedTags.find(t => t.id === tag.id)
                    ? colors.primary
                    : colors.surface,
                  borderColor: colors.border,
                },
              ]}
              onPress={() => toggleTag(tag)}
            >
              <Text
                style={{
                  color: selectedTags.find(t => t.id === tag.id)
                    ? '#fff'
                    : colors.text,
                  fontWeight: '500',
                }}
              >
                {tag.name}
              </Text>
              {tag.is_system && (
                <Ionicons
                  name="flash"
                  size={12}
                  color={selectedTags.find(t => t.id === tag.id) ? '#fff' : colors.link}
                />
              )}
            </TouchableOpacity>
          ))}
        </ScrollView>

        <Text style={[styles.hint, { color: colors.textMuted }]}>
          Tags will fire automations when contact is saved
        </Text>
      </View>
    );
  }

  if (imageUri) {
    return (
      <View style={[styles.container, { backgroundColor: colors.background }]}>
        <Image source={{ uri: imageUri }} style={styles.preview} />
        <View style={styles.buttonRow}>
          <TouchableOpacity
            style={[styles.button, { backgroundColor: colors.surface }]}
            onPress={() => {
              setImageUri(null);
              setScannedData(null);
            }}
          >
            <Ionicons name="refresh" size={24} color={colors.text} />
            <Text style={[styles.buttonText, { color: colors.text }]}>Retake</Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={[styles.button, { backgroundColor: colors.errorFill }]}
            onPress={onClose}
          >
            <Ionicons name="close" size={24} color="#fff" />
            <Text style={styles.buttonText}>Cancel</Text>
          </TouchableOpacity>
        </View>
      </View>
    );
  }

  return (
    <View style={styles.cameraContainer}>
      <CameraView
        ref={cameraRef}
        style={styles.camera}
        facing="back"
      >
        <View style={styles.cameraOverlay}>
          <View style={styles.scannerFrame}>
            <View style={styles.cornerTL} />
            <View style={styles.cornerTR} />
            <View style={styles.cornerBL} />
            <View style={styles.cornerBR} />
          </View>
          <Text style={styles.scannerHint}>
            Align business card within the frame
          </Text>
        </View>
      </CameraView>

      <View style={[styles.controls, { backgroundColor: colors.background }]}>
        <TouchableOpacity
          style={[styles.iconButton, { backgroundColor: colors.surface }]}
          onPress={pickFromGallery}
        >
          <Ionicons name="images" size={24} color={colors.text} />
        </TouchableOpacity>

        <TouchableOpacity
          style={[styles.captureButton, { backgroundColor: colors.primary }]}
          onPress={takePicture}
          disabled={scanning}
        >
          {scanning ? (
            <ActivityIndicator color="#fff" />
          ) : (
            <View style={styles.captureInner} />
          )}
        </TouchableOpacity>

        <TouchableOpacity
          style={[styles.iconButton, { backgroundColor: colors.surface }]}
          onPress={onClose}
        >
          <Ionicons name="close" size={24} color={colors.error} />
        </TouchableOpacity>
      </View>
    </View>
  );
}

const FRAME_SIZE = 280;

const styles = StyleSheet.create({
  container: {
    flex: 1,
    paddingTop: 60,
  },
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: 20,
    paddingBottom: 20,
  },
  headerTitle: {
    fontSize: 18,
    fontWeight: '600',
  },
  saveText: {
    fontSize: 16,
    fontWeight: '600',
  },
  scannedInfo: {
    paddingHorizontal: 20,
    paddingBottom: 20,
    borderBottomWidth: 1,
    borderBottomColor: HAIRLINE,
  },
  scannedName: {
    fontSize: 20,
    fontWeight: '600',
  },
  scannedCompany: {
    fontSize: 14,
    marginTop: 4,
  },
  sectionTitle: {
    fontSize: 14,
    paddingHorizontal: 20,
    paddingTop: 20,
    paddingBottom: 10,
  },
  tagList: {
    flex: 1,
    paddingHorizontal: 20,
  },
  tagItem: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderRadius: 8,
    borderWidth: 1,
    marginBottom: 8,
  },
  hint: {
    fontSize: 12,
    textAlign: 'center',
    padding: 20,
  },
  cameraContainer: {
    flex: 1,
  },
  camera: {
    flex: 1,
  },
  cameraOverlay: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    backgroundColor: 'rgba(0,0,0,0.3)',
  },
  scannerFrame: {
    width: FRAME_SIZE,
    height: FRAME_SIZE * 0.63,
    position: 'relative',
  },
  cornerTL: {
    position: 'absolute',
    top: 0,
    left: 0,
    width: 30,
    height: 30,
    borderTopWidth: 3,
    borderLeftWidth: 3,
    borderColor: '#5B4DF5',
  },
  cornerTR: {
    position: 'absolute',
    top: 0,
    right: 0,
    width: 30,
    height: 30,
    borderTopWidth: 3,
    borderRightWidth: 3,
    borderColor: '#5B4DF5',
  },
  cornerBL: {
    position: 'absolute',
    bottom: 0,
    left: 0,
    width: 30,
    height: 30,
    borderBottomWidth: 3,
    borderLeftWidth: 3,
    borderColor: '#5B4DF5',
  },
  cornerBR: {
    position: 'absolute',
    bottom: 0,
    right: 0,
    width: 30,
    height: 30,
    borderBottomWidth: 3,
    borderRightWidth: 3,
    borderColor: '#5B4DF5',
  },
  scannerHint: {
    color: '#fff',
    fontSize: 14,
    marginTop: 20,
    textAlign: 'center',
    opacity: 0.8,
  },
  controls: {
    flexDirection: 'row',
    justifyContent: 'space-around',
    alignItems: 'center',
    paddingVertical: 24,
    paddingHorizontal: 40,
  },
  captureButton: {
    width: 72,
    height: 72,
    borderRadius: 36,
    justifyContent: 'center',
    alignItems: 'center',
  },
  captureInner: {
    width: 60,
    height: 60,
    borderRadius: 30,
    borderWidth: 3,
    borderColor: '#fff',
  },
  iconButton: {
    width: 48,
    height: 48,
    borderRadius: 24,
    justifyContent: 'center',
    alignItems: 'center',
  },
  preview: {
    width: '100%',
    height: '70%',
    resizeMode: 'contain',
  },
  buttonRow: {
    flexDirection: 'row',
    gap: 16,
    marginTop: 20,
    paddingHorizontal: 20,
  },
  button: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 24,
    paddingVertical: 12,
    borderRadius: 8,
    gap: 8,
    flex: 1,
    justifyContent: 'center',
  },
  buttonText: {
    color: '#fff',
    fontSize: 16,
    fontWeight: '600',
  },
  permissionText: {
    fontSize: 16,
    textAlign: 'center',
    marginVertical: 20,
  },
  processingText: {
    fontSize: 18,
    fontWeight: '600',
    marginTop: 20,
  },
  processingSubtext: {
    fontSize: 14,
    marginTop: 8,
  },
});

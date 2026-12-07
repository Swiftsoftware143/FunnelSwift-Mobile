import React, { useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  FlatList,
  Image,
  ActivityIndicator,
  Alert,
} from 'react-native';
import * as ImagePicker from 'expo-image-picker';
import { Ionicons } from '@expo/vector-icons';
import { useTheme } from '../../lib/ThemeContext';
import * as http from '../../lib/http';
import { withDefaultStage } from '../../lib/captureStage';
import { tagWriteFor } from '../../lib/tagIds';
import * as leadContract from '../../lib/leadContract';
import * as ExpoFileSystem from 'expo-file-system';

interface BatchItem {
  uri: string;
  status: 'pending' | 'processing' | 'done' | 'error';
  result?: Record<string, string>;
  error?: string;
  duplicate?: boolean;
}

interface Props {
  onClose: () => void;
}

export default function PhotoGalleryBatch({ onClose }: Props) {
  const [images, setImages] = useState<BatchItem[]>([]);
  const [processing, setProcessing] = useState(false);
  const { colors } = useTheme();

  async function pickImages() {
    const { status } = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (status !== 'granted') {
      Alert.alert('Permission Denied', 'Gallery access is needed to select photos.');
      return;
    }

    const result = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ImagePicker.MediaTypeOptions.Images,
      allowsMultipleSelection: true,
      quality: 0.7,
    });

    if (result.canceled || !result.assets?.length) return;

    const newItems: BatchItem[] = result.assets.map(a => ({
      uri: a.uri,
      status: 'pending' as const,
    }));

    setImages(prev => [...prev, ...newItems]);
  }

  async function processAll() {
    setProcessing(true);

    // Tag catalogue once for the batch: only tag ids fire the server's tag writer (rules,
    // provisioning, attribution); the bare name 'Imported' is stored and does nothing.
    let tagCatalogue: any[] = [];
    try {
      tagCatalogue = await http.getTags();
    } catch {
      // no catalogue: the name still travels as a stored fallback
    }

    for (let i = 0; i < images.length; i++) {
      const item = images[i];
      if (item.status === 'done' || item.status === 'processing') continue;

      setImages(prev => {
        const updated = [...prev];
        updated[i] = { ...updated[i], status: 'processing' };
        return updated;
      });

      try {
        // Compress image to 1200px and encode as base64
        const base64 = await http.compressAndEncode(item.uri);

        // Send to backend OCR endpoint
        const ocrResult = await http.ocrParseCard(base64);

        // Create lead from parsed data
        // Backend returns: { name, email, phone, company, title, raw_text }
        // OCR is a machine reading a photograph, so keep every detail the contract accepts and
        // drop a field it would refuse (a mis-read "phone" is often a card number or a postcode).
        // Contract v1, 2026-12-07.
        const nameParts = (ocrResult.name || '').split(' ');
        const clean = leadContract.sanitiseCapturedContact({
          first_name: (nameParts[0] || '').slice(0, 100),
          last_name: (nameParts.slice(1).join(' ') || '').slice(0, 100),
          email: (ocrResult.email || '').slice(0, 255),
          phone: (ocrResult.phone || '').slice(0, 50),
          business_name: (ocrResult.company || '').slice(0, 200),
        });
        const leadData: Record<string, any> = {};
        if (clean.first_name) leadData.first_name = clean.first_name;
        if (clean.last_name) leadData.last_name = clean.last_name;
        if (clean.email) leadData.email = clean.email;
        if (clean.phone) leadData.phone = clean.phone;
        if (clean.business_name) leadData.company = clean.business_name;
        if (ocrResult.title) leadData.title = ocrResult.title.slice(0, 255);
        leadData.source = 'Photo Gallery Batch';
        Object.assign(leadData, tagWriteFor(['Imported'], tagCatalogue));
        // A scanned TITLE is not a column on `leads` (CreateLeadRequest has no `title`), so sending
        // it top-level let serde drop it silently and the card's title was lost on save. It rides
        // in custom_fields, which the API stores verbatim — the same place the capture form writes.
        if (leadData.title) {
          leadData.custom_fields = { title: leadData.title };
          delete leadData.title;
        }
        // The workspace's OWN first stage, never the server's literal 'New' fallback.
        await withDefaultStage(leadData);

        // Only create if we got at least a name, an email or a phone — a business card that
        // carried only a phone number is still a lead.
        if (leadData.first_name || leadData.email || leadData.phone) {
          try {
            await http.createLead(leadData);
          } catch (err: any) {
            // If duplicate email, mark as done but warn
            if (err.message?.includes('already exists')) {
              setImages(prev => {
                const updated = [...prev];
                updated[i] = { ...updated[i], status: 'done', result: leadData, duplicate: true };
                return updated;
              });
              continue;
            }
            throw err;
          }
          setImages(prev => {
            const updated = [...prev];
            updated[i] = { ...updated[i], status: 'done', result: leadData };
            return updated;
          });
        } else {
          setImages(prev => {
            const updated = [...prev];
            updated[i] = { ...updated[i], status: 'error', error: 'No contact info found' };
            return updated;
          });
        }
      } catch (err: any) {
        setImages(prev => {
          const updated = [...prev];
          updated[i] = { ...updated[i], status: 'error', error: err.message };
          return updated;
        });
      }
    }

    setProcessing(false);
  }

  async function removeImage(index: number) {
    setImages(prev => prev.filter((_, i) => i !== index));
  }

  const doneCount = images.filter(i => i.status === 'done').length;
  const errorCount = images.filter(i => i.status === 'error').length;

  return (
    <View style={[styles.container, { backgroundColor: colors.background }]}>
      {/* Header */}
      <View style={styles.header}>
        <TouchableOpacity onPress={onClose}>
          <Ionicons name="close" size={28} color={colors.text} />
        </TouchableOpacity>
        <Text style={[styles.title, { color: colors.text }]}>Photo Batch</Text>
        <TouchableOpacity onPress={pickImages}>
          <Ionicons name="add" size={28} color={colors.primary} />
        </TouchableOpacity>
      </View>

      {/* Stats */}
      {images.length > 0 && (
        <View style={styles.statsBar}>
          <Text style={[styles.statsText, { color: colors.textMuted }]}>
            {images.length} images
          </Text>
          <Text style={[styles.statsText, { color: colors.success }]}>
            {doneCount} done
          </Text>
          {errorCount > 0 && (
            <Text style={[styles.statsText, { color: colors.error }]}>
              {errorCount} errors
            </Text>
          )}
        </View>
      )}

      {/* Empty state */}
      {images.length === 0 && (
        <View style={styles.emptyState}>
          <Ionicons name="images" size={64} color={colors.textMuted} />
          <Text style={[styles.emptyTitle, { color: colors.text }]}>Photo Gallery Batch</Text>
          <Text style={[styles.emptyDesc, { color: colors.textMuted }]}>
            Select multiple business card photos from your gallery.{'\n'}
            Each card will be OCR'd and saved as a lead.
          </Text>
          <TouchableOpacity
            style={[styles.pickBtn, { backgroundColor: colors.primary }]}
            onPress={pickImages}
          >
            <Ionicons name="images" size={20} color="#fff" />
            <Text style={styles.pickBtnText}>Select Photos</Text>
          </TouchableOpacity>
        </View>
      )}

      {/* Image grid */}
      {images.length > 0 && (
        <FlatList
          data={images}
          keyExtractor={(_, i) => String(i)}
          numColumns={3}
          contentContainerStyle={styles.grid}
          renderItem={({ item, index }) => (
            <View style={styles.gridItem}>
              <Image source={{ uri: item.uri }} style={styles.thumb} />
              <View style={styles.overlayBadge}>
                {item.status === 'done' ? (
                  <Ionicons name="checkmark-circle" size={18} color="#22c55e" />
                ) : item.status === 'error' ? (
                  <Ionicons name="alert-circle" size={18} color="#ef4444" />
                ) : item.status === 'processing' ? (
                  <ActivityIndicator size="small" color="#5B4FFF" />
                ) : (
                  <TouchableOpacity onPress={() => removeImage(index)}>
                    <Ionicons name="close-circle" size={18} color="#fff" />
                  </TouchableOpacity>
                )}
              </View>
            </View>
          )}
        />
      )}

      {/* Action buttons */}
      {images.length > 0 && (
        <View style={styles.footer}>
          <TouchableOpacity style={styles.addMoreBtn} onPress={pickImages}>
            <Ionicons name="add" size={20} color={colors.primary} />
            <Text style={[styles.addMoreText, { color: colors.primary }]}>Add More</Text>
          </TouchableOpacity>

          <TouchableOpacity
            style={[
              styles.processBtn,
              { backgroundColor: colors.primary, opacity: processing ? 0.6 : 1 },
            ]}
            onPress={processAll}
            disabled={processing}
          >
            {processing ? (
              <ActivityIndicator color="#fff" />
            ) : (
              <>
                <Ionicons name="scan" size={20} color="#fff" />
                <Text style={styles.processBtnText}>
                  Process {images.length - doneCount - errorCount} Remaining
                </Text>
              </>
            )}
          </TouchableOpacity>
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingTop: 60,
    paddingHorizontal: 20,
    paddingBottom: 16,
  },
  title: { fontSize: 20, fontWeight: '700' },
  statsBar: {
    flexDirection: 'row',
    justifyContent: 'space-around',
    paddingVertical: 8,
    paddingHorizontal: 16,
  },
  statsText: { fontSize: 13, fontWeight: '500' },
  emptyState: { flex: 1, justifyContent: 'center', alignItems: 'center', padding: 40, gap: 12 },
  emptyTitle: { fontSize: 20, fontWeight: '700', marginTop: 8 },
  emptyDesc: { fontSize: 14, textAlign: 'center', lineHeight: 20, paddingHorizontal: 20 },
  pickBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 24,
    height: 50,
    borderRadius: 12,
    gap: 8,
    marginTop: 16,
  },
  pickBtnText: { color: '#fff', fontSize: 16, fontWeight: '600' },
  grid: { padding: 8 },
  gridItem: { flex: 1, margin: 4, position: 'relative' },
  thumb: { width: '100%', aspectRatio: 0.7, borderRadius: 8 },
  overlayBadge: { position: 'absolute', top: 4, right: 4 },
  footer: { padding: 20, gap: 10 },
  addMoreBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 10,
  },
  addMoreText: { fontSize: 14, fontWeight: '500' },
  processBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    height: 50,
    borderRadius: 12,
    gap: 8,
  },
  processBtnText: { color: '#fff', fontSize: 16, fontWeight: '600' },
});

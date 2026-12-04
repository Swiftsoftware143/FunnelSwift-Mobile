import React, { useState, useCallback } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  RefreshControl,
  ActivityIndicator,
  Linking,
  Image,
  Share,
  Modal,
  Dimensions,
  Alert,
  Platform,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useFocusEffect } from '@react-navigation/native';
import { useTheme } from '../../lib/ThemeContext';
import * as http from '../../lib/http';

function getTypeColor(type: string): string {
  switch (type) {
    case 'Business Card': return '#22C55E';
    case 'Mini-Page': return '#5B4FFF';
    default: return '#64748b';
  }
}

export default function KineticCardsScreen({ route, navigation }: any) {
  const { colors } = useTheme();
  const [cards, setCards] = useState<any[]>([]);
  const [qrs, setQrs] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [planNotice, setPlanNotice] = useState<string | null>(null);
  // A 402 is the PLAN gate, not a failure: the customer can do something about it, so the empty
  // state gets a door to the Upgrade screen instead of a sentence pointing nowhere.
  const [planGated, setPlanGated] = useState(false);
  const initialTab = route?.params?.tab === 'qrs' ? 'qrs' : 'cards';
  const [activeTab, setActiveTab] = useState<'cards' | 'qrs'>(initialTab);
  const [fullscreenQr, setFullscreenQr] = useState<string | null>(null);

  // Cards are created and edited in the web console, and the QR list is minted there too, so a
  // phone that loaded this tab once showed an empty screen for the rest of the app's life. Refresh
  // whenever the tab regains focus; the lists already painted stay until the fresh answer arrives
  // (`loading` is only true for the very first load, so returning here never flashes a spinner).
  useFocusEffect(
    useCallback(() => {
      fetchData();
    }, []),
  );

  async function fetchData() {
    try {
      // Load the two lists independently: a plan-gated 402 on cards must not blank the QR
      // list, and it must explain itself instead of rendering a silent "No cards yet".
      let cardsRes: any = [];
      let notice: string | null = null;
      let gated = false;
      try {
        cardsRes = await http.getKineticCards();
      } catch (e: any) {
        notice = e?.status === 402
          ? 'Your current plan does not include Kinetic Cards. Upgrade to create your card.'
          : e?.message || 'Could not load your cards.';
        gated = e?.status === 402;
      }
      const qrsRes: any = await http.getKineticQrCodes().catch(() => []);
      setPlanNotice(notice);
      setPlanGated(gated);
      // The LIVE shapes (measured 2026-11-30 against /api/v1 on this app):
      //   GET /kinetic/cards -> { "cards": [...] }   GET /kinetic/qr -> [ ... ]  (a bare array)
      // This screen used to read `cardsRes.data` and `qrsRes.data`, neither of which the API
      // sends — so both lists rendered their empty state on every device even when the
      // workspace had cards and QR codes. Read the real key, and keep the array forms as a
      // fallback so a wrapper added later cannot blank the screen again.
      setCards(Array.isArray(cardsRes) ? cardsRes : (cardsRes?.cards || cardsRes?.data || []));
      setQrs(Array.isArray(qrsRes) ? qrsRes : (qrsRes?.data || []));
    } catch {}
    setLoading(false);
  }

  async function onRefresh() {
    setRefreshing(true);
    await fetchData();
    setRefreshing(false);
  }

  function getCardType(card: any): string {
    // `template_type` is what the API actually names the card kind with (measured live
    // 2026-11-30: bio_link / default / business_card across the fleet's own rows).
    const tpl = String(card?.template_type || '').toLowerCase();
    if (tpl === 'business_card') return 'Business Card';
    if (tpl === 'mini_page' || tpl === 'mini-page' || tpl === 'landing') return 'Mini-Page';
    if (tpl === 'bio_link' || tpl === 'bio-link') return 'Bio-Link';
    // `layout_blocks` arrives as an already-parsed JSON value (an array), not a string — the old
    // code called JSON.parse() on it, threw, and labelled EVERY card "Bio-Link", business cards
    // included. Parse only the string form and accept the array as-is.
    let blocks: any = card?.layout_blocks;
    if (typeof blocks === 'string') {
      try { blocks = JSON.parse(blocks); } catch { blocks = null; }
    }
    if (Array.isArray(blocks) && blocks.length) {
      const t = blocks[0]?.type || '';
      if (t === 'business_card') return 'Business Card';
      if (t === 'hero' || t === 'features' || t === 'lead_form') return 'Mini-Page';
    }
    return 'Bio-Link';
  }

  async function shareCard(slug: string) {
    try {
      await Share.share({
        message: `Check out my page!\nhttps://funnelswift.net/k/${slug}`,
        url: `https://funnelswift.net/k/${slug}`,
      });
    } catch {}
  }

  function openCard(slug: string) {
    Linking.openURL(`https://funnelswift.net/k/${slug}`);
  }

  if (loading) {
    return (
      <View style={[styles.container, { backgroundColor: colors.background, justifyContent: 'center', alignItems: 'center' }]}>
        <ActivityIndicator size="large" color={colors.primary} />
      </View>
    );
  }

  return (
    <ScrollView
      style={[styles.container, { backgroundColor: colors.background }]}
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} />}
    >
      {/* Tab Switcher */}
      <View style={styles.tabRow}>
        <TouchableOpacity
          style={[styles.tab, activeTab === 'cards' && { backgroundColor: colors.primary }]}
          onPress={() => setActiveTab('cards')}
        >
          <Ionicons name="flash" size={16} color={activeTab === 'cards' ? '#fff' : colors.text} />
          <Text style={[styles.tabText, { color: activeTab === 'cards' ? '#fff' : colors.text }]}>Cards</Text>
        </TouchableOpacity>
        <TouchableOpacity
          style={[styles.tab, activeTab === 'qrs' && { backgroundColor: colors.primary }]}
          onPress={() => setActiveTab('qrs')}
        >
          <Ionicons name="qr-code" size={16} color={activeTab === 'qrs' ? '#fff' : colors.text} />
          <Text style={[styles.tabText, { color: activeTab === 'qrs' ? '#fff' : colors.text }]}>QR Codes</Text>
        </TouchableOpacity>
      </View>

      {activeTab === 'cards' ? (
        <>
          <Text style={[styles.sectionTitle, { color: colors.text }]}>My Kinetic Cards</Text>
          {cards.length === 0 ? (
            <View style={styles.emptyState}>
              <Ionicons name="flash-outline" size={64} color={colors.textMuted} />
              <Text style={[styles.emptyTitle, { color: colors.text }]}>
                {planNotice ? 'Cards unavailable' : 'No cards yet'}
              </Text>
              <Text style={[styles.emptySubtitle, { color: colors.textMuted }]}>
                {planNotice || 'Create cards in the FunnelSwift web dashboard'}
              </Text>
              {planGated && (
                <TouchableOpacity
                  style={[styles.upgradeBtn, { backgroundColor: colors.primary }]}
                  onPress={() => navigation.navigate('Upgrade')}
                >
                  <Ionicons name="arrow-up-circle" size={16} color="#fff" />
                  <Text style={styles.upgradeBtnText}>See plans</Text>
                </TouchableOpacity>
              )}
            </View>
          ) : (
            cards.map(card => (
              <TouchableOpacity
                key={card.id}
                style={[styles.card, { backgroundColor: colors.surface }]}
                onPress={() => openCard(card.slug)}
              >
                <View style={styles.cardRow}>
                  <View style={styles.cardIcon}>
                    <Ionicons name="flash" size={24} color={colors.primary} />
                  </View>
                  <View style={styles.cardInfo}>
                    <Text style={[styles.cardName, { color: colors.text }]}>{card.title || card.name}</Text>
                    <Text style={[styles.cardSlug, { color: colors.primary }]}>/k/{card.slug}</Text>
                    <View style={styles.typeRow}>
                      <View style={[styles.typeBadge, { backgroundColor: getTypeColor(getCardType(card)) }]}>
                        <Text style={styles.typeBadgeText}>{getCardType(card)}</Text>
                      </View>
                    </View>
                  </View>
                  <View style={styles.cardActions}>
                    <TouchableOpacity
                      style={[styles.cardActionBtn, { backgroundColor: colors.surfaceLight }]}
                      onPress={() => shareCard(card.slug)}
                    >
                      <Ionicons name="share" size={18} color={colors.primary} />
                    </TouchableOpacity>
                  </View>
                </View>
                {card.description && (
                  <Text style={[styles.cardDescription, { color: colors.textMuted }]}>{card.description}</Text>
                )}
                <View style={styles.cardFooter}>
                  <Text style={[styles.cardMeta, { color: colors.textMuted }]}>
                    {card.is_active !== false ? 'Active' : 'Inactive'}
                  </Text>
                  <Text style={[styles.cardMeta, { color: colors.textMuted }]}>
                    Updated {card.updated_at ? new Date(card.updated_at).toLocaleDateString() : ''}
                  </Text>
                </View>
              </TouchableOpacity>
            ))
          )}
        </>
      ) : (
        <>
          <Text style={[styles.sectionTitle, { color: colors.text }]}>My QR Codes</Text>
          {qrs.length === 0 ? (
            <View style={styles.emptyState}>
              <Ionicons name="qr-code-outline" size={64} color={colors.textMuted} />
              <Text style={[styles.emptyTitle, { color: colors.text }]}>No QR codes yet</Text>
              <Text style={[styles.emptySubtitle, { color: colors.textMuted }]}>
                Create QR codes from the FunnelSwift web dashboard
              </Text>
            </View>
          ) : (
            qrs.map(qr => (
              <View
                key={qr.id}
                style={[styles.card, { backgroundColor: colors.surface }]}
              >
                <View style={styles.cardRow}>
                  <View style={styles.cardIcon}>
                    <Ionicons name="qr-code" size={24} color={colors.primary} />
                  </View>
                  <View style={styles.cardInfo}>
                    <Text style={[styles.cardName, { color: colors.text }]}>{qr.name}</Text>
                    <Text style={[styles.cardType, { color: colors.textMuted }]}>
                      {qr.card_title || 'Kinetic Card'}{typeof qr.download_count === 'number'
                        ? ` • ${qr.download_count} ${qr.download_count === 1 ? 'scan' : 'scans'}`
                        : ''}
                    </Text>
                  </View>
                </View>
                {qr.id && (
                  <View style={styles.qrPreviewRow}>
                    <TouchableOpacity
                      onPress={() => setFullscreenQr(`https://funnelswift.net/api/v1/kinetic/qr/${qr.id}/png`)}
                      activeOpacity={0.7}
                    >
                      <Image
                        source={{ uri: `https://funnelswift.net/api/v1/kinetic/qr/${qr.id}/svg` }}
                        style={styles.qrPreview}
                        resizeMode="contain"
                      />
                    </TouchableOpacity>
                    <View style={styles.qrActions}>
                      <TouchableOpacity
                        style={[styles.qrActionBtn, { backgroundColor: colors.primary }]}
                        onPress={() =>
                          setFullscreenQr(`https://funnelswift.net/api/v1/kinetic/qr/${qr.id}/png`)
                        }
                      >
                        <Ionicons name="scan" size={16} color="#fff" />
                        <Text style={styles.qrActionText}>Show QR</Text>
                      </TouchableOpacity>
                      <TouchableOpacity
                        style={[styles.qrActionBtn, { backgroundColor: colors.success }]}
                        onPress={() => {
                          const pngUrl = `https://funnelswift.net/api/v1/kinetic/qr/${qr.id}/png`;
                          if (Platform.OS === 'ios') {
                            // iOS can save to camera roll
                            Linking.openURL(pngUrl);
                            Alert.alert('QR Code', 'Image opened in browser. Save to your photos from there.');
                          } else {
                            // Android — trigger download via browser
                            Linking.openURL(pngUrl);
                            Alert.alert('QR Code', 'Image downloading. Save it as your screensaver from your gallery.');
                          }
                        }}
                      >
                        <Ionicons name="download" size={16} color="#fff" />
                        <Text style={styles.qrActionText}>Save</Text>
                      </TouchableOpacity>
                      <TouchableOpacity
                        style={[styles.qrActionBtn, { backgroundColor: colors.surfaceLight }]}
                        onPress={() => {
                          const url = `https://funnelswift.net/k/${qr.card_slug || 'qr'}`;
                          Share.share({ message: `Scan my QR: ${url}`, url });
                        }}
                      >
                        <Ionicons name="share" size={16} color={colors.text} />
                        <Text style={[styles.qrActionText, { color: colors.text }]}>Share</Text>
                      </TouchableOpacity>
                    </View>
                  </View>
                )}
              </View>
            ))
          )}
        </>
      )}

      {/* Fullscreen QR Modal */}
      <Modal
        visible={!!fullscreenQr}
        transparent
        animationType="fade"
        onRequestClose={() => setFullscreenQr(null)}
      >
        <TouchableOpacity
          style={styles.fullscreenOverlay}
          activeOpacity={1}
          onPress={() => setFullscreenQr(null)}
        >
          {fullscreenQr && (
            <Image
              source={{ uri: fullscreenQr }}
              style={styles.fullscreenQr}
              resizeMode="contain"
            />
          )}
          <Text style={styles.fullscreenHint}>Tap anywhere to close</Text>
        </TouchableOpacity>
      </Modal>
    </ScrollView>
  );
}

const { width } = Dimensions.get('window');

const styles = StyleSheet.create({
  container: { flex: 1, padding: 16 },
  typeRow: { flexDirection: 'row', marginTop: 4 },
  typeBadge: { paddingHorizontal: 8, paddingVertical: 2, borderRadius: 6 },
  typeBadgeText: { color: '#fff', fontSize: 10, fontWeight: '700' },
  tabRow: {
    flexDirection: 'row', gap: 8, marginBottom: 20,
    backgroundColor: '#1e2130', borderRadius: 10, padding: 4,
  },
  tab: {
    flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center',
    paddingVertical: 10, borderRadius: 8, gap: 6,
  },
  tabText: { fontSize: 14, fontWeight: '600' },
  sectionTitle: { fontSize: 18, fontWeight: '700', marginBottom: 16 },
  card: { padding: 14, borderRadius: 12, marginBottom: 10 },
  cardRow: { flexDirection: 'row', alignItems: 'center' },
  cardIcon: { width: 44, height: 44, borderRadius: 12, backgroundColor: '#5B4FFF20', justifyContent: 'center', alignItems: 'center', marginRight: 12 },
  cardInfo: { flex: 1 },
  cardName: { fontSize: 16, fontWeight: '600' },
  cardSlug: { fontSize: 13, marginTop: 2 },
  cardType: { fontSize: 12, marginTop: 2 },
  cardActions: { flexDirection: 'row', gap: 6 },
  cardActionBtn: { width: 36, height: 36, borderRadius: 10, justifyContent: 'center', alignItems: 'center' },
  cardDescription: { fontSize: 13, marginTop: 8, lineHeight: 18 },
  cardFooter: { flexDirection: 'row', justifyContent: 'space-between', marginTop: 10, paddingTop: 8, borderTopWidth: 1, borderTopColor: '#2e3245' },
  cardMeta: { fontSize: 11 },
  qrPreviewRow: { flexDirection: 'row', alignItems: 'center', marginTop: 12, paddingTop: 12, borderTopWidth: 1, borderTopColor: '#2e3245' },
  qrPreview: { width: 80, height: 80, borderRadius: 8, backgroundColor: '#fff', marginRight: 16 },
  qrActions: { flex: 1, gap: 8 },
  qrActionBtn: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', paddingVertical: 8, borderRadius: 8, gap: 4 },
  qrActionText: { color: '#fff', fontSize: 13, fontWeight: '500' },
  fullscreenOverlay: {
    flex: 1, backgroundColor: 'rgba(0,0,0,0.95)',
    justifyContent: 'center', alignItems: 'center',
  },
  fullscreenQr: {
    width: width * 0.8, height: width * 0.8,
    backgroundColor: '#fff',
    borderRadius: 16, padding: 16,
  },
  fullscreenHint: { color: '#64748b', fontSize: 14, marginTop: 32 },
  emptyState: { alignItems: 'center', paddingTop: 60 },
  emptyTitle: { fontSize: 18, fontWeight: '600', marginTop: 16 },
  emptySubtitle: { fontSize: 13, marginTop: 6, textAlign: 'center' },
  upgradeBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 18,
    paddingVertical: 10,
    borderRadius: 10,
    marginTop: 14,
  },
  upgradeBtnText: { color: '#fff', fontSize: 14, fontWeight: '600' },
});

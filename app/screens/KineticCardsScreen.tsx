import { useFocusEffect } from '@react-navigation/native';
import React, { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, Pressable, RefreshControl, ScrollView, Share, Text, View } from 'react-native';
import { cardLink, shortLink } from '../../lib/cardLink';
import * as http from '../../lib/http';
import { toQrItems } from '../../lib/qrItems';
import { makeStyles, useTheme } from '../../lib/theme';
import { openLink, openWebsite } from '../../lib/website';
import { Icon, type IconName } from '../components/Icon';
import { KineticThumb } from '../components/KineticThumb';
import { QrList, type QrItem } from '../components/QrCodes';
import { QuickCapture } from '../components/QuickCapture';
import { Card, Chip, EmptyState, ScreenTitle } from '../components/ui';

type Tab = 'cards' | 'qrs';

/** The API names the kind in `template_type`; older cards only show it in their first block. */
export function cardType(card: any): string {
  const t = String(card?.template_type || '').toLowerCase().replace(/[^a-z]/g, '');
  if (t.includes('business')) return 'Business Card';
  if (t.includes('popup') || t.includes('form')) return 'Pop-up Form';
  if (t.includes('mini') || t.includes('micro') || t.includes('landing')) return 'Mini Page';
  if (t.includes('thank')) return 'Thank You';
  if (t.includes('bio')) return 'Bio Link';
  let blocks: any = card?.layout_blocks;
  if (typeof blocks === 'string') { try { blocks = JSON.parse(blocks); } catch { blocks = null; } }
  const first = Array.isArray(blocks) ? blocks[0]?.type : '';
  if (first === 'business_card') return 'Business Card';
  if (first === 'hero' || first === 'features' || first === 'lead_form') return 'Mini Page';
  return 'Bio Link';
}

export default function KineticCardsScreen({ route }: any) {
  const s = useStyles();
  const { colors: c } = useTheme();
  const [tab, setTab] = useState<Tab>(route?.params?.tab === 'qrs' ? 'qrs' : 'cards');
  const [cards, setCards] = useState<any[] | null>(null);
  const [cardsError, setCardsError] = useState<{ text: string; plan: boolean } | null>(null);
  const [codes, setCodes] = useState<QrItem[] | null>(null);
  const [qrFailed, setQrFailed] = useState(false);
  const [pulling, setPulling] = useState(false);
  useEffect(() => { if (route?.params?.tab) setTab(route.params.tab === 'qrs' ? 'qrs' : 'cards'); }, [route?.params?.tab]);

  // Two separate reads: a plan limit on cards must not hide the QR codes.
  const loadCards = useCallback(async () => {
    try {
      const res: any = await http.getKineticCards();
      setCards(Array.isArray(res) ? res : res?.cards || res?.data || []);
      setCardsError(null);
    } catch (e: any) {
      const plan = e?.status === 402;
      setCardsError({ plan, text: plan ? 'Your current plan does not include Kinetic Cards. Plans are on the website.' : 'Check your signal, then try again.' });
      if (plan) setCards(null);
    }
  }, []);
  const loadQr = useCallback(async () => {
    try { setCodes(toQrItems(await http.getKineticQrCodes())); setQrFailed(false); } catch { setQrFailed(true); }
  }, []);
  useFocusEffect(useCallback(() => { void loadCards(); void loadQr(); }, [loadCards, loadQr]));
  const pull = async () => { setPulling(true); await Promise.all([loadCards(), loadQr()]); setPulling(false); };

  const tabs: [Tab, string, IconName][] = [['cards', 'Cards', 'bolt'], ['qrs', 'QR codes', 'qr']];
  return (
    <View style={s.screen}>
      <ScrollView contentContainerStyle={s.content} refreshControl={<RefreshControl refreshing={pulling} onRefresh={pull} tintColor={c.t2} colors={[c.accent]} />}>
        <ScreenTitle title="Kinetic" />
        <View style={s.seg} accessibilityRole="tablist">
          {tabs.map(([key, label, icon]) => (
            <Pressable key={key} onPress={() => setTab(key)} accessibilityRole="tab" accessibilityState={{ selected: tab === key }} style={[s.segBtn, tab === key && s.segOn]}>
              <Icon name={icon} size={16} color={tab === key ? c.accent2 : c.t2} /><Text style={[s.segText, tab === key && { color: c.t1 }]}>{label}</Text>
            </Pressable>
          ))}
        </View>

        {tab === 'qrs' ? <QrList codes={codes} failed={qrFailed} onRetry={loadQr} onCreate={openWebsite} />
          : cards?.length ? cards.map(card => {
            const type = cardType(card), title = card.title || card.name || 'Untitled card', on = card.is_active !== false;
            const link = cardLink(card, card.slug);
            return (
              <Card key={card.id} style={s.card}>
                <Pressable onPress={() => { if (link) openLink(link); }} disabled={!link} accessibilityRole="button" accessibilityLabel={`Open ${title}`} style={({ pressed }) => [s.open, pressed && s.pressed]}>
                  <KineticThumb type={type} color={c.accent} />
                  <View style={s.meta}>
                    <Text style={s.title} numberOfLines={2}>{title}</Text>
                    {link ? <Text style={s.sub} numberOfLines={1}>{shortLink(link)}</Text> : null}
                    <View style={s.chips}><Chip label={type} /><Chip label={on ? 'Active' : 'Inactive'} tone={on ? 'ok' : 'plain'} dot={on} /></View>
                    {card.updated_at ? <Text style={s.date}>Updated {new Date(card.updated_at).toLocaleDateString()}</Text> : null}
                  </View>
                </Pressable>
                {link ? <Pressable onPress={() => { Share.share({ message: `Check out my page!\n${link}` }).catch(() => {}); }} hitSlop={6}
                  accessibilityRole="button" accessibilityLabel={`Share ${title}`} style={({ pressed }) => [s.share, pressed && s.pressed]}><Icon name="share" color={c.accent2} /></Pressable> : null}
              </Card>
            );
          })
          : cardsError ? <EmptyState icon="bolt" title={cardsError.plan ? 'Cards are not in your plan' : "Couldn't load your cards"} body={cardsError.text}
              action={cardsError.plan ? 'Open website' : 'Try again'} onAction={cardsError.plan ? openWebsite : () => { void loadCards(); }} />
          : cards ? <EmptyState icon="bolt" title="No cards yet" body="Make a card on the website and it shows up here." action="Create on the website" onAction={openWebsite} />
          : <ActivityIndicator color={c.accent2} style={s.wait} accessibilityLabel="Loading cards" />}
      </ScrollView>
      <QuickCapture />
    </View>
  );
}

const useStyles = makeStyles(c => ({
  screen: { flex: 1, backgroundColor: c.bg },
  content: { paddingHorizontal: 20, paddingTop: 8, paddingBottom: 20 },
  pressed: { opacity: 0.7 },
  wait: { marginTop: 60 },
  seg: { flexDirection: 'row', backgroundColor: c.s3, borderRadius: 14, padding: 4, marginTop: 14, marginBottom: 14 },
  segBtn: { flex: 1, minHeight: 44, borderRadius: 10, borderWidth: 1, borderColor: 'transparent', flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6 },
  segOn: { backgroundColor: c.s1, borderColor: c.accentLine },
  segText: { fontSize: 14, fontWeight: '600', color: c.t2 },
  card: { flexDirection: 'row', alignItems: 'center', padding: 12, gap: 10, marginBottom: 10 },
  open: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 14, minWidth: 0 },
  meta: { flex: 1, minWidth: 0 },
  title: { fontSize: 15, lineHeight: 20, fontWeight: '600', color: c.t1 },
  sub: { fontSize: 13, color: c.t2, marginTop: 2 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 8 },
  date: { fontSize: 12, color: c.t3, marginTop: 6 },
  share: { width: 44, height: 44, borderRadius: 12, backgroundColor: c.s2, borderWidth: 1, borderColor: c.line, alignItems: 'center', justifyContent: 'center' },
}));

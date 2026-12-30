import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, AppState, Pressable, RefreshControl, ScrollView, Text, View } from 'react-native';
import { fetchCampaigns, type Campaign, type CampaignList, type CampaignSource } from '../../lib/campaigns';
import { makeStyles, useTheme } from '../../lib/theme';
import { openLink, openWebsite, SIGN_UP_URL } from '../../lib/website';
import { Icon } from '../components/Icon';
import { Button, Card, Chip, LinkButton, ScreenTitle } from '../components/ui';

const SOURCES: { source: CampaignSource; mark: string; name: string; sub: string; invite: string; points: string[] }[] = [
  { source: 'incentiveswift', mark: 'IS', name: 'IncentiveSwift', sub: 'Gift and reward offers',
    invite: 'Give leads a reason to say yes', points: ['Text a lead a gift or reward link', 'It goes out from your own phone number'] },
  { source: 'respondr', mark: 'MR', name: 'MissedCall Respondr', sub: 'Text-in campaigns',
    invite: 'Turn every lead into a text conversation', points: ['Text a lead one keyword to join your follow-up', 'Missed calls get a text back', 'Leads join by texting you first'] },
];

type State = { status: 'loading' | 'error' | 'ready'; list?: CampaignList };

/** A provider's list stays expanded while short; past this many campaigns it starts collapsed
 *  so a workspace with lots of campaigns never fills the screen. */
const EXPAND_LIMIT = 3;

export function CampaignsView({ onBack, onOpen }: { onBack: () => void; onOpen: (c: Campaign) => void }) {
  const s = useStyles();
  const { colors: c } = useTheme();
  const [state, setState] = useState<Record<CampaignSource, State>>({ incentiveswift: { status: 'loading' }, respondr: { status: 'loading' } });
  const [pulling, setPulling] = useState(false);
  const [toggled, setToggled] = useState<Partial<Record<CampaignSource, boolean>>>({});
  const alive = useRef(true);

  // collapsed unless the user has opened it; long lists start collapsed (saves the screen).
  const isOpen = (source: CampaignSource, count: number) => toggled[source] ?? count <= EXPAND_LIMIT;
  const toggle = (source: CampaignSource, count: number) => setToggled(p => ({ ...p, [source]: !isOpen(source, count) }));

  const load = useCallback(async (source: CampaignSource, quiet?: boolean) => {
    if (!quiet) setState(p => ({ ...p, [source]: { status: 'loading' } }));
    let next: State;
    try { next = { status: 'ready', list: await fetchCampaigns(source) }; } catch { next = { status: 'error' }; }
    // A quiet check that fails keeps the campaigns already on screen.
    if (alive.current) setState(p => (quiet && next.status === 'error' && p[source].status === 'ready' ? p : { ...p, [source]: next }));
  }, []);

  useEffect(() => {
    alive.current = true;
    SOURCES.forEach(x => { void load(x.source); });
    // Back from signing up or making a campaign: look again without being asked.
    const sub = AppState.addEventListener('change', st => { if (st === 'active') SOURCES.forEach(x => { void load(x.source, true); }); });
    return () => { alive.current = false; sub.remove(); };
  }, [load]);

  const refresh = async () => {
    setPulling(true);
    await Promise.all(SOURCES.map(x => load(x.source, true)));
    if (alive.current) setPulling(false);
  };

  return (
    <ScrollView style={s.screen} contentContainerStyle={s.content}
      refreshControl={<RefreshControl refreshing={pulling} onRefresh={refresh} tintColor={c.t2} colors={[c.accent]} />}>
      <Pressable onPress={onBack} style={s.back} hitSlop={8} accessibilityRole="button" accessibilityLabel="Back"><Icon name="back" color={c.t2} /><Text style={s.backText}>Back</Text></Pressable>
      <ScreenTitle title="Campaigns" sub="Pick a campaign and text it to a lead from your phone." />
      {SOURCES.map(x => {
        const { status, list } = state[x.source];
        return (
          <Card key={x.source} style={s.card}>
            <View style={s.head}>
              <View style={s.brand}><Text style={s.brandText}>{x.mark}</Text></View>
              <View style={s.flex}>
                <Text style={s.title}>{x.name}</Text>
                <Text style={s.sub}>{list?.respondrNumber ? `${x.sub} · ${list.respondrNumber}` : x.sub}</Text>
              </View>
              {status === 'ready' ? <Chip label={list!.connected ? 'Connected' : list!.needsReconnect ? 'Reconnect' : 'Not connected'} tone={list!.connected ? 'ok' : 'plain'} dot={list!.connected} /> : null}
              {status === 'ready' && list!.connected && list!.campaigns.length ? (
                <Pressable onPress={() => toggle(x.source, list!.campaigns.length)} hitSlop={10} accessibilityRole="button"
                  accessibilityLabel={isOpen(x.source, list!.campaigns.length) ? `Hide ${x.name} campaigns` : `Show ${x.name} campaigns`}
                  style={({ pressed }) => [s.chevronBtn, isOpen(x.source, list!.campaigns.length) && s.chevronOpen, pressed && s.pressed]}>
                  <Icon name="chevron" size={18} color={c.t2} />
                </Pressable>
              ) : null}
            </View>

            {status === 'loading' ? <ActivityIndicator color={c.accent2} style={s.wait} accessibilityLabel={`Loading ${x.name}`} /> : null}
            {status === 'error' ? <View style={s.note}><Text style={s.sub}>{`Couldn't load ${x.name} campaigns.`}</Text><Button kind="ghost" label="Try again" onPress={() => { void load(x.source); }} /></View> : null}

            {status === 'ready' && list!.connected && !list!.campaigns.length ? (
              <View style={s.note}><Text style={s.sub}>{`This workspace has no active ${x.name} campaigns yet. New ones show up here by themselves.`}</Text><Button kind="ghost" label="Check again" onPress={() => { void load(x.source); }} /></View>
            ) : null}
            {status === 'ready' && list!.connected && list!.campaigns.length ? (
              isOpen(x.source, list!.campaigns.length) ? (
                <View style={s.list}>
                  {list!.campaigns.map((k, i) => (
                    <View key={k.id} style={[s.item, i > 0 && s.itemLine]}>
                      <View style={s.flex}>
                        <Text style={s.itemTitle}>{k.name}</Text>
                        <Text style={s.sub}>{k.keyword ? <Text style={s.kw}>{k.keyword}</Text> : null}{k.keyword && k.summary ? ' · ' : ''}{k.summary}</Text>
                      </View>
                      <Pressable onPress={() => onOpen(k)} accessibilityRole="button" accessibilityLabel={`Text ${k.name}`} hitSlop={6} style={({ pressed }) => [s.text, pressed && s.pressed]}>
                        <Icon name="message" size={15} color={c.onAccent} /><Text style={s.textLabel}>Text</Text>
                      </Pressable>
                    </View>
                  ))}
                </View>
              ) : (
                <Pressable onPress={() => toggle(x.source, list!.campaigns.length)} accessibilityRole="button"
                  accessibilityLabel={`Show ${list!.campaigns.length} ${x.name} campaigns`}
                  style={({ pressed }) => [s.collapsedRow, pressed && s.pressed]}>
                  <Text style={s.sub}>{`${list!.campaigns.length} campaigns`}</Text>
                  <Text style={s.showAll}>Show all</Text>
                </Pressable>
              )
            ) : null}
            {x.source === 'respondr' && status === 'ready' && list!.connected && list!.campaigns.length && isOpen(x.source, list!.campaigns.length) ? (
              <Text style={s.how}>Your phone sends the keyword. The lead texts it back to your Respondr number, and that reply starts the campaign.</Text>
            ) : null}

            {status === 'ready' && list!.needsReconnect ? (
              <View style={s.note}><Text style={s.sub}>{`${x.name} stopped accepting this connection. Reconnect it to see your campaigns.`}</Text><Button label={`Reconnect ${x.name}`} onPress={openWebsite} /></View>
            ) : null}
            {status === 'ready' && !list!.connected && !list!.needsReconnect ? (
              <View style={s.invite}>
                <Text style={s.title}>{x.invite}</Text>
                {x.points.map(p => <View key={p} style={s.point}><Icon name="check" size={16} color={c.accent2} /><Text style={s.pointText}>{p}</Text></View>)}
                <Button label="Sign up free" onPress={() => openLink(SIGN_UP_URL[x.source])} style={s.connect} />
                <View style={s.have}><LinkButton label={`I already have ${x.name}`} onPress={openWebsite} /></View>
              </View>
            ) : null}
          </Card>
        );
      })}
    </ScrollView>
  );
}

export default function CampaignsScreen({ navigation, route }: any) {
  return <CampaignsView onBack={() => navigation.goBack()} onOpen={campaign => navigation.navigate('CampaignSend', { campaign, lead: route?.params?.lead })} />;
}

const useStyles = makeStyles(c => ({
  flex: { flex: 1, minWidth: 0 },
  screen: { flex: 1, backgroundColor: c.bg },
  content: { paddingHorizontal: 20, paddingTop: 8, paddingBottom: 24 },
  back: { flexDirection: 'row', alignItems: 'center', gap: 4, alignSelf: 'flex-start', minHeight: 32 },
  backText: { fontSize: 15, fontWeight: '600', color: c.t2 },
  pressed: { opacity: 0.7 },
  card: { padding: 16, marginTop: 14 },
  head: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  brand: { width: 40, height: 40, borderRadius: 12, backgroundColor: c.brandBg, alignItems: 'center', justifyContent: 'center' },
  brandText: { fontSize: 15, fontWeight: '800', color: c.accentInk },
  title: { fontSize: 15, fontWeight: '700', color: c.t1 },
  sub: { fontSize: 13, lineHeight: 18, color: c.t2 },
  wait: { marginVertical: 24 },
  note: { gap: 12, marginTop: 14 },
  list: { marginTop: 14, borderTopWidth: 1, borderTopColor: c.line },
  item: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 12 },
  itemLine: { borderTopWidth: 1, borderTopColor: c.line },
  itemTitle: { fontSize: 14.5, fontWeight: '600', color: c.t1 },
  kw: { fontSize: 12, fontWeight: '700', color: c.t1 },
  text: { flexDirection: 'row', alignItems: 'center', gap: 6, minHeight: 38, paddingHorizontal: 14, borderRadius: 10, backgroundColor: c.accent },
  textLabel: { fontSize: 13, fontWeight: '700', color: c.onAccent },
  how: { fontSize: 12.5, lineHeight: 18, color: c.t2, marginTop: 4 },
  chevronBtn: { padding: 4, marginLeft: -4 },
  chevronOpen: { transform: [{ rotate: '90deg' }] },
  collapsedRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 14, paddingTop: 12, borderTopWidth: 1, borderTopColor: c.line, minHeight: 44 },
  showAll: { fontSize: 13, fontWeight: '700', color: c.accent },
  invite: { marginTop: 14, padding: 16, borderRadius: 14, backgroundColor: c.accentTint, borderWidth: 1, borderStyle: 'dashed', borderColor: c.accentLine, gap: 8 },
  point: { flexDirection: 'row', gap: 8, alignItems: 'flex-start' },
  pointText: { flex: 1, fontSize: 13.5, lineHeight: 19, color: c.t1 },
  connect: { marginTop: 6 },
  have: { alignItems: 'center', paddingVertical: 8 },
}));

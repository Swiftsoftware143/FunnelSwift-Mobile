import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, AppState, Pressable, RefreshControl, ScrollView, Text, TextInput, View } from 'react-native';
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

/** How many campaigns a collapsed section peeks at. */
const PEEK = 2;

export function CampaignsView({ onBack, onOpen }: { onBack: () => void; onOpen: (c: Campaign) => void }) {
  const s = useStyles();
  const { colors: c } = useTheme();
  const [state, setState] = useState<Record<CampaignSource, State>>({ incentiveswift: { status: 'loading' }, respondr: { status: 'loading' } });
  const [pulling, setPulling] = useState(false);
  const [expanded, setExpanded] = useState<CampaignSource | null>(null);
  const [query, setQuery] = useState('');
  const alive = useRef(true);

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

  const openSection = (source: CampaignSource) => { setQuery(''); setExpanded(source); };
  const closeSection = () => { setQuery(''); setExpanded(null); };

  const row = (k: Campaign, i: number) => (
    <View key={k.id} style={[s.item, i > 0 && s.itemLine]}>
      <View style={s.flex}>
        <Text style={s.itemTitle}>{k.name}</Text>
        <Text style={s.sub}>{k.keyword ? <Text style={s.kw}>{k.keyword}</Text> : null}{k.keyword && k.summary ? ' · ' : ''}{k.summary}</Text>
      </View>
      <Pressable onPress={() => onOpen(k)} accessibilityRole="button" accessibilityLabel={`Text ${k.name}`} hitSlop={6} style={({ pressed }) => [s.text, pressed && s.pressed]}>
        <Icon name="message" size={15} color={c.onAccent} /><Text style={s.textLabel}>Text</Text>
      </Pressable>
    </View>
  );

  // ── Expanded: one provider, full screen, searchable ─────────────────────────────────────────
  if (expanded) {
    const x = SOURCES.find(v => v.source === expanded)!;
    const { status, list } = state[expanded];
    const all = status === 'ready' && list?.connected ? list.campaigns : [];
    const q = query.trim().toLowerCase();
    const shown = q ? all.filter(k => k.name.toLowerCase().includes(q)) : all;
    return (
      <ScrollView style={s.screen} contentContainerStyle={s.content}
        keyboardShouldPersistTaps="handled"
        refreshControl={<RefreshControl refreshing={pulling} onRefresh={refresh} tintColor={c.t2} colors={[c.accent]} />}>
        <Pressable onPress={closeSection} style={s.back} hitSlop={8} accessibilityRole="button" accessibilityLabel="Back to campaigns"><Icon name="back" color={c.t2} /><Text style={s.backText}>Campaigns</Text></Pressable>
        <ScreenTitle title={x.name} sub={list?.respondrNumber ? `${x.sub} · ${list.respondrNumber}` : x.sub} />
        {status === 'ready' ? (
          <View style={s.head}>
            <View style={s.flex} />
            <Chip label={list!.connected ? 'Connected' : list!.needsReconnect ? 'Reconnect' : 'Not connected'} tone={list!.connected ? 'ok' : 'plain'} dot={list!.connected} />
          </View>
        ) : null}

        {status === 'loading' ? <ActivityIndicator color={c.accent2} style={s.wait} accessibilityLabel={`Loading ${x.name}`} /> : null}
        {status === 'error' ? <View style={s.note}><Text style={s.sub}>{`Couldn't load ${x.name} campaigns.`}</Text><Button kind="ghost" label="Try again" onPress={() => { void load(x.source); }} /></View> : null}

        {status === 'ready' && list!.connected ? (
          <View style={s.search}>
            <Icon name="search" size={18} color={c.t3} />
            <TextInput style={s.input} value={query} onChangeText={setQuery} autoCorrect={false} returnKeyType="search"
              placeholder="Search campaigns" placeholderTextColor={c.t3} accessibilityLabel={`Search ${x.name} campaigns`} />
            {query ? <Pressable onPress={() => setQuery('')} hitSlop={12} accessibilityRole="button" accessibilityLabel="Clear search"><Icon name="close" size={16} color={c.t2} /></Pressable> : null}
          </View>
        ) : null}

        {status === 'ready' && list!.connected && !all.length ? (
          <View style={s.note}><Text style={s.sub}>{`This workspace has no active ${x.name} campaigns yet. New ones show up here by themselves.`}</Text><Button kind="ghost" label="Check again" onPress={() => { void load(x.source); }} /></View>
        ) : null}
        {status === 'ready' && list!.connected && all.length ? (
          shown.length ? (
            <View style={s.list}>
              {shown.map((k, i) => row(k, i))}
            </View>
          ) : (
            <View style={s.note}><Text style={s.sub}>{`No campaign matches "${query.trim()}".`}</Text><Button kind="ghost" label="Clear search" onPress={() => setQuery('')} /></View>
          )
        ) : null}
        {x.source === 'respondr' && status === 'ready' && list!.connected && all.length ? (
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
      </ScrollView>
    );
  }

  // ── Two collapsed sections, each peeking at its first campaigns ─────────────────────────────
  return (
    <ScrollView style={s.screen} contentContainerStyle={s.content}
      refreshControl={<RefreshControl refreshing={pulling} onRefresh={refresh} tintColor={c.t2} colors={[c.accent]} />}>
      <Pressable onPress={onBack} style={s.back} hitSlop={8} accessibilityRole="button" accessibilityLabel="Back"><Icon name="back" color={c.t2} /><Text style={s.backText}>Back</Text></Pressable>
      <ScreenTitle title="Campaigns" sub="Pick a campaign and text it to a lead from your phone." />
      {SOURCES.map(x => {
        const { status, list } = state[x.source];
        const connected = status === 'ready' && !!list?.connected;
        const camp = connected ? list!.campaigns : [];
        const peek = camp.slice(0, PEEK);
        const canOpen = connected && camp.length > 0;
        return (
          <Card key={x.source} style={s.card}>
            <Pressable onPress={canOpen ? () => openSection(x.source) : undefined} disabled={!canOpen}
              accessibilityRole={canOpen ? 'button' : undefined}
              accessibilityLabel={canOpen ? `Open ${x.name} campaigns, ${camp.length} available` : undefined}
              style={({ pressed }) => [s.head, pressed && canOpen && s.pressed]}>
              <View style={s.brand}><Text style={s.brandText}>{x.mark}</Text></View>
              <View style={s.flex}>
                <Text style={s.title}>{x.name}</Text>
                <Text style={s.sub}>{list?.respondrNumber ? `${x.sub} · ${list.respondrNumber}` : x.sub}</Text>
              </View>
              {status === 'ready' ? <Chip label={list!.connected ? 'Connected' : list!.needsReconnect ? 'Reconnect' : 'Not connected'} tone={list!.connected ? 'ok' : 'plain'} dot={list!.connected} /> : null}
              {canOpen ? <Icon name="chevron" size={18} color={c.t2} /> : null}
            </Pressable>

            {status === 'loading' ? <ActivityIndicator color={c.accent2} style={s.wait} accessibilityLabel={`Loading ${x.name}`} /> : null}
            {status === 'error' ? <View style={s.note}><Text style={s.sub}>{`Couldn't load ${x.name} campaigns.`}</Text><Button kind="ghost" label="Try again" onPress={() => { void load(x.source); }} /></View> : null}

            {status === 'ready' && list!.connected && !list!.campaigns.length ? (
              <View style={s.note}><Text style={s.sub}>{`This workspace has no active ${x.name} campaigns yet. New ones show up here by themselves.`}</Text><Button kind="ghost" label="Check again" onPress={() => { void load(x.source); }} /></View>
            ) : null}
            {canOpen ? (
              <>
                <View style={s.list}>{peek.map((k, i) => row(k, i))}</View>
                <Pressable onPress={() => openSection(x.source)} accessibilityRole="button"
                  accessibilityLabel={`Show all ${camp.length} ${x.name} campaigns`}
                  style={({ pressed }) => [s.collapsedRow, pressed && s.pressed]}>
                  <Text style={s.sub}>{camp.length > PEEK ? `All ${camp.length} campaigns` : 'Open campaigns'}</Text>
                  <Text style={s.showAll}>Show all</Text>
                </Pressable>
              </>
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
  head: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 44 },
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
  collapsedRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 0, paddingTop: 12, borderTopWidth: 1, borderTopColor: c.line, minHeight: 44 },
  showAll: { fontSize: 13, fontWeight: '700', color: c.accent },
  search: { flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 48, borderRadius: 12, backgroundColor: c.s1, borderWidth: 1, borderColor: c.line, paddingHorizontal: 12, marginTop: 10 },
  input: { flex: 1, fontSize: 15, color: c.t1, paddingVertical: 10 },
  invite: { marginTop: 14, padding: 16, borderRadius: 14, backgroundColor: c.accentTint, borderWidth: 1, borderStyle: 'dashed', borderColor: c.accentLine, gap: 8 },
  point: { flexDirection: 'row', gap: 8, alignItems: 'flex-start' },
  pointText: { flex: 1, fontSize: 13.5, lineHeight: 19, color: c.t1 },
  connect: { marginTop: 6 },
  have: { alignItems: 'center', paddingVertical: 8 },
}));

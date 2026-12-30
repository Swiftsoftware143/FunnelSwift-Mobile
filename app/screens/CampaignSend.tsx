import * as Clipboard from 'expo-clipboard';
import React, { useCallback, useEffect, useMemo, useReducer, useRef, useState } from 'react';
import { ActivityIndicator, AppState, BackHandler, FlatList, KeyboardAvoidingView, Platform, Pressable, ScrollView, Text, TextInput, View } from 'react-native';
import { fetchCampaignMessage, type Campaign } from '../../lib/campaigns';
import { readLeads, toPerson } from '../../lib/leadList';
import { cleanPhone, openMessages } from '../../lib/sms';
import { currentId, queueReducer, startQueue, type Queue, type QueueEvent } from '../../lib/smsQueue';
import { loadTexted, saveTexted } from '../../lib/texted';
import { makeStyles, useTheme } from '../../lib/theme';
import { Icon } from '../components/Icon';
import { SomeoneNew } from '../components/SomeoneNew';
import { Avatar, Button, Card, Chip, EmptyState, LinkButton, ScreenTitle, useToast } from '../components/ui';

export type Person = { id: string; name: string; company?: string; phone?: string | null; /** Event name or lead source */ event?: string; /** Also searched, never shown: the lead's tags */ keywords?: string };

type Props = {
  campaign: Campaign;
  people: Person[];
  /** Shown above the list: still loading, or not every lead could be read. */
  note?: string;
  /** Set when the user came from a lead's own page. */
  initialLeadId?: string;
  onBack: () => void;
};

type Msg = { status: 'loading' | 'error' | 'ready'; text?: string };
const BRAND = { incentiveswift: 'IncentiveSwift', respondr: 'MissedCall Respondr' };
const firstName = (p?: Person) => p?.name.trim().split(/\s+/)[0] || 'this person';

type QEvent = QueueEvent | { type: 'start'; ids: string[] } | { type: 'close' };
const reducer = (q: Queue | null, e: QEvent): Queue | null =>
  e.type === 'start' ? startQueue(e.ids) : e.type === 'close' ? null : q && queueReducer(q, e);

export function CampaignSendView({ campaign, people: listed, note, initialLeadId, onBack }: Props) {
  const s = useStyles();
  const { colors: c } = useTheme();
  const [toast, showToast] = useToast();
  /* People added here stay on top until the list from the server includes them. */
  const [added, setAdded] = useState<Person[]>([]);
  const [adding, setAdding] = useState<{ name: string } | null>(null);
  const people = useMemo(() => {
    const ids = new Set(added.map(p => p.id));
    return added.length ? [...added, ...listed.filter(p => !ids.has(p.id))] : listed;
  }, [added, listed]);
  const byId = useMemo(() => new Map(people.map(p => [p.id, p])), [people]);
  const [picked, setPicked] = useState<string[]>(() => {
    const p = initialLeadId ? byId.get(initialLeadId) : undefined;
    return p && cleanPhone(p.phone) ? [p.id] : [];
  });
  const [query, setQuery] = useState('');
  const [typing, setTyping] = useState(false);
  const [queue, send] = useReducer(reducer, null);

  /* ---- who was texted, kept on this phone ---- */
  const [saved, setSaved] = useState<Record<string, number>>({});
  const [marksReady, setMarksReady] = useState(false);
  useEffect(() => {
    let alive = true;
    void loadTexted(campaign.id).then(m => { if (alive) { setSaved(m); setMarksReady(true); } });
    return () => { alive = false; };
  }, [campaign.id]);
  const mark = useCallback((id: string, on: boolean) => {
    setSaved(prev => {
      const next = { ...prev };
      if (on) next[id] = Date.now(); else delete next[id];
      void saveTexted(campaign.id, next);
      return next;
    });
  }, [campaign.id]);

  /* ---- messages: fetched once per lead, only when that lead is on screen ---- */
  const [msgs, setMsgs] = useState<Record<string, Msg>>({});
  const asked = useRef(new Set<string>());
  const mounted = useRef(true);
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);
  const load = useCallback(async (id: string) => {
    asked.current.add(id);
    setMsgs(m => ({ ...m, [id]: { status: 'loading' } }));
    let msg: Msg;
    try { msg = { status: 'ready', text: await fetchCampaignMessage(campaign.id, id) }; }
    catch { msg = { status: 'error' }; }
    if (mounted.current) setMsgs(m => ({ ...m, [id]: msg }));
  }, [campaign.id]);

  const activeId = queue ? currentId(queue) : picked[0];
  const active = activeId ? byId.get(activeId) : undefined;
  const msg = activeId ? msgs[activeId] : undefined;
  useEffect(() => { if (activeId && !asked.current.has(activeId)) void load(activeId); }, [activeId, load]);

  /* ---- coming back from Messages moves to the next person ---- */
  const queueRef = useRef(queue);
  queueRef.current = queue;
  const wentAway = useRef(false);
  const opening = useRef(false);
  const returned = useCallback(() => {
    const q = queueRef.current;
    if (q?.phase !== 'away') return;
    wentAway.current = false;
    const id = currentId(q);
    if (id) mark(id, true);
    send({ type: 'returned' });
  }, [mark]);
  useEffect(() => {
    const sub = AppState.addEventListener('change', st => {
      // 'inactive' alone (a notification shade, an iOS prompt) doesn't count as leaving.
      if (st === 'background' && queueRef.current?.phase === 'away') wentAway.current = true;
      if (st === 'active' && wentAway.current) returned();
    });
    return () => sub.remove();
  }, [returned]);

  const open = async () => {
    if (!active || msg?.status !== 'ready' || opening.current || queue?.phase !== 'ready') return;
    opening.current = true;
    wentAway.current = false;
    send({ type: 'opened' });
    try { await openMessages(active.phone ?? '', msg.text!); }
    catch { send({ type: 'openFailed' }); showToast("Couldn't open Messages. Copy the message instead."); }
    finally { opening.current = false; }
  };

  /* One person picked: same steps, but the first tap opens Messages right away. */
  const autoOpen = useRef(false);
  const startWith = (ids: string[]) => { autoOpen.current = ids.length === 1; send({ type: 'start', ids }); };
  useEffect(() => { if (queue?.phase === 'ready' && autoOpen.current) { autoOpen.current = false; void open(); } });

  const undo = () => { const q = queue; const last = q?.texted[q.texted.length - 1]; if (last) mark(last, false); send({ type: 'undo' }); };
  const finish = () => { send({ type: 'close' }); setPicked([]); };

  const goBack = useCallback(() => {
    const q = queueRef.current;
    if (!q) return onBack();
    if (q.phase === 'finished') { send({ type: 'close' }); setPicked([]); } else send({ type: 'stop' });
  }, [onBack]);
  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => { goBack(); return true; });
    return () => sub.remove();
  }, [goBack]);

  /* ---- copy ---- */
  const [copied, setCopied] = useState(false);
  const copyTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => () => clearTimeout(copyTimer.current), []);
  useEffect(() => { setCopied(false); }, [activeId]);
  const copy = async () => {
    if (msg?.status !== 'ready') return;
    try {
      await Clipboard.setStringAsync(msg.text!);
      setCopied(true);
      clearTimeout(copyTimer.current);
      copyTimer.current = setTimeout(() => setCopied(false), 1800);
    } catch { showToast("Couldn't copy the message."); }
  };

  const bubble = (
    <View style={s.msg}>
      <View style={s.msgHead}>
        <Text style={s.label}>{active ? `Message for ${firstName(active)}` : 'Message'}</Text>
        {msg?.status === 'ready' ? <Text style={[s.tap, copied && { color: c.okInk }]} accessibilityLiveRegion="polite">{copied ? 'Copied' : 'Tap to copy'}</Text> : null}
      </View>
      {!activeId ? <Text style={s.sub}>Pick someone to see their message.</Text>
        : msg?.status === 'ready' ? (
          <Pressable onPress={copy} accessibilityRole="button" accessibilityLabel={`Copy message: ${msg.text}`} style={({ pressed }) => [s.bubble, pressed && s.pressed]}>
            <Text style={s.bubbleText} numberOfLines={queue ? undefined : 4}>{msg.text}</Text>
          </Pressable>
        ) : msg?.status === 'error' ? (
          <View style={s.msgErr}><Text style={[s.sub, s.flex]}>{"Couldn't get this message."}</Text><LinkButton label="Try again" onPress={() => { void load(activeId); }} /></View>
        ) : <Text style={s.sub}>Getting the message…</Text>}
    </View>
  );
  const copyButton = <Button kind="ghost" icon={copied ? 'check' : 'copy'} label={copied ? 'Copied' : 'Copy message'} onPress={copy} disabled={msg?.status !== 'ready'} />;
  const header = (
    <>
      <Pressable onPress={goBack} style={s.back} hitSlop={8} accessibilityRole="button" accessibilityLabel="Back"><Icon name="back" color={c.t2} /><Text style={s.backText}>{queue && queue.phase !== 'finished' ? 'Stop' : 'Back'}</Text></Pressable>
      <ScreenTitle title={campaign.name} sub={campaign.keyword ? `${BRAND[campaign.source]} · Keyword ${campaign.keyword}` : BRAND[campaign.source]} />
    </>
  );

  /* ================= finished ================= */
  if (queue?.phase === 'finished') {
    const n = queue.texted.length, left = queue.ids.length - n - queue.skipped.length;
    const names = queue.texted.map(id => byId.get(id)?.name).filter(Boolean) as string[];
    const lastWasTexted = !queue.stopped && queue.texted[n - 1] === queue.ids[queue.ids.length - 1];
    return (
      <View style={s.screen}>
        <ScrollView contentContainerStyle={s.pad}>
          {header}
          <Card style={s.done}>
            <View style={s.doneIcon}><Icon name="check" size={28} color={c.okInk} /></View>
            <Text style={s.doneTitle}>{`${n} of ${queue.ids.length} texted`}</Text>
            <Text style={[s.sub, s.center]}>{[queue.skipped.length ? `${queue.skipped.length} skipped` : '', left ? `${left} not reached` : ''].filter(Boolean).join(' · ') || 'Each person got their own text, not a group chat.'}</Text>
          </Card>
          {names.map((name, i) => <View key={`${name}${i}`} style={s.doneRow}><Text style={[s.name, s.flex]}>{name}</Text><Chip label="Texted" tone="ok" dot /></View>)}
          <Text style={[s.fine, s.center]}>Texted means you opened Messages for them. Your phone doesn't tell the app if a text was delivered.</Text>
          <Button label="Done" onPress={finish} style={s.gap} />
          {lastWasTexted ? <View style={s.linkRow}><LinkButton label={`I didn't send ${firstName(byId.get(queue.texted[n - 1]!))}'s`} onPress={undo} /></View> : null}
        </ScrollView>
        {toast}
      </View>
    );
  }

  /* ================= one by one ================= */
  if (queue) {
    const total = queue.ids.length, away = queue.phase === 'away';
    const prev = queue.ids[queue.at - 1];
    const prevTexted = prev && queue.texted[queue.texted.length - 1] === prev ? byId.get(prev) : undefined;
    return (
      <View style={s.screen}>
        <ScrollView contentContainerStyle={s.pad}>
          {header}
          <View style={s.progressHead} accessible accessibilityLabel={`Person ${queue.at + 1} of ${total}`}><Text style={s.count}>{`${queue.at + 1} of ${total}`}</Text><Text style={s.sub}>{`${queue.texted.length} texted`}</Text></View>
          <View style={s.track}><View style={[s.fill, { width: `${(queue.at / total) * 100}%` }]} /></View>
          {prevTexted && !away ? <View style={s.prev}><Text style={[s.sub, s.flex]}>{`${prevTexted.name} marked texted`}</Text><LinkButton label="I didn't send it" onPress={undo} /></View> : null}
          <Card style={s.person}>
            <Avatar name={active?.name ?? '?'} />
            <View style={s.flex}><Text style={s.name}>{active?.name}</Text><Text style={s.sub}>{active?.phone}</Text></View>
          </Card>
          {bubble}
          <View style={s.buttons}>
            {away ? <>
              <Text style={[s.sub, s.center]}>Press Send in Messages, then come back here.</Text>
              <Button label={`I texted ${firstName(active)}`} icon="check" onPress={returned} />
            </> : <Button label={`Open Messages for ${firstName(active)}`} icon="message" onPress={open} disabled={msg?.status !== 'ready'} />}
            <View style={s.pair}>
              <Button kind="ghost" label="Skip" onPress={() => send({ type: 'skip' })} style={s.flex} />
              <Button kind="ghost" label="Stop" onPress={() => send({ type: 'stop' })} style={s.flex} />
            </View>
            {copyButton}
          </View>
        </ScrollView>
        {toast}
      </View>
    );
  }

  /* ================= pick people ================= */
  const pickOnly = (id: string) => { setAdding(null); setQuery(''); setTyping(false); setPicked([id]); };
  const someoneNew = adding ? (
    <SomeoneNew initialName={adding.name} people={people} onClose={() => setAdding(null)}
      onAdded={p => { setAdded(a => [p, ...a]); pickOnly(p.id); }}
      onKnown={p => { pickOnly(p.id); showToast(`That number is already ${p.name}'s, so they're picked.`); }} />
  ) : null;
  if (!people.length) {
    return <View style={[s.screen, s.pad]}>{header}<EmptyState icon="leads" title="No leads to text yet" body="Add someone with a phone number and their message is ready to send." action="Add a person" onAction={() => setAdding({ name: '' })} />{someoneNew}{toast}</View>;
  }
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  const shown = people.filter(p => { const hay = `${p.name} ${p.company ?? ''} ${p.event ?? ''} ${p.keywords ?? ''}`.toLowerCase(); return words.every(w => hay.includes(w)); });
  // "Pick all" leaves out people already texted, so nobody gets it twice by accident.
  const pickable = shown.filter(p => cleanPhone(p.phone) && !saved[p.id]).map(p => p.id);
  const allOn = pickable.length > 0 && pickable.every(id => picked.includes(id));
  const toggle = (id: string) => setPicked(p => (p.includes(id) ? p.filter(x => x !== id) : [...p, id]));
  const toggleAll = () => setPicked(p => (allOn ? p.filter(id => !pickable.includes(id)) : [...new Set([...p, ...pickable])]));

  return (
    <KeyboardAvoidingView style={s.screen} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <View style={s.top}>
        {header}
        <View style={s.search}>
          <Icon name="search" size={18} color={c.t3} />
          <TextInput style={s.input} value={query} onChangeText={setQuery} onFocus={() => setTyping(true)} onBlur={() => setTyping(false)}
            placeholder="Search name, company or event" placeholderTextColor={c.t3} autoCorrect={false} returnKeyType="search" accessibilityLabel="Search people" />
          {query ? <Pressable onPress={() => setQuery('')} hitSlop={12} accessibilityRole="button" accessibilityLabel="Clear search"><Icon name="close" size={16} color={c.t2} /></Pressable> : null}
        </View>
        <View style={s.pickHead}><Text style={s.label}>{`${picked.length} picked`}</Text>{pickable.length && marksReady ? <LinkButton label={allOn ? 'Clear shown' : 'Pick all shown'} onPress={toggleAll} /> : null}</View>
        {note ? <Text style={s.note}>{note}</Text> : null}
      </View>
      <FlatList
        style={s.list} data={shown} keyExtractor={p => p.id} keyboardShouldPersistTaps="handled" contentContainerStyle={s.listPad}
        ListHeaderComponent={
          <Pressable onPress={() => setAdding({ name: !shown.length && /^[^\d@]+$/.test(query) ? query.trim() : '' })} accessibilityRole="button" accessibilityLabel="Add a person" style={({ pressed }) => [s.row, pressed && s.pressed]}>
            <Icon name="plus" size={24} color={c.accent2} />
            <View style={s.flex}><Text style={[s.name, { color: c.accent2 }]}>Add a person</Text><Text style={s.sub}>Save them as a lead and text them now</Text></View>
          </Pressable>
        }
        ListEmptyComponent={<View style={s.none}><Text style={s.sub}>{`No one matches "${query}".`}</Text><Button kind="ghost" label="Clear search" onPress={() => setQuery('')} /></View>}
        renderItem={({ item: p }) => {
          const on = picked.includes(p.id), ok = !!cleanPhone(p.phone);
          const sub = [p.company, ok ? p.event : 'No phone number'].filter(Boolean).join(' · ');
          return (
            <Pressable onPress={() => toggle(p.id)} disabled={!ok} accessibilityRole="checkbox" accessibilityState={{ checked: on, disabled: !ok }}
              accessibilityLabel={`${p.name}, ${sub}${saved[p.id] ? ', texted' : ''}`} style={({ pressed }) => [s.row, !ok && s.dim, pressed && s.pressed]}>
              <View style={[s.tick, on && s.tickOn]}>{on ? <Icon name="check" size={14} color={c.onAccent} /> : null}</View>
              <View style={s.flex}><Text style={s.name} numberOfLines={1}>{p.name}</Text>{sub ? <Text style={s.sub} numberOfLines={1}>{sub}</Text> : null}</View>
              {saved[p.id] ? <Chip label="Texted" tone="ok" dot /> : null}
            </Pressable>
          );
        }}
      />
      {typing ? null : (
        <View style={s.panel}>
          {bubble}
          {picked.length > 1 ? <Text style={s.fine}>Each person gets their own message, one at a time.</Text> : null}
          <View style={s.buttonsTight}>
            {picked.length > 1
              ? <Button icon="message" label={`Send one by one (${picked.length})`} onPress={() => startWith(picked)} />
              : <Button icon="message" label={picked.length ? 'Open in Messages' : 'Pick someone to text'} disabled={!picked.length || msg?.status !== 'ready'} onPress={() => startWith(picked)} />}
            {picked.length ? copyButton : null}
          </View>
        </View>
      )}
      {someoneNew}
      {toast}
    </KeyboardAvoidingView>
  );
}

const MAX_PAGES = 30;

/** Reads the leads and hands them to the view as they arrive. */
export default function CampaignSendScreen({ navigation, route }: any) {
  const s = useStyles();
  const { colors: c } = useTheme();
  const { campaign, lead } = route.params as { campaign: Campaign; lead?: any };
  const [people, setPeople] = useState<Person[] | null>(lead?.id ? [toPerson(lead)] : null);
  const [status, setStatus] = useState<'loading' | 'done' | 'capped' | 'failed'>('loading');
  const run = useRef(0);

  const load = useCallback(async () => {
    const mine = ++run.current;
    setStatus('loading');
    const show = (leads: any[]) => {
      if (mine !== run.current) return;
      const rest = leads.map(toPerson).filter(p => p.id !== String(lead?.id));
      setPeople(lead?.id ? [toPerson(lead), ...rest] : rest);
    };
    try {
      const all = await readLeads(MAX_PAGES, undefined, show);
      if (mine === run.current) setStatus(all.capped ? 'capped' : 'done');
    } catch { if (mine === run.current) setStatus('failed'); }
  }, [lead]);
  useEffect(() => { void load(); return () => { run.current++; }; }, [load]);

  if (!people) {
    return status === 'failed'
      ? <View style={[s.screen, s.pad]}><EmptyState icon="alert" title="Couldn't load your leads" body="Check your signal, then try again." action="Try again" onAction={() => { void load(); }} /></View>
      : <View style={[s.screen, s.wait]}><ActivityIndicator color={c.accent2} accessibilityLabel="Loading leads" /></View>;
  }
  return (
    <CampaignSendView campaign={campaign} people={people} initialLeadId={lead?.id ? String(lead.id) : undefined}
      note={status === 'loading' ? 'Loading more people…' : status === 'capped' ? `Showing your newest ${people.length} leads.` : status === 'failed' ? 'Some leads could not be loaded. Go back and open this again.' : undefined}
      onBack={() => navigation.goBack()} />
  );
}

const useStyles = makeStyles(c => ({
  flex: { flex: 1, minWidth: 0 },
  center: { textAlign: 'center' },
  screen: { flex: 1, backgroundColor: c.bg },
  pad: { paddingHorizontal: 20, paddingTop: 8, paddingBottom: 32 },
  top: { paddingHorizontal: 20, paddingTop: 8 },
  pressed: { opacity: 0.7 },
  dim: { opacity: 0.6 },
  back: { flexDirection: 'row', alignItems: 'center', gap: 4, alignSelf: 'flex-start', minHeight: 32 },
  backText: { fontSize: 15, fontWeight: '600', color: c.t2 },
  sub: { fontSize: 13, lineHeight: 18, color: c.t2 },
  fine: { fontSize: 12.5, lineHeight: 18, color: c.t2, marginTop: 8 },
  name: { fontSize: 15, fontWeight: '600', color: c.t1 },
  label: { fontSize: 13, fontWeight: '600', color: c.t2 },
  search: { flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 48, borderRadius: 12, backgroundColor: c.s1, borderWidth: 1, borderColor: c.line, paddingHorizontal: 12, marginTop: 14 },
  input: { flex: 1, fontSize: 15, color: c.t1, paddingVertical: 10 },
  pickHead: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', minHeight: 40 },
  note: { fontSize: 12.5, color: c.t2, marginBottom: 8 },
  wait: { flex: 1, justifyContent: 'center' },
  list: { flex: 1, borderTopWidth: 1, borderTopColor: c.line, backgroundColor: c.s1 },
  listPad: { paddingBottom: 8 },
  none: { padding: 20, gap: 12 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 58, paddingHorizontal: 20, paddingVertical: 9, borderBottomWidth: 1, borderBottomColor: c.line },
  tick: { width: 24, height: 24, borderRadius: 7, borderWidth: 2, borderColor: c.t3, alignItems: 'center', justifyContent: 'center' },
  tickOn: { backgroundColor: c.accent, borderColor: c.accent },
  panel: { paddingHorizontal: 20, paddingBottom: 14, borderTopWidth: 1, borderTopColor: c.line, backgroundColor: c.bg },
  msg: { marginTop: 12 },
  msgHead: { flexDirection: 'row', justifyContent: 'space-between', marginBottom: 6 },
  msgErr: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  tap: { fontSize: 13, fontWeight: '600', color: c.accent2 },
  bubble: { backgroundColor: c.accentTint, borderRadius: 16, borderBottomRightRadius: 4, paddingHorizontal: 14, paddingVertical: 11 },
  bubbleText: { fontSize: 14.5, lineHeight: 20, color: c.t1 },
  buttons: { gap: 10, marginTop: 18 },
  buttonsTight: { gap: 8, marginTop: 12 },
  pair: { flexDirection: 'row', gap: 10 },
  progressHead: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline', marginTop: 18 },
  count: { fontSize: 17, fontWeight: '700', color: c.t1 },
  track: { height: 6, borderRadius: 3, backgroundColor: c.s3, marginTop: 6, overflow: 'hidden' },
  fill: { height: 6, backgroundColor: c.accent },
  prev: { flexDirection: 'row', alignItems: 'center', gap: 10, marginTop: 12 },
  person: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 12, marginTop: 14 },
  done: { alignItems: 'center', padding: 22, marginTop: 18 },
  doneIcon: { width: 60, height: 60, borderRadius: 20, backgroundColor: c.okTint, alignItems: 'center', justifyContent: 'center', marginBottom: 12 },
  doneTitle: { fontSize: 19, fontWeight: '700', color: c.t1, marginBottom: 4 },
  doneRow: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 10, paddingHorizontal: 4 },
  gap: { marginTop: 18 },
  linkRow: { alignItems: 'center', marginTop: 16 },
}));

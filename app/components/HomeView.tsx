import React, { useMemo } from 'react';
import { ActivityIndicator, Pressable, ScrollView, Text, View } from 'react-native';
import { leadStats, timeAgo, type StatLead } from '../../lib/leadStats';
import { makeStyles, useTheme } from '../../lib/theme';
import { Icon, type IconName } from './Icon';
import { Avatar, Card, EmptyState, LinkButton, Row, ScreenTitle, Section } from './ui';

export type HomeLead = StatLead & { name: string; source: string };
export type Notice = { id: string; text: string; detail?: string; action: string; onPress: () => void };

const NONE: HomeLead[] = [];

type Props = {
  title: string;
  /** Every lead from at least the last 14 days, or null before the first read. The tiles and the list both use it. */
  leads: HomeLead[] | null;
  /** All-time count from the server when `leads` is only a page of them. */
  total?: number;
  /** True when there are more recent leads than were read: counts show a plus sign. */
  capped?: boolean;
  failed?: boolean; onRetry?: () => void;
  banner?: React.ReactNode; notices?: Notice[];
  onScan: () => void; onShowQr: () => void; onCampaign: () => void;
  onOpenLead: (id: string) => void; onSeeAll: () => void; onShare: () => void; onProfile: () => void;
  now?: Date;
};

export function HomeView({ title, leads: given, total, capped, failed, onRetry, banner, notices = [], now, ...on }: Props) {
  const leads = given ?? NONE;
  const s = useStyles();
  const { colors: c } = useTheme();
  const st = useMemo(() => leadStats(leads, now), [leads, now]);
  const all = Math.max(total ?? 0, leads.length);
  const diff = st.week - st.previousWeek;
  // Today's tile says N, so the list shows all N of today's leads, then fills to 3 with the latest.
  const list = st.recent.slice(0, Math.max(3, st.today));
  const max = Math.max(1, ...st.days.map(d => d.count));

  return (
    <ScrollView style={s.screen} contentContainerStyle={s.content}>
      <ScreenTitle title={title} right={<>
        <Pressable onPress={on.onShare} style={s.iconBtn} accessibilityRole="button" accessibilityLabel="Share the app"><Icon name="share" color={c.t2} /></Pressable>
        <Pressable onPress={on.onProfile} style={s.iconBtn} accessibilityRole="button" accessibilityLabel="Profile"><Icon name="user" color={c.t2} /></Pressable>
      </>} />

      <View style={s.quick}>
        <Quick main icon="scan" label="Scan card" sub="Card to lead" onPress={on.onScan} />
        <Quick icon="qr" label="Show QR" sub="Let them scan" onPress={on.onShowQr} />
        <Quick icon="campaign" label="Campaign" sub="Text a lead" onPress={on.onCampaign} />
      </View>

      {banner || notices.length ? (
        <View style={s.notices}>
          {banner}
          {notices.map(n => (
            <Card key={n.id} style={s.notice}>
              <Icon name="alert" color={c.warn} />
              <View style={s.noticeBody}><Text style={s.noticeText}>{n.text}</Text>{n.detail ? <Text style={s.noticeDetail}>{n.detail}</Text> : null}</View>
              <LinkButton label={n.action} onPress={n.onPress} />
            </Card>
          ))}
        </View>
      ) : null}

      {!given ? (failed
        ? <EmptyState icon="alert" title="Couldn't load your leads" body="Check your signal, then try again." action="Try again" onAction={() => onRetry?.()} />
        : <ActivityIndicator color={c.accent2} style={s.wait} accessibilityLabel="Loading leads" />) : <>
      <Section title="Your leads" action="See all" onAction={on.onSeeAll} />
      <Card style={s.pad}>
        <View style={s.nums}>
          <Num n={st.today} label="Today" first />
          <Num n={capped ? `${st.week}+` : st.week} label="Last 7 days" />
          <Num n={all} label="Total" />
        </View>
        {all > 0 ? <>
          <Text style={s.trendLabel}>
            {capped ? 'Leads by day' : diff === 0 ? 'Same as the 7 days before' : `${Math.abs(diff)} ${diff > 0 ? 'more' : 'fewer'} than the 7 days before`}
          </Text>
          <View style={s.trend} accessible accessibilityLabel={`Leads by day: ${st.days.map(d => `${d.label} ${d.count}`).join(', ')}`}>
            {st.days.map((d, i) => (
              <View key={i} style={s.day}>
                <Text style={s.dayCount}>{d.count || ''}</Text>
                <View style={[s.bar, { height: Math.max(4, (d.count / max) * 44) }, d.isToday && s.barToday]} />
                <Text style={s.dayText} numberOfLines={1}>{d.label}</Text>
              </View>
            ))}
          </View>
        </> : null}
      </Card>

      <Section title="Recent activity" action={list.length ? 'See all' : undefined} onAction={on.onSeeAll} />
      <Card>
        {list.length ? list.map((l, i) => (
          <Row key={l.id} first={i === 0} title={l.name} sub={[l.source, timeAgo(l.createdAt, now)].filter(Boolean).join(' · ')}
            left={<Avatar name={l.name} />} onPress={() => on.onOpenLead(l.id)} />
        )) : <EmptyState icon="leads" title="No leads yet" body="Your first scan shows up here." action="Scan your first card" onAction={on.onScan} />}
      </Card>
      </>}
    </ScrollView>
  );
}

function Quick({ main, icon, label, sub, onPress }: { main?: boolean; icon: IconName; label: string; sub: string; onPress: () => void }) {
  const s = useStyles();
  const { colors: c } = useTheme();
  return (
    <Pressable onPress={onPress} accessibilityRole="button" accessibilityLabel={label} style={({ pressed }) => [s.qa, main && s.qaMain, pressed && s.pressed]}>
      <View style={[s.qi, main && s.qiMain]}><Icon name={icon} color={main ? c.onAccent : c.accent2} /></View>
      <View>
        <Text style={[s.ql, main && { color: c.onAccent }]} numberOfLines={1} adjustsFontSizeToFit>{label}</Text>
        <Text style={[s.qs, main && { color: c.onAccentSoft }]} numberOfLines={2}>{sub}</Text>
      </View>
    </Pressable>
  );
}

function Num({ n, label, first }: { n: number | string; label: string; first?: boolean }) {
  const s = useStyles();
  return <View style={[s.num, !first && s.numLine]}><Text style={s.big}>{n}</Text><Text style={s.numLabel}>{label}</Text></View>;
}

const useStyles = makeStyles(c => ({
  screen: { flex: 1, backgroundColor: c.bg },
  content: { paddingHorizontal: 20, paddingTop: 8, paddingBottom: 24 },
  pad: { padding: 16 },
  wait: { marginTop: 60 },
  notices: { marginTop: 14, gap: 10 },
  notice: { flexDirection: 'row', alignItems: 'center', gap: 10, padding: 12 },
  noticeBody: { flex: 1 },
  noticeText: { fontSize: 14, lineHeight: 19, fontWeight: '600', color: c.t1 },
  noticeDetail: { fontSize: 13, lineHeight: 18, color: c.t2, marginTop: 2 },
  pressed: { opacity: 0.7 },
  iconBtn: { width: 44, height: 44, borderRadius: 12, backgroundColor: c.s1, borderWidth: 1, borderColor: c.line, alignItems: 'center', justifyContent: 'center' },
  quick: { flexDirection: 'row', gap: 10, marginTop: 18 },
  qa: { flex: 1, minHeight: 112, borderRadius: 16, padding: 12, justifyContent: 'space-between', gap: 14, backgroundColor: c.s1, borderWidth: 1, borderColor: c.line },
  qaMain: { flex: 1.2, backgroundColor: c.accent, borderColor: c.accent },
  qi: { width: 34, height: 34, borderRadius: 10, backgroundColor: c.accentTint, alignItems: 'center', justifyContent: 'center' },
  qiMain: { backgroundColor: c.onAccentTint },
  ql: { fontSize: 15, fontWeight: '700', color: c.t1 },
  qs: { fontSize: 12, color: c.t2, marginTop: 2 },
  nums: { flexDirection: 'row' },
  num: { flex: 1 },
  numLine: { borderLeftWidth: 1, borderLeftColor: c.line, paddingLeft: 14 },
  big: { fontSize: 26, fontWeight: '700', letterSpacing: -0.5, color: c.t1 },
  numLabel: { fontSize: 12, color: c.t2, marginTop: 2 },
  trendLabel: { fontSize: 13, color: c.t2, marginTop: 16 },
  trend: { flexDirection: 'row', alignItems: 'flex-end', gap: 8, marginTop: 8 },
  day: { flex: 1, alignItems: 'center', gap: 4 },
  dayCount: { fontSize: 11, color: c.t2 },
  bar: { width: '100%', borderRadius: 4, backgroundColor: c.s3 },
  barToday: { backgroundColor: c.accent },
  dayText: { fontSize: 11, color: c.t3 },
}));

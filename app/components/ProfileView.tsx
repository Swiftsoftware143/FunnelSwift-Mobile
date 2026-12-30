import React from 'react';
import { Image, ScrollView, Switch, Text, View } from 'react-native';
import { makeStyles, useTheme } from '../../lib/theme';
import type { UsageRow } from '../../lib/usage';
import { AppearancePicker } from './AppearancePicker';
import { Button, Card, Chip, IconTile, initials, LinkButton, Row, ScreenTitle } from './ui';

type Props = {
  name: string; email: string; plan?: string; role?: string;
  avatarUrl?: string | null;
  /** null when it could not be read: the card stays away instead of claiming a limit. */
  usage: { rows: UsageRow[]; headline: string; warn: boolean } | null;
  alertsOn: boolean; alertsBusy?: boolean; onToggleAlerts: (on: boolean) => void;
  /** Read only. null = the server didn't say. */
  coreSwiftSync: boolean | null;
  onAccount: () => void; onHelp: () => void; onSignOut: () => void;
  version: string; onCheckUpdates: () => void;
};

const LIMIT_TEXT = (u: UsageRow) =>
  u.state === 'unknown' ? '' : u.state === 'not-included' ? ' · not in this plan' : u.limit === null ? ' · unlimited' : ` · of ${u.limit}`;

export function ProfileView(p: Props) {
  const s = useStyles();
  const { colors: c } = useTheme();
  return (
    <ScrollView style={s.screen} contentContainerStyle={s.content}>
      <ScreenTitle title="Profile" />
      <Card style={s.head}>
        {p.avatarUrl ? <Image source={{ uri: p.avatarUrl }} style={s.avatar} /> : <View style={s.avatar}><Text style={s.avatarText}>{initials(p.name)}</Text></View>}
        <View style={s.flex}>
          <Text style={s.name}>{p.name}</Text>
          <Text style={s.sub} numberOfLines={1}>{p.email}</Text>
          <View style={s.chips}>{p.plan ? <Chip label={p.plan} tone="accent" /> : null}{p.role ? <Chip label={p.role} /> : null}</View>
        </View>
      </Card>

      {p.usage ? <Card style={s.usage}>
        <View style={s.usageHead}>
          <Text style={s.usageTitle}>Plan usage</Text>
        </View>
        <Text style={[s.sub, p.usage.warn && { color: c.warn }]}>{p.usage.headline}</Text>
        <View style={s.grid}>
          {p.usage.rows.map(u => (
            <View key={u.key} style={s.u}>
              <Text style={s.v}>{u.used}</Text>
              <Text style={s.k}>{u.label}{LIMIT_TEXT(u)}</Text>
            </View>
          ))}
        </View>
      </Card> : null}

      <Text style={s.group}>Appearance</Text>
      <AppearancePicker />

      <Text style={s.group}>Account</Text>
      <Card>
        <Row first title="Account" left={<IconTile name="user" />} onPress={p.onAccount} />
        <Row title="New lead alerts" sub="Email when a lead comes in" left={<IconTile name="bell" />} right={
          <Switch value={p.alertsOn} onValueChange={p.onToggleAlerts} disabled={p.alertsBusy} accessibilityLabel="New lead alerts"
            trackColor={{ true: c.accent, false: c.s3 }} thumbColor="#FFFFFF" ios_backgroundColor={c.s3} />} />
      </Card>
      <Card style={s.sync}>
        <Chip label={p.coreSwiftSync === null ? 'Unknown' : p.coreSwiftSync ? 'On' : 'Off'} tone={p.coreSwiftSync ? 'ok' : 'plain'} dot={!!p.coreSwiftSync} />
        <Text style={[s.sub, s.flex]}>Leads sync to CoreSwift. Connections are set on the website.</Text>
      </Card>

      <Text style={s.group}>Help</Text>
      <Card><Row first title="Help & support" left={<IconTile name="help" />} onPress={p.onHelp} /></Card>

      <Button kind="danger" icon="signOut" label="Sign out" onPress={p.onSignOut} style={s.out} />
      <View style={s.ver}><Text style={s.verText}>FunnelSwift Mobile v{p.version}</Text><LinkButton label="Check for updates" onPress={p.onCheckUpdates} /></View>
    </ScrollView>
  );
}

const useStyles = makeStyles(c => ({
  flex: { flex: 1, minWidth: 0 },
  screen: { flex: 1, backgroundColor: c.bg },
  content: { paddingHorizontal: 20, paddingTop: 8, paddingBottom: 32 },
  head: { flexDirection: 'row', alignItems: 'center', gap: 14, padding: 16, marginTop: 14 },
  avatar: { width: 56, height: 56, borderRadius: 28, backgroundColor: c.accent, alignItems: 'center', justifyContent: 'center' },
  avatarText: { fontSize: 20, fontWeight: '700', color: c.onAccent },
  name: { fontSize: 17, fontWeight: '700', color: c.t1 },
  sub: { fontSize: 13, lineHeight: 18, color: c.t2 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 8 },
  usage: { padding: 16, marginTop: 12 },
  usageHead: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, justifyContent: 'space-between', alignItems: 'center' },
  usageTitle: { fontSize: 15, fontWeight: '600', color: c.t1 },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 10, marginTop: 12 },
  u: { flexGrow: 1, flexBasis: '45%', backgroundColor: c.s2, borderRadius: 12, padding: 12 },
  v: { fontSize: 20, fontWeight: '700', color: c.t1 },
  k: { fontSize: 12, color: c.t2, marginTop: 2 },
  group: { fontSize: 13, fontWeight: '700', color: c.t2, marginTop: 22, marginBottom: 8, marginLeft: 4 },
  sync: { flexDirection: 'row', alignItems: 'center', gap: 10, padding: 14, marginTop: 12 },
  out: { marginTop: 22 },
  ver: { flexDirection: 'row', flexWrap: 'wrap', gap: 10, justifyContent: 'center', alignItems: 'center', marginTop: 18 },
  verText: { fontSize: 13, color: c.t2 },
}));

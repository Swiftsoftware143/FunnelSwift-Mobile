import React, { useCallback, useEffect, useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  FlatList,
  TouchableOpacity,
  RefreshControl,
  ActivityIndicator,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useTheme } from '../../lib/ThemeContext';
import * as http from '../../lib/http';

/**
 * The workspace's activity feed.
 *
 * WHY THIS SCREEN EXISTS (measured live 2026-12-10): `GET /api/v1/dashboard/activity` has been
 * served for months and the phone never called it, so a rep could see the leads but not what
 * HAPPENED to them — a capture arriving from a form, a teammate moving a lead through the
 * pipeline, a card page being published. The web dashboard has this table; the phone did not.
 *
 * The endpoint answers a bare array of rows with
 *   { id, tenant_id, user_id, action, entity_type, entity_id, metadata, created_at }
 * (measured 2026-12-10 against a probe workspace: 200, 2 rows, the capture present as
 * `action: "lead.created"` with `metadata.name`). Tenancy is enforced server-side — the route
 * scopes by the caller's own tenant — so this screen never filters, it only renders.
 *
 * A failed read keeps the rows already on screen and says so; it never paints "no activity",
 * which would read like a quiet workspace.
 */

type Activity = {
  id: string;
  action: string;
  entity_type: string | null;
  entity_id: string | null;
  user_id: string | null;
  metadata: Record<string, any> | null;
  created_at: string;
};

function human(value: string | null | undefined): string {
  if (!value) return '';
  const s = String(value).replace(/[_.]+/g, ' ').trim();
  return s.charAt(0).toUpperCase() + s.slice(1);
}

function relativeTime(iso: string): string {
  const then = new Date(iso).getTime();
  if (!Number.isFinite(then)) return '';
  const diff = Math.max(0, Date.now() - then);
  const mins = Math.floor(diff / 60000);
  if (mins < 1) return 'just now';
  if (mins < 60) return mins + 'm ago';
  const hours = Math.floor(mins / 60);
  if (hours < 24) return hours + 'h ago';
  const days = Math.floor(hours / 24);
  if (days < 7) return days + 'd ago';
  return new Date(iso).toLocaleDateString();
}

/** One row, said the way a rep would say it. Unknown actions fall back to their own words. */
function describe(row: Activity): { icon: keyof typeof Ionicons.glyphMap; title: string; sub: string } {
  const meta = row.metadata || {};
  const action = (row.action || '').toLowerCase();
  const name = typeof meta.name === 'string' ? meta.name : '';

  switch (action) {
    case 'lead.created':
      return {
        icon: 'person-add',
        title: name ? 'New lead — ' + name : 'New lead captured',
        sub: meta.source ? 'via ' + human(meta.source) : 'captured into this workspace',
      };
    case 'stage_change':
      return {
        icon: 'swap-horizontal',
        title: 'A lead moved to ' + (human(meta.new_stage) || 'a new stage'),
        sub: 'pipeline updated',
      };
    case 'lead.archived':
      return { icon: 'trash-bin', title: name ? 'Lead deleted — ' + name : 'A lead was deleted', sub: '' };
    case 'tag.created':
      return { icon: 'pricetag', title: 'Tag created — ' + (name || 'unnamed'), sub: '' };
    case 'tag.updated':
      return { icon: 'pricetag', title: 'Tag updated — ' + (name || 'unnamed'), sub: '' };
    case 'page.created':
      return { icon: 'albums', title: 'Card page created — ' + (name || 'unnamed'), sub: 'Kinetic Cards' };
    case 'page.updated':
      return { icon: 'albums', title: 'Card page updated — ' + (name || 'unnamed'), sub: 'Kinetic Cards' };
    case 'page.archived':
      return { icon: 'albums', title: 'Card page archived — ' + (name || 'unnamed'), sub: '' };
    case 'web_to_lead.created':
      return { icon: 'globe', title: 'Website form added — ' + (name || 'unnamed'), sub: 'leads captured here land in this workspace' };
    case 'campaign.created':
      return { icon: 'megaphone', title: 'Campaign created — ' + (name || 'unnamed'), sub: '' };
    case 'campaign.archived':
      return { icon: 'megaphone', title: 'Campaign archived — ' + (name || 'unnamed'), sub: '' };
    case 'qr_code.created':
      return { icon: 'qr-code', title: 'QR code created — ' + (name || 'unnamed'), sub: '' };
    case 'webhook.created':
    case 'webhook.updated':
    case 'webhook.archived':
      return { icon: 'git-network', title: human(action), sub: name ? name : '' };
    case 'funnel.created':
      return { icon: 'git-merge', title: 'Funnel created — ' + (name || 'unnamed'), sub: '' };
    case 'api_key_created':
      return { icon: 'key', title: 'API key created', sub: name ? name : '' };
    case 'api_key_revoked':
      return { icon: 'key', title: 'API key revoked', sub: name ? name : '' };
    case 'api_key_regenerated':
      return { icon: 'key', title: 'API key regenerated', sub: name ? name : '' };
    case 'api_key_revealed':
      return { icon: 'key', title: 'API key revealed', sub: name ? name : '' };
    case 'admin_impersonate':
      return { icon: 'shield-checkmark', title: 'Support signed in to view this workspace', sub: '' };
    default:
      return { icon: 'ellipse', title: human(row.action) || 'Workspace updated', sub: human(row.entity_type) };
  }
}

export default function ActivityScreen({ navigation }: any) {
  const { colors } = useTheme();
  const [rows, setRows] = useState<Activity[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [loadNote, setLoadNote] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const data = await http.getActivityLog();
      const list = Array.isArray(data) ? data : Array.isArray((data as any)?.data) ? (data as any).data : null;
      if (list) {
        setRows(list);
        setLoadNote(null);
      } else {
        setLoadNote('We could not load activity just now. Pull down to try again.');
      }
    } catch {
      setLoadNote('We could not load activity just now. Pull down to try again.');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const onRefresh = useCallback(() => {
    setRefreshing(true);
    load();
  }, [load]);

  function open(row: Activity) {
    if (row.entity_type === 'lead' && row.entity_id) {
      const name = (row.metadata || {}).name;
      navigation.navigate('LeadDetail', { lead: { id: row.entity_id, name: typeof name === 'string' ? name : undefined } });
    }
  }

  return (
    <View style={[styles.container, { backgroundColor: colors.background }]}>
      {loading ? (
        <View style={styles.center}>
          <ActivityIndicator color={colors.primary} />
        </View>
      ) : (
        <FlatList
          data={rows}
          keyExtractor={(item) => item.id}
          refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={colors.primary} />}
          contentContainerStyle={rows.length === 0 ? styles.emptyWrap : styles.list}
          ListHeaderComponent={
            loadNote ? (
              <View style={[styles.note, { backgroundColor: colors.surface }]}>
                <Ionicons name="alert-circle" size={16} color="#F59E0B" />
                <Text style={[styles.noteText, { color: colors.text }]}>{loadNote}</Text>
              </View>
            ) : null
          }
          ListEmptyComponent={
            loadNote ? null : (
              <View style={styles.center}>
                <Ionicons name="pulse-outline" size={40} color={colors.textMuted} />
                <Text style={[styles.emptyTitle, { color: colors.text }]}>No activity yet</Text>
                <Text style={[styles.emptyText, { color: colors.textMuted }]}>
                  Captures, stage moves, tags and card pages show up here the moment they happen.
                </Text>
              </View>
            )
          }
          renderItem={({ item }) => {
            const d = describe(item);
            const tappable = item.entity_type === 'lead' && !!item.entity_id;
            return (
              <TouchableOpacity
                activeOpacity={tappable ? 0.7 : 1}
                onPress={() => open(item)}
                style={[styles.row, { backgroundColor: colors.surface }]}
              >
                <View style={[styles.iconWrap, { backgroundColor: colors.primary + '20' }]}>
                  <Ionicons name={d.icon} size={18} color={colors.primary} />
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={[styles.title, { color: colors.text }]} numberOfLines={2}>{d.title}</Text>
                  <Text style={[styles.sub, { color: colors.textMuted }]} numberOfLines={1}>
                    {[d.sub, relativeTime(item.created_at)].filter(Boolean).join(' · ')}
                  </Text>
                </View>
                {tappable && <Ionicons name="chevron-forward" size={16} color={colors.textMuted} />}
              </TouchableOpacity>
            );
          }}
        />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 32 },
  list: { padding: 12 },
  emptyWrap: { flexGrow: 1 },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    borderRadius: 12,
    padding: 12,
    marginBottom: 8,
  },
  iconWrap: {
    width: 34,
    height: 34,
    borderRadius: 17,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 12,
  },
  title: { fontSize: 14, fontWeight: '600' },
  sub: { fontSize: 12, marginTop: 2 },
  note: {
    flexDirection: 'row',
    alignItems: 'center',
    borderRadius: 10,
    padding: 10,
    marginBottom: 10,
  },
  noteText: { fontSize: 12, marginLeft: 8, flex: 1 },
  emptyTitle: { fontSize: 16, fontWeight: '600', marginTop: 12 },
  emptyText: { fontSize: 13, textAlign: 'center', marginTop: 6, lineHeight: 19 },
});

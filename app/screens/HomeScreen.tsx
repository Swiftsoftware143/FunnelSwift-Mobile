import React, { useEffect, useState, useCallback } from 'react';
import { View, Text, StyleSheet, ScrollView, TouchableOpacity, Modal, AppState, Share } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useFocusEffect } from '@react-navigation/native';
import { useAuth } from '../../lib/AuthContext';
import { useTheme } from '../../lib/ThemeContext';
import * as http from '../../lib/http';
import { describeActivity, relativeTime } from '../../lib/activity';
import { DEFAULT_LEAD_STAGES, leadStagesFrom } from '../../lib/leadStages';
import { pipelineRows, type PipelineRow } from '../../lib/pipelineGlance';
import TagsManager from '../components/TagsManager';
import QuickCaptureModal from '../components/QuickCaptureModal';
import CampaignsPicker from '../components/CampaignsPicker';
import UpdateBanner from '../components/UpdateBanner';

export default function HomeScreen({ navigation }: any) {
  const { user, isSuperAdmin } = useAuth();
  const { colors } = useTheme();
  const [stats, setStats] = useState({ total: 0, today: 0, week: 0 });
  const [showSettings, setShowSettings] = useState(false);
  const [showTagsManager, setShowTagsManager] = useState(false);
  const [showQuickCapture, setShowQuickCapture] = useState(false);
  const [showCampaigns, setShowCampaigns] = useState(false);
  const [pendingCount, setPendingCount] = useState(0);
  const [syncing, setSyncing] = useState(false);
  const [syncNotice, setSyncNotice] = useState<string | null>(null);
  // True when the sync notice describes a plan refusal — then the notice itself opens the plans.
  const [syncNoticeDoor, setSyncNoticeDoor] = useState(false);
  // Captures the workspace's CRM REFUSED (GET /dashboard/stats -> crm_sync_failed /
  // crm_sync_failed_reason). A rep who captures a lead the CRM never accepted has no way to
  // know today; the figure is written only by the push path, so an unconfigured workspace
  // reads 0 and this banner stays away rather than guessing.
  const [crmFailed, setCrmFailed] = useState<{ count: number; reason: string | null } | null>(null);
  // The five most recent captures, read from the SAME list the Leads tab reads. Home used to show
  // only counts, so "what came in while I was on site?" meant switching tabs. Rows come from
  // GET /leads?per_page=5 (proved live 2026-12-04: {data,total,page,per_page}, each row carrying
  // name/company/stage/created_at) and tap straight through to the detail screen.
  const [recentLeads, setRecentLeads] = useState<any[]>([]);
  const [recentLoaded, setRecentLoaded] = useState(false);
  // The three newest things that happened in this workspace, from the same feed the Activity
  // screen reads (GET /dashboard/activity, proved live 2026-12-10). Home used to show only
  // captures, so a stage move or a published card page was invisible unless the rep opened it.
  const [recentActivity, setRecentActivity] = useState<http.ActivityRow[]>([]);
  const [activityLoaded, setActivityLoaded] = useState(false);
  // The pipeline at a glance (2026-12-10): `GET /dashboard/stats` already answered
  // `leads_by_stage`, but Home read only the three totals, so a rep in the field could see
  // "12 today" and nothing about where those twelve sit. Ordered by the WORKSPACE's own stage
  // list (lib/pipelineGlance.ts keeps the rule pure), and empty until a read succeeds.
  const [pipeline, setPipeline] = useState<{ rows: PipelineRow[]; more: number }>({
    rows: [],
    more: 0,
  });

  // Check for offline leads and try to sync
  useEffect(() => {
    checkPendingLeads();
    
    // Auto-sync when app comes to foreground
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'active') {
        checkPendingLeads();
      }
    });
    return () => sub.remove();
  }, []);

  // Refresh when returning to this screen
  useFocusEffect(
    useCallback(() => {
      refreshStats();
      refreshRecent();
      refreshActivity();
      checkPendingLeads();
    }, [])
  );

  async function refreshStats() {
    try {
      const data = await http.getDashboardStats();
      if (data) {
        setStats({
          // field names come from GET /api/v1/dashboard/stats on the live app:
          // total_leads / leads_today / leads_this_week (today_leads and week_leads
          // never existed there, so the Today and This Week tiles read 0 on every
          // device even when the workspace had leads — proved 2026-11-30).
          total: data.total_leads || 0,
          today: data.leads_today || 0,
          week: data.leads_this_week || 0,
        });
        // Set ONLY from a successful read: a failed read must not tell the rep their CRM is fine
        // OR broken — it just leaves the last answer in place.
        const failed = Number(data.crm_sync_failed || 0);
        setCrmFailed(failed > 0 ? { count: failed, reason: data.crm_sync_failed_reason || null } : null);
        // Pipeline strip: the same stats answer carries the counts; the workspace's own stage
        // ORDER comes from /settings. A settings failure falls back to the defaults rather than
        // hiding the strip — the numbers are still true, only the column order is generic.
        let stages = DEFAULT_LEAD_STAGES;
        try {
          const settingsMap = await http.getSettings();
          stages = leadStagesFrom(settingsMap);
        } catch {
          // keep the defaults
        }
        setPipeline(pipelineRows(data.leads_by_stage, stages));
      }
    } catch {
      // silent
    }
  }

  // Recent captures — the same door the Leads tab uses, capped to the five newest. A failed read
  // leaves the rows already on screen; it never blanks the section or claims "no leads".
  const refreshRecent = useCallback(async () => {
    try {
      const res: any = await http.getLeads({ per_page: 5 });
      const rows = Array.isArray(res?.data) ? res.data : Array.isArray(res) ? res : [];
      setRecentLeads(rows);
    } catch {
      // silent
    } finally {
      setRecentLoaded(true);
    }
  }, []);

  // The newest three activity rows. A failed read leaves whatever is already painted; it never
  // claims the workspace has been quiet.
  const refreshActivity = useCallback(async () => {
    try {
      const rows = await http.getActivityLog();
      if (Array.isArray(rows)) setRecentActivity(rows.slice(0, 3));
    } catch {
      // silent
    } finally {
      setActivityLoaded(true);
    }
  }, []);

  async function checkPendingLeads() {
    try {
      const pending = await http.getPendingLeads();
      setPendingCount(pending.length);
      
      // Auto-sync if there are pending leads
      if (pending.length > 0 && !syncing) {
        setSyncing(true);
        const result = await http.syncOfflineLeads();
        // Always re-read: the badge must show what is REALLY still queued, including entries the
        // server refused (the old code only refreshed it when something had synced).
        const remaining = await http.getPendingLeads();
        setPendingCount(remaining.length);
        if (result.synced > 0) refreshStats();
        // A refused capture is not lost — it stays on this phone and retries — but staying silent
        // about it hides the one thing the rep needs to know: it has not reached the CRM yet.
        //
        // A PLAN refusal is different and must not borrow that sentence: nothing about waiting or
        // signal will store it, so "it will retry" would be a promise the app cannot keep. Say what
        // happened, and make the notice itself the door to the plans.
        if (result.blocked > 0) {
          setSyncNoticeDoor(true);
          setSyncNotice(
            result.blocked === 1
              ? '1 capture was refused — your plan does not allow more leads. It is still on this phone. Tap to see plans.'
              : `${result.blocked} captures were refused — your plan does not allow more leads. They are still on this phone. Tap to see plans.`,
          );
        } else {
          setSyncNoticeDoor(false);
          setSyncNotice(
            result.failed > 0
              ? (result.failed === 1
                  ? '1 capture could not be saved yet — it is still on this phone and will retry.'
                  : `${result.failed} captures could not be saved yet — they are still on this phone and will retry.`)
              : null,
          );
        }
        setSyncing(false);
      }
    } catch {
      // silent
    }
  }

  async function handleQuickCaptured() {
    refreshStats();
    refreshRecent();
    refreshActivity();
    checkPendingLeads();
  }

  async function handleCreateTag(tagName: string) {
    try {
      await http.createTag({ name: tagName });
      // Tag synced to CoreSwift automatically
    } catch {
      // silent — tag will be available on next sync
    }
  }

  async function handleShareApp() {
    try {
      await Share.share({
        message: 'Try FunnelSwift — capture leads, track campaigns, and grow your business on the go! https://funnelswift.net/download-app',
        url: 'https://funnelswift.net/download-app',
      });
    } catch { /* silent */ }
  }

  const quickActions = [
    {
      icon: 'qr-code' as const,
      title: 'QR Codes',
      description: 'Your QR codes for scanning',
      onPress: () => navigation.navigate('KineticCards', { tab: 'qrs' }),
      color: '#F59E0B',
    },
    {
      icon: 'flash' as const,
      title: 'Kinetic Cards & Bio Links',
      description: 'Bio-links, mini-pages, business cards',
      onPress: () => navigation.navigate('KineticCards'),
      color: colors.primary,
    },
    {
      icon: 'megaphone' as const,
      title: 'Campaigns',
      description: 'Share a campaign link via text or email',
      onPress: () => setShowCampaigns(true),
      color: '#EC4899',
    },
  ];

  return (
    <>
    <ScrollView style={[styles.container, { backgroundColor: colors.background }]}>
      <View style={styles.header}>
        <View style={styles.headerRow}>
          <View style={{ flex: 1 }}>
            <Text style={[styles.greeting, { color: colors.text }]}>
          Hello, {user?.name || user?.email?.split('@')[0] || 'User'}!
        </Text>
        <Text style={[styles.subtitle, { color: colors.textMuted }]}>
          {isSuperAdmin ? 'Admin' : 'Sales Rep'}
            </Text>
          </View>
          
          {/* Pending sync badge */}
          {pendingCount > 0 && (
            <TouchableOpacity
              style={styles.pendingBadge}
              onPress={checkPendingLeads}
            >
              <Ionicons name="cloud-upload" size={16} color="#FBBF24" />
              <Text style={styles.pendingBadgeText}>{pendingCount}</Text>
            </TouchableOpacity>
          )}
          
          {syncing && (
            <View style={styles.pendingBadge}>
              <Text style={styles.pendingBadgeText}>↻</Text>
            </View>
          )}
          
          <TouchableOpacity
            onPress={() => navigation.navigate('Activity')}
            style={{ marginRight: 12 }}
            accessibilityRole="button"
            accessibilityLabel="Activity feed"
          >
            <Ionicons name="pulse" size={22} color={colors.primary} />
          </TouchableOpacity>
          <TouchableOpacity onPress={handleShareApp} style={{ marginRight: 12 }}>
            <Ionicons name="share-outline" size={22} color={colors.primary} />
          </TouchableOpacity>
          <TouchableOpacity onPress={() => setShowSettings(true)}>
            <Ionicons name="settings-outline" size={24} color={colors.textMuted} />
          </TouchableOpacity>
        </View>
      </View>

      <UpdateBanner />

      <View style={styles.statsContainer}>
        <View style={[styles.statCard, { backgroundColor: colors.surface }]}>
          <Text style={[styles.statNumber, { color: colors.primary }]}>{stats.today}</Text>
          <Text style={[styles.statLabel, { color: colors.textMuted }]}>Today</Text>
        </View>
        <View style={[styles.statCard, { backgroundColor: colors.surface }]}>
          <Text style={[styles.statNumber, { color: colors.success }]}>{stats.week}</Text>
          <Text style={[styles.statLabel, { color: colors.textMuted }]}>This Week</Text>
        </View>
        <View style={[styles.statCard, { backgroundColor: colors.surface }]}>
          <Text style={[styles.statNumber, { color: colors.warning }]}>{stats.total}</Text>
          <Text style={[styles.statLabel, { color: colors.textMuted }]}>Total</Text>
        </View>
      </View>

      {/* The pipeline at a glance. Counts come from the stats answer already in hand; each chip
          opens the Leads tab filtered to that stage. `No stage` is informational only — the server
          stores a NULL stage, which `GET /leads?stage=` cannot match, so tapping it would promise
          rows and show an empty list (see lib/pipelineGlance.ts). */}
      {pipeline.rows.length > 0 && (
        <View style={styles.pipelineBlock}>
          <View style={styles.pipelineHead}>
            <Text style={[styles.sectionTitle, { color: colors.text, marginBottom: 0 }]}>Pipeline</Text>
            {pipeline.more > 0 && (
              <Text style={[styles.pipelineMore, { color: colors.textMuted }]}>+{pipeline.more} more</Text>
            )}
          </View>
          <View style={styles.pipelineRow}>
            {pipeline.rows.map(r => (
              <TouchableOpacity
                key={r.stage}
                disabled={!r.filterable}
                onPress={() => navigation.navigate('Leads', { stage: r.stage, at: Date.now() })}
                accessibilityRole={r.filterable ? 'button' : undefined}
                accessibilityLabel={`${r.count} leads at ${r.label}`}
                style={[styles.pipelineChip, { backgroundColor: colors.surface }]}
              >
                <Text style={[styles.pipelineCount, { color: colors.primary }]}>{r.count}</Text>
                <Text style={[styles.pipelineLabel, { color: colors.textMuted }]} numberOfLines={1}>
                  {r.label}
                </Text>
              </TouchableOpacity>
            ))}
          </View>
        </View>
      )}
      {/* Captures CoreSwift refused. A lead the CRM never accepted is invisible to everyone
          downstream, so the rep sees the number and the refusal's own sentence. */}
      {crmFailed && (
        <TouchableOpacity
          style={[styles.syncNotice, { backgroundColor: colors.surface, borderColor: '#EF4444' }]}
          onPress={refreshStats}
        >
          <View style={{ flex: 1 }}>
            <Text style={[styles.syncNoticeText, { color: colors.text }]}>
              {crmFailed.count === 1
                ? '1 capture did not reach CoreSwift'
                : crmFailed.count + ' captures did not reach CoreSwift'}
            </Text>
            {!!crmFailed.reason && (
              <Text style={[styles.syncNoticeText, { color: colors.textMuted, fontSize: 12 }]}>
                {crmFailed.reason}
              </Text>
            )}
          </View>
          <Ionicons name="refresh" size={16} color={colors.textMuted} />
        </TouchableOpacity>
      )}

      {/* A refused offline capture stays queued; say so, and let a tap dismiss the note. */}
      {syncNotice && (
        <TouchableOpacity
          style={[styles.syncNotice, { backgroundColor: colors.surface, borderColor: '#F59E0B' }]}
          onPress={() => {
            if (syncNoticeDoor) {
              setSyncNotice(null);
              setSyncNoticeDoor(false);
              navigation.navigate('Upgrade');
              return;
            }
            setSyncNotice(null);
          }}
          accessibilityRole="button"
          accessibilityLabel={syncNoticeDoor ? 'See plans to allow more leads' : 'Dismiss'}
        >
          <Ionicons name="alert-circle" size={18} color="#F59E0B" />
          <Text style={[styles.syncNoticeText, { color: colors.text }]}>{syncNotice}</Text>
          {syncNoticeDoor && (
            <Ionicons name="chevron-forward" size={16} color="#F59E0B" />
          )}
        </TouchableOpacity>
      )}

      <View style={styles.recentHeader}>
        <Text style={[styles.sectionTitle, { color: colors.text, marginBottom: 0 }]}>Latest Leads</Text>
        <TouchableOpacity onPress={() => navigation.navigate('Leads')}>
          <Text style={[styles.recentSeeAll, { color: colors.primary }]}>See all</Text>
        </TouchableOpacity>
      </View>

      {recentLeads.length === 0
        ? recentLoaded && (
            <Text style={[styles.recentEmpty, { color: colors.textMuted }]}>
              No leads yet — tap the flash to capture your first one.
            </Text>
          )
        : recentLeads.map((lead: any) => {
            const label = lead.name || lead.email || 'Unnamed lead';
            const sub = lead.company || lead.stage || lead.email || '';
            return (
              <TouchableOpacity
                key={lead.id}
                style={[styles.recentRow, { backgroundColor: colors.surface }]}
                onPress={() => navigation.navigate('LeadDetail', { lead })}
              >
                <View style={[styles.recentAvatar, { backgroundColor: colors.primary + '20' }]}>
                  <Text style={[styles.recentInitial, { color: colors.primary }]}>
                    {label.trim().charAt(0).toUpperCase()}
                  </Text>
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={[styles.recentName, { color: colors.text }]} numberOfLines={1}>{label}</Text>
                  {!!sub && (
                    <Text style={[styles.recentSub, { color: colors.textMuted }]} numberOfLines={1}>{sub}</Text>
                  )}
                </View>
                <Ionicons name="chevron-forward" size={18} color={colors.textMuted} />
              </TouchableOpacity>
            );
          })}

      <View style={styles.recentHeader}>
        <Text style={[styles.sectionTitle, { color: colors.text, marginBottom: 0 }]}>Recent Activity</Text>
        <TouchableOpacity onPress={() => navigation.navigate('Activity')}>
          <Text style={[styles.recentSeeAll, { color: colors.primary }]}>See all</Text>
        </TouchableOpacity>
      </View>

      {recentActivity.length === 0
        ? activityLoaded && (
            <Text style={[styles.recentEmpty, { color: colors.textMuted }]}>
              Nothing has happened yet — captures and stage moves will show here.
            </Text>
          )
        : recentActivity.map((row: http.ActivityRow) => {
            const d = describeActivity(row);
            return (
              <TouchableOpacity
                key={row.id}
                style={[styles.recentRow, { backgroundColor: colors.surface }]}
                onPress={() => navigation.navigate('Activity')}
              >
                <View style={[styles.recentAvatar, { backgroundColor: colors.primary + '20' }]}>
                  <Ionicons name={d.icon} size={18} color={colors.primary} />
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={[styles.recentName, { color: colors.text }]} numberOfLines={1}>{d.title}</Text>
                  <Text style={[styles.recentSub, { color: colors.textMuted }]} numberOfLines={1}>
                    {[d.sub, relativeTime(row.created_at)].filter(Boolean).join(' · ')}
                  </Text>
                </View>
                <Ionicons name="chevron-forward" size={18} color={colors.textMuted} />
              </TouchableOpacity>
            );
          })}

      <Text style={[styles.sectionTitle, { color: colors.text }]}>Quick Actions</Text>

      {quickActions.map((action, index) => (
        <TouchableOpacity
          key={index}
          style={[styles.actionCard, { backgroundColor: colors.surface }]}
          onPress={action.onPress}
        >
          <View style={[styles.iconContainer, { backgroundColor: action.color + '20' }]}>
            <Ionicons name={action.icon} size={26} color={action.color} />
          </View>
          <View style={styles.actionText}>
            <Text style={[styles.actionTitle, { color: colors.text }]}>{action.title}</Text>
            <Text style={[styles.actionDescription, { color: colors.textMuted }]}>
              {action.description}
            </Text>
          </View>
          <Ionicons name="chevron-forward" size={22} color={colors.textMuted} />
        </TouchableOpacity>
      ))}
    </ScrollView>

    {/* Floating Action Button — Quick Capture */}
    <TouchableOpacity
      style={[styles.fab, { backgroundColor: colors.primary }]}
      onPress={() => setShowQuickCapture(true)}
      activeOpacity={0.8}
    >
      <Ionicons name="flash" size={28} color="#fff" />
    </TouchableOpacity>

      {/* Quick Capture Modal */}
      <QuickCaptureModal
        visible={showQuickCapture}
        onClose={() => setShowQuickCapture(false)}
        onCaptured={handleQuickCaptured}
        onSeePlans={() => navigation.navigate('Upgrade')}
      />

      {/* Campaigns Picker Modal */}
      <CampaignsPicker
        visible={showCampaigns}
        onClose={() => setShowCampaigns(false)}
      />

      {/* Settings Modal */}
      <Modal visible={showSettings} animationType="slide" presentationStyle="pageSheet" onRequestClose={() => setShowSettings(false)}>
        <View style={[styles.settingsScreen, { backgroundColor: colors.background }]}>
          <View style={styles.settingsHeader}>
            <TouchableOpacity onPress={() => setShowSettings(false)}>
              <Ionicons name="close" size={28} color={colors.text} />
            </TouchableOpacity>
            <Text style={[styles.settingsTitle, { color: colors.text }]}>Settings</Text>
            <View style={{ width: 28 }} />
          </View>

          <TouchableOpacity
            style={[styles.settingsItem, { backgroundColor: colors.surface }]}
            onPress={() => { setShowSettings(false); setShowTagsManager(true); }}
          >
            <View style={[styles.settingsIcon, { backgroundColor: colors.primary + '20' }]}>
              <Ionicons name="pricetags" size={22} color={colors.primary} />
            </View>
            <View style={styles.settingsItemInfo}>
              <Text style={[styles.settingsItemTitle, { color: colors.text }]}>Manage Tags</Text>
              <Text style={[styles.settingsItemDesc, { color: colors.textMuted }]}>Add, delete tag groups and tags</Text>
            </View>
          </TouchableOpacity>
        </View>
      </Modal>

      {/* Tags Manager Modal */}
      <Modal visible={showTagsManager} animationType="slide" presentationStyle="pageSheet" onRequestClose={() => setShowTagsManager(false)}>
        <TagsManager onClose={() => setShowTagsManager(false)} />
      </Modal>
    </>
  );
}

const styles = StyleSheet.create({
  fab: {
    position: 'absolute',
    right: 20,
    bottom: 100,
    width: 60,
    height: 60,
    borderRadius: 30,
    justifyContent: 'center',
    alignItems: 'center',
    elevation: 8,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.3,
    shadowRadius: 6,
    zIndex: 100,
  },
  pendingBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#78350F',
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 12,
    marginRight: 12,
    gap: 4,
  },
  pendingBadgeText: {
    color: '#FBBF24',
    fontSize: 12,
    fontWeight: '700',
  },
  settingsScreen: { flex: 1 },
  settingsHeader: {
    flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center',
    paddingTop: 60, paddingHorizontal: 20, paddingBottom: 16,
  },
  settingsTitle: { fontSize: 20, fontWeight: '700' },
  settingsItem: {
    flexDirection: 'row', alignItems: 'center', padding: 16,
    marginHorizontal: 16, marginBottom: 8, borderRadius: 12, gap: 14,
  },
  settingsIcon: { width: 44, height: 44, borderRadius: 12, justifyContent: 'center', alignItems: 'center' },
  settingsItemInfo: { flex: 1 },
  settingsItemTitle: { fontSize: 16, fontWeight: '600' },
  settingsItemDesc: { fontSize: 12, marginTop: 2 },
  container: { flex: 1, padding: 16 },
  headerRow: { flexDirection: 'row', alignItems: 'flex-start' },
  header: { marginBottom: 24 },
  greeting: { fontSize: 26, fontWeight: 'bold' },
  subtitle: { fontSize: 15, marginTop: 4 },
  statsContainer: { flexDirection: 'row', gap: 12, marginBottom: 24 },
  pipelineBlock: { marginBottom: 24 },
  pipelineHead: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 },
  pipelineMore: { fontSize: 12 },
  pipelineRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  pipelineChip: { paddingHorizontal: 12, paddingVertical: 8, borderRadius: 10, minWidth: 76, alignItems: 'center' },
  pipelineCount: { fontSize: 17, fontWeight: '700' },
  pipelineLabel: { fontSize: 11, marginTop: 2 },
  syncNotice: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 8,
    marginHorizontal: 16,
    marginBottom: 12,
    padding: 12,
    borderRadius: 12,
    borderWidth: 1,
  },
  syncNoticeText: { flex: 1, fontSize: 13, lineHeight: 18 },
  statCard: { flex: 1, padding: 16, borderRadius: 12, alignItems: 'center' },
  statNumber: { fontSize: 28, fontWeight: 'bold' },
  statLabel: { fontSize: 11, marginTop: 4 },
  sectionTitle: { fontSize: 18, fontWeight: '600', marginBottom: 16 },
  actionCard: {
    flexDirection: 'row', alignItems: 'center',
    padding: 14, borderRadius: 12, marginBottom: 12,
  },
  iconContainer: { width: 50, height: 50, borderRadius: 12, justifyContent: 'center', alignItems: 'center' },
  actionText: { flex: 1, marginLeft: 14 },
  actionTitle: { fontSize: 16, fontWeight: '600' },
  actionDescription: { fontSize: 13, marginTop: 2 },
  recentHeader: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
    marginBottom: 12,
  },
  recentSeeAll: { fontSize: 13, fontWeight: '600' },
  recentEmpty: { fontSize: 13, lineHeight: 18, marginBottom: 20 },
  recentRow: {
    flexDirection: 'row', alignItems: 'center', gap: 12,
    padding: 12, borderRadius: 12, marginBottom: 8,
  },
  recentAvatar: {
    width: 38, height: 38, borderRadius: 19,
    justifyContent: 'center', alignItems: 'center',
  },
  recentInitial: { fontSize: 16, fontWeight: '700' },
  recentName: { fontSize: 15, fontWeight: '600' },
  recentSub: { fontSize: 12, marginTop: 2 },
});

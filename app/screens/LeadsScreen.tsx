import React, { useEffect, useState, useCallback, useRef } from 'react';
import {
  View,
  Text,
  StyleSheet,
  FlatList,
  TouchableOpacity,
  RefreshControl,
  ActivityIndicator,
  TextInput,
  Alert,
  Linking,
  Animated,
  PanResponder,
  Platform,
  Share,
} from 'react-native';
import * as FileSystem from 'expo-file-system/legacy';
import { Ionicons } from '@expo/vector-icons';
import { useFocusEffect, useRoute } from '@react-navigation/native';
import { useTheme } from '../../lib/ThemeContext';
import { HAIRLINE } from '../../lib/theme';
import * as http from '../../lib/http';
import * as bulk from '../../lib/bulkSelect';
import * as bulkAct from '../../lib/bulkAct';
import * as leadExport from '../../lib/leadExport';
import BulkActionSheet from '../components/BulkActionSheet';
import { QuickCapture } from '../components/QuickCapture';
import { EmptyState, ScreenTitle, StagePill } from '../components/ui';
import { openWebsite } from '../../lib/website';
import { DEFAULT_LEAD_STAGES, leadStagesFrom, stageLabel } from '../../lib/leadStages';
import {
  filterChanged,
  filterOf,
  leadsParams,
  LEADS_PAGE_SIZE,
  type LeadsFilter,
} from '../../lib/leadsQuery';


export default function LeadsScreen({ navigation }: any) {
  // One page is 25 leads. The list used to fetch a single page of 50 and never ask for more, and
  // the search box filtered only those rows — so a workspace with 300 leads could never see lead
  // 51, and searching for a customer outside the newest 50 said "no leads match" about a person
  // who was in the CRM the whole time. Both jobs now belong to GET /leads, which answers
  // { data, total, page, per_page } and filters `search` and `stage` server-side.
  const PAGE_SIZE = LEADS_PAGE_SIZE;
  const [leads, setLeads] = useState<any[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [activeFilter, setActiveFilter] = useState<string>('all');
  // The stage chips come from the WORKSPACE's own pipeline (tenant_settings.lead_stages, the list
  // the console's "Lead Stages" screen writes and GET /leads?stage= matches exactly). They used to
  // be the seven defaults hardcoded here, so a workspace that renamed a stage had a phone that
  // could not filter to it — and could filter to a stage it does not have.
  const [stages, setStages] = useState<string[]>(DEFAULT_LEAD_STAGES);
  useEffect(() => {
    let alive = true;
    http
      .getSettings()
      .then(settings => {
        if (alive) setStages(leadStagesFrom(settings));
      })
      .catch(() => {
        // A failed read leaves the defaults painted; it never blanks the filter row.
      });
    return () => {
      alive = false;
    };
  }, []);
  const [searchQuery, setSearchQuery] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const currentPage = useRef(1);
  // Every load carries a sequence number: a slow response for "ann" must never overwrite the rows
  // for a "anna" typed after it.
  const requestSeq = useRef(0);
  const { colors } = useTheme();

  // A tap on the Home "Pipeline" strip arrives here as a route param (2026-12-10). It is the same
  // question the stage chips ask, so it just sets the filter — the existing effect below notices
  // the changed question and asks page 1 again. Keyed on the tap's own stamp (`at`), so tapping the
  // same column twice re-applies it even when the filter was changed in between.
  const route = useRoute<any>();
  const stageParam = typeof route?.params?.stage === 'string' ? route.params.stage : '';
  useEffect(() => {
    if (!stageParam) return;
    setActiveFilter(stageParam);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [route?.params?.at]);

  // ── Select mode (2026-12-10) ──
  // The phone can now clear several leads at once through the workspace-scoped bulk door
  // (POST /api/v1/bulk/leads). The pick is a set of IDS, not rows: this list is paginated and
  // re-asked on focus, so "row 3" names a different lead a second later (lib/bulkSelect.ts).
  const [selectMode, setSelectMode] = useState(false);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [deleting, setDeleting] = useState(false);

  // ── What else a pick can do (2026-12-10) ──
  // Delete was the only bulk action the phone had. A pick after an event wants the two things a
  // rep actually does next: move them all through the pipeline, and stamp them all with a tag.
  // Both are per-lead doors on the server (`POST /leads/:id/stage`, `POST /leads/:id/tags`), so the
  // screen asks the sheet which answer to use and then calls the real door once per picked id.
  const [bulkSheet, setBulkSheet] = useState<'stage' | 'tag' | null>(null);
  const [bulkBusy, setBulkBusy] = useState(false);
  const [chosen, setChosen] = useState<string[]>([]);
  const [tagCatalogue, setTagCatalogue] = useState<Array<{ name: string; group?: string }>>([]);
  const [tagCatalogueNote, setTagCatalogueNote] = useState<string | null>(null);

  // ── Export the list as a file (2026-12-10) ──
  // The server has streamed a real CSV since the export was repaired, and the web console has the
  // button; the phone had no door at all, so "get my leads out" meant finding a desk. The file the
  // customer saves is the one the SERVER built (lib/leadExport.ts documents the measured contract),
  // narrowed by the same search box as the list.
  const [exporting, setExporting] = useState(false);

  /**
   * Save the workspace's leads to a file the customer picks a folder for.
   *
   * A 402 is a PLAN answer, not a failure: the server's sentence already names the tier that
   * includes the export, so the alert quotes it and offers the Upgrade door. Every other refusal is
   * reported as it came, and nothing is ever claimed to have been saved unless the write returned.
   */
  async function exportLeadsAction() {
    if (exporting) return;
    setExporting(true);
    try {
      const result = await http.exportLeadsCsv(searchQuery);
      if (result.error) {
        if (result.status === 402) {
          Alert.alert(
            'Export needs a paid plan',
            leadExport.planRefusalSentence(result.error),
            [
              { text: 'Not now', style: 'cancel' },
              { text: 'Open website', onPress: openWebsite },
            ],
          );
        } else {
          Alert.alert('Export failed', result.error);
        }
        return;
      }
      const csv = result.csv || '';
      const rows = leadExport.countLeads(csv);
      if (rows === 0 || !leadExport.looksLikeCsv(csv)) {
        Alert.alert('Nothing to export', leadExport.emptySentence(searchQuery.trim().length > 0));
        return;
      }
      const filename = leadExport.exportFilename();

      if (Platform.OS === 'android') {
        // Android: the customer picks the folder, then the file is written through the Storage
        // Access Framework. That leaves a real file in Downloads (or wherever they chose) instead
        // of something buried in the app's private storage.
        const dir = await FileSystem.StorageAccessFramework.requestDirectoryPermissionsAsync();
        if (!dir.granted) return; // they backed out of the folder picker: nothing happened
        const uri = await FileSystem.StorageAccessFramework.createFileAsync(
          dir.directoryUri,
          filename,
          'text/csv',
        );
        await FileSystem.writeAsStringAsync(uri, csv, {
          encoding: FileSystem.EncodingType.UTF8,
        });
        Alert.alert('Export saved', leadExport.savedSentence(rows, filename));
      } else {
        // iOS has no folder picker here; the CSV text goes to the share sheet (Mail, Files, AirDrop).
        await Share.share({ message: csv, title: filename });
      }
    } catch (e: any) {
      Alert.alert('Export failed', e?.message || 'The file could not be written. Try again.');
    } finally {
      setExporting(false);
    }
  }

  // Typing must not fire one request per keystroke.
  useEffect(() => {
    const timer = setTimeout(() => setDebouncedSearch(searchQuery.trim()), 350);
    return () => clearTimeout(timer);
  }, [searchQuery]);

  const loadPage = useCallback(
    async (nextPage: number, replace: boolean) => {
      const mySeq = ++requestSeq.current;
      if (!replace) setLoadingMore(true);
      try {
        const response = await http.getLeads(
          leadsParams(nextPage, PAGE_SIZE, filterOf(debouncedSearch, activeFilter)),
        );
        if (mySeq !== requestSeq.current) return;
        const list = response?.data || response || [];
        const rows = Array.isArray(list) ? list : [];
        currentPage.current = nextPage;
        setTotal(typeof response?.total === 'number' ? response.total : rows.length);
        setLeads(prev => (replace ? rows : [...prev, ...rows]));
      } catch {
        // silent — the list keeps what it already had
      } finally {
        if (mySeq === requestSeq.current) {
          setLoading(false);
          setLoadingMore(false);
          setRefreshing(false);
        }
      }
    },
    [debouncedSearch, activeFilter],
  );

  // A chip tap or a finished search term is a NEW question, so page 1 must be asked again with it.
  // This effect was missing in 1.0.50: the filter state changed, the chip highlighted, and the
  // list kept the rows of the previous question until the tab was left and re-entered — a typed
  // search looked like it did nothing. The rule itself is pure (lib/leadsQuery.ts).
  const appliedFilter = useRef<LeadsFilter>(filterOf('', 'all'));
  useEffect(() => {
    const next = filterOf(debouncedSearch, activeFilter);
    if (!filterChanged(appliedFilter.current, next)) return;
    appliedFilter.current = next;
    // A new question means a new page of rows; a pick made on the previous question is not a
    // pick here, so the selection (and the mode that shows it) goes with the old question.
    setSelectedIds([]);
    setSelectMode(false);
    loadPage(1, true);
  }, [debouncedSearch, activeFilter, loadPage]);

  // The list is a LIVE view of the CRM, not a snapshot taken when the tab was first opened. Its
  // rows are changed from three places the rep reaches without leaving the app: the detail screen
  // (a lead deleted, or edited), the capture screen (a lead just added), and the offline queue
  // draining when the phone comes back online. A bottom-tab screen stays mounted, so loading only
  // on mount meant a deleted lead stayed on the list — tap it and the detail screen answered 404 —
  // and a capture made a minute earlier was missing until the app was restarted. Refresh on focus
  // instead, silently: the rows already painted stay until the fresh page answers, so returning to
  // the tab never blanks the list.
  const firstLoad = useRef(true);
  useFocusEffect(
    useCallback(() => {
      if (firstLoad.current) {
        firstLoad.current = false;
        setLoading(true);
      }
      // Page 1 with the rep's active search and stage filter: a refreshed view has to be the same
      // question, not a cleared one.
      loadPage(1, true);
    }, [loadPage]),
  );

  // Counts beside each filter, from the workspace totals. A failed read just hides them.
  const [counts, setCounts] = useState<Record<string, number> | null>(null);
  const refreshCounts = useCallback(async () => {
    try {
      const stats = await http.getDashboardStats();
      if (!Array.isArray(stats?.leads_by_stage)) return;
      const next: Record<string, number> = { all: Number(stats.total_leads) || 0 };
      for (const r of stats.leads_by_stage) {
        const k = String(r?.stage ?? '').trim().toLowerCase();
        if (k) next[k] = (next[k] ?? 0) + (Number(r?.count) || 0);
      }
      setCounts(next);
    } catch { /* keep the last counts */ }
  }, []);
  useEffect(() => { void refreshCounts(); }, [leads, refreshCounts]);

  // The user's own filter is applied by the server, so this list is exactly what it asked for.
  const filteredLeads = leads;

  async function onRefresh() {
    setRefreshing(true);
    // A refreshed page is a fresh answer; a pick made against the old one is not carried over.
    exitSelectMode();
    await loadPage(1, true);
  }

  function loadMore() {
    if (loading || loadingMore || refreshing) return;
    if (leads.length >= total) return;
    loadPage(currentPage.current + 1, false);
  }

  function exitSelectMode() {
    setSelectMode(false);
    setSelectedIds([]);
  }

  function togglePick(id: string) {
    if (!id) return;
    setSelectedIds(prev => bulk.toggleSelected(prev, id));
  }

  function startSelectMode(id: string) {
    setSelectMode(true);
    setSelectedIds(prev => (bulk.isSelected(prev, id) ? prev : [...prev, id]));
  }

  /**
   * Delete every picked lead through the workspace-scoped bulk door.
   *
   * The confirmation names the count because deletion is permanent. The outcome is the SERVER's
   * own `deleted` count (lib/bulkSelect.ts): a partial answer says both numbers and refreshes the
   * list, and a refusal claims nothing. No optimistic removal before the answer arrives.
   */
  async function deleteSelected() {
    const ids = [...selectedIds];
    if (ids.length === 0 || deleting) return;
    const prompt = bulk.deletePrompt(ids.length);
    const confirmed = await new Promise<boolean>(resolve => {
      Alert.alert(
        prompt.title,
        prompt.message,
        [
          { text: 'Cancel', style: 'cancel', onPress: () => resolve(false) },
          { text: 'Delete', style: 'destructive', onPress: () => resolve(true) },
        ],
        { cancelable: true, onDismiss: () => resolve(false) },
      );
    });
    if (!confirmed) return;

    setDeleting(true);
    try {
      const answer = await http.bulkDeleteLeads(ids);
      const outcome = bulk.deleteOutcome(ids.length, answer);
      if (outcome.deleted !== null && outcome.deleted > 0) {
        const gone = new Set(ids);
        setLeads(prev => prev.filter(l => !gone.has(l.id)));
        setTotal(t => Math.max(0, t - (outcome.deleted as number)));
        exitSelectMode();
      }
      Alert.alert(outcome.complete ? 'Deleted' : 'Not everything was deleted', outcome.sentence);
      // The list is a live view of the CRM: re-ask page 1 when the server says the store is not
      // exactly what we painted (a partial delete, or an unconfirmed one).
      if (!outcome.complete) await loadPage(1, true);
    } catch (err: any) {
      // Nothing is claimed: a refusal leaves the rows and the pick exactly as they were.
      Alert.alert(
        'Could not delete',
        err?.message || 'The server refused the delete. Nothing was removed.',
      );
    } finally {
      setDeleting(false);
    }
  }

  // ── Bulk stage / bulk tag ──
  const pickedIds = bulkAct.pickIds(selectedIds);

  function openBulkSheet(which: 'stage' | 'tag') {
    if (pickedIds.length === 0 || bulkBusy) return;
    setChosen([]);
    setBulkSheet(which);
    if (which === 'tag') void loadTagCatalogue();
  }

  /** The workspace's own tags (GET /tags), with a sentence when there are none or the read failed. */
  async function loadTagCatalogue() {
    setTagCatalogueNote(null);
    try {
      const rows = await http.getTags();
      const list = (Array.isArray(rows) ? rows : [])
        .map((t: any) => ({
          name: String(t?.name ?? '').trim(),
          group: t?.group ? String(t.group) : undefined,
        }))
        .filter(t => t.name.length > 0);
      setTagCatalogue(list);
      if (list.length === 0) {
        setTagCatalogueNote(
          'This workspace has no tags yet. Create one on a lead or in the web console, then come back.',
        );
      }
    } catch {
      setTagCatalogue([]);
      setTagCatalogueNote('We could not load your tags just now. Close this and try again.');
    }
  }

  /**
   * Move every picked lead to one stage through the stage door.
   *
   * The door is per lead, so this is one call per pick at a bounded width, and the outcome is
   * counted from the answers (lib/bulkAct.ts): a partial run says both numbers and quotes the
   * server's own refusal. Nothing is claimed from an assumption.
   */
  async function applyBulkStage() {
    const stage = chosen[0];
    if (!stage || bulkBusy) return;
    const ids = bulkAct.pickIds(selectedIds);
    setBulkBusy(true);
    try {
      const settled = await bulkAct.runLimited(ids, 4, id => http.updateLeadStage(id, stage));
      const result = bulkAct.outcome(bulkAct.toItemResults(settled), `moved to ${stageLabel(stage)}`);
      setBulkSheet(null);
      setChosen([]);
      Alert.alert(result.title, result.sentence);
      if (result.changed > 0) {
        // The moved leads may no longer match the stage chip that is active, so page 1 is re-asked
        // rather than patched locally.
        exitSelectMode();
        await loadPage(1, true);
      }
    } finally {
      setBulkBusy(false);
    }
  }

  /** Put the chosen tag names on every picked lead through the tag door (rules + provisioning). */
  async function applyBulkTags() {
    if (chosen.length === 0 || bulkBusy) return;
    const ids = bulkAct.pickIds(selectedIds);
    const names = [...chosen];
    setBulkBusy(true);
    try {
      const settled = await bulkAct.runLimited(ids, 4, id => http.addLeadTags(id, names));
      const done = names.length === 1 ? `tagged ${names[0]}` : `tagged ${names.join(', ')}`;
      const result = bulkAct.outcome(bulkAct.toItemResults(settled), done);
      setBulkSheet(null);
      setChosen([]);
      Alert.alert(result.title, result.sentence);
      if (result.changed > 0) {
        exitSelectMode();
        await loadPage(1, true);
      }
    } finally {
      setBulkBusy(false);
    }
  }

  // ── Swipeable Lead Card ──
  function SwipeableLeadCard({ lead }: { lead: any }) {
    const translateX = useRef(new Animated.Value(0)).current;
    const SWIPE_THRESHOLD = 80;
    const ACTION_WIDTH = 72;

    const panResponder = useRef(
      PanResponder.create({
        onMoveShouldSetPanResponder: (_, gesture) =>
          Math.abs(gesture.dx) > 10 && Math.abs(gesture.dx) > Math.abs(gesture.dy),
        onPanResponderMove: (_, gesture) => {
          if (gesture.dx < 0) {
            translateX.setValue(Math.max(gesture.dx, -ACTION_WIDTH * 3 - 12));
          }
        },
        onPanResponderRelease: (_, gesture) => {
          if (gesture.dx < -SWIPE_THRESHOLD) {
            Animated.spring(translateX, {
              toValue: -ACTION_WIDTH * 3 - 12,
              useNativeDriver: true,
              bounciness: 4,
            }).start();
          } else {
            Animated.spring(translateX, {
              toValue: 0,
              useNativeDriver: true,
              bounciness: 4,
            }).start();
          }
        },
      })
    ).current;

    function closeSwipe() {
      Animated.spring(translateX, {
        toValue: 0,
        useNativeDriver: true,
        bounciness: 4,
      }).start();
    }

    const tags: string[] = lead.tags ? (Array.isArray(lead.tags) ? lead.tags : []) : [];
    const displayName = lead.name || lead.email || 'Unknown';
    const stage = lead.stage || lead.status || 'New';
    const selected = bulk.isSelected(selectedIds, lead.id);

    const actionButtons: React.ReactNode[] = [];
    if (lead.phone) {
      actionButtons.push(
        <TouchableOpacity
          key="text"
          style={[styles.swipeAction, { backgroundColor: colors.primary }]}
          onPress={() => { Linking.openURL(`sms:${lead.phone}`); closeSwipe(); }}
        >
          <Ionicons name="chatbubble" size={22} color="#fff" />
          <Text style={styles.swipeActionText}>Text</Text>
        </TouchableOpacity>
      );
      actionButtons.push(
        <TouchableOpacity
          key="call"
          style={[styles.swipeAction, { backgroundColor: colors.primary }]}
          onPress={() => { Linking.openURL(`tel:${lead.phone}`); closeSwipe(); }}
        >
          <Ionicons name="call" size={22} color="#fff" />
          <Text style={styles.swipeActionText}>Call</Text>
        </TouchableOpacity>
      );
    }
    if (lead.email) {
      actionButtons.push(
        <TouchableOpacity
          key="email"
          style={[styles.swipeAction, { backgroundColor: colors.primary }]}
          onPress={() => { Linking.openURL(`mailto:${lead.email}`); closeSwipe(); }}
        >
          <Ionicons name="mail" size={22} color="#fff" />
          <Text style={styles.swipeActionText}>Email</Text>
        </TouchableOpacity>
      );
    }

    const buttonCount = actionButtons.length;

    return (
      <View style={styles.swipeContainer}>
        {/* Action Buttons Behind Card — clipped so they don't peek until swiped */}
        <View style={styles.swipeTrack}>
          <View style={[styles.swipeActions, { width: buttonCount * 72 + 8 }]}>
            {actionButtons}
          </View>
        </View>

        {/* Card */}
        <Animated.View
          style={[
            styles.leadCard,
            { backgroundColor: colors.surface, transform: [{ translateX }] },
            selected && { borderWidth: 1.5, borderColor: colors.primary },
          ]}
          {...(selectMode ? {} : panResponder.panHandlers)}
        >
          <TouchableOpacity
            activeOpacity={0.7}
            onPress={() =>
              selectMode ? togglePick(lead.id) : navigation.navigate('LeadDetail', { lead })
            }
            onLongPress={() =>
              selectMode ? togglePick(lead.id) : startSelectMode(lead.id)
            }
            delayLongPress={350}
          >
            <View style={styles.leadHeader}>
              {selectMode && (
                <Ionicons
                  name={selected ? 'checkmark-circle' : 'ellipse-outline'}
                  size={22}
                  color={selected ? colors.link : colors.textMuted}
                  style={styles.selectCheck}
                />
              )}
              <View style={styles.leadInfo}>
                <Text style={[styles.leadName, { color: colors.text }]}>{displayName}</Text>
                {lead.company && (
                  <Text style={[styles.companyName, { color: colors.textMuted }]}>{lead.company}</Text>
                )}
              </View>
              <StagePill stage={stage} />
            </View>

            <View style={styles.leadDetails}>
              {lead.phone && (
                <View style={styles.detailRow}>
                  <Ionicons name="call" size={14} color={colors.textMuted} />
                  <Text style={[styles.detailText, { color: colors.textMuted }]}>{lead.phone}</Text>
                </View>
              )}
              {lead.email && (
                <View style={styles.detailRow}>
                  <Ionicons name="mail" size={14} color={colors.textMuted} />
                  <Text style={[styles.detailText, { color: colors.textMuted }]}>{lead.email}</Text>
                </View>
              )}
            </View>

            {tags.length > 0 && (
              <View style={styles.tagsRow}>
                {tags.slice(0, 3).map((tag: string) => (
                  <View key={tag} style={[styles.miniTag, { backgroundColor: colors.primary + '20' }]}>
                    <Text style={[styles.miniTagText, { color: colors.link }]}>{tag}</Text>
                  </View>
                ))}
                {tags.length > 3 && (
                  <Text style={[styles.moreTags, { color: colors.textMuted }]}>+{tags.length - 3}</Text>
                )}
              </View>
            )}

            <View style={styles.leadFooter}>
              {lead.score != null && (
                <Text style={[styles.scoreText, { color: colors.link }]}>Score: {lead.score}</Text>
              )}
              <Text style={[styles.dateText, { color: colors.textMuted }]}>
                {lead.created_at ? new Date(lead.created_at).toLocaleDateString() : ''}
              </Text>
            </View>
          </TouchableOpacity>
        </Animated.View>
      </View>
    );
  }

  if (loading) {
    return (
      <View style={[styles.container, { backgroundColor: colors.background, justifyContent: 'center', alignItems: 'center' }]}>
        <ActivityIndicator size="large" color={colors.link} />
      </View>
    );
  }

  return (
    <View style={[styles.container, { backgroundColor: colors.background }]}>
      {selectMode && (
        <View
          style={[
            styles.selectBar,
            { backgroundColor: colors.surface, borderBottomColor: colors.border },
          ]}
        >
          <TouchableOpacity onPress={exitSelectMode} style={styles.selectClose} hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}>
            <Ionicons name="close" size={22} color={colors.text} />
          </TouchableOpacity>
          <Text style={[styles.selectCount, { color: colors.text }]}>
            {bulk.selectionLabel(selectedIds.length)}
          </Text>
          <TouchableOpacity
            onPress={() => setSelectedIds(prev => bulk.toggleAllOnPage(prev, bulk.pageIds(filteredLeads)))}
            style={styles.selectAllBtn}
            hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
          >
            <Text style={[styles.selectAllText, { color: colors.link }]}>
              {bulk.allOnPageSelected(selectedIds, bulk.pageIds(filteredLeads)) ? 'Clear page' : 'Select all'}
            </Text>
          </TouchableOpacity>
          <TouchableOpacity
            onPress={() => openBulkSheet('stage')}
            disabled={selectedIds.length === 0 || bulkBusy}
            style={[
              styles.selectActionBtn,
              { borderColor: colors.border, opacity: selectedIds.length === 0 || bulkBusy ? 0.45 : 1 },
            ]}
            accessibilityLabel="Move the selected leads to a stage"
            hitSlop={{ top: 8, bottom: 8, left: 4, right: 4 }}
          >
            <Ionicons name="git-branch-outline" size={17} color={colors.link} />
          </TouchableOpacity>
          <TouchableOpacity
            onPress={() => openBulkSheet('tag')}
            disabled={selectedIds.length === 0 || bulkBusy}
            style={[
              styles.selectActionBtn,
              { borderColor: colors.border, opacity: selectedIds.length === 0 || bulkBusy ? 0.45 : 1 },
            ]}
            accessibilityLabel="Tag the selected leads"
            hitSlop={{ top: 8, bottom: 8, left: 4, right: 4 }}
          >
            <Ionicons name="pricetag-outline" size={17} color={colors.link} />
          </TouchableOpacity>
          <TouchableOpacity
            onPress={deleteSelected}
            disabled={selectedIds.length === 0 || deleting}
            style={[
              styles.selectDeleteBtn,
              { backgroundColor: colors.errorFill, opacity: selectedIds.length === 0 || deleting ? 0.45 : 1 },
            ]}
            hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
          >
            {deleting ? (
              <ActivityIndicator size="small" color="#fff" />
            ) : (
              <>
                <Ionicons name="trash" size={16} color="#fff" />
                <Text style={styles.selectDeleteText}>Delete</Text>
              </>
            )}
          </TouchableOpacity>
        </View>
      )}

      {!selectMode && (
      <>
      <View style={styles.titleWrap}><ScreenTitle title="Leads" /></View>
      <View style={styles.searchRow}>
        <View style={[styles.searchBox, { backgroundColor: colors.surface }]}>
          <Ionicons name="search" size={18} color={colors.textMuted} />
          <TextInput
            style={[styles.searchInput, { color: colors.text }]}
            placeholder="Search leads..."
            placeholderTextColor={colors.textMuted}
            value={searchQuery}
            onChangeText={setSearchQuery}
          />
          {searchQuery.length > 0 && (
            <TouchableOpacity onPress={() => setSearchQuery('')}>
              <Ionicons name="close-circle" size={18} color={colors.textMuted} />
            </TouchableOpacity>
          )}
        </View>
        {/* The list as a file. The search box above narrows the FILE too, exactly as it narrows the
            rows, so what the customer saves is what they were looking at (2026-12-10). */}
        <TouchableOpacity
          onPress={exportLeadsAction}
          disabled={exporting}
          style={[
            styles.exportBtn,
            { borderColor: colors.border, opacity: exporting ? 0.5 : 1 },
          ]}
          accessibilityLabel="Export these leads as a CSV file"
          accessibilityRole="button"
        >
          {exporting ? (
            <ActivityIndicator size="small" color={colors.link} />
          ) : (
            <Ionicons name="download-outline" size={17} color={colors.link} />
          )}
          <Text style={[styles.exportBtnText, { color: colors.link }]}>CSV</Text>
        </TouchableOpacity>
      </View>

      <View style={styles.filterRow}>
        <FlatList
          horizontal
          data={[{ key: 'all', label: 'All' }, ...stages.map(s => ({ key: s, label: stageLabel(s) }))]}
          keyExtractor={f => f.key}
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.filterList}
          renderItem={({ item: filter }) => (
            <TouchableOpacity
              style={[
                styles.filterChip,
                {
                  backgroundColor: activeFilter === filter.key ? colors.primary : colors.surface,
                  borderColor: activeFilter === filter.key ? colors.primary : colors.border,
                },
              ]}
              onPress={() => setActiveFilter(filter.key)}
            >
              <Text style={[
                styles.filterChipText,
                { color: activeFilter === filter.key ? '#fff' : colors.text },
              ]}>{counts ? `${filter.label}  ${counts[filter.key.toLowerCase()] ?? 0}` : filter.label}</Text>
            </TouchableOpacity>
          )}
        />
      </View>
      </>
      )}

      <FlatList
        data={filteredLeads}
        renderItem={({item}) => <SwipeableLeadCard lead={item} />}
        keyExtractor={(item) => item.id}
        contentContainerStyle={styles.list}
        onEndReached={loadMore}
        onEndReachedThreshold={0.4}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} />}
        ListHeaderComponent={
          total > 0 ? (
            <View>
              <Text style={[styles.countLine, { color: colors.textMuted }]}>
                {leads.length < total
                  ? `Showing ${leads.length} of ${total} leads`
                  : `${total} lead${total === 1 ? '' : 's'}`}
              </Text>
              {!selectMode && total > 1 && (
                <Text style={[styles.selectHint, { color: colors.textMuted }]}>
                  Long-press a lead to select several — then move them to a stage, tag them, or delete them together.
                </Text>
              )}
            </View>
          ) : null
        }
        ListFooterComponent={
          loadingMore ? (
            <View style={styles.footerLoading}>
              <ActivityIndicator size="small" color={colors.link} />
            </View>
          ) : null
        }
        ListEmptyComponent={
          searchQuery ? (
            <EmptyState icon="search" title="No leads match your search" body="Try a different name, email or company." action="Clear search" onAction={() => setSearchQuery('')} />
          ) : activeFilter !== 'all' ? (
            <EmptyState icon="leads" title="No leads in this stage" body="Try another stage, or see everyone." action="Show all leads" onAction={() => setActiveFilter('all')} />
          ) : (
            <EmptyState icon="leads" title="No leads yet" body="Scan a business card, or let someone scan your QR code. Each one lands here." action="Scan your first card" onAction={() => navigation.navigate('Capture', { scan: Date.now() })} />
          )
        }
      />

      {!selectMode && <QuickCapture onCaptured={() => { void loadPage(1, true); }} />}

      <BulkActionSheet
        visible={bulkSheet !== null}
        title={bulkSheet === 'tag' ? 'Tag the selected leads' : 'Move the selected leads'}
        subtitle={
          bulkSheet === 'tag'
            ? 'The tag is added to every lead you picked. Tag rules and connected apps run for each one.'
            : 'Every lead you picked moves to this stage, and the move is recorded in the workspace history.'
        }
        options={
          bulkSheet === 'tag'
            ? tagCatalogue.map(t => ({ key: t.name, label: t.name, hint: t.group }))
            : stages.map(s => ({ key: s, label: stageLabel(s) }))
        }
        multi={bulkSheet === 'tag'}
        selected={chosen}
        onToggle={key =>
          setChosen(prev =>
            bulkSheet === 'tag'
              ? prev.includes(key)
                ? prev.filter(k => k !== key)
                : [...prev, key]
              : [key],
          )
        }
        onApply={bulkSheet === 'tag' ? applyBulkTags : applyBulkStage}
        applyLabel={bulkAct.applyLabel(pickedIds.length, bulkSheet === 'tag' ? 'Tag' : 'Move')}
        busy={bulkBusy}
        emptyNote={bulkSheet === 'tag' ? tagCatalogueNote || undefined : undefined}
        onClose={() => {
          if (bulkBusy) return;
          setBulkSheet(null);
          setChosen([]);
        }}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  selectBar: {
    flexDirection: 'row',
    alignItems: 'center',
    marginHorizontal: 16,
    marginTop: 12,
    paddingHorizontal: 10,
    height: 44,
    borderRadius: 10,
    borderBottomWidth: 1,
    gap: 8,
  },
  selectClose: { padding: 2 },
  selectCount: { flex: 1, fontSize: 14, fontWeight: '600' },
  selectAllBtn: { paddingHorizontal: 6, paddingVertical: 4 },
  selectAllText: { fontSize: 13, fontWeight: '600' },
  selectActionBtn: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 8,
    paddingVertical: 6,
    borderRadius: 8,
    borderWidth: 1,
  },
  selectDeleteBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 8,
    gap: 5,
  },
  selectDeleteText: { color: '#fff', fontSize: 13, fontWeight: '700' },
  selectCheck: { marginRight: 10, marginTop: 1 },
  swipeContainer: { marginBottom: 10, position: 'relative' },
  swipeTrack: {
    // Inset from the card's edges, so nothing shows until the card is swiped.
    position: 'absolute', right: 0, left: 0, top: 6, bottom: 16,
    overflow: 'hidden',
  },
  swipeActions: {
    position: 'absolute', right: 0, top: 0, bottom: 0,
    flexDirection: 'row', alignItems: 'center',
    paddingRight: 4,
  },
  swipeAction: {
    width: 68, height: '100%',
    justifyContent: 'center', alignItems: 'center',
    borderRadius: 8, marginLeft: 4,
  },
  swipeActionText: { color: '#fff', fontSize: 11, fontWeight: '600', marginTop: 2 },
  searchRow: {
    flexDirection: 'row', alignItems: 'center',
    marginHorizontal: 16, marginTop: 12, gap: 8,
  },
  searchBox: {
    flex: 1,
    flexDirection: 'row', alignItems: 'center',
    paddingHorizontal: 12, height: 42,
    borderRadius: 10, gap: 8,
  },
  exportBtn: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 5,
    height: 42, paddingHorizontal: 12, borderRadius: 10, borderWidth: 1,
  },
  exportBtnText: { fontSize: 13, fontWeight: '700' },
  searchInput: { flex: 1, fontSize: 15, height: 42 },
  filterRow: { marginVertical: 8 },
  filterList: { paddingHorizontal: 16, gap: 8 },
  filterChip: {
    paddingHorizontal: 14, paddingVertical: 7,
    borderRadius: 18, borderWidth: 1,
  },
  filterChipText: { fontSize: 13, fontWeight: '500' },
  countLine: { fontSize: 12, marginBottom: 8, paddingHorizontal: 2 },
  selectHint: { fontSize: 11, marginBottom: 8, paddingHorizontal: 2 },
  footerLoading: { paddingVertical: 16, alignItems: 'center' },
  list: { padding: 16 },
  leadCard: { padding: 14, borderRadius: 12, marginBottom: 10 },
  leadHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: 8 },
  leadInfo: { flex: 1 },
  leadName: { fontSize: 16, fontWeight: '600' },
  companyName: { fontSize: 13, marginTop: 2 },
  leadDetails: { marginBottom: 6 },
  detailRow: { flexDirection: 'row', alignItems: 'center', marginBottom: 3 },
  detailText: { marginLeft: 6, fontSize: 13 },
  tagsRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 4, marginBottom: 8 },
  miniTag: { paddingHorizontal: 7, paddingVertical: 2, borderRadius: 8 },
  miniTagText: { fontSize: 10, fontWeight: '500' },
  moreTags: { fontSize: 10, alignSelf: 'center' },
  titleWrap: { paddingHorizontal: 16, paddingTop: 8 },
  leadFooter: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingTop: 8, borderTopWidth: 1, borderTopColor: HAIRLINE },
  scoreText: { fontSize: 13, fontWeight: '600' },
  dateText: { fontSize: 11 },
});

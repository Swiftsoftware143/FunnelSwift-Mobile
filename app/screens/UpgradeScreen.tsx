import React, { useCallback, useEffect, useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  ActivityIndicator,
  Alert,
  RefreshControl,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useTheme } from '../../lib/ThemeContext';
import * as http from '../../lib/http';

/**
 * Plans & upgrade.
 *
 * WHY THIS SCREEN EXISTS (measured live 2026-12-02): the app could only ever READ a workspace's
 * plan. The Kinetic screen answered a plan-gated 402 with "Upgrade to create your card", and the
 * profile printed the tier — both pointing at a door that was not there, so a customer who wanted
 * to buy had to leave the app and find the web console. This screen is that door: the plans this
 * install actually sells, priced monthly and yearly from the server, and the customer's own asks
 * with their real status.
 *
 * It writes through the SAME contract the web Upgrade screen uses, and it never invents a state:
 *   - the server's `acknowledged` flag decides whether the copy may promise a receipt;
 *   - a plan with an OPEN ask reads "Requested" instead of offering a second identical ask;
 *   - an ask the customer withdraws is listed with `withdrawn`, not silently removed;
 *   - when a read fails the screen says so and keeps the last answer, instead of painting an
 *     empty catalogue that reads like "this install sells nothing".
 */

type Plan = http.PublicPlan;

const SIDE_LABEL: Record<string, string> = {
  main: 'Capture',
  kinetic: 'Kinetic Cards',
  both: 'Both products',
};

function money(v: number | null | undefined): string {
  if (v === null || v === undefined) return '$0';
  return Number.isInteger(v) ? `$${v}` : `$${v.toFixed(2)}`;
}

function limitLines(plan: Plan): string[] {
  const l = plan.limits || {};
  const out: string[] = [];
  const cap = (n: number | null | undefined) => (n === null || n === undefined || n < 0 ? 'unlimited' : String(n));
  if (l.leads !== undefined && l.leads !== null) out.push(`${cap(l.leads)} leads`);
  if (l.tags !== undefined && l.tags !== null) out.push(`${cap(l.tags)} tags`);
  if (plan.side !== 'kinetic' && l.forms) out.push(`${cap(l.forms)} web forms`);
  if (l.custom_domains) out.push(`${cap(l.custom_domains)} custom domains`);
  return out.slice(0, 3);
}

function statusColor(status: string | undefined, colors: any): string {
  switch ((status || '').toLowerCase()) {
    case 'open':
      return colors.warning;
    case 'contacted':
      return colors.primary;
    case 'done':
      return colors.success;
    case 'declined':
      return colors.error;
    default:
      return colors.textMuted;
  }
}

function statusLabel(status: string | undefined): string {
  const s = (status || '').toLowerCase();
  if (s === 'open') return 'Open — with our team';
  if (s === 'contacted') return 'Contacted';
  if (s === 'done') return 'Done';
  if (s === 'declined') return 'Declined';
  if (s === 'withdrawn') return 'Withdrawn';
  return status || 'Open';
}

function cycleLabel(cycle: string | undefined): string {
  return (cycle || '').toLowerCase() === 'yearly' ? 'Yearly' : 'Monthly';
}

export default function UpgradeScreen({ navigation }: any) {
  const { colors } = useTheme();
  const [plans, setPlans] = useState<Plan[]>([]);
  const [requests, setRequests] = useState<any[]>([]);
  const [paymentInstructions, setPaymentInstructions] = useState<string | null>(null);
  const [currentSlug, setCurrentSlug] = useState<string | null>(null);
  const [currentName, setCurrentName] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [loadNote, setLoadNote] = useState<string | null>(null);
  const [busySlug, setBusySlug] = useState<string | null>(null);

  const load = useCallback(async () => {
    // Read the three sources independently: a failed plan list must not hide the customer's own
    // asks, and a failed ask list must not blank the catalogue.
    const [plansRes, requestsRes, meRes] = await Promise.all([
      http.getPublicPlans().catch(() => null),
      http.getMyPlanRequests().catch(() => null),
      http.getMe().catch(() => null),
    ]);
    if (plansRes) {
      setPlans(plansRes.plans || []);
      setPaymentInstructions(plansRes.payment_instructions || null);
      setLoadNote(null);
    } else {
      setLoadNote('We could not load the plans just now. Pull down to try again.');
    }
    if (requestsRes) {
      setRequests(requestsRes.requests || []);
      if (requestsRes.payment_instructions) setPaymentInstructions(requestsRes.payment_instructions);
    }
    if (meRes) {
      setCurrentSlug(meRes.plan_slug || null);
      setCurrentName(meRes.plan_name || meRes.plan_effective_name || null);
    }
    setLoading(false);
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  async function onRefresh() {
    setRefreshing(true);
    await load();
    setRefreshing(false);
  }

  function openAskFor(planSlug: string) {
    return requests.find(
      r => r.plan_slug === planSlug && ['open', 'contacted'].includes(String(r.status || '').toLowerCase()),
    );
  }

  async function send(plan: Plan, cycle: 'monthly' | 'yearly') {
    setBusySlug(plan.slug);
    try {
      const res = await http.requestPlan(plan.slug, cycle);
      const term =
        res.term_label || (cycle === 'yearly' ? 'Yearly' : 'Monthly');
      const ack = res.acknowledged === true;
      Alert.alert(
        res.status === 'existing' ? 'Already requested' : 'Request sent',
        `${plan.name} — ${term} is with our team.` +
          (ack
            ? ' A receipt is on its way to your email.'
            : ' You can withdraw it from this screen at any time.'),
      );
      await load();
    } catch (e: any) {
      Alert.alert('Could not send the request', e?.message || 'Please try again.');
    } finally {
      setBusySlug(null);
    }
  }

  function chooseTerm(plan: Plan) {
    const monthly = plan.price || 0;
    const yearly = plan.annual_price || 0;
    if (yearly > 0) {
      Alert.alert(
        `Request ${plan.name}`,
        'Which term would you like?',
        [
          { text: 'Cancel', style: 'cancel' },
          { text: `${money(monthly)} / month`, onPress: () => send(plan, 'monthly') },
          { text: `${money(yearly)} / year`, onPress: () => send(plan, 'yearly') },
        ],
      );
    } else {
      Alert.alert(
        `Request ${plan.name}`,
        `${money(monthly)} / month. Nothing is charged here — our team confirms the plan and how to pay.`,
        [
          { text: 'Cancel', style: 'cancel' },
          { text: 'Send request', onPress: () => send(plan, 'monthly') },
        ],
      );
    }
  }

  function confirmWithdraw(req: any) {
    Alert.alert(
      'Withdraw this request?',
      `${req.plan_name || 'This plan'} (${cycleLabel(req.billing_cycle)}) will be taken off our team's queue. Nothing is charged.`,
      [
        { text: 'Keep it', style: 'cancel' },
        {
          text: 'Withdraw',
          style: 'destructive',
          onPress: async () => {
            try {
              await http.withdrawPlanRequest(String(req.id));
              await load();
            } catch (e: any) {
              Alert.alert('Could not withdraw', e?.message || 'Please try again.');
            }
          },
        },
      ],
    );
  }

  const paid = plans.filter(p => (p.price || 0) > 0);
  const groups: { key: string; label: string; rows: Plan[] }[] = [
    { key: 'main', label: 'Capture plans', rows: paid.filter(p => p.side === 'main') },
    { key: 'kinetic', label: 'Kinetic Cards plans', rows: paid.filter(p => p.side === 'kinetic') },
    { key: 'both', label: 'Both products', rows: paid.filter(p => p.side === 'both') },
  ].filter(g => g.rows.length > 0);

  const openRequests = requests.filter(r => ['open', 'contacted'].includes(String(r.status || '').toLowerCase()));
  const pastRequests = requests.filter(r => !['open', 'contacted'].includes(String(r.status || '').toLowerCase()));

  function renderPlan(plan: Plan) {
    const isCurrent = currentSlug === plan.slug;
    const ask = openAskFor(plan.slug);
    const busy = busySlug === plan.slug;
    const limits = limitLines(plan);

    return (
      <View key={plan.slug} style={[styles.planCard, { backgroundColor: colors.surface, borderColor: isCurrent ? colors.primary : colors.border }]}>
        <View style={styles.planHead}>
          <View style={{ flex: 1 }}>
            <Text style={[styles.planName, { color: colors.text }]}>{plan.name}</Text>
            <Text style={[styles.planPrice, { color: colors.textMuted }]}>
              {money(plan.price)} / month
              {plan.annual_price > 0 ? `  ·  ${money(plan.annual_price)} / year` : ''}
            </Text>
          </View>
          {isCurrent && (
            <View style={[styles.chip, { backgroundColor: colors.primary + '25' }]}>
              <Text style={[styles.chipText, { color: colors.primary }]}>Current</Text>
            </View>
          )}
        </View>

        {limits.length > 0 && (
          <View style={styles.limitRow}>
            {limits.map(l => (
              <View key={l} style={[styles.limitPill, { backgroundColor: colors.surfaceLight }]}>
                <Text style={[styles.limitText, { color: colors.textMuted }]}>{l}</Text>
              </View>
            ))}
          </View>
        )}

        {isCurrent ? (
          <Text style={[styles.planHint, { color: colors.textMuted }]}>You are on this plan.</Text>
        ) : ask ? (
          <View style={[styles.planBtn, { backgroundColor: colors.warning + '18', borderColor: colors.warning, borderWidth: 1 }]}>
            <Ionicons name="time-outline" size={16} color={colors.warning} />
            <Text style={[styles.planBtnText, { color: colors.warning }]}>
              Requested — {cycleLabel(ask.billing_cycle)}
            </Text>
          </View>
        ) : (
          <TouchableOpacity
            style={[styles.planBtn, { backgroundColor: colors.primary }, busy && { opacity: 0.6 }]}
            onPress={() => chooseTerm(plan)}
            disabled={busy}
          >
            {busy ? (
              <ActivityIndicator size="small" color="#fff" />
            ) : (
              <>
                <Ionicons name="arrow-up-circle" size={16} color="#fff" />
                <Text style={[styles.planBtnText, { color: '#fff' }]}>Request this plan</Text>
              </>
            )}
          </TouchableOpacity>
        )}
      </View>
    );
  }

  function renderRequest(req: any) {
    const open = ['open', 'contacted'].includes(String(req.status || '').toLowerCase());
    return (
      <View key={String(req.id)} style={[styles.planCard, { backgroundColor: colors.surface, borderColor: colors.border }]}>
        <View style={styles.planHead}>
          <View style={{ flex: 1 }}>
            <Text style={[styles.planName, { color: colors.text }]}>{req.plan_name || req.plan_slug}</Text>
            <Text style={[styles.planPrice, { color: colors.textMuted }]}>
              {cycleLabel(req.billing_cycle)}
              {req.created_at ? `  ·  ${String(req.created_at).slice(0, 10)}` : ''}
            </Text>
          </View>
          <View style={[styles.chip, { backgroundColor: statusColor(req.status, colors) + '20' }]}>
            <Text style={[styles.chipText, { color: statusColor(req.status, colors) }]}>{statusLabel(req.status)}</Text>
          </View>
        </View>
        {!!req.reply && (
          <Text style={[styles.reply, { color: colors.text }]}>“{req.reply}”</Text>
        )}
        {open && (
          <TouchableOpacity
            style={[styles.planBtn, { backgroundColor: colors.error + '18', borderWidth: 1, borderColor: colors.error }]}
            onPress={() => confirmWithdraw(req)}
          >
            <Ionicons name="close-circle-outline" size={16} color={colors.error} />
            <Text style={[styles.planBtnText, { color: colors.error }]}>Withdraw request</Text>
          </TouchableOpacity>
        )}
      </View>
    );
  }

  if (loading) {
    return (
      <View style={[styles.center, { backgroundColor: colors.background }]}>
        <ActivityIndicator size="large" color={colors.primary} />
      </View>
    );
  }

  return (
    <ScrollView
      style={{ backgroundColor: colors.background }}
      contentContainerStyle={styles.content}
      refreshControl={
        <RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={colors.primary} />
      }
    >
      <View style={[styles.currentBanner, { backgroundColor: colors.surface, borderColor: colors.border }]}>
        <Ionicons name="pricetag-outline" size={20} color={colors.primary} />
        <View style={{ flex: 1 }}>
          <Text style={[styles.bannerLabel, { color: colors.textMuted }]}>Your plan</Text>
          <Text style={[styles.bannerValue, { color: colors.text }]}>
            {currentName || 'No plan assigned'}
          </Text>
        </View>
      </View>

      {loadNote && (
        <View style={[styles.note, { backgroundColor: colors.error + '15', borderColor: colors.error }]}>
          <Ionicons name="alert-circle" size={18} color={colors.error} />
          <Text style={[styles.noteText, { color: colors.text }]}>{loadNote}</Text>
        </View>
      )}

      {openRequests.length > 0 && (
        <>
          <Text style={[styles.sectionTitle, { color: colors.text }]}>Your requests</Text>
          {openRequests.map(renderRequest)}
        </>
      )}

      {groups.map(g => (
        <View key={g.key}>
          <Text style={[styles.sectionTitle, { color: colors.text }]}>{g.label}</Text>
          {g.rows.map(renderPlan)}
        </View>
      ))}

      {plans.length === 0 && !loadNote && (
        <Text style={[styles.emptyText, { color: colors.textMuted }]}>
          This install is not selling a paid plan right now. Your free tier keeps working.
        </Text>
      )}

      {!!paymentInstructions && (
        <View style={[styles.note, { backgroundColor: colors.surface, borderColor: colors.border }]}>
          <Ionicons name="card-outline" size={18} color={colors.primary} />
          <Text style={[styles.noteText, { color: colors.text }]}>{paymentInstructions}</Text>
        </View>
      )}

      {pastRequests.length > 0 && (
        <>
          <Text style={[styles.sectionTitle, { color: colors.text }]}>Past requests</Text>
          {pastRequests.map(renderRequest)}
        </>
      )}

      <Text style={[styles.footnote, { color: colors.textMuted }]}>
        Requesting a plan records the ask for our team — it does not charge you. A card is only
        moved onto a plan once our team confirms it.
      </Text>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  content: { padding: 16, paddingBottom: 40 },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  currentBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    borderWidth: 1,
    borderRadius: 12,
    padding: 14,
    marginBottom: 16,
  },
  bannerLabel: { fontSize: 12, textTransform: 'uppercase', letterSpacing: 0.5 },
  bannerValue: { fontSize: 17, fontWeight: '600', marginTop: 2 },
  sectionTitle: { fontSize: 16, fontWeight: '700', marginTop: 8, marginBottom: 10 },
  planCard: { borderWidth: 1, borderRadius: 12, padding: 14, marginBottom: 12 },
  planHead: { flexDirection: 'row', alignItems: 'flex-start', gap: 8 },
  planName: { fontSize: 16, fontWeight: '700' },
  planPrice: { fontSize: 13, marginTop: 2 },
  chip: { paddingHorizontal: 10, paddingVertical: 4, borderRadius: 999 },
  chipText: { fontSize: 11, fontWeight: '700' },
  limitRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 10 },
  limitPill: { paddingHorizontal: 8, paddingVertical: 3, borderRadius: 6 },
  limitText: { fontSize: 11 },
  planBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    borderRadius: 10,
    paddingVertical: 10,
    marginTop: 12,
  },
  planBtnText: { fontSize: 14, fontWeight: '600' },
  planHint: { fontSize: 12, marginTop: 10 },
  reply: { fontSize: 13, fontStyle: 'italic', marginTop: 10, lineHeight: 18 },
  note: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 8,
    borderWidth: 1,
    borderRadius: 10,
    padding: 12,
    marginBottom: 14,
  },
  noteText: { flex: 1, fontSize: 13, lineHeight: 18 },
  emptyText: { fontSize: 13, lineHeight: 19, marginTop: 6 },
  footnote: { fontSize: 12, lineHeight: 17, marginTop: 18 },
});

/**
 * Team — add the people who work this workspace, from the phone.
 *
 * WHY THIS SCREEN EXISTS (2026-12-09): FunnelSwift has served the whole team surface since
 * 2026-10-31 — `POST /team/invite`, `PATCH /team/members/:id`, `DELETE /team/members/:id`,
 * `POST /team/members/:id/reissue`. The app only ever READ the roster, to fill the lead-owner
 * picker. So a customer who hired somebody had to find a browser to give them a login, and a lead
 * could only be handed to a teammate that already existed. Four backend routes with no surface on
 * the phone is a defect, not a missing nicety: the phone is where this product's owners work.
 *
 * The rules the screen must not invent:
 *  - authority belongs to the server (`may_invite`: the workspace creator, a company_admin, or the
 *    platform operator). The screen only avoids OFFERING controls the caller cannot use, and shows
 *    the server's own refusal sentence when it says no;
 *  - the seat allowance is the same number the invite enforces (`seats.limit`), so the counter and
 *    the refusal can never disagree;
 *  - a role is one of the CUSTOMER roles (never `admin`, which is the platform operator);
 *  - the invite answer decides the copy: `credentials_emailed` true means the mail went, anything
 *    else means hand the password over — never promise an email the server did not send.
 */
import React, { useCallback, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Modal,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useFocusEffect } from '@react-navigation/native';
import { useTheme } from '../../lib/ThemeContext';
import * as http from '../../lib/http';
import {
  CUSTOMER_ROLES,
  canManageTeam,
  hasSeatLeft,
  inviteOutcomeCopy,
  inviteProblem,
  roleLabel,
  seatLine,
  selfMember,
  type InviteOutcome,
} from '../../lib/teamRoles';

export default function TeamScreen({ navigation }: any) {
  const { colors } = useTheme();
  const [roster, setRoster] = useState<http.TeamRoster | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [showInvite, setShowInvite] = useState(false);
  const [inviteName, setInviteName] = useState('');
  const [inviteEmail, setInviteEmail] = useState('');
  const [inviteRole, setInviteRole] = useState('user');
  const [inviteBusy, setInviteBusy] = useState(false);
  const [inviteError, setInviteError] = useState<string | null>(null);

  const [selected, setSelected] = useState<http.TeamMember | null>(null);
  const [memberBusy, setMemberBusy] = useState(false);

  const members = roster?.members || [];
  const manager = canManageTeam(roster);
  const me = selfMember(roster);
  const seatText = seatLine(roster?.seats, members.length);
  const roomForMore = hasSeatLeft(roster?.seats, members.length);

  const load = useCallback(async () => {
    try {
      const fresh = await http.getTeamRoster();
      setRoster(fresh);
      setLoadError(null);
    } catch (e: any) {
      // Keep the last answer on screen; say that the read failed instead of painting an empty team,
      // which reads like "your workspace has nobody in it".
      setLoadError(e?.message ? String(e.message) : 'We could not load the team just now.');
    } finally {
      setLoading(false);
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      load();
    }, [load]),
  );

  async function onRefresh() {
    setRefreshing(true);
    await load();
    setRefreshing(false);
  }

  function resetInvite() {
    setInviteName('');
    setInviteEmail('');
    setInviteRole('user');
    setInviteError(null);
  }

  /** Show what the SERVER said it did with the login details — mail, or a password to hand over. */
  function presentInviteAnswer(answer: InviteOutcome) {
    const copy = inviteOutcomeCopy(answer);
    if (copy.password) {
      Alert.alert(copy.title, `${copy.body}\n\nTemporary password: ${copy.password}`, [{ text: 'Done' }]);
    } else {
      Alert.alert(copy.title, copy.body, [{ text: 'Done' }]);
    }
  }

  async function submitInvite() {
    const problem = inviteProblem({ name: inviteName, email: inviteEmail, role: inviteRole });
    if (problem) {
      setInviteError(problem);
      return;
    }
    setInviteError(null);
    setInviteBusy(true);
    try {
      const answer = await http.inviteTeammate({
        name: inviteName.trim() || undefined,
        email: inviteEmail.trim(),
        role: inviteRole,
      });
      setShowInvite(false);
      resetInvite();
      await load();
      presentInviteAnswer(answer || {});
    } catch (e: any) {
      // The server's own sentence (seat allowance, "one email = one account", address, authority)
      // is more useful than anything this screen could invent.
      setInviteError(e?.message ? String(e.message) : 'That invitation could not be sent.');
    } finally {
      setInviteBusy(false);
    }
  }

  async function changeRole(member: http.TeamMember, role: string) {
    if (memberBusy) return;
    setMemberBusy(true);
    try {
      const res = await http.updateTeammateRole(member.id, role);
      setSelected(null);
      await load();
      Alert.alert(
        res?.unchanged ? 'Already that level' : 'Level updated',
        `${member.name || member.email} is now ${roleLabel({ role, is_owner: false })}.`,
      );
    } catch (e: any) {
      Alert.alert('Could not change the level', e?.message ? String(e.message) : 'Try again in a moment.');
    } finally {
      setMemberBusy(false);
    }
  }

  function confirmRemove(member: http.TeamMember) {
    Alert.alert(
      'Remove access?',
      `${member.name || member.email} will be signed out and can no longer sign in. Leads they worked keep their history — nothing is deleted.`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Remove',
          style: 'destructive',
          onPress: async () => {
            setMemberBusy(true);
            try {
              await http.removeTeammate(member.id);
              setSelected(null);
              await load();
            } catch (e: any) {
              Alert.alert('Could not remove access', e?.message ? String(e.message) : 'Try again in a moment.');
            } finally {
              setMemberBusy(false);
            }
          },
        },
      ],
    );
  }

  async function resendDetails(member: http.TeamMember) {
    if (memberBusy) return;
    setMemberBusy(true);
    try {
      const answer = await http.reissueTeammateCredentials(member.id);
      setSelected(null);
      presentInviteAnswer(answer || {});
    } catch (e: any) {
      Alert.alert('Could not send the login details', e?.message ? String(e.message) : 'Try again in a moment.');
    } finally {
      setMemberBusy(false);
    }
  }

  return (
    <View style={[styles.container, { backgroundColor: colors.background }]}>
      <ScrollView
        contentContainerStyle={styles.content}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={colors.textMuted} />}
      >
        <View style={[styles.card, { backgroundColor: colors.surface }]}>
          <Text style={[styles.cardTitle, { color: colors.text }]}>Your team</Text>
          <Text style={[styles.cardSub, { color: colors.textMuted }]}>{seatText}</Text>
          {loadError ? (
            <Text style={{ color: colors.warning, marginTop: 8, fontSize: 13 }}>
              {loadError} Pull down to try again.
            </Text>
          ) : null}
        </View>

        {loading ? (
          <ActivityIndicator color={colors.textMuted} style={{ marginTop: 24 }} />
        ) : (
          members.map(member => {
            const isMe = !!me && member.id === me.id;
            const owner = member.is_owner === true;
            const canTouch = manager && !owner && !isMe;
            return (
              <TouchableOpacity
                key={member.id}
                activeOpacity={canTouch ? 0.6 : 1}
                onPress={() => {
                  if (canTouch) setSelected(member);
                }}
                accessibilityRole={canTouch ? 'button' : undefined}
                accessibilityLabel={canTouch ? `Manage ${member.name || member.email}` : undefined}
                style={[styles.row, { backgroundColor: colors.surface }]}
              >
                <View style={[styles.avatar, { backgroundColor: colors.primary }]}>
                  <Text style={styles.avatarText}>
                    {(member.name || member.email || 'U').trim().charAt(0).toUpperCase()}
                  </Text>
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={[styles.rowName, { color: colors.text }]} numberOfLines={1}>
                    {member.name || member.email}
                    {isMe ? ' (you)' : ''}
                  </Text>
                  <Text style={[styles.rowEmail, { color: colors.textMuted }]} numberOfLines={1}>
                    {member.email}
                  </Text>
                </View>
                <View style={[styles.badge, { backgroundColor: colors.primary + '20' }]}>
                  <Text style={[styles.badgeText, { color: colors.primary }]}>{roleLabel(member)}</Text>
                </View>
                {canTouch ? <Ionicons name="chevron-forward" size={18} color={colors.textMuted} /> : null}
              </TouchableOpacity>
            );
          })
        )}

        {manager ? (
          roomForMore ? (
            <TouchableOpacity
              style={[styles.primaryButton, { backgroundColor: colors.primary }]}
              onPress={() => {
                resetInvite();
                setShowInvite(true);
              }}
              accessibilityRole="button"
              accessibilityLabel="Invite a teammate"
            >
              <Ionicons name="person-add" size={18} color="#fff" />
              <Text style={styles.primaryButtonText}>Invite a teammate</Text>
            </TouchableOpacity>
          ) : (
            <View style={[styles.card, { backgroundColor: colors.surface }]}>
              <Text style={{ color: colors.text, fontSize: 14, fontWeight: '600' }}>Every seat is in use</Text>
              <Text style={{ color: colors.textMuted, fontSize: 13, marginTop: 4 }}>
                {typeof roster?.seats?.best_limit === 'number' && roster!.seats!.best_limit! > (roster?.seats?.limit || 0)
                  ? 'A bigger plan includes more seats — open Plans & Upgrade to request one.'
                  : 'No plan on this install includes more seats yet — contact us if you need another login.'}
              </Text>
              <TouchableOpacity onPress={() => navigation.navigate('Upgrade')} style={{ marginTop: 10 }}>
                <Text style={{ color: colors.primary, fontWeight: '600' }}>Open Plans & Upgrade</Text>
              </TouchableOpacity>
            </View>
          )
        ) : (
          <Text style={[styles.footNote, { color: colors.textMuted }]}>
            Only the workspace owner or an admin can add or change teammates.
          </Text>
        )}
      </ScrollView>

      {/* Invite */}
      <Modal visible={showInvite} animationType="slide" transparent onRequestClose={() => setShowInvite(false)}>
        <View style={styles.modalBackdrop}>
          <View style={[styles.modalCard, { backgroundColor: colors.surface }]}>
            <Text style={[styles.modalTitle, { color: colors.text }]}>Invite a teammate</Text>
            <Text style={[styles.cardSub, { color: colors.textMuted }]}>
              They get a login by email. You choose the level; they can change their password once
              they sign in.
            </Text>
            <TextInput
              value={inviteName}
              onChangeText={setInviteName}
              placeholder="Name (optional)"
              placeholderTextColor={colors.textMuted}
              style={[styles.input, { color: colors.text, borderColor: colors.border }]}
            />
            <TextInput
              value={inviteEmail}
              onChangeText={setInviteEmail}
              placeholder="name@company.com"
              placeholderTextColor={colors.textMuted}
              autoCapitalize="none"
              keyboardType="email-address"
              style={[styles.input, { color: colors.text, borderColor: colors.border }]}
            />
            <Text style={[styles.fieldLabel, { color: colors.textMuted }]}>Level</Text>
            <View style={styles.chips}>
              {CUSTOMER_ROLES.map(role => {
                const on = inviteRole === role.value;
                return (
                  <TouchableOpacity
                    key={role.value}
                    onPress={() => setInviteRole(role.value)}
                    style={[
                      styles.chip,
                      { borderColor: on ? colors.primary : colors.border, backgroundColor: on ? colors.primary + '20' : 'transparent' },
                    ]}
                  >
                    <Text style={{ color: on ? colors.primary : colors.text, fontSize: 13 }}>{role.label}</Text>
                  </TouchableOpacity>
                );
              })}
            </View>
            <Text style={{ color: colors.textMuted, fontSize: 12, marginTop: 2 }}>
              {CUSTOMER_ROLES.find(r => r.value === inviteRole)?.hint || ''}
            </Text>
            {inviteError ? <Text style={{ color: colors.error, fontSize: 13, marginTop: 8 }}>{inviteError}</Text> : null}
            <View style={styles.modalActions}>
              <TouchableOpacity onPress={() => setShowInvite(false)} style={styles.secondaryButton}>
                <Text style={{ color: colors.textMuted, fontWeight: '600' }}>Cancel</Text>
              </TouchableOpacity>
              <TouchableOpacity
                onPress={submitInvite}
                disabled={inviteBusy}
                style={[styles.primaryButton, { backgroundColor: colors.primary, opacity: inviteBusy ? 0.6 : 1, flex: 1 }]}
              >
                {inviteBusy ? (
                  <ActivityIndicator color="#fff" />
                ) : (
                  <Text style={styles.primaryButtonText}>Send invitation</Text>
                )}
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>

      {/* Manage one member */}
      <Modal visible={!!selected} animationType="slide" transparent onRequestClose={() => setSelected(null)}>
        <View style={styles.modalBackdrop}>
          <View style={[styles.modalCard, { backgroundColor: colors.surface }]}>
            <Text style={[styles.modalTitle, { color: colors.text }]}>{selected ? roleLabel(selected) : ''}</Text>
            <Text style={[styles.cardSub, { color: colors.textMuted }]}>
              {selected ? `${selected.name || ''} ${selected.email}`.trim() : ''}
            </Text>
            <Text style={[styles.fieldLabel, { color: colors.textMuted }]}>Level in this workspace</Text>
            <View style={styles.chips}>
              {CUSTOMER_ROLES.map(role => {
                const on = selected ? selected.role === role.value : false;
                return (
                  <TouchableOpacity
                    key={role.value}
                    disabled={memberBusy}
                    onPress={() => selected && changeRole(selected, role.value)}
                    style={[
                      styles.chip,
                      { borderColor: on ? colors.primary : colors.border, backgroundColor: on ? colors.primary + '20' : 'transparent' },
                    ]}
                  >
                    <Text style={{ color: on ? colors.primary : colors.text, fontSize: 13 }}>{role.label}</Text>
                  </TouchableOpacity>
                );
              })}
            </View>
            <TouchableOpacity
              disabled={memberBusy}
              onPress={() => selected && resendDetails(selected)}
              style={[styles.actionRow, { borderColor: colors.border }]}
            >
              <Ionicons name="mail" size={18} color={colors.primary} />
              <Text style={{ color: colors.text, marginLeft: 10 }}>Send login details again</Text>
            </TouchableOpacity>
            <TouchableOpacity
              disabled={memberBusy}
              onPress={() => selected && confirmRemove(selected)}
              style={[styles.actionRow, { borderColor: colors.border }]}
            >
              <Ionicons name="person-remove" size={18} color={colors.error} />
              <Text style={{ color: colors.error, marginLeft: 10 }}>Remove access</Text>
            </TouchableOpacity>
            <View style={styles.modalActions}>
              <TouchableOpacity onPress={() => setSelected(null)} style={styles.secondaryButton}>
                <Text style={{ color: colors.textMuted, fontWeight: '600' }}>Close</Text>
              </TouchableOpacity>
              {memberBusy ? <ActivityIndicator color={colors.textMuted} /> : null}
            </View>
          </View>
        </View>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  content: { padding: 16, paddingBottom: 40 },
  card: { borderRadius: 12, padding: 16, marginBottom: 12 },
  cardTitle: { fontSize: 16, fontWeight: '700' },
  cardSub: { fontSize: 13, marginTop: 4 },
  row: { flexDirection: 'row', alignItems: 'center', borderRadius: 12, padding: 12, marginBottom: 8 },
  avatar: { width: 36, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center', marginRight: 10 },
  avatarText: { color: '#fff', fontWeight: '700' },
  rowName: { fontSize: 15, fontWeight: '600' },
  rowEmail: { fontSize: 12, marginTop: 2 },
  badge: { paddingHorizontal: 10, paddingVertical: 3, borderRadius: 10, marginLeft: 8 },
  badgeText: { fontSize: 11, fontWeight: '600' },
  primaryButton: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, borderRadius: 12, paddingVertical: 14, marginTop: 12 },
  primaryButtonText: { color: '#fff', fontWeight: '700', fontSize: 15 },
  secondaryButton: { paddingVertical: 14, paddingHorizontal: 18, alignItems: 'center', justifyContent: 'center' },
  footNote: { fontSize: 12, textAlign: 'center', marginTop: 18 },
  modalBackdrop: { flex: 1, backgroundColor: '#0009', justifyContent: 'flex-end' },
  modalCard: { borderTopLeftRadius: 18, borderTopRightRadius: 18, padding: 20, paddingBottom: 28 },
  modalTitle: { fontSize: 18, fontWeight: '700' },
  input: { borderWidth: 1, borderRadius: 10, paddingHorizontal: 12, paddingVertical: 10, marginTop: 12, fontSize: 15 },
  fieldLabel: { fontSize: 12, marginTop: 14, marginBottom: 6, textTransform: 'uppercase', letterSpacing: 0.4 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: { borderWidth: 1, borderRadius: 16, paddingHorizontal: 14, paddingVertical: 7 },
  modalActions: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 16 },
  actionRow: { flexDirection: 'row', alignItems: 'center', borderTopWidth: 1, paddingVertical: 14, marginTop: 8 },
});

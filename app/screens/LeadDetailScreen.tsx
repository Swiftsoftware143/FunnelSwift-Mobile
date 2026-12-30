import React, { useState, useEffect, useRef } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  Linking,
  TextInput,
  Alert,
  ActivityIndicator,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useTheme } from '../../lib/ThemeContext';
import * as http from '../../lib/http';
import { buildLeadUpdate, buildStageMove, currentStageOf, customValue, CUSTOM_FIELD_KEYS } from '../../lib/leadUpdate';
import { leadStagesFrom } from '../../lib/leadStages';
import { assignBody, ownerChanged, ownerIdOf, ownerLabelOf, teamMembersFrom, type TeamMember } from '../../lib/leadOwner';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import TagSelector from '../components/TagSelector';
import { Icon, type IconName } from '../components/Icon';
import { StagePill } from '../components/ui';
import { cleanPhone } from '../../lib/sms';
import { openLink } from '../../lib/website';

// `custom: true` marks a field that is NOT a column on `leads` — the capture form stores it in
// `custom_fields`, so it is READ from there and WRITTEN back there (lib/leadUpdate.ts). Measured
// 2026-12-01: a scanned card's website/address/title/social were invisible on the lead, and an
// edit of them answered "Lead updated successfully" while serde dropped the unknown top-level key.
const FIELD_CONFIG: Record<string, { label: string; icon: string; keyboard?: any; custom?: boolean }> = {
  name: { label: 'Full Name', icon: 'person' },
  email: { label: 'Email', icon: 'mail', keyboard: 'email-address' },
  phone: { label: 'Phone', icon: 'call', keyboard: 'phone-pad' },
  company: { label: 'Company', icon: 'business' },
  source: { label: 'Source', icon: 'flag' },
  notes: { label: 'Notes', icon: 'document-text' },
  first_name: { label: 'First Name', icon: 'person' },
  last_name: { label: 'Last Name', icon: 'person' },
  website: { label: 'Website', icon: 'globe', keyboard: 'url', custom: true },
  address: { label: 'Address', icon: 'location', custom: true },
  title: { label: 'Title / Position', icon: 'briefcase', custom: true },
  social: { label: 'Social (LinkedIn, etc.)', icon: 'link', keyboard: 'url', custom: true },
};

/** The value the screen paints for a field, from the place it actually lives. */
function fieldValueOf(lead: any, key: string): any {
  return FIELD_CONFIG[key]?.custom ? customValue(lead, key) : lead?.[key];
}

/** Edit-form seed for the custom_fields keys, so the rep edits the CURRENT value, not a blank. */
function customSeeds(lead: any): Record<string, string> {
  const out: Record<string, string> = {};
  for (const key of CUSTOM_FIELD_KEYS) out[key] = customValue(lead, key);
  return out;
}

const ADDABLE_FIELDS: { key: string; label: string; icon: string }[] = [
  { key: 'first_name', label: 'First Name', icon: 'person' },
  { key: 'last_name', label: 'Last Name', icon: 'person' },
  { key: 'website', label: 'Website', icon: 'globe' },
  { key: 'address', label: 'Address', icon: 'location' },
  { key: 'title', label: 'Title / Position', icon: 'briefcase' },
  { key: 'social', label: 'Social (LinkedIn, etc.)', icon: 'link' },
];

export default function LeadDetailScreen({ route, navigation }: any) {
  const initialLead = route.params?.lead || {};
  const [lead, setLead] = useState<any>(initialLead);
  const [editing, setEditing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [showTagSelector, setShowTagSelector] = useState(false);
  const [selectedTags, setSelectedTags] = useState<string[]>([]);
  const [availableTags, setAvailableTags] = useState<any[]>([]);
  const [editForm, setEditForm] = useState<Record<string, string>>({});
  const [activeFields, setActiveFields] = useState<string[]>([]);
  // Who can own this lead, and the rep's current pick. The pick starts as the lead's own
  // assigned_to and only travels to the server when it actually changed.
  const [members, setMembers] = useState<TeamMember[]>([]);
  const [ownerSel, setOwnerSel] = useState<string | null>(null);
  const ownerSeeded = useRef(false);
  // The workspace's own pipeline vocabulary (tenant_settings.lead_stages). The picker used to be
  // the seven defaults hardcoded in this file, so a workspace that renamed a stage could not move a
  // lead into it from the phone, and could move one into a stage the workspace does not have.
  const [settingsMap, setSettingsMap] = useState<Record<string, any> | null>(null);

  useEffect(() => {
    let alive = true;
    http
      .getSettings()
      .then(settings => {
        if (alive) setSettingsMap(settings);
      })
      .catch(() => {
        // A failed read leaves the default list painted; it never hides the stage picker.
      });
    return () => {
      alive = false;
    };
  }, []);

  // The lead's own stage stays in the list even when the workspace has renamed that column, so an
  // older lead keeps its label and the picker never shows a value outside its own options.
  // Only `lead.stage` counts here — `lead.status` is a different, lowercase lifecycle and must never
  // be injected into the pipeline picker as if it were a column.
  const stageOptions = leadStagesFrom(settingsMap, lead && lead.stage ? String(lead.stage) : undefined);

  function addField(key: string) {
    if (!activeFields.includes(key)) {
      setActiveFields([...activeFields, key]);
      setEditForm(f => ({ ...f, [key]: '' }));
    }
  }

  const { colors } = useTheme();
  const insets = useSafeAreaInsets();


  useEffect(() => {
    fetchTagsAndPopulate();
  }, []);

  async function fetchTagsAndPopulate() {
    // Fetch tags from API
    try {
      const tags = await http.getTags();
      if (tags && tags.length > 0) {
        setAvailableTags(tags.map((t: any) => ({
          id: t.id,
          name: t.name,
          displayName: t.name,
          color: t.color || '#5B4DF5',
          group: 'Tags',
          groupId: t.group_id || 'default',
          is_system: t.is_system,
        })));
      }
    } catch {}

    // The workspace's people, read with the tags so the owner picker is ready when Edit opens.
    // A failed read leaves `members` empty, which HIDES the picker: offering "Unassigned" alone
    // would let one tap wipe a real assignment.
    try {
      const team = await http.getTeamMembers();
      setMembers(teamMembersFrom(team));
      if (!ownerSeeded.current) {
        setOwnerSel(ownerIdOf(lead));
        ownerSeeded.current = true;
      }
    } catch {}

    // Parse existing tags
    const existingTags = lead.tags
      ? (Array.isArray(lead.tags) ? lead.tags : [])
      : [];
    setSelectedTags(existingTags);

    // Populate edit form from lead data
    setEditForm({
      name: lead.name || '',
      email: lead.email || '',
      phone: lead.phone || '',
      company: lead.company || '',
      source: lead.source || '',
      notes: lead.notes || '',
      stage: currentStageOf(lead),
      ...customSeeds(lead),
    });
  }

  async function fetchFreshLead() {
    try {
      if (!lead.id) return;
      const fresh = await http.getLead(lead.id);
      if (fresh) {
        setLead(fresh);
        // The owner the SERVER now holds — so reopening Edit shows the saved truth, not the pick.
        setOwnerSel(ownerIdOf(fresh));
        ownerSeeded.current = true;
        const existingTags = fresh.tags
          ? (Array.isArray(fresh.tags) ? fresh.tags : [])
          : [];
        setSelectedTags(existingTags);
        setEditForm({
          name: fresh.name || '',
          email: fresh.email || '',
          phone: fresh.phone || '',
          company: fresh.company || '',
          source: fresh.source || '',
          notes: fresh.notes || '',
          stage: currentStageOf(fresh),
          ...customSeeds(fresh),
        });
      }
    } catch (e) {
      // silent — keep local state
    }
  }

  function handleToggleTag(tagName: string) {
    setSelectedTags(prev =>
      prev.includes(tagName)
        ? prev.filter(t => t !== tagName)
        : [...prev, tagName]
    );
  }

  async function handleSave() {
    setSaving(true);
    // The catalogue goes WITH the names: only tag ids fire the server's tag writer (rules,
    // provisioning, attribution), so the edit needs the id lookup the list screen already loaded.
    const payload = buildLeadUpdate(lead, editForm, selectedTags, availableTags);
    // The stage has its OWN door: the field update above writes the column silently, while
    // `POST /leads/:id/stage` records the move in the workspace's activity feed and enqueues the
    // CRM push (measured live 2026-12-07). Sending it in the PUT made a phone move invisible.
    const stageMove = buildStageMove(lead, editForm);
    // The owner has its own route (POST /leads/:id/assign), so it is decided separately: a rep
    // who only reassigns the lead must still get a save, and a field edit must not need one.
    const reassign = ownerChanged(lead, ownerSel);

    // Nothing changed is not "saved": saying so would claim a write that never happened.
    if (Object.keys(payload).length === 0 && !reassign && !stageMove) {
      setEditing(false);
      setSaving(false);
      return;
    }

    try {
      if (Object.keys(payload).length > 0) {
        await http.updateLead(lead.id, payload);
      }
      if (stageMove) {
        await http.updateLeadStage(lead.id, stageMove);
      }
      if (reassign) {
        await http.assignLead(lead.id, assignBody(ownerSel).assigned_to);
      }
      await fetchFreshLead();
      setEditing(false);
      Alert.alert(
        'Saved',
        stageMove ? `Lead updated and moved to ${stageMove}.` : 'Lead updated successfully.',
      );
    } catch (err: any) {
      Alert.alert('Error', err.message || 'Failed to update lead.');
    } finally {
      setSaving(false);
    }
  }

  const displayName = lead.name || lead.email || 'Unknown';
  const stage = lead.stage || lead.status || 'New';

  const phone = cleanPhone(lead.phone);
  const actions: { label: string; icon: IconName; onPress?: () => void }[] = [
    { label: 'Call', icon: 'call', onPress: phone ? () => openLink(`tel:${phone}`) : undefined },
    { label: 'Text', icon: 'message', onPress: phone ? () => openLink(`sms:${phone}`) : undefined },
    { label: 'Email', icon: 'mail', onPress: lead.email ? () => openLink(`mailto:${lead.email}`) : undefined },
    { label: 'Campaign', icon: 'campaign', onPress: phone ? () => navigation.navigate('Campaigns', { lead }) : undefined },
  ];

  // Determine visible fields (only show what has data)
  const visibleFields = Object.entries(FIELD_CONFIG).filter(([key]) => {
    if (editing) return true; // Show all in edit mode
    // A lead with one name doesn't need it listed twice.
    if (key === 'first_name' && fieldValueOf(lead, key) === fieldValueOf(lead, 'name')) return false;
    return !!fieldValueOf(lead, key);
  });

  return (
    <ScrollView style={[styles.container, { backgroundColor: colors.background }]} contentContainerStyle={{ paddingBottom: insets.bottom + 24 }}>
      <View style={[styles.header, { backgroundColor: colors.surface }]}>
        {editing ? (
          <TextInput
            style={[styles.editTitle, { color: colors.text, borderBottomColor: colors.border }]}
            value={editForm.name}
            onChangeText={t => setEditForm(f => ({ ...f, name: t }))}
            placeholder="Full Name"
            placeholderTextColor={colors.textMuted}
          />
        ) : (
          <Text style={[styles.leadName, { color: colors.text }]}>{displayName}</Text>
        )}

        {editing ? (
          <View style={styles.stageSelector}>
            {stageOptions.map(s => (
              <TouchableOpacity
                key={s}
                style={[
                  styles.stageOption,
                  { backgroundColor: editForm.stage === s ? colors.primary : colors.surfaceLight },
                ]}
                onPress={() => setEditForm(f => ({ ...f, stage: s }))}
              >
                <Text style={[
                  styles.stageOptionText,
                  { color: editForm.stage === s ? '#fff' : colors.text },
                ]}>{s}</Text>
              </TouchableOpacity>
            ))}
          </View>
        ) : (
          <View style={styles.pill}><StagePill stage={stage} /></View>
        )}
        {!editing && (
          <View style={styles.quickRow}>
            {actions.map(a => (
              <TouchableOpacity key={a.label} onPress={a.onPress} disabled={!a.onPress} accessibilityRole="button" accessibilityLabel={a.label}
                accessibilityState={{ disabled: !a.onPress }}
                style={[styles.quick, { backgroundColor: colors.surfaceLight, borderColor: colors.border, opacity: a.onPress ? 1 : 0.45 }]}>
                <Icon name={a.icon} color={colors.link} />
                <Text style={[styles.quickText, { color: colors.text }]}>{a.label}</Text>
              </TouchableOpacity>
            ))}
          </View>
        )}

        {lead.score != null && (
          <Text style={[styles.score, { color: colors.link }]}>Score: {lead.score}</Text>
        )}
      </View>

      {/* Owner — whose lead this is. The server route (POST /leads/:id/assign) and the team list
          both existed while the phone showed and set neither (measured 2026-12-07), so a rep could
          not see whose lead they were working and a manager could not hand one on from the phone. */}
      <View style={styles.section}>
        <Text style={[styles.sectionTitle, { color: colors.text }]}>Assigned to</Text>
        {editing && members.length > 0 ? (
          <View style={styles.stageSelector}>
            {[{ id: '', label: 'Unassigned' }, ...members.map(m => ({
              id: String(m.id),
              label: (m.name || m.email || 'Teammate').trim() || 'Teammate',
            }))].map(opt => (
              <TouchableOpacity
                key={opt.id || 'none'}
                style={[styles.stageOption, {
                  backgroundColor: (ownerSel || '') === opt.id ? colors.primary : colors.surfaceLight,
                }]}
                onPress={() => setOwnerSel(opt.id === '' ? null : opt.id)}
              >
                <Text style={[styles.stageOptionText, {
                  color: (ownerSel || '') === opt.id ? '#fff' : colors.text,
                }]}>{opt.label}</Text>
              </TouchableOpacity>
            ))}
          </View>
        ) : (
          <View style={[styles.card, { backgroundColor: colors.surface }]}>
            <View style={styles.infoRow}>
              <Ionicons
                name="person-circle-outline"
                size={18}
                color={ownerIdOf(lead) ? colors.link : colors.textMuted}
              />
              <Text style={[styles.infoText, { color: ownerIdOf(lead) ? colors.text : colors.textMuted }]}>
                {ownerLabelOf(lead, members)}
              </Text>
            </View>
          </View>
        )}
      </View>

      <View style={styles.section}>
        <Text style={[styles.sectionTitle, { color: colors.text }]}>Contact</Text>
        <View style={[styles.card, { backgroundColor: colors.surface }]}>
          {visibleFields.map(([key, config]) => {
            if (key === 'notes') return null; // Notes below
            if (editing) {
              return (
                <View key={key} style={styles.editFieldContainer}>
                  <Text style={[styles.editFieldLabel, { color: colors.textMuted }]}>{config.label}</Text>
                  <TextInput
                    style={[styles.editInput, {
                      backgroundColor: colors.surfaceLight,
                      borderColor: colors.border,
                      color: colors.text,
                    }]}
                    placeholder={config.label}
                    placeholderTextColor={colors.textMuted}
                    value={editForm[key] || ''}
                    onChangeText={t => setEditForm(f => ({ ...f, [key]: t }))}
                    keyboardType={config.keyboard as any}
                    autoCapitalize="none"
                  />
                </View>
              );
            }

            const value = fieldValueOf(lead, key);
            if (!value) return null;

            const isClickable = key === 'email' || key === 'phone';
            return (
              <TouchableOpacity
                key={key}
                style={styles.infoRow}
                onPress={() => {
                  if (key === 'email') Linking.openURL(`mailto:${value}`);
                  if (key === 'phone') Linking.openURL(`tel:${value}`);
                }}
                disabled={!isClickable}
              >
                <Ionicons name={config.icon as any} size={18} color={isClickable ? colors.link : colors.textMuted} />
                <Text style={[styles.infoText, { color: isClickable ? colors.link : colors.text }]}>{value}</Text>
              </TouchableOpacity>
            );
          })}
        </View>
      </View>

      <View style={styles.section}>
        <Text style={[styles.sectionTitle, { color: colors.text }]}>Tags</Text>
        <TouchableOpacity
          style={[styles.card, styles.tagCard, { backgroundColor: colors.surface }]}
          onPress={() => setShowTagSelector(true)}
        >
          <View style={styles.tagRow}>
            {selectedTags.length > 0 ? (
              selectedTags.map(tag => (
                <View key={tag} style={[styles.miniTag, { backgroundColor: colors.primary + '30' }]}>
                  <Text style={[styles.miniTagText, { color: colors.link }]}>{tag}</Text>
                </View>
              ))
            ) : (
              <Text style={[styles.noTagsText, { color: colors.textMuted }]}>No tags yet — tap to add</Text>
            )}
          </View>
          <Ionicons name="chevron-forward" size={18} color={colors.textMuted} />
        </TouchableOpacity>
      </View>

      {/* Notes */}
      <View style={styles.section}>
        <Text style={[styles.sectionTitle, { color: colors.text }]}>Notes</Text>
        {editing ? (
          <TextInput
            style={[styles.editInput, styles.editNotes, {
              backgroundColor: colors.surfaceLight,
              borderColor: colors.border,
              color: colors.text,
            }]}
            placeholder="Add notes..."
            placeholderTextColor={colors.textMuted}
            value={editForm.notes || ''}
            onChangeText={t => setEditForm(f => ({ ...f, notes: t }))}
            multiline
            numberOfLines={5}
            textAlignVertical="top"
          />
        ) : (
          <View style={[styles.card, { backgroundColor: colors.surface }]}>
            <Text style={[styles.notesText, { color: colors.text }]}>
              {lead.notes || 'No notes'}
            </Text>
          </View>
        )}
      </View>

      {/* Add Field chips --- only in edit mode */}
      {editing && (() => {
        const usedKeys = Object.keys(editForm);
        const available = ADDABLE_FIELDS.filter(f => !usedKeys.includes(f.key));
        if (available.length === 0) return null;
        return (
          <View style={styles.section}>
            <Text style={[styles.sectionTitle, { color: colors.text }]}>Add Field</Text>
            <View style={[styles.card, { backgroundColor: colors.surface, flexDirection: "row", flexWrap: "wrap", gap: 6 }]}>
              {available.map(field => (
                <TouchableOpacity
                  key={field.key}
                  style={[styles.addFieldChip, { backgroundColor: colors.surfaceLight, borderColor: colors.border }]}
                  onPress={() => addField(field.key)}
                >
                  <Ionicons name={field.icon as any} size={14} color={colors.link} />
                  <Text style={[styles.addFieldChipText, { color: colors.text }]}>{field.label}</Text>
                </TouchableOpacity>
              ))}
            </View>
          </View>
        );
      })()}

      {/* Dates */}
      <View style={[styles.card, { backgroundColor: colors.surface }]}>
        <View style={styles.infoRow}>
          <Ionicons name="calendar" size={16} color={colors.textMuted} />
          <Text style={[styles.infoText, { color: colors.textMuted, fontSize: 13 }]}>
            Created: {lead.created_at ? new Date(lead.created_at).toLocaleDateString() : 'N/A'}
          </Text>
        </View>
        <View style={styles.infoRow}>
          <Ionicons name="refresh" size={16} color={colors.textMuted} />
          <Text style={[styles.infoText, { color: colors.textMuted, fontSize: 13 }]}>
            Updated: {lead.updated_at ? new Date(lead.updated_at).toLocaleDateString() : 'N/A'}
          </Text>
        </View>
      </View>

      {/* Actions */}
      {editing ? (
        <View style={styles.editActions}>
          <TouchableOpacity
            style={[styles.actionBtn, { backgroundColor: colors.primary }]}
            onPress={handleSave}
            disabled={saving}
          >
            {saving ? (
              <ActivityIndicator color="#fff" />
            ) : (
              <>
                <Ionicons name="checkmark" size={18} color="#fff" />
                <Text style={styles.actionBtnText}>Save</Text>
              </>
            )}
          </TouchableOpacity>
          <TouchableOpacity
            style={[styles.actionBtn, { backgroundColor: colors.surface }]}
            onPress={() => { setEditing(false); fetchFreshLead(); }}
          >
            <Text style={[styles.actionBtnText, { color: colors.text }]}>Cancel</Text>
          </TouchableOpacity>
        </View>
      ) : (
        <>
          <TouchableOpacity
            style={[styles.editTrigger, { backgroundColor: colors.primary }]}
            onPress={() => setEditing(true)}
          >
            <Ionicons name="create" size={18} color="#fff" />
            <Text style={styles.actionBtnText}>Edit Lead</Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={[styles.deleteTrigger, { borderColor: colors.error }]}
            onPress={() => {
              Alert.alert(
                'Delete Lead',
                `Are you sure you want to delete ${lead.name || 'this lead'}?`,
                [
                  { text: 'Cancel', style: 'cancel' },
                  {
                    text: 'Delete',
                    style: 'destructive',
                    onPress: async () => {
                      try {
                        await http.deleteLead(lead.id);
                        Alert.alert('Deleted', 'Lead has been deleted.');
                        navigation.goBack();
                      } catch (err: any) {
                        Alert.alert('Error', err.message || 'Failed to delete lead.');
                      }
                    }
                  },
                ]
              );
            }}
          >
            <Ionicons name="trash" size={18} color={colors.error} />
            <Text style={[styles.actionBtnText, { color: colors.error }]}>Delete Lead</Text>
          </TouchableOpacity>
        </>
      )}

      <TagSelector
        visible={showTagSelector}
        selectedTags={selectedTags}
        onToggleTag={handleToggleTag}
        onClose={() => setShowTagSelector(false)}
        availableTags={availableTags}
      />
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  header: { padding: 20, alignItems: 'center' },
  leadName: { fontSize: 22, fontWeight: 'bold', textAlign: 'center', marginBottom: 10 },
  editTitle: { fontSize: 22, fontWeight: 'bold', textAlign: 'center', borderBottomWidth: 1, marginBottom: 10, paddingBottom: 6, width: '100%' },
  pill: { marginBottom: 12 },
  quickRow: { flexDirection: 'row', gap: 8, alignSelf: 'stretch', marginBottom: 10 },
  quick: { flex: 1, minHeight: 60, borderRadius: 14, borderWidth: 1, alignItems: 'center', justifyContent: 'center', gap: 5 },
  quickText: { fontSize: 12, fontWeight: '600' },
  stageSelector: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', gap: 5, marginBottom: 10 },
  stageOption: { paddingHorizontal: 10, paddingVertical: 5, borderRadius: 10 },
  stageOptionText: { fontSize: 11, fontWeight: '500' },
  score: { fontSize: 14, fontWeight: '600' },
  section: { paddingHorizontal: 16, marginTop: 20 },
  sectionTitle: { fontSize: 16, fontWeight: '600', marginBottom: 10 },
  card: { padding: 14, borderRadius: 10, marginBottom: 10 },
  tagCard: { flexDirection: 'row', alignItems: 'center' },
  tagRow: { flex: 1, flexDirection: 'row', flexWrap: 'wrap', gap: 4 },
  miniTag: { paddingHorizontal: 7, paddingVertical: 2, borderRadius: 8 },
  miniTagText: { fontSize: 11, fontWeight: '500' },
  noTagsText: { fontSize: 13 },
  infoRow: { flexDirection: 'row', alignItems: 'center', paddingVertical: 6 },
  infoText: { fontSize: 14, marginLeft: 10, flex: 1 },
  notesText: { fontSize: 14, lineHeight: 22 },
  editFieldContainer: { marginBottom: 10 },
  editFieldLabel: { fontSize: 12, fontWeight: '600', marginBottom: 4, marginLeft: 2 },
  editRow: { marginBottom: 8 },
  editInput: { height: 44, borderWidth: 1, borderRadius: 8, paddingHorizontal: 12, fontSize: 15, marginBottom: 8 },
  editNotes: { height: 120, paddingTop: 10 },
  actions: { flexDirection: 'row', paddingHorizontal: 16, gap: 10, marginTop: 16 },
  editActions: { paddingHorizontal: 16, gap: 10, marginTop: 16, marginBottom: 32 },
  actionBtn: { flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', padding: 12, borderRadius: 8, gap: 6 },
  actionBtnText: { color: '#fff', fontSize: 14, fontWeight: '600' },
  editTrigger: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', marginHorizontal: 16, marginTop: 10, padding: 12, borderRadius: 8, gap: 6 },
  deleteTrigger: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', marginHorizontal: 16, marginTop: 8, marginBottom: 32, padding: 12, borderRadius: 8, gap: 6, borderWidth: 1 },
  addFieldChip: {
    flexDirection: 'row', alignItems: 'center',
    paddingHorizontal: 10, paddingVertical: 6,
    borderRadius: 16, borderWidth: 1, gap: 4,
  },
  addFieldChipText: { fontSize: 12, fontWeight: '500' },
});

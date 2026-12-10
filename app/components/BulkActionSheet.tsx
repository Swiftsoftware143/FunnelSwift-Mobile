import React from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  ScrollView,
  Modal,
  ActivityIndicator,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useTheme } from '../../lib/ThemeContext';

/**
 * ONE SHEET FOR "PICK SOMETHING, THEN APPLY IT TO THE LEADS I SELECTED".
 *
 * WHY IT EXISTS (2026-12-10): the Leads list's select mode could only delete. Moving a pick to a
 * stage and putting a tag on it both need a choice of several options, and RN's `Alert` cannot
 * carry a list (iOS caps its buttons at three and shows no scroll). So the choice lives here: the
 * same sheet serves the stage pick (one answer) and the tag pick (several), and its apply button
 * always says HOW MANY leads it is about to touch.
 *
 * The screen owns the calls and the outcome; this component owns none of that. It reports the
 * picks and the tap on Apply, nothing more — a sheet that claimed its own result is how a screen
 * ends up telling a rep something the server never said.
 */

export type BulkOption = {
  /** Stable key (the stage name, or the tag's name — the value the door actually takes). */
  key: string;
  label: string;
  /** A dim second line: the tag's group, or a stage hint. */
  hint?: string;
  /** Marked as already holding for every picked lead, when the caller knows (tags only). */
  note?: string;
};

interface Props {
  visible: boolean;
  title: string;
  subtitle?: string;
  options: BulkOption[];
  /** Single answer (stage) or several (tags). */
  multi?: boolean;
  selected: string[];
  onToggle: (key: string) => void;
  onApply: () => void;
  applyLabel: string;
  busy?: boolean;
  emptyNote?: string;
  onClose: () => void;
}

export default function BulkActionSheet({
  visible,
  title,
  subtitle,
  options,
  multi = false,
  selected,
  onToggle,
  onApply,
  applyLabel,
  busy = false,
  emptyNote,
  onClose,
}: Props) {
  const { colors } = useTheme();
  const count = selected.length;
  const disabled = busy || count === 0;

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <View style={styles.backdrop}>
        <TouchableOpacity style={styles.backdropFill} activeOpacity={1} onPress={busy ? undefined : onClose} />
        <View style={[styles.sheet, { backgroundColor: colors.surface, borderColor: colors.border }]}>
          <View style={styles.head}>
            <View style={{ flex: 1 }}>
              <Text style={[styles.title, { color: colors.text }]}>{title}</Text>
              {!!subtitle && (
                <Text style={[styles.subtitle, { color: colors.textMuted }]}>{subtitle}</Text>
              )}
            </View>
            <TouchableOpacity onPress={onClose} disabled={busy} hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}>
              <Ionicons name="close" size={22} color={colors.textMuted} />
            </TouchableOpacity>
          </View>

          {options.length === 0 ? (
            <Text style={[styles.empty, { color: colors.textMuted }]}>
              {emptyNote || 'There is nothing to choose from yet.'}
            </Text>
          ) : (
            <ScrollView style={styles.list} contentContainerStyle={{ paddingBottom: 4 }}>
              {options.map(opt => {
                const on = selected.includes(opt.key);
                return (
                  <TouchableOpacity
                    key={opt.key}
                    style={[
                      styles.option,
                      { backgroundColor: on ? colors.primary + '18' : colors.surfaceLight },
                    ]}
                    onPress={() => onToggle(opt.key)}
                    disabled={busy}
                    accessibilityRole={multi ? 'checkbox' : 'radio'}
                    accessibilityState={{ checked: on }}
                  >
                    <View style={{ flex: 1 }}>
                      <Text style={[styles.optionLabel, { color: colors.text }]}>{opt.label}</Text>
                      {!!(opt.hint || opt.note) && (
                        <Text style={[styles.optionHint, { color: colors.textMuted }]}>
                          {opt.hint || opt.note}
                        </Text>
                      )}
                    </View>
                    <Ionicons
                      name={on ? (multi ? 'checkbox' : 'radio-button-on') : multi ? 'square-outline' : 'radio-button-off'}
                      size={20}
                      color={on ? colors.primary : colors.textMuted}
                    />
                  </TouchableOpacity>
                );
              })}
            </ScrollView>
          )}

          <TouchableOpacity
            style={[
              styles.apply,
              { backgroundColor: disabled ? colors.surfaceLight : colors.primary, opacity: disabled ? 0.6 : 1 },
            ]}
            onPress={onApply}
            disabled={disabled}
          >
            {busy ? (
              <ActivityIndicator size="small" color="#fff" />
            ) : (
              <Text style={[styles.applyText, { color: disabled ? colors.textMuted : '#fff' }]}>
                {applyLabel}
              </Text>
            )}
          </TouchableOpacity>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, justifyContent: 'flex-end', backgroundColor: 'rgba(0,0,0,0.55)' },
  backdropFill: { flex: 1 },
  sheet: {
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
    borderTopWidth: StyleSheet.hairlineWidth,
    padding: 18,
    paddingBottom: 26,
    maxHeight: '78%',
  },
  head: { flexDirection: 'row', alignItems: 'flex-start', marginBottom: 12 },
  title: { fontSize: 17, fontWeight: '700' },
  subtitle: { fontSize: 12.5, marginTop: 4, lineHeight: 17 },
  list: { maxHeight: 380 },
  option: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 12,
    paddingHorizontal: 12,
    borderRadius: 12,
    marginBottom: 8,
  },
  optionLabel: { fontSize: 14.5, fontWeight: '600' },
  optionHint: { fontSize: 11.5, marginTop: 2 },
  empty: { fontSize: 13, lineHeight: 18, paddingVertical: 16 },
  apply: {
    marginTop: 12,
    borderRadius: 12,
    paddingVertical: 14,
    alignItems: 'center',
    justifyContent: 'center',
  },
  applyText: { fontSize: 15, fontWeight: '700' },
});

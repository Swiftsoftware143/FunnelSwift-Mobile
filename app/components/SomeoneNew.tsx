import React, { useRef, useState } from 'react';
import { KeyboardAvoidingView, Modal, Platform, Pressable, Text, TextInput, View } from 'react-native';
import { captureDisposition, isPlanRefusal } from '../../lib/captureQueue';
import { withDefaultStage } from '../../lib/captureStage';
import * as http from '../../lib/http';
import { cleanPhone } from '../../lib/sms';
import { makeStyles, useTheme } from '../../lib/theme';
import { openWebsite } from '../../lib/website';
import { Icon } from './Icon';
import { Button, LinkButton } from './ui';

type NewPerson = { id: string; name: string; phone: string; event: string };
type Known = { id: string; name: string; phone?: string | null };

const lastTen = (raw?: string | null) => (cleanPhone(raw) ?? '').replace(/\D/g, '').slice(-10);

/** Type a name and number: they're saved as a lead, then picked so their own message is ready. */
export function SomeoneNew({ initialName = '', people, onClose, onAdded, onKnown }: {
  initialName?: string;
  people: Known[];
  onClose: () => void;
  onAdded: (p: NewPerson) => void;
  /** The number already belongs to a lead, so nothing new is saved. */
  onKnown: (p: Known) => void;
}) {
  const s = useStyles();
  const { colors: c } = useTheme();
  const [name, setName] = useState(initialName);
  const [phone, setPhone] = useState('');
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  const [note, setNote] = useState<{ text: string; plan?: boolean } | null>(null);
  const saving = useRef(false);
  const phoneBox = useRef<TextInput>(null);

  async function save() {
    if (saving.current || done) return;
    const full = name.trim().replace(/\s+/g, ' ');
    const number = cleanPhone(phone);
    if (!full) return setNote({ text: 'Enter their name. The message starts with it.' });
    if (!number) return setNote({ text: 'Enter a phone number with at least 7 digits.' });
    const known = people.find(p => lastTen(p.phone) === lastTen(number));
    if (known) return onKnown(known);

    saving.current = true;
    setBusy(true);
    setNote(null);
    const [first, ...rest] = full.split(' ');
    const payload = await withDefaultStage({ source: 'Quick Add', first_name: first, ...(rest.length ? { last_name: rest.join(' ') } : {}), phone: number });
    try {
      const res: any = await http.createLead(payload);
      const id = res?.id ?? res?.data?.id;
      if (id) return onAdded({ id: String(id), name: full, phone: number, event: 'Quick Add' });
      setDone(true);
      setNote({ text: `${full} is saved. Go back and open this campaign again to text them.` });
    } catch (err: any) {
      const status = typeof err?.status === 'number' ? err.status : null;
      if (isPlanRefusal(status)) setNote({ text: err?.message || 'Your plan does not include more leads.', plan: true });
      else if (captureDisposition(status) === 'hold') {
        try {
          await http.addPendingLead(payload);
          setDone(true);
          setNote({ text: `${full} is saved on this phone. Their message needs a signal, so text them once you're back online.` });
        } catch { setNote({ text: 'This could not be saved. Try again.' }); }
      } else setNote({ text: err?.message || 'This could not be saved. Try again.' });
    } finally {
      saving.current = false;
      setBusy(false);
    }
  }

  const input = { style: s.input, placeholderTextColor: c.t3, editable: !busy && !done } as const;
  return (
    <Modal visible transparent animationType="slide" onRequestClose={onClose}>
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : 'height'} style={s.wrap}>
        <Pressable style={s.scrim} onPress={onClose} accessibilityRole="button" accessibilityLabel="Close" />
        <View style={s.sheet}>
          <View style={s.head}>
            <Text style={s.title} accessibilityRole="header">Add a person</Text>
            <Pressable onPress={onClose} hitSlop={12} accessibilityRole="button" accessibilityLabel="Cancel"><Icon name="close" size={24} color={c.t2} /></Pressable>
          </View>
          <Text style={s.sub}>They're saved as a lead and get their own message.</Text>
          <TextInput {...input} value={name} onChangeText={setName} placeholder="Name" accessibilityLabel="Name" autoCapitalize="words" autoFocus={!initialName}
            returnKeyType="next" submitBehavior="submit" onSubmitEditing={() => phoneBox.current?.focus()} />
          <TextInput {...input} ref={phoneBox} value={phone} onChangeText={setPhone} placeholder="Phone number" accessibilityLabel="Phone number" keyboardType="phone-pad"
            autoFocus={!!initialName} returnKeyType="done" onSubmitEditing={() => { void save(); }} />
          {note ? <Text style={s.note} accessibilityLiveRegion="polite">{note.text}</Text> : null}
          {note?.plan ? <View style={s.plan}><LinkButton label="Open website" onPress={openWebsite} /></View> : null}
          <Button label={done ? 'Done' : 'Save and write message'} onPress={done ? onClose : () => { void save(); }} busy={busy} style={s.go} />
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const useStyles = makeStyles(c => ({
  wrap: { flex: 1, justifyContent: 'flex-end' },
  scrim: { position: 'absolute', top: 0, bottom: 0, left: 0, right: 0, backgroundColor: c.scrim },
  sheet: { backgroundColor: c.s1, borderTopLeftRadius: 24, borderTopRightRadius: 24, borderTopWidth: 1, borderColor: c.line, padding: 20, paddingBottom: 40 },
  head: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  title: { fontSize: 20, fontWeight: '700', color: c.t1 },
  sub: { fontSize: 14, lineHeight: 20, color: c.t2, marginTop: 4, marginBottom: 4 },
  input: { minHeight: 50, borderWidth: 1, borderRadius: 12, borderColor: c.line, backgroundColor: c.s2, color: c.t1, paddingHorizontal: 14, fontSize: 16, marginTop: 12 },
  note: { fontSize: 14, lineHeight: 20, color: c.t1, marginTop: 12 },
  plan: { marginTop: 8, alignItems: 'flex-start' },
  go: { marginTop: 16 },
}));

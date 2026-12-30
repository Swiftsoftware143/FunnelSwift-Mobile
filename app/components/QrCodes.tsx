import React, { useState } from 'react';
import { ActivityIndicator, Image, Modal, Pressable, Share, StatusBar, Text, useWindowDimensions, View } from 'react-native';
import { makeStyles, useTheme } from '../../lib/theme';
import { openLink } from '../../lib/website';
import { Icon } from './Icon';
import { Button, Card, EmptyState, Row, Sheet } from './ui';

export type QrItem = { id: string; name: string; /** The code itself, drawn by the server */ imageUrl: string; shareUrl?: string; sub?: string };

type ListProps = { codes: QrItem[] | null; failed?: boolean; onRetry: () => void; onCreate: () => void };

function Body({ codes, failed, onRetry, onCreate, onPick }: ListProps & { onPick: (q: QrItem) => void }) {
  const s = useStyles();
  const { colors: c } = useTheme();
  if (codes?.length) {
    return (
      <Card>
        {codes.map((q, i) => (
          <Row key={q.id} first={i === 0} title={q.name} sub={q.sub} onPress={() => onPick(q)}
            left={<View style={s.mini}><Image source={{ uri: q.imageUrl }} style={s.miniImg} resizeMode="contain" /></View>} />
        ))}
      </Card>
    );
  }
  if (failed) return <EmptyState icon="alert" title="Couldn't load your QR codes" body="Check your signal, then try again." action="Try again" onAction={onRetry} />;
  if (!codes) return <ActivityIndicator color={c.accent2} style={s.wait} accessibilityLabel="Loading QR codes" />;
  return <EmptyState icon="qr" title="No QR codes yet" body="Make one on the website and it shows up here." action="Create on the website" onAction={onCreate} />;
}

/** The QR codes tab on the Kinetic screen. */
export function QrList(p: ListProps) {
  const [open, setOpen] = useState<QrItem | null>(null);
  return <><Body {...p} onPick={setOpen} /><QrFullScreen item={open} onClose={() => setOpen(null)} /></>;
}

/** Home > Show QR. Pick by name, then that code fills the screen. */
export function QrPicker({ visible, onClose, ...p }: ListProps & { visible: boolean; onClose: () => void }) {
  const [open, setOpen] = useState<QrItem | null>(null);
  const close = () => { setOpen(null); onClose(); };
  if (visible && open) return <QrFullScreen item={open} onClose={close} />;
  return (
    <Sheet visible={visible} onClose={close} title="Your QR codes" sub={p.codes?.length ? 'Tap one to show it full screen.' : undefined}>
      <Body {...p} onPick={setOpen} />
    </Sheet>
  );
}

export function QrFullScreen({ item, onClose }: { item: QrItem | null; onClose: () => void }) {
  return (
    <Modal visible={!!item} animationType="fade" statusBarTranslucent navigationBarTranslucent onRequestClose={onClose}>
      {item ? <Full key={item.id} item={item} onClose={onClose} /> : null}
    </Modal>
  );
}

function Full({ item, onClose }: { item: QrItem; onClose: () => void }) {
  const s = useStyles();
  const { width, height } = useWindowDimensions();
  const size = Math.min(width - 40, height * 0.55, 460);
  const [state, setState] = useState<'loading' | 'ready' | 'failed'>('loading');
  const [attempt, setAttempt] = useState(0);
  return (
    <View style={s.full}>
      <StatusBar barStyle="dark-content" />
      <Pressable style={s.x} onPress={onClose} accessibilityRole="button" accessibilityLabel="Close"><Icon name="close" size={24} color="#111111" /></Pressable>
      <Text style={s.name} accessibilityRole="header">{item.name}</Text>
      <View style={[s.code, { width: size, height: size }]}>
        {state === 'failed' ? (
          <View style={s.failed}><Text style={s.hint}>{"Couldn't load this code. Check your signal."}</Text><Button label="Try again" onPress={() => { setState('loading'); setAttempt(n => n + 1); }} /></View>
        ) : (
          <Image key={attempt} source={{ uri: item.imageUrl }} style={{ width: size, height: size }} resizeMode="contain"
            onLoad={() => setState('ready')} onError={() => setState('failed')} accessible accessibilityRole="image" accessibilityLabel={`QR code for ${item.name}`} />
        )}
        {state === 'loading' ? <ActivityIndicator style={s.over} color="#5B4DF5" /> : null}
      </View>
      <Text style={s.hint}>Have them point their camera here</Text>
      <View style={s.actions}>
        {item.shareUrl ? <Button label="Share link instead" icon="share" onPress={() => { Share.share({ message: item.shareUrl! }).catch(() => {}); }} /> : null}
        <Pressable onPress={() => openLink(item.imageUrl)} hitSlop={10} accessibilityRole="button"><Text style={s.save}>Open the picture to save it</Text></Pressable>
      </View>
    </View>
  );
}

// A full-screen code stays white in Dark too: a dark page makes codes harder to scan.
const useStyles = makeStyles(() => ({
  mini: { borderRadius: 8, overflow: 'hidden', backgroundColor: '#FFFFFF', padding: 2 },
  miniImg: { width: 42, height: 42 },
  wait: { marginVertical: 32 },
  full: { flex: 1, backgroundColor: '#FFFFFF', alignItems: 'center', justifyContent: 'center', padding: 20 },
  x: { position: 'absolute', top: 54, right: 18, width: 44, height: 44, borderRadius: 22, backgroundColor: '#EEF0F5', alignItems: 'center', justifyContent: 'center' },
  name: { fontSize: 24, fontWeight: '700', color: '#111111', textAlign: 'center', marginBottom: 14, paddingHorizontal: 44 },
  code: { alignItems: 'center', justifyContent: 'center' },
  over: { position: 'absolute' },
  failed: { gap: 14, paddingHorizontal: 24 },
  hint: { fontSize: 14, color: '#434A5C', marginTop: 12, textAlign: 'center' },
  actions: { marginTop: 20, width: 270, gap: 16, alignItems: 'stretch' },
  save: { fontSize: 14, fontWeight: '600', color: '#4B3EE6', textAlign: 'center' },
}));

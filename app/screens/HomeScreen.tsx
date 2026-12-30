import { useFocusEffect } from '@react-navigation/native';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { AppState, Image, Share, View } from 'react-native';
import { useAuth } from '../../lib/AuthContext';
import * as http from '../../lib/http';
import { readRecentLeads, toHomeLead, type LeadPages } from '../../lib/leadList';
import { toQrItems } from '../../lib/qrItems';
import { makeStyles } from '../../lib/theme';
import { DOWNLOAD_URL } from '../../lib/update';
import { openWebsite } from '../../lib/website';
import { HomeView, type Notice } from '../components/HomeView';
import { QrPicker, type QrItem } from '../components/QrCodes';
import { QuickCapture } from '../components/QuickCapture';
import UpdateBanner from '../components/UpdateBanner';

export default function HomeScreen({ navigation }: any) {
  const s = useStyles();
  const { user } = useAuth();
  const [pages, setPages] = useState<LeadPages | null>(null);
  const [failed, setFailed] = useState(false);
  const [showQr, setShowQr] = useState(false);
  const [codes, setCodes] = useState<QrItem[] | null>(null);
  const [qrFailed, setQrFailed] = useState(false);
  const [pending, setPending] = useState(0);
  const [syncNotice, setSyncNotice] = useState<Notice | null>(null);
  const [crmNotice, setCrmNotice] = useState<Notice | null>(null);
  const syncing = useRef(false);

  // One read feeds the tiles, the chart and the activity list, so they always agree.
  // A failed read keeps whatever is already on screen.
  const refresh = useCallback(async () => {
    try { setPages(await readRecentLeads()); setFailed(false); } catch { setFailed(true); }
  }, []);

  // Captures CoreSwift refused. A failed read leaves the last answer in place.
  const refreshCrm = useCallback(async () => {
    try {
      const data = await http.getDashboardStats();
      const n = Number(data?.crm_sync_failed || 0);
      setCrmNotice(n > 0 ? {
        id: 'crm', text: n === 1 ? '1 capture did not reach CoreSwift' : `${n} captures did not reach CoreSwift`,
        detail: data.crm_sync_failed_reason || undefined, action: 'Check again', onPress: () => { void refreshCrm(); },
      } : null);
    } catch { /* keep the last answer */ }
  }, []);

  const syncPending = useCallback(async () => {
    if (syncing.current) return;
    syncing.current = true;
    try {
      setPending((await http.getPendingLeads()).length);
      const result = await http.syncOfflineLeads();
      setPending(result.remaining);
      if (result.synced > 0) void refresh();
      const dismiss = () => setSyncNotice(null);
      if (result.blocked > 0) {
        // Waiting will not fix a plan limit, so don't promise a retry.
        setSyncNotice({ id: 'sync', text: result.blocked === 1 ? '1 capture was refused: your plan does not allow more leads.' : `${result.blocked} captures were refused: your plan does not allow more leads.`,
          detail: 'Still saved on this phone. Plans are on the website.', action: 'Open website', onPress: openWebsite });
      } else if (result.failed > 0) {
        setSyncNotice({ id: 'sync', text: result.failed === 1 ? '1 capture is not saved to your account yet.' : `${result.failed} captures are not saved to your account yet.`,
          detail: 'Still on this phone. It will try again by itself.', action: 'Dismiss', onPress: dismiss });
      } else dismiss();
    } catch { /* tried again next time Home opens */ } finally { syncing.current = false; }
  }, [refresh]);

  const loadQr = useCallback(async () => {
    setQrFailed(false);
    try {
      const items = toQrItems(await http.getKineticQrCodes());
      setCodes(items);
      // Warm the image cache so a code still opens where the signal is poor.
      items.slice(0, 10).forEach(q => { Image.prefetch(q.imageUrl).catch(() => {}); });
    } catch { setQrFailed(true); }
  }, []);

  useEffect(() => {
    const sub = AppState.addEventListener('change', st => { if (st === 'active') void syncPending(); });
    return () => sub.remove();
  }, [syncPending]);

  useFocusEffect(useCallback(() => {
    void refresh(); void refreshCrm(); void syncPending(); void loadQr();
  }, [refresh, refreshCrm, syncPending, loadQr]));

  const notices = [
    crmNotice,
    syncNotice ?? (pending > 0 ? { id: 'pending', text: pending === 1 ? '1 capture waiting to send' : `${pending} captures waiting to send`, action: 'Send now', onPress: () => { void syncPending(); } } : null),
  ].filter((n): n is Notice => !!n);

  const share = () => {
    Share.share({ message: `Try FunnelSwift: capture leads and text them a campaign from your phone. ${DOWNLOAD_URL}` }).catch(() => {});
  };
  const scan = () => navigation.navigate('Capture', { scan: Date.now() });

  return (
    <View style={s.screen}>
      <HomeView
        title={user?.name || 'Home'}
        leads={pages ? pages.leads.map(toHomeLead) : null}
        total={pages?.total} capped={pages?.capped} failed={failed} onRetry={refresh}
        banner={<UpdateBanner />} notices={notices}
        onScan={scan} onShowQr={() => { setShowQr(true); if (!codes) void loadQr(); }}
        onCampaign={() => navigation.navigate('Campaigns')}
        onOpenLead={id => { const lead = pages?.leads.find(l => String(l.id) === id); if (lead) navigation.navigate('LeadDetail', { lead }); }}
        onSeeAll={() => navigation.navigate('Leads')} onShare={share}
        onProfile={() => navigation.navigate('Profile')}
      />
      <QuickCapture onCaptured={() => { void refresh(); void syncPending(); }} />
      <QrPicker visible={showQr} codes={codes} failed={qrFailed} onRetry={loadQr} onClose={() => setShowQr(false)} onCreate={openWebsite} />
    </View>
  );
}

const useStyles = makeStyles(c => ({ screen: { flex: 1, backgroundColor: c.bg } }));

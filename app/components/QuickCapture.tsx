import React, { useState } from 'react';
import { openWebsite } from '../../lib/website';
import QuickCaptureModal from './QuickCaptureModal';
import { FlashDock } from './ui';

/** The flash button and the sheet it opens. Put it last inside a flex:1 screen, after the list. */
export function QuickCapture({ onCaptured }: { onCaptured?: () => void }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <FlashDock onPress={() => setOpen(true)} />
      <QuickCaptureModal visible={open} onClose={() => setOpen(false)} onCaptured={onCaptured} onSeePlans={openWebsite} />
    </>
  );
}

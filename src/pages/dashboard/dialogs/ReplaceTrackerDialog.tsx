// ReplaceTrackerDialog — replace a tracker URL on selected torrents
// Replicates old dialog-system-replaceTracker.html: old-url + new-url + tip.
// RPC contract: trackerReplace takes [trackerId, newUrl] — the id is per
// torrent, so we resolve the entered old URL against each torrent's
// trackerStats snapshot (taken when the dialog opens) and issue one
// torrent-set per torrent that actually has the tracker.

import { useState, useEffect } from 'react';
import { Modal, Input, App } from 'antd';
import { useTranslation } from 'react-i18next';
import { exec as rpcExec } from '@/core/rpc/transmission-client';
import type { Torrent } from '@/core/rpc/rpc-types';

interface Props {
  open: boolean;
  torrents: Torrent[]; // open-time snapshot of the selected torrents (needs trackerStats)
  onClose: () => void;
}

export default function ReplaceTrackerDialog({ open, torrents, onClose }: Props) {
  const { message } = App.useApp();
  const { t } = useTranslation();
  const [oldUrl, setOldUrl] = useState('');
  const [newUrl, setNewUrl] = useState('');
  const [saving, setSaving] = useState(false);

  // Reset stale input whenever the dialog is (re)opened for a new selection
  useEffect(() => {
    if (open) { setOldUrl(''); setNewUrl(''); }
  }, [open]);

  const handleOk = async () => {
    const oldU = oldUrl.trim();
    const newU = newUrl.trim();
    if (!oldU) { message.warning(t('replaceTracker.enterOld')); return; }
    if (!newU) { message.warning(t('replaceTracker.enterNew')); return; }
    setSaving(true);
    try {
      let touched = 0;
      for (const tor of torrents) {
        const stat = (tor.trackerStats ?? []).find(
          (s) => s.announce.toLowerCase() === oldU.toLowerCase(),
        );
        if (!stat) continue; // this torrent doesn't have the old tracker
        await rpcExec({
          method: 'torrent-set',
          arguments: { ids: [tor.id], trackerReplace: [stat.id, newU] },
        });
        touched++;
      }
      if (touched === 0) {
        message.warning(t('replaceTracker.notFound'));
        return;
      }
      message.success(t('replaceTracker.done'));
      setOldUrl(''); setNewUrl('');
      onClose();
    } catch (e) { message.error(e instanceof Error ? e.message : t('replaceTracker.failed')); }
    finally { setSaving(false); }
  };

  return (
    <Modal title={t('replaceTracker.title')} open={open} onOk={handleOk} onCancel={onClose}
      confirmLoading={saving} destroyOnHidden okText={t('replaceTracker.ok')} cancelText={t('replaceTracker.cancel')}
      width={480}>
      <div style={{ fontSize: 12, color: '#999', marginBottom: 12 }}>
        {t('replaceTracker.tip')}
      </div>
      <div style={{ marginBottom: 8 }}>
        <div style={{ fontSize: 12, color: '#666', marginBottom: 4 }}>{t('replaceTracker.oldUrl')}</div>
        <Input size="small" value={oldUrl} onChange={(e) => setOldUrl(e.target.value)}
          placeholder="https://tracker.example.com/announce"
          style={{ fontFamily: 'monospace', fontSize: 12 }} />
      </div>
      <div>
        <div style={{ fontSize: 12, color: '#666', marginBottom: 4 }}>{t('replaceTracker.newUrl')}</div>
        <Input size="small" value={newUrl} onChange={(e) => setNewUrl(e.target.value)}
          placeholder="https://new-tracker.example.com/announce"
          style={{ fontFamily: 'monospace', fontSize: 12 }} />
      </div>
    </Modal>
  );
}

// TorrentDetailPanel — collapsible bottom detail panel with 5 tabs
// Integrated into DashboardPage below the TorrentTable via a drag handle

import { useState } from 'react';
import { Tabs, Button, Typography, Space, Spin } from 'antd';
import { useTranslation } from 'react-i18next';
import LegacyIcon from '@/components/LegacyIcon';
import { useConfigStore } from '@/core/config/config-store';
import type { Torrent } from '@/core/rpc/rpc-types';
import { useTorrentDetail } from '@/hooks/useTorrents';
import InfoTab from './tabs/InfoTab';
import FilesTab from './tabs/FilesTab';
import TrackersTab from './tabs/TrackersTab';
import PeersTab from './tabs/PeersTab';
import ConfigTab from './tabs/ConfigTab';
import AddTrackerDialog from './dialogs/AddTrackerDialog';
import ChangeDownloadDirDialog from './dialogs/ChangeDownloadDirDialog';

const { Text } = Typography;

interface Props {
  torrentId: number;
  torrent: Torrent | undefined;
  open: boolean;
  onClose: () => void;
}

export default function TorrentDetailPanel({ torrentId, torrent, open, onClose }: Props) {
  const { t } = useTranslation();
  // Reactive store reads — getState() in render goes stale (non-subscribed)
  const detailAutoReload = useConfigStore((s) => s.autoReload);
  const detailInterval = useConfigStore((s) => s.autoReloadInterval);
  const [activeTab, setActiveTab] = useState('info');
  const [addTrackerOpen, setAddTrackerOpen] = useState(false);
  const [changeDirOpen, setChangeDirOpen] = useState(false);

  // Poll while open — the old UI refreshed the attribute panel on the same
  // timer as the list; without this the tabs freeze on open-time data.
  const { data: extendedTorrent } = useTorrentDetail(torrentId, open, {
    refetchInterval: detailAutoReload ? detailInterval * 1000 : false,
  });
  const mergedTorrent: Torrent | undefined = extendedTorrent ?? torrent;
  const hasDetailData = !!extendedTorrent;

  if (!open) return null;

  // key={torrentId}: Files/Trackers hold row-selection state. Without the key
  // antd Tabs keeps the same component when another row is clicked, so ticks
  // from torrent A stayed selected on torrent B's files/trackers and
  // Allow/Deny/Replace/Remove were sent against the wrong torrent.
  const tabItems = [
    { key: 'info', label: t('detail.info'),
      children: <InfoTab key={torrentId} torrent={mergedTorrent}
        onChangeDownloadDir={() => setChangeDirOpen(true)} /> },
    { key: 'trackers', label: t('detail.trackers'),
      children: <TrackersTab key={torrentId} torrentId={torrentId}
        trackerStats={mergedTorrent?.trackerStats}
        onAddTracker={() => setAddTrackerOpen(true)} /> },
    { key: 'files', label: t('detail.files'),
      children: <FilesTab key={torrentId} torrentId={torrentId}
        torrentName={mergedTorrent?.name ?? ''}
        files={mergedTorrent?.files}
        fileStats={mergedTorrent?.fileStats} /> },
    { key: 'peers', label: t('detail.peers'),
      children: <PeersTab key={torrentId} peers={mergedTorrent?.peers} /> },
    // Waits for the detail fetch like the other tabs: the list snapshot does
    // not carry seedRatio/seedIdle fields, and a form seeded from it would
    // write those back as "global / unset" on Save.
    { key: 'config', label: t('detail.config'),
      children: <ConfigTab key={torrentId} torrent={mergedTorrent} /> },
  ];

  const tabContentHeight = 280 - 55;

  return (
    <>
      {/* Panel body */}
      <div style={{ height: 280, background: 'var(--eui-panel-bg)',
        borderTop: '1px solid var(--eui-border)', display: 'flex', flexDirection: 'column',
        overflow: 'hidden' }}>
        {/* Header */}
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between',
          padding: '2px 8px', background: 'var(--eui-content-bg)', borderBottom: '1px solid var(--eui-toolbar-border-top)', height: 26 }}>
          <Space size={4}>
            <Text strong style={{ fontSize: 12 }}>{t('detail.torrentId', { id: torrentId })}</Text>
            {torrent && <Text style={{ fontSize: 12, color: 'var(--eui-item-text)' }} ellipsis>— {torrent.name}</Text>}
          </Space>
          <Button type="text" size="small" icon={<LegacyIcon name="close" size={14} />} onClick={onClose}
            style={{ fontSize: 12 }} />
        </div>

        {/* Tabs — classic card-style, left-positioned, compact */}
        <Tabs activeKey={activeTab} onChange={setActiveTab} tabPosition="left" size="small"
          type="card"
          style={{ flex: 1, overflow: 'hidden' }}
          tabBarStyle={{ minWidth: 56, fontSize: 11 }}
          tabBarGutter={0}
          items={tabItems.map((item) => ({
            ...item,
            label: <span style={{ fontSize: 11, padding: '0 4px' }}>{item.label}</span>,
            children: (
              <div style={{ height: tabContentHeight, overflow: 'auto', padding: 2 }}>
                {item.key !== 'info'
                  ? (!hasDetailData ? (
                    <div style={{ display: 'flex', justifyContent: 'center',
                      alignItems: 'center', height: '100%', minHeight: 120 }}>
                      <Spin size="small" />
                      <span style={{ marginLeft: 8, fontSize: 12, color: 'var(--eui-item-text)' }}>
                        {t('detail.loadingTab')}
                      </span>
                    </div>
                  ) : item.children)
                  : item.children}
              </div>
            ),
          }))} />
      </div>

      <AddTrackerDialog open={addTrackerOpen} torrentId={torrentId}
        onClose={() => setAddTrackerOpen(false)} />
      {mergedTorrent && (
        <ChangeDownloadDirDialog open={changeDirOpen} torrentIds={[torrentId]}
          currentDir={mergedTorrent.downloadDir ?? ''}
          onClose={() => setChangeDirOpen(false)} />
      )}
    </>
  );
}

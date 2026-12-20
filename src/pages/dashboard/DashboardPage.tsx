import { useState, useCallback, useMemo, useEffect, useRef } from 'react';
import type { PointerEvent as ReactPointerEvent } from 'react';
import { Button, Checkbox, Select, Tooltip, Dropdown, Input, App } from 'antd';
import type { MenuProps } from 'antd';
import { useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import LegacyIcon from '@/components/LegacyIcon';
import { copyText } from '@/lib/clipboard';
import {
  clampSidebarWidth, SIDEBAR_DEFAULT_WIDTH,
} from '@/lib/sidebar-width';
import {
  useTorrents, useSessionStats, useSessionConfig, useFreeSpace,
  useStartTorrent, useStopTorrent,
} from '@/hooks/useTorrents';
import { exec as rpcExec } from '@/core/rpc/transmission-client';
import { TorrentStatus } from '@/core/rpc/rpc-types';
import SidebarTree from './SidebarTree';
import SidebarSelectedPanel from './SidebarSelectedPanel';
import TorrentTable from './TorrentTable';
import type { SortState } from './TorrentTable';
import StatusBar from './StatusBar';
import TorrentDetailPanel from './TorrentDetailPanel';
import TorrentContextMenu from '@/components/TorrentContextMenu';
import SettingsDialog from './SettingsDialog';
import { useAppTheme } from '@/app/ThemeContext';
import { useConfigStore } from '@/core/config/config-store';
import type { Torrent } from '@/core/rpc/rpc-types';
import AddTorrentDialog from './dialogs/AddTorrentDialog';
import AboutDialog from './dialogs/AboutDialog';
import RenameDialog from './dialogs/RenameDialog';
import ChangeDownloadDirDialog from './dialogs/ChangeDownloadDirDialog';
import SetLabelsDialog from './dialogs/SetLabelsDialog';
import SpeedLimitDialog from './dialogs/SpeedLimitDialog';
import type { SpeedLimitInitial } from './dialogs/SpeedLimitDialog';
import RemoveTorrentDialog from './dialogs/RemoveTorrentDialog';
import ReplaceTrackerDialog from './dialogs/ReplaceTrackerDialog';
import AutoMatchDialog from './dialogs/AutoMatchDialog';

const REFRESH_OPTIONS = [
  { value: 5, label: '5s' },
  { value: 10, label: '10s' },
  { value: 30, label: '30s' },
  { value: 60, label: '60s' },
  { value: 120, label: '120s' },
];

const PAGE_SIZE_OPTIONS = [10, 20, 30, 40, 50, 100, 150, 200, 250, 300, 5000];

// Column key → torrent field for global sorting (column keys that differ
// from the underlying data field)
const SORT_FIELD_ALIAS: Record<string, string> = {
  eta: 'remainingTime', statusCol: 'status', idCol: 'id',
};

/**
 * Page-number box of the legacy pager (EasyUI .pagination-num). Uncontrolled on
 * purpose and keyed by the page, so a page change resets any half-typed value.
 */
function PagerPageInput({ page, max, label, onGo }: {
  page: number; max: number; label: string; onGo: (page: number) => void;
}) {
  const commit = (input: HTMLInputElement) => {
    const n = parseInt(input.value, 10);
    const next = Number.isFinite(n) ? Math.min(Math.max(1, n), max) : page;
    if (next !== page) onGo(next);
    else input.value = String(page);
  };
  return (
    <input key={page} className="pager-num" type="text" inputMode="numeric"
      defaultValue={page} aria-label={label}
      onBlur={(e) => commit(e.target)}
      onKeyDown={(e) => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur(); }} />
  );
}

export default function DashboardPage() {
  const { t } = useTranslation();
  const [selectedKey, setSelectedKey] = useState('all');
  const [selectedTrackerId, setSelectedTrackerId] = useState<string | null>(null);
  const [selectedIds, setSelectedIds] = useState<number[]>([]);
  const [searchText, setSearchText] = useState('');
  const [selectedTorrentId, setSelectedTorrentId] = useState(0);
  const [panelExpanded, setPanelExpanded] = useState(false);
  // Initialize from persisted config so saved auto-reload settings are honored.
  // Single source of truth: the persisted store (Settings dialog and the
  // toolbar both write it; reading it reactively keeps every consumer in sync)
  const autoRefresh = useConfigStore((s) => s.autoReload);
  const refreshInterval = useConfigStore((s) => s.autoReloadInterval);
  const { themeName, setThemeName } = useAppTheme();
  // Alt-speed state syncs from the session poll (old UI read it on load too);
  // null until the first session-get resolves.
  const [altSpeedEnabled, setAltSpeedEnabled] = useState<boolean | null>(null);
  const [contextMenuVisible, setContextMenuVisible] = useState(false);
  const [contextMenuPos, setContextMenuPos] = useState({ x: 0, y: 0 });
  const [contextMenuTorrent, setContextMenuTorrent] = useState<Torrent | null>(null);
  // Sidebar collapse — persisted so it survives reloads (old EasyUI west split:true).
  const [sidebarCollapsed, setSidebarCollapsed] = useState(
    () => localStorage.getItem('tr-sidebar-collapsed') === '1'
  );
  useEffect(() => {
    localStorage.setItem('tr-sidebar-collapsed', sidebarCollapsed ? '1' : '0');
  }, [sidebarCollapsed]);
  // Sidebar width — drag the split bar like old EasyUI's west resizer, persisted.
  const [sidebarWidth, setSidebarWidth] = useState(() => {
    const saved = Number(localStorage.getItem('tr-sidebar-width'));
    return clampSidebarWidth(
      saved > 0 ? saved : SIDEBAR_DEFAULT_WIDTH,
      window.innerWidth,
    );
  });
  useEffect(() => {
    localStorage.setItem('tr-sidebar-width', String(sidebarWidth));
  }, [sidebarWidth]);
  const splitDragRef = useRef<{
    startX: number; startWidth: number; moved: boolean; collapsed: boolean;
  } | null>(null);
  const onSplitPointerDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    e.currentTarget.setPointerCapture(e.pointerId);
    splitDragRef.current = {
      startX: e.clientX, startWidth: sidebarWidth, moved: false, collapsed: sidebarCollapsed,
    };
  };
  const onSplitPointerMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    const drag = splitDragRef.current;
    if (!drag || drag.collapsed) return;
    if (!drag.moved) {
      if (Math.abs(e.clientX - drag.startX) <= 3) return;
      drag.moved = true;
      document.body.style.cursor = 'col-resize';
      document.body.style.userSelect = 'none';
    }
    setSidebarWidth(clampSidebarWidth(
      drag.startWidth + e.clientX - drag.startX, window.innerWidth,
    ));
  };
  const endSplitDrag = (e: ReactPointerEvent<HTMLDivElement>) => {
    const drag = splitDragRef.current;
    splitDragRef.current = null;
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
    document.body.style.cursor = '';
    document.body.style.userSelect = '';
    if (drag && !drag.moved) setSidebarCollapsed((prev) => !prev);
  };
  const cancelSplitDrag = () => {
    splitDragRef.current = null;
    document.body.style.cursor = '';
    document.body.style.userSelect = '';
  };
  // Selected-status panel collapse — re-expands on any selection change
  // (old showStatus() expands the south region whenever rows are checked).
  const [statusCollapsed, setStatusCollapsed] = useState(false);
  useEffect(() => {
    if (selectedIds.length > 0) setStatusCollapsed(false);
  }, [selectedIds]);
  const [addTorrentOpen, setAddTorrentOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [aboutOpen, setAboutOpen] = useState(false);
  // Target snapshots freeze ids + prefill values while a dialog is open,
  // so changing the table selection mid-edit cannot corrupt the dialog.
  const [renameTarget, setRenameTarget] = useState<{ ids: number[]; name: string } | null>(null);
  const [changeDirTarget, setChangeDirTarget] = useState<{ ids: number[]; dir: string } | null>(null);
  // Snapshot prefills at open time — the torrent object identity churns every
  // 5s poll, so dialogs must never seed themselves from live props.
  const [speedLimitTarget, setSpeedLimitTarget] = useState<{
    ids: number[];
    initial: SpeedLimitInitial;
  } | null>(null);
    // Torrent snapshots — tracker ids are needed per torrent to resolve the
  // old URL (RPC trackerReplace takes [trackerId, newUrl]).
  const [replaceTrackerTarget, setReplaceTrackerTarget] = useState<{ torrents: Torrent[] } | null>(null);
  const [autoMatchTarget, setAutoMatchTarget] = useState<{ ids: number[] } | null>(null);
  const [setLabelsTarget, setSetLabelsTarget] = useState<{ ids: number[]; labels: string[] } | null>(null);
  const [removeTarget, setRemoveTarget] = useState<{ ids: number[]; deleteData: boolean } | null>(null);

  // Pagination state
  const [pageSize, setPageSize] = useState(30);
  const [currentPage, setCurrentPage] = useState(1);
  const prevFilterKey = useRef(selectedKey + (selectedTrackerId ?? ''));

  const { data: torrentData, isLoading, refetch } = useTorrents({
    interval: refreshInterval,
    autoRefresh,
  });
  const { data: sessionStats } = useSessionStats({ interval: refreshInterval, autoRefresh });
  const { data: sessionConfig } = useSessionConfig();
  const startTorrentAction = useStartTorrent();
  const stopTorrentAction = useStopTorrent();

  // Keep the toolbar alt-speed button in sync with the real session state
  const rpcAltSpeed = sessionConfig?.['alt-speed-enabled'];
  useEffect(() => {
    if (typeof rpcAltSpeed === 'boolean') setAltSpeedEnabled(rpcAltSpeed);
  }, [rpcAltSpeed]);

  const collection = torrentData?.collection;
  const downloadDir = sessionConfig?.['download-dir'];
  const { data: freeSpace } = useFreeSpace(downloadDir);

  const filteredTorrents = useMemo(() => {
    if (!collection) return [];
    let list: Torrent[];
    if (selectedKey.startsWith('folders-')) {
      // Sidebar folder node — model precomputes the torrent list per dirPath
      const folder = collection.folders[selectedKey];
      list = folder ? folder.torrents : [];
    } else if (selectedKey.startsWith('label-')) {
      // Sidebar user-label node — RPC `labels` field holds label names
      const labelName = selectedKey.slice('label-'.length);
      list = Object.values(collection.all).filter((tor) => tor.labels?.includes(labelName));
    } else {
      switch (selectedKey) {
        case 'downloading':
          list = collection.status[TorrentStatus.DOWNLOAD] ?? []; break;
        case 'sending':
          list = collection.status[TorrentStatus.SEED] ?? []; break;
        case 'paused':
          list = collection.status[TorrentStatus.STOPPED] ?? []; break;
        case 'check':
          list = collection.status[TorrentStatus.CHECK] ?? []; break;
        // wait states hang under their parents in the sidebar (old loadTorrentToList)
        case 'downloadwait':
          list = collection.status[TorrentStatus.DOWNLOAD_WAIT] ?? []; break;
        case 'seedwait':
          list = collection.status[TorrentStatus.SEED_WAIT] ?? []; break;
        case 'checkwait':
          list = collection.status[TorrentStatus.CHECK_WAIT] ?? []; break;
        case 'actively': list = collection.actively; break;
        case 'error': list = collection.error; break;
        case 'warning': list = collection.warning; break;
        default:
          if (selectedTrackerId && torrentData?.trackers[selectedTrackerId]) {
            list = torrentData.trackers[selectedTrackerId].torrents;
          } else {
            list = Object.values(collection.all);
          }
      }
    }
    if (searchText) {
      const kw = searchText.toLowerCase();
      list = list.filter((t) => t.name.toLowerCase().includes(kw));
    }
    return list;
  }, [collection, selectedKey, selectedTrackerId, searchText, torrentData]);

  // Reset page when filter changes
  useEffect(() => {
    const currentKey = selectedKey + (selectedTrackerId ?? '');
    if (currentKey !== prevFilterKey.current) {
      prevFilterKey.current = currentKey;
      setCurrentPage(1);
    }
  }, [selectedKey, selectedTrackerId]);

  // Global sort — applied to the FULL filtered list before pagination
  // (sorting only the visible page made the sort look broken past page 1).
  const [sortState, setSortState] = useState<SortState | null>(null);
  const sortedTorrents = useMemo(() => {
    if (!sortState) return filteredTorrents;
    const field = SORT_FIELD_ALIAS[sortState.key] ?? sortState.key;
    const dir = sortState.order === 'ascend' ? 1 : -1;
    return [...filteredTorrents].sort((a, b) => {
      const av = (a as unknown as Record<string, unknown>)[field];
      const bv = (b as unknown as Record<string, unknown>)[field];
      if (typeof av === 'number' && typeof bv === 'number') return (av - bv) * dir;
      return String(av ?? '').localeCompare(String(bv ?? '')) * dir;
    });
  }, [filteredTorrents, sortState]);

  const totalCount = filteredTorrents.length;
  // Clamp to the last valid page — filtering (search) or external removals
  // can shrink the list below the current page, which would show an empty table.
  const maxPage = Math.max(1, Math.ceil(totalCount / pageSize));
  const safePage = Math.min(currentPage, maxPage);
  const pagedTorrents = useMemo(() => {
    const start = (safePage - 1) * pageSize;
    return sortedTorrents.slice(start, start + pageSize);
  }, [sortedTorrents, safePage, pageSize]);

  const selectedTorrent = selectedTorrentId > 0
    ? collection?.all[selectedTorrentId] : undefined;

  const firstSelected = selectedIds.length > 0 && collection
    ? collection.all[selectedIds[0]] : undefined;

  const { message } = App.useApp();
  const qc = useQueryClient();

  // Drop selected ids that no longer exist (removed here or from another client)
  useEffect(() => {
    if (!collection) return;
    setSelectedIds((prev) => {
      const next = prev.filter((id) => collection.all[id]);
      return next.length === prev.length ? prev : next;
    });
    // Same for the detail panel target — a removed torrent must not leave a
    // nameless toggle bar with tabs spinning forever.
    setSelectedTorrentId((prev) => (prev > 0 && !collection.all[prev] ? 0 : prev));
  }, [collection]);

  const handleTreeSelect = useCallback((key: string, trackerId?: string) => {
    setSelectedKey(key);
    setSelectedTrackerId(trackerId ?? null);
    setSelectedIds([]);
  }, []);

  // A hidden "servers" node must not linger on as an invisible filter.
  const showServers = useConfigStore((s) => s.showTrackerFilter);
  useEffect(() => {
    if (!showServers && selectedTrackerId) handleTreeSelect('all');
  }, [showServers, selectedTrackerId, handleTreeSelect]);

  const handleRowSelect = useCallback((torrent: Torrent) => {
    setSelectedTorrentId(torrent.id);
    setPanelExpanded(true);
  }, []);

  const handleContextMenu = useCallback((torrent: Torrent, e: React.MouseEvent) => {
    e.preventDefault();
    setContextMenuTorrent(torrent);
    setContextMenuPos({ x: e.clientX, y: e.clientY });
    setContextMenuVisible(true);
  }, []);

  const handleCloseContextMenu = useCallback(() => {
    setContextMenuVisible(false);
  }, []);

  const handleStart = useCallback(() => {
    if (selectedIds.length > 0) {
      startTorrentAction.mutate(selectedIds, {
        onError: (e) => message.error(e instanceof Error ? e.message : String(e)),
      });
    }
  }, [selectedIds, startTorrentAction, message]);

  const handlePause = useCallback(() => {
    if (selectedIds.length > 0) {
      stopTorrentAction.mutate(selectedIds, {
        onError: (e) => message.error(e instanceof Error ? e.message : String(e)),
      });
    }
  }, [selectedIds, stopTorrentAction, message]);

  const handleDelete = useCallback(() => {
    if (selectedIds.length > 0) {
      setRemoveTarget({ ids: selectedIds, deleteData: useConfigStore.getState().deleteLocalDataByDefault });
    }
  }, [selectedIds]);

  const handleStartAll = useCallback(() => {
    const allIds = Object.keys(collection?.all ?? {}).map(Number);
    // mutate() swallows rejections — without onError a failed Start All is silent.
    if (allIds.length > 0) startTorrentAction.mutate(allIds, {
      onError: (e) => message.error(e instanceof Error ? e.message : String(e)),
    });
  }, [collection, startTorrentAction, message]);

  const handlePauseAll = useCallback(() => {
    const allIds = Object.keys(collection?.all ?? {}).map(Number);
    if (allIds.length > 0) stopTorrentAction.mutate(allIds, {
      onError: (e) => message.error(e instanceof Error ? e.message : String(e)),
    });
  }, [collection, stopTorrentAction, message]);

  const handleRename = useCallback(() => {
    if (!firstSelected) return;
    setRenameTarget({ ids: [firstSelected.id], name: firstSelected.name });
  }, [firstSelected]);

  const handleVerify = useCallback(() => {
    if (selectedIds.length > 0) {
      rpcExec({ method: 'torrent-verify', arguments: { ids: selectedIds } })
        .catch((e) => message.error(e instanceof Error ? e.message : String(e)));
    }
  }, [selectedIds, message]);

  const handleMorePeers = useCallback(() => {
    if (selectedIds.length > 0) {
      rpcExec({ method: 'torrent-reannounce', arguments: { ids: selectedIds } })
        .catch((e) => message.error(e instanceof Error ? e.message : String(e)));
    }
  }, [selectedIds, message]);

  const handleChangeDir = useCallback(() => {
    if (!firstSelected) return;
    setChangeDirTarget({ ids: [firstSelected.id], dir: firstSelected.downloadDir ?? '' });
  }, [firstSelected]);

  // Snapshot prefills at open time — the torrent object identity churns every
  // 5s poll, so dialogs must never seed themselves from live props.
  const openSpeedLimit = useCallback((ids: number[]) => {
    const src = collection?.all[ids[0]];
    setSpeedLimitTarget({
      ids,
      initial: {
        downloadLimited: !!src?.downloadLimited,
        downloadLimit: src?.downloadLimit ?? null,
        uploadLimited: !!src?.uploadLimited,
        uploadLimit: src?.uploadLimit ?? null,
        peerLimit: src?.['peer-limit'] ?? null,
      },
    });
  }, [collection]);

  const handleSpeedLimit = useCallback(() => {
    if (selectedIds.length === 0 || !firstSelected) return;
    openSpeedLimit(selectedIds);
  }, [selectedIds, firstSelected, openSpeedLimit]);

  const handleCopyPath = useCallback(async () => {
    if (!firstSelected) return;
    try {
      await copyText(firstSelected.downloadDir ?? '');
    } catch {
      // Silent no-op used to be the only feedback on plain-HTTP deployments
      // (no navigator.clipboard there) — say so instead.
      message.error(t('context.copyFailed', { label: t('toolbar.copyPath') }));
    }
  }, [firstSelected, message, t]);

  const handleQueueMove = useCallback((direction: 'top' | 'up' | 'down' | 'bottom') => {
    if (selectedIds.length === 0) return;
    const method = `queue-move-${direction}`;
    rpcExec({ method, arguments: { ids: selectedIds } })
      .catch((e) => message.error(e instanceof Error ? e.message : String(e)));
  }, [selectedIds, message]);

  const handleAltSpeedToggle = useCallback(() => {
    const newVal = !(altSpeedEnabled ?? false);
    setAltSpeedEnabled(newVal);
    rpcExec({ method: 'session-set', arguments: { 'alt-speed-enabled': newVal } })
      .then(() => qc.invalidateQueries({ queryKey: ['session', 'config'] }))
      .catch((e) => {
        setAltSpeedEnabled(!newVal); // revert on failure
        message.error(e instanceof Error ? e.message : String(e));
      });
  }, [altSpeedEnabled, message, qc]);

  const queueItems: MenuProps['items'] = [
    { key: 'top', label: t('toolbar.moveToTop'), onClick: () => handleQueueMove('top') },
    { key: 'up', label: t('toolbar.moveUp'), onClick: () => handleQueueMove('up') },
    { key: 'down', label: t('toolbar.moveDown'), onClick: () => handleQueueMove('down') },
    { key: 'bottom', label: t('toolbar.moveToBottom'), onClick: () => handleQueueMove('bottom') },
  ];

  const pluginItems: MenuProps['items'] = [
    {
      key: 'replaceTracker', label: t('toolbar.replaceTracker'),
      onClick: () => {
        if (selectedIds.length === 0 || !collection) return;
        setReplaceTrackerTarget({ torrents: selectedIds.map((id) => collection.all[id]).filter(Boolean) });
      },
    },
    {
      key: 'autoMatchDir', label: t('toolbar.autoMatchDir'),
      onClick: () => {
        // Old plugin.js: requires checked rows; dialog itself filters to
        // stopped + 0% candidates against the folder dictionary.
        if (selectedIds.length === 0) return;
        setAutoMatchTarget({ ids: selectedIds });
      },
    },
  ];

  const handleClosePanel = useCallback(() => {
    setPanelExpanded(false);
  }, []);

  const handleTogglePanel = useCallback(() => {
    if (selectedTorrentId > 0) {
      setPanelExpanded((prev) => !prev);
    }
  }, [selectedTorrentId]);

  return (
    <div className="dashboard-layout">
      {/* ════ Top Section ════ */}
      <div className="dashboard-top">
        {/* Title bar — old #m_title_layout: white panel, logo flush in the corner,
            "Theme: [select] | About" floated right */}
        <div className="dashboard-titlebar">
          <img
            src="tr-web-control/logo.png" alt="Transmission"
            onError={(e) => { (e.target as HTMLImageElement).style.display = 'none'; }}
          />
          <div className="titlebar-right">
            <span>{t('toolbar.theme')}</span>
            <Select size="small" value={themeName} style={{ width: 120 }}
              onChange={setThemeName}
              options={[
                { value: 'default', label: 'Default' },
                { value: 'gray', label: 'Gray' },
                { value: 'metro', label: 'Metro' },
                { value: 'bootstrap', label: 'Bootstrap' },
                { value: 'black', label: 'Black' },
              ]}
            />
            <span className="toolbar-divider" />
            <Button size="small" type="text" onClick={() => setAboutOpen(true)}>
              <LegacyIcon name="about" size={16} /> {t('toolbar.about')}
            </Button>
          </div>
        </div>

        {/* Toolbar — 28px compact */}
        <div className="dashboard-toolbar">
          <Tooltip title={t('toolbar.addTorrent')}>
            <Button size="small" icon={<LegacyIcon name="add-torrent" size={16} />} type="text"
              onClick={() => setAddTorrentOpen(true)}>{t('toolbar.addTorrent')}</Button>
          </Tooltip>
          <div className="toolbar-divider" />
          <Tooltip title={altSpeedEnabled ? t('toolbar.altSpeedOn') : t('toolbar.altSpeedOff')}>
            <Button size="small"
              icon={<LegacyIcon name={altSpeedEnabled ? 'alt-speed-on' : 'alt-speed-off'} size={16} />}
              type="text"
              style={{ color: altSpeedEnabled ? '#0E2D5F' : undefined }}
              onClick={handleAltSpeedToggle} />
          </Tooltip>
          <div className="toolbar-divider" />
          <Tooltip title={t('toolbar.refresh')}>
            <Button size="small" icon={<LegacyIcon name="refresh" size={16} />} type="text"
              onClick={() => refetch()} />
          </Tooltip>
          <Tooltip title={t('toolbar.settings')}>
            <Button size="small" icon={<LegacyIcon name="settings" size={16} />} type="text"
              onClick={() => setSettingsOpen(true)} />
          </Tooltip>
          <Dropdown menu={{ items: pluginItems }}>
            <Tooltip title={t('toolbar.plugins')}>
              <Button size="small" icon={<LegacyIcon name="plugins" size={16} />} type="text">{t('toolbar.plugins')}</Button>
            </Tooltip>
          </Dropdown>
          <div className="toolbar-divider" />

          <Tooltip title={t('toolbar.start')}>
            <Button size="small" icon={<LegacyIcon name="start" size={16} />} type="text"
              disabled={selectedIds.length === 0} onClick={handleStart} />
          </Tooltip>
          <Tooltip title={t('toolbar.pause')}>
            <Button size="small" icon={<LegacyIcon name="pause" size={16} />} type="text"
              disabled={selectedIds.length === 0} onClick={handlePause} />
          </Tooltip>
          <Tooltip title={t('toolbar.rename')}>
            <Button size="small" icon={<LegacyIcon name="rename" size={16} />} type="text"
              disabled={selectedIds.length !== 1} onClick={handleRename} />
          </Tooltip>
          <Tooltip title={t('toolbar.remove')}>
            <Button size="small" icon={<LegacyIcon name="remove" size={16} />} type="text"
              disabled={selectedIds.length === 0} onClick={handleDelete} />
          </Tooltip>
          <Tooltip title={t('toolbar.verify')}>
            <Button size="small" icon={<LegacyIcon name="verify" size={16} />} type="text"
              disabled={selectedIds.length === 0} onClick={handleVerify} />
          </Tooltip>
          <Tooltip title={t('toolbar.morePeers')}>
            <Button size="small" icon={<LegacyIcon name="more-peers" size={16} />} type="text"
              disabled={selectedIds.length === 0} onClick={handleMorePeers} />
          </Tooltip>
          <Tooltip title={t('toolbar.changeDir')}>
            <Button size="small" icon={<LegacyIcon name="change-dir" size={16} />} type="text"
              disabled={selectedIds.length !== 1} onClick={handleChangeDir} />
          </Tooltip>
          <Tooltip title={t('toolbar.speedLimit')}>
            <Button size="small" icon={<LegacyIcon name="speed-limit" size={16} />} type="text"
              disabled={selectedIds.length === 0} onClick={handleSpeedLimit} />
          </Tooltip>
          <Tooltip title={t('toolbar.copyPath')}>
            <Button size="small" icon={<LegacyIcon name="copy-path" size={16} />} type="text"
              disabled={selectedIds.length !== 1} onClick={handleCopyPath} />
          </Tooltip>
          <Dropdown menu={{ items: queueItems }}>
            <Tooltip title={t('toolbar.queue')}>
              <Button size="small" icon={<LegacyIcon name="queue-move" size={16} />} type="text">{t('toolbar.queue')}</Button>
            </Tooltip>
          </Dropdown>
          <div className="toolbar-divider" />

          <Tooltip title={t('toolbar.startAll')}>
            <Button size="small" icon={<LegacyIcon name="start-all" size={16} />} type="text"
              onClick={handleStartAll} />
          </Tooltip>
          <Tooltip title={t('toolbar.pauseAll')}>
            <Button size="small" icon={<LegacyIcon name="pause-all" size={16} />} type="text"
              onClick={handlePauseAll} />
          </Tooltip>

          <div style={{ flex: 1 }} />

          <span style={{ fontSize: 12, color: 'var(--eui-item-text)' }}>{t('toolbar.autoReload')}:</span>
          <Select size="small" value={refreshInterval} style={{ width: 60 }}
            onChange={(v) => useConfigStore.setState({ autoReloadInterval: v })}
            options={REFRESH_OPTIONS}
          />
          <span style={{ fontSize: 12, color: 'var(--eui-item-text)' }}>{t('toolbar.perReload')}</span>
          <Checkbox checked={autoRefresh} onChange={(e) => {
            useConfigStore.setState({ autoReload: e.target.checked });
          }}>{t('toolbar.enabled')}</Checkbox>
          <div className="toolbar-divider" />

          <Input size="small" placeholder={t('toolbar.searchPlaceholder')} prefix={<LegacyIcon name="search" size={14} />}
            style={{ width: 180 }} value={searchText}
            onChange={(e) => setSearchText(e.target.value)} allowClear
          />
        </div>
      </div>


      {/* ════ Body: Sidebar + Content ════ */}
      <div className="dashboard-body">
        <div
          className={`dashboard-sidebar${sidebarCollapsed ? ' dashboard-sidebar--collapsed' : ''}`}
          style={sidebarCollapsed ? undefined : { width: sidebarWidth }}
        >
          <div className="sidebar-tree-wrap">
            <div className="sidebar-header panel-header-bar">
              <span className="panel-title">{t('sidebar.navigation')}</span>
              <button
                type="button"
                className="panel-tool sidebar-header-collapse"
                title={t('sidebar.collapse')}
                aria-label={t('sidebar.collapse')}
                onClick={() => setSidebarCollapsed(true)}
              />
            </div>
            <SidebarTree
              collection={collection ?? null}
              trackers={torrentData?.trackers ?? {}}
              sessionStats={sessionStats ?? null}
              selectedKey={selectedKey}
              onSelect={handleTreeSelect}
            />
          </div>
          {selectedIds.length > 0 && !statusCollapsed && (
            <SidebarSelectedPanel
              selectedIds={selectedIds}
              collection={collection ?? null}
              onClear={() => setSelectedIds([])}
              onCollapse={() => setStatusCollapsed(true)}
            />
          )}
        </div>
        {/* Split bar — drag to resize (old EasyUI west split:true), tap/click to collapse,
            widens into a handle once collapsed */}
        <div
          className={`sidebar-collapse-bar${sidebarCollapsed ? ' sidebar-collapse-bar--collapsed' : ''}`}
          title={sidebarCollapsed ? t('sidebar.expand') : t('sidebar.collapse')}
          onPointerDown={onSplitPointerDown}
          onPointerMove={onSplitPointerMove}
          onPointerUp={endSplitDrag}
          onPointerCancel={cancelSplitDrag}
          onClick={(e) => { if (e.detail === 0) setSidebarCollapsed((prev) => !prev); }}
        >
          {sidebarCollapsed && <span className="sidebar-collapse-glyph">»</span>}
        </div>
        <div className="dashboard-content">
          {/* Panel header above the grid — old "Torrents" panel title */}
          <div className="panel-header-bar">
            <span className="panel-title">{t('title.list')}</span>
          </div>
          {/* Torrent table + pagination area */}
          <div style={{ flex: 1, display: 'flex', flexDirection: 'column', overflow: 'hidden' }}>
            <div className="torrent-table-wrapper" style={{ flex: 1, overflow: 'hidden' }}>
              <TorrentTable
                torrents={pagedTorrents}
                loading={isLoading}
                selectedIds={selectedIds}
                onSelectionChange={setSelectedIds}
                onContextMenu={handleContextMenu}
                onRowSelect={handleRowSelect}
                selectedTorrentId={selectedTorrentId}
                sortState={sortState}
                onSortChange={setSortState}
              />
            </div>
            {/* Pagination bar — the legacy EasyUI pager:
                [size] │ « ‹ │ Page [n] of m │ › » ⟳ ……… "Displaying from to of total" */}
            <div className="dashboard-pagination">
              <Select size="small" className="pager-page-size" value={pageSize} popupMatchSelectWidth={false}
                aria-label={t('pager.pageSize')}
                options={PAGE_SIZE_OPTIONS.map((n) => ({ value: n, label: String(n) }))}
                onChange={(size) => { setPageSize(size); setCurrentPage(1); }} />
              <span className="pager-sep" />
              <button type="button" className="pager-btn pager-first" title={t('pager.first')} aria-label={t('pager.first')}
                disabled={safePage <= 1} onClick={() => setCurrentPage(1)} />
              <button type="button" className="pager-btn pager-prev" title={t('pager.prev')} aria-label={t('pager.prev')}
                disabled={safePage <= 1} onClick={() => setCurrentPage(safePage - 1)} />
              <span className="pager-sep" />
              <span className="pager-page-text">{t('pager.before')}</span>
              <PagerPageInput page={safePage} max={maxPage} label={t('pager.page')} onGo={setCurrentPage} />
              <span className="pager-page-text">{t('pager.after', { pages: maxPage })}</span>
              <span className="pager-sep" />
              <button type="button" className="pager-btn pager-next" title={t('pager.next')} aria-label={t('pager.next')}
                disabled={safePage >= maxPage} onClick={() => setCurrentPage(safePage + 1)} />
              <button type="button" className="pager-btn pager-last" title={t('pager.last')} aria-label={t('pager.last')}
                disabled={safePage >= maxPage} onClick={() => setCurrentPage(maxPage)} />
              <button type="button" className="pager-btn pager-load" title={t('pager.reload')} aria-label={t('pager.reload')}
                onClick={() => refetch()} />
              <span className="pager-info">
                {t('pager.display', {
                  from: totalCount === 0 ? 0 : (safePage - 1) * pageSize + 1,
                  to: Math.min(safePage * pageSize, totalCount),
                  total: totalCount,
                })}
              </span>
            </div>
          </div>

          {/* ════ Detail panel toggle bar (always visible, floating style) ════ */}
          {selectedTorrentId > 0 ? (
            <>
              <div className="detail-toggle-bar" onClick={handleTogglePanel}>
                <span className="detail-toggle-text">
                  {panelExpanded ? t('detail.attribute')
                    : (<>
                        Torrent #{selectedTorrentId}
                        {selectedTorrent && <span> — {selectedTorrent.name}</span>}
                      </>)}
                </span>
                <span className="detail-toggle-icon">
                  {panelExpanded ? <LegacyIcon name="arrow-down" size={10} /> : <LegacyIcon name="arrow-up" size={10} />}
                </span>
              </div>
              {panelExpanded && (
                <TorrentDetailPanel
                  torrentId={selectedTorrentId}
                  torrent={selectedTorrent}
                  open={panelExpanded}
                  onClose={handleClosePanel}
                />
              )}
            </>
          ) : null}
        </div>
      </div>

      {/* ════ Status Bar ════ */}
      <StatusBar
        stats={sessionStats ?? null}
        sessionConfig={sessionConfig ?? null}
        freeSpaceBytes={freeSpace?.['size-bytes'] ?? null}
      />

      {/* ════ Context Menu ════ */}
      {contextMenuTorrent && (
        <TorrentContextMenu
          torrent={contextMenuTorrent}
          selectedIds={selectedIds}
          visible={contextMenuVisible}
          x={contextMenuPos.x}
          y={contextMenuPos.y}
          onClose={handleCloseContextMenu}
          onRename={(ids, name) => setRenameTarget({ ids, name })}
          onRemove={(ids, deleteData) => setRemoveTarget({ ids, deleteData })}
          onChangeDir={(ids, dir) => setChangeDirTarget({ ids, dir })}
          onSetLabels={(ids, labels) => setSetLabelsTarget({ ids, labels })}
          onSpeedLimit={(ids) => openSpeedLimit(ids)}
        />
      )}

      {/* ════ Add Torrent Dialog ════ */}
      <AddTorrentDialog
        open={addTorrentOpen}
        onClose={() => setAddTorrentOpen(false)}
        downloadDirs={torrentData?.downloadDirs ?? []}
        defaultDownloadDir={downloadDir ?? ''}
      />
      <SettingsDialog
        open={settingsOpen}
        onClose={() => setSettingsOpen(false)}
      />
      <AboutDialog open={aboutOpen} onClose={() => setAboutOpen(false)} />
      <RenameDialog open={!!renameTarget} ids={renameTarget?.ids ?? []}
        currentName={renameTarget?.name ?? ''} onClose={() => setRenameTarget(null)} />
      <ChangeDownloadDirDialog open={!!changeDirTarget} torrentIds={changeDirTarget?.ids ?? []}
        currentDir={changeDirTarget?.dir ?? ''} onClose={() => setChangeDirTarget(null)} />
      <SpeedLimitDialog open={!!speedLimitTarget} ids={speedLimitTarget?.ids ?? []}
        initial={speedLimitTarget?.initial} onClose={() => setSpeedLimitTarget(null)} />
      <ReplaceTrackerDialog open={!!replaceTrackerTarget} torrents={replaceTrackerTarget?.torrents ?? []}
        onClose={() => setReplaceTrackerTarget(null)} />
      <AutoMatchDialog open={!!autoMatchTarget} ids={autoMatchTarget?.ids ?? []}
        torrents={collection?.all ?? {}} onClose={() => setAutoMatchTarget(null)} />
      <SetLabelsDialog open={!!setLabelsTarget} ids={setLabelsTarget?.ids ?? []}
        currentLabels={setLabelsTarget?.labels ?? []} onClose={() => setSetLabelsTarget(null)} />
      <RemoveTorrentDialog open={!!removeTarget} ids={removeTarget?.ids ?? []}
        initialDeleteData={removeTarget?.deleteData ?? false} onClose={() => setRemoveTarget(null)} />
    </div>
  );
}

import { useState, useMemo, useEffect, useRef } from 'react';
import { Tree } from 'antd';
import type { TreeDataNode } from 'antd';
import LegacyIcon from '@/components/LegacyIcon';
import { useTranslation } from 'react-i18next';
import type { TorrentCollection, SessionStats, TrackerInfo } from '@/core/rpc/rpc-types';
import { TorrentStatus } from '@/core/rpc/rpc-types';
import { useConfigStore } from '@/core/config/config-store';
import { formatSize } from '@/lib/format';

/**
 * Legacy tree title: `Label <dim>(count)</dim><dim right-aligned>[total size]</dim>`
 * (old DOM: `All <span class="nav-torrents-number">(1256)</span><span class="nav-total-size">[8.24 TB]</span>`).
 */
function treeTitle(label: string, count?: number, size?: number) {
  return (
    <span className="eui-tree-title">
      {label}
      {count != null && <span className="nav-torrents-number"> ({count})</span>}
      {size != null && size > 0 && <span className="nav-total-size"> [{formatSize(size)}]</span>}
    </span>
  );
}

/** Old resetNavTorrentStatus: a "等待中" child hangs under the status node
 *  only while its wait-count is non-zero. */
function waitChildren(count: number, key: string, t: (k: string) => string): TreeDataNode[] | undefined {
  if (count <= 0) return undefined;
  return [{ title: treeTitle(t('sidebar.wait'), count), key, icon: <LegacyIcon name="tree-wait" size={16} /> }];
}

interface Props {
  collection: TorrentCollection | null;
  trackers: Record<string, TrackerInfo>;
  sessionStats: SessionStats | null;
  selectedKey: string;
  onSelect: (key: string, trackerId?: string) => void;
}

export default function SidebarTree({
  collection, trackers, sessionStats, selectedKey, onSelect,
}: Props) {
  const { t } = useTranslation();
  const userLabels = useConfigStore((s) => s.labels);
  const showServers = useConfigStore((s) => s.showTrackerFilter);
  const [expandedKeys, setExpandedKeys] = useState<string[]>([]);
  const hasExpandedRef = useRef(false);

  const seededCount = collection?.status[TorrentStatus.SEED]?.length ?? 0;
  const downloadingCount = collection?.status[TorrentStatus.DOWNLOAD]?.length ?? 0;
  const pausedCount = collection?.status[TorrentStatus.STOPPED]?.length ?? 0;
  // Old UI: check counts only active checks; each wait state hangs under its
  // parent as a dynamic "等待中" child (hidden when the count is 0).
  const checkingCount = collection?.status[TorrentStatus.CHECK]?.length ?? 0;
  const downloadWaitCount = collection?.status[TorrentStatus.DOWNLOAD_WAIT]?.length ?? 0;
  const seedWaitCount = collection?.status[TorrentStatus.SEED_WAIT]?.length ?? 0;
  const checkWaitCount = collection?.status[TorrentStatus.CHECK_WAIT]?.length ?? 0;
  const activeCount = collection?.actively.length ?? 0;
  const errorCount = collection?.error.length ?? 0;
  const warningCount = collection?.warning.length ?? 0;

  const treeData = useMemo<TreeDataNode[]>(() => {
    if (!collection) {
      return [{ title: t('detail.loading'), key: '__loading__' }];
    }

    const items: TreeDataNode[] = [
      {
        title: treeTitle(t('sidebar.all'), collection.count, collection.totalSize),
        key: 'all', icon: <LegacyIcon name="tree-home" size={16} />,
        children: [
          { title: treeTitle(t('sidebar.downloading'), downloadingCount), key: 'downloading', icon: <LegacyIcon name="tree-download" size={16} />,
            children: waitChildren(downloadWaitCount, 'downloadwait', t) },
          { title: treeTitle(t('sidebar.seeding'), seededCount), key: 'sending', icon: <LegacyIcon name="tree-seed" size={16} />,
            children: waitChildren(seedWaitCount, 'seedwait', t) },
          { title: treeTitle(t('sidebar.paused'), pausedCount), key: 'paused', icon: <LegacyIcon name="tree-pause" size={16} /> },
          { title: treeTitle(t('sidebar.checking'), checkingCount), key: 'check', icon: <LegacyIcon name="tree-check" size={16} />,
            children: waitChildren(checkWaitCount, 'checkwait', t) },
          { title: treeTitle(t('sidebar.actively'), activeCount), key: 'actively', icon: <LegacyIcon name="tree-actively" size={16} /> },
          { title: treeTitle(t('sidebar.error'), errorCount), key: 'error', icon: <LegacyIcon name="tree-error" size={16} /> },
          { title: treeTitle(t('sidebar.warning'), warningCount), key: 'warning', icon: <LegacyIcon name="tree-warning" size={16} /> },
        ],
      },
    ];

    const trackerList = Object.values(trackers);
    if (showServers && trackerList.length > 0) {
      items.push({
        title: t('sidebar.servers'), key: 'servers', icon: <LegacyIcon name="tree-servers" size={16} />, selectable: false,
        children: trackerList.map((tr) => ({
          title: treeTitle(tr.name, tr.count, tr.size),
          key: tr.nodeid, icon: <LegacyIcon name="tree-server" size={16} />,
        })),
      });
    }

    const folderList = Object.values(collection.folders ?? {});
    if (folderList.length > 0) {
      // Build a nested tree from flat folder entries.
      // Each folder's nodeid is like "folders-A" or "folders-A-B-C".
      // Parent of "folders-A-B" is "folders-A". Top-level children
      // (immediate children of "folders") become children of the root node.
      const folderNodeMap = new Map<string, TreeDataNode>();
      const topLevel: TreeDataNode[] = [];

      for (const f of folderList) {
        const normalized = (f.dirPath || '').replace(/\\/g, '/');
        const segments = normalized.split('/').filter(Boolean);
        const name = segments[segments.length - 1] || normalized || '?';
        const node: TreeDataNode = {
          title: treeTitle(name, f.count, f.size),
          key: f.nodeid,
          icon: <LegacyIcon name="tree-folder" size={16} />,
          children: [],
        };
        folderNodeMap.set(f.nodeid, node);

        const lastSep = f.nodeid.lastIndexOf('-');
        if (lastSep <= 0) {
          topLevel.push(node);
        } else {
          const parentKey = f.nodeid.substring(0, lastSep);
          if (parentKey === 'folders') {
            topLevel.push(node);
          } else {
            const parentNode = folderNodeMap.get(parentKey);
            if (parentNode && Array.isArray(parentNode.children)) {
              parentNode.children.push(node);
            } else {
              topLevel.push(node);
            }
          }
        }
      }

      // Remove empty children arrays from leaf nodes
      const cleanChildren = (nodes: TreeDataNode[]) => {
        for (const n of nodes) {
          if (Array.isArray(n.children) && n.children.length === 0) {
            delete n.children;
          } else if (Array.isArray(n.children)) {
            cleanChildren(n.children);
          }
        }
      };
      cleanChildren(topLevel);

      items.push({
        title: t('sidebar.folders'), key: 'folders', icon: <LegacyIcon name="tree-folder" size={16} />, selectable: false,
        children: topLevel,
      });
    }

    if (sessionStats) {
      const cs = sessionStats['cumulative-stats'];
      const cur = sessionStats['current-stats'];
      const fmtSecs = (s: number) => {
        const d = Math.floor(s / 86400);
        const h = Math.floor((s % 86400) / 3600);
        return d > 0 ? `${d}d ${h}h` : `${h}h`;
      };
      const leaf = (title: string, key: string): TreeDataNode => ({
        title, key, selectable: false, icon: <LegacyIcon name="tree-stat-leaf" size={16} />,
      });
      items.push({
        title: t('sidebar.statistics'), key: 'statistics', icon: <LegacyIcon name="tree-chart" size={16} />, selectable: false,
        children: [
          {
            title: t('sidebar.cumulative'), key: 'cumulative-stats', icon: <LegacyIcon name="tree-folder" size={16} />, selectable: false,
            children: [
              leaf(`${t('sidebar.uploaded')}: ${formatSize(cs.uploadedBytes)}`, 'uploadedBytes'),
              leaf(`${t('sidebar.downloaded')}: ${formatSize(cs.downloadedBytes)}`, 'downloadedBytes'),
              leaf(`${t('sidebar.files')}: ${cs.filesAdded}`, 'filesAdded'),
              leaf(`${t('sidebar.sessions')}: ${cs.sessionCount}`, 'sessionCount'),
              leaf(`${t('sidebar.activeTime')}: ${fmtSecs(cs.secondsActive)}`, 'secondsActive'),
            ],
          },
          {
            title: t('sidebar.current'), key: 'current-stats', icon: <LegacyIcon name="tree-folder" size={16} />, selectable: false,
            children: [
              leaf(`${t('sidebar.uploaded')}: ${formatSize(cur.uploadedBytes)}`, 'current-uploadedBytes'),
              leaf(`${t('sidebar.downloaded')}: ${formatSize(cur.downloadedBytes)}`, 'current-downloadedBytes'),
              leaf(`${t('sidebar.files')}: ${cur.filesAdded}`, 'current-filesAdded'),
              leaf(`${t('sidebar.sessions')}: ${cur.sessionCount}`, 'current-sessionCount'),
              leaf(`${t('sidebar.activeTime')}: ${fmtSecs(cur.secondsActive)}`, 'current-secondsActive'),
            ],
          },
        ],
      });
    }

    // User labels — mirrors old resetNavLabels(): one colored child per
    // config label; selecting filters torrents by RPC `labels` field.
    if (userLabels.length > 0) {
      items.push({
        title: t('sidebar.labels'), key: 'labels', icon: <LegacyIcon name="tree-labels" size={16} />, selectable: false,
        children: userLabels.map((l) => ({
          title: l.name,
          key: `label-${l.name}`,
          icon: <span className="sidebar-label-dot" style={{ background: l.color }} />,
        })),
      });
    }

    return items;
  }, [collection, trackers, sessionStats, t, userLabels, showServers, downloadingCount, seededCount, pausedCount, checkingCount, downloadWaitCount, seedWaitCount, checkWaitCount, activeCount, errorCount, warningCount]);

  useEffect(() => {
    if (collection && !hasExpandedRef.current) {
      hasExpandedRef.current = true;
      setExpandedKeys(['all']);
    }
  }, [collection]);

  return (
    // No antd lines or switcher icons: global.css paints every indent / switcher
    // cell from the upstream EasyUI theme sprite, exactly like the legacy tree.
    <Tree showIcon blockNode
      treeData={treeData} selectedKeys={[selectedKey]}
      expandedKeys={expandedKeys}
      switcherIcon={() => null}
      onExpand={(keys) => setExpandedKeys(keys as string[])}
      onSelect={(keys) => {
        if (keys.length > 0) {
          const k = keys[0] as string;
          // Pass the tracker nodeid when a server node is selected. Look the key
          // up rather than testing a "tracker-" prefix: a user label named
          // "tracker-x" would otherwise be routed to the (empty) tracker filter.
          if (trackers[k]) {
            onSelect(k, k);
          } else {
            onSelect(k);
          }
        }
      }}
      className="sidebar-tree"
    />
  );
}

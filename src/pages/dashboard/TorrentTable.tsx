import { useMemo, useState, useCallback, useLayoutEffect, useRef } from 'react';
import { Table, Checkbox } from 'antd';
import type { ColumnsType } from 'antd/es/table';
import type { ResizeCallbackData } from 'react-resizable';
import { useTranslation } from 'react-i18next';
import type { Torrent } from '@/core/rpc/rpc-types';
import { TorrentStatus } from '@/core/rpc/rpc-types';
import {
  formatSize, formatSpeed, formatRatio, formatRemainingTime, formatDate,
} from '@/lib/format';
import { labelTextColor } from '@/lib/color';
import ResizableTitle from '@/components/ResizableTitle';
import { useConfigStore } from '@/core/config/config-store';

interface Props {
  torrents: Torrent[];
  loading: boolean;
  selectedIds: number[];
  onSelectionChange: (ids: number[]) => void;
  onContextMenu: (torrent: Torrent, e: React.MouseEvent) => void;
  onRowSelect?: (torrent: Torrent) => void;
  selectedTorrentId?: number;
  /** Controlled sort — sorting happens on the FULL filtered list in the parent,
   *  not just the visible page. */
  sortState?: SortState | null;
  onSortChange?: (s: SortState | null) => void;
}

/** ~100 years: the "no estimate" sentinel for a stalled torrent (see torrent-model). */
const NO_ETA_MS = 3153600000000;

/**
 * The 16px status PNG left of the torrent name — the legacy getTorrentNameBar:
 * error and warning replace the state icon, the wait states share "wait".
 */
function statusIconClass(torrent: Torrent): string {
  if (torrent.error !== 0) return 'icon-exclamation';
  if (torrent.warning) return 'icon-warning-type1';
  switch (torrent.status) {
    case TorrentStatus.STOPPED: return 'icon-pause-small';
    case TorrentStatus.CHECK: return 'icon-checking';
    case TorrentStatus.DOWNLOAD: return 'icon-down';
    case TorrentStatus.SEED: return 'icon-up';
    default: return 'icon-wait';
  }
}

// i18n keys for status labels (translated at render time)
const STATUS_MAP: Record<number, [string, string]> = {
  [TorrentStatus.STOPPED]: ['statusStopped', '#999'],
  [TorrentStatus.CHECK_WAIT]: ['statusChkWait', '#fa0'],
  [TorrentStatus.CHECK]: ['statusChecking', '#fa0'],
  [TorrentStatus.DOWNLOAD_WAIT]: ['statusDlWait', '#2db7f5'],
  [TorrentStatus.DOWNLOAD]: ['statusDownloading', '#2db7f5'],
  [TorrentStatus.SEED_WAIT]: ['statusSdWait', '#87d068'],
  [TorrentStatus.SEED]: ['statusSeeding', '#87d068'],
};

function progressBarClass(status: number): string {
  switch (status) {
    case TorrentStatus.DOWNLOAD:
    case TorrentStatus.DOWNLOAD_WAIT: return 'torrent-progress-download';
    case TorrentStatus.SEED:
    case TorrentStatus.SEED_WAIT: return 'torrent-progress-seed';
    case TorrentStatus.STOPPED: return 'torrent-progress-stop';
    case TorrentStatus.CHECK:
    case TorrentStatus.CHECK_WAIT: return 'torrent-progress-check';
    default: return '';
  }
}

// Default column widths — match old template/torrent-fields.json exactly
const COL_DEFAULTS: Record<string, number> = {
  '#': 30,
  checkbox: 30,
  name: 300,
  totalSize: 80,
  percentDone: 100,
  eta: 100,
  uploadRatio: 60,
  statusCol: 60,
  seederCount: 60,
  leecherCount: 60,
  rateDownload: 80,
  rateUpload: 80,
  completeSize: 80,
  uploadedEver: 80,
  addedDate: 130,
  idCol: 30,
  queuePosition: 30,
  trackersCol: 100,
  downloadDir: 200,
  activityDate: 130,
  labels: 130,
  doneDate: 130,
};

// Column keys in display order (all toggleable except # and checkbox)
const ALL_COLUMN_KEYS = [
  '#', 'checkbox', 'name', 'totalSize', 'percentDone', 'eta',
  'uploadRatio', 'statusCol', 'seederCount', 'leecherCount',
  'rateDownload', 'rateUpload', 'completeSize', 'uploadedEver',
  'addedDate', 'idCol', 'queuePosition', 'trackersCol', 'downloadDir',
  'activityDate', 'labels', 'doneDate',
];

const LS_KEY = 'tr-web-control-columns';

function loadVisibleColumns(): string[] {
  try {
    const raw = localStorage.getItem(LS_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed) && parsed.length > 0) return parsed;
    }
  } catch { /* ignore */ }
  return ALL_COLUMN_KEYS;
}

function saveVisibleColumns(cols: string[]) {
  try { localStorage.setItem(LS_KEY, JSON.stringify(cols)); } catch { /* ignore */ }
}

export interface SortState {
  key: string;
  order: 'ascend' | 'descend';
}

export default function TorrentTable({
  torrents, loading, selectedIds, onSelectionChange, onContextMenu,
  onRowSelect, selectedTorrentId, sortState, onSortChange,
}: Props) {
  const { t } = useTranslation();
  // Persisted like visibility — old UI kept user column widths across reloads
  const [columnWidths, setColumnWidths] = useState<Record<string, number>>(() => {
    try { return JSON.parse(localStorage.getItem('tr-web-control-col-widths') ?? '{}'); }
    catch { return {}; }
  });
  const [visibleColumns, setVisibleColumns] = useState<string[]>(loadVisibleColumns);
  const [colMenuState, setColMenuState] = useState<{ x: number; y: number } | null>(null);
  // User label palette (name → color/description) for rendering the Labels column
  const labelPalette = useConfigStore((s) => s.labels);
  const labelColorMap = useMemo(() =>
    Object.fromEntries(labelPalette.map((l) => [l.name, l])),
  [labelPalette]);

  const handleResize = useCallback((key: string) =>
    (_e: React.SyntheticEvent, { size }: ResizeCallbackData) => {
      setColumnWidths((prev) => {
        const next = { ...prev, [key]: Math.max(24, size.width) };
        try { localStorage.setItem('tr-web-control-col-widths', JSON.stringify(next)); } catch { /* full */ }
        return next;
      });
    }, []);

  // Resolve current width (user-resized or default)
  const getWidth = useCallback((key: string) =>
    columnWidths[key] ?? COL_DEFAULTS[key] ?? 80,
  [columnWidths]);

  // Header cell props (resize + context menu)
  const getOnHeaderCell = useCallback((key: string) =>
    () => ({
      width: getWidth(key),
      onResize: handleResize(key),
      onContextMenu: (e: React.MouseEvent) => {
        e.preventDefault();
        setColMenuState({ x: e.clientX, y: e.clientY });
      },
    } as Record<string, unknown>),
  [getWidth, handleResize]);

  const toggleColumn = useCallback((key: string) => {
    setVisibleColumns((prev) => {
      const next = prev.includes(key)
        ? prev.filter((k) => k !== key)
        : (() => {
            // Insert at its original position
            const idx = ALL_COLUMN_KEYS.indexOf(key);
            const result = [...prev];
            let insertAt = result.length;
            for (let i = idx + 1; i < ALL_COLUMN_KEYS.length; i++) {
              const pos = result.indexOf(ALL_COLUMN_KEYS[i]);
              if (pos !== -1) { insertAt = pos; break; }
            }
            result.splice(insertAt, 0, key);
            return result;
          })();
      saveVisibleColumns(next);
      return next;
    });
  }, []);

  // Select-all / select-one. The header checkbox acts on the current page
  // only: checking adds the page to the selection, unchecking removes it.
  // Replacing the whole selection silently dropped picks from other pages.
  const allSelected = torrents.length > 0 && torrents.every((t) => selectedIds.includes(t.id));
  const someSelected = selectedIds.length > 0 && !allSelected;

  const handleSelectAll = useCallback((checked: boolean) => {
    const pageIds = torrents.map((t) => t.id);
    onSelectionChange(checked
      ? [...new Set([...selectedIds, ...pageIds])]
      : selectedIds.filter((id) => !pageIds.includes(id)));
  }, [torrents, selectedIds, onSelectionChange]);

  const handleSelectOne = useCallback((id: number, checked: boolean) => {
    onSelectionChange(checked
      ? [...selectedIds, id]
      : selectedIds.filter((i) => i !== id));
  }, [selectedIds, onSelectionChange]);

  const hc = useCallback((key: string) =>
    ({ onHeaderCell: getOnHeaderCell(key) }),
  [getOnHeaderCell]);

  // Build all columns — visibility is controlled by visibleColumns filter
  const columns = useMemo<ColumnsType<Torrent>>(
    () => {
      const allCols: ColumnsType<Torrent> = [
        // # Row number — always visible, always first
        {
          title: '#', key: '#', width: getWidth('#'), align: 'center',
          className: 'col-row-num',
          ...hc('#'),
          render: (_: unknown, __: Torrent, index: number) => (
            <span>{index + 1}</span>
          ),
        },
        // Checkbox column — custom, not using rowSelection so we can place it 2nd
        {
          title: (
            <Checkbox checked={allSelected} indeterminate={someSelected}
              onChange={(e) => handleSelectAll(e.target.checked)} />
          ),
          key: 'checkbox', width: getWidth('checkbox'), align: 'center',
          className: 'col-row-checkbox',
          ...hc('checkbox'),
          render: (_: unknown, record: Torrent) => (
            <Checkbox checked={selectedIds.includes(record.id)}
              onChange={(e) => handleSelectOne(record.id, e.target.checked)}
              onClick={(e) => e.stopPropagation()} />
          ),
        },
        {
          title: t('table.name'), dataIndex: 'name', key: 'name', width: getWidth('name'), ellipsis: true,
          sorter: (a, b) => a.name.localeCompare(b.name),
          ...hc('name'),
          // Legacy tip: name, then the save path (and the warning / error text)
          render: (name: string, record: Torrent) => (
            <span className={`torrent-name-link iconlabel ${statusIconClass(record)}`}
              title={[name, record.downloadDir, record.warning, record.error !== 0 ? record.errorString : '']
                .filter(Boolean).join('\n')}>
              {name}
            </span>
          ),
        },
        {
          title: t('table.size'), dataIndex: 'totalSize', key: 'totalSize', width: getWidth('totalSize'), align: 'right',
          sorter: (a, b) => a.totalSize - b.totalSize,
          ...hc('totalSize'),
          render: (v: number) => <span>{formatSize(v)}</span>,
        },
        {
          title: t('table.progress'), dataIndex: 'percentDone', key: 'percentDone', width: getWidth('percentDone'), align: 'center',
          sorter: (a, b) => a.percentDone - b.percentDone,
          ...hc('percentDone'),
          render: (v: number, record: Torrent) => {
            // legacy: parseFloat((percentDone * 100).toFixed(2)) + "%"
            const pctStr = `${(v * 100).toFixed(2)}%`;
            const barCls = progressBarClass(record.status);
            return (
              <div className="torrent-progress" title={pctStr}>
                <div className="torrent-progress-text">{pctStr}</div>
                <div className={`torrent-progress-bar ${barCls}`} style={{ width: pctStr }} />
              </div>
            );
          },
        },
        {
          title: t('table.eta'), key: 'eta', width: getWidth('eta'), align: 'right',
          sorter: (a, b) => (a.remainingTime ?? Infinity) - (b.remainingTime ?? Infinity),
          ...hc('eta'),
          // blank once complete, like the legacy getTotalTime("")
          render: (_: unknown, r: Torrent) => (
            <span>
              {r.remainingTime != null && r.remainingTime < NO_ETA_MS
                ? formatRemainingTime(r.remainingTime) : ''}
            </span>
          ),
        },
        {
          title: t('table.ratio'), dataIndex: 'uploadRatio', key: 'uploadRatio', width: getWidth('uploadRatio'), align: 'right',
          sorter: (a, b) => a.uploadRatio - b.uploadRatio,
          ...hc('uploadRatio'),
          // Raw RPC double rendered as "1.7539011240005493" (truncated by the cell)
          render: (v: number) => (
            <span style={v >= 0 && v < 1 ? { color: '#cc9900' } : undefined}>
              {formatRatio(v)}
            </span>
          ),
        },
        {
          title: t('table.status'), key: 'statusCol', width: getWidth('statusCol'), align: 'center',
          sorter: (a, b) => a.status - b.status,
          ...hc('statusCol'),
          render: (_: unknown, r: Torrent) => {
            const s = STATUS_MAP[r.status];
            if (!s) return null;
            // Old UI renders status as plain text; error→red, warning→#cc9900
            const color = r.error ? 'red' : r.warning ? '#cc9900' : undefined;
            return <span style={color ? { color } : undefined}>{t('table.' + s[0])}</span>;
          },
        },
        {
          title: t('table.seeds'), dataIndex: 'seederCount', key: 'seederCount', width: getWidth('seederCount'), align: 'center',
          ...hc('seederCount'),
          render: (v: number | undefined) => v != null ? <span>{v}</span> : null,
        },
        {
          title: t('table.peers'), dataIndex: 'leecherCount', key: 'leecherCount', width: getWidth('leecherCount'), align: 'center',
          ...hc('leecherCount'),
          render: (v: number | undefined) => v != null ? <span>{v}</span> : null,
        },
        {
          title: t('table.download'), dataIndex: 'rateDownload', key: 'rateDownload', width: getWidth('rateDownload'), align: 'right',
          sorter: (a, b) => a.rateDownload - b.rateDownload,
          ...hc('rateDownload'),
          render: (v: number) => (
            <span>{v > 0 ? formatSpeed(v) : ''}</span>
          ),
        },
        {
          title: t('table.upload'), dataIndex: 'rateUpload', key: 'rateUpload', width: getWidth('rateUpload'), align: 'right',
          sorter: (a, b) => a.rateUpload - b.rateUpload,
          ...hc('rateUpload'),
          render: (v: number) => (
            <span>{v > 0 ? formatSpeed(v) : ''}</span>
          ),
        },
        {
          title: t('table.downloaded'), dataIndex: 'completeSize', key: 'completeSize', width: getWidth('completeSize'), align: 'right',
          sorter: (a, b) => (a.completeSize ?? 0) - (b.completeSize ?? 0),
          ...hc('completeSize'),
          render: (v: number | undefined) => <span>{v != null ? formatSize(v) : ''}</span>,
        },
        {
          title: t('table.uploaded'), dataIndex: 'uploadedEver', key: 'uploadedEver', width: getWidth('uploadedEver'), align: 'right',
          sorter: (a, b) => a.uploadedEver - b.uploadedEver,
          ...hc('uploadedEver'),
          render: (v: number) => <span>{formatSize(v)}</span>,
        },
        {
          title: t('table.added'), dataIndex: 'addedDate', key: 'addedDate', width: getWidth('addedDate'), align: 'center',
          sorter: (a, b) => a.addedDate - b.addedDate,
          ...hc('addedDate'),
          render: (v: number) => <span>{formatDate(v)}</span>,
        },
        {
          title: t('table.id'), dataIndex: 'id', key: 'idCol', width: getWidth('idCol'), align: 'center',
          sorter: (a, b) => a.id - b.id,
          ...hc('idCol'),
          render: (v: number) => <span>{v}</span>,
        },
        {
          title: t('table.queue'), dataIndex: 'queuePosition', key: 'queuePosition', width: getWidth('queuePosition'), align: 'center',
          sorter: (a, b) => a.queuePosition - b.queuePosition,
          ...hc('queuePosition'),
          render: (v: number) => <span>{v}</span>,
        },
        {
          title: t('table.trackers'), dataIndex: 'trackers', key: 'trackersCol', width: getWidth('trackersCol'), ellipsis: true,
          ...hc('trackersCol'),
          render: (v: string | undefined) => <span style={{ fontSize: 11 }}>{v ?? ''}</span>,
        },
        {
          title: t('table.path'), dataIndex: 'downloadDir', key: 'downloadDir', width: getWidth('downloadDir'), ellipsis: true,
          ...hc('downloadDir'),
          render: (v: string) => <span style={{ fontSize: 11 }} title={v}>{v}</span>,
        },
        {
          title: t('table.lastActivity'), dataIndex: 'activityDate', key: 'activityDate', width: getWidth('activityDate'), align: 'center',
          sorter: (a, b) => a.activityDate - b.activityDate,
          ...hc('activityDate'),
          render: (v: number) => <span>{v > 0 ? formatDate(v) : ''}</span>,
        },
        {
          title: t('table.labels'), dataIndex: 'labels', key: 'labels', width: getWidth('labels'), ellipsis: true,
          ...hc('labels'),
          render: (v: string[] | undefined) => {
            const names = v ?? [];
            if (names.length === 0) return <span />;
            return (
              <span style={{ display: 'inline-flex', gap: 3, flexWrap: 'wrap' }}>
                {names.map((name) => {
                  const def = labelColorMap[name];
                  const bg = def?.color ?? '#999';
                  return (
                    <span key={name} title={def?.description || name}
                      style={{
                        display: 'inline-block', padding: '0 5px', borderRadius: 3,
                        fontSize: 11, lineHeight: '16px',
                        // white-on-white for light label colors otherwise
                        color: labelTextColor(bg), background: bg,
                      }}>{name}</span>
                  );
                })}
              </span>
            );
          },
        },
        {
          title: t('table.done'), dataIndex: 'doneDate', key: 'doneDate', width: getWidth('doneDate'), align: 'center',
          sorter: (a, b) => a.doneDate - b.doneDate,
          ...hc('doneDate'),
          render: (v: number) => <span>{v > 0 ? formatDate(v) : ''}</span>,
        },
      ];
      // Controlled sort — parent sorts the full filtered list; here we only
      // reflect the active sort on the matching column header.
      const withSort = allCols.map((c) =>
        sortState && c.key === sortState.key ? { ...c, sortOrder: sortState.order } : c,
      );
      return withSort.filter((c) => visibleColumns.includes(c.key as string));
    },
    [getWidth, hc, visibleColumns, allSelected, someSelected, handleSelectAll, handleSelectOne, selectedIds, labelColorMap, t, sortState],
  );

  const toggleableColumns = ALL_COLUMN_KEYS.filter((k) => k !== '#' && k !== 'checkbox');

  // The body must fit whatever height the flex layout gives the table. A
  // hard-coded window.innerHeight offset left the last rows clipped behind the
  // open detail panel (unreachable even scrolled to the end) and wasted space
  // when it was closed.
  const fillRef = useRef<HTMLDivElement>(null);
  const [bodyHeight, setBodyHeight] = useState(400);
  useLayoutEffect(() => {
    const el = fillRef.current;
    if (!el) return;
    const measure = () => {
      const head = el.querySelector('thead')?.offsetHeight ?? 0;
      setBodyHeight(Math.max(60, el.clientHeight - head - 1));
    };
    measure();
    if (typeof ResizeObserver === 'undefined') return; // jsdom
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  return (
    <>
      <div ref={fillRef} className="torrent-table-fill">
        <Table<Torrent>
          columns={columns} dataSource={torrents} rowKey="id"
          loading={loading} size="small"
          pagination={false}
          onChange={(_p, _f, sorter) => {
            const s = Array.isArray(sorter) ? sorter[0] : sorter;
            onSortChange?.(s?.column && s?.order
              ? { key: String(s.column.key ?? s.field), order: s.order }
              : null);
          }}
          components={{
            header: { cell: ResizableTitle },
          }}
          onRow={(record) => ({
            onContextMenu: (e) => { e.preventDefault(); onContextMenu(record, e); },
            onClick: () => { if (onRowSelect) onRowSelect(record); },
            style: record.id === selectedTorrentId
              ? { background: 'var(--eui-row-active-bg)' }
              : undefined,
          })}
          scroll={{ y: bodyHeight }}
        />
      </div>

      {/* Column header context menu */}
      {colMenuState && (
        <>
          <div className="context-menu-overlay"
            onClick={() => setColMenuState(null)}
            onContextMenu={(e) => { e.preventDefault(); setColMenuState(null); }}
          />
          <div className="context-menu-popup"
            style={{ left: colMenuState.x, top: colMenuState.y }}>
            {toggleableColumns.map((key) => {
              const title = key === 'statusCol' ? t('table.status') :
                key === 'idCol' ? t('table.id') :
                key === 'trackersCol' ? t('table.trackers') :
                key === 'downloadDir' ? t('table.path') :
                key === 'totalSize' ? t('table.size') :
                key === 'percentDone' ? t('table.progress') :
                key === 'eta' ? t('table.eta') :
                key === 'uploadRatio' ? t('table.ratio') :
                key === 'seederCount' ? t('table.seeds') :
                key === 'leecherCount' ? t('table.peers') :
                key === 'rateDownload' ? t('table.download') :
                key === 'rateUpload' ? t('table.upload') :
                key === 'completeSize' ? t('table.downloaded') :
                key === 'uploadedEver' ? t('table.uploaded') :
                key === 'addedDate' ? t('table.added') :
                key === 'queuePosition' ? t('table.queue') :
                key === 'activityDate' ? t('table.lastActivity') :
                key === 'labels' ? t('table.labels') :
                key === 'doneDate' ? t('table.done') :
                key;
              return (
                <div className="context-menu-item" key={key}
                  onClick={() => { toggleColumn(key); /* keep menu open */ }}>
                  <span style={{ width: 18, textAlign: 'center', fontSize: 11 }}>
                    {visibleColumns.includes(key) ? '✓' : ''}
                  </span>
                  <span>{title}</span>
                </div>
              );
            })}
          </div>
        </>
      )}
    </>
  );
}

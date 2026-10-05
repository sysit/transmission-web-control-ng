// TanStack Query hooks for Transmission RPC data

import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import {
  getTorrents,
  getSessionStats,
  getSessionConfig,
  getFreeSpace,
  addTorrentFromUrl,
  addTorrentFromFile,
  removeTorrent,
  setTorrent,
  setTorrentLocation,
  startTorrent,
  stopTorrent,
} from '@/core/rpc/transmission-client';
import {
  categorizeTorrents,
  TORRENT_FIELDS_BASE,
  TORRENT_FIELDS_EXTENDED,
  TORRENT_FIELDS_FIRST_LOAD,
  TORRENT_FIELDS_CONFIG,
} from '@/core/rpc/torrent-model';
import type { Torrent, TorrentCollection, TrackerInfo } from '@/core/rpc/rpc-types';

export interface TorrentData {
  collection: TorrentCollection;
  trackers: Record<string, TrackerInfo>;
  downloadDirs: string[];
}

// Cached previous state for delta fetching
let previousAll: Record<number, Torrent> = {};

async function fetchAllTorrents(): Promise<TorrentData> {
  const result = await getTorrents({ fields: TORRENT_FIELDS_BASE });

  const trackers: Record<string, TrackerInfo> = {};
  const downloadDirs: string[] = [];

  const { collection } = categorizeTorrents(
    {}, previousAll, result.torrents, result.removed ?? [], trackers, downloadDirs,
  );

  previousAll = collection.all;
  return { collection, trackers, downloadDirs };
}

export interface TorrentsOptions {
  /** Refresh interval in seconds. Default: 5 */
  interval?: number;
  /** Enable auto-refresh polling. Default: true */
  autoRefresh?: boolean;
}

/** Poll at configurable interval — matches old autoReloadTimer behavior */
export function useTorrents(options?: TorrentsOptions) {
  const interval = options?.interval ?? 5;
  const autoRefresh = options?.autoRefresh ?? true;

  return useQuery({
    queryKey: ['torrents'],
    queryFn: fetchAllTorrents,
    refetchInterval: autoRefresh ? interval * 1000 : false,
    staleTime: Math.max(3000, interval * 500),
  });
}

export function useSessionStats(options?: TorrentsOptions) {
  const interval = options?.interval ?? 5;
  const autoRefresh = options?.autoRefresh ?? true;
  return useQuery({
    queryKey: ['session', 'stats'],
    queryFn: getSessionStats,
    refetchInterval: autoRefresh ? interval * 1000 : false,
    staleTime: 3000,
  });
}

export function useSessionConfig() {
  return useQuery({
    queryKey: ['session', 'config'],
    queryFn: getSessionConfig,
    staleTime: 30000,
  });
}

export function useFreeSpace(path: string | undefined) {
  return useQuery({
    queryKey: ['session', 'free-space', path],
    queryFn: () => getFreeSpace(path!),
    enabled: !!path,
    staleTime: 60000,
  });
}

// ---- Mutations ----

export function useAddTorrentUrl() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ url, savePath, paused }: { url: string; savePath?: string; paused?: boolean }) =>
      addTorrentFromUrl(url, savePath, paused),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['torrents'] }),
  });
}

export function useAddTorrentFile() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ metainfo, savePath, paused }: { metainfo: string; savePath?: string; paused?: boolean }) =>
      addTorrentFromFile(metainfo, savePath, paused),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['torrents'] }),
  });
}

export function useRemoveTorrent() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ ids, deleteData }: { ids: number[]; deleteData?: boolean }) =>
      removeTorrent(ids, deleteData),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['torrents'] }),
  });
}

export function useSetTorrent() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ ids, args }: { ids: number[]; args: Record<string, unknown> }) =>
      setTorrent(ids, args),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['torrents'] }),
  });
}

export function useSetTorrentLocation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ ids, location, move }: { ids: number[]; location: string; move?: boolean }) =>
      setTorrentLocation(ids, location, move ?? false),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['torrents'] }),
  });
}

export function useStartTorrent() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (ids: number[]) => startTorrent(ids),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['torrents'] }),
  });
}

export function useStopTorrent() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (ids: number[]) => stopTorrent(ids),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['torrents'] }),
  });
}

// "Fully loaded" is derived from the cached detail query itself, NOT a
// module Set: a Set survives gcTime eviction and would skip the metadata
// re-fetch for a cache that no longer has the data (Files tab empty until
// full app reload).
interface DetailOptions {
  /** Poll interval ms for the open detail panel, or false to disable */
  refetchInterval?: number | false;
}

/**
 * Fetch extended torrent data on demand for the detail panel.
 * Only fetches when enabled && id > 0.
 * First load requests the full field set (files, trackers, metadata).
 * Subsequent loads request only dynamic fields (fileStats, peers, etc.)
 * but merge over the previous detail snapshot so nothing is dropped.
 */
export function useTorrentDetail(id: number, enabled: boolean, options?: DetailOptions) {
  const qc = useQueryClient();

  return useQuery({
    queryKey: ['torrent', 'detail', id],
    queryFn: async () => {
      if (id === 0) return null;

      // Merge with cached base data + previous detail snapshot
      const existing = qc.getQueryData<TorrentData>(['torrents']);
      const baseTorrent = existing?.collection.all[id];
      const prevDetail = qc.getQueryData<Torrent>(['torrent', 'detail', id]);
      const hasLoadedBefore = !!prevDetail;

      const fields = hasLoadedBefore
        ? [...TORRENT_FIELDS_EXTENDED, ...TORRENT_FIELDS_CONFIG]
        : [...TORRENT_FIELDS_FIRST_LOAD, ...TORRENT_FIELDS_CONFIG];

      const result = await getTorrents({ fields, ids: [id] });
      const torrents = result.torrents;
      if (!torrents || torrents.length === 0) return null;

      const torrent = torrents[0];
      // prevDetail carries files/comment/creator/dateCreated etc., which the
      // EXTENDED field set doesn't re-request — keep them across refreshes.
      const merged: Torrent = { ...(baseTorrent ?? {}), ...(prevDetail ?? {}), ...torrent };

      if (!hasLoadedBefore) {
        merged.moreInfosTag = true;
      }

      // Compute completeSize
      merged.completeSize = (merged.totalSize ?? 0) - (merged.leftUntilDone ?? 0);

      return merged;
    },
    enabled: enabled && id > 0,
    refetchInterval: options?.refetchInterval ?? false,
    staleTime: 3000,
    refetchOnWindowFocus: false,
    gcTime: 600000,
  });
}

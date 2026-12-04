// Transmission RPC Client
// Migrated from transmission.js — modernized with async/await and type safety

import { getSession } from './session';
import type {
  RpcResponse,
  SessionStats,
  SessionGetResponse,
  TorrentGetArguments,
  TorrentGetResponseData,
  TorrentAddResponseData,
  FreeSpaceResult,
} from './rpc-types';

let lastTag = 0;
function nextTag(): number {
  return ++lastTag;
}

/** Methods that change nothing the UI caches. Everything else is a mutation. */
const READ_METHODS = new Set(['session-get', 'torrent-get', 'session-stats', 'free-space', 'port-test']);

let mutationListener: (() => void) | null = null;

/**
 * Called after every successful mutating RPC. Wired once by App to invalidate
 * the query cache — mutations issued through hooks AND raw `exec()` calls
 * (context menu, tabs, dialogs) all pass through here, so a stop/rename shows
 * up without waiting for the next poll (which never comes with auto-reload off).
 */
export function onRpcMutation(fn: () => void): void {
  mutationListener = fn;
}

const RPC_TIMEOUT_MS = 30_000;
// These block on slow work inside the daemon — fetching a .torrent URL or a
// blocklist, probing the port forward — so a false "timed out" there would
// report a failure for an operation that still completes.
const RPC_SLOW_TIMEOUT_MS = 180_000;
const SLOW_METHODS = new Set(['torrent-add', 'blocklist-update', 'port-test']);

/** fetch() with a deadline: a black-holed connection (sleep/wake, VPN drop)
 *  would otherwise stay pending forever and silently freeze all polling. */
async function postWithTimeout(url: URL, body: string, headers: Record<string, string>, timeoutMs: number): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { method: 'POST', headers, body, signal: controller.signal });
  } catch (e) {
    if (controller.signal.aborted) throw new Error(`RPC request timed out after ${timeoutMs / 1000}s`);
    throw e;
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Execute a Transmission RPC call.
 * Handles 409 Session-Id renewal transparently.
 */
export async function exec<TArgs = Record<string, unknown>, TResult = Record<string, unknown>>(
  config: {
    method: string;
    arguments?: TArgs;
  },
): Promise<RpcResponse<TResult>> {
  const session = getSession();
  const body = JSON.stringify({
    method: config.method,
    arguments: config.arguments || {},
    tag: nextTag(),
  });
  const timeoutMs = SLOW_METHODS.has(config.method) ? RPC_SLOW_TIMEOUT_MS : RPC_TIMEOUT_MS;
  const post = () => postWithTimeout(
    session.getRpcPath(), body,
    { 'Content-Type': 'application/json', ...session.getHeaders() },
    timeoutMs,
  );

  let response = await post();

  // Handle 409 — renew Session-Id and retry once.
  // Retry only when the challenge actually carried a new id, otherwise the
  // retry is a guaranteed duplicate failure.
  if (response.status === 409) {
    const sid = response.headers.get('X-Transmission-Session-Id');
    if (!sid) {
      throw new Error('RPC session rejected: missing X-Transmission-Session-Id on 409');
    }
    session.setSessionId(sid);
    response = await post();
  }

  if (!response.ok) {
    throw new Error(`RPC error: ${response.status} ${response.statusText}`);
  }

  const json = await response.json() as RpcResponse<TResult>;
  // Transmission reports semantic failures ("unrecognized info",
  // "invalid or corrupt torrent file", …) as HTTP 200 + result != "success".
  // Surface them as rejections so callers don't mistake them for success.
  if (json.result && json.result !== 'success') {
    throw new Error(json.result);
  }
  if (!READ_METHODS.has(config.method)) mutationListener?.();
  return json;
}

// ---- High-level API methods ----

/** Get session statistics (torrent count, speeds, cumulative) */
export async function getSessionStats(): Promise<SessionStats> {
  const resp = await exec<Record<string, never>, SessionStats>({ method: 'session-stats' });
  return resp.arguments;
}

/** Get full session configuration */
export async function getSessionConfig(): Promise<SessionGetResponse> {
  const resp = await exec<Record<string, never>, SessionGetResponse>({ method: 'session-get' });
  return resp.arguments;
}

/** Get torrents by IDs or 'recently-active' */
export async function getTorrents(args: TorrentGetArguments): Promise<TorrentGetResponseData> {
  const resp = await exec<TorrentGetArguments, TorrentGetResponseData>({
    method: 'torrent-get',
    arguments: args,
  });
  return resp.arguments;
}

/** Add torrent by URL or magnet link */
export async function addTorrentFromUrl(
  url: string,
  savePath?: string,
  paused?: boolean,
): Promise<TorrentAddResponseData> {
  if (/^[0-9a-f]{40}$/i.test(url)) {
    url = 'magnet:?xt=urn:btih:' + url;
  }

  const resp = await exec<
    { filename: string; paused?: boolean; 'download-dir'?: string },
    TorrentAddResponseData
  >({
    method: 'torrent-add',
    arguments: {
      filename: url,
      paused: paused ?? false,
      ...(savePath ? { 'download-dir': savePath } : {}),
    },
  });
  return resp.arguments;
}

/** Add torrent from base64-encoded .torrent file content */
export async function addTorrentFromFile(
  metainfo: string,
  savePath?: string,
  paused?: boolean,
): Promise<TorrentAddResponseData> {
  const resp = await exec<
    { metainfo: string; 'download-dir'?: string; paused?: boolean },
    TorrentAddResponseData
  >({
    method: 'torrent-add',
    arguments: {
      metainfo,
      paused: paused ?? false,
      ...(savePath ? { 'download-dir': savePath } : {}),
    },
  });
  return resp.arguments;
}

/** Remove torrents by IDs */
export async function removeTorrent(
  ids: number[],
  deleteLocalData?: boolean,
): Promise<void> {
  await exec<{ ids: number[]; 'delete-local-data'?: boolean }>({
    method: 'torrent-remove',
    arguments: {
      ids,
      'delete-local-data': deleteLocalData ?? false,
    },
  });
}

/** Start torrents */
export async function startTorrent(ids: number[]): Promise<void> {
  await exec<{ ids: number[] }>({ method: 'torrent-start', arguments: { ids } });
}

/** Stop torrents */
export async function stopTorrent(ids: number[]): Promise<void> {
  await exec<{ ids: number[] }>({ method: 'torrent-stop', arguments: { ids } });
}

/** Rename a torrent's file or directory */
export async function renameTorrentPath(
  id: number,
  path: string,
  name: string,
): Promise<RpcResponse<{ id: number; path: string; name: string }>> {
  return exec<{ ids: number[]; path: string; name: string }, { id: number; path: string; name: string }>({
    method: 'torrent-rename-path',
    arguments: { ids: [id], path, name },
  });
}

/** Get free space at a given path */
export async function getFreeSpace(path: string): Promise<FreeSpaceResult> {
  const resp = await exec<{ path: string }, FreeSpaceResult>({
    method: 'free-space',
    arguments: { path },
  });
  return resp.arguments;
}

/** Read .torrent file as base64 metainfo */
export function readTorrentFile(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = (e) => {
      const contents = e.target?.result as string;
      const key = 'base64,';
      const index = contents.indexOf(key);
      if (index === -1) {
        reject(new Error('Invalid file data URL'));
        return;
      }
      resolve(contents.substring(index + key.length));
    };
    reader.onerror = () => reject(new Error('Failed to read file'));
    reader.readAsDataURL(file);
  });
}

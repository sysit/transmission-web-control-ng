// Zustand store for user config — replaces global system.config + localStorage mutation

import { create } from 'zustand';
import { persist } from 'zustand/middleware';

/** A user-defined label (palette entry) — name + optional description + display color */
export interface UserLabel {
  name: string;
  description: string;
  color: string;
}

export interface AppConfig {
  language: string;

  showTrackerFilter: boolean;
  showFreeSpace: boolean;

  autoReload: boolean;
  autoReloadInterval: number;

  rpcPath: string;
  rpcUsername: string;
  rpcPassword: string;

  deleteLocalDataByDefault: boolean;

  // User-defined label palette (old: config.labels)
  labels: UserLabel[];
  // Data-folder auto-match dictionary, one path per line (old: dictionary.folders)
  folderDictionary: string;
}

const defaultConfig: AppConfig = {
  language: 'zh_CN',

  showTrackerFilter: true,
  showFreeSpace: true,

  autoReload: true,
  autoReloadInterval: 5,

  rpcPath: '../rpc',
  rpcUsername: '',
  rpcPassword: '',

  deleteLocalDataByDefault: false,

  labels: [],
  folderDictionary: '',
};

export const useConfigStore = create<AppConfig>()(
  persist(() => defaultConfig, {
    name: 'tr-web-control-config',
    // Never persist the RPC password to localStorage — it's readable by any
    // script on the origin and survives on shared machines. Credentials are
    // runtime-only (there is currently no UI to set them anyway).
    partialize: (state) => {
      const { rpcPassword, ...rest } = state;
      void rpcPassword;
      return rest as AppConfig;
    },
  }),
);

export function resetConfig(): void {
  useConfigStore.setState(defaultConfig);
}

const isUserLabel = (v: unknown): v is UserLabel =>
  !!v && typeof v === 'object' && typeof (v as UserLabel).name === 'string';

/**
 * Imported `system` section → the part that is safe to write into the store.
 * The store is persisted, so a wrong-typed value from a hand-edited or shared
 * config file ("labels": "movies", "autoReloadInterval": "x") would otherwise
 * crash the app or stop the polling on every subsequent load.
 */
export function pickConfigPatch(imported: Record<string, unknown>): Partial<AppConfig> {
  const patch: Record<string, unknown> = {};
  for (const [key, fallback] of Object.entries(defaultConfig)) {
    const value = imported[key];
    if (value === undefined) continue;
    const sameType = Array.isArray(fallback) ? Array.isArray(value) : typeof value === typeof fallback;
    if (!sameType) continue;
    if (key === 'labels' && !(value as UserLabel[]).every(isUserLabel)) continue;
    patch[key] = value;
  }
  return patch as Partial<AppConfig>;
}

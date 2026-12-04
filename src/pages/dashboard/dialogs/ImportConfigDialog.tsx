// ImportConfigDialog — restore configuration from an exported JSON file
// Replicates old dialog-import-config.html: pick a file, choose sections to apply.
// Sections:
//   system  → useConfigStore.setState (local web-control config, AppConfig fields)
//   server  → session-set RPC (daemon session settings)

import { useState } from 'react';
import { Modal, Checkbox, App } from 'antd';
import { useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { exec as rpcExec } from '@/core/rpc/transmission-client';
import { useConfigStore, pickConfigPatch } from '@/core/config/config-store';

interface Props {
  open: boolean;
  onClose: () => void;
}

interface ParsedConfig {
  configVersion?: number;
  system?: Record<string, unknown>;
  server?: Record<string, unknown>;
}

export default function ImportConfigDialog({ open, onClose }: Props) {
  const { t } = useTranslation();
  const { message } = App.useApp();
  const qc = useQueryClient();
  const [parsed, setParsed] = useState<ParsedConfig | null>(null);
  const [fileName, setFileName] = useState('');
  const [applySystem, setApplySystem] = useState(true);
  const [applyServer, setApplyServer] = useState(true);
  const [saving, setSaving] = useState(false);

  const handleFile = async (file: File) => {
    setFileName(file.name);
    setParsed(null);
    try {
      const text = await file.text();
      const data = JSON.parse(text) as ParsedConfig;
      setParsed(data);
      setApplySystem(!!data.system);
      setApplyServer(!!data.server);
    } catch {
      message.error(t('importConfig.invalid'));
      setFileName('');
    }
  };

  const handleOk = async () => {
    if (!parsed) { message.warning(t('importConfig.noFile')); return; }
    setSaving(true);
    try {
      if (applySystem && parsed.system) {
        // Only known keys with a matching type — a wrong-typed value would be
        // persisted and crash the app (or stall the polling) on every load.
        useConfigStore.setState(pickConfigPatch(parsed.system));
      }
      if (applyServer && parsed.server) {
        // Allowlist. A shared config file must not be able to arm a
        // torrent-done script — arbitrary command execution on the daemon host
        // the next time a torrent finishes — or touch rpc-bind-address /
        // whitelist (lockout). Both stay editable in the Settings dialog.
        const SERVER_ALLOW = new Set([
          'download-dir', 'incomplete-dir-enabled', 'incomplete-dir',
          'rename-partial-files', 'start-added-torrents', 'cache-size-mb',
          'download-queue-enabled', 'download-queue-size',
          'seed-queue-enabled', 'seed-queue-size',
          'encryption', 'peer-port', 'peer-port-random-on-start',
          'port-forwarding-enabled', 'utp-enabled', 'dht-enabled', 'lpd-enabled',
          'pex-enabled', 'blocklist-enabled', 'blocklist-url',
          'speed-limit-down-enabled', 'speed-limit-down',
          'speed-limit-up-enabled', 'speed-limit-up',
          'peer-limit-global', 'peer-limit-per-torrent',
          'seedRatioLimited', 'seedRatioLimit',
          'idle-seeding-limit-enabled', 'idle-seeding-limit',
          'queue-stalled-enabled', 'queue-stalled-minutes',
          'alt-speed-enabled', 'alt-speed-down', 'alt-speed-up',
          'alt-speed-time-enabled', 'alt-speed-time-begin',
          'alt-speed-time-end', 'alt-speed-time-day',
        ]);
        const serverPatch: Record<string, unknown> = {};
        for (const key of Object.keys(parsed.server)) {
          if (SERVER_ALLOW.has(key)) serverPatch[key] = parsed.server[key];
        }
        if (Object.keys(serverPatch).length > 0) {
          await rpcExec({ method: 'session-set', arguments: serverPatch });
          // session-set is not covered by the torrent-list invalidation hook
          await qc.invalidateQueries({ queryKey: ['session', 'config'] });
        }
      }
      message.success(t('importConfig.done'));
      setParsed(null); setFileName('');
      onClose();
    } catch {
      message.error(t('importConfig.failed'));
    } finally {
      setSaving(false);
    }
  };

  const hasAny = !!(parsed?.system || parsed?.server);

  return (
    <Modal title={t('importConfig.title')} open={open} onOk={handleOk} onCancel={() => {
      setParsed(null); setFileName('');
      onClose();
    }} confirmLoading={saving} destroyOnHidden okText={t('importConfig.ok')} cancelText={t('importConfig.cancel')}
      width={480}>
      <div style={{ marginBottom: 12 }}>
        <label style={{ cursor: 'pointer' }}>
          <input type="file" accept=".json" style={{ display: 'none' }}
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) handleFile(f);
              e.target.value = '';
            }} />
          <span style={{ fontSize: 12, color: 'var(--eui-accent)' }}>{t('importConfig.choose')}</span>
        </label>
        {fileName && <span style={{ fontSize: 12, color: '#666', marginLeft: 8 }}>{fileName}</span>}
      </div>

      {parsed && (
        <>
          {parsed.configVersion != null && (
            <div style={{ fontSize: 12, color: '#999', marginBottom: 8 }}>
              {t('importConfig.version', { version: parsed.configVersion })}
            </div>
          )}
          {hasAny ? (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
              {parsed.system && (
                <Checkbox checked={applySystem} onChange={(e) => setApplySystem(e.target.checked)}>
                  {t('importConfig.applySystem')}
                </Checkbox>
              )}
              {parsed.server && (
                <Checkbox checked={applyServer} onChange={(e) => setApplyServer(e.target.checked)}>
                  {t('importConfig.applyServer')}
                </Checkbox>
              )}
            </div>
          ) : (
            <div style={{ fontSize: 12, color: '#999' }}>
              {t('importConfig.noSections')}
            </div>
          )}
        </>
      )}
    </Modal>
  );
}

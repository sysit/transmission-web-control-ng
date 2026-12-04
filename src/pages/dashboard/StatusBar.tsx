import { useTranslation } from 'react-i18next';
import type { SessionStats, SessionGetResponse } from '@/core/rpc/rpc-types';
import { formatSpeed, formatSize } from '@/lib/format';
import { useConfigStore } from '@/core/config/config-store';
import pkg from '../../../package.json';

interface Props {
  stats: SessionStats | null;
  sessionConfig: SessionGetResponse | null;
  freeSpaceBytes: number | null;
}

const APP_VERSION = pkg?.version ?? '2.0.0';
const APP_CODE_UPDATE = import.meta.env.VITE_BUILD_DATE ?? '20260626';

/**
 * The legacy #m_statusbar:
 * [turtle] ⬇ Download speed: x | ⬆ Seed speed: x | Free space: x ……… version (right).
 */
export default function StatusBar({ stats, sessionConfig, freeSpaceBytes }: Props) {
  const { t } = useTranslation();
  const showFreeSpace = useConfigStore((s) => s.showFreeSpace);
  const altSpeedOn = sessionConfig?.['alt-speed-enabled'] ?? false;

  return (
    <div className="dashboard-statusbar">
      {/* old #status_alt_speed: only shown while the alternative speed limit is on */}
      <span
        className={`status-alt-speed${altSpeedOn ? ' status-alt-speed--on' : ''}`}
        title={altSpeedOn ? t('toolbar.altSpeedOn') : undefined}
      />
      {stats ? (
        <>
          <span className="iconlabel icon-down">{t('status.dlSpeed')}:</span>
          <span>{formatSpeed(stats.downloadSpeed)}</span>
          <span className="button-split">|</span>
          <span className="iconlabel icon-up">{t('status.ulSpeed')}:</span>
          <span>{formatSpeed(stats.uploadSpeed)}</span>
        </>
      ) : null}
      {showFreeSpace && (
        <>
          <span className="button-split">|</span>
          <span>
            {t('status.free')}: {freeSpaceBytes != null && freeSpaceBytes >= 0
              ? formatSize(freeSpaceBytes) : '…'}
          </span>
        </>
      )}
      <span className="stat-right">
        {t('status.version')}: {sessionConfig?.version ?? '…'}
        {sessionConfig ? `, RPC: ${sessionConfig['rpc-version']}` : ''}
        , {t('status.webControl')}: {APP_VERSION} ({APP_CODE_UPDATE})
      </span>
    </div>
  );
}

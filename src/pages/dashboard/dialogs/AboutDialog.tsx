// AboutDialog — about box replicating old dialog-about.html
// Shows Transmission version + RPC version, web-control version, and links

import { Modal, Typography, Space, Divider } from 'antd';
import { useTranslation } from 'react-i18next';
import pkg from '../../../../package.json';
import { useSessionConfig } from '@/hooks/useTorrents';

const { Text } = Typography;

// Web Control version string shown in the About dialog
const WEB_CONTROL_VERSION = pkg?.version ?? '1.1.0';

interface Props {
  open: boolean;
  onClose: () => void;
}

export default function AboutDialog({ open, onClose }: Props) {
  const { t } = useTranslation();
  const { data: sessionConfig } = useSessionConfig();

  const trVersion = sessionConfig?.version ?? '';
  const rpcVersion = sessionConfig?.['rpc-version'] ?? '';

  const links: { label: string; href: string }[] = [
    { label: t('about.home'), href: 'https://github.com/ronggang/transmission-web-control' },
    { label: t('about.wiki'), href: 'https://github.com/ronggang/transmission-web-control/wiki' },
    { label: t('about.checkUpdate'), href: 'https://github.com/ronggang/transmission-web-control/releases' },
    { label: t('about.ptPlugin'), href: 'https://github.com/ronggang/PT-Plugin-Plus' },
    { label: t('about.donate'), href: 'https://github.com/ronggang/transmission-web-control/wiki/Donate' },
  ];

  const thanks: { label: string; href: string }[] = [
    { label: 'Transmission', href: 'https://transmissionbt.com/' },
    { label: 'jQuery', href: 'https://jquery.com/' },
    { label: 'jQuery EasyUI', href: 'https://www.jeasyui.com/' },
    { label: 'Iconfont', href: 'https://www.iconfont.cn/' },
  ];

  return (
    <Modal
      title={t('about.title')}
      open={open}
      onCancel={onClose}
      footer={null}
      width={420}
      destroyOnHidden
    >
      <div style={{ textAlign: 'center', padding: '12px 0 4px' }}>
        <img
          src="tr-web-control/logo.png" alt="Transmission"
          style={{ width: 64, height: 64 }}
          onError={(e) => { (e.target as HTMLImageElement).style.display = 'none'; }}
        />
      </div>

      <div style={{ textAlign: 'center', margin: '8px 0 4px' }}>
        <Text style={{ fontSize: 13 }}>Transmission Web Control</Text>
      </div>

      <Divider style={{ margin: '8px 0' }} />

      <Space direction="vertical" size={2} style={{ width: '100%', fontSize: 12 }}>
        {trVersion && (
          <div style={{ fontSize: 12 }}>
            <Text type="secondary">{t('about.transmission')}</Text>
            <Text>{trVersion}{rpcVersion ? `, RPC: ${rpcVersion}` : ''}</Text>
          </div>
        )}
        <div style={{ fontSize: 12 }}>
          <Text type="secondary">{t('about.webControl')}</Text>
          <Text>{WEB_CONTROL_VERSION}</Text>
        </div>
        <div style={{ fontSize: 12 }}>
          <Text type="secondary">{t('about.copyright')}</Text>
        </div>
      </Space>

      <Divider style={{ margin: '8px 0' }} />

      <Space size="small" wrap style={{ width: '100%', justifyContent: 'center', fontSize: 12 }}>
        {links.map((l) => (
          <a key={l.label} href={l.href} target="_blank" rel="noreferrer"
            style={{ fontSize: 12, color: '#0E2D5F' }}>{l.label}</a>
        ))}
      </Space>

      <Divider style={{ margin: '8px 0' }} />

      <div style={{ textAlign: 'center', fontSize: 12 }}>
        <Text type="secondary">{t('about.thanks')}</Text>
        <Space size="small" wrap style={{ justifyContent: 'center', fontSize: 12 }}>
          {thanks.map((t) => (
            <a key={t.label} href={t.href} target="_blank" rel="noreferrer"
              style={{ fontSize: 12, color: 'var(--eui-accent)' }}>{t.label}</a>
          ))}
        </Space>
      </div>
    </Modal>
  );
}

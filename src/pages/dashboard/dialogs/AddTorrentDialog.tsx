// AddTorrentDialog — modal dialog for adding torrents by URL or file upload
// Matches old version's dialog-torrent-add.html behavior

import { useState, useEffect, useCallback, useRef } from 'react';
import { Modal, Form, AutoComplete, Checkbox, Input, Upload, Typography, App } from 'antd';
import LegacyIcon from '@/components/LegacyIcon';
import type { UploadFile } from 'antd/es/upload';
import {
  readTorrentFile,
  addTorrentFromFile,
  addTorrentFromUrl,
  exec as rpcExec,
} from '@/core/rpc/transmission-client';
import { useSessionConfig } from '@/hooks/useTorrents';
import { useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';

const { TextArea } = Input;
const { Dragger } = Upload;
const { Text } = Typography;

interface Props {
  open: boolean;
  onClose: () => void;
  downloadDirs: string[];
  defaultDownloadDir: string;
}

export default function AddTorrentDialog({
  open, onClose, downloadDirs, defaultDownloadDir,
}: Props) {
  const [form] = Form.useForm();
  const [uploading, setUploading] = useState(false);
  const [fileList, setFileList] = useState<UploadFile[]>([]);
  const [progress, setProgress] = useState('');
  const { t } = useTranslation();
  const { message } = App.useApp();
  const { data: sessionConfig } = useSessionConfig();
  const qc = useQueryClient();

  const dirOptions = [...new Set([
    defaultDownloadDir,
    ...downloadDirs,
  ])].filter(Boolean).map((d) => ({
    value: d, label: d,
  }));

  // Seed once per open. Re-seeding on every `sessionConfig` identity change
  // (background refetch, network reconnect) reset the form and dropped the
  // typed URL and the picked files mid-entry.
  const wasOpen = useRef(false);
  useEffect(() => {
    if (open && !wasOpen.current) {
      form.resetFields();
      setFileList([]);
      setProgress('');
      form.setFieldsValue({
        downloadDir: defaultDownloadDir,
        autoStart: sessionConfig?.['start-added-torrents'] ?? true,
        setDefaultDir: false,
      });
    }
    wasOpen.current = open;
  }, [open, form, defaultDownloadDir, sessionConfig]);

  const applyDefaultDir = useCallback(async (dir: string) => {
    if (!form.getFieldValue('setDefaultDir') || !dir) return;
    try {
      await rpcExec({ method: 'session-set', arguments: { 'download-dir': dir } });
      await qc.invalidateQueries({ queryKey: ['session', 'config'] });
    } catch (e) {
      // The torrents were still added — only "remember as default" failed,
      // and the user ticked that box explicitly, so say so.
      message.warning(t('addTorrent.defaultDirFailed', {
        error: e instanceof Error ? e.message : String(e),
      }));
    }
  }, [form, qc, message, t]);

  const handleUploadFile = useCallback(async () => {
    if (fileList.length === 0) return;
    const dir = (form.getFieldValue('downloadDir') || defaultDownloadDir).trim();
    const paused = !form.getFieldValue('autoStart');

    setUploading(true);
    let uploaded = 0;
    const total = fileList.length;

    for (const file of fileList) {
      try {
        const originFile = file.originFileObj;
        if (!originFile) continue;
        const metainfo = await readTorrentFile(originFile);
        await addTorrentFromFile(metainfo, dir, paused);
        uploaded++;
        setProgress(`${uploaded}/${total}`);
      } catch {
        message.error(t('addTorrent.fileFailed', { name: file.name }));
      }
    }

    await applyDefaultDir(dir);
    setUploading(false);
    setProgress('');
    onClose();
  }, [fileList, form, defaultDownloadDir, message, onClose, applyDefaultDir, t]);

  const handleSubmitUrl = useCallback(async () => {
    const url = form.getFieldValue('url');
    if (!url || !url.trim()) return;
    const dir = (form.getFieldValue('downloadDir') || defaultDownloadDir).trim();
    const paused = !form.getFieldValue('autoStart');

    const urls = url.split('\n').filter((u: string) => u.trim());
    setUploading(true);
    let done = 0;

    for (const u of urls) {
      try {
        await addTorrentFromUrl(u.trim(), dir, paused);
      } catch {
        message.error(t('addTorrent.urlFailed', { url: u.trim().substring(0, 60) }));
      }
      done++;
      setProgress(`${done}/${urls.length}`);
    }

    await applyDefaultDir(dir);
    setUploading(false);
    setProgress('');
    onClose();
  }, [form, defaultDownloadDir, message, onClose, applyDefaultDir, t]);

  const handleOk = useCallback(async () => {
    const url = form.getFieldValue('url');
    if (fileList.length > 0) {
      await handleUploadFile();
    } else if (url && url.trim()) {
      await handleSubmitUrl();
    } else {
      message.warning(t('addTorrent.needUrlOrFile'));
    }
  }, [form, fileList, handleUploadFile, handleSubmitUrl, message, t]);

  return (
    <Modal
      title={t('addTorrent.title')}
      open={open}
      onOk={handleOk}
      onCancel={onClose}
      confirmLoading={uploading}
      okText={t('addTorrent.add')}
      width={560}
      destroyOnHidden
    >
      <Form form={form} layout="vertical" style={{ marginTop: 12 }}>
        <Form.Item name="downloadDir" label={t('addTorrent.downloadDir')}>
          {/* free-text AutoComplete — a plain Select could only pick
              directories that already hold a torrent, so a new folder was
              unreachable (legacy UI's combobox was editable) */}
          <AutoComplete
            options={dirOptions}
            placeholder={t('addTorrent.selectDir')}
          />
        </Form.Item>

        <Form.Item name="setDefaultDir" valuePropName="checked" style={{ marginBottom: 8 }}>
          <Checkbox>{t('addTorrent.setDefaultDir')}</Checkbox>
        </Form.Item>

        <Form.Item label={t('addTorrent.uploadFiles')}>
          <Dragger
            multiple
            fileList={fileList}
            onChange={({ fileList: fl }) => setFileList(fl)}
            beforeUpload={() => false}
            accept=".torrent"
            disabled={uploading}
          >
            <p className="ant-upload-drag-icon">
              <LegacyIcon name="add-torrent" size={36} />
            </p>
            <p className="ant-upload-text">{t('addTorrent.dropHint')}</p>
          </Dragger>
        </Form.Item>

        <Form.Item name="url" label={t('addTorrent.urlLabel')}>
          <TextArea
            rows={5}
            placeholder={t('addTorrent.urlPlaceholder')}
            disabled={uploading}
          />
        </Form.Item>

        <Form.Item name="autoStart" valuePropName="checked" label={t('addTorrent.autoStart')}>
          <Checkbox>{t('addTorrent.autoStart')}</Checkbox>
        </Form.Item>

        {progress && (
          <div style={{ textAlign: 'center', marginTop: -8, marginBottom: 8 }}>
            <Text type="secondary">{t('addTorrent.uploading', { progress })}</Text>
          </div>
        )}
      </Form>
    </Modal>
  );
}

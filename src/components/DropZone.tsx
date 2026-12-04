import { useState, useEffect, useCallback, useRef } from 'react';
import { App } from 'antd';
import { useTranslation } from 'react-i18next';
import LegacyIcon from '@/components/LegacyIcon';
import { useAddTorrentFile } from '@/hooks/useTorrents';
import { readTorrentFile } from '@/core/rpc/transmission-client';

/**
 * True for drag events whose target sits inside an antd Upload dragger (the
 * Add Torrent dialog has one). Those events bubble to <body>; this full-page
 * handler used to add the file on the spot — session default dir, started —
 * bypassing the directory / auto-start chosen in the dialog.
 */
const insideUploadArea = (e: Event) =>
  e.target instanceof Element && !!e.target.closest('.ant-upload-drag');

/**
 * Full-page drag-and-drop overlay for adding .torrent files.
 * Shows when user drags files over the page, matching the old #dropArea behavior.
 */
export default function DropZone() {
  const { t } = useTranslation();
  const { message } = App.useApp();
  const [hovering, setHovering] = useState(false);
  const counter = useRef(0);
  const addTorrent = useAddTorrentFile();

  // Track dragEnter/dragLeave count to handle nested element hover
  const handleDragEnter = useCallback((e: DragEvent) => {
    // Hide the overlay over the dialog's own drop zone — it handles the drop.
    if (insideUploadArea(e)) { counter.current = 0; setHovering(false); return; }
    e.preventDefault();
    e.stopPropagation();
    counter.current++;
    if (e.dataTransfer?.types.includes('Files')) {
      setHovering(true);
    }
  }, []);

  const handleDragLeave = useCallback((e: DragEvent) => {
    if (insideUploadArea(e)) return;
    e.preventDefault();
    e.stopPropagation();
    counter.current--;
    if (counter.current <= 0) {
      counter.current = 0;
      setHovering(false);
    }
  }, []);

  const handleDragOver = useCallback((e: DragEvent) => {
    if (insideUploadArea(e)) return;
    e.preventDefault();
    e.stopPropagation();
    if (e.dataTransfer) {
      e.dataTransfer.dropEffect = 'copy';
    }
  }, []);

  const handleDrop = useCallback((e: DragEvent) => {
    if (insideUploadArea(e)) { counter.current = 0; setHovering(false); return; }
    e.preventDefault();
    e.stopPropagation();
    counter.current = 0;
    setHovering(false);

    const files = e.dataTransfer?.files;
    if (!files || files.length === 0) return;

    const torrentFiles = Array.from(files).filter((f) => f.name.toLowerCase().endsWith('.torrent'));
    if (torrentFiles.length === 0) {
      message.warning(t('dropzone.none'));
      return;
    }

    const hide = message.loading(t('dropzone.adding', { count: torrentFiles.length }), 0);

    let failed = 0;
    Promise.all(
      torrentFiles.map(async (file) => {
        try {
          const metainfo = await readTorrentFile(file);
          await addTorrent.mutateAsync({ metainfo, paused: false });
        } catch {
          failed++;
          message.error(t('dropzone.addFailed', { name: file.name }));
        }
      }),
    ).finally(() => {
      setTimeout(() => {
        hide();
        const ok = torrentFiles.length - failed;
        if (ok > 0 && failed > 0) {
          message.warning(t('dropzone.added', { ok, total: torrentFiles.length, failed }));
        } else if (ok > 0) {
          message.success(t('dropzone.addedOk', { count: ok }));
        } else {
          message.error(t('dropzone.addedFail'));
        }
      }, 300);
    });
  }, [addTorrent, message, t]);

  useEffect(() => {
    document.body.addEventListener('dragenter', handleDragEnter);
    document.body.addEventListener('dragleave', handleDragLeave);
    document.body.addEventListener('dragover', handleDragOver);
    document.body.addEventListener('drop', handleDrop);
    return () => {
      document.body.removeEventListener('dragenter', handleDragEnter);
      document.body.removeEventListener('dragleave', handleDragLeave);
      document.body.removeEventListener('dragover', handleDragOver);
      document.body.removeEventListener('drop', handleDrop);
    };
  }, [handleDragEnter, handleDragLeave, handleDragOver, handleDrop]);

  // Esc cancels the overlay (the overlay itself is pointerEvents:none,
  // so a keydown listener is the only way out short of dropping).
  useEffect(() => {
    if (!hovering) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        counter.current = 0;
        setHovering(false);
      }
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [hovering]);

  if (!hovering) return null;

  return (
    <div style={{
      position: 'fixed', inset: 0, zIndex: 9999,
      background: 'rgba(0, 0, 0, 0.35)',
      display: 'flex', alignItems: 'center', justifyContent: 'center',
      pointerEvents: 'none',
    }}>
      <div style={{
        background: 'var(--eui-panel-bg)', borderRadius: 12,
        padding: '48px 80px', textAlign: 'center',
        boxShadow: '0 8px 40px rgba(0,0,0,0.25)',
        border: '3px dashed var(--eui-accent-hover)',
      }}>
        <LegacyIcon name="add-torrent" size={64} style={{ marginBottom: 16 }} />
        <div style={{ fontSize: 20, fontWeight: 700, color: 'var(--eui-body-text)' }}>
          {t('dropzone.title')}
        </div>
        <div style={{ fontSize: 13, color: 'var(--eui-item-text)', marginTop: 8 }}>
          {t('dropzone.esc')}
        </div>
      </div>
    </div>
  );
}

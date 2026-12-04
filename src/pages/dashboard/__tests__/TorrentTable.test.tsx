import { describe, it, expect, vi } from 'vitest';
import { render, fireEvent } from '@testing-library/react';
import type { Torrent } from '@/core/rpc/rpc-types';

vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key }) }));

import TorrentTable from '../TorrentTable';

const torrent = (id: number): Torrent => ({
  id, name: `torrent-${id}`, status: 6, hashString: '', totalSize: 1, percentDone: 1,
  addedDate: 0, trackerStats: [], leftUntilDone: 0, rateDownload: 0, rateUpload: 0,
  recheckProgress: 0, peersGettingFromUs: 0, peersSendingToUs: 0, uploadRatio: 1,
  uploadedEver: 0, downloadedEver: 0, downloadDir: '/data', error: 0, errorString: '',
  doneDate: 0, queuePosition: 0, activityDate: 0,
});

const TORRENTS = [torrent(1), torrent(2)];

function setup(selectedIds: number[]) {
  const onSelectionChange = vi.fn();
  const utils = render(
    <TorrentTable torrents={TORRENTS} loading={false} selectedIds={selectedIds}
      onSelectionChange={onSelectionChange} onContextMenu={() => {}} />,
  );
  return { onSelectionChange, ...utils };
}

const headerCheckbox = () => document.querySelector('thead input[type="checkbox"]') as HTMLInputElement;

// The header checkbox acts on the current page. It used to REPLACE the whole
// selection, so picks from other pages vanished (and unchecking cleared them all).
describe('TorrentTable header select-all', () => {
  it('adds the page to selections made elsewhere', () => {
    const { onSelectionChange } = setup([99]);
    expect(headerCheckbox().checked).toBe(false);

    fireEvent.click(headerCheckbox());

    expect(onSelectionChange).toHaveBeenCalledWith([99, 1, 2]);
  });

  it('removes only the page when unchecked', () => {
    const { onSelectionChange } = setup([1, 2, 99]);
    expect(headerCheckbox().checked).toBe(true);

    fireEvent.click(headerCheckbox());

    expect(onSelectionChange).toHaveBeenCalledWith([99]);
  });
});

import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { App } from 'antd';

vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key }) }));
vi.mock('@/core/rpc/transmission-client', () => ({ exec: vi.fn() }));

import SpeedLimitDialog from '../dialogs/SpeedLimitDialog';
import { exec } from '@/core/rpc/transmission-client';

const execMock = vi.mocked(exec);
const INITIAL = { downloadLimited: true, downloadLimit: 500, uploadLimited: false, uploadLimit: 0, peerLimit: null };

function renderDialog() {
  const onClose = vi.fn();
  render(
    <App>
      <SpeedLimitDialog open ids={[7, 8]} initial={INITIAL} onClose={onClose} />
    </App>,
  );
  return onClose;
}

const sentArgs = () => (execMock.mock.calls[0][0] as { arguments: Record<string, unknown> }).arguments;

describe('SpeedLimitDialog', () => {
  beforeEach(() => {
    execMock.mockReset().mockResolvedValue({ result: 'success', arguments: {} });
  });

  it('is prefilled from the open-time snapshot', () => {
    renderDialog();
    expect((screen.getByLabelText('speedLimit.dl') as HTMLInputElement).checked).toBe(true);
    expect((screen.getByLabelText('speedLimit.ul') as HTMLInputElement).checked).toBe(false);
    expect(screen.getAllByRole('spinbutton')[0].getAttribute('aria-valuenow')).toBe('500');
  });

  // Regression: Apply used to write all four limit fields unconditionally.
  // Opening the dialog on a limited torrent and clicking Apply — or only
  // touching the peer limit — silently removed the real download limit.
  it('sends nothing but the ids when nothing was changed', async () => {
    const onClose = renderDialog();
    fireEvent.click(screen.getByRole('button', { name: 'speedLimit.apply' }));

    await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1));
    expect(execMock).toHaveBeenCalledTimes(1);
    expect(sentArgs()).toEqual({ ids: [7, 8] });
  });

  it('unchecking a limit sends the flag only — the stored limit is not zeroed', async () => {
    const onClose = renderDialog();
    fireEvent.click(screen.getByLabelText('speedLimit.dl'));
    fireEvent.click(screen.getByRole('button', { name: 'speedLimit.apply' }));

    await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1));
    expect(sentArgs()).toEqual({ ids: [7, 8], downloadLimited: false });
  });

  it('changing only the peer limit leaves both speed limits untouched', async () => {
    const onClose = renderDialog();
    const peerInput = screen.getAllByRole('spinbutton')[2];
    fireEvent.change(peerInput, { target: { value: '30' } });
    fireEvent.blur(peerInput);
    fireEvent.click(screen.getByRole('button', { name: 'speedLimit.apply' }));

    await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1));
    expect(sentArgs()).toEqual({ ids: [7, 8], 'peer-limit': 30 });
  });
});

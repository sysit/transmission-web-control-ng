import { describe, it, expect, vi } from 'vitest';
import { copyText } from '../clipboard';

/** jsdom has no execCommand — install a spy that reads the selection like a browser would. */
function installExecCommand(result = true) {
  const execCommand = vi.fn(() => result);
  Object.defineProperty(document, 'execCommand', { value: execCommand, configurable: true, writable: true });
  return execCommand;
}

/** navigator.clipboard is undefined in jsdom — same as a plain-HTTP origin in a browser. */
function setClipboardApi(writeText?: ReturnType<typeof vi.fn>) {
  Object.defineProperty(navigator, 'clipboard', { value: writeText ? { writeText } : undefined, configurable: true });
}

describe('copyText', () => {
  it('falls back to execCommand when navigator.clipboard is missing (plain-HTTP origin)', async () => {
    setClipboardApi(undefined);
    let copied: string | undefined;
    const execCommand = installExecCommand();
    execCommand.mockImplementation(() => {
      // what a browser copies at this point: the selected helper textarea
      copied = (document.querySelector('textarea') as HTMLTextAreaElement)?.value;
      return true;
    });

    await copyText('/downloads/a movie');

    expect(execCommand).toHaveBeenCalledWith('copy');
    expect(copied).toBe('/downloads/a movie');
    // the helper textarea must not linger in the DOM
    expect(document.querySelectorAll('textarea')).toHaveLength(0);
  });

  it('falls back when the clipboard API rejects (permission denied)', async () => {
    setClipboardApi(vi.fn().mockRejectedValue(new Error('denied')));
    const execCommand = installExecCommand(true);

    await copyText('magnet:?xt=urn:btih:abc');

    expect(execCommand).toHaveBeenCalledWith('copy');
  });

  it('prefers the clipboard API when it works', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    setClipboardApi(writeText);
    const execCommand = installExecCommand(true);

    await copyText('/data');

    expect(writeText).toHaveBeenCalledWith('/data');
    expect(execCommand).not.toHaveBeenCalled();
  });

  it('rejects when both paths fail', async () => {
    setClipboardApi(undefined);
    installExecCommand(false);

    await expect(copyText('/data')).rejects.toThrow(/execCommand/);
  });
});

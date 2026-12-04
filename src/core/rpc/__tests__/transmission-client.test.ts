import { describe, it, expect, vi, beforeEach } from 'vitest';

// Module-level singletons (the session instance, the mutation listener):
// start each test from a clean module registry.
let sessionModule: typeof import('../session');
let client: typeof import('../transmission-client');

function jsonResponse(body: unknown, init: { status?: number; headers?: Record<string, string> } = {}) {
  const status = init.status ?? 200;
  return {
    ok: status >= 200 && status < 300,
    status,
    statusText: 'status',
    headers: { get: (k: string) => init.headers?.[k] ?? null },
    json: async () => body,
  };
}

const ok = () => jsonResponse({ result: 'success', arguments: {} });

beforeEach(async () => {
  vi.resetModules();
  sessionModule = await import('../session');
  client = await import('../transmission-client');
  sessionModule.createSession({ rpcPath: '../rpc' });
});

describe('exec', () => {
  it('renews the session id on 409 and retries the same request once', async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(jsonResponse({}, { status: 409, headers: { 'X-Transmission-Session-Id': 'sid-1' } }))
      .mockResolvedValueOnce(jsonResponse({ result: 'success', arguments: { ok: 1 } }));
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    const res = await client.exec<Record<string, never>, { ok: number }>({ method: 'session-get' });

    expect(res.arguments.ok).toBe(1);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    const [first, retry] = fetchMock.mock.calls.map((c) => c[1] as RequestInit);
    expect((retry.headers as Record<string, string>)['X-Transmission-Session-Id']).toBe('sid-1');
    expect(retry.body).toBe(first.body);
  });

  it('throws when the 409 carries no session id (a retry would fail identically)', async () => {
    globalThis.fetch = vi.fn().mockResolvedValue(jsonResponse({}, { status: 409 })) as unknown as typeof fetch;

    await expect(client.exec({ method: 'session-get' })).rejects.toThrow(/missing X-Transmission-Session-Id/);
    expect(globalThis.fetch).toHaveBeenCalledTimes(1);
  });

  it('throws on HTTP 200 with a non-success result instead of looking like success', async () => {
    globalThis.fetch = vi.fn().mockResolvedValue(
      jsonResponse({ result: 'invalid or corrupt torrent file', arguments: {} }),
    ) as unknown as typeof fetch;

    await expect(client.exec({ method: 'torrent-add', arguments: { metainfo: 'eA==' } }))
      .rejects.toThrow('invalid or corrupt torrent file');
  });

  it('reports successful mutations to the listener, but never reads', async () => {
    globalThis.fetch = vi.fn().mockResolvedValue(ok()) as unknown as typeof fetch;
    const listener = vi.fn();
    client.onRpcMutation(listener);

    await client.exec({ method: 'torrent-get', arguments: { fields: ['id'] } });
    await client.exec({ method: 'session-stats' });
    await client.exec({ method: 'free-space', arguments: { path: '/x' } });
    expect(listener).not.toHaveBeenCalled();

    await client.exec({ method: 'torrent-stop', arguments: { ids: [1] } });
    expect(listener).toHaveBeenCalledTimes(1);
  });

  it('does not report a mutation the daemon rejected', async () => {
    globalThis.fetch = vi.fn().mockResolvedValue(
      jsonResponse({ result: 'unrecognized info', arguments: {} }),
    ) as unknown as typeof fetch;
    const listener = vi.fn();
    client.onRpcMutation(listener);

    await expect(client.exec({ method: 'torrent-set', arguments: { ids: [1], nope: 1 } })).rejects.toThrow();
    expect(listener).not.toHaveBeenCalled();
  });

  it('rejects with a timeout error when the daemon never answers', async () => {
    vi.useFakeTimers();
    try {
      // a black-holed connection: only the abort signal ever settles the promise
      globalThis.fetch = vi.fn((_url, init?: RequestInit) => new Promise((_resolve, reject) => {
        init?.signal?.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError')));
      })) as unknown as typeof fetch;

      const pending = client.exec({ method: 'torrent-get', arguments: { fields: ['id'] } });
      const assertion = expect(pending).rejects.toThrow('RPC request timed out');
      await vi.advanceTimersByTimeAsync(29_000);
      // still pending right before the deadline
      await vi.advanceTimersByTimeAsync(1_000);
      await assertion;
    } finally {
      vi.useRealTimers();
    }
  });

  it('passes a real network error through untouched', async () => {
    globalThis.fetch = vi.fn().mockRejectedValue(new TypeError('Failed to fetch')) as unknown as typeof fetch;

    await expect(client.exec({ method: 'torrent-get' })).rejects.toThrow('Failed to fetch');
  });
});

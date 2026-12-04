import { describe, it, expect, vi, beforeEach } from 'vitest';

// Reset module state between tests
let sessionModule: typeof import('../session');

beforeEach(async () => {
  vi.resetModules();
  sessionModule = await import('../session');
});

describe('Session', () => {
  it('creates with default config', () => {
    const s = sessionModule.createSession({ rpcPath: '../rpc' });
    expect(s.getRpcPath().href).toBe(new URL('../rpc', document.baseURI).href);
    expect(s.getSessionId()).toBe('');
  });

  // fetch() rejects any URL that embeds credentials, so a page opened as
  // http://user:pass@host/ (skipping the basic-auth prompt) must not carry
  // them from document.baseURI into the RPC URL.
  it('strips credentials embedded in the RPC url', () => {
    const s = sessionModule.createSession({ rpcPath: 'http://user:p%40ss@example.com/transmission/rpc' });
    expect(s.getRpcPath().username).toBe('');
    expect(s.getRpcPath().password).toBe('');
    expect(s.getRpcPath().href).toBe('http://example.com/transmission/rpc');
  });

  it('adds Basic auth header when credentials provided', () => {
    const s = sessionModule.createSession({
      rpcPath: '../rpc',
      username: 'admin',
      password: 'secret',
    });
    expect(s.getHeaders()['Authorization']).toMatch(/^Basic /);
  });

  it('throws before creation', () => {
    expect(() => sessionModule.getSession()).toThrow(
      'Session not initialized. Call createSession() first.'
    );
  });

  it('handles 409 challenge and stores session id', async () => {
    globalThis.fetch = vi.fn().mockResolvedValue({
      status: 409,
      headers: { get: vi.fn().mockReturnValue('sid-12345') },
    });
    const s = sessionModule.createSession({ rpcPath: '../rpc' });
    await s.init();
    expect(s.getSessionId()).toBe('sid-12345');
  });

  it('handles non-409 response with session id header', async () => {
    globalThis.fetch = vi.fn().mockResolvedValue({
      status: 200,
      headers: { get: vi.fn().mockReturnValue('sid-67890') },
    });
    const s = sessionModule.createSession({ rpcPath: '../rpc' });
    await s.init();
    expect(s.getSessionId()).toBe('sid-67890');
  });
});

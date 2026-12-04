// Session-Id management for Transmission RPC
// Handles 409 challenge-response and Basic auth

interface SessionConfig {
  rpcPath: string;
  username?: string;
  password?: string;
}

/** UTF-8-safe base64 — btoa() throws on non-Latin1 chars (e.g. CJK passwords). */
function base64Utf8(s: string): string {
  const bytes = new TextEncoder().encode(s);
  let bin = '';
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin);
}

class Session {
  private sessionId: string = '';
  private rpcUrl: URL;
  private headers: Record<string, string> = {};

  constructor(config: SessionConfig) {
    // Resolve once against the page URL. fetch() refuses a URL that embeds
    // credentials ("Request cannot be constructed from a URL that includes
    // credentials"), and a page opened as http://user:pass@host/ — the usual
    // way to skip the basic-auth prompt — carries them in document.baseURI.
    // Strip them; the browser reuses the credentials it cached for the page.
    this.rpcUrl = new URL(config.rpcPath, document.baseURI);
    this.rpcUrl.username = '';
    this.rpcUrl.password = '';
    if (config.username && config.password) {
      this.headers['Authorization'] =
        'Basic ' + base64Utf8(config.username + ':' + config.password);
    }
  }

  setSessionId(id: string): void {
    this.sessionId = id;
  }

  getSessionId(): string {
    return this.sessionId;
  }

  getHeaders(): Record<string, string> {
    if (this.sessionId) {
      return {
        ...this.headers,
        'X-Transmission-Session-Id': this.sessionId,
      };
    }
    return { ...this.headers };
  }

  getRpcPath(): URL {
    return this.rpcUrl;
  }

  /**
   * Init session: send a POST to get Session-Id via 409 challenge.
   * Transmission returns 409 with X-Transmission-Session-Id header on first request.
   */
  async init(): Promise<void> {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 10000);

    let response: Response;
    try {
      response = await fetch(this.rpcUrl, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...this.headers,
        },
        body: JSON.stringify({ method: 'session-get' }),
        signal: controller.signal,
      });
    } finally {
      clearTimeout(timeoutId);
    }

    if (response.status === 409) {
      const sid = response.headers.get('X-Transmission-Session-Id');
      if (sid) {
        this.sessionId = sid;
        return;
      }
    }

    // Surface auth/HTTP failures at boot — otherwise bad credentials yield
    // a silently broken dashboard instead of the error screen.
    if (response.status >= 400) {
      throw new Error(
        response.status === 401
          ? 'RPC authentication failed (401). Check username/password.'
          : `RPC error: ${response.status} ${response.statusText}`,
      );
    }

    const sid = response.headers.get('X-Transmission-Session-Id');
    if (sid) {
      this.sessionId = sid;
    }
  }
}

let sessionInstance: Session | null = null;

export function createSession(config: SessionConfig): Session {
  sessionInstance = new Session(config);
  return sessionInstance;
}

export function getSession(): Session {
  if (!sessionInstance) {
    throw new Error('Session not initialized. Call createSession() first.');
  }
  return sessionInstance;
}

export type { Session, SessionConfig };

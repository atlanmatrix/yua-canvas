import { OFFICIAL_ORIGIN } from "./cloud";
import { localSyncCoordinator } from "../../data/localSyncCoordinator";

export type RemoteHeadEvent = {
  protocol_version?: number;
  revision: number;
  manifest_hash: string | null;
  updated_at: string | null;
  changed?: boolean;
};

export type CanvasSyncRealtimeOptions = {
  serverId: string;
  origin: string;
  getToken: () => string | null;
  getKnownHead: () => { revision?: number; manifestHash?: string };
  onHead: (head: RemoteHeadEvent) => void;
  onStatusChange: (connected: boolean) => void;
  onUnauthorized?: () => void;
};

const PING_INTERVAL_MS = 25_000;
const STALE_TIMEOUT_MS = 45_000;
const INITIAL_HANDSHAKE_MAX_FAILURES = 3;
const RECONNECT_BACKOFF_MS = [1000, 2000, 4000, 8000, 15_000, 30_000, 60_000];
const TERMINAL_CLOSE_CODES = new Set([4401, 4403]);

export function canvasSyncWsUrl(origin: string): string | null {
  const raw = (origin || OFFICIAL_ORIGIN).trim().replace(/\/+$/, "");
  if (!raw) return null;
  try {
    const parsed = new URL(raw);
    if (parsed.protocol === "https:") {
      parsed.protocol = "wss:";
    } else if (parsed.protocol === "http:") {
      parsed.protocol = "ws:";
    } else if (parsed.protocol !== "wss:" && parsed.protocol !== "ws:") {
      return null;
    }
    parsed.pathname = "/api/canvas-sync/ws";
    parsed.search = "";
    parsed.hash = "";
    return parsed.toString();
  } catch {
    return null;
  }
}

export class CanvasSyncRealtimeClient {
  private stopped = false;
  private isLeader = false;
  private connected = false;
  private authenticated = false;
  private terminalFailure = false;
  private initialHandshakeFailures = 0;
  private reconnectAttempts = 0;
  private pausedForFallback = false;
  private lastActivityAt = 0;

  private ws: WebSocket | null = null;
  private leaderAbort: AbortController | null = null;
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private pingTimer: ReturnType<typeof setInterval> | null = null;
  private unsubHead: (() => void) | null = null;
  private unsubStatus: (() => void) | null = null;

  constructor(private readonly opts: CanvasSyncRealtimeOptions) {}

  start(): void {
    this.stopped = false;
    this.terminalFailure = false;
    this.pausedForFallback = false;
    this.initialHandshakeFailures = 0;
    this.reconnectAttempts = 0;

    this.unsubHead = localSyncCoordinator.subscribeRemoteHead(
      (serverId, head) => {
        if (this.stopped || this.isLeader || serverId !== this.opts.serverId) {
          return;
        }
        this.opts.onHead(head);
      },
    );
    this.unsubStatus = localSyncCoordinator.subscribeWsStatus(
      (serverId, connected) => {
        if (this.stopped || this.isLeader || serverId !== this.opts.serverId) {
          return;
        }
        this.setConnected(connected, false);
      },
    );

    if (
      typeof navigator !== "undefined" &&
      navigator.locks &&
      typeof navigator.locks.request === "function"
    ) {
      this.leaderAbort = new AbortController();
      void navigator.locks
        .request(
          `yua-canvas:ws-leader:${this.opts.serverId}`,
          { signal: this.leaderAbort.signal },
          async () => {
            if (this.stopped) return;
            this.isLeader = true;
            this.connect();
            await new Promise<void>((resolve) => {
              const signal = this.leaderAbort?.signal;
              if (!signal || signal.aborted) {
                resolve();
                return;
              }
              signal.addEventListener("abort", () => resolve(), { once: true });
            });
          },
        )
        .catch((err) => {
          if (err instanceof DOMException && err.name === "AbortError") return;
          if (!this.stopped) {
            this.isLeader = true;
            this.connect();
          }
        });
    } else {
      this.isLeader = true;
      this.connect();
    }
  }

  notifyOnline(): void {
    if (this.stopped || this.terminalFailure || !this.isLeader) return;
    if (this.ws && this.ws.readyState === WebSocket.OPEN && this.authenticated) {
      return;
    }
    this.pausedForFallback = false;
    this.initialHandshakeFailures = 0;
    this.reconnectAttempts = 0;
    this.clearReconnectTimer();
    this.connect();
  }

  stop(): void {
    this.stopped = true;
    this.clearReconnectTimer();
    this.clearPingTimer();
    this.unsubHead?.();
    this.unsubHead = null;
    this.unsubStatus?.();
    this.unsubStatus = null;
    if (this.ws) {
      try {
        this.ws.close(1000, "Client closing");
      } catch {}
      this.ws = null;
    }
    this.setConnected(false, this.isLeader);
    this.isLeader = false;
    this.leaderAbort?.abort();
    this.leaderAbort = null;
  }

  private setConnected(next: boolean, broadcast: boolean): void {
    if (this.connected !== next) {
      this.connected = next;
      this.opts.onStatusChange(next);
    }
    if (broadcast) {
      localSyncCoordinator.broadcastWsStatus(this.opts.serverId, next);
    }
  }

  private clearReconnectTimer(): void {
    if (this.reconnectTimer !== null) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
  }

  private clearPingTimer(): void {
    if (this.pingTimer !== null) {
      clearInterval(this.pingTimer);
      this.pingTimer = null;
    }
  }

  private connect(): void {
    if (this.stopped || this.terminalFailure || this.pausedForFallback || !this.isLeader) {
      return;
    }
    if (typeof WebSocket === "undefined") {
      this.setConnected(false, true);
      return;
    }
    const token = this.opts.getToken();
    const url = canvasSyncWsUrl(this.opts.origin);
    if (!token || !url) {
      this.setConnected(false, true);
      return;
    }

    if (this.ws) {
      try {
        this.ws.close(1000, "Reconnecting");
      } catch {}
      this.ws = null;
    }

    let socket: WebSocket;
    try {
      socket = new WebSocket(url);
    } catch {
      this.handleDisconnect(false, 1006);
      return;
    }
    this.ws = socket;
    this.authenticated = false;
    this.lastActivityAt = Date.now();

    socket.addEventListener("open", () => {
      if (this.stopped || this.ws !== socket) {
        try {
          socket.close(1000);
        } catch {}
        return;
      }
      this.lastActivityAt = Date.now();
      const currentToken = this.opts.getToken();
      if (!currentToken) {
        try {
          socket.close(1000);
        } catch {}
        return;
      }
      const known = this.opts.getKnownHead();
      try {
        socket.send(
          JSON.stringify({
            type: "auth",
            token: currentToken,
            ...(typeof known.revision === "number"
              ? { known_revision: known.revision }
              : {}),
            ...(known.manifestHash
              ? { known_manifest_hash: known.manifestHash }
              : {}),
          }),
        );
      } catch {
        try {
          socket.close();
        } catch {}
      }
      this.startKeepalive(socket);
    });

    socket.addEventListener("message", (event) => {
      if (this.stopped || this.ws !== socket) return;
      this.lastActivityAt = Date.now();
      if (typeof event.data !== "string") return;
      let msg: Record<string, any> | null = null;
      try {
        const parsed = JSON.parse(event.data);
        if (parsed && typeof parsed === "object") {
          msg = parsed as Record<string, any>;
        }
      } catch {
        return;
      }
      if (!msg) return;

      if (msg.type === "head" && typeof msg.revision === "number") {
        const firstAuth = !this.authenticated;
        this.authenticated = true;
        this.initialHandshakeFailures = 0;
        this.reconnectAttempts = 0;
        if (firstAuth || !this.connected) {
          this.setConnected(true, true);
        }
        const head: RemoteHeadEvent = {
          protocol_version:
            typeof msg.protocol_version === "number"
              ? msg.protocol_version
              : 2,
          revision: msg.revision,
          manifest_hash:
            typeof msg.manifest_hash === "string" ? msg.manifest_hash : null,
          updated_at:
            typeof msg.updated_at === "string" ? msg.updated_at : null,
          changed: typeof msg.changed === "boolean" ? msg.changed : undefined,
        };
        localSyncCoordinator.broadcastRemoteHead(this.opts.serverId, head);
        this.opts.onHead(head);
        return;
      }

      if (msg.type === "ping") {
        try {
          socket.send(JSON.stringify({ type: "pong", ts: Date.now() }));
        } catch {}
        return;
      }

      if (msg.type === "error" && msg.code === "UNAUTHORIZED") {
        this.terminalFailure = true;
        this.setConnected(false, true);
        this.opts.onUnauthorized?.();
        try {
          socket.close(4401, "Unauthorized");
        } catch {}
      }
    });

    socket.addEventListener("close", (event) => {
      if (this.ws !== socket) return;
      this.ws = null;
      this.clearPingTimer();
      const wasAuthenticated = this.authenticated;
      this.authenticated = false;
      this.setConnected(false, true);
      this.handleDisconnect(wasAuthenticated, event.code);
    });

    socket.addEventListener("error", () => {
      // Close event handles backoff & fallback cleanly without surfacing noisy UI errors.
    });
  }

  private startKeepalive(socket: WebSocket): void {
    this.clearPingTimer();
    this.pingTimer = setInterval(() => {
      if (this.stopped || this.ws !== socket) {
        this.clearPingTimer();
        return;
      }
      if (Date.now() - this.lastActivityAt > STALE_TIMEOUT_MS) {
        try {
          socket.close(4000, "Keepalive timeout");
        } catch {}
        return;
      }
      if (socket.readyState === WebSocket.OPEN && this.authenticated) {
        try {
          socket.send(JSON.stringify({ type: "ping", ts: Date.now() }));
        } catch {}
      }
    }, PING_INTERVAL_MS);
  }

  private handleDisconnect(wasAuthenticated: boolean, code: number): void {
    if (this.stopped || !this.isLeader) return;
    if (TERMINAL_CLOSE_CODES.has(code)) {
      this.terminalFailure = true;
      if (code === 4401) {
        this.opts.onUnauthorized?.();
      }
      return;
    }
    if (!wasAuthenticated) {
      this.initialHandshakeFailures++;
      if (
        !this.connected &&
        this.initialHandshakeFailures >= INITIAL_HANDSHAKE_MAX_FAILURES
      ) {
        this.pausedForFallback = true;
        return;
      }
    }
    const baseDelay =
      RECONNECT_BACKOFF_MS[
        Math.min(this.reconnectAttempts, RECONNECT_BACKOFF_MS.length - 1)
      ];
    this.reconnectAttempts++;
    const jitter = Math.round(baseDelay * 0.15 * Math.random());
    this.clearReconnectTimer();
    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null;
      this.connect();
    }, baseDelay + jitter);
  }
}

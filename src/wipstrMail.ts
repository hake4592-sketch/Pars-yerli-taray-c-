export interface WipstrBookmark {
  url: string;
  title: string;
  domain: string;
  createdAt: number;
}

export interface WipstrHistoryEntry {
  id: string;
  url: string;
  title: string;
  domain: string;
  visitedAt: number;
}

export interface WipstrAccount {
  id: string;
  username: string;
  address: string;
  displayName: string;
  theme: 'light' | 'dark';
  defaultViewport: '1280' | '768' | '390';
  bookmarks: WipstrBookmark[];
  history: WipstrHistoryEntry[];
  createdAt: number;
}

export interface WipstrMailItem {
  id: string;
  ownerAddress: string;
  folder: 'inbox' | 'sent';
  fromAddress: string;
  fromName: string;
  toAddress: string;
  toName: string;
  subject: string;
  body: string;
  read: boolean;
  starred: boolean;
  createdAt: number;
}

export interface WipstrMailState {
  inbox: WipstrMailItem[];
  sent: WipstrMailItem[];
  unreadCount: number;
}

export interface WipstrDirectoryPeer {
  address: string;
  displayName: string;
}

export interface WipstrSessionPayload {
  account: WipstrAccount | null;
  mail?: WipstrMailState;
  directory?: WipstrDirectoryPeer[];
  onlineAddresses?: string[];
}

export interface WipstrSocketHandlers {
  onMailReceived: (message: WipstrMailItem) => void;
  onMailSent: (message: WipstrMailItem) => void;
  onPresenceUpdate: (onlineAddresses: string[]) => void;
  onDirectoryPeer: (peer: WipstrDirectoryPeer) => void;
  onTypingUpdate: (fromAddress: string, isTyping: boolean) => void;
  onReconnected: () => void;
}

export interface WipstrSocketClient {
  sendTyping: (toAddress: string, isTyping: boolean) => void;
  close: () => void;
}

let inMemoryToken: string | null = null;

async function mailFetch<T>(url: string, init: RequestInit = {}): Promise<T> {
  const headers = new Headers(init.headers);
  headers.set('X-Requested-With', 'WipstrMail');
  if (init.body && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }
  if (inMemoryToken) {
    headers.set('Authorization', `Bearer ${inMemoryToken}`);
  }

  const res = await fetch(url, {
    ...init,
    headers,
    credentials: 'same-origin',
  });
  const data = (await res.json().catch(() => ({}))) as T & { error?: string };
  if (!res.ok) {
    throw new Error(data.error || 'Wipstr E-posta isteği tamamlanamadı.');
  }
  return data;
}

export async function fetchWipstrMailSession(): Promise<WipstrSessionPayload> {
  return mailFetch<WipstrSessionPayload>('/api/wipstr-mail/session', { method: 'GET' });
}

export async function registerWipstrMailAccount(input: {
  username: string;
  displayName: string;
  password: string;
  theme: 'light' | 'dark';
  defaultViewport: '1280' | '768' | '390';
}): Promise<WipstrSessionPayload> {
  const res = await mailFetch<WipstrSessionPayload & { token?: string }>('/api/wipstr-mail/register', {
    method: 'POST',
    body: JSON.stringify(input),
  });
  if (res.token) {
    inMemoryToken = res.token;
  }
  return res;
}

export async function loginWipstrMailAccount(
  identifier: string,
  password: string
): Promise<WipstrSessionPayload> {
  const res = await mailFetch<WipstrSessionPayload & { token?: string }>('/api/wipstr-mail/login', {
    method: 'POST',
    body: JSON.stringify({ identifier, password }),
  });
  if (res.token) {
    inMemoryToken = res.token;
  }
  return res;
}

export async function logoutWipstrMailAccount(): Promise<void> {
  try {
    await mailFetch('/api/wipstr-mail/logout', { method: 'POST' });
  } finally {
    inMemoryToken = null;
  }
}

export async function fetchWipstrMailbox(): Promise<
  WipstrMailState & { directory: WipstrDirectoryPeer[]; onlineAddresses?: string[] }
> {
  return mailFetch<WipstrMailState & { directory: WipstrDirectoryPeer[]; onlineAddresses?: string[] }>(
    '/api/wipstr-mail/messages',
    { method: 'GET' }
  );
}

export async function sendWipstrMail(input: {
  toAddress: string;
  subject: string;
  body: string;
}): Promise<WipstrMailState & { message: WipstrMailItem }> {
  return mailFetch<WipstrMailState & { message: WipstrMailItem }>('/api/wipstr-mail/send', {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export async function markWipstrConversationRead(peerAddress: string): Promise<WipstrMailState> {
  return mailFetch<WipstrMailState>('/api/wipstr-mail/conversations/read', {
    method: 'POST',
    body: JSON.stringify({ peerAddress }),
  });
}

export async function updateWipstrMailFlags(
  messageId: string,
  patch: { read?: boolean; starred?: boolean }
): Promise<WipstrMailState> {
  return mailFetch<WipstrMailState>(`/api/wipstr-mail/messages/${encodeURIComponent(messageId)}`, {
    method: 'PATCH',
    body: JSON.stringify(patch),
  });
}

export async function deleteWipstrMailMessage(messageId: string): Promise<WipstrMailState> {
  return mailFetch<WipstrMailState>(`/api/wipstr-mail/messages/${encodeURIComponent(messageId)}`, {
    method: 'DELETE',
  });
}

export async function saveWipstrAccountPreferences(prefs: {
  theme: 'light' | 'dark';
  defaultViewport: '1280' | '768' | '390';
}): Promise<{ account: WipstrAccount }> {
  return mailFetch<{ account: WipstrAccount }>('/api/wipstr-mail/preferences', {
    method: 'PATCH',
    body: JSON.stringify(prefs),
  });
}

export async function toggleWipstrBookmark(
  action: 'save' | 'remove',
  url: string,
  title?: string
): Promise<{ bookmarks: WipstrBookmark[] }> {
  return mailFetch<{ bookmarks: WipstrBookmark[] }>('/api/wipstr-mail/bookmarks', {
    method: 'POST',
    body: JSON.stringify({ action, url, title }),
  });
}

export async function recordWipstrHistory(
  url: string,
  title?: string
): Promise<{ history: WipstrHistoryEntry[] }> {
  return mailFetch<{ history: WipstrHistoryEntry[] }>('/api/wipstr-mail/history', {
    method: 'POST',
    body: JSON.stringify({ url, title }),
  });
}

export async function deleteWipstrHistoryItem(id: string): Promise<{ history: WipstrHistoryEntry[] }> {
  return mailFetch<{ history: WipstrHistoryEntry[] }>(
    `/api/wipstr-mail/history/${encodeURIComponent(id)}`,
    { method: 'DELETE' }
  );
}

export async function clearWipstrHistory(): Promise<{ history: WipstrHistoryEntry[] }> {
  return mailFetch<{ history: WipstrHistoryEntry[] }>('/api/wipstr-mail/history', {
    method: 'DELETE',
  });
}

export function connectWipstrMailSocket(handlers: WipstrSocketHandlers): WipstrSocketClient {
  let ws: WebSocket | null = null;
  let closed = false;
  let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  let backoffMs = 1000;
  let hasConnectedOnce = false;

  const connect = () => {
    if (closed || typeof window === 'undefined') return;
    const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const socket = new WebSocket(`${proto}//${window.location.host}/ws/wipstr-mail`);
    ws = socket;

    socket.onopen = () => {
      backoffMs = 1000;
      if (inMemoryToken) {
        socket.send(JSON.stringify({ type: 'auth', token: inMemoryToken }));
      }
      if (hasConnectedOnce) {
        handlers.onReconnected();
      }
      hasConnectedOnce = true;
    };

    socket.onmessage = (event) => {
      let data: Record<string, unknown> | null = null;
      try {
        data = JSON.parse(String(event.data || '')) as Record<string, unknown>;
      } catch {
        return;
      }
      if (!data || typeof data.type !== 'string') return;

      switch (data.type) {
        case 'auth:ok':
          if (Array.isArray(data.onlineAddresses)) {
            handlers.onPresenceUpdate(
              data.onlineAddresses.filter((a): a is string => typeof a === 'string')
            );
          }
          break;
        case 'presence:update':
          if (Array.isArray(data.onlineAddresses)) {
            handlers.onPresenceUpdate(
              data.onlineAddresses.filter((a): a is string => typeof a === 'string')
            );
          }
          break;
        case 'directory:peer':
          if (data.peer && typeof data.peer === 'object') {
            const p = data.peer as { address?: unknown; displayName?: unknown };
            if (typeof p.address === 'string' && typeof p.displayName === 'string') {
              handlers.onDirectoryPeer({ address: p.address, displayName: p.displayName });
            }
          }
          break;
        case 'mail:received':
          if (data.message && typeof data.message === 'object') {
            handlers.onMailReceived(data.message as WipstrMailItem);
          }
          break;
        case 'mail:sent':
          if (data.message && typeof data.message === 'object') {
            handlers.onMailSent(data.message as WipstrMailItem);
          }
          break;
        case 'typing:update':
          if (typeof data.fromAddress === 'string') {
            handlers.onTypingUpdate(data.fromAddress, Boolean(data.isTyping));
          }
          break;
        default:
          break;
      }
    };

    socket.onclose = () => {
      if (ws === socket) {
        ws = null;
      }
      if (closed) return;
      reconnectTimer = setTimeout(() => {
        backoffMs = Math.min(backoffMs * 2, 8000);
        connect();
      }, backoffMs);
    };

    socket.onerror = () => {
      // onclose handles reconnect
    };
  };

  connect();

  return {
    sendTyping(toAddress: string, isTyping: boolean) {
      if (!ws || ws.readyState !== WebSocket.OPEN) return;
      ws.send(JSON.stringify({ type: 'typing', toAddress, isTyping }));
    },
    close() {
      closed = true;
      if (reconnectTimer) clearTimeout(reconnectTimer);
      if (ws) {
        try {
          ws.close();
        } catch {
          // ignore
        }
        ws = null;
      }
    },
  };
}

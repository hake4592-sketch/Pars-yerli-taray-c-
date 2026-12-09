import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';

export type ViewportPref = '1280' | '768' | '390';
export type ThemePref = 'light' | 'dark';

export interface WipstrBookmarkRecord {
  url: string;
  title: string;
  domain: string;
  createdAt: number;
}

export interface WipstrHistoryRecord {
  id: string;
  url: string;
  title: string;
  domain: string;
  visitedAt: number;
}

export interface WipstrAccountRecord {
  id: string;
  username: string;
  address: string;
  displayName: string;
  passwordSalt: string;
  passwordHash: string;
  theme: ThemePref;
  defaultViewport: ViewportPref;
  bookmarks: WipstrBookmarkRecord[];
  history: WipstrHistoryRecord[];
  createdAt: number;
  updatedAt: number;
}

export interface WipstrMailMessage {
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

interface PersistedMailStore {
  version: number;
  accounts: WipstrAccountRecord[];
  messages: WipstrMailMessage[];
}

export interface PublicWipstrAccount {
  id: string;
  username: string;
  address: string;
  displayName: string;
  theme: ThemePref;
  defaultViewport: ViewportPref;
  bookmarks: WipstrBookmarkRecord[];
  history: WipstrHistoryRecord[];
  createdAt: number;
}

const SESSION_SECRET: Buffer = process.env.WIPSTR_SESSION_SECRET
  ? crypto.createHash('sha256').update(process.env.WIPSTR_SESSION_SECRET).digest()
  : crypto.randomBytes(32);

const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000;
const WIPSTR_DOMAIN = 'wipstr.tr';
const SYSTEM_SENDER_ADDRESS = `ekip@${WIPSTR_DOMAIN}`;
const SYSTEM_SENDER_NAME = 'Wipstr E-posta Ekibi';

function sanitizeUsernameInput(raw: string): string {
  const cleaned = raw.trim().toLowerCase();
  const atIdx = cleaned.indexOf('@');
  if (atIdx !== -1) {
    const domainPart = cleaned.slice(atIdx + 1);
    if (domainPart && domainPart !== WIPSTR_DOMAIN && domainPart !== 'wipstr') {
      throw new Error(`Yalnızca @${WIPSTR_DOMAIN} uzantılı Wipstr E-posta adresi kullanılabilir.`);
    }
    return cleaned.slice(0, atIdx);
  }
  return cleaned;
}

export function normalizeAndValidateUsername(raw: string): { username: string; address: string } {
  const username = sanitizeUsernameInput(raw);
  if (username.length < 3 || username.length > 32) {
    throw new Error('Kullanıcı adı 3 ile 32 karakter arasında olmalıdır.');
  }
  if (!/^[a-z0-9][a-z0-9._-]{1,30}[a-z0-9]$/.test(username) || username.includes('..')) {
    throw new Error('Kullanıcı adı yalnızca harf, rakam, nokta, tire ve alt çizgi içerebilir.');
  }
  if (username === 'ekip' || username === 'sistem' || username === 'admin' || username === 'root') {
    throw new Error('Bu sistem adresi rezervedir, lütfen farklı bir kullanıcı adı seçin.');
  }
  return {
    username,
    address: `${username}@${WIPSTR_DOMAIN}`,
  };
}

export function normalizeTargetWipstrAddress(raw: string): string {
  const cleaned = raw.trim().toLowerCase();
  if (!cleaned) {
    throw new Error('Alıcı Wipstr E-posta adresi gereklidir.');
  }
  if (!cleaned.includes('@')) {
    return `${cleaned}@${WIPSTR_DOMAIN}`;
  }
  const [local, domain] = cleaned.split('@');
  if (!local || domain !== WIPSTR_DOMAIN) {
    throw new Error(`Yalnızca @${WIPSTR_DOMAIN} adreslerine Wipstr E-posta gönderilebilir.`);
  }
  return `${local}@${WIPSTR_DOMAIN}`;
}

function sanitizeSafeUrl(rawUrl: string): string | null {
  const trimmed = rawUrl.trim().slice(0, 1024);
  if (trimmed.length < 4) return null;
  if (!/^(https?|wipstr):\/\//i.test(trimmed)) return null;
  return trimmed;
}

function extractDomain(url: string): string {
  if (url.startsWith('wipstr://')) return 'wipstr.yerli';
  try {
    return (new URL(url).hostname.replace(/^www\./, '') || 'web').slice(0, 160);
  } catch {
    return 'web';
  }
}

function hashPassword(password: string, existingSalt?: string): { salt: string; hash: string } {
  const salt = existingSalt || crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return { salt, hash: derived };
}

function verifyPassword(password: string, salt: string, storedHash: string): boolean {
  const { hash } = hashPassword(password, salt);
  const a = Buffer.from(hash, 'hex');
  const b = Buffer.from(storedHash, 'hex');
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

export function createSessionToken(accountId: string, address: string): string {
  const payload = Buffer.from(
    JSON.stringify({
      sub: accountId,
      addr: address,
      exp: Date.now() + SESSION_TTL_MS,
    }),
    'utf8'
  ).toString('base64url');
  const sig = crypto.createHmac('sha256', SESSION_SECRET).update(payload).digest('base64url');
  return `${payload}.${sig}`;
}

export function verifySessionToken(token: string | undefined | null): { accountId: string; address: string } | null {
  if (!token || typeof token !== 'string') return null;
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [payloadB64, sigB64] = parts;
  if (!payloadB64 || !sigB64) return null;

  const expectedSig = crypto
    .createHmac('sha256', SESSION_SECRET)
    .update(payloadB64)
    .digest('base64url');
  const a = Buffer.from(sigB64, 'utf8');
  const b = Buffer.from(expectedSig, 'utf8');
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
    return null;
  }

  try {
    const parsed = JSON.parse(Buffer.from(payloadB64, 'base64url').toString('utf8')) as {
      sub?: unknown;
      addr?: unknown;
      exp?: unknown;
    };
    if (
      typeof parsed.sub !== 'string' ||
      typeof parsed.addr !== 'string' ||
      typeof parsed.exp !== 'number' ||
      parsed.exp < Date.now()
    ) {
      return null;
    }
    return { accountId: parsed.sub, address: parsed.addr };
  } catch {
    return null;
  }
}

function toPublicAccount(acc: WipstrAccountRecord): PublicWipstrAccount {
  return {
    id: acc.id,
    username: acc.username,
    address: acc.address,
    displayName: acc.displayName,
    theme: acc.theme,
    defaultViewport: acc.defaultViewport,
    bookmarks: acc.bookmarks,
    history: acc.history,
    createdAt: acc.createdAt,
  };
}

export class WipstrMailStore {
  private readonly baseDir: string;
  private readonly storePath: string;
  private data: PersistedMailStore = { version: 1, accounts: [], messages: [] };
  private writeQueue: Promise<void> = Promise.resolve();

  constructor(dataDir: string) {
    this.baseDir = path.resolve(dataDir);
    const resolvedStore = path.resolve(this.baseDir, 'wipstr-mail.json');
    if (!resolvedStore.startsWith(this.baseDir + path.sep)) {
      throw new Error('Geçersiz veri dizini yolu.');
    }
    this.storePath = resolvedStore;
  }

  async load(): Promise<void> {
    try {
      const raw = await fs.readFile(this.storePath, 'utf8');
      const parsed = JSON.parse(raw) as Partial<PersistedMailStore>;
      if (parsed && Array.isArray(parsed.accounts) && Array.isArray(parsed.messages)) {
        this.data = {
          version: 1,
          accounts: parsed.accounts,
          messages: parsed.messages,
        };
      }
    } catch {
      this.data = { version: 1, accounts: [], messages: [] };
    }
  }

  private async persist(): Promise<void> {
    this.writeQueue = this.writeQueue.then(async () => {
      await fs.mkdir(this.baseDir, { recursive: true });
      const tmpFile = `${this.storePath}.tmp`;
      await fs.writeFile(tmpFile, JSON.stringify(this.data, null, 2), 'utf8');
      await fs.rename(tmpFile, this.storePath);
    });
    return this.writeQueue;
  }

  getAccountById(accountId: string): PublicWipstrAccount | null {
    const found = this.data.accounts.find((a) => a.id === accountId);
    return found ? toPublicAccount(found) : null;
  }

  listDirectory(excludeAddress: string): { address: string; displayName: string }[] {
    const peers = this.data.accounts
      .filter((a) => a.address !== excludeAddress)
      .slice(-50)
      .reverse()
      .map((a) => ({ address: a.address, displayName: a.displayName }));
    return [{ address: SYSTEM_SENDER_ADDRESS, displayName: SYSTEM_SENDER_NAME }, ...peers];
  }

  async registerAccount(input: {
    username: string;
    displayName: string;
    password: string;
    theme?: ThemePref;
    defaultViewport?: ViewportPref;
  }): Promise<{ account: PublicWipstrAccount; token: string }> {
    const { username, address } = normalizeAndValidateUsername(input.username);
    const password = String(input.password || '');
    if (password.length < 6 || password.length > 128) {
      throw new Error('Şifre 6 ile 128 karakter arasında olmalıdır.');
    }
    if (this.data.accounts.some((a) => a.address === address)) {
      throw new Error(`${address} adresi zaten kayıtlı. Giriş Yap sekmesini kullanın.`);
    }

    const displayName = (String(input.displayName || '').trim() || username).slice(0, 80);
    const { salt, hash } = hashPassword(password);
    const now = Date.now();
    const id = `wacc_${crypto.randomUUID().replace(/-/g, '').slice(0, 20)}`;

    const record: WipstrAccountRecord = {
      id,
      username,
      address,
      displayName,
      passwordSalt: salt,
      passwordHash: hash,
      theme: input.theme === 'dark' ? 'dark' : 'light',
      defaultViewport:
        input.defaultViewport === '390' || input.defaultViewport === '768'
          ? input.defaultViewport
          : '1280',
      bookmarks: [],
      history: [],
      createdAt: now,
      updatedAt: now,
    };

    this.data.accounts.push(record);

    const welcomeMsg: WipstrMailMessage = {
      id: `wmsg_${crypto.randomUUID().replace(/-/g, '').slice(0, 20)}`,
      ownerAddress: address,
      folder: 'inbox',
      fromAddress: SYSTEM_SENDER_ADDRESS,
      fromName: SYSTEM_SENDER_NAME,
      toAddress: address,
      toName: displayName,
      subject: `Wipstr E-posta'ya Hoş Geldiniz, ${displayName}!`,
      body: [
        `Merhaba ${displayName},`,
        '',
        `Yeni Wipstr E-posta hesabınız (${address}) hazır.`,
        '',
        'Bu hesap ile yapabilecekleriniz:',
        '• Pars Tarayıcı kullanan diğer @wipstr.tr kullanıcılarıyla anlık yazışabilirsiniz.',
        '• Gelen/Gönderilen kutunuzdan klasik e-posta gönderip alabilirsiniz.',
        '• Yer imleriniz, ziyaret geçmişiniz ve tema tercihleriniz hesabınızda saklanır.',
        '',
        'İyi gezinmeler,',
        'Wipstr E-posta Ekibi',
      ].join('\n'),
      read: false,
      starred: true,
      createdAt: now,
    };
    this.data.messages.unshift(welcomeMsg);
    await this.persist();

    return {
      account: toPublicAccount(record),
      token: createSessionToken(record.id, record.address),
    };
  }

  loginAccount(input: {
    identifier: string;
    password: string;
  }): { account: PublicWipstrAccount; token: string } {
    const rawId = String(input.identifier || '').trim().toLowerCase();
    const password = String(input.password || '');
    if (!rawId || !password) {
      throw new Error('Wipstr E-posta adresi ve şifre gereklidir.');
    }
    const targetAddress = rawId.includes('@') ? rawId : `${rawId}@${WIPSTR_DOMAIN}`;
    const found = this.data.accounts.find((a) => a.address === targetAddress);
    if (!found || !verifyPassword(password, found.passwordSalt, found.passwordHash)) {
      throw new Error('Wipstr E-posta adresi veya şifre hatalı.');
    }
    return {
      account: toPublicAccount(found),
      token: createSessionToken(found.id, found.address),
    };
  }

  getMessagesForAccount(accountId: string): {
    inbox: WipstrMailMessage[];
    sent: WipstrMailMessage[];
    unreadCount: number;
  } {
    const acc = this.data.accounts.find((a) => a.id === accountId);
    if (!acc) {
      throw new Error('Hesap bulunamadı.');
    }
    const own = this.data.messages
      .filter((m) => m.ownerAddress === acc.address)
      .sort((a, b) => b.createdAt - a.createdAt);
    const inbox = own.filter((m) => m.folder === 'inbox');
    const sent = own.filter((m) => m.folder === 'sent');
    const unreadCount = inbox.filter((m) => !m.read).length;
    return { inbox, sent, unreadCount };
  }

  async sendMessage(
    senderAccountId: string,
    input: { toAddress: string; subject: string; body: string }
  ): Promise<{
    sentCopy: WipstrMailMessage;
    inboxCopy: WipstrMailMessage | null;
    autoReply: WipstrMailMessage | null;
    recipientAddress: string;
  }> {
    const sender = this.data.accounts.find((a) => a.id === senderAccountId);
    if (!sender) {
      throw new Error('Oturum bulunamadı.');
    }
    const targetAddress = normalizeTargetWipstrAddress(input.toAddress);
    const subject = (String(input.subject || '').trim() || 'Wipstr Sohbet').slice(0, 180);
    const body = String(input.body || '').trim().slice(0, 12000);
    if (!body) {
      throw new Error('Mesaj içeriği boş bırakılamaz.');
    }

    const recipient =
      targetAddress === SYSTEM_SENDER_ADDRESS
        ? { address: SYSTEM_SENDER_ADDRESS, displayName: SYSTEM_SENDER_NAME }
        : this.data.accounts.find((a) => a.address === targetAddress);

    if (!recipient) {
      throw new Error(`${targetAddress} adresi kayıtlı bir Wipstr E-posta hesabı değil.`);
    }

    const now = Date.now();
    const sentCopy: WipstrMailMessage = {
      id: `wmsg_${crypto.randomUUID().replace(/-/g, '').slice(0, 20)}`,
      ownerAddress: sender.address,
      folder: 'sent',
      fromAddress: sender.address,
      fromName: sender.displayName,
      toAddress: recipient.address,
      toName: recipient.displayName,
      subject,
      body,
      read: true,
      starred: false,
      createdAt: now,
    };
    this.data.messages.unshift(sentCopy);

    let inboxCopy: WipstrMailMessage | null = null;
    let autoReply: WipstrMailMessage | null = null;

    if (recipient.address !== SYSTEM_SENDER_ADDRESS) {
      inboxCopy = {
        ...sentCopy,
        id: `wmsg_${crypto.randomUUID().replace(/-/g, '').slice(0, 20)}`,
        ownerAddress: recipient.address,
        folder: 'inbox',
        read: false,
      };
      this.data.messages.unshift(inboxCopy);
    } else {
      autoReply = {
        id: `wmsg_${crypto.randomUUID().replace(/-/g, '').slice(0, 20)}`,
        ownerAddress: sender.address,
        folder: 'inbox',
        fromAddress: SYSTEM_SENDER_ADDRESS,
        fromName: SYSTEM_SENDER_NAME,
        toAddress: sender.address,
        toName: sender.displayName,
        subject: `Ynt: ${subject}`.slice(0, 180),
        body: `Merhaba ${sender.displayName},\n\nMesajınız Wipstr E-posta Ekibi tarafından alındı. Teşekkür ederiz!`,
        read: false,
        starred: false,
        createdAt: now + 1,
      };
      this.data.messages.unshift(autoReply);
    }

    await this.persist();
    return {
      sentCopy,
      inboxCopy,
      autoReply,
      recipientAddress: recipient.address,
    };
  }

  async markConversationRead(accountId: string, rawPeerAddress: string): Promise<boolean> {
    const acc = this.data.accounts.find((a) => a.id === accountId);
    if (!acc) throw new Error('Oturum bulunamadı.');
    const peerAddress = normalizeTargetWipstrAddress(rawPeerAddress);
    let changed = false;
    for (const msg of this.data.messages) {
      if (
        msg.ownerAddress === acc.address &&
        msg.folder === 'inbox' &&
        msg.fromAddress === peerAddress &&
        !msg.read
      ) {
        msg.read = true;
        changed = true;
      }
    }
    if (changed) {
      await this.persist();
    }
    return changed;
  }

  async updateMessageState(
    accountId: string,
    messageId: string,
    patch: { read?: boolean; starred?: boolean }
  ): Promise<void> {
    const acc = this.data.accounts.find((a) => a.id === accountId);
    if (!acc) throw new Error('Oturum bulunamadı.');
    const msg = this.data.messages.find((m) => m.id === messageId && m.ownerAddress === acc.address);
    if (!msg) throw new Error('E-posta bulunamadı.');
    if (typeof patch.read === 'boolean') msg.read = patch.read;
    if (typeof patch.starred === 'boolean') msg.starred = patch.starred;
    await this.persist();
  }

  async deleteMessage(accountId: string, messageId: string): Promise<void> {
    const acc = this.data.accounts.find((a) => a.id === accountId);
    if (!acc) throw new Error('Oturum bulunamadı.');
    const before = this.data.messages.length;
    this.data.messages = this.data.messages.filter(
      (m) => !(m.id === messageId && m.ownerAddress === acc.address)
    );
    if (this.data.messages.length !== before) {
      await this.persist();
    }
  }

  async updatePreferences(
    accountId: string,
    prefs: { theme?: ThemePref; defaultViewport?: ViewportPref }
  ): Promise<PublicWipstrAccount> {
    const acc = this.data.accounts.find((a) => a.id === accountId);
    if (!acc) throw new Error('Oturum bulunamadı.');
    if (prefs.theme === 'dark' || prefs.theme === 'light') {
      acc.theme = prefs.theme;
    }
    if (
      prefs.defaultViewport === '1280' ||
      prefs.defaultViewport === '768' ||
      prefs.defaultViewport === '390'
    ) {
      acc.defaultViewport = prefs.defaultViewport;
    }
    acc.updatedAt = Date.now();
    await this.persist();
    return toPublicAccount(acc);
  }

  async toggleBookmark(
    accountId: string,
    action: 'save' | 'remove',
    rawUrl: string,
    rawTitle?: string
  ): Promise<WipstrBookmarkRecord[]> {
    const acc = this.data.accounts.find((a) => a.id === accountId);
    if (!acc) throw new Error('Oturum bulunamadı.');
    const url = sanitizeSafeUrl(rawUrl);
    if (!url) return acc.bookmarks;

    if (action === 'remove') {
      acc.bookmarks = acc.bookmarks.filter((b) => b.url !== url);
    } else {
      const title = (String(rawTitle || '').trim() || url).slice(0, 140);
      const entry: WipstrBookmarkRecord = {
        url,
        title,
        domain: extractDomain(url),
        createdAt: Date.now(),
      };
      acc.bookmarks = [entry, ...acc.bookmarks.filter((b) => b.url !== url)].slice(0, 50);
    }
    acc.updatedAt = Date.now();
    await this.persist();
    return acc.bookmarks;
  }

  async recordHistory(accountId: string, rawUrl: string, rawTitle?: string): Promise<WipstrHistoryRecord[]> {
    const acc = this.data.accounts.find((a) => a.id === accountId);
    if (!acc) throw new Error('Oturum bulunamadı.');
    const url = sanitizeSafeUrl(rawUrl);
    if (!url) return acc.history;
    const title = (String(rawTitle || '').trim() || url).slice(0, 180);
    const id = `wh_${crypto.createHash('sha1').update(url).digest('hex').slice(0, 16)}`;
    const entry: WipstrHistoryRecord = {
      id,
      url,
      title,
      domain: extractDomain(url),
      visitedAt: Date.now(),
    };
    acc.history = [entry, ...acc.history.filter((h) => h.url !== url)].slice(0, 60);
    acc.updatedAt = Date.now();
    await this.persist();
    return acc.history;
  }

  async deleteHistoryItem(accountId: string, historyId: string): Promise<WipstrHistoryRecord[]> {
    const acc = this.data.accounts.find((a) => a.id === accountId);
    if (!acc) throw new Error('Oturum bulunamadı.');
    acc.history = acc.history.filter((h) => h.id !== historyId);
    acc.updatedAt = Date.now();
    await this.persist();
    return acc.history;
  }

  async clearHistory(accountId: string): Promise<WipstrHistoryRecord[]> {
    const acc = this.data.accounts.find((a) => a.id === accountId);
    if (!acc) throw new Error('Oturum bulunamadı.');
    acc.history = [];
    acc.updatedAt = Date.now();
    await this.persist();
    return acc.history;
  }
}

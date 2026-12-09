import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  ArrowUpRight,
  Bookmark,
  CheckCircle2,
  Clock,
  Eye,
  EyeOff,
  Inbox,
  KeyRound,
  Loader2,
  LogIn,
  LogOut,
  Mail,
  MessageSquare,
  PenSquare,
  RefreshCw,
  Reply,
  RotateCw,
  Send,
  Sliders,
  Star,
  Trash2,
  UserPlus,
  X,
} from 'lucide-react';
import type {
  WipstrAccount,
  WipstrBookmark,
  WipstrDirectoryPeer,
  WipstrHistoryEntry,
  WipstrMailItem,
  WipstrMailState,
} from '../wipstrMail.ts';

interface AccountModalProps {
  open: boolean;
  onClose: () => void;
  account: WipstrAccount | null;
  authReady: boolean;
  authError: string | null;
  authSuccess: string | null;
  signingIn: boolean;
  onClearAuthFeedback: () => void;
  onLogin: (identifier: string, password: string) => Promise<void>;
  onRegister: (username: string, displayName: string, password: string) => Promise<void>;
  onLogout: () => Promise<void>;
  mailState: WipstrMailState;
  directory: WipstrDirectoryPeer[];
  onlineAddresses: string[];
  typingPeers: Record<string, boolean>;
  onTypingChange: (toAddress: string, isTyping: boolean) => void;
  onMarkConversationRead: (peerAddress: string) => Promise<void>;
  onRefreshMailbox: () => Promise<void>;
  onSendMail: (toAddress: string, subject: string, body: string) => Promise<void>;
  onToggleMailFlags: (id: string, patch: { read?: boolean; starred?: boolean }) => Promise<void>;
  onDeleteMail: (id: string) => Promise<void>;
  bookmarks: WipstrBookmark[];
  historyItems: WipstrHistoryEntry[];
  darkMode: boolean;
  viewportWidth: 1280 | 768 | 390;
  onSavePreferences: (theme: 'light' | 'dark', viewport: '1280' | '768' | '390') => Promise<void>;
  onOpenUrl: (url: string) => void;
  onRemoveBookmark: (url: string) => void;
  onDeleteHistoryItem: (id: string) => void;
  onClearHistory: () => Promise<void>;
  onClearServerCache: () => Promise<void>;
  cacheNotice: string | null;
}

function formatDateTime(ts: number): string {
  try {
    return new Date(ts).toLocaleString('tr-TR', {
      day: '2-digit',
      month: 'short',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return '';
  }
}

function formatTimeShort(ts: number): string {
  try {
    return new Date(ts).toLocaleTimeString('tr-TR', {
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return '';
  }
}

export const AccountModal: React.FC<AccountModalProps> = ({
  open,
  onClose,
  account,
  authReady,
  authError,
  authSuccess,
  signingIn,
  onClearAuthFeedback,
  onLogin,
  onRegister,
  onLogout,
  mailState,
  directory,
  onlineAddresses,
  typingPeers,
  onTypingChange,
  onMarkConversationRead,
  onRefreshMailbox,
  onSendMail,
  onToggleMailFlags,
  onDeleteMail,
  bookmarks,
  historyItems,
  darkMode,
  viewportWidth,
  onSavePreferences,
  onOpenUrl,
  onRemoveBookmark,
  onDeleteHistoryItem,
  onClearHistory,
  onClearServerCache,
  cacheNotice,
}) => {
  const [authMode, setAuthMode] = useState<'giris' | 'kayit'>('kayit');
  const [usernameInput, setUsernameInput] = useState('');
  const [displayNameInput, setDisplayNameInput] = useState('');
  const [passwordInput, setPasswordInput] = useState('');
  const [showPassword, setShowPassword] = useState(false);

  const [activeTab, setActiveTab] = useState<'yazisma' | 'gelen' | 'olustur' | 'gonderilen' | 'tarayici'>('yazisma');
  const [selectedMail, setSelectedMail] = useState<WipstrMailItem | null>(null);

  const [activePeerAddress, setActivePeerAddress] = useState<string>('ekip@wipstr.tr');
  const [customPeerInput, setCustomPeerInput] = useState<string>('');
  const [chatDraft, setChatDraft] = useState<string>('');
  const [chatError, setChatError] = useState<string | null>(null);
  const [sendingChat, setSendingChat] = useState(false);
  const chatScrollRef = useRef<HTMLDivElement | null>(null);
  const typingTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const [composeTo, setComposeTo] = useState('ekip@wipstr.tr');
  const [composeSubject, setComposeSubject] = useState('');
  const [composeBody, setComposeBody] = useState('');
  const [sendingMail, setSendingMail] = useState(false);
  const [mailError, setMailError] = useState<string | null>(null);
  const [mailSentNotice, setMailSentNotice] = useState<string | null>(null);

  const [syncSubTab, setSyncSubTab] = useState<'gecmis' | 'yerimleri' | 'tercihler'>('gecmis');
  const [savingPrefs, setSavingPrefs] = useState(false);
  const [clearingHistory, setClearingHistory] = useState(false);
  const [refreshingMail, setRefreshingMail] = useState(false);

  const onlineSet = useMemo(() => new Set(onlineAddresses), [onlineAddresses]);

  const conversationContacts = useMemo(() => {
    if (!account) return [];
    const map = new Map<
      string,
      {
        address: string;
        displayName: string;
        unread: number;
        lastAt: number;
        lastPreview: string;
        online: boolean;
      }
    >();

    for (const peer of directory) {
      if (peer.address === account.address) continue;
      map.set(peer.address, {
        address: peer.address,
        displayName: peer.displayName,
        unread: 0,
        lastAt: 0,
        lastPreview: 'Yazışma başlatın',
        online: onlineSet.has(peer.address) || peer.address === 'ekip@wipstr.tr',
      });
    }

    for (const msg of mailState.inbox) {
      if (msg.fromAddress === account.address) continue;
      const prev = map.get(msg.fromAddress) || {
        address: msg.fromAddress,
        displayName: msg.fromName || msg.fromAddress,
        unread: 0,
        lastAt: 0,
        lastPreview: '',
        online: onlineSet.has(msg.fromAddress) || msg.fromAddress === 'ekip@wipstr.tr',
      };
      if (!msg.read) prev.unread += 1;
      if (msg.createdAt >= prev.lastAt) {
        prev.lastAt = msg.createdAt;
        prev.lastPreview = msg.body.replace(/\s+/g, ' ');
      }
      map.set(msg.fromAddress, prev);
    }

    for (const msg of mailState.sent) {
      if (msg.toAddress === account.address) continue;
      const prev = map.get(msg.toAddress) || {
        address: msg.toAddress,
        displayName: msg.toName || msg.toAddress,
        unread: 0,
        lastAt: 0,
        lastPreview: '',
        online: onlineSet.has(msg.toAddress) || msg.toAddress === 'ekip@wipstr.tr',
      };
      if (msg.createdAt >= prev.lastAt) {
        prev.lastAt = msg.createdAt;
        prev.lastPreview = `Siz: ${msg.body.replace(/\s+/g, ' ')}`;
      }
      map.set(msg.toAddress, prev);
    }

    return Array.from(map.values()).sort((a, b) => {
      if (a.unread !== b.unread) return b.unread - a.unread;
      if (a.lastAt !== b.lastAt) return b.lastAt - a.lastAt;
      if (a.online !== b.online) return a.online ? -1 : 1;
      return a.displayName.localeCompare(b.displayName, 'tr');
    });
  }, [account, directory, mailState.inbox, mailState.sent, onlineSet]);

  useEffect(() => {
    if (!account) return;
    if (conversationContacts.length > 0 && !conversationContacts.some((c) => c.address === activePeerAddress)) {
      const nonSystem = conversationContacts.find((c) => c.address !== 'ekip@wipstr.tr');
      setActivePeerAddress((nonSystem ?? conversationContacts[0]).address);
    }
  }, [account, conversationContacts, activePeerAddress]);

  const activeThreadMessages = useMemo(() => {
    if (!account || !activePeerAddress) return [];
    const combined = [
      ...mailState.inbox.filter((m) => m.fromAddress === activePeerAddress),
      ...mailState.sent.filter((m) => m.toAddress === activePeerAddress),
    ];
    return combined.sort((a, b) => a.createdAt - b.createdAt);
  }, [account, activePeerAddress, mailState.inbox, mailState.sent]);

  useEffect(() => {
    if (!open || !account || activeTab !== 'yazisma' || !activePeerAddress) return;
    const hasUnread = mailState.inbox.some(
      (m) => m.fromAddress === activePeerAddress && !m.read
    );
    if (hasUnread) {
      void onMarkConversationRead(activePeerAddress).catch(() => {});
    }
  }, [open, account, activeTab, activePeerAddress, mailState.inbox, onMarkConversationRead]);

  useEffect(() => {
    if (activeTab === 'yazisma' && chatScrollRef.current) {
      chatScrollRef.current.scrollTop = chatScrollRef.current.scrollHeight;
    }
  }, [activeTab, activePeerAddress, activeThreadMessages.length]);

  if (!open) return null;

  const initialLetter = (account?.displayName || account?.username || 'W').charAt(0).toUpperCase();
  const previewHandle = usernameInput.trim().toLowerCase().replace(/@.*$/, '') || 'kullanici';
  const activePeerInfo = conversationContacts.find((c) => c.address === activePeerAddress);
  const isPeerTyping = Boolean(activePeerAddress && typingPeers[activePeerAddress]);

  function switchAuthMode(next: 'giris' | 'kayit') {
    setAuthMode(next);
    onClearAuthFeedback();
  }

  async function handleAuthSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (signingIn) return;
    if (authMode === 'giris') {
      await onLogin(usernameInput, passwordInput);
    } else {
      await onRegister(usernameInput, displayNameInput, passwordInput);
    }
  }

  async function handleOpenMessage(msg: WipstrMailItem) {
    setSelectedMail(msg);
    if (!msg.read && msg.folder === 'inbox') {
      await onToggleMailFlags(msg.id, { read: true });
      setSelectedMail((prev) => (prev && prev.id === msg.id ? { ...prev, read: true } : prev));
    }
  }

  function handleReply(msg: WipstrMailItem) {
    const replyTarget = msg.folder === 'inbox' ? msg.fromAddress : msg.toAddress;
    setActivePeerAddress(replyTarget);
    setSelectedMail(null);
    setActiveTab('yazisma');
  }

  function handleChatDraftChange(val: string) {
    setChatDraft(val);
    if (!activePeerAddress) return;
    onTypingChange(activePeerAddress, val.trim().length > 0);
    if (typingTimerRef.current) clearTimeout(typingTimerRef.current);
    if (val.trim().length > 0) {
      typingTimerRef.current = setTimeout(() => {
        onTypingChange(activePeerAddress, false);
      }, 1800);
    }
  }

  async function handleSendChat(e: React.FormEvent) {
    e.preventDefault();
    const trimmed = chatDraft.trim();
    if (!trimmed || !activePeerAddress || sendingChat) return;
    setSendingChat(true);
    setChatError(null);
    onTypingChange(activePeerAddress, false);
    try {
      await onSendMail(activePeerAddress, 'Pars Tarayıcı Yazışması', trimmed);
      setChatDraft('');
    } catch (err) {
      setChatError(err instanceof Error ? err.message : 'Mesaj gönderilemedi.');
    } finally {
      setSendingChat(false);
    }
  }

  function handleStartCustomChat(e: React.FormEvent) {
    e.preventDefault();
    const clean = customPeerInput.trim().toLowerCase();
    if (!clean) return;
    const normalized = clean.includes('@') ? clean : `${clean}@wipstr.tr`;
    setActivePeerAddress(normalized);
    setCustomPeerInput('');
    setChatError(null);
  }

  async function handleComposeSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (sendingMail) return;
    setSendingMail(true);
    setMailError(null);
    setMailSentNotice(null);
    try {
      await onSendMail(composeTo, composeSubject, composeBody);
      setMailSentNotice(
        `E-posta ${composeTo.includes('@') ? composeTo : `${composeTo}@wipstr.tr`} adresine gönderildi.`
      );
      setComposeSubject('');
      setComposeBody('');
      setActiveTab('gonderilen');
    } catch (err) {
      setMailError(err instanceof Error ? err.message : 'E-posta gönderilemedi.');
    } finally {
      setSendingMail(false);
    }
  }

  const folderItems = activeTab === 'gonderilen' ? mailState.sent : mailState.inbox;
  const activeSelected =
    selectedMail &&
    ([...mailState.inbox, ...mailState.sent].find((m) => m.id === selectedMail.id) ?? null);

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-2 sm:p-6"
      role="dialog"
      aria-modal="true"
      aria-labelledby="wipstr-mail-title"
      onClick={onClose}
    >
      <div
        className="flex max-h-[92vh] w-full max-w-3xl flex-col overflow-hidden rounded-lg border border-slate-200 bg-white text-slate-900 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-100"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between gap-4 border-b border-slate-200 px-4 py-3 sm:px-5 dark:border-slate-800">
          <div className="flex min-w-0 items-center gap-2.5">
            <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md bg-red-700 text-white">
              <Mail className="h-4 w-4" />
            </div>
            <div className="min-w-0">
              <h2
                id="wipstr-mail-title"
                className="truncate font-display text-base font-bold text-slate-900 dark:text-slate-100"
              >
                Wipstr E-posta
              </h2>
              <p className="truncate text-xs text-slate-500 dark:text-slate-400">
                {account
                  ? `${account.address} · Canlı yazışma ve posta hesabı`
                  : 'Kendi @wipstr.tr e-posta adresinizi alın, diğer kullanıcılarla anlık yazışın'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Wipstr E-posta penceresini kapat"
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-md border border-slate-200 text-slate-500 hover:bg-slate-100 hover:text-slate-900 dark:border-slate-700 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-100"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-3 sm:p-5">
          {!authReady ? (
            <div className="flex items-center justify-center py-12 text-xs text-slate-500">
              <Loader2 className="mr-2 h-4 w-4 animate-spin" />
              <span>Wipstr E-posta oturumu kontrol ediliyor…</span>
            </div>
          ) : !account ? (
            <div className="space-y-4">
              <div className="grid grid-cols-2 gap-1 rounded-md bg-slate-100 p-1 dark:bg-slate-800">
                <button
                  type="button"
                  onClick={() => switchAuthMode('kayit')}
                  className={`flex min-h-[38px] items-center justify-center gap-1.5 rounded px-3 py-1.5 text-xs font-medium transition-colors ${
                    authMode === 'kayit'
                      ? 'bg-white text-slate-900 shadow-sm dark:bg-slate-900 dark:text-slate-100'
                      : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100'
                  }`}
                >
                  <UserPlus className="h-3.5 w-3.5" />
                  <span>Wipstr E-posta Al</span>
                </button>
                <button
                  type="button"
                  onClick={() => switchAuthMode('giris')}
                  className={`flex min-h-[38px] items-center justify-center gap-1.5 rounded px-3 py-1.5 text-xs font-medium transition-colors ${
                    authMode === 'giris'
                      ? 'bg-white text-slate-900 shadow-sm dark:bg-slate-900 dark:text-slate-100'
                      : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100'
                  }`}
                >
                  <LogIn className="h-3.5 w-3.5" />
                  <span>Giriş Yap</span>
                </button>
              </div>

              <form
                onSubmit={(e) => void handleAuthSubmit(e)}
                className="space-y-3 rounded-md border border-slate-200 bg-slate-50 p-4 dark:border-slate-800 dark:bg-slate-950/60"
              >
                {authMode === 'kayit' && (
                  <div className="space-y-1">
                    <label
                      htmlFor="wipstr-mail-fullname"
                      className="block text-xs font-medium text-slate-700 dark:text-slate-300"
                    >
                      Ad Soyad
                    </label>
                    <input
                      id="wipstr-mail-fullname"
                      type="text"
                      maxLength={80}
                      value={displayNameInput}
                      onChange={(e) => setDisplayNameInput(e.target.value)}
                      placeholder="Örn. Deniz Kaya"
                      className="min-h-[42px] w-full rounded-md border border-slate-300 bg-white px-3 text-sm text-slate-900 focus:border-red-700 focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                    />
                  </div>
                )}

                <div className="space-y-1">
                  <label
                    htmlFor="wipstr-mail-username"
                    className="block text-xs font-medium text-slate-700 dark:text-slate-300"
                  >
                    {authMode === 'kayit' ? 'Wipstr E-posta Kullanıcı Adı' : 'Wipstr E-posta Adresi'}
                  </label>
                  <div className="flex min-h-[42px] items-stretch overflow-hidden rounded-md border border-slate-300 bg-white focus-within:border-red-700 dark:border-slate-700 dark:bg-slate-900">
                    <input
                      id="wipstr-mail-username"
                      type="text"
                      required
                      autoComplete="username"
                      maxLength={64}
                      value={usernameInput}
                      onChange={(e) => setUsernameInput(e.target.value)}
                      placeholder={authMode === 'kayit' ? 'kullaniciadi' : 'kullanici@wipstr.tr'}
                      className="min-w-0 flex-1 bg-transparent px-3 text-sm text-slate-900 focus:outline-none dark:text-slate-100"
                    />
                    <span className="flex shrink-0 items-center border-l border-slate-200 bg-slate-100 px-3 font-mono text-xs font-medium text-slate-600 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300">
                      @wipstr.tr
                    </span>
                  </div>
                  {authMode === 'kayit' && (
                    <div className="font-mono text-[11px] text-slate-500 dark:text-slate-400">
                      Adresiniz:{' '}
                      <span className="font-semibold text-slate-800 dark:text-slate-200">
                        {previewHandle}@wipstr.tr
                      </span>
                    </div>
                  )}
                </div>

                <div className="space-y-1">
                  <label
                    htmlFor="wipstr-mail-password"
                    className="block text-xs font-medium text-slate-700 dark:text-slate-300"
                  >
                    Şifre
                  </label>
                  <div className="relative">
                    <KeyRound className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                    <input
                      id="wipstr-mail-password"
                      type={showPassword ? 'text' : 'password'}
                      required
                      minLength={6}
                      maxLength={128}
                      autoComplete={authMode === 'kayit' ? 'new-password' : 'current-password'}
                      value={passwordInput}
                      onChange={(e) => setPasswordInput(e.target.value)}
                      placeholder={authMode === 'kayit' ? 'En az 6 karakter' : 'Şifreniz'}
                      className="min-h-[42px] w-full rounded-md border border-slate-300 bg-white pl-9 pr-10 text-sm text-slate-900 focus:border-red-700 focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword((prev) => !prev)}
                      aria-label={showPassword ? 'Şifreyi gizle' : 'Şifreyi göster'}
                      className="absolute right-2 top-1/2 -translate-y-1/2 p-1.5 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
                    >
                      {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                    </button>
                  </div>
                </div>

                {authError && (
                  <div className="rounded border border-red-200 bg-red-50 p-2.5 text-xs leading-relaxed text-red-800 dark:border-red-900 dark:bg-red-950/40 dark:text-red-300">
                    {authError}
                  </div>
                )}

                {authSuccess && (
                  <div className="flex items-start gap-2 rounded border border-emerald-200 bg-emerald-50 p-2.5 text-xs text-emerald-800 dark:border-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-300">
                    <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
                    <span>{authSuccess}</span>
                  </div>
                )}

                <button
                  type="submit"
                  disabled={signingIn}
                  className="flex min-h-[44px] w-full items-center justify-center gap-2 rounded-md bg-red-700 px-4 py-2 text-sm font-semibold text-white transition-colors hover:bg-red-800 disabled:opacity-60"
                >
                  {signingIn ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : authMode === 'kayit' ? (
                    <UserPlus className="h-4 w-4" />
                  ) : (
                    <LogIn className="h-4 w-4" />
                  )}
                  <span>
                    {signingIn
                      ? 'İşlem yapılıyor…'
                      : authMode === 'kayit'
                      ? 'Wipstr E-posta Hesabımı Aç'
                      : 'Wipstr E-posta ile Giriş Yap'}
                  </span>
                </button>
              </form>

              <div className="flex items-center justify-between gap-3 rounded-md border border-slate-200 p-3.5 text-xs dark:border-slate-800">
                <div>
                  <div className="font-semibold text-slate-900 dark:text-slate-100">
                    Sunucu Ağ Önbelleği
                  </div>
                  <div className="text-slate-500 dark:text-slate-400">
                    Önbelleğe alınmış HTML/CSS yanıtlarını sıfırlayın
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => void onClearServerCache()}
                  className="inline-flex min-h-[40px] shrink-0 items-center gap-1.5 whitespace-nowrap rounded-md border border-slate-300 bg-white px-3 py-1.5 font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
                >
                  <RotateCw className="h-3.5 w-3.5" />
                  <span>{cacheNotice || 'Önbelleği Sıfırla'}</span>
                </button>
              </div>
            </div>
          ) : (
            <div className="space-y-3.5">
              {/* Profile Bar */}
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-md border border-slate-200 bg-slate-50 p-3 dark:border-slate-800 dark:bg-slate-950/60">
                <div className="flex min-w-0 items-center gap-3">
                  <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-md bg-red-700 font-display text-sm font-bold text-white">
                    {initialLetter}
                  </div>
                  <div className="min-w-0">
                    <div className="truncate font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
                      {account.displayName}
                    </div>
                    <div className="truncate font-mono text-xs text-slate-500 dark:text-slate-400">
                      {account.address}
                    </div>
                  </div>
                </div>

                <div className="flex shrink-0 items-center gap-2">
                  <button
                    type="button"
                    disabled={refreshingMail}
                    onClick={async () => {
                      setRefreshingMail(true);
                      try {
                        await onRefreshMailbox();
                      } finally {
                        setRefreshingMail(false);
                      }
                    }}
                    aria-label="Posta kutusunu yenile"
                    className="inline-flex min-h-[36px] items-center gap-1.5 rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
                  >
                    <RefreshCw className={`h-3.5 w-3.5 ${refreshingMail ? 'animate-spin' : ''}`} />
                    <span className="hidden sm:inline">Yenile</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => void onLogout()}
                    className="inline-flex min-h-[36px] items-center gap-1.5 whitespace-nowrap rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
                  >
                    <LogOut className="h-3.5 w-3.5" />
                    <span>Çıkış Yap</span>
                  </button>
                </div>
              </div>

              {/* Navigation Tabs */}
              <div className="no-scrollbar flex items-center gap-1 overflow-x-auto rounded-md bg-slate-100 p-1 dark:bg-slate-800">
                {(
                  [
                    {
                      id: 'yazisma',
                      label:
                        mailState.unreadCount > 0
                          ? `Yazışma (${mailState.unreadCount})`
                          : 'Yazışma',
                      icon: MessageSquare,
                    },
                    { id: 'gelen', label: `Gelen (${mailState.inbox.length})`, icon: Inbox },
                    { id: 'olustur', label: 'Yeni E-posta', icon: PenSquare },
                    { id: 'gonderilen', label: `Gönderilen (${mailState.sent.length})`, icon: Send },
                    { id: 'tarayici', label: 'Tarayıcı', icon: Sliders },
                  ] as const
                ).map((tab) => {
                  const Icon = tab.icon;
                  const active = activeTab === tab.id;
                  return (
                    <button
                      key={tab.id}
                      type="button"
                      onClick={() => {
                        setActiveTab(tab.id);
                        setSelectedMail(null);
                        setMailError(null);
                      }}
                      className={`flex flex-1 items-center justify-center gap-1.5 whitespace-nowrap rounded px-2.5 py-2 text-xs font-medium transition-colors ${
                        active
                          ? 'bg-white text-slate-900 shadow-sm dark:bg-slate-900 dark:text-slate-100'
                          : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100'
                      }`}
                    >
                      <Icon className="h-3.5 w-3.5 shrink-0" />
                      <span>{tab.label}</span>
                    </button>
                  );
                })}
              </div>

              {/* Real-Time Peer Chat View */}
              {activeTab === 'yazisma' && (
                <div className="grid gap-3 sm:grid-cols-12">
                  {/* Left: Peer List & Direct Address Picker */}
                  <div className="flex flex-col rounded-md border border-slate-200 sm:col-span-5 dark:border-slate-800">
                    <form
                      onSubmit={handleStartCustomChat}
                      className="flex items-center gap-1.5 border-b border-slate-200 p-2 dark:border-slate-800"
                    >
                      <input
                        type="text"
                        value={customPeerInput}
                        onChange={(e) => setCustomPeerInput(e.target.value)}
                        placeholder="kullanici@wipstr.tr yazın"
                        className="min-h-[34px] min-w-0 flex-1 rounded border border-slate-300 bg-white px-2.5 font-mono text-xs text-slate-900 focus:border-red-700 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                      />
                      <button
                        type="submit"
                        className="shrink-0 rounded bg-slate-900 px-2.5 py-1.5 text-xs font-medium text-white hover:bg-slate-800 dark:bg-slate-100 dark:text-slate-900"
                      >
                        Aç
                      </button>
                    </form>

                    <div className="max-h-44 divide-y divide-slate-100 overflow-y-auto sm:max-h-[320px] dark:divide-slate-800">
                      {conversationContacts.length === 0 ? (
                        <div className="p-4 text-center text-xs text-slate-500">
                          Başka Wipstr E-posta hesabı bulunduğunda burada görünecektir.
                        </div>
                      ) : (
                        conversationContacts.map((peer) => {
                          const isSelected = peer.address === activePeerAddress;
                          return (
                            <button
                              key={peer.address}
                              type="button"
                              onClick={() => {
                                setActivePeerAddress(peer.address);
                                setChatError(null);
                              }}
                              className={`flex w-full items-start justify-between gap-2 p-2.5 text-left text-xs transition-colors ${
                                isSelected
                                  ? 'bg-red-50/70 dark:bg-red-950/30'
                                  : 'hover:bg-slate-50 dark:hover:bg-slate-800/40'
                              }`}
                            >
                              <div className="min-w-0 flex-1">
                                <div className="flex items-center gap-1.5">
                                  <span
                                    aria-hidden="true"
                                    className={`h-2 w-2 shrink-0 rounded-full ${
                                      peer.online ? 'bg-emerald-500' : 'bg-slate-300 dark:bg-slate-600'
                                    }`}
                                  />
                                  <span className="truncate font-semibold text-slate-900 dark:text-slate-100">
                                    {peer.displayName}
                                  </span>
                                </div>
                                <div className="mt-0.5 truncate font-mono text-[11px] text-slate-500 dark:text-slate-400">
                                  {peer.address}
                                </div>
                                <div className="mt-0.5 truncate text-[11px] text-slate-500 dark:text-slate-400">
                                  {typingPeers[peer.address] ? (
                                    <span className="font-medium text-emerald-700 dark:text-emerald-400">
                                      yazıyor…
                                    </span>
                                  ) : (
                                    peer.lastPreview
                                  )}
                                </div>
                              </div>
                              {peer.unread > 0 && (
                                <span className="shrink-0 font-mono text-[11px] font-bold tabular-nums text-red-700 dark:text-red-400">
                                  {peer.unread}
                                </span>
                              )}
                            </button>
                          );
                        })
                      )}
                    </div>
                  </div>

                  {/* Right: Active Conversation Thread */}
                  <div className="flex h-[340px] flex-col overflow-hidden rounded-md border border-slate-200 sm:col-span-7 sm:h-[372px] dark:border-slate-800">
                    {/* Thread Header */}
                    <div className="flex items-center justify-between gap-2 border-b border-slate-200 bg-slate-50 px-3 py-2.5 text-xs dark:border-slate-800 dark:bg-slate-950/60">
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5">
                          <span
                            className={`h-2 w-2 shrink-0 rounded-full ${
                              activePeerInfo?.online || onlineSet.has(activePeerAddress)
                                ? 'bg-emerald-500'
                                : 'bg-slate-300 dark:bg-slate-600'
                            }`}
                          />
                          <span className="truncate font-display font-semibold text-slate-900 dark:text-slate-100">
                            {activePeerInfo?.displayName || activePeerAddress}
                          </span>
                        </div>
                        <div className="truncate font-mono text-[11px] text-slate-500 dark:text-slate-400">
                          {isPeerTyping
                            ? 'Şu anda yazıyor…'
                            : activePeerInfo?.online || onlineSet.has(activePeerAddress)
                            ? `${activePeerAddress} · Çevrimiçi`
                            : activePeerAddress}
                        </div>
                      </div>
                    </div>

                    {/* Messages */}
                    <div
                      ref={chatScrollRef}
                      className="flex-1 space-y-2.5 overflow-y-auto bg-white p-3 dark:bg-slate-900"
                    >
                      {activeThreadMessages.length === 0 ? (
                        <div className="flex h-full flex-col items-center justify-center px-4 text-center text-xs text-slate-500">
                          <MessageSquare className="mb-2 h-6 w-6 opacity-40" />
                          <p>
                            <strong className="font-mono">{activePeerAddress}</strong> ile henüz bir yazışma yok. İlk Wipstr E-posta mesajınızı aşağıdan gönderin.
                          </p>
                        </div>
                      ) : (
                        activeThreadMessages.map((msg) => {
                          const isMine = msg.folder === 'sent';
                          return (
                            <div
                              key={msg.id}
                              className={`flex flex-col ${isMine ? 'items-end' : 'items-start'}`}
                            >
                              <div
                                className={`max-w-[85%] rounded-lg px-3 py-2 text-xs leading-relaxed ${
                                  isMine
                                    ? 'bg-red-700 text-white'
                                    : 'border border-slate-200 bg-slate-50 text-slate-900 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100'
                                }`}
                              >
                                {msg.subject && msg.subject !== 'Pars Tarayıcı Yazışması' && msg.subject !== 'Wipstr Sohbet' && (
                                  <div
                                    className={`mb-1 border-b pb-1 text-[11px] font-semibold ${
                                      isMine
                                        ? 'border-red-600 text-red-100'
                                        : 'border-slate-200 text-slate-600 dark:border-slate-700 dark:text-slate-300'
                                    }`}
                                  >
                                    {msg.subject}
                                  </div>
                                )}
                                <div className="whitespace-pre-wrap break-words">{msg.body}</div>
                              </div>
                              <span className="mt-0.5 font-mono text-[10px] tabular-nums text-slate-400">
                                {formatTimeShort(msg.createdAt)}
                              </span>
                            </div>
                          );
                        })
                      )}
                    </div>

                    {/* Error banner */}
                    {chatError && (
                      <div className="border-t border-red-200 bg-red-50 px-3 py-1.5 text-[11px] text-red-800 dark:border-red-900 dark:bg-red-950/40 dark:text-red-300">
                        {chatError}
                      </div>
                    )}

                    {/* Quick Send Input */}
                    <form
                      onSubmit={(e) => void handleSendChat(e)}
                      className="flex items-center gap-2 border-t border-slate-200 bg-slate-50 p-2 dark:border-slate-800 dark:bg-slate-950/60"
                    >
                      <input
                        type="text"
                        maxLength={4000}
                        value={chatDraft}
                        onChange={(e) => handleChatDraftChange(e.target.value)}
                        placeholder={`${activePeerAddress} adresine mesaj yazın…`}
                        className="min-h-[38px] min-w-0 flex-1 rounded-md border border-slate-300 bg-white px-3 text-xs text-slate-900 focus:border-red-700 focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                      />
                      <button
                        type="submit"
                        disabled={sendingChat || !chatDraft.trim()}
                        className="inline-flex min-h-[38px] shrink-0 items-center gap-1.5 rounded-md bg-red-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-red-800 disabled:opacity-50"
                      >
                        {sendingChat ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        ) : (
                          <Send className="h-3.5 w-3.5" />
                        )}
                        <span>Gönder</span>
                      </button>
                    </form>
                  </div>
                </div>
              )}

              {/* Inbox / Sent View */}
              {(activeTab === 'gelen' || activeTab === 'gonderilen') && (
                <div>
                  {mailSentNotice && activeTab === 'gonderilen' && (
                    <div className="mb-3 flex items-center gap-2 rounded border border-emerald-200 bg-emerald-50 p-2.5 text-xs text-emerald-800 dark:border-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-300">
                      <CheckCircle2 className="h-4 w-4 shrink-0" />
                      <span>{mailSentNotice}</span>
                    </div>
                  )}

                  {activeSelected ? (
                    <div className="space-y-3 rounded-md border border-slate-200 p-4 dark:border-slate-800">
                      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3 dark:border-slate-800">
                        <button
                          type="button"
                          onClick={() => setSelectedMail(null)}
                          className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100"
                        >
                          <ArrowLeft className="h-3.5 w-3.5" />
                          <span>Listeye Dön</span>
                        </button>
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => handleReply(activeSelected)}
                            className="inline-flex items-center gap-1 rounded border border-slate-200 px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
                          >
                            <Reply className="h-3.5 w-3.5" />
                            <span>Yazışmada Aç</span>
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              void onToggleMailFlags(activeSelected.id, {
                                starred: !activeSelected.starred,
                              })
                            }
                            aria-label="Yıldızla"
                            className={`flex h-7 w-7 items-center justify-center rounded border border-slate-200 dark:border-slate-700 ${
                              activeSelected.starred
                                ? 'text-amber-500'
                                : 'text-slate-400 hover:text-slate-700'
                            }`}
                          >
                            <Star
                              className="h-3.5 w-3.5"
                              fill={activeSelected.starred ? 'currentColor' : 'none'}
                            />
                          </button>
                          <button
                            type="button"
                            onClick={async () => {
                              await onDeleteMail(activeSelected.id);
                              setSelectedMail(null);
                            }}
                            aria-label="E-postayı sil"
                            className="flex h-7 w-7 items-center justify-center rounded border border-slate-200 text-slate-400 hover:text-red-700 dark:border-slate-700 dark:hover:text-red-400"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </div>

                      <div>
                        <h3 className="font-display text-sm font-bold text-slate-900 dark:text-slate-100">
                          {activeSelected.subject}
                        </h3>
                        <div className="mt-1 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500 dark:text-slate-400">
                          <span>
                            <strong className="text-slate-700 dark:text-slate-200">
                              {activeSelected.fromName}
                            </strong>{' '}
                            <span className="font-mono text-[11px]">&lt;{activeSelected.fromAddress}&gt;</span>
                            {' → '}
                            <span className="font-mono text-[11px]">{activeSelected.toAddress}</span>
                          </span>
                          <span className="font-mono text-[11px] tabular-nums">
                            {formatDateTime(activeSelected.createdAt)}
                          </span>
                        </div>
                      </div>

                      <div className="whitespace-pre-wrap break-words rounded-md bg-slate-50 p-3.5 text-xs leading-relaxed text-slate-800 dark:bg-slate-950/60 dark:text-slate-200">
                        {activeSelected.body}
                      </div>
                    </div>
                  ) : folderItems.length === 0 ? (
                    <div className="rounded-md border border-dashed border-slate-200 p-8 text-center text-xs text-slate-500 dark:border-slate-800">
                      {activeTab === 'gelen'
                        ? 'Gelen kutunuz boş.'
                        : 'Henüz gönderilmiş e-postanız bulunmuyor.'}
                    </div>
                  ) : (
                    <div className="max-h-80 divide-y divide-slate-100 overflow-y-auto rounded-md border border-slate-200 dark:divide-slate-800 dark:border-slate-800">
                      {folderItems.map((msg) => (
                        <div
                          key={msg.id}
                          className={`flex items-start justify-between gap-2 p-3 text-xs transition-colors hover:bg-slate-50 dark:hover:bg-slate-800/40 ${
                            !msg.read && msg.folder === 'inbox'
                              ? 'bg-red-50/40 dark:bg-red-950/20'
                              : ''
                          }`}
                        >
                          <button
                            type="button"
                            onClick={() => void handleOpenMessage(msg)}
                            className="min-w-0 flex-1 text-left"
                          >
                            <div className="flex items-center justify-between gap-2">
                              <span
                                className={`truncate ${
                                  !msg.read && msg.folder === 'inbox'
                                    ? 'font-bold text-slate-900 dark:text-slate-100'
                                    : 'font-medium text-slate-800 dark:text-slate-200'
                                }`}
                              >
                                {msg.folder === 'inbox'
                                  ? `${msg.fromName} (${msg.fromAddress})`
                                  : `Alıcı: ${msg.toAddress}`}
                              </span>
                              <span className="shrink-0 font-mono text-[11px] tabular-nums text-slate-400">
                                {formatDateTime(msg.createdAt)}
                              </span>
                            </div>
                            <div
                              className={`mt-0.5 truncate ${
                                !msg.read && msg.folder === 'inbox'
                                  ? 'font-semibold text-red-700 dark:text-red-400'
                                  : 'text-slate-700 dark:text-slate-300'
                              }`}
                            >
                              {msg.subject}
                            </div>
                            <div className="mt-0.5 truncate text-[11px] text-slate-500 dark:text-slate-400">
                              {msg.body.replace(/\s+/g, ' ')}
                            </div>
                          </button>

                          <div className="flex shrink-0 items-center gap-1 pt-0.5">
                            <button
                              type="button"
                              onClick={() => void onToggleMailFlags(msg.id, { starred: !msg.starred })}
                              aria-label="Yıldızla"
                              className={`flex h-7 w-7 items-center justify-center rounded border border-slate-200 dark:border-slate-700 ${
                                msg.starred ? 'text-amber-500' : 'text-slate-400'
                              }`}
                            >
                              <Star className="h-3.5 w-3.5" fill={msg.starred ? 'currentColor' : 'none'} />
                            </button>
                            <button
                              type="button"
                              onClick={() => void onDeleteMail(msg.id)}
                              aria-label="Sil"
                              className="flex h-7 w-7 items-center justify-center rounded border border-slate-200 text-slate-400 hover:text-red-700 dark:border-slate-700 dark:hover:text-red-400"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}

              {/* Compose View */}
              {activeTab === 'olustur' && (
                <form onSubmit={(e) => void handleComposeSubmit(e)} className="space-y-3 text-xs">
                  <div className="space-y-1">
                    <label
                      htmlFor="wipstr-compose-to"
                      className="block font-medium text-slate-700 dark:text-slate-300"
                    >
                      Alıcı (@wipstr.tr)
                    </label>
                    <input
                      id="wipstr-compose-to"
                      type="text"
                      required
                      value={composeTo}
                      onChange={(e) => setComposeTo(e.target.value)}
                      placeholder="alici@wipstr.tr"
                      className="min-h-[40px] w-full rounded-md border border-slate-300 bg-white px-3 font-mono text-xs text-slate-900 focus:border-red-700 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                    />
                    {directory.length > 0 && (
                      <div className="flex flex-wrap items-center gap-1.5 pt-1 text-[11px] text-slate-500">
                        <span>Pars kullanıcıları:</span>
                        {directory.slice(0, 6).map((peer) => (
                          <button
                            key={peer.address}
                            type="button"
                            onClick={() => setComposeTo(peer.address)}
                            className="rounded border border-slate-200 bg-slate-50 px-2 py-0.5 font-mono text-[11px] text-slate-700 hover:border-red-700 hover:text-red-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300"
                          >
                            {peer.address}
                          </button>
                        ))}
                      </div>
                    )}
                  </div>

                  <div className="space-y-1">
                    <label
                      htmlFor="wipstr-compose-subject"
                      className="block font-medium text-slate-700 dark:text-slate-300"
                    >
                      Konu
                    </label>
                    <input
                      id="wipstr-compose-subject"
                      type="text"
                      required
                      maxLength={180}
                      value={composeSubject}
                      onChange={(e) => setComposeSubject(e.target.value)}
                      placeholder="E-posta konusu"
                      className="min-h-[40px] w-full rounded-md border border-slate-300 bg-white px-3 text-xs text-slate-900 focus:border-red-700 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                    />
                  </div>

                  <div className="space-y-1">
                    <label
                      htmlFor="wipstr-compose-body"
                      className="block font-medium text-slate-700 dark:text-slate-300"
                    >
                      Mesaj
                    </label>
                    <textarea
                      id="wipstr-compose-body"
                      required
                      rows={5}
                      maxLength={12000}
                      value={composeBody}
                      onChange={(e) => setComposeBody(e.target.value)}
                      placeholder="Mesajınızı buraya yazın…"
                      className="w-full rounded-md border border-slate-300 bg-white p-3 text-xs leading-relaxed text-slate-900 focus:border-red-700 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                    />
                  </div>

                  {mailError && (
                    <div className="rounded border border-red-200 bg-red-50 p-2.5 text-xs text-red-800 dark:border-red-900 dark:bg-red-950/40 dark:text-red-300">
                      {mailError}
                    </div>
                  )}

                  <div className="flex justify-end">
                    <button
                      type="submit"
                      disabled={sendingMail}
                      className="inline-flex min-h-[42px] items-center gap-2 rounded-md bg-red-700 px-4 py-2 text-xs font-semibold text-white hover:bg-red-800 disabled:opacity-60"
                    >
                      {sendingMail ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Send className="h-3.5 w-3.5" />}
                      <span>{sendingMail ? 'Gönderiliyor…' : 'Wipstr E-posta Gönder'}</span>
                    </button>
                  </div>
                </form>
              )}

              {/* Browser Sync View */}
              {activeTab === 'tarayici' && (
                <div className="space-y-3 text-xs">
                  <div className="flex items-center gap-3 border-b border-slate-200 pb-2 dark:border-slate-800">
                    {(
                      [
                        { id: 'gecmis', label: `Geçmiş (${historyItems.length})`, icon: Clock },
                        { id: 'yerimleri', label: `Yer İmleri (${bookmarks.length})`, icon: Bookmark },
                        { id: 'tercihler', label: 'Tercihler & Önbellek', icon: Sliders },
                      ] as const
                    ).map((sub) => {
                      const SubIcon = sub.icon;
                      const active = syncSubTab === sub.id;
                      return (
                        <button
                          key={sub.id}
                          type="button"
                          onClick={() => setSyncSubTab(sub.id)}
                          className={`inline-flex items-center gap-1.5 border-b-2 pb-1.5 font-medium transition-colors ${
                            active
                              ? 'border-red-700 text-red-700 dark:border-red-500 dark:text-red-400'
                              : 'border-transparent text-slate-500 hover:text-slate-900 dark:hover:text-slate-100'
                          }`}
                        >
                          <SubIcon className="h-3.5 w-3.5" />
                          <span>{sub.label}</span>
                        </button>
                      );
                    })}
                  </div>

                  {syncSubTab === 'gecmis' && (
                    <div className="space-y-2">
                      <div className="flex items-center justify-between text-slate-500">
                        <span>Ziyaret ettiğiniz sayfalar Wipstr E-posta hesabınızda saklanır.</span>
                        {historyItems.length > 0 && (
                          <button
                            type="button"
                            disabled={clearingHistory}
                            onClick={async () => {
                              setClearingHistory(true);
                              try {
                                await onClearHistory();
                              } finally {
                                setClearingHistory(false);
                              }
                            }}
                            className="inline-flex items-center gap-1 font-medium text-red-700 hover:underline disabled:opacity-50 dark:text-red-400"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                            <span>{clearingHistory ? 'Temizleniyor…' : 'Geçmişi Temizle'}</span>
                          </button>
                        )}
                      </div>
                      {historyItems.length === 0 ? (
                        <div className="rounded-md border border-dashed border-slate-200 p-6 text-center text-slate-500 dark:border-slate-800">
                          Henüz kayıtlı tarama geçmişiniz yok.
                        </div>
                      ) : (
                        <div className="max-h-64 divide-y divide-slate-100 overflow-y-auto rounded-md border border-slate-200 dark:divide-slate-800 dark:border-slate-800">
                          {historyItems.map((item) => (
                            <div
                              key={item.id}
                              className="flex items-center justify-between gap-2 p-2.5 hover:bg-slate-50 dark:hover:bg-slate-800/40"
                            >
                              <button
                                type="button"
                                onClick={() => {
                                  onOpenUrl(item.url);
                                  onClose();
                                }}
                                className="min-w-0 flex-1 text-left"
                              >
                                <div className="truncate font-medium text-slate-900 hover:text-red-700 dark:text-slate-100 dark:hover:text-red-400">
                                  {item.title}
                                </div>
                                <div className="mt-0.5 flex items-center gap-2 font-mono text-[11px] tabular-nums text-slate-500">
                                  <span className="truncate">{item.domain}</span>
                                  <span>·</span>
                                  <span className="shrink-0">{formatDateTime(item.visitedAt)}</span>
                                </div>
                              </button>
                              <div className="flex shrink-0 items-center gap-1">
                                <button
                                  type="button"
                                  onClick={() => {
                                    onOpenUrl(item.url);
                                    onClose();
                                  }}
                                  aria-label="Aç"
                                  className="flex h-7 w-7 items-center justify-center rounded border border-slate-200 text-slate-600 dark:border-slate-700 dark:text-slate-300"
                                >
                                  <ArrowUpRight className="h-3.5 w-3.5" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => onDeleteHistoryItem(item.id)}
                                  aria-label="Sil"
                                  className="flex h-7 w-7 items-center justify-center rounded border border-slate-200 text-slate-400 hover:text-red-700 dark:border-slate-700 dark:hover:text-red-400"
                                >
                                  <Trash2 className="h-3.5 w-3.5" />
                                </button>
                              </div>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  )}

                  {syncSubTab === 'yerimleri' && (
                    <div>
                      {bookmarks.length === 0 ? (
                        <div className="rounded-md border border-dashed border-slate-200 p-6 text-center text-slate-500 dark:border-slate-800">
                          Kayıtlı yer iminiz henüz yok.
                        </div>
                      ) : (
                        <div className="max-h-64 divide-y divide-slate-100 overflow-y-auto rounded-md border border-slate-200 dark:divide-slate-800 dark:border-slate-800">
                          {bookmarks.map((bm) => (
                            <div
                              key={bm.url}
                              className="flex items-center justify-between gap-2 p-2.5 hover:bg-slate-50 dark:hover:bg-slate-800/40"
                            >
                              <button
                                type="button"
                                onClick={() => {
                                  onOpenUrl(bm.url);
                                  onClose();
                                }}
                                className="min-w-0 flex-1 text-left"
                              >
                                <div className="truncate font-medium text-slate-900 hover:text-red-700 dark:text-slate-100 dark:hover:text-red-400">
                                  {bm.title}
                                </div>
                                <div className="mt-0.5 truncate font-mono text-[11px] text-slate-500">
                                  {bm.url}
                                </div>
                              </button>
                              <button
                                type="button"
                                onClick={() => onRemoveBookmark(bm.url)}
                                aria-label="Yer iminden kaldır"
                                className="flex h-7 w-7 shrink-0 items-center justify-center rounded border border-slate-200 text-slate-400 hover:text-red-700 dark:border-slate-700 dark:hover:text-red-400"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </button>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  )}

                  {syncSubTab === 'tercihler' && (
                    <div className="space-y-3">
                      <div className="flex flex-wrap items-center justify-between gap-3 rounded-md border border-slate-200 p-3.5 dark:border-slate-800">
                        <div>
                          <div className="font-semibold text-slate-900 dark:text-slate-100">
                            Tema ve Görünüm Genişliği
                          </div>
                          <div className="mt-0.5 text-slate-500 dark:text-slate-400">
                            Mevcut ayar: {darkMode ? 'Koyu Tema' : 'Açık Tema'} · {viewportWidth}px
                          </div>
                        </div>
                        <button
                          type="button"
                          disabled={savingPrefs}
                          onClick={async () => {
                            setSavingPrefs(true);
                            try {
                              await onSavePreferences(
                                darkMode ? 'dark' : 'light',
                                String(viewportWidth) as '1280' | '768' | '390'
                              );
                            } finally {
                              setSavingPrefs(false);
                            }
                          }}
                          className="inline-flex min-h-[40px] shrink-0 items-center gap-1.5 whitespace-nowrap rounded-md bg-slate-900 px-3 py-1.5 font-medium text-white hover:bg-slate-800 disabled:opacity-60 dark:bg-slate-100 dark:text-slate-900"
                        >
                          {savingPrefs && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                          <span>Hesaba Kaydet</span>
                        </button>
                      </div>

                      <div className="flex flex-wrap items-center justify-between gap-3 rounded-md border border-slate-200 p-3.5 dark:border-slate-800">
                        <div>
                          <div className="font-semibold text-slate-900 dark:text-slate-100">
                            Sunucu Ağ Önbelleği
                          </div>
                          <div className="mt-0.5 text-slate-500 dark:text-slate-400">
                            Wipstr sunucusundaki geçici sayfa önbelleğini sıfırlayın
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() => void onClearServerCache()}
                          className="inline-flex min-h-[40px] shrink-0 items-center gap-1.5 whitespace-nowrap rounded-md border border-slate-300 bg-white px-3 py-1.5 font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
                        >
                          <RotateCw className="h-3.5 w-3.5" />
                          <span>{cacheNotice || 'Önbelleği Sıfırla'}</span>
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

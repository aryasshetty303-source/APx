import { FormEvent, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  Ban,
  Check,
  Copy,
  Download,
  Eye,
  EyeOff,
  Gift,
  KeyRound,
  Lock,
  LogOut,
  MessageSquare,
  Pencil,
  Play,
  Plus,
  RotateCcw,
  Search,
  Smartphone,
  Trash2,
  UserCheck,
  Wallet,
  X,
} from 'lucide-react';
import {
  HOST_PHONE,
  MAX_CONFIGURABLE_LIMIT,
  MAX_DEPOSIT,
  MAX_WITHDRAWAL,
  MIN_DEPOSIT,
  MIN_WITHDRAWAL,
  MINES_MAX_BET,
  MINES_MIN_BET,
  REFERRAL_BONUS_AMOUNT,
  formatRupees,
  resolveMinesLimits,
  resolvePaymentLimits,
} from '../../shared/types.ts';
import type {
  ChatMessage,
  DepositRequest,
  GameSettings,
  HostSnapshot,
  ManualStandingEntry,
  PlayerRecord,
  ReferralRecord,
  ScoreFeedItem,
  WithdrawalRequest,
} from '../../shared/types.ts';
import { ChatThread } from '../components/ChatThread.tsx';
import { PWAInstallButton } from '../components/PWAInstallButton.tsx';
import { StatusLabel, getStatusLabel } from '../components/StatusLabel.tsx';

const HOST_TOKEN_KEY = 'skypillar_host_token';

type HostTab = 'players' | 'wallet' | 'referrals' | 'chat' | 'leaderboard' | 'feed';
type FilterKey = 'ALL' | 'WAITING' | 'APPROVED' | 'PLAYING' | 'WON' | 'BLOCKED';

export function HostPage() {
  const [configured, setConfigured] = useState<boolean | null>(null);
  const [hostToken, setHostToken] = useState<string | null>(() => sessionStorage.getItem(HOST_TOKEN_KEY));
  const [authenticated, setAuthenticated] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [passcodeInput, setPasscodeInput] = useState('');
  const [confirmPasscode, setConfirmPasscode] = useState('');
  const [authSubmitting, setAuthSubmitting] = useState(false);

  const [activeTab, setActiveTab] = useState<HostTab>('players');
  const [players, setPlayers] = useState<PlayerRecord[]>([]);
  const [feed, setFeed] = useState<ScoreFeedItem[]>([]);
  const [deposits, setDeposits] = useState<DepositRequest[]>([]);
  const [withdrawals, setWithdrawals] = useState<WithdrawalRequest[]>([]);
  const [messagesByPlayer, setMessagesByPlayer] = useState<Record<string, ChatMessage[]>>({});
  const [manualStandings, setManualStandings] = useState<ManualStandingEntry[]>([]);
  const [referrals, setReferrals] = useState<ReferralRecord[]>([]);
  const [settings, setSettings] = useState<GameSettings>({
    signupsOpen: true,
    minDeposit: MIN_DEPOSIT,
    maxDeposit: MAX_DEPOSIT,
    minWithdrawal: MIN_WITHDRAWAL,
    maxWithdrawal: MAX_WITHDRAWAL,
  });
  const [limitMinDeposit, setLimitMinDeposit] = useState(String(MIN_DEPOSIT));
  const [limitMaxDeposit, setLimitMaxDeposit] = useState(String(MAX_DEPOSIT));
  const [limitMinWithdrawal, setLimitMinWithdrawal] = useState(String(MIN_WITHDRAWAL));
  const [limitMaxWithdrawal, setLimitMaxWithdrawal] = useState(String(MAX_WITHDRAWAL));
  const [savingLimits, setSavingLimits] = useState(false);
  const [limitsError, setLimitsError] = useState<string | null>(null);

  // Minesweeper host controls (bet limits & mine hit probability)
  const [minesMinBet, setMinesMinBet] = useState(String(MINES_MIN_BET));
  const [minesMaxBet, setMinesMaxBet] = useState(String(MINES_MAX_BET));
  const [minesCustomChanceEnabled, setMinesCustomChanceEnabled] = useState(false);
  const [minesHitChance, setMinesHitChance] = useState('25');
  const [savingMines, setSavingMines] = useState(false);
  const [minesError, setMinesError] = useState<string | null>(null);

  const [filter, setFilter] = useState<FilterKey>('ALL');
  const [search, setSearch] = useState('');
  const [busyId, setBusyId] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [copiedLink, setCopiedLink] = useState(false);
  const [toast, setToast] = useState<string | null>(null);

  // Leaderboard & Offline Manual Standings controls
  const [confirmSeasonReset, setConfirmSeasonReset] = useState(false);
  const [manualName, setManualName] = useState('');
  const [manualScore, setManualScore] = useState('');
  const [manualWins, setManualWins] = useState('0');
  const [manualNote, setManualNote] = useState('');
  const [editingManualId, setEditingManualId] = useState<string | null>(null);

  // Active chat player
  const [activeChatPlayerId, setActiveChatPlayerId] = useState<string | null>(null);

  // Change passcode modal
  const [showPasscodeModal, setShowPasscodeModal] = useState(false);
  const [newPasscode, setNewPasscode] = useState('');

  // Android apps / APK project downloads modal
  const [showAppsModal, setShowAppsModal] = useState(false);
  const [downloadingTarget, setDownloadingTarget] = useState<'player' | 'host' | null>(null);

  // Selected player details + manual balance adjustment
  const [selectedPlayerId, setSelectedPlayerId] = useState<string | null>(null);
  const [adjustAmount, setAdjustAmount] = useState('');
  const [adjustNote, setAdjustNote] = useState('');
  const [playerNewPassword, setPlayerNewPassword] = useState('');

  const wsRef = useRef<WebSocket | null>(null);
  const reconnectTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const activeTabRef = useRef(activeTab);
  const activeChatPlayerIdRef = useRef(activeChatPlayerId);
  activeTabRef.current = activeTab;
  activeChatPlayerIdRef.current = activeChatPlayerId;

  useEffect(() => {
    const resolved = resolvePaymentLimits(settings);
    setLimitMinDeposit(String(resolved.minDeposit));
    setLimitMaxDeposit(String(resolved.maxDeposit));
    setLimitMinWithdrawal(String(resolved.minWithdrawal));
    setLimitMaxWithdrawal(String(resolved.maxWithdrawal));
  }, [settings.minDeposit, settings.maxDeposit, settings.minWithdrawal, settings.maxWithdrawal]);

  useEffect(() => {
    const resolvedMines = resolveMinesLimits(settings);
    setMinesMinBet(String(resolvedMines.minBet));
    setMinesMaxBet(String(resolvedMines.maxBet));
    if (typeof settings.minesHitChance === 'number' && Number.isFinite(settings.minesHitChance)) {
      setMinesCustomChanceEnabled(true);
      setMinesHitChance(String(settings.minesHitChance));
    } else {
      setMinesCustomChanceEnabled(false);
    }
  }, [settings.minesMinBet, settings.minesMaxBet, settings.minesHitChance]);

  const showToast = useCallback((message: string) => {
    setToast(message);
    setTimeout(() => setToast((prev) => (prev === message ? null : prev)), 2600);
  }, []);

  const applySnapshot = useCallback((snapshot: HostSnapshot) => {
    setPlayers(snapshot.players);
    setFeed(snapshot.feed);
    setDeposits(snapshot.deposits ?? []);
    setWithdrawals(snapshot.withdrawals ?? []);
    setMessagesByPlayer(snapshot.messagesByPlayer ?? {});
    setManualStandings(snapshot.manualStandings ?? []);
    setReferrals(snapshot.referrals ?? []);
    setSettings(snapshot.settings);
  }, []);

  // Check host auth status
  useEffect(() => {
    let cancelled = false;
    async function checkStatus() {
      try {
        const res = await fetch('/api/host/status', {
          headers: hostToken ? { Authorization: `Bearer ${hostToken}` } : {},
        });
        const data = (await res.json()) as { configured: boolean; authenticated: boolean };
        if (cancelled) return;
        setConfigured(data.configured);
        setAuthenticated(data.authenticated);
        if (!data.authenticated && hostToken) {
          sessionStorage.removeItem(HOST_TOKEN_KEY);
          setHostToken(null);
        }
        if (data.authenticated && hostToken) {
          const snapRes = await fetch('/api/host/snapshot', {
            headers: { Authorization: `Bearer ${hostToken}` },
          });
          if (snapRes.ok && !cancelled) {
            applySnapshot((await snapRes.json()) as HostSnapshot);
          }
        }
      } catch {
        if (!cancelled) setAuthError('Could not connect to server.');
      }
    }
    checkStatus();
    return () => {
      cancelled = true;
    };
  }, [hostToken, applySnapshot]);

  // Live WebSocket stream for host
  useEffect(() => {
    if (!authenticated || !hostToken) return;
    let disposed = false;

    function connect() {
      if (disposed) return;
      const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      const ws = new WebSocket(`${protocol}//${window.location.host}/ws`);
      wsRef.current = ws;

      ws.onopen = () => {
        ws.send(JSON.stringify({ type: 'auth:host', token: hostToken }));
      };

      ws.onmessage = (event) => {
        let msg: Record<string, unknown>;
        try {
          msg = JSON.parse(String(event.data));
        } catch {
          return;
        }

        if (msg.type === 'host:snapshot') {
          applySnapshot(msg.snapshot as HostSnapshot);
        } else if (msg.type === 'host:player_updated') {
          const updated = msg.player as PlayerRecord;
          setPlayers((prev) => {
            const exists = prev.some((p) => p.id === updated.id);
            const next = exists
              ? prev.map((p) => (p.id === updated.id ? updated : p))
              : [updated, ...prev];
            return [...next].sort((a, b) => b.updatedAt - a.updatedAt);
          });
        } else if (msg.type === 'host:player_removed') {
          const id = String(msg.playerId);
          setPlayers((prev) => prev.filter((p) => p.id !== id));
          setMessagesByPlayer((prev) => {
            const copy = { ...prev };
            delete copy[id];
            return copy;
          });
          setSelectedPlayerId((prev) => (prev === id ? null : prev));
          setActiveChatPlayerId((prev) => (prev === id ? null : prev));
        } else if (msg.type === 'host:wallet_requests_updated') {
          if (Array.isArray(msg.deposits)) setDeposits(msg.deposits as DepositRequest[]);
          if (Array.isArray(msg.withdrawals)) setWithdrawals(msg.withdrawals as WithdrawalRequest[]);
        } else if (msg.type === 'host:chat_message') {
          const incoming = msg.message as ChatMessage;
          const p = msg.player as PlayerRecord | undefined;
          setMessagesByPlayer((prev) => {
            const list = prev[incoming.playerId] ?? [];
            if (list.some((m) => m.id === incoming.id)) return prev;
            return { ...prev, [incoming.playerId]: [...list, incoming] };
          });
          if (p) {
            setPlayers((prev) => {
              const exists = prev.some((x) => x.id === p.id);
              const next = exists ? prev.map((x) => (x.id === p.id ? p : x)) : [p, ...prev];
              return [...next].sort((a, b) => b.updatedAt - a.updatedAt);
            });
          }
          if (
            activeTabRef.current === 'chat' &&
            activeChatPlayerIdRef.current === incoming.playerId &&
            incoming.sender === 'player' &&
            ws.readyState === WebSocket.OPEN
          ) {
            ws.send(JSON.stringify({ type: 'chat:read', playerId: incoming.playerId }));
          }
        } else if (msg.type === 'host:feed_item') {
          const item = msg.item as ScoreFeedItem;
          setFeed((prev) => (prev.some((f) => f.id === item.id) ? prev : [item, ...prev].slice(0, 100)));
        } else if (msg.type === 'host:settings_updated') {
          setSettings(msg.settings as GameSettings);
        } else if (msg.type === 'host:manual_standings') {
          if (Array.isArray(msg.manualStandings)) {
            setManualStandings(msg.manualStandings as ManualStandingEntry[]);
          }
        } else if (msg.type === 'host:chat_error') {
          if (typeof msg.error === 'string' && msg.error.trim()) {
            showToast(msg.error);
          }
        } else if (msg.type === 'host:referrals_updated') {
          if (Array.isArray(msg.referrals)) {
            setReferrals(msg.referrals as ReferralRecord[]);
          }
        } else if (msg.type === 'auth:error') {
          sessionStorage.removeItem(HOST_TOKEN_KEY);
          setHostToken(null);
          setAuthenticated(false);
        }
      };

      ws.onclose = () => {
        wsRef.current = null;
        if (!disposed) {
          reconnectTimerRef.current = setTimeout(connect, 2000);
        }
      };
    }

    connect();
    return () => {
      disposed = true;
      if (reconnectTimerRef.current) clearTimeout(reconnectTimerRef.current);
      if (wsRef.current) {
        wsRef.current.close();
        wsRef.current = null;
      }
    };
  }, [authenticated, hostToken, applySnapshot, showToast]);

  // Sort chat player list: unread first, then most recent message, then recent activity
  const chatPlayers = useMemo(() => {
    return [...players].sort((a, b) => {
      if ((b.unreadByHost > 0) !== (a.unreadByHost > 0)) {
        return b.unreadByHost > 0 ? 1 : -1;
      }
      const aThread = messagesByPlayer[a.id] ?? [];
      const bThread = messagesByPlayer[b.id] ?? [];
      const aLastTs = aThread.length > 0 ? aThread[aThread.length - 1].timestamp : 0;
      const bLastTs = bThread.length > 0 ? bThread[bThread.length - 1].timestamp : 0;
      if (bLastTs !== aLastTs) return bLastTs - aLastTs;
      return b.updatedAt - a.updatedAt;
    });
  }, [players, messagesByPlayer]);

  // Mark active conversation read when host opens it
  useEffect(() => {
    if (activeTab !== 'chat' || !activeChatPlayerId) return;
    if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
      wsRef.current.send(JSON.stringify({ type: 'chat:read', playerId: activeChatPlayerId }));
    }
    setPlayers((prev) =>
      prev.map((p) => (p.id === activeChatPlayerId && p.unreadByHost > 0 ? { ...p, unreadByHost: 0 } : p))
    );
  }, [activeTab, activeChatPlayerId]);

  const handleHostAuthSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setAuthError(null);
    const cleaned = passcodeInput.trim();
    if (cleaned.length < 4) {
      setAuthError('Passcode must be at least 4 characters.');
      return;
    }
    if (!configured && cleaned !== confirmPasscode.trim()) {
      setAuthError('Passcodes do not match.');
      return;
    }

    setAuthSubmitting(true);
    try {
      const endpoint = configured ? '/api/host/login' : '/api/host/setup';
      const res = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ passcode: cleaned }),
      });
      const data = await res.json();
      if (!res.ok) {
        setAuthError(data.error || 'Authentication failed.');
        return;
      }
      sessionStorage.setItem(HOST_TOKEN_KEY, data.token);
      setHostToken(data.token);
      setConfigured(true);
      setAuthenticated(true);
      setPasscodeInput('');
      setConfirmPasscode('');
      if (data.snapshot) applySnapshot(data.snapshot);
    } catch {
      setAuthError('Could not reach server.');
    } finally {
      setAuthSubmitting(false);
    }
  };

  const handleLogout = async () => {
    if (hostToken) {
      await fetch('/api/host/logout', {
        method: 'POST',
        headers: { Authorization: `Bearer ${hostToken}` },
      }).catch(() => {});
    }
    sessionStorage.removeItem(HOST_TOKEN_KEY);
    setHostToken(null);
    setAuthenticated(false);
  };

  const handleDecision = async (
    playerId: string,
    action: 'APPROVE' | 'BLOCK' | 'RESET_REPLAY' | 'TOGGLE_PAID' | 'DELETE'
  ) => {
    if (!hostToken) return;
    setBusyId(playerId);
    try {
      const res = await fetch(`/api/host/player/${encodeURIComponent(playerId)}/decision`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${hostToken}`,
        },
        body: JSON.stringify({ action }),
      });
      const data = await res.json();
      if (!res.ok) {
        showToast(data.error || 'Action failed.');
        return;
      }
      setConfirmDeleteId(null);
      if (action === 'APPROVE') showToast('Player approved to play.');
      if (action === 'RESET_REPLAY') showToast('Player granted another round.');
      if (action === 'BLOCK') showToast('Player blocked from playing.');
      if (action === 'DELETE') showToast('Player removed.');
    } catch {
      showToast('Network error. Please retry.');
    } finally {
      setBusyId(null);
    }
  };

  const handleDepositDecision = async (depositId: string, action: 'APPROVE' | 'REJECT') => {
    if (!hostToken) return;
    setBusyId(depositId);
    try {
      const res = await fetch(`/api/host/deposit/${encodeURIComponent(depositId)}/decision`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${hostToken}`,
        },
        body: JSON.stringify({ action }),
      });
      const data = await res.json();
      if (!res.ok) {
        showToast(data.error || 'Could not update deposit.');
        return;
      }
      if (action === 'APPROVE') {
        if (data.referralBonus?.credited) {
          showToast(
            `Deposit approved + ${formatRupees(data.referralBonus.amount)} referral bonus paid to ${data.referralBonus.referrerName}.`
          );
        } else {
          showToast('Deposit approved & balance credited.');
        }
      } else {
        showToast('Deposit rejected.');
      }
    } catch {
      showToast('Network error. Please retry.');
    } finally {
      setBusyId(null);
    }
  };

  const handleWithdrawalDecision = async (withdrawalId: string, action: 'APPROVE' | 'REJECT') => {
    if (!hostToken) return;
    setBusyId(withdrawalId);
    try {
      const res = await fetch(`/api/host/withdrawal/${encodeURIComponent(withdrawalId)}/decision`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${hostToken}`,
        },
        body: JSON.stringify({ action }),
      });
      const data = await res.json();
      if (!res.ok) {
        showToast(data.error || 'Could not update withdrawal.');
        return;
      }
      showToast(action === 'APPROVE' ? 'Withdrawal marked as paid.' : 'Withdrawal rejected & refunded.');
    } catch {
      showToast('Network error. Please retry.');
    } finally {
      setBusyId(null);
    }
  };

  const handleAdjustBalance = async (e: FormEvent) => {
    e.preventDefault();
    if (!hostToken || !selectedPlayerId) return;
    const amount = Number(adjustAmount);
    if (!Number.isFinite(amount) || amount === 0) {
      showToast('Enter a non-zero amount (use minus to deduct).');
      return;
    }
    setBusyId(selectedPlayerId);
    try {
      const res = await fetch(`/api/host/player/${encodeURIComponent(selectedPlayerId)}/adjust-balance`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${hostToken}`,
        },
        body: JSON.stringify({ amount, note: adjustNote.trim() }),
      });
      const data = await res.json();
      if (!res.ok) {
        showToast(data.error || 'Could not adjust balance.');
        return;
      }
      setAdjustAmount('');
      setAdjustNote('');
      showToast('Balance updated.');
    } catch {
      showToast('Network error. Please retry.');
    } finally {
      setBusyId(null);
    }
  };

  const handleSetPlayerPassword = async (e: FormEvent) => {
    e.preventDefault();
    if (!hostToken || !selectedPlayerId) return;
    if (playerNewPassword.length < 6) {
      showToast('Password must be at least 6 characters.');
      return;
    }
    setBusyId(selectedPlayerId);
    try {
      const res = await fetch(`/api/host/player/${encodeURIComponent(selectedPlayerId)}/set-password`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${hostToken}`,
        },
        body: JSON.stringify({ newPassword: playerNewPassword }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        showToast(data.error || 'Could not update password.');
        return;
      }
      setPlayerNewPassword('');
      showToast('Player password updated.');
    } catch {
      showToast('Network error. Please retry.');
    } finally {
      setBusyId(null);
    }
  };

  const handleHostSendChat = useCallback(
    (text: string, imageDataUrl?: string) => {
      if (!activeChatPlayerId) return;
      const ws = wsRef.current;
      if (ws && ws.readyState === WebSocket.OPEN) {
        ws.send(JSON.stringify({ type: 'chat:send', playerId: activeChatPlayerId, text, imageDataUrl }));
        // Reflect per-thread auto-reply pause immediately in host UI
        setPlayers((prev) =>
          prev.map((p) => (p.id === activeChatPlayerId ? { ...p, autoReplyPaused: true } : p))
        );
        return;
      }
      if (!hostToken) {
        showToast('Host session expired. Please sign in again.');
        return;
      }
      const targetId = activeChatPlayerId;
      void (async () => {
        try {
          const res = await fetch('/api/host/chat/send', {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Authorization: `Bearer ${hostToken}`,
            },
            body: JSON.stringify({ playerId: targetId, text, imageDataUrl }),
          });
          const data = (await res.json()) as {
            message?: ChatMessage;
            player?: PlayerRecord;
            error?: string;
          };
          if (!res.ok || !data.message) {
            showToast(data.error || 'Could not send reply.');
            return;
          }
          const saved = data.message;
          setMessagesByPlayer((prev) => {
            const list = prev[saved.playerId] ?? [];
            if (list.some((m) => m.id === saved.id)) return prev;
            return { ...prev, [saved.playerId]: [...list, saved] };
          });
          if (data.player) {
            const updated = data.player;
            setPlayers((prev) =>
              prev.map((p) => (p.id === updated.id ? updated : p))
            );
          }
        } catch {
          showToast('Chat is reconnecting. Please retry.');
        }
      })();
    },
    [activeChatPlayerId, hostToken, showToast]
  );

  const handleToggleGlobalAutoReply = useCallback(async () => {
    if (!hostToken) return;
    const nextEnabled = settings.supportAutoReply === false;
    try {
      const res = await fetch('/api/host/chat/toggle-auto-reply', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${hostToken}`,
        },
        body: JSON.stringify({ enabled: nextEnabled }),
      });
      const data = (await res.json()) as { settings?: GameSettings; error?: string };
      if (!res.ok || !data.settings) {
        showToast(data.error || 'Could not update auto-reply setting.');
        return;
      }
      setSettings(data.settings);
      showToast(nextEnabled ? 'Auto-reply enabled for support chat.' : 'Auto-reply paused for all chats.');
    } catch {
      showToast('Network error. Please retry.');
    }
  }, [hostToken, settings.supportAutoReply, showToast]);

  const handleTogglePlayerAutoReply = useCallback(
    async (player: PlayerRecord) => {
      if (!hostToken) return;
      const nextPaused = !player.autoReplyPaused;
      try {
        const res = await fetch('/api/host/chat/toggle-auto-reply', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${hostToken}`,
          },
          body: JSON.stringify({ playerId: player.id, paused: nextPaused }),
        });
        const data = (await res.json()) as { player?: PlayerRecord; error?: string };
        if (!res.ok || !data.player) {
          showToast(data.error || 'Could not update thread auto-reply.');
          return;
        }
        const updated = data.player;
        setPlayers((prev) => prev.map((p) => (p.id === updated.id ? updated : p)));
        showToast(
          nextPaused
            ? `Auto-reply paused for ${player.name}.`
            : `Auto-reply resumed for ${player.name}.`
        );
      } catch {
        showToast('Network error. Please retry.');
      }
    },
    [hostToken, showToast]
  );

  const handleToggleLeaderboardHide = async (player: PlayerRecord) => {
    if (!hostToken) return;
    setBusyId(player.id);
    try {
      const res = await fetch('/api/host/leaderboard/toggle-hide', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${hostToken}`,
        },
        body: JSON.stringify({ playerId: player.id, hidden: !player.hiddenFromLeaderboard }),
      });
      const data = await res.json();
      if (!res.ok) {
        showToast(data.error || 'Could not update visibility.');
        return;
      }
      showToast(data.player.hiddenFromLeaderboard ? `Hidden ${player.name} from leaderboard.` : `Showing ${player.name} on leaderboard.`);
    } catch {
      showToast('Network error. Please retry.');
    } finally {
      setBusyId(null);
    }
  };

  const handleResetSeason = async () => {
    if (!hostToken) return;
    try {
      const res = await fetch('/api/host/leaderboard/reset-season', {
        method: 'POST',
        headers: { Authorization: `Bearer ${hostToken}` },
      });
      if (!res.ok) {
        showToast('Could not reset leaderboard season.');
        return;
      }
      const data = await res.json();
      setSettings(data.settings);
      setConfirmSeasonReset(false);
      showToast('New leaderboard season started.');
    } catch {
      showToast('Network error. Please retry.');
    }
  };

  const handleClearSeason = async () => {
    if (!hostToken) return;
    try {
      const res = await fetch('/api/host/leaderboard/clear-season', {
        method: 'POST',
        headers: { Authorization: `Bearer ${hostToken}` },
      });
      if (!res.ok) {
        showToast('Could not switch to all-time board.');
        return;
      }
      const data = await res.json();
      setSettings(data.settings);
      showToast('Showing all-time verified standings.');
    } catch {
      showToast('Network error. Please retry.');
    }
  };

  const resetManualForm = () => {
    setManualName('');
    setManualScore('');
    setManualWins('0');
    setManualNote('');
    setEditingManualId(null);
  };

  const handleSaveManualStanding = async (e: FormEvent) => {
    e.preventDefault();
    if (!hostToken) return;
    const name = manualName.trim();
    const bestScore = Number(manualScore);
    const wins = Number(manualWins || 0);
    if (name.length < 2) {
      showToast('Enter a name (at least 2 characters).');
      return;
    }
    if (!Number.isFinite(bestScore) || bestScore < 0) {
      showToast('Enter a valid score (0 or higher).');
      return;
    }
    try {
      const url = editingManualId
        ? `/api/host/manual-standings/${encodeURIComponent(editingManualId)}`
        : '/api/host/manual-standings';
      const method = editingManualId ? 'PUT' : 'POST';
      const res = await fetch(url, {
        method,
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${hostToken}`,
        },
        body: JSON.stringify({ name, bestScore, wins, note: manualNote.trim() }),
      });
      const data = await res.json();
      if (!res.ok) {
        showToast(data.error || 'Could not save entry.');
        return;
      }
      setManualStandings(data.manualStandings ?? []);
      resetManualForm();
      showToast(editingManualId ? 'Standing updated.' : 'Offline standing added.');
    } catch {
      showToast('Network error. Please retry.');
    }
  };

  const handleDeleteManualStanding = async (id: string) => {
    if (!hostToken) return;
    try {
      const res = await fetch(`/api/host/manual-standings/${encodeURIComponent(id)}`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${hostToken}` },
      });
      const data = await res.json();
      if (!res.ok) {
        showToast(data.error || 'Could not delete entry.');
        return;
      }
      setManualStandings(data.manualStandings ?? []);
      if (editingManualId === id) resetManualForm();
      showToast('Entry removed.');
    } catch {
      showToast('Network error. Please retry.');
    }
  };

  const handleToggleSignups = async () => {
    if (!hostToken) return;
    const nextValue = !settings.signupsOpen;
    try {
      const res = await fetch('/api/host/settings', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${hostToken}`,
        },
        body: JSON.stringify({ signupsOpen: nextValue }),
      });
      if (res.ok) {
        showToast(nextValue ? 'New player signups opened.' : 'New player signups paused.');
      }
    } catch {
      showToast('Could not update setting.');
    }
  };

  const handleDownloadAndroidProject = async (target: 'player' | 'host') => {
    if (!hostToken || downloadingTarget) return;
    setDownloadingTarget(target);
    try {
      const res = await fetch(`/api/host/android-project/${target}`, {
        headers: { Authorization: `Bearer ${hostToken}` },
      });
      if (!res.ok) {
        let message = 'Could not download Android project.';
        try {
          const data = (await res.json()) as { error?: string };
          if (data.error) message = data.error;
        } catch {
          // ignore parse errors
        }
        showToast(message);
        return;
      }
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download =
        target === 'player'
          ? 'skypillar-player-android.zip'
          : 'skypillar-host-android.zip';
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      showToast(
        target === 'player'
          ? 'Player Android project downloaded.'
          : 'Host Android project downloaded.'
      );
    } catch {
      showToast('Download failed. Please try again.');
    } finally {
      setDownloadingTarget(null);
    }
  };

  const handleSaveLimits = async (e: FormEvent) => {
    e.preventDefault();
    if (!hostToken) return;
    setLimitsError(null);

    const minDep = Number(limitMinDeposit);
    const maxDep = Number(limitMaxDeposit);
    const minWdr = Number(limitMinWithdrawal);
    const maxWdr = Number(limitMaxWithdrawal);

    if (
      ![minDep, maxDep, minWdr, maxWdr].every(
        (n) => Number.isFinite(n) && n >= 1 && n <= MAX_CONFIGURABLE_LIMIT
      )
    ) {
      setLimitsError(`Enter valid amounts between ₹1 and ${formatRupees(MAX_CONFIGURABLE_LIMIT)}.`);
      return;
    }
    if (minDep > maxDep) {
      setLimitsError('Minimum deposit cannot be greater than maximum deposit.');
      return;
    }
    if (minWdr > maxWdr) {
      setLimitsError('Minimum withdrawal cannot be greater than maximum withdrawal.');
      return;
    }

    setSavingLimits(true);
    try {
      const res = await fetch('/api/host/settings', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${hostToken}`,
        },
        body: JSON.stringify({
          minDeposit: minDep,
          maxDeposit: maxDep,
          minWithdrawal: minWdr,
          maxWithdrawal: maxWdr,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setLimitsError(data.error || 'Could not save limits.');
        return;
      }
      if (data.settings) setSettings(data.settings as GameSettings);
      showToast('Deposit & withdrawal limits updated live for all players.');
    } catch {
      setLimitsError('Network error while saving limits.');
    } finally {
      setSavingLimits(false);
    }
  };

  const handleResetDefaultLimits = () => {
    setLimitsError(null);
    setLimitMinDeposit(String(MIN_DEPOSIT));
    setLimitMaxDeposit(String(MAX_DEPOSIT));
    setLimitMinWithdrawal(String(MIN_WITHDRAWAL));
    setLimitMaxWithdrawal(String(MAX_WITHDRAWAL));
  };

  const handleSaveMinesSettings = async (e: FormEvent) => {
    e.preventDefault();
    if (!hostToken) return;
    setMinesError(null);

    const minB = Number(minesMinBet);
    const maxB = Number(minesMaxBet);
    if (
      ![minB, maxB].every((n) => Number.isFinite(n) && n >= 1 && n <= MAX_CONFIGURABLE_LIMIT)
    ) {
      setMinesError(`Enter valid bet limits between ₹1 and ${formatRupees(MAX_CONFIGURABLE_LIMIT)}.`);
      return;
    }
    if (minB > maxB) {
      setMinesError('Minesweeper minimum bet cannot be greater than maximum bet.');
      return;
    }

    let chancePayload: number | null = null;
    if (minesCustomChanceEnabled) {
      const chance = Number(minesHitChance);
      if (!Number.isFinite(chance) || chance < 0 || chance > 100) {
        setMinesError('Mine hit probability must be between 0% and 100%.');
        return;
      }
      chancePayload = Number(chance.toFixed(1));
    }

    setSavingMines(true);
    try {
      const res = await fetch('/api/host/settings', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${hostToken}`,
        },
        body: JSON.stringify({
          minesMinBet: minB,
          minesMaxBet: maxB,
          minesHitChance: chancePayload,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setMinesError(data.error || 'Could not save Minesweeper settings.');
        return;
      }
      if (data.settings) setSettings(data.settings as GameSettings);
      showToast('Minesweeper settings updated live.');
    } catch {
      setMinesError('Network error while saving Minesweeper settings.');
    } finally {
      setSavingMines(false);
    }
  };

  const handleResetMinesDefaults = () => {
    setMinesError(null);
    setMinesMinBet(String(MINES_MIN_BET));
    setMinesMaxBet(String(MINES_MAX_BET));
    setMinesCustomChanceEnabled(false);
    setMinesHitChance('25');
  };

  const handleChangePasscode = async (e: FormEvent) => {
    e.preventDefault();
    if (!hostToken || newPasscode.trim().length < 4) return;
    try {
      const res = await fetch('/api/host/change-passcode', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${hostToken}`,
        },
        body: JSON.stringify({ newPasscode: newPasscode.trim() }),
      });
      if (res.ok) {
        setShowPasscodeModal(false);
        setNewPasscode('');
        showToast('Host passcode updated.');
      }
    } catch {
      showToast('Could not update passcode.');
    }
  };

  const handleCopyPlayerLink = async () => {
    const url = `${window.location.origin}/player`;
    try {
      await navigator.clipboard.writeText(url);
      setCopiedLink(true);
      showToast('Player link copied.');
      setTimeout(() => setCopiedLink(false), 2000);
    } catch {
      showToast(url);
    }
  };

  const handleExportCsv = () => {
    const headers = ['Ref', 'Login ID', 'Name', 'Balance', 'Status', 'Target Pillars', 'Entry', 'Prize', 'Best Score', 'Last Score', 'Attempts', 'Wins'];
    const rows = players.map((p) => [
      p.refCode,
      p.loginId,
      `"${p.name.replace(/"/g, '""')}"`,
      p.balance,
      getStatusLabel(p.status),
      p.targetPillars ?? '',
      p.entryAmount,
      p.prizeAmount,
      p.bestScore,
      p.lastScore ?? '',
      p.attemptsCount,
      p.wonCount,
    ]);
    const csv = [headers.join(','), ...rows.map((r) => r.join(','))].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `skypillar-scores-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const stats = useMemo(() => {
    let waiting = 0;
    let playing = 0;
    let won = 0;
    let unreadChat = 0;
    for (const p of players) {
      if (p.status === 'WAITING_APPROVAL' || p.status === 'TARGET_SELECTED') waiting += 1;
      if (p.status === 'PLAYING') playing += 1;
      won += p.wonCount;
      unreadChat += p.unreadByHost;
    }
    const pendingDeposits = deposits.filter((d) => d.status === 'PENDING').length;
    const pendingWithdrawals = withdrawals.filter((w) => w.status === 'PENDING').length;
    return { waiting, playing, won, unreadChat, pendingDeposits, pendingWithdrawals };
  }, [players, deposits, withdrawals]);

  const filteredPlayers = useMemo(() => {
    const q = search.trim().toLowerCase();
    return players.filter((p) => {
      if (filter === 'WAITING' && p.status !== 'WAITING_APPROVAL' && p.status !== 'TARGET_SELECTED') return false;
      if (filter === 'APPROVED' && p.status !== 'APPROVED') return false;
      if (filter === 'PLAYING' && p.status !== 'PLAYING') return false;
      if (filter === 'WON' && p.status !== 'WON' && p.wonCount === 0) return false;
      if (filter === 'BLOCKED' && p.status !== 'BLOCKED') return false;
      if (
        q &&
        !p.name.toLowerCase().includes(q) &&
        !p.loginId.toLowerCase().includes(q) &&
        !p.refCode.toLowerCase().includes(q)
      ) {
        return false;
      }
      return true;
    });
  }, [players, filter, search]);

  const selectedPlayer = useMemo(
    () => players.find((p) => p.id === selectedPlayerId) ?? null,
    [players, selectedPlayerId]
  );

  const activeChatPlayer = useMemo(
    () => players.find((p) => p.id === activeChatPlayerId) ?? null,
    [players, activeChatPlayerId]
  );

  if (configured === null) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#0f172a] text-sm text-slate-300">
        Loading Host Console...
      </div>
    );
  }

  // Distinct dark-slate Host Console login gate (visually separate from Player site)
  if (!authenticated) {
    return (
      <div className="flex min-h-screen flex-col bg-[#0f172a] text-slate-100">
        <header className="border-b border-slate-800 bg-slate-950/70">
          <div className="mx-auto flex h-16 max-w-7xl items-center justify-between px-4 sm:px-6">
            <span className="font-display text-lg font-bold tracking-tight text-white">
              SkyPillar Host Console
            </span>
          </div>
        </header>

        <main className="flex flex-1 items-center justify-center p-4">
          <div className="w-full max-w-md rounded-2xl border border-slate-800 bg-slate-900 p-7 sm:p-8 shadow-2xl">
            <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-emerald-600 text-white">
              <Lock className="h-5 w-5" aria-hidden="true" />
            </div>
            <h1 className="mt-4 font-display text-2xl font-bold text-white">
              {configured ? 'Host Sign In' : 'Set Up Host Console'}
            </h1>
            <p className="mt-2 text-sm leading-relaxed text-slate-400">
              {configured
                ? `Restricted host portal. Enter your passcode to manage balances, withdrawals, live scores, and player chat (${HOST_PHONE}).`
                : 'Create your private host passcode. Players cannot access this console or see any host options.'}
            </p>

            {authError && (
              <div role="alert" className="mt-4 rounded-lg border border-red-900/60 bg-red-950/60 px-3.5 py-2.5 text-sm text-red-200">
                {authError}
              </div>
            )}

            <form onSubmit={handleHostAuthSubmit} className="mt-6 space-y-4">
              <div>
                <label htmlFor="host-passcode" className="block text-sm font-semibold text-slate-200">
                  {configured ? 'Host passcode' : 'Create host passcode'}
                </label>
                <input
                  id="host-passcode"
                  type="password"
                  value={passcodeInput}
                  onChange={(e) => setPasscodeInput(e.target.value)}
                  placeholder="Minimum 4 characters"
                  autoFocus
                  className="mt-1.5 block w-full rounded-xl border border-slate-700 bg-slate-950 px-4 py-2.5 text-sm text-white placeholder:text-slate-500 focus:border-emerald-500 focus:outline-none focus:ring-2 focus:ring-emerald-500/20"
                />
              </div>

              {!configured && (
                <div>
                  <label htmlFor="host-passcode-confirm" className="block text-sm font-semibold text-slate-200">
                    Confirm passcode
                  </label>
                  <input
                    id="host-passcode-confirm"
                    type="password"
                    value={confirmPasscode}
                    onChange={(e) => setConfirmPasscode(e.target.value)}
                    placeholder="Re-enter passcode"
                    className="mt-1.5 block w-full rounded-xl border border-slate-700 bg-slate-950 px-4 py-2.5 text-sm text-white placeholder:text-slate-500 focus:border-emerald-500 focus:outline-none focus:ring-2 focus:ring-emerald-500/20"
                  />
                </div>
              )}

              <button
                type="submit"
                disabled={authSubmitting}
                className="w-full rounded-xl bg-emerald-600 px-5 py-3 text-sm font-semibold text-white transition-colors hover:bg-emerald-500 disabled:bg-slate-700 cursor-pointer"
              >
                {authSubmitting ? 'Please wait...' : configured ? 'Unlock Host Console' : 'Save Passcode & Open Console'}
              </button>
            </form>
          </div>
        </main>
      </div>
    );
  }

  const walletBadgeCount = stats.pendingDeposits + stats.pendingWithdrawals;

  return (
    <div className="min-h-screen bg-[#f4f6f8] text-slate-900">
      {/* Distinct Host-only 3-zone top bar */}
      <header className="sticky top-0 z-30 border-b border-slate-800 bg-slate-950 text-white">
        <div className="mx-auto flex h-16 max-w-7xl items-center justify-between gap-8 px-4 sm:px-6">
          <span className="font-display text-lg font-bold tracking-tight text-white whitespace-nowrap shrink-0">
            SkyPillar Admin
          </span>

          <nav className="hidden items-center gap-6 text-sm font-medium text-slate-300 md:flex">
            <button
              type="button"
              onClick={() => setActiveTab('players')}
              className={`whitespace-nowrap shrink-0 transition-colors cursor-pointer ${activeTab === 'players' ? 'text-white' : 'hover:text-white'}`}
            >
              Players
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('wallet')}
              className={`whitespace-nowrap shrink-0 transition-colors cursor-pointer ${activeTab === 'wallet' ? 'text-white' : 'hover:text-white'}`}
            >
              Wallet{walletBadgeCount > 0 ? ` (${walletBadgeCount})` : ''}
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('referrals')}
              className={`whitespace-nowrap shrink-0 transition-colors cursor-pointer ${activeTab === 'referrals' ? 'text-white' : 'hover:text-white'}`}
            >
              Referrals{referrals.length > 0 ? ` (${referrals.length})` : ''}
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('chat')}
              className={`whitespace-nowrap shrink-0 transition-colors cursor-pointer ${activeTab === 'chat' ? 'text-white' : 'hover:text-white'}`}
            >
              Chat{stats.unreadChat > 0 ? ` (${stats.unreadChat})` : ''}
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('leaderboard')}
              className={`whitespace-nowrap shrink-0 transition-colors cursor-pointer ${activeTab === 'leaderboard' ? 'text-white' : 'hover:text-white'}`}
            >
              Leaderboard
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('feed')}
              className={`whitespace-nowrap shrink-0 transition-colors cursor-pointer ${activeTab === 'feed' ? 'text-white' : 'hover:text-white'}`}
            >
              Live Feed
            </button>
          </nav>

          <div className="flex items-center gap-3 shrink-0">
            <button
              type="button"
              onClick={handleCopyPlayerLink}
              className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3.5 py-2 text-xs font-semibold text-white transition-colors hover:bg-emerald-500 whitespace-nowrap shrink-0 cursor-pointer"
            >
              {copiedLink ? <Check className="h-3.5 w-3.5" aria-hidden="true" /> : <Copy className="h-3.5 w-3.5" aria-hidden="true" />}
              {copiedLink ? 'Link Copied' : 'Copy Player Link'}
            </button>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-7xl px-4 py-8 sm:px-6">
        {toast && (
          <div className="fixed bottom-5 right-5 z-50 rounded-xl bg-slate-900 px-4 py-2.5 text-sm font-medium text-white shadow-lg">
            {toast}
          </div>
        )}

        {/* Heading & Host utilities */}
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <p className="text-xs font-semibold text-slate-500">Host Control Room · {HOST_PHONE}</p>
            <h1 className="mt-1 font-display text-3xl font-bold tracking-tight text-slate-900">
              {activeTab === 'players' && 'Players & live scores'}
              {activeTab === 'wallet' && 'Deposit & withdrawal requests'}
              {activeTab === 'chat' && 'Player chat inbox'}
              {activeTab === 'leaderboard' && 'Leaderboard & offline standings'}
              {activeTab === 'feed' && 'Live activity feed'}
            </h1>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handleToggleSignups}
              className={`rounded-lg border px-3.5 py-2 text-xs font-semibold whitespace-nowrap cursor-pointer ${
                settings.signupsOpen
                  ? 'border-emerald-300 bg-emerald-50 text-emerald-800 hover:bg-emerald-100'
                  : 'border-amber-300 bg-amber-50 text-amber-800 hover:bg-amber-100'
              }`}
            >
              {settings.signupsOpen ? 'Signups Open' : 'Signups Paused'}
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('wallet')}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 whitespace-nowrap cursor-pointer"
            >
              <Wallet className="h-3.5 w-3.5" aria-hidden="true" />
              Limits
            </button>
            <PWAInstallButton
              label="Install Host App"
              appName="SkyPillar Host"
              variant="host"
            />
            <button
              type="button"
              onClick={() => setShowAppsModal(true)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 whitespace-nowrap cursor-pointer"
            >
              <Smartphone className="h-3.5 w-3.5" aria-hidden="true" />
              Android APKs
            </button>
            <button
              type="button"
              onClick={handleExportCsv}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 whitespace-nowrap cursor-pointer"
            >
              <Download className="h-3.5 w-3.5" aria-hidden="true" />
              Export CSV
            </button>
            <button
              type="button"
              onClick={() => setShowPasscodeModal(true)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 whitespace-nowrap cursor-pointer"
            >
              <KeyRound className="h-3.5 w-3.5" aria-hidden="true" />
              Passcode
            </button>
            <button
              type="button"
              onClick={handleLogout}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 whitespace-nowrap cursor-pointer"
            >
              <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
              Sign Out
            </button>
          </div>
        </div>

        {/* Mobile section tabs */}
        <div className="mt-5 flex gap-1 overflow-x-auto rounded-xl bg-slate-200/70 p-1 md:hidden">
          {(
            [
              ['players', 'Players'],
              ['wallet', `Wallet${walletBadgeCount > 0 ? ` (${walletBadgeCount})` : ''}`],
              ['referrals', `Referrals${referrals.length > 0 ? ` (${referrals.length})` : ''}`],
              ['chat', `Chat${stats.unreadChat > 0 ? ` (${stats.unreadChat})` : ''}`],
              ['leaderboard', 'Board'],
              ['feed', 'Feed'],
            ] as const
          ).map(([key, label]) => (
            <button
              key={key}
              type="button"
              onClick={() => setActiveTab(key)}
              className={`flex-1 rounded-lg px-3 py-2 text-xs font-semibold whitespace-nowrap cursor-pointer ${
                activeTab === key ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        {/* KPI summary row */}
        <section className="mt-6 grid grid-cols-2 divide-y divide-slate-200 overflow-hidden rounded-2xl border border-slate-200 bg-white sm:grid-cols-5 sm:divide-x sm:divide-y-0">
          <div className="p-5">
            <div className="text-xs font-medium text-slate-500">Pending deposits</div>
            <div className="mt-1 font-mono text-3xl font-bold text-amber-700 tabular-nums">{stats.pendingDeposits}</div>
          </div>
          <div className="p-5">
            <div className="text-xs font-medium text-slate-500">Pending withdrawals</div>
            <div className="mt-1 font-mono text-3xl font-bold text-slate-900 tabular-nums">{stats.pendingWithdrawals}</div>
          </div>
          <div className="p-5">
            <div className="text-xs font-medium text-slate-500">Playing live</div>
            <div className="mt-1 font-mono text-3xl font-bold text-sky-700 tabular-nums">{stats.playing}</div>
          </div>
          <div className="p-5">
            <div className="text-xs font-medium text-slate-500">Targets won</div>
            <div className="mt-1 font-mono text-3xl font-bold text-emerald-700 tabular-nums">{stats.won}</div>
          </div>
          <div className="col-span-2 p-5 sm:col-span-1">
            <div className="text-xs font-medium text-slate-500">Unread chat</div>
            <div className="mt-1 font-mono text-3xl font-bold text-slate-900 tabular-nums">{stats.unreadChat}</div>
          </div>
        </section>

        {/* PLAYERS TAB */}
        {activeTab === 'players' && (
          <section className="mt-8">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-1 rounded-xl bg-slate-200/70 p-1">
                {(
                  [
                    ['ALL', 'All'],
                    ['WAITING', 'Waiting'],
                    ['APPROVED', 'Approved'],
                    ['PLAYING', 'Playing'],
                    ['WON', 'Won'],
                    ['BLOCKED', 'Blocked'],
                  ] as const
                ).map(([key, label]) => (
                  <button
                    key={key}
                    type="button"
                    onClick={() => setFilter(key)}
                    className={`rounded-lg px-3 py-1.5 text-xs font-semibold whitespace-nowrap cursor-pointer ${
                      filter === key ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>

              <div className="relative w-full sm:w-64">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" aria-hidden="true" />
                <input
                  type="text"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Search name, ID, or ref..."
                  className="w-full rounded-xl border border-slate-200 bg-white py-2 pl-9 pr-3 text-sm text-slate-900 placeholder:text-slate-400 focus:border-slate-900 focus:outline-none"
                />
              </div>
            </div>

            <div className="mt-4 overflow-hidden rounded-2xl border border-slate-200 bg-white">
              {filteredPlayers.length === 0 ? (
                <div className="px-6 py-12 text-center text-sm text-slate-500">
                  {players.length === 0
                    ? 'No players have joined yet. Share the player link using Copy Player Link.'
                    : 'No players match the current filter.'}
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-sm">
                    <thead className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
                      <tr>
                        <th className="px-4 py-3">Player</th>
                        <th className="px-4 py-3">Balance</th>
                        <th className="px-4 py-3">Challenge</th>
                        <th className="px-4 py-3">Score</th>
                        <th className="px-4 py-3">Status</th>
                        <th className="px-4 py-3 text-right">Decisions</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {filteredPlayers.map((p) => {
                        const target = p.targetPillars ?? 0;
                        const activeScore = p.status === 'PLAYING' ? p.liveScore : p.lastScore ?? p.bestScore;
                        const progressPct = target > 0 ? Math.min(100, Math.round((activeScore / target) * 100)) : 0;
                        const isBusy = busyId === p.id;

                        return (
                          <tr key={p.id} className={p.status === 'PLAYING' ? 'bg-sky-50/40' : ''}>
                            <td className="px-4 py-4 align-top">
                              <button
                                type="button"
                                onClick={() => setSelectedPlayerId(p.id)}
                                className="text-left font-semibold text-slate-900 hover:text-emerald-700 hover:underline cursor-pointer"
                              >
                                {p.name}
                              </button>
                              <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-xs text-slate-500">
                                <span className="font-mono">@{p.loginId}</span>
                                <span aria-hidden="true">·</span>
                                <span className="font-mono">{p.refCode}</span>
                                <span aria-hidden="true">·</span>
                                <span>{p.online ? 'Online' : 'Offline'}</span>
                              </div>
                            </td>

                            <td className="px-4 py-4 align-top whitespace-nowrap">
                              <div className="font-mono text-sm font-bold text-slate-900 tabular-nums">
                                {formatRupees(p.balance)}
                              </div>
                              <button
                                type="button"
                                onClick={() => setSelectedPlayerId(p.id)}
                                className="mt-0.5 text-xs font-medium text-emerald-700 hover:underline cursor-pointer"
                              >
                                Adjust / Runs
                              </button>
                            </td>

                            <td className="px-4 py-4 align-top whitespace-nowrap">
                              {p.targetPillars ? (
                                <>
                                  <div className="font-mono text-xs font-semibold text-slate-900 tabular-nums">
                                    {p.targetPillars} pillars · Entry {formatRupees(p.entryAmount)}
                                  </div>
                                  <div className="mt-0.5 font-mono text-xs text-emerald-700 tabular-nums">
                                    Prize {formatRupees(p.prizeAmount)}
                                  </div>
                                </>
                              ) : (
                                <span className="text-xs text-slate-400">Not chosen yet</span>
                              )}
                            </td>

                            <td className="px-4 py-4 align-top">
                              <div className="flex items-center gap-2 font-mono text-xs tabular-nums">
                                <span className={`font-bold ${p.status === 'PLAYING' ? 'text-sky-700' : 'text-slate-900'}`}>
                                  {p.status === 'PLAYING' ? p.liveScore : p.bestScore}
                                </span>
                                {target > 0 && <span className="text-slate-400">/ {target}</span>}
                                {p.status === 'PLAYING' && <span className="font-sans text-sky-700">live</span>}
                              </div>
                              {target > 0 && (
                                <div className="mt-1.5 h-1.5 w-24 overflow-hidden rounded-full bg-slate-100">
                                  <div
                                    className={`h-full transition-all duration-150 ${p.status === 'WON' || activeScore >= target ? 'bg-emerald-600' : 'bg-sky-600'}`}
                                    style={{ width: `${progressPct}%` }}
                                  />
                                </div>
                              )}
                              <div className="mt-1 text-xs text-slate-500 tabular-nums">
                                Best: {p.bestScore} · Runs: {p.attemptsCount}
                              </div>
                            </td>

                            <td className="px-4 py-4 align-top">
                              <StatusLabel status={p.status} compact />
                            </td>

                            <td className="px-4 py-4 align-top text-right">
                              <div className="flex flex-wrap items-center justify-end gap-1.5">
                                <button
                                  type="button"
                                  onClick={() => {
                                    setActiveChatPlayerId(p.id);
                                    setActiveTab('chat');
                                  }}
                                  className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
                                >
                                  <MessageSquare className="h-3.5 w-3.5" aria-hidden="true" />
                                  Chat{p.unreadByHost > 0 ? ` (${p.unreadByHost})` : ''}
                                </button>

                                {(p.status === 'WAITING_APPROVAL' || p.status === 'TARGET_SELECTED' || p.status === 'LOGGED_IN' || p.status === 'BLOCKED') && (
                                  <button
                                    type="button"
                                    disabled={isBusy}
                                    onClick={() => handleDecision(p.id, 'APPROVE')}
                                    className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-2.5 py-1.5 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-50 cursor-pointer"
                                  >
                                    <UserCheck className="h-3.5 w-3.5" aria-hidden="true" />
                                    Allow
                                  </button>
                                )}

                                {(p.status === 'WON' || p.status === 'MISSED') && (
                                  <button
                                    type="button"
                                    disabled={isBusy}
                                    onClick={() => handleDecision(p.id, 'RESET_REPLAY')}
                                    className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-2.5 py-1.5 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-50 cursor-pointer"
                                  >
                                    <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                                    Replay
                                  </button>
                                )}

                                {p.status !== 'BLOCKED' && (
                                  <button
                                    type="button"
                                    disabled={isBusy}
                                    onClick={() => handleDecision(p.id, 'BLOCK')}
                                    className="inline-flex items-center gap-1 rounded-lg border border-red-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-red-700 hover:bg-red-50 disabled:opacity-50 cursor-pointer"
                                  >
                                    <Ban className="h-3.5 w-3.5" aria-hidden="true" />
                                    Block
                                  </button>
                                )}

                                {confirmDeleteId === p.id ? (
                                  <div className="inline-flex items-center gap-1">
                                    <button
                                      type="button"
                                      disabled={isBusy}
                                      onClick={() => handleDecision(p.id, 'DELETE')}
                                      className="rounded-lg bg-red-600 px-2.5 py-1.5 text-xs font-semibold text-white hover:bg-red-700 cursor-pointer"
                                    >
                                      Confirm
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => setConfirmDeleteId(null)}
                                      className="rounded-lg border border-slate-200 px-2 py-1.5 text-xs text-slate-600 hover:bg-slate-50 cursor-pointer"
                                    >
                                      No
                                    </button>
                                  </div>
                                ) : (
                                  <button
                                    type="button"
                                    aria-label={`Remove ${p.name}`}
                                    onClick={() => setConfirmDeleteId(p.id)}
                                    className="inline-flex items-center justify-center rounded-lg border border-slate-200 bg-white p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-900 cursor-pointer"
                                  >
                                    <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                                  </button>
                                )}
                              </div>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </section>
        )}

        {/* WALLET REQUESTS TAB */}
        {activeTab === 'wallet' && (
          <section className="mt-8 space-y-6">
            {/* Editable Deposit & Withdrawal Limits */}
            <form
              onSubmit={handleSaveLimits}
              className="rounded-2xl border border-slate-200 bg-white p-6"
            >
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-3">
                <div>
                  <h2 className="font-display text-lg font-bold text-slate-900">
                    Deposit &amp; withdrawal limits
                  </h2>
                  <p className="mt-0.5 text-xs text-slate-500">
                    Changes save immediately and update live for all players.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={handleResetDefaultLimits}
                  className="text-xs font-semibold text-slate-600 hover:text-slate-900 cursor-pointer"
                >
                  Fill defaults
                </button>
              </div>

              {limitsError && (
                <div className="mt-4 rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs font-medium text-red-800">
                  {limitsError}
                </div>
              )}

              <div className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
                <div>
                  <label htmlFor="host-min-deposit" className="block text-xs font-semibold text-slate-700">
                    Min deposit (₹)
                  </label>
                  <input
                    id="host-min-deposit"
                    type="number"
                    min={1}
                    max={MAX_CONFIGURABLE_LIMIT}
                    step="1"
                    required
                    value={limitMinDeposit}
                    onChange={(e) => setLimitMinDeposit(e.target.value)}
                    className="mt-1.5 block w-full rounded-xl border border-slate-300 px-3.5 py-2 font-mono text-sm font-bold text-slate-900 tabular-nums focus:border-slate-900 focus:outline-none"
                  />
                </div>
                <div>
                  <label htmlFor="host-max-deposit" className="block text-xs font-semibold text-slate-700">
                    Max deposit (₹)
                  </label>
                  <input
                    id="host-max-deposit"
                    type="number"
                    min={1}
                    max={MAX_CONFIGURABLE_LIMIT}
                    step="1"
                    required
                    value={limitMaxDeposit}
                    onChange={(e) => setLimitMaxDeposit(e.target.value)}
                    className="mt-1.5 block w-full rounded-xl border border-slate-300 px-3.5 py-2 font-mono text-sm font-bold text-slate-900 tabular-nums focus:border-slate-900 focus:outline-none"
                  />
                </div>
                <div>
                  <label htmlFor="host-min-withdrawal" className="block text-xs font-semibold text-slate-700">
                    Min withdrawal (₹)
                  </label>
                  <input
                    id="host-min-withdrawal"
                    type="number"
                    min={1}
                    max={MAX_CONFIGURABLE_LIMIT}
                    step="1"
                    required
                    value={limitMinWithdrawal}
                    onChange={(e) => setLimitMinWithdrawal(e.target.value)}
                    className="mt-1.5 block w-full rounded-xl border border-slate-300 px-3.5 py-2 font-mono text-sm font-bold text-slate-900 tabular-nums focus:border-slate-900 focus:outline-none"
                  />
                </div>
                <div>
                  <label htmlFor="host-max-withdrawal" className="block text-xs font-semibold text-slate-700">
                    Max withdrawal (₹)
                  </label>
                  <input
                    id="host-max-withdrawal"
                    type="number"
                    min={1}
                    max={MAX_CONFIGURABLE_LIMIT}
                    step="1"
                    required
                    value={limitMaxWithdrawal}
                    onChange={(e) => setLimitMaxWithdrawal(e.target.value)}
                    className="mt-1.5 block w-full rounded-xl border border-slate-300 px-3.5 py-2 font-mono text-sm font-bold text-slate-900 tabular-nums focus:border-slate-900 focus:outline-none"
                  />
                </div>
              </div>

              <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
                <p className="text-xs text-slate-500">
                  Active now: Deposit {formatRupees(resolvePaymentLimits(settings).minDeposit)}–{formatRupees(resolvePaymentLimits(settings).maxDeposit)} · Withdraw {formatRupees(resolvePaymentLimits(settings).minWithdrawal)}–{formatRupees(resolvePaymentLimits(settings).maxWithdrawal)}
                </p>
                <button
                  type="submit"
                  disabled={savingLimits}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-50 cursor-pointer"
                >
                  <Check className="h-3.5 w-3.5" aria-hidden="true" />
                  {savingLimits ? 'Saving...' : 'Save Limits'}
                </button>
              </div>
            </form>

            {/* Editable Minesweeper Bet Limits & Mine Probability Controls */}
            <form
              onSubmit={handleSaveMinesSettings}
              className="rounded-2xl border border-slate-200 bg-white p-6"
            >
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-3">
                <div>
                  <h2 className="font-display text-lg font-bold text-slate-900">
                    Minesweeper controls
                  </h2>
                  <p className="mt-0.5 text-xs text-slate-500">
                    Control player min/max bet limits and the probability of hitting a mine on each click.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={handleResetMinesDefaults}
                  className="text-xs font-semibold text-slate-600 hover:text-slate-900 cursor-pointer"
                >
                  Fill defaults
                </button>
              </div>

              {minesError && (
                <div className="mt-4 rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs font-medium text-red-800">
                  {minesError}
                </div>
              )}

              <div className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
                <div>
                  <label htmlFor="host-mines-min-bet" className="block text-xs font-semibold text-slate-700">
                    Min bet (₹)
                  </label>
                  <input
                    id="host-mines-min-bet"
                    type="number"
                    min={1}
                    max={MAX_CONFIGURABLE_LIMIT}
                    step="1"
                    required
                    value={minesMinBet}
                    onChange={(e) => setMinesMinBet(e.target.value)}
                    className="mt-1.5 block w-full rounded-xl border border-slate-300 px-3.5 py-2 font-mono text-sm font-bold text-slate-900 tabular-nums focus:border-slate-900 focus:outline-none"
                  />
                </div>
                <div>
                  <label htmlFor="host-mines-max-bet" className="block text-xs font-semibold text-slate-700">
                    Max bet (₹)
                  </label>
                  <input
                    id="host-mines-max-bet"
                    type="number"
                    min={1}
                    max={MAX_CONFIGURABLE_LIMIT}
                    step="1"
                    required
                    value={minesMaxBet}
                    onChange={(e) => setMinesMaxBet(e.target.value)}
                    className="mt-1.5 block w-full rounded-xl border border-slate-300 px-3.5 py-2 font-mono text-sm font-bold text-slate-900 tabular-nums focus:border-slate-900 focus:outline-none"
                  />
                </div>
                <div className="sm:col-span-2">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-semibold text-slate-700">
                      Mine hit probability
                    </span>
                    <div className="inline-flex rounded-lg border border-slate-200 bg-slate-100 p-0.5 text-[11px] font-semibold">
                      <button
                        type="button"
                        onClick={() => setMinesCustomChanceEnabled(false)}
                        className={`rounded-md px-2.5 py-1 transition-colors cursor-pointer ${
                          !minesCustomChanceEnabled
                            ? 'bg-white text-slate-900 shadow-xs'
                            : 'text-slate-600 hover:text-slate-900'
                        }`}
                      >
                        Fair random
                      </button>
                      <button
                        type="button"
                        onClick={() => setMinesCustomChanceEnabled(true)}
                        className={`rounded-md px-2.5 py-1 transition-colors cursor-pointer ${
                          minesCustomChanceEnabled
                            ? 'bg-slate-900 text-white shadow-xs'
                            : 'text-slate-600 hover:text-slate-900'
                        }`}
                      >
                        Custom %
                      </button>
                    </div>
                  </div>
                  {minesCustomChanceEnabled ? (
                    <div className="mt-2 flex items-center gap-3">
                      <input
                        type="range"
                        min={0}
                        max={100}
                        step={0.5}
                        value={minesHitChance}
                        onChange={(e) => setMinesHitChance(e.target.value)}
                        aria-label="Mine hit probability slider"
                        className="h-2 flex-1 cursor-pointer accent-slate-900"
                      />
                      <div className="relative w-24 shrink-0">
                        <input
                          id="host-mines-hit-chance"
                          type="number"
                          min={0}
                          max={100}
                          step="0.5"
                          required
                          value={minesHitChance}
                          onChange={(e) => setMinesHitChance(e.target.value)}
                          className="block w-full rounded-xl border border-slate-300 py-1.5 pl-3 pr-6 font-mono text-sm font-bold text-slate-900 tabular-nums focus:border-slate-900 focus:outline-none"
                        />
                        <span className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 font-mono text-xs font-bold text-slate-500">
                          %
                        </span>
                      </div>
                    </div>
                  ) : (
                    <p className="mt-2.5 text-xs text-slate-500">
                      Uses exact board odds based on the player&apos;s chosen mine count (3–24 hidden mines).
                    </p>
                  )}
                </div>
              </div>

              <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
                <p className="text-xs text-slate-500">
                  Active now: Bet {formatRupees(resolveMinesLimits(settings).minBet)}–{formatRupees(resolveMinesLimits(settings).maxBet)} · Mine chance:{' '}
                  {typeof settings.minesHitChance === 'number'
                    ? `${settings.minesHitChance}% custom (host-only)`
                    : 'Fair random'}
                </p>
                <button
                  type="submit"
                  disabled={savingMines}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-50 cursor-pointer"
                >
                  <Check className="h-3.5 w-3.5" aria-hidden="true" />
                  {savingMines ? 'Saving...' : 'Save Minesweeper'}
                </button>
              </div>
            </form>

            <div className="grid gap-6 lg:grid-cols-2">
            {/* Add Money (Deposit) Queue */}
            <div className="rounded-2xl border border-slate-200 bg-white p-6">
              <div className="flex items-center justify-between border-b border-slate-100 pb-3">
                <h2 className="font-display text-lg font-bold text-slate-900">Add money requests</h2>
                <span className="font-mono text-xs font-semibold text-amber-700 tabular-nums">
                  {stats.pendingDeposits} pending
                </span>
              </div>

              {deposits.length === 0 ? (
                <p className="py-10 text-center text-sm text-slate-500">No deposit requests yet.</p>
              ) : (
                <div className="mt-3 divide-y divide-slate-100">
                  {deposits.map((dep) => {
                    const pendingReferral =
                      dep.status === 'PENDING'
                        ? referrals.find((r) => r.referredId === dep.playerId && !r.hasDeposited)
                        : null;
                    return (
                    <div key={dep.id} className="py-4">
                      <div className="flex items-start justify-between gap-3">
                        <div>
                          <p className="font-semibold text-slate-900">
                            {dep.playerName} <span className="font-mono text-xs font-normal text-slate-500">({dep.refCode})</span>
                          </p>
                          <p className="mt-0.5 text-xs text-slate-500">
                            {new Date(dep.createdAt).toLocaleString()}
                            {dep.screenshotNote && ` · ${dep.screenshotNote}`}
                          </p>
                          {pendingReferral && (
                            <p className="mt-1.5 inline-flex items-center gap-1 rounded-md bg-emerald-50 px-2 py-0.5 text-[11px] font-semibold text-emerald-800 ring-1 ring-emerald-200">
                              <Gift className="h-3 w-3 text-emerald-600" aria-hidden="true" />
                              1st deposit · Approving pays {formatRupees(pendingReferral.bonusAmount)} bonus to {pendingReferral.referrerName}
                            </p>
                          )}
                        </div>
                        <span className="font-mono text-lg font-bold text-emerald-700 tabular-nums">
                          {formatRupees(dep.amount)}
                        </span>
                      </div>

                      <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
                        <span
                          className={`text-xs font-semibold ${
                            dep.status === 'PENDING'
                              ? 'text-amber-700'
                              : dep.status === 'APPROVED'
                                ? 'text-emerald-700'
                                : 'text-red-700'
                          }`}
                        >
                          {dep.status === 'PENDING' ? 'Awaiting verification' : dep.status === 'APPROVED' ? 'Approved & credited' : 'Rejected'}
                        </span>
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => {
                              setActiveChatPlayerId(dep.playerId);
                              setActiveTab('chat');
                            }}
                            className="rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
                          >
                            View Chat
                          </button>
                          {dep.status === 'PENDING' && (
                            <>
                              <button
                                type="button"
                                disabled={busyId === dep.id}
                                onClick={() => handleDepositDecision(dep.id, 'APPROVE')}
                                className="rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-50 cursor-pointer"
                              >
                                Approve & Credit
                              </button>
                              <button
                                type="button"
                                disabled={busyId === dep.id}
                                onClick={() => handleDepositDecision(dep.id, 'REJECT')}
                                className="rounded-lg border border-red-200 px-3 py-1.5 text-xs font-semibold text-red-700 hover:bg-red-50 disabled:opacity-50 cursor-pointer"
                              >
                                Reject
                              </button>
                            </>
                          )}
                        </div>
                      </div>
                    </div>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Withdrawal Queue */}
            <div className="rounded-2xl border border-slate-200 bg-white p-6">
              <div className="flex items-center justify-between border-b border-slate-100 pb-3">
                <h2 className="font-display text-lg font-bold text-slate-900">Withdrawal requests</h2>
                <span className="font-mono text-xs font-semibold text-slate-700 tabular-nums">
                  {stats.pendingWithdrawals} pending
                </span>
              </div>

              {withdrawals.length === 0 ? (
                <p className="py-10 text-center text-sm text-slate-500">No withdrawal requests yet.</p>
              ) : (
                <div className="mt-3 divide-y divide-slate-100">
                  {withdrawals.map((wd) => (
                    <div key={wd.id} className="py-4">
                      <div className="flex items-start justify-between gap-3">
                        <div>
                          <p className="font-semibold text-slate-900">
                            {wd.playerName} <span className="font-mono text-xs font-normal text-slate-500">({wd.refCode})</span>
                          </p>
                          <p className="mt-0.5 font-mono text-xs text-slate-700">
                            Send to: <strong>{wd.payoutDetails}</strong>
                          </p>
                          <p className="mt-0.5 text-xs text-slate-500">
                            {new Date(wd.createdAt).toLocaleString()}
                          </p>
                        </div>
                        <span className="font-mono text-lg font-bold text-slate-900 tabular-nums">
                          {formatRupees(wd.amount)}
                        </span>
                      </div>

                      <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
                        <span
                          className={`text-xs font-semibold ${
                            wd.status === 'PENDING'
                              ? 'text-amber-700'
                              : wd.status === 'APPROVED'
                                ? 'text-emerald-700'
                                : 'text-red-700'
                          }`}
                        >
                          {wd.status === 'PENDING' ? 'Pending payout' : wd.status === 'APPROVED' ? 'Marked paid' : 'Rejected & refunded'}
                        </span>
                        {wd.status === 'PENDING' && (
                          <div className="flex items-center gap-2">
                            <button
                              type="button"
                              disabled={busyId === wd.id}
                              onClick={() => handleWithdrawalDecision(wd.id, 'APPROVE')}
                              className="rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-50 cursor-pointer"
                            >
                              Mark Paid
                            </button>
                            <button
                              type="button"
                              disabled={busyId === wd.id}
                              onClick={() => handleWithdrawalDecision(wd.id, 'REJECT')}
                              className="rounded-lg border border-red-200 px-3 py-1.5 text-xs font-semibold text-red-700 hover:bg-red-50 disabled:opacity-50 cursor-pointer"
                            >
                              Reject & Refund
                            </button>
                          </div>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
            </div>
          </section>
        )}

        {/* CHAT TAB */}
        {activeTab === 'chat' && (
          <section className="mt-8 grid h-[calc(100dvh-220px)] min-h-[520px] max-h-[720px] grid-rows-[minmax(0,1fr)] overflow-hidden rounded-2xl border border-slate-200 bg-white md:grid-cols-12">
            {/* Conversation list */}
            <aside
              className={`min-h-0 flex-col overflow-hidden border-slate-200 md:col-span-4 md:flex md:border-r ${
                activeChatPlayer ? 'hidden' : 'flex'
              }`}
            >
              <div className="flex shrink-0 items-center justify-between gap-2 border-b border-slate-100 px-4 py-3">
                <span className="text-xs font-semibold text-slate-600">
                  Players ({chatPlayers.length})
                </span>
                <button
                  type="button"
                  onClick={() => void handleToggleGlobalAutoReply()}
                  title="Toggle automatic replies across support chat"
                  className={`rounded-md border px-2 py-1 text-[11px] font-semibold transition-colors cursor-pointer ${
                    settings.supportAutoReply !== false
                      ? 'border-emerald-200 bg-emerald-50 text-emerald-700 hover:bg-emerald-100'
                      : 'border-slate-200 bg-slate-100 text-slate-600 hover:bg-slate-200'
                  }`}
                >
                  Auto-Reply: {settings.supportAutoReply !== false ? 'ON' : 'OFF'}
                </button>
              </div>
              <div className="min-h-0 flex-1 divide-y divide-slate-100 overflow-y-auto">
                {chatPlayers.length === 0 ? (
                  <p className="px-4 py-8 text-center text-sm text-slate-500">No players yet.</p>
                ) : (
                  chatPlayers.map((p) => {
                    const thread = messagesByPlayer[p.id] ?? [];
                    const last = thread[thread.length - 1];
                    const selected = activeChatPlayerId === p.id;
                    return (
                      <button
                        key={p.id}
                        type="button"
                        onClick={() => setActiveChatPlayerId(p.id)}
                        className={`flex w-full items-start justify-between gap-2 px-4 py-3.5 text-left transition-colors cursor-pointer ${
                          selected ? 'bg-slate-900 text-white' : 'hover:bg-slate-50'
                        }`}
                      >
                        <div className="min-w-0">
                          <div className="flex items-center gap-2">
                            <span className="truncate text-sm font-semibold">{p.name}</span>
                            <span className={`font-mono text-[11px] ${selected ? 'text-slate-300' : 'text-slate-500'}`}>
                              {formatRupees(p.balance)}
                            </span>
                          </div>
                          <p className={`mt-0.5 truncate text-xs ${selected ? 'text-slate-300' : 'text-slate-500'}`}>
                            {last ? (last.text || 'Screenshot attached') : 'No messages yet'}
                          </p>
                        </div>
                        {p.unreadByHost > 0 && (
                          <span className="shrink-0 font-mono text-xs font-bold text-emerald-500 tabular-nums">
                            {p.unreadByHost} new
                          </span>
                        )}
                      </button>
                    );
                  })
                )}
              </div>
            </aside>

            {/* Active thread */}
            <div
              className={`min-h-0 flex-col overflow-hidden md:col-span-8 md:flex ${
                activeChatPlayer ? 'flex' : 'hidden'
              }`}
            >
              {activeChatPlayer ? (
                <>
                  <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-slate-200 px-4 py-3">
                    <div className="flex min-w-0 items-center gap-2">
                      <button
                        type="button"
                        onClick={() => setActiveChatPlayerId(null)}
                        aria-label="Back to player list"
                        className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-slate-200 text-slate-600 hover:bg-slate-50 md:hidden cursor-pointer"
                      >
                        <ArrowLeft className="h-4 w-4" aria-hidden="true" />
                      </button>
                      <div className="min-w-0">
                        <h2 className="truncate text-base font-bold text-slate-900">{activeChatPlayer.name}</h2>
                        <p className="truncate text-xs text-slate-500">
                          <span className="font-mono">{activeChatPlayer.refCode}</span> · Balance:{' '}
                          <span className="font-mono font-semibold text-slate-900 tabular-nums">
                            {formatRupees(activeChatPlayer.balance)}
                          </span>{' '}
                          · {activeChatPlayer.online ? 'Online' : 'Offline'}
                        </p>
                      </div>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      {settings.supportAutoReply !== false && (
                        <button
                          type="button"
                          onClick={() => void handleTogglePlayerAutoReply(activeChatPlayer)}
                          className={`rounded-lg border px-2.5 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                            activeChatPlayer.autoReplyPaused
                              ? 'border-amber-200 bg-amber-50 text-amber-800 hover:bg-amber-100'
                              : 'border-emerald-200 bg-emerald-50 text-emerald-700 hover:bg-emerald-100'
                          }`}
                        >
                          {activeChatPlayer.autoReplyPaused ? 'Auto Paused · Resume' : 'Auto Active'}
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => setSelectedPlayerId(activeChatPlayer.id)}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 whitespace-nowrap cursor-pointer"
                      >
                        <Wallet className="h-3.5 w-3.5" aria-hidden="true" />
                        Adjust Balance
                      </button>
                    </div>
                  </div>
                  <div className="min-h-0 flex-1 overflow-hidden">
                    <ChatThread
                      messages={messagesByPlayer[activeChatPlayer.id] ?? []}
                      viewerRole="host"
                      placeholder={`Reply to ${activeChatPlayer.name}...`}
                      emptyText="No messages in this conversation yet."
                      onSend={handleHostSendChat}
                    />
                  </div>
                </>
              ) : (
                <div className="flex flex-1 items-center justify-center p-6 text-center text-sm text-slate-500">
                  Select a player from the left to view screenshots and reply in real time.
                </div>
              )}
            </div>
          </section>
        )}

        {/* LEADERBOARD & OFFLINE STANDINGS TAB */}
        {activeTab === 'leaderboard' && (
          <section className="mt-8 grid gap-6 lg:grid-cols-2">
            {/* Verified Online Leaderboard Moderation */}
            <div className="rounded-2xl border border-slate-200 bg-white p-6">
              <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-100 pb-4">
                <div>
                  <h2 className="font-display text-lg font-bold text-slate-900">Verified online leaderboard</h2>
                  <p className="mt-0.5 text-xs text-slate-500">
                    {settings.leaderboardSeasonResetAt
                      ? `Current season started ${new Date(settings.leaderboardSeasonResetAt).toLocaleString()}`
                      : 'Showing all-time real online games & payouts'}
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  {settings.leaderboardSeasonResetAt && (
                    <button
                      type="button"
                      onClick={handleClearSeason}
                      className="rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
                    >
                      Show All-Time
                    </button>
                  )}
                  {confirmSeasonReset ? (
                    <div className="inline-flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={handleResetSeason}
                        className="rounded-lg bg-amber-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-amber-700 cursor-pointer"
                      >
                        Confirm Reset
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmSeasonReset(false)}
                        className="rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs text-slate-600 hover:bg-slate-50 cursor-pointer"
                      >
                        Cancel
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setConfirmSeasonReset(true)}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-amber-300 bg-amber-50 px-3 py-1.5 text-xs font-semibold text-amber-800 hover:bg-amber-100 cursor-pointer"
                    >
                      <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                      Reset Season
                    </button>
                  )}
                </div>
              </div>

              <p className="mt-3 text-xs text-slate-500">
                Hide spam, duplicate, or blocked players from the public leaderboard, or reset the board for a new season without touching wallet balances or account history.
              </p>

              {players.filter((p) => p.bestScore > 0 || p.wonCount > 0 || p.hiddenFromLeaderboard).length === 0 ? (
                <p className="py-10 text-center text-sm text-slate-500">
                  No verified online player scores yet.
                </p>
              ) : (
                <div className="mt-4 divide-y divide-slate-100">
                  {players
                    .filter((p) => p.bestScore > 0 || p.wonCount > 0 || p.hiddenFromLeaderboard)
                    .sort((a, b) => b.bestScore - a.bestScore || b.wonCount - a.wonCount)
                    .map((p) => (
                      <div key={p.id} className="flex items-center justify-between gap-3 py-3">
                        <div className="min-w-0">
                          <div className="flex items-center gap-2">
                            <span className={`font-semibold ${p.hiddenFromLeaderboard ? 'text-slate-400 line-through' : 'text-slate-900'}`}>
                              {p.name}
                            </span>
                            <span className="font-mono text-xs text-slate-500">@{p.loginId}</span>
                          </div>
                          <div className="mt-0.5 text-xs text-slate-500 tabular-nums">
                            Best: <strong className="font-mono text-slate-800">{p.bestScore}</strong> · Wins:{' '}
                            <strong className="font-mono text-slate-800">{p.wonCount}</strong>
                            {p.hiddenFromLeaderboard ? ' · Hidden from public board' : ''}
                          </div>
                        </div>

                        <button
                          type="button"
                          disabled={busyId === p.id}
                          onClick={() => handleToggleLeaderboardHide(p)}
                          className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-semibold whitespace-nowrap shrink-0 cursor-pointer ${
                            p.hiddenFromLeaderboard
                              ? 'border-emerald-300 bg-emerald-50 text-emerald-800 hover:bg-emerald-100'
                              : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                          }`}
                        >
                          {p.hiddenFromLeaderboard ? (
                            <>
                              <Eye className="h-3.5 w-3.5" aria-hidden="true" />
                              Show
                            </>
                          ) : (
                            <>
                              <EyeOff className="h-3.5 w-3.5" aria-hidden="true" />
                              Hide
                            </>
                          )}
                        </button>
                      </div>
                    ))}
                </div>
              )}
            </div>

            {/* Separate Offline / Manual Standings CRUD */}
            <div className="rounded-2xl border border-slate-200 bg-white p-6">
              <div className="border-b border-slate-100 pb-4">
                <h2 className="font-display text-lg font-bold text-slate-900">Offline / manual standings</h2>
                <p className="mt-0.5 text-xs text-slate-500">
                  Shown separately on the player page and clearly labeled as manually entered (not verified online payouts).
                </p>
              </div>

              <form onSubmit={handleSaveManualStanding} className="mt-4 grid gap-3 sm:grid-cols-12">
                <div className="sm:col-span-5">
                  <label htmlFor="manual-name" className="block text-xs font-semibold text-slate-700">Name</label>
                  <input
                    id="manual-name"
                    type="text"
                    value={manualName}
                    onChange={(e) => setManualName(e.target.value)}
                    placeholder="Player name"
                    maxLength={32}
                    className="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-emerald-600 focus:outline-none"
                  />
                </div>
                <div className="sm:col-span-3">
                  <label htmlFor="manual-score" className="block text-xs font-semibold text-slate-700">Score</label>
                  <input
                    id="manual-score"
                    type="number"
                    min={0}
                    max={10000}
                    value={manualScore}
                    onChange={(e) => setManualScore(e.target.value)}
                    placeholder="e.g. 20"
                    className="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm text-slate-900 tabular-nums focus:border-emerald-600 focus:outline-none"
                  />
                </div>
                <div className="sm:col-span-4">
                  <label htmlFor="manual-wins" className="block text-xs font-semibold text-slate-700">Wins</label>
                  <input
                    id="manual-wins"
                    type="number"
                    min={0}
                    max={1000}
                    value={manualWins}
                    onChange={(e) => setManualWins(e.target.value)}
                    className="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm text-slate-900 tabular-nums focus:border-emerald-600 focus:outline-none"
                  />
                </div>
                <div className="sm:col-span-8">
                  <label htmlFor="manual-note" className="block text-xs font-semibold text-slate-700">Note (optional)</label>
                  <input
                    id="manual-note"
                    type="text"
                    value={manualNote}
                    onChange={(e) => setManualNote(e.target.value)}
                    placeholder="e.g. Weekend offline match"
                    maxLength={60}
                    className="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-emerald-600 focus:outline-none"
                  />
                </div>
                <div className="flex items-end gap-2 sm:col-span-4">
                  <button
                    type="submit"
                    className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-lg bg-slate-900 px-3 py-2 text-xs font-semibold text-white hover:bg-slate-800 cursor-pointer"
                  >
                    <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                    {editingManualId ? 'Update' : 'Add Entry'}
                  </button>
                  {editingManualId && (
                    <button
                      type="button"
                      onClick={resetManualForm}
                      className="rounded-lg border border-slate-200 px-2.5 py-2 text-xs text-slate-600 hover:bg-slate-50 cursor-pointer"
                    >
                      Cancel
                    </button>
                  )}
                </div>
              </form>

              {manualStandings.length === 0 ? (
                <p className="py-8 text-center text-sm text-slate-500">
                  No offline/manual entries yet.
                </p>
              ) : (
                <div className="mt-5 divide-y divide-slate-100">
                  {manualStandings.map((entry, idx) => (
                    <div key={entry.id} className="flex items-center justify-between gap-3 py-3">
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <span className="font-mono text-xs text-slate-400 tabular-nums">#{idx + 1}</span>
                          <span className="truncate font-semibold text-slate-900">{entry.name}</span>
                        </div>
                        <p className="mt-0.5 text-xs text-slate-500 tabular-nums">
                          Score: <strong className="font-mono text-slate-800">{entry.bestScore}</strong> · Wins:{' '}
                          <strong className="font-mono text-slate-800">{entry.wins}</strong>
                          {entry.note ? ` · ${entry.note}` : ''}
                        </p>
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          aria-label={`Edit ${entry.name}`}
                          onClick={() => {
                            setEditingManualId(entry.id);
                            setManualName(entry.name);
                            setManualScore(String(entry.bestScore));
                            setManualWins(String(entry.wins));
                            setManualNote(entry.note || '');
                          }}
                          className="rounded-lg border border-slate-200 p-1.5 text-slate-600 hover:bg-slate-50 hover:text-slate-900 cursor-pointer"
                        >
                          <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                        </button>
                        <button
                          type="button"
                          aria-label={`Delete ${entry.name}`}
                          onClick={() => handleDeleteManualStanding(entry.id)}
                          className="rounded-lg border border-red-200 p-1.5 text-red-600 hover:bg-red-50 cursor-pointer"
                        >
                          <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </section>
        )}

        {/* REFERRALS TAB */}
        {activeTab === 'referrals' && (
          <section className="mt-8 space-y-6">
            <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
              <div className="rounded-2xl border border-slate-200 bg-white p-5">
                <div className="text-xs font-medium text-slate-500">Total Referrals</div>
                <div className="mt-1 font-mono text-3xl font-bold text-slate-900 tabular-nums">
                  {referrals.length}
                </div>
              </div>
              <div className="rounded-2xl border border-slate-200 bg-white p-5">
                <div className="text-xs font-medium text-slate-500">Deposited (Eligible)</div>
                <div className="mt-1 font-mono text-3xl font-bold text-emerald-700 tabular-nums">
                  {referrals.filter((r) => r.hasDeposited).length}
                </div>
              </div>
              <div className="rounded-2xl border border-slate-200 bg-white p-5">
                <div className="text-xs font-medium text-slate-500">Waiting for 1st Deposit</div>
                <div className="mt-1 font-mono text-3xl font-bold text-amber-700 tabular-nums">
                  {referrals.filter((r) => !r.hasDeposited).length}
                </div>
              </div>
              <div className="rounded-2xl border border-emerald-200 bg-emerald-50 p-5">
                <div className="text-xs font-medium text-emerald-800">Total Bonus Paid</div>
                <div className="mt-1 font-mono text-3xl font-bold text-emerald-700 tabular-nums">
                  {formatRupees(
                    referrals.reduce((sum, r) => (r.bonusCredited ? sum + r.bonusAmount : sum), 0)
                  )}
                </div>
              </div>
            </div>

            <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 px-6 py-4">
                <div>
                  <h2 className="flex items-center gap-2 font-display text-lg font-bold text-slate-900">
                    <Gift className="h-5 w-5 text-emerald-600" aria-hidden="true" />
                    Referral Tracking ({formatRupees(REFERRAL_BONUS_AMOUNT)} / 1st deposit)
                  </h2>
                  <p className="mt-0.5 text-xs text-slate-500">
                    Shows who invited each player, whether they deposited, and when the {formatRupees(REFERRAL_BONUS_AMOUNT)} bonus was credited.
                  </p>
                </div>
              </div>

              {referrals.length === 0 ? (
                <p className="py-12 text-center text-sm text-slate-500">
                  No player referrals recorded yet.
                </p>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full min-w-[760px] text-left text-sm">
                    <thead>
                      <tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold uppercase tracking-wide text-slate-500">
                        <th className="px-5 py-3">Referred By (Referrer)</th>
                        <th className="px-5 py-3">New Player (Referred)</th>
                        <th className="px-5 py-3">First Deposit</th>
                        <th className="px-5 py-3">₹{REFERRAL_BONUS_AMOUNT} Bonus Status</th>
                        <th className="px-5 py-3">Joined</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {referrals.map((ref) => (
                        <tr key={ref.id} className="hover:bg-slate-50/70">
                          <td className="px-5 py-3.5">
                            <p className="font-semibold text-slate-900">{ref.referrerName}</p>
                            <p className="font-mono text-xs text-slate-500">
                              {ref.referrerRefCode}
                              {ref.referrerPhone ? ` · +91 ${ref.referrerPhone}` : ` · @${ref.referrerLoginId}`}
                            </p>
                          </td>
                          <td className="px-5 py-3.5">
                            <p className="font-semibold text-slate-900">{ref.referredName}</p>
                            <p className="font-mono text-xs text-slate-500">
                              {ref.referredPhone ? `+91 ${ref.referredPhone}` : `@${ref.referredLoginId}`}
                            </p>
                          </td>
                          <td className="px-5 py-3.5">
                            {ref.hasDeposited ? (
                              <div>
                                <span className="inline-block rounded-md bg-emerald-50 px-2 py-0.5 text-xs font-bold text-emerald-700 ring-1 ring-emerald-200">
                                  Deposited {ref.firstDepositAmount ? formatRupees(ref.firstDepositAmount) : ''}
                                </span>
                                {ref.firstDepositAt && (
                                  <p className="mt-0.5 text-[11px] text-slate-500">
                                    {new Date(ref.firstDepositAt).toLocaleString()}
                                  </p>
                                )}
                              </div>
                            ) : (
                              <span className="inline-block rounded-md bg-amber-50 px-2 py-0.5 text-xs font-bold text-amber-800 ring-1 ring-amber-200">
                                Not Deposited Yet
                              </span>
                            )}
                          </td>
                          <td className="px-5 py-3.5">
                            {ref.bonusCredited ? (
                              <div>
                                <span className="font-mono text-sm font-bold text-emerald-700">
                                  +{formatRupees(ref.bonusAmount)} Paid
                                </span>
                                {ref.bonusCreditedAt && (
                                  <p className="text-[11px] text-slate-500">
                                    {new Date(ref.bonusCreditedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                                  </p>
                                )}
                              </div>
                            ) : (
                              <span className="text-xs font-semibold text-slate-500">
                                Waiting for deposit
                              </span>
                            )}
                          </td>
                          <td className="px-5 py-3.5 text-xs text-slate-500 whitespace-nowrap">
                            {new Date(ref.createdAt).toLocaleDateString([], { month: 'short', day: 'numeric', year: 'numeric' })}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </section>
        )}

        {/* LIVE FEED TAB */}
        {activeTab === 'feed' && (
          <section className="mt-8 rounded-2xl border border-slate-200 bg-white p-6">
            <div className="flex items-center justify-between gap-2 border-b border-slate-100 pb-3">
              <h2 className="font-display text-lg font-bold text-slate-900">Chronological activity</h2>
              {feed.length > 0 && (
                <button
                  type="button"
                  onClick={async () => {
                    if (!hostToken) return;
                    await fetch('/api/host/clear-feed', {
                      method: 'POST',
                      headers: { Authorization: `Bearer ${hostToken}` },
                    });
                  }}
                  className="text-xs font-medium text-slate-500 hover:text-slate-900 cursor-pointer"
                >
                  Clear Feed
                </button>
              )}
            </div>

            {feed.length === 0 ? (
              <p className="py-10 text-center text-sm text-slate-500">
                Activity and live score events will appear here automatically.
              </p>
            ) : (
              <div className="mt-2 divide-y divide-slate-100">
                {feed.map((item) => (
                  <div key={item.id} className="flex items-start justify-between gap-4 py-3 text-sm">
                    <div className="flex items-start gap-2">
                      {item.type === 'RUN_STARTED' && <Play className="mt-0.5 h-3.5 w-3.5 shrink-0 text-sky-600" aria-hidden="true" />}
                      <div>
                        <p className="text-slate-800">{item.message}</p>
                        <p className="mt-0.5 text-xs text-slate-500 font-mono">{item.refCode}</p>
                      </div>
                    </div>
                    <span className="shrink-0 font-mono text-xs text-slate-500 tabular-nums">
                      {new Date(item.timestamp).toLocaleTimeString([], {
                        hour: '2-digit',
                        minute: '2-digit',
                        second: '2-digit',
                      })}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </section>
        )}
      </main>

      {/* Player Details & Manual Balance Adjust Modal */}
      {selectedPlayer && (
        <div className="fixed inset-0 z-50 flex items-center justify-center overflow-y-auto bg-slate-900/60 p-4 backdrop-blur-xs">
          <div
            role="dialog"
            aria-modal="true"
            className="animate-modal-in my-auto w-full max-w-lg rounded-2xl border border-slate-200 bg-white p-6 shadow-xl"
          >
            <div className="flex items-start justify-between gap-4 border-b border-slate-100 pb-4">
              <div>
                <h2 className="font-display text-xl font-bold text-slate-900">{selectedPlayer.name}</h2>
                <p className="mt-0.5 text-xs text-slate-500">
                  <span className="font-mono">@{selectedPlayer.loginId}</span>
                  {' · '}
                  <span className="font-mono">{selectedPlayer.refCode}</span>
                  {' · '}Balance:{' '}
                  <span className="font-mono font-bold text-emerald-700 tabular-nums">
                    {formatRupees(selectedPlayer.balance)}
                  </span>
                  {' · '}Best:{' '}
                  <span className="font-mono font-semibold text-slate-900 tabular-nums">{selectedPlayer.bestScore}</span>
                </p>
              </div>
              <button
                type="button"
                aria-label="Close player details"
                onClick={() => setSelectedPlayerId(null)}
                className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-900 cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form onSubmit={handleAdjustBalance} className="mt-4 rounded-xl border border-slate-200 bg-slate-50 p-4">
              <p className="text-xs font-semibold text-slate-800">Manual balance adjustment</p>
              <p className="mt-0.5 text-xs text-slate-500">Enter a positive number to add or negative (e.g. -10) to deduct.</p>
              <div className="mt-3 grid gap-2 sm:grid-cols-3">
                <input
                  type="number"
                  step="0.5"
                  value={adjustAmount}
                  onChange={(e) => setAdjustAmount(e.target.value)}
                  placeholder="e.g. 50 or -10"
                  className="rounded-lg border border-slate-300 bg-white px-3 py-2 font-mono text-sm tabular-nums focus:border-slate-900 focus:outline-none"
                />
                <input
                  type="text"
                  value={adjustNote}
                  onChange={(e) => setAdjustNote(e.target.value)}
                  placeholder="Note (optional)"
                  className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm focus:border-slate-900 focus:outline-none sm:col-span-2"
                />
              </div>
              <button
                type="submit"
                disabled={busyId === selectedPlayer.id}
                className="mt-3 rounded-lg bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-50 cursor-pointer"
              >
                Update Balance
              </button>
            </form>

            <form onSubmit={handleSetPlayerPassword} className="mt-4 rounded-xl border border-slate-200 bg-slate-50 p-4">
              <p className="text-xs font-semibold text-slate-800">Set / reset player password</p>
              <p className="mt-0.5 text-xs text-slate-500">Use at least 6 characters. Helps recover an account or set a password for an older account.</p>
              <div className="mt-3 flex flex-wrap gap-2">
                <input
                  type="password"
                  value={playerNewPassword}
                  onChange={(e) => setPlayerNewPassword(e.target.value)}
                  placeholder="New password (min 6 chars)"
                  minLength={6}
                  maxLength={128}
                  className="min-w-0 flex-1 rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm focus:border-slate-900 focus:outline-none"
                />
                <button
                  type="submit"
                  disabled={busyId === selectedPlayer.id || playerNewPassword.length < 6}
                  className="rounded-lg bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-50 cursor-pointer"
                >
                  Save Password
                </button>
              </div>
            </form>

            <h3 className="mt-5 text-sm font-semibold text-slate-900">Run history</h3>
            <div className="mt-2 max-h-60 divide-y divide-slate-100 overflow-y-auto">
              {selectedPlayer.runs.length === 0 ? (
                <p className="py-6 text-center text-sm text-slate-500">No completed runs recorded yet.</p>
              ) : (
                selectedPlayer.runs.map((run) => (
                  <div key={run.id} className="flex items-center justify-between py-2.5 text-sm">
                    <div>
                      <div className="font-mono font-semibold text-slate-900 tabular-nums">
                        {run.score} / {run.targetPillars} pillars
                      </div>
                      <div className="text-xs text-slate-500">
                        Entry {formatRupees(run.entryAmount)} · {new Date(run.endedAt).toLocaleString()}
                      </div>
                    </div>
                    <span className={`text-xs font-semibold ${run.won ? 'text-emerald-700' : 'text-slate-600'}`}>
                      {run.won ? `Won ${formatRupees(run.prizeAmount)}` : 'Missed'}
                    </span>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}

      {/* Change passcode modal */}
      {showPasscodeModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4 backdrop-blur-xs">
          <form
            onSubmit={handleChangePasscode}
            role="dialog"
            aria-modal="true"
            className="animate-modal-in w-full max-w-sm rounded-2xl border border-slate-200 bg-white p-6 shadow-xl"
          >
            <h2 className="font-display text-xl font-bold text-slate-900">Change host passcode</h2>
            <p className="mt-1 text-sm text-slate-600">Use at least 4 characters.</p>
            <input
              type="password"
              value={newPasscode}
              onChange={(e) => setNewPasscode(e.target.value)}
              placeholder="New passcode"
              minLength={4}
              required
              autoFocus
              className="mt-4 block w-full rounded-xl border border-slate-300 px-4 py-2.5 text-sm text-slate-900 focus:border-slate-900 focus:outline-none"
            />
            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => {
                  setShowPasscodeModal(false);
                  setNewPasscode('');
                }}
                className="rounded-lg px-4 py-2 text-sm font-semibold text-slate-600 hover:bg-slate-100 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="rounded-lg bg-slate-900 px-4 py-2 text-sm font-semibold text-white hover:bg-slate-800 cursor-pointer"
              >
                Save Passcode
              </button>
            </div>
          </form>
        </div>
      )}
      {/* Android apps (Player & Host) modal */}
      {showAppsModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4 backdrop-blur-xs">
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="android-apps-title"
            className="animate-modal-in w-full max-w-lg rounded-2xl border border-slate-200 bg-white p-6 shadow-xl"
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <h2
                  id="android-apps-title"
                  className="font-display text-xl font-bold text-slate-900"
                >
                  Separate Android Apps (Player & Host)
                </h2>
                <p className="mt-1 text-sm text-slate-600">
                  Download each ready-to-build Android project to compile real .apk files.
                </p>
              </div>
              <button
                type="button"
                aria-label="Close Android apps modal"
                onClick={() => setShowAppsModal(false)}
                className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700 cursor-pointer"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>

            <div className="mt-5 grid gap-3 sm:grid-cols-2">
              <div className="rounded-xl border border-emerald-200 bg-emerald-50/50 p-4">
                <div className="flex items-center gap-2.5">
                  <img
                    src="/icons/player-192.png"
                    alt="SkyPillar Player app icon"
                    className="h-10 w-10 rounded-xl border border-emerald-200 object-cover"
                  />
                  <div>
                    <p className="text-sm font-bold text-slate-900">Player APK Project</p>
                    <p className="font-mono text-[11px] text-slate-500">com.skypillar.player</p>
                  </div>
                </div>
                <p className="mt-3 text-xs leading-relaxed text-slate-600">
                  Opens Player lobby & Minesweeper with native GPay, PhonePe, Paytm UPI intents and screenshot upload picker.
                </p>
                <button
                  type="button"
                  disabled={downloadingTarget !== null}
                  onClick={() => handleDownloadAndroidProject('player')}
                  className="mt-4 inline-flex w-full items-center justify-center gap-1.5 rounded-lg bg-emerald-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-60 cursor-pointer"
                >
                  <Download className="h-3.5 w-3.5" aria-hidden="true" />
                  {downloadingTarget === 'player' ? 'Downloading...' : 'Download Player (.zip)'}
                </button>
              </div>

              <div className="rounded-xl border border-slate-200 bg-slate-50 p-4">
                <div className="flex items-center gap-2.5">
                  <img
                    src="/icons/host-192.png"
                    alt="SkyPillar Host app icon"
                    className="h-10 w-10 rounded-xl border border-slate-200 object-cover"
                  />
                  <div>
                    <p className="text-sm font-bold text-slate-900">Host APK Project</p>
                    <p className="font-mono text-[11px] text-slate-500">com.skypillar.host</p>
                  </div>
                </div>
                <p className="mt-3 text-xs leading-relaxed text-slate-600">
                  Dedicated private admin app that opens the Host Console directly with its own dark navy launcher icon.
                </p>
                <button
                  type="button"
                  disabled={downloadingTarget !== null}
                  onClick={() => handleDownloadAndroidProject('host')}
                  className="mt-4 inline-flex w-full items-center justify-center gap-1.5 rounded-lg bg-slate-900 px-3.5 py-2 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-60 cursor-pointer"
                >
                  <Download className="h-3.5 w-3.5" aria-hidden="true" />
                  {downloadingTarget === 'host' ? 'Downloading...' : 'Download Host (.zip)'}
                </button>
              </div>
            </div>

            <div className="mt-4 rounded-xl border border-slate-200 bg-slate-50 p-3.5 text-xs leading-relaxed text-slate-600">
              <p className="font-semibold text-slate-900">How to get the .apk files</p>
              <p className="mt-1">
                Unzip and push each folder to GitHub — the included workflow compiles{' '}
                <span className="font-mono text-slate-800">app-debug.apk</span> automatically in the{' '}
                <span className="font-semibold text-slate-800">Actions</span> tab in about 2 minutes. Or open in Android Studio and select{' '}
                <span className="font-semibold text-slate-800">Build → Build APK(s)</span>.
              </p>
              <p className="mt-2">
                For instant installation without compiling, tap{' '}
                <span className="font-semibold text-slate-800">Install App</span> on the player page or{' '}
                <span className="font-semibold text-slate-800">Install Host App</span> here.
              </p>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

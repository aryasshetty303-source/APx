import { FormEvent, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowRight,
  ArrowUpRight,
  Eye,
  EyeOff,
  Gift,
  Lock,
  LogOut,
  MessageSquare,
  Play,
  Plus,
  RefreshCw,
  ShieldCheck,
  Trophy,
  Wallet,
  X,
} from 'lucide-react';
import {
  BET_STEP,
  HIGH_STAKES_MAX_BET,
  HOST_PHONE,
  MAX_DEPOSIT,
  MAX_PILLARS,
  MAX_WITHDRAWAL,
  MIN_BET,
  MIN_DEPOSIT,
  MIN_PILLARS,
  MIN_WITHDRAWAL,
  PILLAR_MULTIPLIER_STEP,
  REFERRAL_BONUS_AMOUNT,
  STANDARD_MAX_BET,
  STANDARD_PILLARS,
  calculatePrizeForSelection,
  calculateProfitForSelection,
  formatRupees,
  getMultiplierForPillars,
  isHighStakesBet,
  isValidBetAmount,
  isValidPillarCount,
  normalizeIndianPhone,
  resolvePaymentLimits,
  roundMoney,
} from '../../shared/types.ts';
import type {
  ChatMessage,
  DepositRequest,
  GameSettings,
  LeaderboardEntry,
  ManualStandingEntry,
  PlayerRecord,
  PlayerReferralSummary,
  RunRecord,
  WalletTransaction,
  WithdrawalRequest,
} from '../../shared/types.ts';
import { ChatThread } from '../components/ChatThread.tsx';
import { FlappyBirdCanvas } from '../components/FlappyBirdCanvas.tsx';
import { PWAInstallButton } from '../components/PWAInstallButton.tsx';
import { ReferralModal } from '../components/ReferralModal.tsx';
import { StatusLabel } from '../components/StatusLabel.tsx';
import { WalletModal } from '../components/WalletModal.tsx';
import type { WalletTab } from '../components/WalletModal.tsx';

const TOKEN_STORAGE_KEY = 'skypillar_player_token';
const STANDARD_PRESETS = [5, 10, 15, 25, 50, 100];
const HIGH_STAKES_PRESETS = [105, 125, 150, 200, 300, 500];
const PILLAR_PRESETS = [7, 10, 12, 15, 20, 25, 30];

function snapBetAmount(raw: number): number {
  if (!Number.isFinite(raw)) return MIN_BET;
  const clamped = Math.max(MIN_BET, Math.min(HIGH_STAKES_MAX_BET, raw));
  return Math.max(MIN_BET, Math.min(HIGH_STAKES_MAX_BET, Math.round(clamped / BET_STEP) * BET_STEP));
}

function snapPillarCount(raw: number): number {
  if (!Number.isFinite(raw)) return STANDARD_PILLARS;
  return Math.max(MIN_PILLARS, Math.min(MAX_PILLARS, Math.round(raw)));
}


export function PlayerPage() {
  const [token, setToken] = useState<string | null>(() => localStorage.getItem(TOKEN_STORAGE_KEY));
  const [player, setPlayer] = useState<PlayerRecord | null>(null);
  const [leaderboard, setLeaderboard] = useState<LeaderboardEntry[]>([]);
  const [manualStandings, setManualStandings] = useState<ManualStandingEntry[]>([]);
  const [settings, setSettings] = useState<GameSettings>({
    signupsOpen: true,
    minDeposit: MIN_DEPOSIT,
    maxDeposit: MAX_DEPOSIT,
    minWithdrawal: MIN_WITHDRAWAL,
    maxWithdrawal: MAX_WITHDRAWAL,
  });
  const paymentLimits = resolvePaymentLimits(settings);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Wallet & chat state
  const [transactions, setTransactions] = useState<WalletTransaction[]>([]);
  const [deposits, setDeposits] = useState<DepositRequest[]>([]);
  const [withdrawals, setWithdrawals] = useState<WithdrawalRequest[]>([]);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [referralSummary, setReferralSummary] = useState<PlayerReferralSummary | null>(null);
  const [referralOpen, setReferralOpen] = useState(false);
  const [walletOpen, setWalletOpen] = useState(false);
  const [walletTab, setWalletTab] = useState<WalletTab>('overview');
  const [walletSuggestedDeposit, setWalletSuggestedDeposit] = useState<number | undefined>(undefined);
  const [chatOpen, setChatOpen] = useState(false);

  // Mobile Number + Password auth state (1 unique account per mobile number)
  const [authMode, setAuthMode] = useState<'login' | 'signup'>('login');
  const [phoneInput, setPhoneInput] = useState('');
  const [passwordInput, setPasswordInput] = useState('');
  const [confirmPasswordInput, setConfirmPasswordInput] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [referralCodeInput, setReferralCodeInput] = useState(() => {
    if (typeof window === 'undefined') return '';
    return new URLSearchParams(window.location.search).get('ref')?.trim().toUpperCase().slice(0, 16) || '';
  });
  const [nameInput, setNameInput] = useState('');
  const [submitting, setSubmitting] = useState(false);

  // Inline bet & pillar selection inside dashboard
  const [selectedBet, setSelectedBet] = useState(MIN_BET);
  const [selectedPillars, setSelectedPillars] = useState(STANDARD_PILLARS);

  // Active game state
  const [gameMode, setGameMode] = useState<'ready' | 'countdown' | 'playing' | 'ended'>('ready');
  const [lastRun, setLastRun] = useState<RunRecord | null>(null);
  const [showWinPopup, setShowWinPopup] = useState(false);
  const [muted, setMuted] = useState(false);
  const [blockedNotice, setBlockedNotice] = useState<string | null>(null);

  const wsRef = useRef<WebSocket | null>(null);
  const activeRunIdRef = useRef<string | null>(null);
  const pendingStartRef = useRef(false);
  const reconnectTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const chatOpenRef = useRef(chatOpen);
  chatOpenRef.current = chatOpen;

  // Load initial leaderboard and restore player session
  useEffect(() => {
    let cancelled = false;
    async function bootstrap() {
      try {
        if (token) {
          const res = await fetch('/api/player/me', {
            headers: { 'x-player-token': token },
          });
          if (res.ok) {
            const data = (await res.json()) as {
              player: PlayerRecord;
              leaderboard: LeaderboardEntry[];
              manualStandings?: ManualStandingEntry[];
              settings: GameSettings;
              wallet?: {
                transactions: WalletTransaction[];
                deposits: DepositRequest[];
                withdrawals: WithdrawalRequest[];
              };
              messages?: ChatMessage[];
              referralSummary?: PlayerReferralSummary;
            };
            if (!cancelled) {
              setPlayer(data.player);
              setLeaderboard(data.leaderboard);
              if (Array.isArray(data.manualStandings)) {
                setManualStandings(data.manualStandings);
              }
              setSettings(data.settings);
              if (data.wallet) {
                setTransactions(data.wallet.transactions);
                setDeposits(data.wallet.deposits);
                setWithdrawals(data.wallet.withdrawals);
              }
              if (Array.isArray(data.messages)) {
                setMessages(data.messages);
              }
              if (data.referralSummary) {
                setReferralSummary(data.referralSummary);
              }
              setSelectedBet(
                data.player.entryAmount && isValidBetAmount(data.player.entryAmount)
                  ? data.player.entryAmount
                  : MIN_BET
              );
              setLoading(false);
            }
            return;
          }
          localStorage.removeItem(TOKEN_STORAGE_KEY);
          if (!cancelled) setToken(null);
        }

        const lbRes = await fetch('/api/leaderboard');
        if (lbRes.ok) {
          const lbData = (await lbRes.json()) as {
            leaderboard: LeaderboardEntry[];
            manualStandings?: ManualStandingEntry[];
            settings: GameSettings;
          };
          if (!cancelled) {
            setLeaderboard(lbData.leaderboard);
            if (Array.isArray(lbData.manualStandings)) {
              setManualStandings(lbData.manualStandings);
            }
            setSettings(lbData.settings);
          }
        }
      } catch {
        if (!cancelled) setError('Unable to reach game server.');
      } finally {
        if (!cancelled) setLoading(false);
      }
    }
    bootstrap();
    return () => {
      cancelled = true;
    };
  }, [token]);

  // Real-time WebSocket connection for player
  useEffect(() => {
    if (!token || !player?.id) return;
    let disposed = false;

    function connect() {
      if (disposed) return;
      const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      const ws = new WebSocket(`${protocol}//${window.location.host}/ws`);
      wsRef.current = ws;

      ws.onopen = () => {
        ws.send(JSON.stringify({ type: 'auth:player', token }));
      };

      ws.onmessage = (event) => {
        let msg: Record<string, unknown>;
        try {
          msg = JSON.parse(String(event.data));
        } catch {
          return;
        }

        if (msg.type === 'player:sync') {
          const nextPlayer = msg.player as PlayerRecord;
          setPlayer(nextPlayer);
          if (Array.isArray(msg.leaderboard)) {
            setLeaderboard(msg.leaderboard as LeaderboardEntry[]);
          }
          if (Array.isArray(msg.manualStandings)) {
            setManualStandings(msg.manualStandings as ManualStandingEntry[]);
          }
          if (msg.settings) {
            setSettings(msg.settings as GameSettings);
          }
          if (nextPlayer.status === 'BLOCKED') {
            activeRunIdRef.current = null;
            setGameMode('ready');
            setBlockedNotice('Your access to play has been paused or blocked.');
          } else {
            setBlockedNotice(null);
            if (nextPlayer.status === 'APPROVED' && !activeRunIdRef.current) {
              setGameMode('ready');
            }
          }
        } else if (msg.type === 'wallet:update') {
          if (typeof msg.balance === 'number') {
            setPlayer((prev) => (prev ? { ...prev, balance: msg.balance as number } : prev));
          }
          if (Array.isArray(msg.transactions)) setTransactions(msg.transactions as WalletTransaction[]);
          if (Array.isArray(msg.deposits)) setDeposits(msg.deposits as DepositRequest[]);
          if (Array.isArray(msg.withdrawals)) setWithdrawals(msg.withdrawals as WithdrawalRequest[]);
        } else if (msg.type === 'chat:history') {
          setMessages(msg.messages as ChatMessage[]);
        } else if (msg.type === 'chat:message') {
          const incoming = msg.message as ChatMessage;
          setMessages((prev) => (prev.some((m) => m.id === incoming.id) ? prev : [...prev, incoming]));
          if (chatOpenRef.current && incoming.sender === 'host' && ws.readyState === WebSocket.OPEN) {
            ws.send(JSON.stringify({ type: 'chat:read' }));
          }
        } else if (msg.type === 'leaderboard:update') {
          setLeaderboard(msg.leaderboard as LeaderboardEntry[]);
        } else if (msg.type === 'manual_standings:update') {
          if (Array.isArray(msg.manualStandings)) {
            setManualStandings(msg.manualStandings as ManualStandingEntry[]);
          }
        } else if (msg.type === 'referrals:update') {
          if (msg.referralSummary) {
            setReferralSummary(msg.referralSummary as PlayerReferralSummary);
          }
        } else if (msg.type === 'settings:update') {
          setSettings(msg.settings as GameSettings);
        } else if (msg.type === 'game:started') {
          pendingStartRef.current = false;
          activeRunIdRef.current = String(msg.runId);
          if (typeof msg.betAmount === 'number') {
            setPlayer((prev) => (prev ? { ...prev, entryAmount: msg.betAmount as number } : prev));
          }
          setLastRun(null);
          setGameMode('countdown');
        } else if (msg.type === 'game:denied') {
          pendingStartRef.current = false;
          setError(String(msg.reason || 'Deposit money and select a challenge before starting.'));
        } else if (msg.type === 'game:recorded') {
          activeRunIdRef.current = null;
          const recorded = msg.run as RunRecord;
          setLastRun(recorded);
          setPlayer(msg.player as PlayerRecord);
          setGameMode('ended');
          if (recorded.won) {
            setShowWinPopup(true);
          }
        } else if (msg.type === 'player:blocked') {
          activeRunIdRef.current = null;
          pendingStartRef.current = false;
          setGameMode('ready');
          setBlockedNotice(String(msg.reason || 'Your access has been blocked.'));
        } else if (msg.type === 'player:removed') {
          activeRunIdRef.current = null;
          localStorage.removeItem(TOKEN_STORAGE_KEY);
          setToken(null);
          setPlayer(null);
          setError('Your session was removed.');
        } else if (msg.type === 'auth:error') {
          localStorage.removeItem(TOKEN_STORAGE_KEY);
          setToken(null);
          setPlayer(null);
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
  }, [token, player?.id]);

  // Clear unread counter whenever player opens chat drawer
  useEffect(() => {
    if (!chatOpen) return;
    if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
      wsRef.current.send(JSON.stringify({ type: 'chat:read' }));
    }
    setPlayer((prev) => (prev && prev.unreadByPlayer > 0 ? { ...prev, unreadByPlayer: 0 } : prev));
  }, [chatOpen]);

  const openWallet = useCallback((tab: WalletTab, suggestedAmount?: number) => {
    setWalletTab(tab);
    setWalletSuggestedDeposit(suggestedAmount);
    setWalletOpen(true);
  }, []);

  const handleSendChat = useCallback(
    (text: string, imageDataUrl?: string) => {
      const ws = wsRef.current;
      if (ws && ws.readyState === WebSocket.OPEN) {
        ws.send(JSON.stringify({ type: 'chat:send', text, imageDataUrl }));
        return;
      }
      if (!token) {
        setError('Please sign in again to send messages.');
        return;
      }
      void (async () => {
        try {
          const res = await fetch('/api/player/chat/send', {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              'x-player-token': token,
            },
            body: JSON.stringify({ text, imageDataUrl }),
          });
          const data = (await res.json()) as { message?: ChatMessage; error?: string };
          if (!res.ok || !data.message) {
            setError(data.error || 'Could not send message. Please retry.');
            return;
          }
          const saved = data.message;
          setMessages((prev) => (prev.some((m) => m.id === saved.id) ? prev : [...prev, saved]));
        } catch {
          setError('Chat is reconnecting. Please try again in a moment.');
        }
      })();
    },
    [token]
  );

  const applyAuthSession = (data: {
    sessionToken: string;
    player: PlayerRecord;
    leaderboard?: LeaderboardEntry[];
    manualStandings?: ManualStandingEntry[];
    settings?: GameSettings;
    wallet?: {
      transactions: WalletTransaction[];
      deposits: DepositRequest[];
      withdrawals: WithdrawalRequest[];
    };
    messages?: ChatMessage[];
    referralSummary?: PlayerReferralSummary;
  }) => {
    localStorage.setItem(TOKEN_STORAGE_KEY, data.sessionToken);
    setToken(data.sessionToken);
    setPlayer(data.player);
    setLeaderboard(data.leaderboard ?? []);
    setManualStandings(Array.isArray(data.manualStandings) ? data.manualStandings : []);
    setSettings(data.settings ?? { signupsOpen: true });
    setTransactions(data.wallet?.transactions ?? []);
    setDeposits(data.wallet?.deposits ?? []);
    setWithdrawals(data.wallet?.withdrawals ?? []);
    setMessages(data.messages ?? []);
    setReferralSummary(data.referralSummary ?? null);
    setSelectedBet(
      data.player.entryAmount && isValidBetAmount(data.player.entryAmount)
        ? data.player.entryAmount
        : MIN_BET
    );
    setPasswordInput('');
    setConfirmPasswordInput('');
    setShowPassword(false);
    setBlockedNotice(null);
  };

  const handleAuthSubmit = async (e: FormEvent) => {
    e.preventDefault();
    const normalized = normalizeIndianPhone(phoneInput);
    if (!normalized) {
      setError('Enter a valid 10-digit mobile number.');
      return;
    }
    if (!passwordInput) {
      setError('Enter your password.');
      return;
    }
    if (authMode === 'signup') {
      if (nameInput.trim().length < 2) {
        setError('Enter a username (at least 2 characters).');
        return;
      }
      if (passwordInput.length < 6) {
        setError('Password must be at least 6 characters.');
        return;
      }
      if (passwordInput !== confirmPasswordInput) {
        setError('Passwords do not match.');
        return;
      }
    }

    setSubmitting(true);
    setError(null);
    try {
      const endpoint = authMode === 'signup' ? '/api/player/register' : '/api/player/login';
      const payload =
        authMode === 'signup'
          ? {
              phone: normalized,
              name: nameInput.trim(),
              password: passwordInput,
              referralCode: referralCodeInput.trim().toUpperCase(),
            }
          : {
              phone: normalized,
              password: passwordInput,
            };
      const res = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data.error || (authMode === 'signup' ? 'Could not create account.' : 'Invalid mobile number or password.'));
        return;
      }
      applyAuthSession(data);
    } catch {
      setError('Connection failed. Please try again.');
    } finally {
      setSubmitting(false);
    }
  };


  const handlePayAndPlay = async () => {
    if (!token || !player) return;
    const value = snapBetAmount(selectedBet);
    const pillars = snapPillarCount(selectedPillars);
    if (!isValidBetAmount(value)) {
      setError(`Choose a bet between ${formatRupees(MIN_BET)} and ${formatRupees(HIGH_STAKES_MAX_BET)} in steps of ₹${BET_STEP}.`);
      return;
    }
    if (!isValidPillarCount(pillars)) {
      setError(`Choose between ${MIN_PILLARS} and ${MAX_PILLARS} pillars.`);
      return;
    }
    if (player.balance < value) {
      openWallet('deposit', Math.max(paymentLimits.minDeposit, Math.ceil(value - player.balance)));
      return;
    }

    setSubmitting(true);
    setError(null);
    try {
      const res = await fetch('/api/player/pay-entry', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-player-token': token,
        },
        body: JSON.stringify({ betAmount: value, targetPillars: pillars }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || 'Could not start round.');
        return;
      }
      setPlayer(data.player);
      if (data.wallet) {
        setTransactions(data.wallet.transactions);
        setDeposits(data.wallet.deposits);
        setWithdrawals(data.wallet.withdrawals);
      }
      setSelectedBet(value);
      setSelectedPillars(pillars);
      setGameMode('ready');
    } catch {
      setError('Connection failed. Please try again.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleSubmitDeposit = async (amount: number, note: string) => {
    if (!token) return { ok: false, error: 'Please log in again.' };
    try {
      const res = await fetch('/api/player/deposit', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-player-token': token,
        },
        body: JSON.stringify({ amount, note }),
      });
      const data = await res.json();
      if (!res.ok) return { ok: false, error: data.error || 'Could not submit deposit request.' };
      if (data.wallet) {
        setTransactions(data.wallet.transactions);
        setDeposits(data.wallet.deposits);
        setWithdrawals(data.wallet.withdrawals);
      }
      return { ok: true };
    } catch {
      return { ok: false, error: 'Connection failed. Please try again.' };
    }
  };

  const handleSubmitWithdraw = async (amount: number, payoutDetails: string) => {
    if (!token) return { ok: false, error: 'Please log in again.' };
    try {
      const res = await fetch('/api/player/withdraw', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-player-token': token,
        },
        body: JSON.stringify({ amount, payoutDetails }),
      });
      const data = await res.json();
      if (!res.ok) return { ok: false, error: data.error || 'Could not submit withdrawal.' };
      if (data.player) setPlayer(data.player);
      if (data.wallet) {
        setTransactions(data.wallet.transactions);
        setDeposits(data.wallet.deposits);
        setWithdrawals(data.wallet.withdrawals);
      }
      return { ok: true };
    } catch {
      return { ok: false, error: 'Connection failed. Please try again.' };
    }
  };

  const handleRequestStart = useCallback(() => {
    if (!player || player.status !== 'APPROVED') return;
    if (pendingStartRef.current) return;
    const ws = wsRef.current;
    if (!ws || ws.readyState !== WebSocket.OPEN) {
      setError('Reconnecting to game server. Please try again in a second.');
      return;
    }
    setError(null);
    pendingStartRef.current = true;
    ws.send(JSON.stringify({ type: 'game:start' }));
  }, [player]);

  const handleScore = useCallback((score: number) => {
    const ws = wsRef.current;
    const runId = activeRunIdRef.current;
    if (ws && ws.readyState === WebSocket.OPEN && runId) {
      ws.send(JSON.stringify({ type: 'game:score', runId, score }));
    }
  }, []);

  const handleCrash = useCallback((finalScore: number) => {
    const ws = wsRef.current;
    const runId = activeRunIdRef.current;
    if (ws && ws.readyState === WebSocket.OPEN && runId) {
      ws.send(JSON.stringify({ type: 'game:over', runId, score: finalScore }));
    }
    setGameMode('ended');
  }, []);

  const handleGoalReached = useCallback((finalScore: number) => {
    const ws = wsRef.current;
    const runId = activeRunIdRef.current;
    if (ws && ws.readyState === WebSocket.OPEN && runId) {
      ws.send(JSON.stringify({ type: 'game:over', runId, score: finalScore }));
    }
    setGameMode('ended');
    setShowWinPopup(true);
  }, []);

  const handleSignOut = () => {
    localStorage.removeItem(TOKEN_STORAGE_KEY);
    if (wsRef.current) {
      wsRef.current.close();
      wsRef.current = null;
    }
    setToken(null);
    setPlayer(null);
    setLastRun(null);
    setShowWinPopup(false);
    setBlockedNotice(null);
    setWalletOpen(false);
    setReferralOpen(false);
    setReferralSummary(null);
    setChatOpen(false);
    setTransactions([]);
    setDeposits([]);
    setWithdrawals([]);
    setMessages([]);
    setPhoneInput('');
    setPasswordInput('');
    setConfirmPasswordInput('');
    setShowPassword(false);
    setNameInput('');
    setGameMode('ready');
  };

  const selectedHighStakes = isHighStakesBet(selectedBet);
  const selectedTargetPillars = useMemo(() => snapPillarCount(selectedPillars), [selectedPillars]);
  const selectedMultiplier = useMemo(() => getMultiplierForPillars(selectedTargetPillars), [selectedTargetPillars]);
  const computedPrize = useMemo(
    () => calculatePrizeForSelection(snapBetAmount(selectedBet), selectedTargetPillars),
    [selectedBet, selectedTargetPillars]
  );
  const computedProfit = useMemo(
    () => calculateProfitForSelection(snapBetAmount(selectedBet), selectedTargetPillars),
    [selectedBet, selectedTargetPillars]
  );
  const balanceShortfall = useMemo(() => {
    const bal = player?.balance ?? 0;
    return Math.max(0, roundMoney(selectedBet - bal));
  }, [player?.balance, selectedBet]);

  const canPlay = player?.status === 'APPROVED' || player?.status === 'PLAYING';
  const activeBetAmount = canPlay && player?.entryAmount ? player.entryAmount : snapBetAmount(selectedBet);
  const activeTarget = canPlay && player?.targetPillars ? player.targetPillars : selectedTargetPillars;
  const activePrize =
    canPlay && player?.prizeAmount
      ? player.prizeAmount
      : calculatePrizeForSelection(activeBetAmount, activeTarget);
  const unreadChat = player?.unreadByPlayer ?? 0;

  return (
    <div className="min-h-screen bg-[#f6f8fa] text-slate-900">
      {/* Strictly player-only 3-zone top bar */}
      <header className="sticky top-0 z-30 border-b border-slate-200 bg-white/95 backdrop-blur-sm">
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-8 px-4 sm:px-6">
          <a
            href={player ? '#play-zone' : '#account-login'}
            className="font-display text-lg font-bold tracking-tight text-slate-900 whitespace-nowrap shrink-0"
          >
            SkyPillar
          </a>

          {player && (
            <nav className="hidden items-center gap-6 text-sm font-medium text-slate-600 md:flex">
              <a href="/minesweeper" className="font-semibold text-emerald-700 transition-colors hover:text-emerald-800 whitespace-nowrap shrink-0">
                Minesweeper
              </a>
              <a href="#play-zone" className="transition-colors hover:text-slate-900 whitespace-nowrap shrink-0">
                SkyPillar
              </a>
              <a href="#how-it-works" className="transition-colors hover:text-slate-900 whitespace-nowrap shrink-0">
                Rules
              </a>
              <a href="#leaderboard" className="transition-colors hover:text-slate-900 whitespace-nowrap shrink-0">
                Leaderboard
              </a>
              <button
                type="button"
                onClick={() => setReferralOpen(true)}
                className="transition-colors hover:text-slate-900 whitespace-nowrap shrink-0 cursor-pointer"
              >
                Refer &amp; Earn {formatRupees(REFERRAL_BONUS_AMOUNT)}
              </button>
              <button
                type="button"
                onClick={() => setChatOpen(true)}
                className="transition-colors hover:text-slate-900 whitespace-nowrap shrink-0 cursor-pointer"
              >
                Support Chat{unreadChat > 0 ? ` (${unreadChat})` : ''}
              </button>
            </nav>
          )}

          <div className="flex items-center gap-2.5 shrink-0">
            <PWAInstallButton label="Install App" appName="SkyPillar" variant="player" />
            {player ? (
              <button
                type="button"
                onClick={() => openWallet('overview')}
                className="inline-flex items-center gap-2 rounded-lg bg-emerald-600 px-3.5 py-2 text-xs font-semibold text-white transition-colors hover:bg-emerald-700 whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Wallet className="h-3.5 w-3.5" aria-hidden="true" />
                <span className="font-mono tabular-nums">{formatRupees(player.balance)}</span>
              </button>
            ) : (
              <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-500 whitespace-nowrap shrink-0">
                <ShieldCheck className="h-3.5 w-3.5 text-emerald-600" aria-hidden="true" />
                Mobile Sign-In
              </span>
            )}
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-6xl px-4 py-8 sm:px-6 sm:py-12">
        {player && (
          <div className="mb-6 flex items-center justify-between gap-4">
            <div className="inline-flex items-center gap-1 rounded-xl border border-slate-200 bg-white p-1" role="navigation" aria-label="Choose game">
              <a
                href="/minesweeper"
                className="rounded-lg bg-emerald-600 px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-emerald-700 whitespace-nowrap shrink-0"
              >
                Minesweeper
              </a>
              <a
                href="#play-zone"
                className="rounded-lg px-4 py-2 text-xs font-semibold text-slate-700 transition-colors hover:bg-slate-100 hover:text-slate-900 whitespace-nowrap shrink-0"
              >
                SkyPillar
              </a>
            </div>
            <span className="hidden text-xs text-slate-500 sm:inline">Connected ₹ balance across both games</span>
          </div>
        )}

        {error && (
          <div
            role="alert"
            className="mb-6 flex items-center justify-between gap-4 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800"
          >
            <span>{error}</span>
            <button
              type="button"
              onClick={() => setError(null)}
              className="text-xs font-semibold underline shrink-0 cursor-pointer"
            >
              Dismiss
            </button>
          </div>
        )}

        {loading ? (
          <div className="flex min-h-[380px] items-center justify-center rounded-2xl border border-slate-200 bg-white text-sm text-slate-500">
            Loading SkyPillar Challenge...
          </div>
        ) : !player ? (
          /* Clean Mobile Number + Password Login Gate (No games shown before login) */
          <section id="account-login" className="mx-auto flex min-h-[68vh] max-w-md flex-col justify-center">
            <div className="rounded-2xl border border-slate-200 bg-white p-7 shadow-sm sm:p-9">
              <div className="text-center">
                <span className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-emerald-600 text-white shadow-xs">
                  <Lock className="h-5 w-5" aria-hidden="true" />
                </span>
                <h1 className="mt-4 font-display text-2xl font-extrabold tracking-tight text-slate-900 sm:text-3xl">
                  {authMode === 'login' ? 'Sign in to play' : 'Create your account'}
                </h1>
                <p className="mt-2 text-sm text-slate-600">
                  Use your mobile number and password. One unique account per mobile number.
                </p>
              </div>

              <div className="mt-6 grid grid-cols-2 rounded-xl bg-slate-100 p-1">
                <button
                  type="button"
                  onClick={() => {
                    setAuthMode('login');
                    setError(null);
                  }}
                  className={`rounded-lg py-2 text-xs font-semibold transition-colors cursor-pointer ${
                    authMode === 'login' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Sign In
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setAuthMode('signup');
                    setError(null);
                  }}
                  className={`rounded-lg py-2 text-xs font-semibold transition-colors cursor-pointer ${
                    authMode === 'signup' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Create Account
                </button>
              </div>

              <form onSubmit={handleAuthSubmit} className="mt-5 space-y-4">
                <div>
                  <label htmlFor="player-phone" className="block text-sm font-semibold text-slate-900">
                    Mobile number
                  </label>
                  <div className="relative mt-1.5 flex items-center">
                    <span className="pointer-events-none absolute left-3.5 font-mono text-sm font-semibold text-slate-500">
                      +91
                    </span>
                    <input
                      id="player-phone"
                      type="tel"
                      inputMode="numeric"
                      value={phoneInput}
                      onChange={(e) => setPhoneInput(e.target.value.replace(/[^\d\s+-]/g, '').slice(0, 14))}
                      placeholder="10-digit mobile number"
                      autoComplete="tel"
                      disabled={submitting}
                      className="block w-full rounded-xl border border-slate-300 bg-white py-3 pl-12 pr-4 font-mono text-sm font-semibold text-slate-900 placeholder:font-sans placeholder:font-normal placeholder:text-slate-400 focus:border-emerald-600 focus:outline-none focus:ring-2 focus:ring-emerald-600/20"
                    />
                  </div>
                </div>

                {authMode === 'signup' && (
                  <div>
                    <label htmlFor="player-username" className="block text-sm font-semibold text-slate-900">
                      Username
                    </label>
                    <input
                      id="player-username"
                      type="text"
                      value={nameInput}
                      onChange={(e) => setNameInput(e.target.value)}
                      placeholder="e.g. Rohan, Ayesha, Kabir"
                      maxLength={24}
                      autoComplete="name"
                      disabled={submitting}
                      className="mt-1.5 block w-full rounded-xl border border-slate-300 bg-white px-4 py-3 text-sm text-slate-900 placeholder:text-slate-400 focus:border-emerald-600 focus:outline-none focus:ring-2 focus:ring-emerald-600/20"
                    />
                  </div>
                )}

                <div>
                  <label htmlFor="player-password" className="block text-sm font-semibold text-slate-900">
                    {authMode === 'login' ? 'Password' : 'Set password'}
                  </label>
                  <div className="relative mt-1.5">
                    <input
                      id="player-password"
                      type={showPassword ? 'text' : 'password'}
                      value={passwordInput}
                      onChange={(e) => setPasswordInput(e.target.value)}
                      placeholder={authMode === 'login' ? 'Enter your password' : 'At least 6 characters'}
                      minLength={authMode === 'signup' ? 6 : 1}
                      maxLength={128}
                      autoComplete={authMode === 'login' ? 'current-password' : 'new-password'}
                      disabled={submitting}
                      className="block w-full rounded-xl border border-slate-300 bg-white py-3 pl-4 pr-11 text-sm text-slate-900 placeholder:text-slate-400 focus:border-emerald-600 focus:outline-none focus:ring-2 focus:ring-emerald-600/20"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword((prev) => !prev)}
                      aria-label={showPassword ? 'Hide password' : 'Show password'}
                      className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 cursor-pointer"
                    >
                      {showPassword ? <EyeOff className="h-4 w-4" aria-hidden="true" /> : <Eye className="h-4 w-4" aria-hidden="true" />}
                    </button>
                  </div>
                </div>

                {authMode === 'signup' && (
                  <>
                    <div>
                      <label htmlFor="player-confirm-password" className="block text-sm font-semibold text-slate-900">
                        Confirm password
                      </label>
                      <input
                        id="player-confirm-password"
                        type={showPassword ? 'text' : 'password'}
                        value={confirmPasswordInput}
                        onChange={(e) => setConfirmPasswordInput(e.target.value)}
                        placeholder="Re-enter your password"
                        minLength={6}
                        maxLength={128}
                        autoComplete="new-password"
                        disabled={submitting}
                        className="mt-1.5 block w-full rounded-xl border border-slate-300 bg-white px-4 py-3 text-sm text-slate-900 placeholder:text-slate-400 focus:border-emerald-600 focus:outline-none focus:ring-2 focus:ring-emerald-600/20"
                      />
                    </div>

                    <div>
                      <label htmlFor="login-referral-code" className="block text-xs font-semibold text-slate-700">
                        Referral code (optional · friend gets {formatRupees(REFERRAL_BONUS_AMOUNT)} on your 1st deposit)
                      </label>
                      <input
                        id="login-referral-code"
                        type="text"
                        value={referralCodeInput}
                        onChange={(e) => setReferralCodeInput(e.target.value.toUpperCase().slice(0, 16))}
                        placeholder="e.g. SP-ABCD"
                        maxLength={16}
                        disabled={submitting}
                        className="mt-1.5 block w-full rounded-xl border border-slate-300 bg-white px-4 py-2.5 font-mono text-sm uppercase text-slate-900 placeholder:font-sans placeholder:normal-case placeholder:text-slate-400 focus:border-emerald-600 focus:outline-none focus:ring-2 focus:ring-emerald-600/20"
                      />
                    </div>
                  </>
                )}

                <button
                  type="submit"
                  disabled={submitting}
                  className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-emerald-600 px-6 py-3.5 text-sm font-semibold text-white transition-colors hover:bg-emerald-700 disabled:bg-slate-300 cursor-pointer"
                >
                  {submitting
                    ? authMode === 'login'
                      ? 'Signing in...'
                      : 'Creating account...'
                    : authMode === 'login'
                      ? 'Sign In'
                      : 'Create Account'}
                  {!submitting && <ArrowRight className="h-4 w-4" aria-hidden="true" />}
                </button>
              </form>

              <div className="mt-6 flex items-center justify-center gap-2 border-t border-slate-100 pt-5 text-xs text-slate-500">
                <Gift className="h-3.5 w-3.5 text-emerald-600" aria-hidden="true" />
                <span>Earn {formatRupees(REFERRAL_BONUS_AMOUNT)} referral bonus on every friend&apos;s first deposit</span>
              </div>
            </div>
          </section>
        ) : (
          /* Logged-in Player Dashboard: Minesweeper Featured First, then SkyPillar */
          <div className="space-y-8">
            <section className="grid items-center gap-6 rounded-2xl border border-slate-200 bg-white p-6 sm:p-7 lg:grid-cols-12">
              <div className="lg:col-span-7">
                <p className="text-xs font-semibold uppercase tracking-wide text-emerald-700">
                  Game #1 · Minesweeper
                </p>
                <h2 className="mt-1.5 font-display text-2xl font-extrabold tracking-tight text-slate-900 sm:text-3xl">
                  Play Minesweeper with your {formatRupees(player.balance)} balance
                </h2>
                <p className="mt-2 max-w-xl text-sm text-slate-600">
                  Pick 3–24 hidden red mines on a crisp 5×5 grid, see live multiplied numbers inside every safe block, and cash out straight to your connected SkyPillar balance.
                </p>
                <a
                  href="/minesweeper"
                  className="mt-4 inline-flex items-center gap-2 rounded-xl bg-emerald-600 px-6 py-3 text-sm font-semibold text-white transition-colors hover:bg-emerald-700"
                >
                  <Play className="h-4 w-4" aria-hidden="true" />
                  Open Minesweeper
                </a>
              </div>
              <div className="flex justify-center lg:col-span-5">
                <a
                  href="/minesweeper"
                  aria-label="Open Minesweeper"
                  className="grid w-full max-w-[230px] grid-cols-5 gap-[2px] rounded-xl border-2 border-slate-400 bg-slate-400 p-[2px] transition-transform hover:-translate-y-0.5"
                >
                  {[
                    { type: 'safe', mult: '1.10×' }, { type: 'hidden' }, { type: 'hidden' }, { type: 'mine' }, { type: 'hidden' },
                    { type: 'hidden' }, { type: 'safe', mult: '1.25×' }, { type: 'hidden' }, { type: 'hidden' }, { type: 'hidden' },
                    { type: 'hidden' }, { type: 'hidden' }, { type: 'safe', mult: '1.44×' }, { type: 'hidden' }, { type: 'mine' },
                    { type: 'hidden' }, { type: 'safe', mult: '1.66×' }, { type: 'hidden' }, { type: 'hidden' }, { type: 'hidden' },
                    { type: 'mine' }, { type: 'hidden' }, { type: 'hidden' }, { type: 'safe', mult: '1.92×' }, { type: 'hidden' },
                  ].map((cell, idx) => (
                    <div
                      key={idx}
                      className={`flex aspect-square items-center justify-center text-[9px] font-bold tabular-nums ${
                        cell.type === 'safe'
                          ? 'bg-emerald-50 font-mono text-emerald-700'
                          : cell.type === 'mine'
                            ? 'bg-red-50'
                            : 'bg-white'
                      }`}
                    >
                      {cell.type === 'safe' ? cell.mult : cell.type === 'mine' ? <span className="h-3 w-3 rounded-full bg-red-600 ring-2 ring-red-200" /> : null}
                    </div>
                  ))}
                </a>
              </div>
            </section>

            <section id="play-zone" className="grid items-start gap-8 lg:grid-cols-12">
            {/* Left: Game Canvas Column */}
            <div className="flex flex-col items-center rounded-2xl border border-slate-200 bg-white p-5 sm:p-7 lg:col-span-7">
              <div className="mb-4 flex w-full flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-4">
                <div>
                  <h2 className="font-display text-xl font-bold text-slate-900">{player.name}</h2>
                  <p className="mt-0.5 flex flex-wrap items-center gap-2 text-xs text-slate-500">
                    <span className="font-mono">@{player.loginId}</span>
                    <span aria-hidden="true">·</span>
                    <span className="font-mono">{player.refCode}</span>
                  </p>
                </div>
                <StatusLabel status={player.status} />
              </div>

              {blockedNotice && (
                <div className="mb-4 w-full rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">
                  {blockedNotice}
                </div>
              )}

              <FlappyBirdCanvas
                mode={canPlay ? gameMode : 'preview'}
                targetPillars={activeTarget}
                betAmount={activeBetAmount}
                prizeLabel={formatRupees(activePrize)}
                onRequestStart={handleRequestStart}
                onCountdownComplete={() => setGameMode('playing')}
                onScore={handleScore}
                onGoalReached={handleGoalReached}
                onCrash={handleCrash}
                muted={muted}
                onToggleMute={() => setMuted((prev) => !prev)}
              />

              {/* Context-aware action area below canvas */}
              <div className="mt-5 w-full max-w-[440px]">
                {player.status === 'APPROVED' && gameMode !== 'playing' && gameMode !== 'countdown' && (
                  <div className="space-y-3 text-center">
                    <button
                      type="button"
                      onClick={handleRequestStart}
                      className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-emerald-600 px-6 py-3.5 text-sm font-semibold text-white transition-colors hover:bg-emerald-700 cursor-pointer"
                    >
                      <Play className="h-4 w-4" aria-hidden="true" />
                      Start Playing ({activeTarget} Pillars)
                    </button>
                    <p className="text-xs text-slate-500">
                      Starts with a 4-3-2-1 countdown. Cross {activeTarget} pillars to win {formatRupees(activePrize)}.
                    </p>
                  </div>
                )}

                {player.status === 'PLAYING' && (
                  <p className="text-center text-xs text-slate-500">
                    {gameMode === 'countdown'
                      ? 'Get ready! Your game begins when the countdown reaches 1.'
                      : `Cross ${activeTarget} pillars to win ${formatRupees(activePrize)} straight into your balance.`}
                  </p>
                )}

                {player.status === 'BLOCKED' && (
                  <div className="rounded-xl border border-red-200 bg-red-50 p-4 text-center">
                    <p className="text-sm font-semibold text-red-900">Access paused</p>
                    <p className="mt-1 text-xs text-red-800">
                      Use Support Chat if you need help with your account.
                    </p>
                    <button
                      type="button"
                      onClick={() => setChatOpen(true)}
                      className="mt-3 inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3.5 py-2 text-xs font-semibold text-white hover:bg-slate-800 cursor-pointer"
                    >
                      <MessageSquare className="h-3.5 w-3.5" aria-hidden="true" />
                      Open Chat
                    </button>
                  </div>
                )}

                {!canPlay && player.status !== 'BLOCKED' && (
                  <div className="space-y-4 rounded-xl border border-slate-200 bg-slate-50 p-4">
                    {(player.status === 'WON' || player.status === 'MISSED') && (
                      <div className="border-b border-slate-200 pb-3 text-center">
                        <p className={`text-sm font-bold ${player.status === 'WON' ? 'text-emerald-700' : 'text-slate-900'}`}>
                          {player.status === 'WON'
                            ? `You won ${formatRupees(lastRun?.prizeAmount ?? activePrize)}!`
                            : `Finished at ${lastRun?.score ?? player.lastScore ?? 0} / ${lastRun?.targetPillars ?? activeTarget} pillars`}
                        </p>
                      </div>
                    )}

                    {/* Tier selector: Standard (₹5–₹100) vs High Stakes (>₹100) */}
                    <div className="grid grid-cols-2 gap-1 rounded-xl bg-slate-200/70 p-1">
                      <button
                        type="button"
                        onClick={() => setSelectedBet(selectedHighStakes ? MIN_BET : selectedBet)}
                        className={`rounded-lg px-2 py-2 text-xs font-semibold transition-colors cursor-pointer ${
                          !selectedHighStakes
                            ? 'bg-white text-slate-900 shadow-xs'
                            : 'text-slate-600 hover:text-slate-900'
                        }`}
                      >
                        Standard · ₹{MIN_BET}–₹{STANDARD_MAX_BET}
                      </button>
                      <button
                        type="button"
                        onClick={() => setSelectedBet(selectedHighStakes ? selectedBet : STANDARD_MAX_BET + BET_STEP)}
                        className={`rounded-lg px-2 py-2 text-xs font-semibold transition-colors cursor-pointer ${
                          selectedHighStakes
                            ? 'bg-amber-500 text-slate-950 shadow-xs'
                            : 'text-slate-600 hover:text-slate-900'
                        }`}
                      >
                        High Stakes · ₹{STANDARD_MAX_BET + BET_STEP}+
                      </button>
                    </div>

                    {/* Step-of-5 Bet Amount Input + +/- Controls */}
                    <div className="flex items-center justify-between gap-3">
                      <div>
                        <label htmlFor="inline-bet" className="block text-xs font-semibold text-slate-700">
                          Bet amount (steps of ₹{BET_STEP})
                        </label>
                        <p className="text-[11px] text-slate-500">
                          {selectedHighStakes
                            ? 'Wider pillars & faster speed'
                            : 'Tighter gap as bet rises'}
                        </p>
                      </div>

                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          aria-label="Decrease bet by ₹5"
                          disabled={selectedBet <= MIN_BET}
                          onClick={() => setSelectedBet((prev) => snapBetAmount(prev - BET_STEP))}
                          className="flex h-8 w-8 items-center justify-center rounded-lg border border-slate-300 bg-white font-mono text-sm font-bold text-slate-800 hover:bg-slate-100 disabled:opacity-40 cursor-pointer"
                        >
                          −
                        </button>
                        <div className="relative">
                          <span className="pointer-events-none absolute left-2 top-1/2 -translate-y-1/2 font-mono text-xs font-bold text-slate-500">
                            ₹
                          </span>
                          <input
                            id="inline-bet"
                            type="number"
                            min={MIN_BET}
                            max={HIGH_STAKES_MAX_BET}
                            step={BET_STEP}
                            value={selectedBet}
                            onChange={(e) => {
                              const n = Number(e.target.value);
                              if (Number.isNaN(n)) return;
                              setSelectedBet(n);
                            }}
                            onBlur={() => setSelectedBet((prev) => snapBetAmount(prev))}
                            className="w-20 rounded-lg border border-slate-300 bg-white py-1 pl-5 pr-2 text-center font-mono text-sm font-bold text-slate-900 tabular-nums focus:border-emerald-600 focus:outline-none"
                          />
                        </div>
                        <button
                          type="button"
                          aria-label="Increase bet by ₹5"
                          disabled={selectedBet >= HIGH_STAKES_MAX_BET}
                          onClick={() => setSelectedBet((prev) => snapBetAmount(prev + BET_STEP))}
                          className="flex h-8 w-8 items-center justify-center rounded-lg border border-slate-300 bg-white font-mono text-sm font-bold text-slate-800 hover:bg-slate-100 disabled:opacity-40 cursor-pointer"
                        >
                          +
                        </button>
                      </div>
                    </div>

                    {/* Quick Preset Chips */}
                    <div className="flex flex-wrap gap-1.5">
                      {(selectedHighStakes ? HIGH_STAKES_PRESETS : STANDARD_PRESETS).map((preset) => (
                        <button
                          key={preset}
                          type="button"
                          onClick={() => setSelectedBet(preset)}
                          className={`rounded-lg px-2.5 py-1 font-mono text-xs font-semibold tabular-nums transition-colors cursor-pointer ${
                            selectedBet === preset
                              ? selectedHighStakes
                                ? 'bg-amber-500 text-slate-950'
                                : 'bg-slate-900 text-white'
                              : 'border border-slate-200 bg-white text-slate-700 hover:bg-slate-100'
                          }`}
                        >
                          ₹{preset}
                        </button>
                      ))}
                    </div>

                    {/* Custom Pillars to Cross Selector (min 7, max 30) */}
                    <div className="border-t border-slate-200 pt-3">
                      <div className="flex items-center justify-between gap-3">
                        <div>
                          <label htmlFor="inline-pillars" className="block text-xs font-semibold text-slate-700">
                            Pillars to cross (min {MIN_PILLARS})
                          </label>
                          <p className="text-[11px] text-slate-500">
                            7→1.01x · 8→1.02x · 9→1.1x · 10→1.5x · +{PILLAR_MULTIPLIER_STEP.toFixed(2)}x above 10
                          </p>
                        </div>
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            aria-label="Decrease pillars by 1"
                            disabled={selectedTargetPillars <= MIN_PILLARS}
                            onClick={() => setSelectedPillars((prev) => snapPillarCount(prev - 1))}
                            className="flex h-8 w-8 items-center justify-center rounded-lg border border-slate-300 bg-white font-mono text-sm font-bold text-slate-800 hover:bg-slate-100 disabled:opacity-40 cursor-pointer"
                          >
                            −
                          </button>
                          <input
                            id="inline-pillars"
                            type="number"
                            min={MIN_PILLARS}
                            max={MAX_PILLARS}
                            step={1}
                            value={selectedPillars}
                            onChange={(e) => {
                              const n = Number(e.target.value);
                              if (Number.isNaN(n)) return;
                              setSelectedPillars(n);
                            }}
                            onBlur={() => setSelectedPillars((prev) => snapPillarCount(prev))}
                            className="w-16 rounded-lg border border-slate-300 bg-white py-1 px-2 text-center font-mono text-sm font-bold text-slate-900 tabular-nums focus:border-emerald-600 focus:outline-none"
                          />
                          <button
                            type="button"
                            aria-label="Increase pillars by 1"
                            disabled={selectedTargetPillars >= MAX_PILLARS}
                            onClick={() => setSelectedPillars((prev) => snapPillarCount(prev + 1))}
                            className="flex h-8 w-8 items-center justify-center rounded-lg border border-slate-300 bg-white font-mono text-sm font-bold text-slate-800 hover:bg-slate-100 disabled:opacity-40 cursor-pointer"
                          >
                            +
                          </button>
                        </div>
                      </div>
                      <div className="mt-2 flex flex-wrap gap-1.5">
                        {PILLAR_PRESETS.map((count) => (
                          <button
                            key={count}
                            type="button"
                            onClick={() => setSelectedPillars(count)}
                            className={`rounded-lg px-2.5 py-1 font-mono text-xs font-semibold tabular-nums transition-colors cursor-pointer ${
                              selectedTargetPillars === count
                                ? 'bg-emerald-600 text-white'
                                : 'border border-slate-200 bg-white text-slate-700 hover:bg-emerald-50 hover:border-emerald-200'
                            }`}
                          >
                            {count}
                          </button>
                        ))}
                      </div>
                    </div>

                    {/* Live Challenge Readout */}
                    <div className="grid grid-cols-4 gap-1.5 rounded-lg border border-slate-200 bg-white px-2 py-2.5 text-center text-xs">
                      <div>
                        <span className="block text-[10px] text-slate-500">Pillars</span>
                        <strong className="font-mono text-sm text-slate-900 tabular-nums">{selectedTargetPillars}</strong>
                      </div>
                      <div className="border-l border-slate-100">
                        <span className="block text-[10px] text-slate-500">Multi</span>
                        <strong className="font-mono text-sm text-slate-900 tabular-nums">
                          {selectedMultiplier}x
                        </strong>
                      </div>
                      <div className="border-l border-slate-100">
                        <span className="block text-[10px] text-slate-500">Profit</span>
                        <strong className="font-mono text-sm text-emerald-700 tabular-nums">+{formatRupees(computedProfit)}</strong>
                      </div>
                      <div className="border-l border-slate-100">
                        <span className="block text-[10px] text-slate-500">Total Win</span>
                        <strong className="font-mono text-sm text-emerald-700 tabular-nums">{formatRupees(computedPrize)}</strong>
                      </div>
                    </div>

                    <button
                      type="button"
                      disabled={submitting}
                      onClick={handlePayAndPlay}
                      className={`inline-flex w-full items-center justify-center gap-2 rounded-xl px-5 py-3 text-sm font-semibold text-white transition-colors disabled:bg-slate-300 cursor-pointer ${
                        selectedHighStakes
                          ? 'bg-amber-600 hover:bg-amber-700'
                          : 'bg-emerald-600 hover:bg-emerald-700'
                      }`}
                    >
                      {player.balance >= snapBetAmount(selectedBet)
                        ? submitting
                          ? 'Starting...'
                          : `Bet ${formatRupees(snapBetAmount(selectedBet))} · Cross ${selectedTargetPillars} Pillars`
                        : `Deposit ${formatRupees(Math.max(paymentLimits.minDeposit, Math.ceil(balanceShortfall)))} to Play`}
                    </button>
                  </div>
                )}
              </div>
            </div>

            {/* Right: Deposit / Withdraw Wallet Card, Support Chat, Summary & History */}
            <div className="space-y-6 lg:col-span-5">
              {/* Primary Wallet Card */}
              <div className="rounded-2xl border border-slate-200 bg-white p-6">
                <div className="flex items-start justify-between gap-4">
                  <div>
                    <p className="text-xs font-semibold text-slate-500">Wallet balance</p>
                    <p className="mt-1 font-mono text-3xl font-extrabold text-slate-900 tabular-nums">
                      {formatRupees(player.balance)}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => openWallet('overview')}
                    className="text-xs font-semibold text-emerald-700 hover:underline cursor-pointer"
                  >
                    History
                  </button>
                </div>

                <div className="mt-5 grid grid-cols-2 gap-2.5">
                  <button
                    type="button"
                    onClick={() => openWallet('deposit')}
                    className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-emerald-600 px-4 py-3 text-sm font-semibold text-white hover:bg-emerald-700 cursor-pointer"
                  >
                    <Plus className="h-4 w-4" aria-hidden="true" />
                    Deposit
                  </button>
                  <button
                    type="button"
                    onClick={() => openWallet('withdraw')}
                    className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-slate-300 bg-white px-4 py-3 text-sm font-semibold text-slate-800 hover:bg-slate-50 cursor-pointer"
                  >
                    <ArrowUpRight className="h-4 w-4" aria-hidden="true" />
                    Withdraw
                  </button>
                </div>
                <p className="mt-2.5 text-center text-xs text-slate-500">
                  Deposit: {formatRupees(paymentLimits.minDeposit)}–{formatRupees(paymentLimits.maxDeposit)} · Withdraw: {formatRupees(paymentLimits.minWithdrawal)}–{formatRupees(paymentLimits.maxWithdrawal)}
                </p>

                <button
                  type="button"
                  onClick={() => setChatOpen(true)}
                  className="mt-3 inline-flex w-full items-center justify-center gap-2 rounded-xl border border-slate-200 bg-slate-50 px-4 py-2.5 text-xs font-semibold text-slate-800 transition-colors hover:bg-slate-100 cursor-pointer"
                >
                  <MessageSquare className="h-3.5 w-3.5" aria-hidden="true" />
                  Support Chat{unreadChat > 0 ? ` · ${unreadChat} unread` : ''}
                </button>
              </div>

              {/* Refer & Earn ₹15 Bonus Card */}
              <div className="rounded-2xl border border-emerald-200 bg-emerald-50/60 p-5">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <p className="inline-flex items-center gap-1.5 text-xs font-bold uppercase tracking-wide text-emerald-800">
                      <Gift className="h-3.5 w-3.5 text-emerald-600" aria-hidden="true" />
                      Refer &amp; Earn {formatRupees(REFERRAL_BONUS_AMOUNT)}
                    </p>
                    <p className="mt-1 text-xs text-slate-700">
                      Earn {formatRupees(REFERRAL_BONUS_AMOUNT)} every time a new friend joins with your code and deposits for the first time.
                    </p>
                  </div>
                </div>
                <div className="mt-3 grid grid-cols-3 gap-2 rounded-xl bg-white p-2.5 text-center ring-1 ring-emerald-100">
                  <div>
                    <p className="font-mono text-base font-bold text-slate-900 tabular-nums">
                      {referralSummary?.totalInvited ?? 0}
                    </p>
                    <p className="text-[10px] font-medium text-slate-500">Referred</p>
                  </div>
                  <div>
                    <p className="font-mono text-base font-bold text-emerald-700 tabular-nums">
                      {referralSummary?.totalDeposited ?? 0}
                    </p>
                    <p className="text-[10px] font-medium text-slate-500">Deposited</p>
                  </div>
                  <div>
                    <p className="font-mono text-base font-bold text-emerald-700 tabular-nums">
                      {formatRupees(referralSummary?.totalBonusEarned ?? 0)}
                    </p>
                    <p className="text-[10px] font-medium text-slate-500">Earned</p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setReferralOpen(true)}
                  className="mt-3 inline-flex w-full items-center justify-center gap-2 rounded-xl bg-emerald-600 px-4 py-2.5 text-xs font-semibold text-white transition-colors hover:bg-emerald-700 cursor-pointer"
                >
                  <Gift className="h-3.5 w-3.5" aria-hidden="true" />
                  Share Code ({player.refCode}) &amp; Track Friends
                </button>
              </div>

              <div className="rounded-2xl border border-slate-200 bg-white p-6">
                <div className="flex items-center justify-between gap-2">
                  <h3 className="font-display text-lg font-bold text-slate-900">Account summary</h3>
                  <button
                    type="button"
                    onClick={handleSignOut}
                    className="inline-flex items-center gap-1 text-xs font-semibold text-slate-500 hover:text-slate-900 cursor-pointer"
                  >
                    <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
                    Log Out
                  </button>
                </div>
                <dl className="mt-3 divide-y divide-slate-100 text-sm">
                  <div className="flex items-center justify-between py-2.5">
                    <dt className="text-slate-500">Login ID</dt>
                    <dd className="font-mono font-semibold text-slate-900">@{player.loginId}</dd>
                  </div>
                  <div className="flex items-center justify-between py-2.5">
                    <dt className="text-slate-500">Reference code</dt>
                    <dd className="font-mono font-semibold text-slate-900">{player.refCode}</dd>
                  </div>
                  <div className="flex items-center justify-between py-2.5">
                    <dt className="text-slate-500">Best score</dt>
                    <dd className="font-mono font-semibold text-slate-900 tabular-nums">{player.bestScore}</dd>
                  </div>
                  <div className="flex items-center justify-between py-2.5">
                    <dt className="text-slate-500">Rounds won</dt>
                    <dd className="font-mono font-semibold text-emerald-700 tabular-nums">{player.wonCount}</dd>
                  </div>
                  <div className="flex items-center justify-between py-2.5">
                    <dt className="text-slate-500">Attempts played</dt>
                    <dd className="font-mono font-semibold text-slate-900 tabular-nums">{player.attemptsCount}</dd>
                  </div>
                </dl>

                {player.hostNote && (
                  <div className="mt-4 rounded-lg bg-slate-50 px-3.5 py-2.5 text-xs text-slate-700">
                    <span className="font-semibold text-slate-900">Message:</span> {player.hostNote}
                  </div>
                )}
              </div>

              <div className="rounded-2xl border border-slate-200 bg-white p-6">
                <h3 className="font-display text-lg font-bold text-slate-900">Your score history</h3>
                {player.runs.length === 0 ? (
                  <p className="mt-3 text-sm text-slate-500">No rounds played yet. Deposit money and start flying.</p>
                ) : (
                  <div className="mt-3 divide-y divide-slate-100">
                    {player.runs.slice(0, 8).map((run) => (
                      <div key={run.id} className="flex items-center justify-between py-2.5 text-sm">
                        <div>
                          <div className="font-mono font-semibold text-slate-900 tabular-nums">
                            {run.score} / {run.targetPillars} pillars
                          </div>
                          <div className="text-xs text-slate-500">
                            {new Date(run.endedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                          </div>
                        </div>
                        <span className={`text-xs font-semibold ${run.won ? 'text-emerald-700' : 'text-slate-600'}`}>
                          {run.won ? `Won ${formatRupees(run.prizeAmount)}` : 'Missed'}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </section>
          </div>
        )}

        {/* How it works & Leaderboard (shown only after login) */}
        {player && (
        <>
        <section id="how-it-works" className="mt-14 border-t border-slate-200 pt-10">
          <h2 className="font-display text-2xl font-bold text-slate-900">How it works</h2>
          <div className="mt-6 grid gap-8 md:grid-cols-4">
            <div>
              <p className="font-mono text-xs font-semibold text-emerald-700">01</p>
              <h3 className="mt-1 text-base font-bold text-slate-900">Sign in with Mobile &amp; Password</h3>
              <p className="mt-1.5 text-sm leading-relaxed text-slate-600">
                Register your 10-digit mobile number with your username and password. One unique account per number.
              </p>
            </div>
            <div>
              <p className="font-mono text-xs font-semibold text-emerald-700">02</p>
              <h3 className="mt-1 text-base font-bold text-slate-900">Deposit via QR</h3>
              <p className="mt-1.5 text-sm leading-relaxed text-slate-600">
                Add money to your balance using the UPI scanner and upload your screenshot in Support Chat.
              </p>
            </div>
            <div>
              <p className="font-mono text-xs font-semibold text-emerald-700">03</p>
              <h3 className="mt-1 text-base font-bold text-slate-900">Bet & dodge pillars</h3>
              <p className="mt-1.5 text-sm leading-relaxed text-slate-600">
                Bet ₹{MIN_BET}–₹{HIGH_STAKES_MAX_BET} (steps of ₹{BET_STEP}) and choose {MIN_PILLARS} to {MAX_PILLARS} pillars: 7=1.01x, 8=1.02x, 9=1.1x, 10=1.5x, plus {PILLAR_MULTIPLIER_STEP.toFixed(2)}x per extra pillar above 10.
              </p>
            </div>
            <div>
              <p className="font-mono text-xs font-semibold text-emerald-700">04</p>
              <h3 className="mt-1 text-base font-bold text-slate-900">Withdraw winnings</h3>
              <p className="mt-1.5 text-sm leading-relaxed text-slate-600">
                Request withdrawals between {formatRupees(paymentLimits.minWithdrawal)} and {formatRupees(paymentLimits.maxWithdrawal)} anytime.
              </p>
            </div>
          </div>
        </section>

        {/* Live Leaderboard (Real Player Scores & Gains Only) */}
        <section id="leaderboard" className="mt-14 border-t border-slate-200 pt-10">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="font-display text-2xl font-bold text-slate-900">Live leaderboard</h2>
            <span className="text-xs text-slate-500">
              {settings.leaderboardSeasonResetAt
                ? `Current season (since ${new Date(settings.leaderboardSeasonResetAt).toLocaleDateString()}) · Verified online games`
                : 'Verified scores & total winnings from real players'}
            </span>
          </div>

          <div className="mt-5 overflow-hidden rounded-2xl border border-slate-200 bg-white">
            {leaderboard.length === 0 ? (
              <div className="px-6 py-10 text-center text-sm text-slate-500">
                No scores recorded yet. Be the first player to win and claim the top spot.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-sm">
                  <thead className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
                    <tr>
                      <th className="px-5 py-3">Rank</th>
                      <th className="px-5 py-3">Player</th>
                      <th className="px-5 py-3">Best Score</th>
                      <th className="px-5 py-3">Wins</th>
                      <th className="px-5 py-3">Total Won</th>
                      <th className="px-5 py-3">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {leaderboard.map((entry, idx) => (
                      <tr key={entry.playerId} className={player?.id === entry.playerId ? 'bg-emerald-50/40' : ''}>
                        <td className="px-5 py-3.5 font-mono text-xs font-semibold text-slate-500 tabular-nums">
                          {idx + 1}
                        </td>
                        <td className="px-5 py-3.5 font-semibold text-slate-900">
                          {entry.name}
                          {player?.id === entry.playerId && (
                            <span className="ml-2 text-xs font-normal text-emerald-700">(you)</span>
                          )}
                        </td>
                        <td className="px-5 py-3.5 font-mono font-bold text-slate-900 tabular-nums">
                          {entry.bestScore}
                        </td>
                        <td className="px-5 py-3.5 font-mono text-slate-700 tabular-nums">
                          {entry.wonCount}
                        </td>
                        <td className="px-5 py-3.5 font-mono font-bold text-emerald-700 tabular-nums">
                          {formatRupees(entry.totalWonAmount)}
                        </td>
                        <td className="px-5 py-3.5">
                          <StatusLabel status={entry.status} compact />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          {manualStandings.length > 0 && (
            <div className="mt-10">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="font-display text-xl font-bold text-slate-900">Offline / manual standings</h3>
                <span className="text-xs text-slate-500">
                  Manually entered by host for offline rounds — not verified online payouts
                </span>
              </div>
              <div className="mt-4 overflow-hidden rounded-2xl border border-slate-200 bg-white">
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-sm">
                    <thead className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
                      <tr>
                        <th className="px-5 py-3">Rank</th>
                        <th className="px-5 py-3">Name</th>
                        <th className="px-5 py-3">Score</th>
                        <th className="px-5 py-3">Wins</th>
                        <th className="px-5 py-3">Note</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {manualStandings.map((entry, idx) => (
                        <tr key={entry.id}>
                          <td className="px-5 py-3.5 font-mono text-xs font-semibold text-slate-500 tabular-nums">
                            {idx + 1}
                          </td>
                          <td className="px-5 py-3.5 font-semibold text-slate-900">{entry.name}</td>
                          <td className="px-5 py-3.5 font-mono font-bold text-slate-900 tabular-nums">
                            {entry.bestScore}
                          </td>
                          <td className="px-5 py-3.5 font-mono text-slate-700 tabular-nums">{entry.wins}</td>
                          <td className="px-5 py-3.5 text-xs text-slate-500">{entry.note || 'Offline round'}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          )}
        </section>
        </>
        )}
      </main>

      <footer className="mt-16 border-t border-slate-200 bg-white">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-4 px-4 py-6 text-xs text-slate-500 sm:px-6">
          <span>SkyPillar Challenge · Payment contact: {HOST_PHONE}</span>
          <span>Deposit: {formatRupees(paymentLimits.minDeposit)}–{formatRupees(paymentLimits.maxDeposit)} · Withdrawal: {formatRupees(paymentLimits.minWithdrawal)}–{formatRupees(paymentLimits.maxWithdrawal)}</span>
        </div>
      </footer>

      {/* Celebratory Green You Won Popup Modal */}
      {showWinPopup && player && (() => {
        const wonAmount = roundMoney(lastRun?.prizeAmount ?? activePrize);
        const wonBet = roundMoney(lastRun?.entryAmount ?? activeBetAmount);
        const wonPillars = lastRun?.targetPillars ?? activeTarget;
        const wonScore = lastRun?.score ?? wonPillars;
        const wonProfit = Math.max(0, roundMoney(wonAmount - wonBet));
        const wonMultiplier = getMultiplierForPillars(wonPillars);
        return (
          <div className="fixed inset-0 z-[60] flex items-center justify-center bg-emerald-950/65 p-4 backdrop-blur-xs">
            <div
              role="dialog"
              aria-modal="true"
              aria-labelledby="win-modal-title"
              className="animate-modal-in w-full max-w-md overflow-hidden rounded-3xl border-2 border-emerald-400 bg-white text-center shadow-2xl"
            >
              <div className="bg-emerald-600 px-6 pb-6 pt-7 text-white">
                <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-white/20 text-white">
                  <Trophy className="h-7 w-7" aria-hidden="true" />
                </div>
                <p className="mt-3 text-xs font-semibold uppercase tracking-wide text-emerald-100">
                  Winner!
                </p>
                <h2 id="win-modal-title" className="mt-1 font-display text-2xl font-extrabold text-white">
                  You Won, {player.name}!
                </h2>
                <div className="mt-3 font-mono text-5xl font-extrabold tracking-tight text-white tabular-nums">
                  {formatRupees(wonAmount)}
                </div>
                <p className="mt-1.5 text-sm font-medium text-emerald-100">
                  +{formatRupees(wonProfit)} profit added to your wallet
                </p>
              </div>

              <div className="px-6 pb-6 pt-5">
                <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm">
                  <div className="flex items-center justify-between text-emerald-900">
                    <span>Pillars crossed</span>
                    <span className="font-mono font-bold tabular-nums">
                      {wonScore} / {wonPillars} ({wonMultiplier}x)
                    </span>
                  </div>
                  <div className="mt-1.5 flex items-center justify-between text-emerald-900">
                    <span>Amount won</span>
                    <span className="font-mono font-extrabold text-emerald-700 tabular-nums">
                      +{formatRupees(wonAmount)}
                    </span>
                  </div>
                  <div className="mt-1.5 flex items-center justify-between border-t border-emerald-200 pt-1.5 text-emerald-900">
                    <span>Updated balance</span>
                    <span className="font-mono font-extrabold text-emerald-700 tabular-nums">
                      {formatRupees(player.balance)}
                    </span>
                  </div>
                </div>

                <div className="mt-5 grid grid-cols-2 gap-2.5">
                  <button
                    type="button"
                    onClick={() => {
                      setShowWinPopup(false);
                    }}
                    className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-emerald-600 px-4 py-3 text-sm font-semibold text-white hover:bg-emerald-700 cursor-pointer"
                  >
                    <RefreshCw className="h-4 w-4" aria-hidden="true" />
                    Play Again
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setShowWinPopup(false);
                      openWallet('withdraw');
                    }}
                    className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-emerald-200 bg-white px-4 py-3 text-sm font-semibold text-emerald-800 hover:bg-emerald-50 cursor-pointer"
                  >
                    <ArrowUpRight className="h-4 w-4" aria-hidden="true" />
                    Withdraw
                  </button>
                </div>
                <button
                  type="button"
                  onClick={() => setShowWinPopup(false)}
                  className="mt-3 text-xs font-semibold text-slate-500 hover:text-slate-900 cursor-pointer"
                >
                  Close
                </button>
              </div>
            </div>
          </div>
        );
      })()}

      {/* Wallet Modal (Deposit via Direct UPI Apps & QR + Withdraw + History) */}
      {player && (
        <WalletModal
          open={walletOpen}
          initialTab={walletTab}
          initialDepositAmount={walletSuggestedDeposit}
          balance={player.balance}
          refCode={player.refCode}
          limits={paymentLimits}
          transactions={transactions}
          deposits={deposits}
          withdrawals={withdrawals}
          onClose={() => setWalletOpen(false)}
          onSubmitDeposit={handleSubmitDeposit}
          onSubmitWithdraw={handleSubmitWithdraw}
          onOpenChat={() => setChatOpen(true)}
        />
      )}

      {/* Refer & Earn Modal */}
      {player && (
        <ReferralModal
          open={referralOpen}
          refCode={player.refCode}
          referralSummary={referralSummary}
          onClose={() => setReferralOpen(false)}
        />
      )}

      {/* Built-in Player-to-Host Support Chat Drawer */}
      {player && chatOpen && (
        <div className="fixed inset-0 z-50 flex justify-end bg-slate-900/45 backdrop-blur-xs">
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Support chat"
            className="flex h-full w-full max-w-md flex-col border-l border-slate-200 bg-white shadow-2xl"
          >
            <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4">
              <div>
                <h2 className="font-display text-lg font-bold text-slate-900">Support Chat</h2>
                <p className="text-xs text-slate-500">@{player.loginId} · Upload payment screenshots here</p>
              </div>
              <button
                type="button"
                onClick={() => setChatOpen(false)}
                aria-label="Close chat"
                className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-900 cursor-pointer"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="min-h-0 flex-1">
              <ChatThread
                messages={messages}
                viewerRole="player"
                placeholder="Write a message or attach screenshot..."
                emptyText="Say hi or attach your payment screenshot to get your deposit approved fast."
                onSend={handleSendChat}
              />
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

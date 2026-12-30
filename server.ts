import 'dotenv/config';
import express from 'express';
import http from 'http';
import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import { WebSocketServer, WebSocket } from 'ws';
import { fileURLToPath } from 'url';
import type {
  ChatMessage,
  DepositRequest,
  GameSettings,
  HostSnapshot,
  LeaderboardEntry,
  ManualStandingEntry,
  PlayerRecord,
  PlayerReferralItem,
  PlayerReferralSummary,
  ReferralRecord,
  RunRecord,
  ScoreFeedItem,
  WalletTransaction,
  WithdrawalRequest,
} from './shared/types.ts';
import {
  BET_STEP,
  HIGH_STAKES_MAX_BET,
  MAX_CONFIGURABLE_LIMIT,
  MAX_DEPOSIT,
  MAX_PILLARS,
  MAX_WITHDRAWAL,
  MIN_BET,
  MIN_DEPOSIT,
  MIN_PILLARS,
  MIN_WITHDRAWAL,
  MINES_MAX_BET,
  MINES_MIN_BET,
  REFERRAL_BONUS_AMOUNT,
  resolveMinesLimits,
  resolvePaymentLimits,
  STANDARD_PILLARS,
  calculatePrizeForBet,
  calculatePrizeForSelection,
  formatRupees,
  getMultiplierForPillars,
  getTargetPillarsForBet,
  isValidBetAmount,
  isValidPillarCount,
  maskPhoneNumber,
  normalizeIndianPhone,
  roundMoney,
} from './shared/types.ts';
import { generateHumanSupportReply } from './server/supportResponder.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const PORT = Number(process.env.PORT) || 3000;
const DATA_DIR = path.resolve(__dirname, 'data');
const STORE_PATH = path.join(DATA_DIR, 'game-state.json');

const MAX_CHAT_IMAGE_BYTES = 220_000;
const MAX_CHAT_HISTORY = 150;
const MAX_TX_HISTORY = 250;

interface StoredPlayer extends PlayerRecord {
  sessionToken: string;
  passwordHash?: string;
  passwordSalt?: string;
}

interface HostSession {
  token: string;
  expiresAt: number;
}

interface MinesRound {
  id: string;
  playerId: string;
  betAmount: number;
  minesCount: number;
  minePositions: number[];
  revealedTiles: number[];
  startedAt: number;
}

interface MinesHistoryEntry {
  id: string;
  won: boolean;
  betAmount: number;
  minesCount: number;
  gemsFound: number;
  multiplier: number;
  payout: number;
  endedAt: number;
}

interface PersistedState {
  hostPasscodeHash: string | null;
  hostPasscodeSalt: string | null;
  hostSessions: HostSession[];
  players: StoredPlayer[];
  feed: ScoreFeedItem[];
  deposits: DepositRequest[];
  withdrawals: WithdrawalRequest[];
  transactions: WalletTransaction[];
  messagesByPlayer: Record<string, ChatMessage[]>;
  manualStandings: ManualStandingEntry[];
  referrals: ReferralRecord[];
  minesRoundsByPlayer: Record<string, MinesRound>;
  minesHistoryByPlayer: Record<string, MinesHistoryEntry[]>;
  settings: GameSettings;
}

const DEFAULT_STATE: PersistedState = {
  hostPasscodeHash: null,
  hostPasscodeSalt: null,
  hostSessions: [],
  players: [],
  feed: [],
  deposits: [],
  withdrawals: [],
  transactions: [],
  messagesByPlayer: {},
  manualStandings: [],
  referrals: [],
  minesRoundsByPlayer: {},
  minesHistoryByPlayer: {},
  settings: {
    signupsOpen: true,
    leaderboardSeasonResetAt: null,
    minDeposit: MIN_DEPOSIT,
    maxDeposit: MAX_DEPOSIT,
    minWithdrawal: MIN_WITHDRAWAL,
    maxWithdrawal: MAX_WITHDRAWAL,
    supportAutoReply: true,
    minesMinBet: MINES_MIN_BET,
    minesMaxBet: MINES_MAX_BET,
    minesHitChance: null,
  },
};

function ensureDataDir(): void {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
}

function loadState(): PersistedState {
  ensureDataDir();
  if (!fs.existsSync(STORE_PATH)) {
    return structuredClone(DEFAULT_STATE);
  }
  try {
    const raw = fs.readFileSync(STORE_PATH, 'utf8');
    const parsed = JSON.parse(raw) as Partial<PersistedState>;
    const now = Date.now();
    const players: StoredPlayer[] = Array.isArray(parsed.players)
      ? parsed.players.map((p) => ({
          ...p,
          loginId: typeof p.loginId === 'string' && p.loginId.trim() ? p.loginId.trim().toLowerCase() : (p.refCode || p.id.slice(0, 6)).toLowerCase(),
          balance: typeof p.balance === 'number' && Number.isFinite(p.balance) ? roundMoney(p.balance) : 0,
          entryPaidFromBalance: Boolean(p.entryPaidFromBalance),
          unreadByPlayer: typeof p.unreadByPlayer === 'number' ? p.unreadByPlayer : 0,
          unreadByHost: typeof p.unreadByHost === 'number' ? p.unreadByHost : 0,
          hiddenFromLeaderboard: Boolean(p.hiddenFromLeaderboard),
          phone: typeof p.phone === 'string' ? normalizeIndianPhone(p.phone) ?? undefined : undefined,
          phoneVerified: Boolean(p.phoneVerified),
          referredByPlayerId: typeof p.referredByPlayerId === 'string' ? p.referredByPlayerId : null,
          referredByCode: typeof p.referredByCode === 'string' ? p.referredByCode : null,
          referredByName: typeof p.referredByName === 'string' ? p.referredByName : null,
          firstDepositApproved: Boolean(p.firstDepositApproved),
          referralBonusEarned:
            typeof p.referralBonusEarned === 'number' && Number.isFinite(p.referralBonusEarned)
              ? roundMoney(p.referralBonusEarned)
              : 0,
          autoReplyPaused: Boolean(p.autoReplyPaused),
          online: false,
          status: p.status === 'PLAYING' ? 'APPROVED' : p.status,
          currentRunId: null,
          liveScore: 0,
        }))
      : [];
    const hostSessions = Array.isArray(parsed.hostSessions)
      ? parsed.hostSessions.filter((s) => s && typeof s.token === 'string' && s.expiresAt > now)
      : [];
    return {
      hostPasscodeHash: typeof parsed.hostPasscodeHash === 'string' ? parsed.hostPasscodeHash : null,
      hostPasscodeSalt: typeof parsed.hostPasscodeSalt === 'string' ? parsed.hostPasscodeSalt : null,
      hostSessions,
      players,
      feed: Array.isArray(parsed.feed) ? parsed.feed.slice(0, 150) : [],
      deposits: Array.isArray(parsed.deposits) ? parsed.deposits.slice(0, 200) : [],
      withdrawals: Array.isArray(parsed.withdrawals) ? parsed.withdrawals.slice(0, 200) : [],
      transactions: Array.isArray(parsed.transactions) ? parsed.transactions.slice(0, 500) : [],
      messagesByPlayer:
        parsed.messagesByPlayer && typeof parsed.messagesByPlayer === 'object'
          ? parsed.messagesByPlayer
          : {},
      manualStandings: Array.isArray(parsed.manualStandings) ? parsed.manualStandings.slice(0, 100) : [],
      referrals: Array.isArray(parsed.referrals) ? parsed.referrals.slice(0, 500) : [],
      minesRoundsByPlayer:
        parsed.minesRoundsByPlayer && typeof parsed.minesRoundsByPlayer === 'object'
          ? parsed.minesRoundsByPlayer
          : {},
      minesHistoryByPlayer:
        parsed.minesHistoryByPlayer && typeof parsed.minesHistoryByPlayer === 'object'
          ? parsed.minesHistoryByPlayer
          : {},
      settings: {
        signupsOpen: parsed.settings?.signupsOpen !== false,
        leaderboardSeasonResetAt:
          typeof parsed.settings?.leaderboardSeasonResetAt === 'number' && parsed.settings.leaderboardSeasonResetAt > 0
            ? parsed.settings.leaderboardSeasonResetAt
            : null,
        ...resolvePaymentLimits(parsed.settings),
        supportAutoReply: parsed.settings?.supportAutoReply !== false,
        minesMinBet: resolveMinesLimits(parsed.settings).minBet,
        minesMaxBet: resolveMinesLimits(parsed.settings).maxBet,
        minesHitChance:
          typeof parsed.settings?.minesHitChance === 'number' &&
          Number.isFinite(parsed.settings.minesHitChance) &&
          parsed.settings.minesHitChance >= 0 &&
          parsed.settings.minesHitChance <= 100
            ? Number(parsed.settings.minesHitChance.toFixed(1))
            : null,
      },
    };
  } catch {
    return structuredClone(DEFAULT_STATE);
  }
}

const state: PersistedState = loadState();
let persistTimer: ReturnType<typeof setTimeout> | null = null;

function persistNow(): void {
  ensureDataDir();
  const tmpPath = `${STORE_PATH}.tmp`;
  fs.writeFileSync(tmpPath, JSON.stringify(state, null, 2), 'utf8');
  fs.renameSync(tmpPath, STORE_PATH);
}

function schedulePersist(immediate = false): void {
  if (immediate) {
    if (persistTimer) {
      clearTimeout(persistTimer);
      persistTimer = null;
    }
    persistNow();
    return;
  }
  if (persistTimer) return;
  persistTimer = setTimeout(() => {
    persistTimer = null;
    persistNow();
  }, 400);
}

function hashPasscode(passcode: string, salt?: string): { hash: string; salt: string } {
  const usedSalt = salt || crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(passcode, usedSalt, 64).toString('hex');
  return { hash, salt: usedSalt };
}

function verifyPasscode(passcode: string, hash: string, salt: string): boolean {
  const derived = crypto.scryptSync(passcode, salt, 64);
  const stored = Buffer.from(hash, 'hex');
  if (derived.length !== stored.length) return false;
  return crypto.timingSafeEqual(derived, stored);
}

function sanitizeName(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  return raw.replace(/\s+/g, ' ').trim().slice(0, 24);
}

function sanitizeLoginId(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  return raw.trim().toLowerCase().slice(0, 20);
}

const LOGIN_ID_PATTERN = /^[a-z0-9_.-]{3,20}$/;

function sanitizeNote(raw: unknown, maxLen = 140): string {
  if (typeof raw !== 'string') return '';
  return raw.trim().slice(0, maxLen);
}

function sanitizeImageDataUrl(raw: unknown): string | undefined {
  if (typeof raw !== 'string') return undefined;
  const trimmed = raw.trim();
  if (!trimmed) return undefined;
  if (trimmed.length > MAX_CHAT_IMAGE_BYTES) return undefined;
  if (!/^data:image\/(jpeg|jpg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(trimmed)) {
    return undefined;
  }
  return trimmed;
}

function generateRefCode(): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let code = '';
  for (let i = 0; i < 4; i++) {
    code += chars[crypto.randomInt(0, chars.length)];
  }
  return `SP-${code}`;
}

function toPublicPlayer(player: StoredPlayer): PlayerRecord {
  const {
    sessionToken: _omitToken,
    passwordHash: _omitHash,
    passwordSalt: _omitSalt,
    autoReplyPaused: _omitAutoPause,
    ...publicRecord
  } = player;
  return publicRecord;
}

function toHostPlayer(player: StoredPlayer): PlayerRecord {
  const {
    sessionToken: _omitToken,
    passwordHash: _omitHash,
    passwordSalt: _omitSalt,
    ...hostRecord
  } = player;
  return {
    ...hostRecord,
    autoReplyPaused: Boolean(player.autoReplyPaused),
  };
}

function toPlayerChatMessage(msg: ChatMessage): ChatMessage {
  const { autoReply: _omitAutoReply, ...publicMsg } = msg;
  return publicMsg;
}

function toPlayerChatMessages(messages: ChatMessage[] | undefined): ChatMessage[] {
  return (messages ?? []).map(toPlayerChatMessage);
}

function toPlayerSettings(settings: GameSettings): GameSettings {
  const {
    supportAutoReply: _omitAuto,
    minesHitChance: _omitMinesChance,
    ...publicSettings
  } = settings;
  const minesLimits = resolveMinesLimits(settings);
  return {
    ...publicSettings,
    minesMinBet: minesLimits.minBet,
    minesMaxBet: minesLimits.maxBet,
  };
}

function getPlayerWalletBundle(playerId: string) {
  return {
    transactions: state.transactions.filter((t) => t.playerId === playerId).slice(0, 40),
    deposits: state.deposits.filter((d) => d.playerId === playerId).slice(0, 30),
    withdrawals: state.withdrawals.filter((w) => w.playerId === playerId).slice(0, 30),
  };
}

function buildPlayerReferralSummary(player: StoredPlayer): PlayerReferralSummary {
  const myReferrals = state.referrals
    .filter((r) => r.referrerId === player.id)
    .sort((a, b) => b.createdAt - a.createdAt);
  const items: PlayerReferralItem[] = myReferrals.map((r) => ({
    id: r.id,
    referredName: r.referredName,
    referredMaskedContact: maskPhoneNumber(r.referredPhone, r.referredLoginId),
    hasDeposited: r.hasDeposited,
    firstDepositAmount: r.firstDepositAmount,
    firstDepositAt: r.firstDepositAt,
    bonusAmount: r.bonusAmount,
    bonusCredited: r.bonusCredited,
    bonusCreditedAt: r.bonusCreditedAt,
    createdAt: r.createdAt,
  }));
  const totalDeposited = myReferrals.filter((r) => r.hasDeposited).length;
  const totalBonusEarned = roundMoney(
    myReferrals.reduce((sum, r) => (r.bonusCredited ? sum + r.bonusAmount : sum), 0)
  );
  return {
    refCode: player.refCode,
    bonusPerReferral: REFERRAL_BONUS_AMOUNT,
    totalInvited: myReferrals.length,
    totalDeposited,
    totalBonusEarned,
    referrals: items,
  };
}

function sanitizeReferralCode(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  return raw.trim().toUpperCase().slice(0, 16);
}

function attachReferralIfValid(newPlayer: StoredPlayer, rawReferralCode: unknown): ReferralRecord | null {
  const code = sanitizeReferralCode(rawReferralCode);
  if (!code) return null;
  const referrer = state.players.find(
    (p) => p.id !== newPlayer.id && p.refCode.toUpperCase() === code
  );
  if (!referrer) return null;
  // Ensure each new player can only ever be linked to one referrer
  if (state.referrals.some((r) => r.referredId === newPlayer.id)) return null;

  newPlayer.referredByPlayerId = referrer.id;
  newPlayer.referredByCode = referrer.refCode;
  newPlayer.referredByName = referrer.name;

  const record: ReferralRecord = {
    id: crypto.randomUUID(),
    referrerId: referrer.id,
    referrerName: referrer.name,
    referrerLoginId: referrer.loginId,
    referrerRefCode: referrer.refCode,
    referrerPhone: referrer.phone,
    referredId: newPlayer.id,
    referredName: newPlayer.name,
    referredLoginId: newPlayer.loginId,
    referredPhone: newPlayer.phone,
    refCodeUsed: referrer.refCode,
    hasDeposited: false,
    firstDepositAmount: null,
    firstDepositAt: null,
    bonusAmount: REFERRAL_BONUS_AMOUNT,
    bonusCredited: false,
    bonusCreditedAt: null,
    createdAt: newPlayer.createdAt,
  };
  state.referrals.unshift(record);
  if (state.referrals.length > 500) state.referrals.length = 500;
  return record;
}

function creditReferralBonusOnFirstDeposit(
  referredPlayer: StoredPlayer,
  depositAmount: number,
  now: number
): { referral: ReferralRecord; referrer: StoredPlayer | null } | null {
  if (referredPlayer.firstDepositApproved) return null;
  referredPlayer.firstDepositApproved = true;

  const referral = state.referrals.find((r) => r.referredId === referredPlayer.id);
  if (!referral || referral.hasDeposited || referral.bonusCredited) return null;

  referral.hasDeposited = true;
  referral.firstDepositAmount = roundMoney(depositAmount);
  referral.firstDepositAt = now;

  const referrer = state.players.find((p) => p.id === referral.referrerId) ?? null;
  if (!referrer) {
    return { referral, referrer: null };
  }

  referrer.balance = roundMoney(referrer.balance + referral.bonusAmount);
  referrer.referralBonusEarned = roundMoney((referrer.referralBonusEarned || 0) + referral.bonusAmount);
  referrer.updatedAt = now;

  referral.bonusCredited = true;
  referral.bonusCreditedAt = now;

  recordTransaction(
    referrer,
    'REFERRAL_BONUS',
    referral.bonusAmount,
    `Referral bonus: ${referredPlayer.name} made their first deposit (${formatRupees(depositAmount)})`
  );
  const bonusChat = appendChatMessage(
    referrer,
    'host',
    `Referral Bonus! ${referredPlayer.name} deposited ${formatRupees(depositAmount)} for the first time, so ${formatRupees(referral.bonusAmount)} has been added to your balance. Current balance: ${formatRupees(referrer.balance)}.`
  );
  const bonusFeed = pushFeed(
    referrer,
    'REFERRAL_BONUS',
    `${referrer.name} earned ${formatRupees(referral.bonusAmount)} referral bonus (${referredPlayer.name}'s first deposit)`,
    0
  );

  emitFeedItem(bonusFeed);
  sendToPlayer(referrer.id, { type: 'chat:message', message: toPlayerChatMessage(bonusChat) });
  broadcastToHosts({ type: 'host:chat_message', message: bonusChat, player: toHostPlayer(referrer) });

  return { referral, referrer };
}

function recordTransaction(
  player: StoredPlayer,
  type: WalletTransaction['type'],
  amount: number,
  note: string
): WalletTransaction {
  const tx: WalletTransaction = {
    id: crypto.randomUUID(),
    playerId: player.id,
    type,
    amount: roundMoney(amount),
    balanceAfter: roundMoney(player.balance),
    note: note.slice(0, 140),
    timestamp: Date.now(),
  };
  state.transactions.unshift(tx);
  if (state.transactions.length > MAX_TX_HISTORY * 3) {
    state.transactions.length = MAX_TX_HISTORY * 3;
  }
  return tx;
}

function sortedManualStandings(): ManualStandingEntry[] {
  return [...state.manualStandings]
    .sort((a, b) => {
      if (b.bestScore !== a.bestScore) return b.bestScore - a.bestScore;
      if (b.wins !== a.wins) return b.wins - a.wins;
      return b.updatedAt - a.updatedAt;
    })
    .slice(0, 100);
}

function buildLeaderboard(): LeaderboardEntry[] {
  const resetAt = state.settings.leaderboardSeasonResetAt || 0;
  return state.players
    .filter((p) => !p.hiddenFromLeaderboard)
    .map((p) => {
      if (resetAt > 0) {
        const seasonRuns = p.runs.filter((r) => r.endedAt >= resetAt);
        const bestScore = seasonRuns.reduce((max, r) => (r.score > max ? r.score : max), 0);
        const wonCount = seasonRuns.filter((r) => r.won).length;
        const totalWonAmount = roundMoney(
          seasonRuns.reduce((sum, r) => (r.won ? sum + (r.prizeAmount || 0) : sum), 0)
        );
        return {
          playerId: p.id,
          name: p.name,
          bestScore,
          targetPillars: p.targetPillars,
          wonCount,
          totalWonAmount,
          status: p.status,
          online: p.online,
        };
      }
      const totalWonAmount = roundMoney(
        p.runs.reduce((sum, r) => (r.won ? sum + (r.prizeAmount || 0) : sum), 0)
      );
      return {
        playerId: p.id,
        name: p.name,
        bestScore: p.bestScore,
        targetPillars: p.targetPillars,
        wonCount: p.wonCount,
        totalWonAmount,
        status: p.status,
        online: p.online,
      };
    })
    .filter((entry) => entry.bestScore > 0 || entry.wonCount > 0)
    .sort((a, b) => {
      if (b.totalWonAmount !== a.totalWonAmount) return b.totalWonAmount - a.totalWonAmount;
      if (b.bestScore !== a.bestScore) return b.bestScore - a.bestScore;
      return b.wonCount - a.wonCount;
    })
    .slice(0, 20);
}

function buildHostSnapshot(): HostSnapshot {
  const sortedPlayers = [...state.players]
    .sort((a, b) => b.updatedAt - a.updatedAt)
    .map(toHostPlayer);
  return {
    players: sortedPlayers,
    feed: state.feed.slice(0, 100),
    deposits: state.deposits.slice(0, 100),
    withdrawals: state.withdrawals.slice(0, 100),
    messagesByPlayer: state.messagesByPlayer,
    manualStandings: sortedManualStandings(),
    referrals: state.referrals.slice(0, 300),
    settings: { ...state.settings },
    serverTime: Date.now(),
  };
}

function pushFeed(
  player: StoredPlayer,
  type: ScoreFeedItem['type'],
  message: string,
  score = player.liveScore,
  won: boolean | null = null
): ScoreFeedItem {
  const item: ScoreFeedItem = {
    id: crypto.randomUUID(),
    playerId: player.id,
    playerName: player.name,
    refCode: player.refCode,
    type,
    score,
    targetPillars: player.targetPillars,
    won,
    message,
    timestamp: Date.now(),
  };
  state.feed.unshift(item);
  if (state.feed.length > 150) {
    state.feed.length = 150;
  }
  return item;
}

function findPlayerByToken(token: string | undefined): StoredPlayer | null {
  if (!token || typeof token !== 'string') return null;
  return state.players.find((p) => p.sessionToken === token) ?? null;
}

function isValidHostToken(token: string | undefined): boolean {
  if (!token || typeof token !== 'string') return false;
  const now = Date.now();
  return state.hostSessions.some((s) => s.token === token && s.expiresAt > now);
}

function extractBearerToken(req: express.Request): string | undefined {
  const header = req.headers.authorization;
  if (!header || !header.startsWith('Bearer ')) return undefined;
  return header.slice(7).trim();
}

function requireHost(req: express.Request, res: express.Response, next: express.NextFunction): void {
  if (!isValidHostToken(extractBearerToken(req))) {
    res.status(401).json({ error: 'Host authorization required.' });
    return;
  }
  next();
}

// Active WebSocket registries
const hostSockets = new Set<WebSocket>();
const playerSockets = new Map<string, Set<WebSocket>>();
const activeRunStartTimes = new Map<string, number>();

function safeSend(ws: WebSocket, payload: unknown): void {
  if (ws.readyState === WebSocket.OPEN) {
    ws.send(JSON.stringify(payload));
  }
}

function broadcastToHosts(payload: unknown): void {
  const serialized = JSON.stringify(payload);
  for (const ws of hostSockets) {
    if (ws.readyState === WebSocket.OPEN) {
      ws.send(serialized);
    }
  }
}

function sendToPlayer(playerId: string, payload: unknown): void {
  const sockets = playerSockets.get(playerId);
  if (!sockets) return;
  for (const ws of sockets) {
    safeSend(ws, payload);
  }
}

function emitPlayerUpdate(player: StoredPlayer): void {
  const publicPlayer = toPublicPlayer(player);
  const hostPlayer = toHostPlayer(player);
  sendToPlayer(player.id, { type: 'player:sync', player: publicPlayer, settings: toPlayerSettings(state.settings) });
  broadcastToHosts({ type: 'host:player_updated', player: hostPlayer });
}

function emitWalletUpdate(player: StoredPlayer): void {
  const bundle = getPlayerWalletBundle(player.id);
  sendToPlayer(player.id, { type: 'wallet:update', balance: player.balance, ...bundle });
  broadcastToHosts({
    type: 'host:wallet_requests_updated',
    deposits: state.deposits.slice(0, 100),
    withdrawals: state.withdrawals.slice(0, 100),
  });
}

function emitFeedItem(item: ScoreFeedItem): void {
  broadcastToHosts({ type: 'host:feed_item', item });
}

function emitReferralUpdate(referrerPlayerId?: string): void {
  if (referrerPlayerId) {
    const referrer = state.players.find((p) => p.id === referrerPlayerId);
    if (referrer) {
      sendToPlayer(referrer.id, {
        type: 'referrals:update',
        referralSummary: buildPlayerReferralSummary(referrer),
      });
    }
  }
  broadcastToHosts({
    type: 'host:referrals_updated',
    referrals: state.referrals.slice(0, 300),
  });
}

function broadcastLeaderboard(): void {
  const leaderboard = buildLeaderboard();
  for (const sockets of playerSockets.values()) {
    for (const ws of sockets) {
      safeSend(ws, { type: 'leaderboard:update', leaderboard });
    }
  }
}

function broadcastManualStandings(): void {
  const manualStandings = sortedManualStandings();
  for (const sockets of playerSockets.values()) {
    for (const ws of sockets) {
      safeSend(ws, { type: 'manual_standings:update', manualStandings });
    }
  }
  broadcastToHosts({ type: 'host:manual_standings', manualStandings });
}

function syncPlayerOnline(playerId: string): void {
  const player = state.players.find((p) => p.id === playerId);
  if (!player) return;
  const sockets = playerSockets.get(playerId);
  const isOnline = Boolean(sockets && sockets.size > 0);
  if (player.online !== isOnline) {
    player.online = isOnline;
    player.lastActiveAt = Date.now();
    broadcastToHosts({ type: 'host:player_updated', player: toHostPlayer(player) });
  }
}

function appendChatMessage(
  player: StoredPlayer,
  sender: 'player' | 'host',
  text: string,
  imageDataUrl?: string,
  autoReply = false
): ChatMessage {
  const msg: ChatMessage = {
    id: crypto.randomUUID(),
    playerId: player.id,
    sender,
    senderName: sender === 'host' ? 'Host' : player.name,
    text: text.slice(0, 600),
    ...(imageDataUrl ? { imageDataUrl } : {}),
    ...(sender === 'host' && autoReply ? { autoReply: true } : {}),
    timestamp: Date.now(),
  };
  if (!state.messagesByPlayer[player.id]) {
    state.messagesByPlayer[player.id] = [];
  }
  state.messagesByPlayer[player.id].push(msg);
  if (state.messagesByPlayer[player.id].length > MAX_CHAT_HISTORY) {
    state.messagesByPlayer[player.id] = state.messagesByPlayer[player.id].slice(-MAX_CHAT_HISTORY);
  }
  if (sender === 'player') {
    player.unreadByHost += 1;
  } else {
    player.unreadByPlayer += 1;
  }
  player.updatedAt = msg.timestamp;
  player.lastActiveAt = msg.timestamp;
  return msg;
}

const pendingAutoReplies = new Map<string, ReturnType<typeof setTimeout>>();
const inFlightAutoReplies = new Set<string>();
const pendingRequeueAfterFlight = new Set<string>();

function cancelPendingAutoReply(playerId: string): void {
  const existing = pendingAutoReplies.get(playerId);
  if (existing) {
    clearTimeout(existing);
    pendingAutoReplies.delete(playerId);
  }
  pendingRequeueAfterFlight.delete(playerId);
}

function deliverPlayerChatMessage(player: StoredPlayer, chatMsg: ChatMessage): void {
  sendToPlayer(player.id, { type: 'chat:message', message: toPlayerChatMessage(chatMsg) });
  broadcastToHosts({ type: 'host:chat_message', message: chatMsg, player: toHostPlayer(player) });
}

function scheduleAutoSupportReply(playerId: string): void {
  if (state.settings.supportAutoReply === false) return;
  const target = state.players.find((p) => p.id === playerId);
  if (!target || target.autoReplyPaused) return;

  if (inFlightAutoReplies.has(playerId)) {
    pendingRequeueAfterFlight.add(playerId);
    return;
  }

  cancelPendingAutoReply(playerId);

  // Natural human reading + typing delay (3.2s - 6.2s) and batches quick consecutive texts
  const delayMs = 3200 + crypto.randomInt(0, 3000);
  const timer = setTimeout(() => {
    pendingAutoReplies.delete(playerId);
    void runAutoSupportReply(playerId);
  }, delayMs);
  pendingAutoReplies.set(playerId, timer);
}

function isSupportAutoReplyEnabled(): boolean {
  return state.settings.supportAutoReply !== false;
}

async function runAutoSupportReply(playerId: string): Promise<void> {
  if (!isSupportAutoReplyEnabled()) return;
  const player = state.players.find((p) => p.id === playerId);
  if (!player || player.autoReplyPaused) return;

  const thread = state.messagesByPlayer[playerId] ?? [];
  const lastMsg = thread[thread.length - 1];
  if (!lastMsg || lastMsg.sender !== 'player') return;

  inFlightAutoReplies.add(playerId);
  const snapshotLastMsgId = lastMsg.id;

  try {
    const playerDeposits = state.deposits.filter((d) => d.playerId === player.id);
    const playerWithdrawals = state.withdrawals.filter((w) => w.playerId === player.id);
    const replyText = await generateHumanSupportReply({
      playerName: player.name,
      refCode: player.refCode,
      balance: player.balance,
      status: player.status,
      limits: resolvePaymentLimits(state.settings),
      pendingDeposits: playerDeposits.filter((d) => d.status === 'PENDING'),
      pendingWithdrawals: playerWithdrawals.filter((w) => w.status === 'PENDING'),
      recentDeposits: playerDeposits.slice(0, 5),
      recentWithdrawals: playerWithdrawals.slice(0, 5),
      messages: thread,
    });

    // Re-verify player state and that host did not step in during generation
    const latestPlayer = state.players.find((p) => p.id === playerId);
    if (!latestPlayer || latestPlayer.autoReplyPaused || !isSupportAutoReplyEnabled()) {
      return;
    }
    const latestThread = state.messagesByPlayer[playerId] ?? [];
    const latestLast = latestThread[latestThread.length - 1];
    if (!latestLast || latestLast.sender !== 'player') {
      return;
    }
    // If the player sent an even newer message while generating, wait and answer both together
    if (latestLast.id !== snapshotLastMsgId) {
      pendingRequeueAfterFlight.add(playerId);
      return;
    }

    const replyMsg = appendChatMessage(latestPlayer, 'host', replyText, undefined, true);
    schedulePersist(true);
    deliverPlayerChatMessage(latestPlayer, replyMsg);
    sendToPlayer(latestPlayer.id, {
      type: 'player:sync',
      player: toPublicPlayer(latestPlayer),
      settings: toPlayerSettings(state.settings),
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Auto-reply failed.';
    console.error(`[support-auto-reply] Failed for ${playerId}:`, message);
    broadcastToHosts({
      type: 'host:chat_error',
      playerId,
      error: `Auto-reply could not run: ${message}`,
    });
  } finally {
    inFlightAutoReplies.delete(playerId);
    if (pendingRequeueAfterFlight.delete(playerId)) {
      scheduleAutoSupportReply(playerId);
    }
  }
}

const app = express();
app.disable('x-powered-by');
app.use(express.json({ limit: '512kb' }));

app.get('/api/health', (_req, res) => {
  res.json({ ok: true, serverTime: Date.now() });
});

app.get('/api/leaderboard', (_req, res) => {
  res.json({
    leaderboard: buildLeaderboard(),
    manualStandings: sortedManualStandings(),
    settings: toPlayerSettings(state.settings),
  });
});

// ── Mobile Number + Password Auth (1 unique account per mobile number) ──
const loginIpTimestamps = new Map<string, number[]>();
const LOGIN_IP_WINDOW_MS = 10 * 60 * 1000;
const LOGIN_IP_MAX_ATTEMPTS = 25;
const MIN_PLAYER_PASSWORD_LEN = 6;
const MAX_PLAYER_PASSWORD_LEN = 128;

function checkLoginIpRateLimit(ip: string): boolean {
  const now = Date.now();
  const recent = (loginIpTimestamps.get(ip) ?? []).filter((ts) => now - ts < LOGIN_IP_WINDOW_MS);
  if (recent.length >= LOGIN_IP_MAX_ATTEMPTS) {
    loginIpTimestamps.set(ip, recent);
    return false;
  }
  recent.push(now);
  loginIpTimestamps.set(ip, recent);
  return true;
}

function generateUniquePhoneLoginId(phone: string): string {
  const base = `p${phone.slice(-6)}`;
  if (!state.players.some((p) => p.loginId.toLowerCase() === base)) return base;
  let suffix = 1;
  while (state.players.some((p) => p.loginId.toLowerCase() === `${base}${suffix}`)) {
    suffix += 1;
  }
  return `${base}${suffix}`;
}

// OTP login removed — use mobile number + password instead
app.post('/api/player/otp/send', (_req, res) => {
  res.status(410).json({ error: 'OTP login has been replaced by mobile number and password login.' });
});

app.post('/api/player/otp/verify', (_req, res) => {
  res.status(410).json({ error: 'OTP login has been replaced by mobile number and password login.' });
});

app.post('/api/player/register', (req, res) => {
  const clientIp = req.ip || req.socket.remoteAddress || 'unknown';
  if (!checkLoginIpRateLimit(clientIp)) {
    res.status(429).json({ error: 'Too many requests. Please wait a few minutes and try again.' });
    return;
  }

  if (!state.settings.signupsOpen) {
    res.status(403).json({ error: 'New player registrations are temporarily paused.' });
    return;
  }

  const phone = normalizeIndianPhone(typeof req.body?.phone === 'string' ? req.body.phone : '');
  if (!phone) {
    res.status(400).json({ error: 'Enter a valid 10-digit Indian mobile number.' });
    return;
  }

  // Enforce strict 1 unique account per mobile number
  const existing = state.players.find((p) => p.phone && normalizeIndianPhone(p.phone) === phone);
  if (existing) {
    res.status(409).json({ error: 'This mobile number is already registered. Please sign in with your password.' });
    return;
  }

  const rawName = sanitizeName(req.body?.name);
  if (rawName.length < 2) {
    res.status(400).json({ error: 'Enter a username (at least 2 characters).' });
    return;
  }

  const password = typeof req.body?.password === 'string' ? req.body.password : '';
  if (password.length < MIN_PLAYER_PASSWORD_LEN || password.length > MAX_PLAYER_PASSWORD_LEN) {
    res.status(400).json({ error: `Password must be between ${MIN_PLAYER_PASSWORD_LEN} and ${MAX_PLAYER_PASSWORD_LEN} characters.` });
    return;
  }

  let refCode = generateRefCode();
  while (state.players.some((p) => p.refCode === refCode)) {
    refCode = generateRefCode();
  }

  const now = Date.now();
  const { hash, salt } = hashPasscode(password);
  const newPlayer: StoredPlayer = {
    id: crypto.randomUUID(),
    loginId: generateUniquePhoneLoginId(phone),
    phone,
    phoneVerified: true,
    refCode,
    name: rawName,
    balance: 0,
    targetPillars: null,
    entryAmount: 0,
    prizeAmount: 0,
    entryPaidFromBalance: false,
    status: 'LOGGED_IN',
    screenshotConfirmed: false,
    currentRunId: null,
    liveScore: 0,
    bestScore: 0,
    lastScore: null,
    attemptsCount: 0,
    wonCount: 0,
    prizePaid: false,
    hostNote: '',
    runs: [],
    unreadByPlayer: 0,
    unreadByHost: 0,
    createdAt: now,
    updatedAt: now,
    lastActiveAt: now,
    online: false,
    referredByPlayerId: null,
    referredByCode: null,
    referredByName: null,
    firstDepositApproved: false,
    referralBonusEarned: 0,
    passwordHash: hash,
    passwordSalt: salt,
    sessionToken: crypto.randomBytes(24).toString('hex'),
  };

  state.players.push(newPlayer);
  state.messagesByPlayer[newPlayer.id] = [];

  const referralRecord = attachReferralIfValid(newPlayer, req.body?.referralCode);
  const refSuffix = referralRecord ? ` · Referred by ${referralRecord.referrerName}` : '';
  const feedItem = pushFeed(
    newPlayer,
    'JOINED',
    `${newPlayer.name} created an account (${maskPhoneNumber(phone)} · ${newPlayer.refCode})${refSuffix}`,
    0
  );
  schedulePersist(true);
  emitFeedItem(feedItem);
  broadcastToHosts({ type: 'host:player_updated', player: toHostPlayer(newPlayer) });
  if (referralRecord) {
    emitReferralUpdate(referralRecord.referrerId);
  }

  res.status(201).json({
    player: toPublicPlayer(newPlayer),
    sessionToken: newPlayer.sessionToken,
    isNewAccount: true,
    leaderboard: buildLeaderboard(),
    manualStandings: sortedManualStandings(),
    settings: toPlayerSettings(state.settings),
    wallet: getPlayerWalletBundle(newPlayer.id),
    messages: [],
    referralSummary: buildPlayerReferralSummary(newPlayer),
  });
});

app.post('/api/player/login', (req, res) => {
  const clientIp = req.ip || req.socket.remoteAddress || 'unknown';
  if (!checkLoginIpRateLimit(clientIp)) {
    res.status(429).json({ error: 'Too many login attempts. Please wait a few minutes and try again.' });
    return;
  }

  const phone = normalizeIndianPhone(typeof req.body?.phone === 'string' ? req.body.phone : '');
  const password = typeof req.body?.password === 'string' ? req.body.password : '';
  if (!phone) {
    res.status(400).json({ error: 'Enter a valid 10-digit Indian mobile number.' });
    return;
  }
  if (!password) {
    res.status(400).json({ error: 'Enter your password.' });
    return;
  }

  const existing = state.players.find((p) => p.phone && normalizeIndianPhone(p.phone) === phone);
  if (!existing) {
    res.status(401).json({ error: 'Invalid mobile number or password.' });
    return;
  }
  if (!existing.passwordHash || !existing.passwordSalt) {
    res.status(409).json({
      error: 'No password is set on this account yet. Ask the host to set your initial password.',
    });
    return;
  }
  if (!verifyPasscode(password, existing.passwordHash, existing.passwordSalt)) {
    res.status(401).json({ error: 'Invalid mobile number or password.' });
    return;
  }

  existing.sessionToken = crypto.randomBytes(24).toString('hex');
  existing.lastActiveAt = Date.now();
  schedulePersist(true);
  emitPlayerUpdate(existing);

  res.json({
    player: toPublicPlayer(existing),
    sessionToken: existing.sessionToken,
    isNewAccount: false,
    leaderboard: buildLeaderboard(),
    manualStandings: sortedManualStandings(),
    settings: toPlayerSettings(state.settings),
    wallet: getPlayerWalletBundle(existing.id),
    messages: toPlayerChatMessages(state.messagesByPlayer[existing.id]),
    referralSummary: buildPlayerReferralSummary(existing),
  });
});

// Restore existing player session
app.get('/api/player/me', (req, res) => {
  const token = typeof req.headers['x-player-token'] === 'string' ? req.headers['x-player-token'] : undefined;
  const player = findPlayerByToken(token);
  if (!player) {
    res.status(404).json({ error: 'Session not found.' });
    return;
  }
  res.json({
    player: toPublicPlayer(player),
    leaderboard: buildLeaderboard(),
    manualStandings: sortedManualStandings(),
    settings: toPlayerSettings(state.settings),
    wallet: getPlayerWalletBundle(player.id),
    messages: toPlayerChatMessages(state.messagesByPlayer[player.id]),
    referralSummary: buildPlayerReferralSummary(player),
  });
});

// Player referral list
app.get('/api/player/referrals', (req, res) => {
  const token = typeof req.headers['x-player-token'] === 'string' ? req.headers['x-player-token'] : undefined;
  const player = findPlayerByToken(token);
  if (!player) {
    res.status(401).json({ error: 'Player session not found.' });
    return;
  }
  res.json({ referralSummary: buildPlayerReferralSummary(player) });
});

// Save target pillars without deducting yet (e.g. before adding money via QR)
app.post('/api/player/target', (req, res) => {
  const token = typeof req.headers['x-player-token'] === 'string' ? req.headers['x-player-token'] : undefined;
  const player = findPlayerByToken(token);
  if (!player) {
    res.status(401).json({ error: 'Player session not found.' });
    return;
  }
  if (player.status === 'BLOCKED') {
    res.status(403).json({ error: 'Your access has been blocked by the host.' });
    return;
  }

  const parsedBet = Number(req.body?.betAmount ?? req.body?.targetPillars);
  if (!isValidBetAmount(parsedBet)) {
    res.status(400).json({
      error: `Bet must be between ${formatRupees(MIN_BET)} and ${formatRupees(HIGH_STAKES_MAX_BET)} in steps of ${formatRupees(BET_STEP)}.`,
    });
    return;
  }

  let targetPillars = getTargetPillarsForBet(parsedBet);
  if (req.body?.betAmount !== undefined && req.body?.targetPillars !== undefined) {
    const requestedPillars = Number(req.body.targetPillars);
    if (!isValidPillarCount(requestedPillars)) {
      res.status(400).json({
        error: `Choose between ${MIN_PILLARS} and ${MAX_PILLARS} pillars.`,
      });
      return;
    }
    targetPillars = requestedPillars;
  }
  const multiplier = getMultiplierForPillars(targetPillars);
  const prizeAmount = calculatePrizeForSelection(parsedBet, targetPillars);

  player.targetPillars = targetPillars;
  player.entryAmount = parsedBet;
  player.prizeAmount = prizeAmount;
  player.entryPaidFromBalance = false;
  player.status = 'TARGET_SELECTED';
  player.screenshotConfirmed = false;
  player.prizePaid = false;
  player.updatedAt = Date.now();
  player.lastActiveAt = player.updatedAt;

  const feedItem = pushFeed(
    player,
    'TARGET_SET',
    `${player.name} selected ${formatRupees(parsedBet)} bet (${targetPillars} pillars, ${multiplier}x prize ${formatRupees(prizeAmount)})`,
    0
  );
  schedulePersist(true);
  emitPlayerUpdate(player);
  emitFeedItem(feedItem);

  res.json({ player: toPublicPlayer(player) });
});

// Pay bet amount directly from wallet balance and unlock play
app.post('/api/player/pay-entry', (req, res) => {
  const token = typeof req.headers['x-player-token'] === 'string' ? req.headers['x-player-token'] : undefined;
  const player = findPlayerByToken(token);
  if (!player) {
    res.status(401).json({ error: 'Player session not found.' });
    return;
  }
  if (player.status === 'BLOCKED') {
    res.status(403).json({ error: 'Your access has been blocked by the host.' });
    return;
  }

  const parsedBet = Number(req.body?.betAmount ?? req.body?.targetPillars);
  if (!isValidBetAmount(parsedBet)) {
    res.status(400).json({
      error: `Bet must be between ${formatRupees(MIN_BET)} and ${formatRupees(HIGH_STAKES_MAX_BET)} in steps of ${formatRupees(BET_STEP)}.`,
    });
    return;
  }

  if (player.balance < parsedBet) {
    const needed = roundMoney(parsedBet - player.balance);
    res.status(400).json({
      error: `Insufficient balance. Deposit ${formatRupees(needed)} more for a ${formatRupees(parsedBet)} bet.`,
      shortfall: needed,
    });
    return;
  }

  let targetPillars = getTargetPillarsForBet(parsedBet);
  if (req.body?.betAmount !== undefined && req.body?.targetPillars !== undefined) {
    const requestedPillars = Number(req.body.targetPillars);
    if (!isValidPillarCount(requestedPillars)) {
      res.status(400).json({
        error: `Choose between ${MIN_PILLARS} and ${MAX_PILLARS} pillars.`,
      });
      return;
    }
    targetPillars = requestedPillars;
  }
  const multiplier = getMultiplierForPillars(targetPillars);
  const prizeAmount = calculatePrizeForSelection(parsedBet, targetPillars);

  player.balance = roundMoney(player.balance - parsedBet);
  player.targetPillars = targetPillars;
  player.entryAmount = parsedBet;
  player.prizeAmount = prizeAmount;
  player.entryPaidFromBalance = true;
  player.screenshotConfirmed = true;
  player.prizePaid = false;
  player.status = 'APPROVED';
  player.currentRunId = null;
  player.liveScore = 0;
  player.updatedAt = Date.now();
  player.lastActiveAt = player.updatedAt;

  recordTransaction(
    player,
    'ENTRY_FEE',
    -parsedBet,
    `${formatRupees(parsedBet)} bet · ${targetPillars} pillars (${multiplier}x prize ${formatRupees(prizeAmount)})`
  );

  const feedItem = pushFeed(
    player,
    'APPROVED',
    `${player.name} placed ${formatRupees(parsedBet)} bet (${targetPillars} pillars, ${multiplier}x prize ${formatRupees(prizeAmount)})`,
    0
  );

  schedulePersist(true);
  emitPlayerUpdate(player);
  emitWalletUpdate(player);
  emitFeedItem(feedItem);

  res.json({
    player: toPublicPlayer(player),
    wallet: getPlayerWalletBundle(player.id),
  });
});

// Submit Add Money (deposit) request after scanning QR
app.post('/api/player/deposit', (req, res) => {
  const token = typeof req.headers['x-player-token'] === 'string' ? req.headers['x-player-token'] : undefined;
  const player = findPlayerByToken(token);
  if (!player) {
    res.status(401).json({ error: 'Player session not found.' });
    return;
  }
  if (player.status === 'BLOCKED') {
    res.status(403).json({ error: 'Your access has been blocked by the host.' });
    return;
  }

  const limits = resolvePaymentLimits(state.settings);
  const amount = roundMoney(Number(req.body?.amount));
  if (!Number.isFinite(amount) || amount < limits.minDeposit || amount > limits.maxDeposit) {
    res.status(400).json({ error: `Enter an amount between ${formatRupees(limits.minDeposit)} and ${formatRupees(limits.maxDeposit)}.` });
    return;
  }
  const screenshotNote = sanitizeNote(req.body?.note, 180);

  const deposit: DepositRequest = {
    id: crypto.randomUUID(),
    playerId: player.id,
    playerName: player.name,
    refCode: player.refCode,
    amount,
    screenshotNote,
    status: 'PENDING',
    createdAt: Date.now(),
    resolvedAt: null,
  };

  state.deposits.unshift(deposit);
  if (state.deposits.length > 200) state.deposits.length = 200;

  player.updatedAt = deposit.createdAt;
  player.lastActiveAt = deposit.createdAt;

  // Automatically log a chat message so host sees it immediately in the thread
  const noteSuffix = screenshotNote ? `\nNote: ${screenshotNote}` : '';
  const chatMsg = appendChatMessage(
    player,
    'player',
    `Add money request: ${formatRupees(amount)} (Ref: ${player.refCode}). I paid on the QR scanner and will send the screenshot here.${noteSuffix}`
  );

  const feedItem = pushFeed(
    player,
    'DEPOSIT_REQUEST',
    `${player.name} requested to add ${formatRupees(amount)} to balance`,
    0
  );

  schedulePersist(true);
  emitPlayerUpdate(player);
  emitWalletUpdate(player);
  emitFeedItem(feedItem);
  deliverPlayerChatMessage(player, chatMsg);
  scheduleAutoSupportReply(player.id);

  res.status(201).json({
    deposit,
    wallet: getPlayerWalletBundle(player.id),
    message: toPlayerChatMessage(chatMsg),
  });
});

// Submit Withdrawal request (minimum ₹300)
app.post('/api/player/withdraw', (req, res) => {
  const token = typeof req.headers['x-player-token'] === 'string' ? req.headers['x-player-token'] : undefined;
  const player = findPlayerByToken(token);
  if (!player) {
    res.status(401).json({ error: 'Player session not found.' });
    return;
  }

  const limits = resolvePaymentLimits(state.settings);
  const amount = roundMoney(Number(req.body?.amount));
  if (!Number.isFinite(amount) || amount < limits.minWithdrawal) {
    res.status(400).json({ error: `Minimum withdrawal is ${formatRupees(limits.minWithdrawal)}.` });
    return;
  }
  if (amount > limits.maxWithdrawal) {
    res.status(400).json({ error: `Maximum withdrawal is ${formatRupees(limits.maxWithdrawal)}.` });
    return;
  }
  if (amount > player.balance) {
    res.status(400).json({ error: `Insufficient balance. Available balance is ${formatRupees(player.balance)}.` });
    return;
  }
  const payoutDetails = sanitizeNote(req.body?.payoutDetails, 120);
  if (payoutDetails.length < 4) {
    res.status(400).json({ error: 'Enter your UPI ID or phone number to receive payout.' });
    return;
  }

  // Reserve balance atomically immediately
  player.balance = roundMoney(player.balance - amount);
  player.updatedAt = Date.now();
  player.lastActiveAt = player.updatedAt;

  const withdrawal: WithdrawalRequest = {
    id: crypto.randomUUID(),
    playerId: player.id,
    playerName: player.name,
    refCode: player.refCode,
    amount,
    payoutDetails,
    status: 'PENDING',
    createdAt: player.updatedAt,
    resolvedAt: null,
  };

  state.withdrawals.unshift(withdrawal);
  if (state.withdrawals.length > 200) state.withdrawals.length = 200;

  recordTransaction(player, 'WITHDRAWAL', -amount, `Withdrawal requested (${payoutDetails})`);

  const chatMsg = appendChatMessage(
    player,
    'player',
    `Withdrawal request: ${formatRupees(amount)}\nUPI / Phone: ${payoutDetails}\nRef: ${player.refCode}`
  );

  const feedItem = pushFeed(
    player,
    'WITHDRAW_REQUEST',
    `${player.name} requested withdrawal of ${formatRupees(amount)} to ${payoutDetails}`,
    0
  );

  schedulePersist(true);
  emitPlayerUpdate(player);
  emitWalletUpdate(player);
  emitFeedItem(feedItem);
  deliverPlayerChatMessage(player, chatMsg);
  scheduleAutoSupportReply(player.id);

  res.status(201).json({
    withdrawal,
    player: toPublicPlayer(player),
    wallet: getPlayerWalletBundle(player.id),
    message: toPlayerChatMessage(chatMsg),
  });
});

// Direct QR screenshot confirmation (legacy/direct flow without balance)
app.post('/api/player/confirm-screenshot', (req, res) => {
  const token = typeof req.headers['x-player-token'] === 'string' ? req.headers['x-player-token'] : undefined;
  const player = findPlayerByToken(token);
  if (!player) {
    res.status(401).json({ error: 'Player session not found.' });
    return;
  }
  if (player.status === 'BLOCKED') {
    res.status(403).json({ error: 'Your access has been blocked by the host.' });
    return;
  }
  if (!player.targetPillars) {
    res.status(400).json({ error: 'Please choose your target pillars first.' });
    return;
  }

  player.screenshotConfirmed = true;
  if (player.status !== 'APPROVED' && player.status !== 'PLAYING') {
    player.status = 'WAITING_APPROVAL';
  }
  player.updatedAt = Date.now();
  player.lastActiveAt = player.updatedAt;

  const feedItem = pushFeed(
    player,
    'SCREENSHOT_SENT',
    `${player.name} confirmed payment screenshot (${formatRupees(player.entryAmount)} for ${player.targetPillars} pillars)`,
    0
  );
  schedulePersist(true);
  emitPlayerUpdate(player);
  emitFeedItem(feedItem);

  res.json({ player: toPublicPlayer(player) });
});

// Host status check
app.get('/api/host/status', (req, res) => {
  const token = extractBearerToken(req);
  res.json({
    configured: Boolean(state.hostPasscodeHash && state.hostPasscodeSalt),
    authenticated: isValidHostToken(token),
  });
});

// First-time host passcode setup
app.post('/api/host/setup', (req, res) => {
  if (state.hostPasscodeHash && state.hostPasscodeSalt) {
    res.status(409).json({ error: 'Host passcode is already configured. Please sign in.' });
    return;
  }
  const passcode = typeof req.body?.passcode === 'string' ? req.body.passcode.trim() : '';
  if (passcode.length < 4 || passcode.length > 64) {
    res.status(400).json({ error: 'Passcode must be between 4 and 64 characters.' });
    return;
  }

  const { hash, salt } = hashPasscode(passcode);
  state.hostPasscodeHash = hash;
  state.hostPasscodeSalt = salt;

  const token = crypto.randomBytes(32).toString('hex');
  state.hostSessions.push({
    token,
    expiresAt: Date.now() + 7 * 24 * 60 * 60 * 1000,
  });
  schedulePersist(true);

  res.status(201).json({
    token,
    snapshot: buildHostSnapshot(),
  });
});

// Host login
app.post('/api/host/login', (req, res) => {
  if (!state.hostPasscodeHash || !state.hostPasscodeSalt) {
    res.status(409).json({ error: 'Host passcode has not been set up yet.' });
    return;
  }
  const passcode = typeof req.body?.passcode === 'string' ? req.body.passcode.trim() : '';
  if (!verifyPasscode(passcode, state.hostPasscodeHash, state.hostPasscodeSalt)) {
    res.status(401).json({ error: 'Incorrect host passcode.' });
    return;
  }

  const token = crypto.randomBytes(32).toString('hex');
  const now = Date.now();
  state.hostSessions = state.hostSessions.filter((s) => s.expiresAt > now).slice(-10);
  state.hostSessions.push({
    token,
    expiresAt: now + 7 * 24 * 60 * 60 * 1000,
  });
  schedulePersist(true);

  res.json({
    token,
    snapshot: buildHostSnapshot(),
  });
});

app.post('/api/host/logout', (req, res) => {
  const token = extractBearerToken(req);
  if (token) {
    state.hostSessions = state.hostSessions.filter((s) => s.token !== token);
    schedulePersist(true);
  }
  res.json({ ok: true });
});

app.post('/api/host/change-passcode', requireHost, (req, res) => {
  const nextPasscode = typeof req.body?.newPasscode === 'string' ? req.body.newPasscode.trim() : '';
  if (nextPasscode.length < 4 || nextPasscode.length > 64) {
    res.status(400).json({ error: 'New passcode must be between 4 and 64 characters.' });
    return;
  }
  const { hash, salt } = hashPasscode(nextPasscode);
  state.hostPasscodeHash = hash;
  state.hostPasscodeSalt = salt;
  schedulePersist(true);
  res.json({ ok: true });
});

app.get('/api/host/snapshot', requireHost, (_req, res) => {
  res.json(buildHostSnapshot());
});

// Host approve/reject Deposit (Add Money)
app.post('/api/host/deposit/:id/decision', requireHost, (req, res) => {
  const deposit = state.deposits.find((d) => d.id === req.params.id);
  if (!deposit) {
    res.status(404).json({ error: 'Deposit request not found.' });
    return;
  }
  if (deposit.status !== 'PENDING') {
    res.status(409).json({ error: 'This deposit request has already been processed.' });
    return;
  }
  const player = state.players.find((p) => p.id === deposit.playerId);
  const action = req.body?.action;

  if (action === 'APPROVE') {
    deposit.status = 'APPROVED';
    deposit.resolvedAt = Date.now();
    let referralResult: { referral: ReferralRecord; referrer: StoredPlayer | null } | null = null;
    if (player) {
      player.balance = roundMoney(player.balance + deposit.amount);
      player.updatedAt = deposit.resolvedAt;
      recordTransaction(player, 'DEPOSIT', deposit.amount, 'Balance added & approved by host');
      const chatMsg = appendChatMessage(
        player,
        'host',
        `Approved! ${formatRupees(deposit.amount)} has been added to your balance. Current balance: ${formatRupees(player.balance)}.`
      );
      const feedItem = pushFeed(
        player,
        'DEPOSIT_APPROVED',
        `Host approved ${formatRupees(deposit.amount)} deposit for ${player.name}`,
        0
      );
      referralResult = creditReferralBonusOnFirstDeposit(player, deposit.amount, deposit.resolvedAt);
      schedulePersist(true);
      emitPlayerUpdate(player);
      emitWalletUpdate(player);
      emitFeedItem(feedItem);
      deliverPlayerChatMessage(player, chatMsg);
      if (referralResult) {
        if (referralResult.referrer) {
          emitPlayerUpdate(referralResult.referrer);
          emitWalletUpdate(referralResult.referrer);
        }
        emitReferralUpdate(referralResult.referral.referrerId);
      }
    } else {
      schedulePersist(true);
      broadcastToHosts({
        type: 'host:wallet_requests_updated',
        deposits: state.deposits.slice(0, 100),
        withdrawals: state.withdrawals.slice(0, 100),
      });
    }
    res.json({
      deposit,
      referralBonus: referralResult
        ? {
            referrerName: referralResult.referral.referrerName,
            amount: referralResult.referral.bonusAmount,
            credited: referralResult.referral.bonusCredited,
          }
        : null,
    });
    return;
  }

  if (action === 'REJECT') {
    deposit.status = 'REJECTED';
    deposit.resolvedAt = Date.now();
    if (player) {
      const chatMsg = appendChatMessage(
        player,
        'host',
        `Your add-money request for ${formatRupees(deposit.amount)} could not be verified. Please share your payment screenshot here.`
      );
      schedulePersist(true);
      emitPlayerUpdate(player);
      emitWalletUpdate(player);
      sendToPlayer(player.id, { type: 'chat:message', message: chatMsg });
      broadcastToHosts({ type: 'host:chat_message', message: chatMsg, player: toPublicPlayer(player) });
    } else {
      schedulePersist(true);
    }
    res.json({ deposit });
    return;
  }

  res.status(400).json({ error: 'Unknown deposit action.' });
});

// Host approve (mark paid) or reject (refund) Withdrawal
app.post('/api/host/withdrawal/:id/decision', requireHost, (req, res) => {
  const withdrawal = state.withdrawals.find((w) => w.id === req.params.id);
  if (!withdrawal) {
    res.status(404).json({ error: 'Withdrawal request not found.' });
    return;
  }
  if (withdrawal.status !== 'PENDING') {
    res.status(409).json({ error: 'This withdrawal request has already been processed.' });
    return;
  }
  const player = state.players.find((p) => p.id === withdrawal.playerId);
  const action = req.body?.action;

  if (action === 'APPROVE') {
    withdrawal.status = 'APPROVED';
    withdrawal.resolvedAt = Date.now();
    if (player) {
      const chatMsg = appendChatMessage(
        player,
        'host',
        `Withdrawal paid! ${formatRupees(withdrawal.amount)} has been sent to ${withdrawal.payoutDetails}.`
      );
      const feedItem = pushFeed(
        player,
        'WITHDRAW_PAID',
        `Host marked ${formatRupees(withdrawal.amount)} withdrawal paid for ${player.name}`,
        0
      );
      schedulePersist(true);
      emitPlayerUpdate(player);
      emitWalletUpdate(player);
      emitFeedItem(feedItem);
      deliverPlayerChatMessage(player, chatMsg);
    } else {
      schedulePersist(true);
    }
    res.json({ withdrawal });
    return;
  }

  if (action === 'REJECT') {
    withdrawal.status = 'REJECTED';
    withdrawal.resolvedAt = Date.now();
    if (player) {
      player.balance = roundMoney(player.balance + withdrawal.amount);
      player.updatedAt = withdrawal.resolvedAt;
      recordTransaction(player, 'REFUND', withdrawal.amount, 'Withdrawal rejected — refunded to balance');
      const chatMsg = appendChatMessage(
        player,
        'host',
        `Your withdrawal of ${formatRupees(withdrawal.amount)} was declined and refunded to your balance (${formatRupees(player.balance)}).`
      );
      schedulePersist(true);
      emitPlayerUpdate(player);
      emitWalletUpdate(player);
      deliverPlayerChatMessage(player, chatMsg);
    } else {
      schedulePersist(true);
    }
    res.json({ withdrawal });
    return;
  }

  res.status(400).json({ error: 'Unknown withdrawal action.' });
});

// Host manual balance adjustment
app.post('/api/host/player/:id/adjust-balance', requireHost, (req, res) => {
  const player = state.players.find((p) => p.id === req.params.id);
  if (!player) {
    res.status(404).json({ error: 'Player not found.' });
    return;
  }
  const delta = roundMoney(Number(req.body?.amount));
  if (!Number.isFinite(delta) || delta === 0 || Math.abs(delta) > MAX_CONFIGURABLE_LIMIT) {
    res.status(400).json({ error: 'Enter a non-zero adjustment amount.' });
    return;
  }
  const nextBalance = roundMoney(player.balance + delta);
  if (nextBalance < 0) {
    res.status(400).json({ error: 'Balance cannot go below ₹0.' });
    return;
  }
  const note = sanitizeNote(req.body?.note, 100) || (delta > 0 ? 'Added by host' : 'Deducted by host');
  player.balance = nextBalance;
  player.updatedAt = Date.now();
  recordTransaction(player, 'HOST_ADJUST', delta, note);

  schedulePersist(true);
  emitPlayerUpdate(player);
  emitWalletUpdate(player);

  res.json({ player: toPublicPlayer(player) });
});

// Host set/reset player password (for recovery or legacy accounts created before passwords)
app.post('/api/host/player/:id/set-password', requireHost, (req, res) => {
  const player = state.players.find((p) => p.id === req.params.id);
  if (!player) {
    res.status(404).json({ error: 'Player not found.' });
    return;
  }
  const newPassword = typeof req.body?.newPassword === 'string' ? req.body.newPassword : '';
  if (newPassword.length < MIN_PLAYER_PASSWORD_LEN || newPassword.length > MAX_PLAYER_PASSWORD_LEN) {
    res.status(400).json({ error: `Password must be between ${MIN_PLAYER_PASSWORD_LEN} and ${MAX_PLAYER_PASSWORD_LEN} characters.` });
    return;
  }
  const { hash, salt } = hashPasscode(newPassword);
  player.passwordHash = hash;
  player.passwordSalt = salt;
  player.sessionToken = crypto.randomBytes(24).toString('hex');
  player.updatedAt = Date.now();
  schedulePersist(true);
  emitPlayerUpdate(player);
  res.json({ ok: true, player: toPublicPlayer(player) });
});

// Host decision on a player
app.post('/api/host/player/:id/decision', requireHost, (req, res) => {
  const playerId = req.params.id;
  const action = req.body?.action;
  const hostNote = req.body?.hostNote !== undefined ? sanitizeNote(req.body.hostNote) : undefined;

  const idx = state.players.findIndex((p) => p.id === playerId);
  if (idx === -1) {
    res.status(404).json({ error: 'Player not found.' });
    return;
  }

  const player = state.players[idx];
  const now = Date.now();

  if (action === 'DELETE') {
    sendToPlayer(player.id, { type: 'player:removed' });
    playerSockets.delete(player.id);
    delete state.messagesByPlayer[player.id];
    delete state.minesRoundsByPlayer[player.id];
    delete state.minesHistoryByPlayer[player.id];
    state.players.splice(idx, 1);
    schedulePersist(true);
    broadcastToHosts({ type: 'host:player_removed', playerId });
    broadcastLeaderboard();
    res.json({ ok: true, deletedId: playerId });
    return;
  }

  if (hostNote !== undefined) {
    player.hostNote = hostNote;
  }

  let feedItem: ScoreFeedItem | null = null;

  if (action === 'APPROVE') {
    if (!player.targetPillars) {
      player.targetPillars = STANDARD_PILLARS;
      player.entryAmount = MIN_BET;
      player.prizeAmount = calculatePrizeForBet(MIN_BET);
    }
    player.status = 'APPROVED';
    player.currentRunId = null;
    player.liveScore = 0;
    player.updatedAt = now;
    feedItem = pushFeed(player, 'APPROVED', `Host approved ${player.name} to play (${player.targetPillars} pillars)`, 0);
  } else if (action === 'RESET_REPLAY') {
    player.status = 'APPROVED';
    player.currentRunId = null;
    player.liveScore = 0;
    player.updatedAt = now;
    feedItem = pushFeed(player, 'APPROVED', `Host granted another round to ${player.name}`, 0);
  } else if (action === 'BLOCK') {
    const wasPlaying = player.status === 'PLAYING';
    player.status = 'BLOCKED';
    player.currentRunId = null;
    player.liveScore = 0;
    player.updatedAt = now;
    feedItem = pushFeed(player, 'BLOCKED', `Host blocked ${player.name} from playing`, player.lastScore ?? 0);
    if (wasPlaying) {
      sendToPlayer(player.id, { type: 'player:blocked', reason: 'Your access was paused or blocked by the host.' });
    }
  } else if (action === 'TOGGLE_PAID') {
    player.prizePaid = !player.prizePaid;
    player.updatedAt = now;
  } else if (action === 'NOTE_ONLY') {
    player.updatedAt = now;
  } else {
    res.status(400).json({ error: 'Unknown host action.' });
    return;
  }

  schedulePersist(true);
  emitPlayerUpdate(player);
  if (feedItem) emitFeedItem(feedItem);
  broadcastLeaderboard();

  res.json({ player: toPublicPlayer(player) });
});

app.post('/api/host/settings', requireHost, (req, res) => {
  if (typeof req.body?.signupsOpen === 'boolean') {
    state.settings.signupsOpen = req.body.signupsOpen;
  }

  const currentLimits = resolvePaymentLimits(state.settings);
  const parseLimitField = (raw: unknown, label: string, fallback: number): { ok: true; value: number } | { ok: false; error: string } => {
    if (raw === undefined || raw === null || raw === '') return { ok: true, value: fallback };
    const n = roundMoney(Number(raw));
    if (!Number.isFinite(n) || n < 1 || n > MAX_CONFIGURABLE_LIMIT) {
      return { ok: false, error: `${label} must be between ₹1 and ${formatRupees(MAX_CONFIGURABLE_LIMIT)}.` };
    }
    return { ok: true, value: n };
  };

  const minDepRes = parseLimitField(req.body?.minDeposit, 'Minimum deposit', currentLimits.minDeposit);
  if (!minDepRes.ok) {
    res.status(400).json({ error: minDepRes.error });
    return;
  }
  const maxDepRes = parseLimitField(req.body?.maxDeposit, 'Maximum deposit', currentLimits.maxDeposit);
  if (!maxDepRes.ok) {
    res.status(400).json({ error: maxDepRes.error });
    return;
  }
  const minWdrRes = parseLimitField(req.body?.minWithdrawal, 'Minimum withdrawal', currentLimits.minWithdrawal);
  if (!minWdrRes.ok) {
    res.status(400).json({ error: minWdrRes.error });
    return;
  }
  const maxWdrRes = parseLimitField(req.body?.maxWithdrawal, 'Maximum withdrawal', currentLimits.maxWithdrawal);
  if (!maxWdrRes.ok) {
    res.status(400).json({ error: maxWdrRes.error });
    return;
  }

  if (minDepRes.value > maxDepRes.value) {
    res.status(400).json({ error: 'Minimum deposit cannot be greater than maximum deposit.' });
    return;
  }
  if (minWdrRes.value > maxWdrRes.value) {
    res.status(400).json({ error: 'Minimum withdrawal cannot be greater than maximum withdrawal.' });
    return;
  }

  state.settings.minDeposit = minDepRes.value;
  state.settings.maxDeposit = maxDepRes.value;
  state.settings.minWithdrawal = minWdrRes.value;
  state.settings.maxWithdrawal = maxWdrRes.value;

  const currentMinesLimits = resolveMinesLimits(state.settings);
  const minesMinRes = parseLimitField(req.body?.minesMinBet, 'Minesweeper minimum bet', currentMinesLimits.minBet);
  if (!minesMinRes.ok) {
    res.status(400).json({ error: minesMinRes.error });
    return;
  }
  const minesMaxRes = parseLimitField(req.body?.minesMaxBet, 'Minesweeper maximum bet', currentMinesLimits.maxBet);
  if (!minesMaxRes.ok) {
    res.status(400).json({ error: minesMaxRes.error });
    return;
  }
  if (minesMinRes.value > minesMaxRes.value) {
    res.status(400).json({ error: 'Minesweeper minimum bet cannot be greater than maximum bet.' });
    return;
  }
  state.settings.minesMinBet = minesMinRes.value;
  state.settings.minesMaxBet = minesMaxRes.value;

  if (req.body?.minesHitChance !== undefined) {
    if (req.body.minesHitChance === null || req.body.minesHitChance === '') {
      state.settings.minesHitChance = null;
    } else {
      const chance = Number(req.body.minesHitChance);
      if (!Number.isFinite(chance) || chance < 0 || chance > 100) {
        res.status(400).json({ error: 'Mine hit probability must be between 0% and 100%.' });
        return;
      }
      state.settings.minesHitChance = Number(chance.toFixed(1));
    }
  }

  if (typeof req.body?.supportAutoReply === 'boolean') {
    state.settings.supportAutoReply = req.body.supportAutoReply;
    if (!state.settings.supportAutoReply) {
      for (const pid of [...pendingAutoReplies.keys()]) {
        cancelPendingAutoReply(pid);
      }
    }
  }

  schedulePersist(true);
  broadcastToHosts({ type: 'host:settings_updated', settings: { ...state.settings } });
  const playerSettings = toPlayerSettings(state.settings);
  for (const sockets of playerSockets.values()) {
    for (const ws of sockets) {
      safeSend(ws, { type: 'settings:update', settings: playerSettings });
    }
  }
  res.json({ settings: state.settings });
});

// Reliable HTTP fallback endpoints for Player & Host support chat
app.post('/api/player/chat/send', (req, res) => {
  const token = typeof req.headers['x-player-token'] === 'string' ? req.headers['x-player-token'] : undefined;
  const player = findPlayerByToken(token);
  if (!player) {
    res.status(401).json({ error: 'Player session not found.' });
    return;
  }
  const text = sanitizeNote(req.body?.text, 600);
  const imageDataUrl = sanitizeImageDataUrl(req.body?.imageDataUrl);
  if (!text && !imageDataUrl) {
    res.status(400).json({ error: 'Message text or image is required.' });
    return;
  }
  const chatMsg = appendChatMessage(player, 'player', text, imageDataUrl);
  schedulePersist(true);
  deliverPlayerChatMessage(player, chatMsg);
  scheduleAutoSupportReply(player.id);
  res.status(201).json({ message: toPlayerChatMessage(chatMsg) });
});

app.post('/api/host/chat/send', requireHost, (req, res) => {
  const playerId = typeof req.body?.playerId === 'string' ? req.body.playerId : '';
  const player = state.players.find((p) => p.id === playerId);
  if (!player) {
    res.status(404).json({ error: 'Player not found.' });
    return;
  }
  const text = sanitizeNote(req.body?.text, 600);
  const imageDataUrl = sanitizeImageDataUrl(req.body?.imageDataUrl);
  if (!text && !imageDataUrl) {
    res.status(400).json({ error: 'Message text or image is required.' });
    return;
  }
  cancelPendingAutoReply(player.id);
  player.autoReplyPaused = true;
  const chatMsg = appendChatMessage(player, 'host', text, imageDataUrl, false);
  schedulePersist(true);
  deliverPlayerChatMessage(player, chatMsg);
  sendToPlayer(player.id, {
    type: 'player:sync',
    player: toPublicPlayer(player),
    settings: toPlayerSettings(state.settings),
  });
  res.status(201).json({ message: chatMsg, player: toHostPlayer(player) });
});

app.post('/api/host/chat/toggle-auto-reply', requireHost, (req, res) => {
  if (typeof req.body?.enabled === 'boolean') {
    state.settings.supportAutoReply = req.body.enabled;
    if (!state.settings.supportAutoReply) {
      for (const pid of [...pendingAutoReplies.keys()]) {
        cancelPendingAutoReply(pid);
      }
    }
    schedulePersist(true);
    broadcastToHosts({ type: 'host:settings_updated', settings: { ...state.settings } });
    res.json({ settings: state.settings });
    return;
  }

  const playerId = typeof req.body?.playerId === 'string' ? req.body.playerId : '';
  const paused = req.body?.paused;
  if (!playerId || typeof paused !== 'boolean') {
    res.status(400).json({ error: 'Provide either enabled (boolean) or playerId + paused (boolean).' });
    return;
  }
  const player = state.players.find((p) => p.id === playerId);
  if (!player) {
    res.status(404).json({ error: 'Player not found.' });
    return;
  }
  player.autoReplyPaused = paused;
  if (paused) {
    cancelPendingAutoReply(player.id);
  }
  schedulePersist(true);
  broadcastToHosts({ type: 'host:player_updated', player: toHostPlayer(player) });
  res.json({ player: toHostPlayer(player) });
});

app.post('/api/host/clear-feed', requireHost, (_req, res) => {
  state.feed = [];
  schedulePersist(true);
  broadcastToHosts({ type: 'host:snapshot', snapshot: buildHostSnapshot() });
  res.json({ ok: true });
});

// Download ready-to-build Android APK project bundles (Host-only, authenticated)
app.get('/api/host/android-project/:target', requireHost, (req, res) => {
  const target = req.params.target;
  const filename =
    target === 'player'
      ? 'skypillar-player-android.zip'
      : target === 'host'
        ? 'skypillar-host-android.zip'
        : null;
  if (!filename) {
    res.status(400).json({ error: 'Invalid Android project target.' });
    return;
  }
  const bundlePath = path.resolve(__dirname, 'android-bundles', filename);
  if (!fs.existsSync(bundlePath)) {
    res.status(404).json({ error: 'Android project bundle not found.' });
    return;
  }
  res.download(bundlePath, filename);
});

// Verified leaderboard moderation: hide/show existing real player entries
app.post('/api/host/leaderboard/toggle-hide', requireHost, (req, res) => {
  const playerId = typeof req.body?.playerId === 'string' ? req.body.playerId : '';
  const player = state.players.find((p) => p.id === playerId);
  if (!player) {
    res.status(404).json({ error: 'Player not found.' });
    return;
  }
  player.hiddenFromLeaderboard =
    typeof req.body?.hidden === 'boolean' ? req.body.hidden : !player.hiddenFromLeaderboard;
  player.updatedAt = Date.now();
  schedulePersist(true);
  emitPlayerUpdate(player);
  broadcastLeaderboard();
  res.json({ player: toPublicPlayer(player), leaderboard: buildLeaderboard() });
});

// Verified leaderboard season reset (starts a fresh board without touching balances or history)
app.post('/api/host/leaderboard/reset-season', requireHost, (_req, res) => {
  state.settings.leaderboardSeasonResetAt = Date.now();
  schedulePersist(true);
  broadcastToHosts({ type: 'host:settings_updated', settings: { ...state.settings } });
  const playerSettingsReset = toPlayerSettings(state.settings);
  for (const sockets of playerSockets.values()) {
    for (const ws of sockets) {
      safeSend(ws, { type: 'settings:update', settings: playerSettingsReset });
    }
  }
  broadcastLeaderboard();
  res.json({ settings: state.settings, leaderboard: buildLeaderboard() });
});

app.post('/api/host/leaderboard/clear-season', requireHost, (_req, res) => {
  state.settings.leaderboardSeasonResetAt = null;
  schedulePersist(true);
  broadcastToHosts({ type: 'host:settings_updated', settings: { ...state.settings } });
  const playerSettingsClear = toPlayerSettings(state.settings);
  for (const sockets of playerSockets.values()) {
    for (const ws of sockets) {
      safeSend(ws, { type: 'settings:update', settings: playerSettingsClear });
    }
  }
  broadcastLeaderboard();
  res.json({ settings: state.settings, leaderboard: buildLeaderboard() });
});

// Separate Offline / Manual Standings CRUD (never mixed with verified online payouts)
app.post('/api/host/manual-standings', requireHost, (req, res) => {
  const name = typeof req.body?.name === 'string' ? req.body.name.trim().slice(0, 32) : '';
  const bestScore = Number(req.body?.bestScore);
  const wins = Number(req.body?.wins ?? 0);
  const note = typeof req.body?.note === 'string' ? req.body.note.trim().slice(0, 60) : '';

  if (name.length < 2) {
    res.status(400).json({ error: 'Enter a name (at least 2 characters).' });
    return;
  }
  if (!Number.isFinite(bestScore) || bestScore < 0 || bestScore > 10000) {
    res.status(400).json({ error: 'Enter a valid score between 0 and 10,000.' });
    return;
  }
  if (!Number.isFinite(wins) || wins < 0 || wins > 1000) {
    res.status(400).json({ error: 'Enter a valid wins count.' });
    return;
  }

  const entry: ManualStandingEntry = {
    id: crypto.randomUUID(),
    name,
    bestScore: Math.round(bestScore),
    wins: Math.round(wins),
    note,
    updatedAt: Date.now(),
  };
  state.manualStandings.unshift(entry);
  if (state.manualStandings.length > 100) {
    state.manualStandings.length = 100;
  }
  schedulePersist(true);
  broadcastManualStandings();
  res.status(201).json({ entry, manualStandings: sortedManualStandings() });
});

app.put('/api/host/manual-standings/:id', requireHost, (req, res) => {
  const entry = state.manualStandings.find((m) => m.id === req.params.id);
  if (!entry) {
    res.status(404).json({ error: 'Entry not found.' });
    return;
  }
  const name = typeof req.body?.name === 'string' ? req.body.name.trim().slice(0, 32) : entry.name;
  const bestScore = req.body?.bestScore !== undefined ? Number(req.body.bestScore) : entry.bestScore;
  const wins = req.body?.wins !== undefined ? Number(req.body.wins) : entry.wins;
  const note = typeof req.body?.note === 'string' ? req.body.note.trim().slice(0, 60) : entry.note;

  if (name.length < 2) {
    res.status(400).json({ error: 'Enter a name (at least 2 characters).' });
    return;
  }
  if (!Number.isFinite(bestScore) || bestScore < 0 || bestScore > 10000) {
    res.status(400).json({ error: 'Enter a valid score between 0 and 10,000.' });
    return;
  }
  if (!Number.isFinite(wins) || wins < 0 || wins > 1000) {
    res.status(400).json({ error: 'Enter a valid wins count.' });
    return;
  }

  entry.name = name;
  entry.bestScore = Math.round(bestScore);
  entry.wins = Math.round(wins);
  entry.note = note;
  entry.updatedAt = Date.now();
  schedulePersist(true);
  broadcastManualStandings();
  res.json({ entry, manualStandings: sortedManualStandings() });
});

app.delete('/api/host/manual-standings/:id', requireHost, (req, res) => {
  const idx = state.manualStandings.findIndex((m) => m.id === req.params.id);
  if (idx === -1) {
    res.status(404).json({ error: 'Entry not found.' });
    return;
  }
  state.manualStandings.splice(idx, 1);
  schedulePersist(true);
  broadcastManualStandings();
  res.json({ ok: true, manualStandings: sortedManualStandings() });
});

// Connected Minesweeper game routes (uses the exact same SkyPillar player account & rupee balance)
const MINES_GRID_SIZE = 25;
const MIN_MINES_COUNT = 3;
const MAX_MINES_COUNT = 24;
// Calibrated exact probability factor: 0.968 * (25 / 22) === 1.10x on first safe tile with 3 mines
const MINES_HOUSE_FACTOR = 0.968;

function calculateMinesMultiplier(minesCount: number, safeRevealed: number): number {
  if (safeRevealed <= 0) return 1;
  const safeTotal = MINES_GRID_SIZE - minesCount;
  const clamped = Math.min(safeTotal, safeRevealed);
  let survivalProb = 1;
  for (let i = 0; i < clamped; i++) {
    survivalProb *= (safeTotal - i) / (MINES_GRID_SIZE - i);
  }
  const raw = MINES_HOUSE_FACTOR / survivalProb;
  return Math.floor(raw * 100 + 1e-9) / 100;
}

function getMinesNextSafeChance(minesCount: number, safeRevealed: number): number {
  const remainingTiles = MINES_GRID_SIZE - safeRevealed;
  const remainingSafe = MINES_GRID_SIZE - minesCount - safeRevealed;
  if (remainingTiles <= 0 || remainingSafe <= 0) return 0;
  return Number(((remainingSafe / remainingTiles) * 100).toFixed(1));
}

function buildMinesRevealedMultipliers(minesCount: number, revealedTiles: number[]): Record<string, number> {
  const map: Record<string, number> = {};
  revealedTiles.forEach((tileIdx, orderIdx) => {
    map[String(tileIdx)] = calculateMinesMultiplier(minesCount, orderIdx + 1);
  });
  return map;
}

function pickMinesPositionsServer(count: number): number[] {
  const indices = Array.from({ length: MINES_GRID_SIZE }, (_, i) => i);
  for (let i = indices.length - 1; i > 0; i--) {
    const j = crypto.randomInt(0, i + 1);
    const tmp = indices[i];
    indices[i] = indices[j];
    indices[j] = tmp;
  }
  return indices.slice(0, count);
}

function toPublicMinesRound(round: MinesRound) {
  const safeCount = round.revealedTiles.length;
  const safeTotal = MINES_GRID_SIZE - round.minesCount;
  const currentMultiplier = safeCount > 0 ? calculateMinesMultiplier(round.minesCount, safeCount) : 1;
  const nextMultiplier = safeCount < safeTotal ? calculateMinesMultiplier(round.minesCount, safeCount + 1) : currentMultiplier;
  return {
    id: round.id,
    betAmount: round.betAmount,
    minesCount: round.minesCount,
    revealedTiles: [...round.revealedTiles],
    revealedMultipliers: buildMinesRevealedMultipliers(round.minesCount, round.revealedTiles),
    currentMultiplier,
    nextMultiplier,
    cashoutValue: safeCount > 0 ? roundMoney(round.betAmount * currentMultiplier) : 0,
    nextOdds: getMinesNextSafeChance(round.minesCount, safeCount),
    startedAt: round.startedAt,
  };
}

function pushMinesHistory(playerId: string, entry: MinesHistoryEntry): void {
  if (!state.minesHistoryByPlayer[playerId]) {
    state.minesHistoryByPlayer[playerId] = [];
  }
  state.minesHistoryByPlayer[playerId].unshift(entry);
  if (state.minesHistoryByPlayer[playerId].length > 20) {
    state.minesHistoryByPlayer[playerId].length = 20;
  }
}

app.get('/api/mines/state', (req, res) => {
  const token = typeof req.headers['x-player-token'] === 'string' ? req.headers['x-player-token'] : undefined;
  const player = findPlayerByToken(token);
  if (!player) {
    res.status(401).json({ error: 'Please log in with your SkyPillar account to play Minesweeper.' });
    return;
  }
  const active = state.minesRoundsByPlayer[player.id] ?? null;
  res.json({
    player: toPublicPlayer(player),
    balance: player.balance,
    limits: resolveMinesLimits(state.settings),
    activeRound: active ? toPublicMinesRound(active) : null,
    history: state.minesHistoryByPlayer[player.id] ?? [],
  });
});

app.post('/api/mines/start', (req, res) => {
  const token = typeof req.headers['x-player-token'] === 'string' ? req.headers['x-player-token'] : undefined;
  const player = findPlayerByToken(token);
  if (!player) {
    res.status(401).json({ error: 'Please log in with your SkyPillar account to play Minesweeper.' });
    return;
  }
  if (player.status === 'BLOCKED') {
    res.status(403).json({ error: 'Your account is currently blocked from playing.' });
    return;
  }
  if (state.minesRoundsByPlayer[player.id]) {
    res.status(409).json({
      error: 'Finish or cash out your active Minesweeper round first.',
      activeRound: toPublicMinesRound(state.minesRoundsByPlayer[player.id]),
    });
    return;
  }

  const minesLimits = resolveMinesLimits(state.settings);
  const rawBet = Number(req.body?.betAmount);
  const rawMines = Number(req.body?.minesCount);
  if (!Number.isFinite(rawBet) || rawBet < minesLimits.minBet) {
    res.status(400).json({ error: `Enter a bet of at least ${formatRupees(minesLimits.minBet)}.` });
    return;
  }
  if (rawBet > minesLimits.maxBet) {
    res.status(400).json({ error: `Maximum bet for Minesweeper is ${formatRupees(minesLimits.maxBet)}.` });
    return;
  }
  const betAmount = roundMoney(rawBet);
  if (betAmount > player.balance) {
    res.status(400).json({ error: `Insufficient balance (${formatRupees(player.balance)} available). Deposit on SkyPillar first.` });
    return;
  }
  const minesCount = Math.round(rawMines);
  if (!Number.isInteger(minesCount) || minesCount < MIN_MINES_COUNT || minesCount > MAX_MINES_COUNT) {
    res.status(400).json({ error: `Choose between ${MIN_MINES_COUNT} and ${MAX_MINES_COUNT} mines.` });
    return;
  }

  player.balance = roundMoney(player.balance - betAmount);
  player.updatedAt = Date.now();
  player.lastActiveAt = player.updatedAt;
  recordTransaction(player, 'ENTRY_FEE', -betAmount, `Minesweeper bet (${minesCount} mines)`);

  const round: MinesRound = {
    id: crypto.randomUUID(),
    playerId: player.id,
    betAmount,
    minesCount,
    minePositions: pickMinesPositionsServer(minesCount),
    revealedTiles: [],
    startedAt: Date.now(),
  };
  state.minesRoundsByPlayer[player.id] = round;

  const feedItem = pushFeed(player, 'RUN_STARTED', `${player.name} started Minesweeper (${formatRupees(betAmount)}, ${minesCount} mines)`, 0);
  schedulePersist(true);
  emitPlayerUpdate(player);
  emitWalletUpdate(player);
  emitFeedItem(feedItem);

  res.status(201).json({
    player: toPublicPlayer(player),
    balance: player.balance,
    activeRound: toPublicMinesRound(round),
    history: state.minesHistoryByPlayer[player.id] ?? [],
  });
});

app.post('/api/mines/reveal', (req, res) => {
  const token = typeof req.headers['x-player-token'] === 'string' ? req.headers['x-player-token'] : undefined;
  const player = findPlayerByToken(token);
  if (!player) {
    res.status(401).json({ error: 'Please log in again.' });
    return;
  }
  const round = state.minesRoundsByPlayer[player.id];
  if (!round) {
    res.status(404).json({ error: 'No active Minesweeper round.' });
    return;
  }

  const tileIndex = Number(req.body?.index);
  if (!Number.isInteger(tileIndex) || tileIndex < 0 || tileIndex >= MINES_GRID_SIZE) {
    res.status(400).json({ error: 'Invalid tile index.' });
    return;
  }
  if (round.revealedTiles.includes(tileIndex)) {
    res.status(400).json({ error: 'Tile already revealed.' });
    return;
  }

  let isMine = round.minePositions.includes(tileIndex);
  const customChance = state.settings.minesHitChance;
  if (typeof customChance === 'number' && Number.isFinite(customChance) && customChance >= 0 && customChance <= 100) {
    const roll = crypto.randomInt(0, 10000) / 100;
    const shouldHitMine = roll < customChance;
    if (shouldHitMine && !isMine) {
      // Swap one unrevealed existing mine into tileIndex to keep exact mine count
      const swapPos = round.minePositions.findIndex((m) => !round.revealedTiles.includes(m));
      if (swapPos !== -1) {
        round.minePositions[swapPos] = tileIndex;
        isMine = true;
      }
    } else if (!shouldHitMine && isMine) {
      // Move this mine onto a random unrevealed safe tile so revealed safe tiles never overlap mines
      const revealedSet = new Set(round.revealedTiles);
      const mineSet = new Set(round.minePositions);
      const safeCandidates: number[] = [];
      for (let i = 0; i < MINES_GRID_SIZE; i++) {
        if (i !== tileIndex && !revealedSet.has(i) && !mineSet.has(i)) {
          safeCandidates.push(i);
        }
      }
      if (safeCandidates.length > 0) {
        const replacement = safeCandidates[crypto.randomInt(0, safeCandidates.length)];
        const mineIdx = round.minePositions.indexOf(tileIndex);
        if (mineIdx !== -1) {
          round.minePositions[mineIdx] = replacement;
          isMine = false;
        }
      }
    }
  }
  if (isMine) {
    const revealedMultipliers = buildMinesRevealedMultipliers(round.minesCount, round.revealedTiles);
    const minePositions = [...round.minePositions];
    const revealedTiles = [...round.revealedTiles];
    const entry: MinesHistoryEntry = {
      id: round.id,
      won: false,
      betAmount: round.betAmount,
      minesCount: round.minesCount,
      gemsFound: revealedTiles.length,
      multiplier: 0,
      payout: 0,
      endedAt: Date.now(),
    };
    delete state.minesRoundsByPlayer[player.id];
    pushMinesHistory(player.id, entry);
    player.updatedAt = Date.now();
    player.lastActiveAt = player.updatedAt;
    const feedItem = pushFeed(
      player,
      'RUN_FINISHED',
      `${player.name} hit a mine in Minesweeper (lost ${formatRupees(round.betAmount)}, ${revealedTiles.length} safe)`,
      revealedTiles.length,
      false
    );
    schedulePersist(true);
    emitPlayerUpdate(player);
    emitFeedItem(feedItem);

    res.json({
      result: 'mine',
      index: tileIndex,
      minePositions,
      revealedTiles,
      revealedMultipliers,
      betAmount: round.betAmount,
      minesCount: round.minesCount,
      player: toPublicPlayer(player),
      balance: player.balance,
      history: state.minesHistoryByPlayer[player.id] ?? [],
    });
    return;
  }

  round.revealedTiles.push(tileIndex);
  const safeCount = round.revealedTiles.length;
  const safeTotal = MINES_GRID_SIZE - round.minesCount;
  const multiplier = calculateMinesMultiplier(round.minesCount, safeCount);
  const cashoutValue = roundMoney(round.betAmount * multiplier);
  const revealedMultipliers = buildMinesRevealedMultipliers(round.minesCount, round.revealedTiles);

  if (safeCount >= safeTotal) {
    // Full clear -> automatic max cash-out credited straight to SkyPillar balance
    const minePositions = [...round.minePositions];
    const revealedTiles = [...round.revealedTiles];
    player.balance = roundMoney(player.balance + cashoutValue);
    player.updatedAt = Date.now();
    player.lastActiveAt = player.updatedAt;
    recordTransaction(player, 'PRIZE_WIN', cashoutValue, `Minesweeper full clear (${multiplier.toFixed(2)}x)`);
    delete state.minesRoundsByPlayer[player.id];
    pushMinesHistory(player.id, {
      id: round.id,
      won: true,
      betAmount: round.betAmount,
      minesCount: round.minesCount,
      gemsFound: safeCount,
      multiplier,
      payout: cashoutValue,
      endedAt: Date.now(),
    });
    const feedItem = pushFeed(
      player,
      'RUN_FINISHED',
      `${player.name} cleared Minesweeper at ${multiplier.toFixed(2)}x (+${formatRupees(cashoutValue)})`,
      safeCount,
      true
    );
    schedulePersist(true);
    emitPlayerUpdate(player);
    emitWalletUpdate(player);
    emitFeedItem(feedItem);

    res.json({
      result: 'clear',
      index: tileIndex,
      multiplier,
      payout: cashoutValue,
      minePositions,
      revealedTiles,
      revealedMultipliers,
      betAmount: round.betAmount,
      minesCount: round.minesCount,
      player: toPublicPlayer(player),
      balance: player.balance,
      history: state.minesHistoryByPlayer[player.id] ?? [],
    });
    return;
  }

  schedulePersist(true);
  res.json({
    result: 'gem',
    index: tileIndex,
    tileMultiplier: multiplier,
    tileValue: cashoutValue,
    activeRound: toPublicMinesRound(round),
    player: toPublicPlayer(player),
    balance: player.balance,
  });
});

app.post('/api/mines/cashout', (req, res) => {
  const token = typeof req.headers['x-player-token'] === 'string' ? req.headers['x-player-token'] : undefined;
  const player = findPlayerByToken(token);
  if (!player) {
    res.status(401).json({ error: 'Please log in again.' });
    return;
  }
  const round = state.minesRoundsByPlayer[player.id];
  if (!round) {
    res.status(404).json({ error: 'No active Minesweeper round.' });
    return;
  }
  if (round.revealedTiles.length === 0) {
    res.status(400).json({ error: 'Reveal at least one safe block before cashing out.' });
    return;
  }

  const safeCount = round.revealedTiles.length;
  const multiplier = calculateMinesMultiplier(round.minesCount, safeCount);
  const payout = roundMoney(round.betAmount * multiplier);
  const minePositions = [...round.minePositions];
  const revealedTiles = [...round.revealedTiles];
  const revealedMultipliers = buildMinesRevealedMultipliers(round.minesCount, round.revealedTiles);

  player.balance = roundMoney(player.balance + payout);
  player.updatedAt = Date.now();
  player.lastActiveAt = player.updatedAt;
  recordTransaction(player, 'PRIZE_WIN', payout, `Minesweeper cash out (${multiplier.toFixed(2)}x)`);
  delete state.minesRoundsByPlayer[player.id];
  pushMinesHistory(player.id, {
    id: round.id,
    won: true,
    betAmount: round.betAmount,
    minesCount: round.minesCount,
    gemsFound: safeCount,
    multiplier,
    payout,
    endedAt: Date.now(),
  });
  const feedItem = pushFeed(
    player,
    'RUN_FINISHED',
    `${player.name} cashed out Minesweeper at ${multiplier.toFixed(2)}x (+${formatRupees(payout)})`,
    safeCount,
    true
  );
  schedulePersist(true);
  emitPlayerUpdate(player);
  emitWalletUpdate(player);
  emitFeedItem(feedItem);

  res.json({
    result: 'cashout',
    multiplier,
    payout,
    minePositions,
    revealedTiles,
    revealedMultipliers,
    betAmount: round.betAmount,
    minesCount: round.minesCount,
    player: toPublicPlayer(player),
    balance: player.balance,
    history: state.minesHistoryByPlayer[player.id] ?? [],
  });
});

const server = http.createServer(app);
const wss = new WebSocketServer({ server, path: '/ws', maxPayload: 512 * 1024 });

interface ClientMeta {
  role: 'unknown' | 'player' | 'host';
  playerId?: string;
}

const socketMeta = new WeakMap<WebSocket, ClientMeta>();

wss.on('connection', (ws) => {
  socketMeta.set(ws, { role: 'unknown' });

  ws.on('message', (raw) => {
    let msg: Record<string, unknown>;
    try {
      msg = JSON.parse(String(raw));
    } catch {
      return;
    }

    const type = msg.type;

    if (type === 'auth:host') {
      const token = typeof msg.token === 'string' ? msg.token : undefined;
      if (!isValidHostToken(token)) {
        safeSend(ws, { type: 'auth:error', error: 'Invalid host session.' });
        return;
      }
      socketMeta.set(ws, { role: 'host' });
      hostSockets.add(ws);
      safeSend(ws, { type: 'host:snapshot', snapshot: buildHostSnapshot() });
      return;
    }

    if (type === 'auth:player') {
      const token = typeof msg.token === 'string' ? msg.token : undefined;
      const player = findPlayerByToken(token);
      if (!player) {
        safeSend(ws, { type: 'auth:error', error: 'Player session expired.' });
        return;
      }
      socketMeta.set(ws, { role: 'player', playerId: player.id });
      let set = playerSockets.get(player.id);
      if (!set) {
        set = new Set();
        playerSockets.set(player.id, set);
      }
      set.add(ws);
      syncPlayerOnline(player.id);
      safeSend(ws, {
        type: 'player:sync',
        player: toPublicPlayer(player),
        leaderboard: buildLeaderboard(),
        manualStandings: sortedManualStandings(),
        settings: toPlayerSettings(state.settings),
      });
      safeSend(ws, {
        type: 'wallet:update',
        balance: player.balance,
        ...getPlayerWalletBundle(player.id),
      });
      safeSend(ws, {
        type: 'chat:history',
        messages: toPlayerChatMessages(state.messagesByPlayer[player.id]),
      });
      safeSend(ws, {
        type: 'referrals:update',
        referralSummary: buildPlayerReferralSummary(player),
      });
      return;
    }

    const meta = socketMeta.get(ws);
    if (!meta || meta.role === 'unknown') return;

    // Chat messages (both host & player)
    if (type === 'chat:send') {
      const text = sanitizeNote(msg.text, 600);
      const imageDataUrl = sanitizeImageDataUrl(msg.imageDataUrl);
      if (!text && !imageDataUrl) return;

      if (meta.role === 'player' && meta.playerId) {
        const player = state.players.find((p) => p.id === meta.playerId);
        if (!player) return;
        const chatMsg = appendChatMessage(player, 'player', text, imageDataUrl);
        schedulePersist(true);
        deliverPlayerChatMessage(player, chatMsg);
        scheduleAutoSupportReply(player.id);
      } else if (meta.role === 'host') {
        const targetPlayerId = typeof msg.playerId === 'string' ? msg.playerId : '';
        const player = state.players.find((p) => p.id === targetPlayerId);
        if (!player) return;
        cancelPendingAutoReply(player.id);
        player.autoReplyPaused = true;
        const chatMsg = appendChatMessage(player, 'host', text, imageDataUrl, false);
        schedulePersist(true);
        deliverPlayerChatMessage(player, chatMsg);
        sendToPlayer(player.id, {
          type: 'player:sync',
          player: toPublicPlayer(player),
          settings: toPlayerSettings(state.settings),
        });
      }
      return;
    }

    if (type === 'chat:read') {
      if (meta.role === 'player' && meta.playerId) {
        const player = state.players.find((p) => p.id === meta.playerId);
        if (player && player.unreadByPlayer > 0) {
          player.unreadByPlayer = 0;
          schedulePersist();
          emitPlayerUpdate(player);
        }
      } else if (meta.role === 'host') {
        const targetPlayerId = typeof msg.playerId === 'string' ? msg.playerId : '';
        const player = state.players.find((p) => p.id === targetPlayerId);
        if (player && player.unreadByHost > 0) {
          player.unreadByHost = 0;
          schedulePersist();
          broadcastToHosts({ type: 'host:player_updated', player: toHostPlayer(player) });
        }
      }
      return;
    }

    if (meta.role !== 'player' || !meta.playerId) return;
    const player = state.players.find((p) => p.id === meta.playerId);
    if (!player) return;

    if (type === 'game:start') {
      if (player.status === 'BLOCKED') {
        safeSend(ws, { type: 'player:blocked', reason: 'Your access has been blocked by the host.' });
        return;
      }
      if (player.status !== 'APPROVED' && player.status !== 'PLAYING') {
        safeSend(ws, { type: 'game:denied', reason: 'Pay from your balance or wait for host approval before starting.' });
        return;
      }
      if (!player.targetPillars) {
        safeSend(ws, { type: 'game:denied', reason: 'Choose a pillar target first.' });
        return;
      }
      const runId = crypto.randomUUID();
      player.currentRunId = runId;
      player.status = 'PLAYING';
      player.liveScore = 0;
      player.updatedAt = Date.now();
      player.lastActiveAt = player.updatedAt;
      activeRunStartTimes.set(runId, player.updatedAt);

      const feedItem = pushFeed(
        player,
        'RUN_STARTED',
        `${player.name} started playing (target: ${player.targetPillars} pillars)`,
        0
      );
      schedulePersist();
      safeSend(ws, {
        type: 'game:started',
        runId,
        targetPillars: player.targetPillars,
        betAmount: player.entryAmount || MIN_BET,
      });
      emitPlayerUpdate(player);
      emitFeedItem(feedItem);
      return;
    }

    if (type === 'game:score') {
      const runId = typeof msg.runId === 'string' ? msg.runId : '';
      const rawScore = Number(msg.score);
      if (player.status !== 'PLAYING' || !player.currentRunId || runId !== player.currentRunId) {
        return;
      }
      if (!Number.isInteger(rawScore) || rawScore < player.liveScore || rawScore - player.liveScore > 5) {
        return;
      }

      player.liveScore = rawScore;
      if (rawScore > player.bestScore) {
        player.bestScore = rawScore;
      }
      player.updatedAt = Date.now();
      player.lastActiveAt = player.updatedAt;

      const crossedTargetNow = player.targetPillars !== null && rawScore === player.targetPillars;
      broadcastToHosts({ type: 'host:player_updated', player: toPublicPlayer(player) });

      if (crossedTargetNow) {
        const feedItem = pushFeed(
          player,
          'SCORE_LIVE',
          `${player.name} crossed their target of ${player.targetPillars} pillars!`,
          rawScore,
          true
        );
        emitFeedItem(feedItem);
      } else if (rawScore > 0 && rawScore % 5 === 0) {
        const feedItem = pushFeed(
          player,
          'SCORE_LIVE',
          `${player.name} passed ${rawScore} pillars live`,
          rawScore,
          null
        );
        emitFeedItem(feedItem);
      }
      return;
    }

    if (type === 'game:over') {
      const runId = typeof msg.runId === 'string' ? msg.runId : '';
      const rawScore = Number(msg.score);
      if (!player.currentRunId || runId !== player.currentRunId) {
        return;
      }
      const target = player.targetPillars ?? STANDARD_PILLARS;
      const finalScore =
        Number.isInteger(rawScore) && rawScore >= player.liveScore && rawScore - player.liveScore <= 5
          ? rawScore
          : player.liveScore;
      const startedAt = activeRunStartTimes.get(runId) ?? Date.now();
      activeRunStartTimes.delete(runId);

      const won = finalScore >= target;
      const prizeAmount =
        player.prizeAmount || calculatePrizeForSelection(player.entryAmount || MIN_BET, target);
      let prizeCredited = false;

      if (won) {
        player.balance = roundMoney(player.balance + prizeAmount);
        prizeCredited = true;
        recordTransaction(
          player,
          'PRIZE_WIN',
          prizeAmount,
          `Won ${target} pillars challenge (scored ${finalScore})`
        );
      }

      const run: RunRecord = {
        id: runId,
        score: finalScore,
        targetPillars: target,
        entryAmount: player.entryAmount,
        prizeAmount,
        won,
        prizeCredited,
        startedAt,
        endedAt: Date.now(),
      };

      player.runs.unshift(run);
      if (player.runs.length > 50) {
        player.runs.length = 50;
      }
      player.currentRunId = null;
      player.liveScore = finalScore;
      player.lastScore = finalScore;
      if (finalScore > player.bestScore) {
        player.bestScore = finalScore;
      }
      player.attemptsCount += 1;
      if (won) {
        player.wonCount += 1;
        player.prizePaid = true;
      }
      player.status = won ? 'WON' : 'MISSED';
      player.entryPaidFromBalance = false;
      player.updatedAt = Date.now();
      player.lastActiveAt = player.updatedAt;

      const summary = won
        ? `${player.name} won! Scored ${finalScore}/${target} pillars (${formatRupees(prizeAmount)} credited to balance)`
        : `${player.name} finished at ${finalScore}/${target} pillars`;
      const feedItem = pushFeed(player, 'RUN_FINISHED', summary, finalScore, won);

      schedulePersist(true);
      safeSend(ws, { type: 'game:recorded', run, player: toPublicPlayer(player) });
      emitPlayerUpdate(player);
      emitWalletUpdate(player);
      emitFeedItem(feedItem);
      broadcastLeaderboard();
    }
  });

  ws.on('close', () => {
    const meta = socketMeta.get(ws);
    if (!meta) return;
    if (meta.role === 'host') {
      hostSockets.delete(ws);
    } else if (meta.role === 'player' && meta.playerId) {
      const set = playerSockets.get(meta.playerId);
      if (set) {
        set.delete(ws);
        if (set.size === 0) {
          playerSockets.delete(meta.playerId);
        }
      }
      syncPlayerOnline(meta.playerId);
    }
  });
});

async function start(): Promise<void> {
  const minesHtmlPath =
    process.env.NODE_ENV === 'production'
      ? path.resolve(__dirname, 'dist', 'mines.html')
      : path.resolve(__dirname, 'public', 'mines.html');

  app.get(['/mines', '/minesweeper'], (_req, res) => {
    if (fs.existsSync(minesHtmlPath)) {
      res.sendFile(minesHtmlPath);
      return;
    }
    res.status(404).send('Minesweeper page not found.');
  });

  const applyHostManifest = (html: string): string =>
    html
      .replace('<title>SkyPillar Challenge</title>', '<title>SkyPillar Host Console</title>')
      .replace('href="/manifest-player.webmanifest"', 'href="/manifest-host.webmanifest"')
      .replace('content="#059669"', 'content="#0f172a"')
      .replace('apple-mobile-web-app-title" content="SkyPillar"', 'apple-mobile-web-app-title" content="SP Host"')
      .replace('href="/icons/player-apple-180.png"', 'href="/icons/host-apple-180.png"')
      .replace('href="/icons/player-192.png"', 'href="/icons/host-192.png"');

  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.get(['/host', '/host/*'], async (req, res, next) => {
      try {
        const rawHtml = fs.readFileSync(path.resolve(__dirname, 'index.html'), 'utf8');
        const transformed = await vite.transformIndexHtml(req.originalUrl, applyHostManifest(rawHtml));
        res.status(200).set({ 'Content-Type': 'text/html' }).end(transformed);
      } catch (err) {
        next(err);
      }
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get(['/host', '/host/*'], (_req, res) => {
      const rawHtml = fs.readFileSync(path.join(distDir, 'index.html'), 'utf8');
      res.status(200).set({ 'Content-Type': 'text/html' }).end(applyHostManifest(rawHtml));
    });
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  server.listen(PORT, '0.0.0.0', () => {
    console.log(`SkyPillar Challenge server running on http://0.0.0.0:${PORT}`);
  });
}

start().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});

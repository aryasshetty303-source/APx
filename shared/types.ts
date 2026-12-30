export const HOST_PHONE = '9606447277';
export const MIN_PILLARS = 7;
export const MAX_PILLARS = 30;
export const MIN_BET = 5;
export const BET_STEP = 5;
export const STANDARD_MAX_BET = 100;
export const HIGH_STAKES_MAX_BET = 5000;
export const STANDARD_PILLARS = 10;
export const HIGH_STAKES_PILLARS = 20;
export const PILLAR_MULTIPLIER_STEP = 0.03;
export const MIN_DEPOSIT = 5;
export const MIN_WITHDRAWAL = 300;
export const MAX_WITHDRAWAL = 1000000;
export const MAX_DEPOSIT = 100000;
export const MINES_MIN_BET = 5;
export const MINES_MAX_BET = 10000;
export const MAX_CONFIGURABLE_LIMIT = 100000000;
export const PRIZE_MULTIPLIER = 1.5;
export const HIGH_STAKES_MULTIPLIER = 2;
export const QR_IMAGE_PATH = '/assets/aistudio/WhatsApp_Image_2026-12-28_at_22.44.33_265f0162.jpeg';
export const HOST_UPI_ID = 'aryasshetty303@okicici';
export const HOST_UPI_NAME = 'SkyPillar Challenge';
export const REFERRAL_BONUS_AMOUNT = 15;

export type PlayerStatus =
  | 'LOGGED_IN'
  | 'TARGET_SELECTED'
  | 'WAITING_APPROVAL'
  | 'APPROVED'
  | 'PLAYING'
  | 'WON'
  | 'MISSED'
  | 'BLOCKED';

export type RequestStatus = 'PENDING' | 'APPROVED' | 'REJECTED';

export interface RunRecord {
  id: string;
  score: number;
  targetPillars: number;
  entryAmount: number;
  prizeAmount: number;
  won: boolean;
  prizeCredited: boolean;
  startedAt: number;
  endedAt: number;
}

export interface WalletTransaction {
  id: string;
  playerId: string;
  type: 'DEPOSIT' | 'ENTRY_FEE' | 'PRIZE_WIN' | 'WITHDRAWAL' | 'REFUND' | 'HOST_ADJUST' | 'REFERRAL_BONUS';
  amount: number; // positive credit, negative debit
  balanceAfter: number;
  note: string;
  timestamp: number;
}

export interface DepositRequest {
  id: string;
  playerId: string;
  playerName: string;
  refCode: string;
  amount: number;
  screenshotNote: string;
  status: RequestStatus;
  createdAt: number;
  resolvedAt: number | null;
}

export interface WithdrawalRequest {
  id: string;
  playerId: string;
  playerName: string;
  refCode: string;
  amount: number;
  payoutDetails: string;
  status: RequestStatus;
  createdAt: number;
  resolvedAt: number | null;
}

export interface ChatMessage {
  id: string;
  playerId: string;
  sender: 'player' | 'host';
  senderName: string;
  text: string;
  imageDataUrl?: string;
  timestamp: number;
  autoReply?: boolean;
}

export interface PlayerRecord {
  id: string;
  loginId: string;
  refCode: string;
  name: string;
  balance: number;
  targetPillars: number | null;
  entryAmount: number;
  prizeAmount: number;
  entryPaidFromBalance: boolean;
  status: PlayerStatus;
  screenshotConfirmed: boolean;
  currentRunId: string | null;
  liveScore: number;
  bestScore: number;
  lastScore: number | null;
  attemptsCount: number;
  wonCount: number;
  prizePaid: boolean;
  hostNote: string;
  runs: RunRecord[];
  unreadByPlayer: number;
  unreadByHost: number;
  createdAt: number;
  updatedAt: number;
  lastActiveAt: number;
  online: boolean;
  hiddenFromLeaderboard?: boolean;
  phone?: string;
  phoneVerified?: boolean;
  referredByPlayerId?: string | null;
  referredByCode?: string | null;
  referredByName?: string | null;
  firstDepositApproved?: boolean;
  referralBonusEarned?: number;
  autoReplyPaused?: boolean;
}

export interface ScoreFeedItem {
  id: string;
  playerId: string;
  playerName: string;
  refCode: string;
  type:
    | 'JOINED'
    | 'TARGET_SET'
    | 'SCREENSHOT_SENT'
    | 'DEPOSIT_REQUEST'
    | 'DEPOSIT_APPROVED'
    | 'WITHDRAW_REQUEST'
    | 'WITHDRAW_PAID'
    | 'APPROVED'
    | 'BLOCKED'
    | 'RUN_STARTED'
    | 'SCORE_LIVE'
    | 'RUN_FINISHED'
    | 'REFERRAL_BONUS';
  score: number;
  targetPillars: number | null;
  won: boolean | null;
  message: string;
  timestamp: number;
}

export interface PaymentLimits {
  minDeposit: number;
  maxDeposit: number;
  minWithdrawal: number;
  maxWithdrawal: number;
}

export interface MinesLimits {
  minBet: number;
  maxBet: number;
}

export interface GameSettings {
  signupsOpen: boolean;
  leaderboardSeasonResetAt?: number | null;
  minDeposit?: number;
  maxDeposit?: number;
  minWithdrawal?: number;
  maxWithdrawal?: number;
  supportAutoReply?: boolean;
  minesMinBet?: number;
  minesMaxBet?: number;
  minesHitChance?: number | null;
}

export function resolvePaymentLimits(settings?: Partial<GameSettings> | null): PaymentLimits {
  const validPositive = (value: unknown, fallback: number): number =>
    typeof value === 'number' && Number.isFinite(value) && value >= 1 && value <= MAX_CONFIGURABLE_LIMIT
      ? roundMoney(value)
      : fallback;

  const minDeposit = validPositive(settings?.minDeposit, MIN_DEPOSIT);
  const rawMaxDeposit = validPositive(settings?.maxDeposit, MAX_DEPOSIT);
  const maxDeposit = Math.max(minDeposit, rawMaxDeposit);

  const minWithdrawal = validPositive(settings?.minWithdrawal, MIN_WITHDRAWAL);
  const rawMaxWithdrawal = validPositive(settings?.maxWithdrawal, MAX_WITHDRAWAL);
  const maxWithdrawal = Math.max(minWithdrawal, rawMaxWithdrawal);

  return { minDeposit, maxDeposit, minWithdrawal, maxWithdrawal };
}

export function resolveMinesLimits(settings?: Partial<GameSettings> | null): MinesLimits {
  const validPositive = (value: unknown, fallback: number): number =>
    typeof value === 'number' && Number.isFinite(value) && value >= 1 && value <= MAX_CONFIGURABLE_LIMIT
      ? roundMoney(value)
      : fallback;

  const minBet = validPositive(settings?.minesMinBet, MINES_MIN_BET);
  const rawMaxBet = validPositive(settings?.minesMaxBet, MINES_MAX_BET);
  const maxBet = Math.max(minBet, rawMaxBet);
  return { minBet, maxBet };
}

export interface LeaderboardEntry {
  playerId: string;
  name: string;
  bestScore: number;
  targetPillars: number | null;
  wonCount: number;
  totalWonAmount: number;
  status: PlayerStatus;
  online: boolean;
}

export interface ManualStandingEntry {
  id: string;
  name: string;
  bestScore: number;
  wins: number;
  note: string;
  updatedAt: number;
}

export interface ReferralRecord {
  id: string;
  referrerId: string;
  referrerName: string;
  referrerLoginId: string;
  referrerRefCode: string;
  referrerPhone?: string;
  referredId: string;
  referredName: string;
  referredLoginId: string;
  referredPhone?: string;
  refCodeUsed: string;
  hasDeposited: boolean;
  firstDepositAmount: number | null;
  firstDepositAt: number | null;
  bonusAmount: number;
  bonusCredited: boolean;
  bonusCreditedAt: number | null;
  createdAt: number;
}

export interface PlayerReferralItem {
  id: string;
  referredName: string;
  referredMaskedContact: string;
  hasDeposited: boolean;
  firstDepositAmount: number | null;
  firstDepositAt: number | null;
  bonusAmount: number;
  bonusCredited: boolean;
  bonusCreditedAt: number | null;
  createdAt: number;
}

export interface PlayerReferralSummary {
  refCode: string;
  bonusPerReferral: number;
  totalInvited: number;
  totalDeposited: number;
  totalBonusEarned: number;
  referrals: PlayerReferralItem[];
}

export interface HostSnapshot {
  players: PlayerRecord[];
  feed: ScoreFeedItem[];
  deposits: DepositRequest[];
  withdrawals: WithdrawalRequest[];
  messagesByPlayer: Record<string, ChatMessage[]>;
  manualStandings: ManualStandingEntry[];
  referrals: ReferralRecord[];
  settings: GameSettings;
  serverTime: number;
}

export function isHighStakesBet(betAmount: number): boolean {
  return betAmount > STANDARD_MAX_BET;
}

export function isValidPillarCount(pillars: number): boolean {
  return Number.isInteger(pillars) && pillars >= MIN_PILLARS && pillars <= MAX_PILLARS;
}

export function getMultiplierForPillars(pillars: number): number {
  const safe = Number.isFinite(pillars)
    ? Math.max(MIN_PILLARS, Math.min(MAX_PILLARS, Math.round(pillars)))
    : STANDARD_PILLARS;
  if (safe === 7) return 1.01;
  if (safe === 8) return 1.02;
  if (safe === 9) return 1.1;
  if (safe === 10) return 1.5;
  return Number((1.5 + (safe - 10) * PILLAR_MULTIPLIER_STEP).toFixed(2));
}

export function calculatePrizeForSelection(betAmount: number, pillars: number): number {
  return roundMoney(betAmount * getMultiplierForPillars(pillars));
}

export function calculateProfitForSelection(betAmount: number, pillars: number): number {
  return roundMoney(calculatePrizeForSelection(betAmount, pillars) - betAmount);
}

export function getTargetPillarsForBet(betAmount: number): number {
  return isHighStakesBet(betAmount) ? HIGH_STAKES_PILLARS : STANDARD_PILLARS;
}

export function getMultiplierForBet(betAmount: number): number {
  return getMultiplierForPillars(getTargetPillarsForBet(betAmount));
}

export function calculatePrizeForBet(betAmount: number): number {
  return calculatePrizeForSelection(betAmount, getTargetPillarsForBet(betAmount));
}

export function calculatePrize(betOrPillars: number): number {
  return calculatePrizeForBet(betOrPillars);
}

export function isValidBetAmount(betAmount: number): boolean {
  return (
    Number.isInteger(betAmount) &&
    betAmount >= MIN_BET &&
    betAmount <= HIGH_STAKES_MAX_BET &&
    betAmount % BET_STEP === 0
  );
}

export function roundMoney(value: number): number {
  return Number(value.toFixed(2));
}

export function formatRupees(amount: number): string {
  const rounded = roundMoney(amount);
  return Number.isInteger(rounded) ? `₹${rounded}` : `₹${rounded.toFixed(2)}`;
}

export function normalizeIndianPhone(raw: string): string | null {
  const digits = raw.replace(/\D/g, '');
  if (digits.length === 10 && /^[6-9]\d{9}$/.test(digits)) {
    return digits;
  }
  if (digits.length === 12 && digits.startsWith('91') && /^[6-9]\d{9}$/.test(digits.slice(2))) {
    return digits.slice(2);
  }
  if (digits.length === 11 && digits.startsWith('0') && /^[6-9]\d{9}$/.test(digits.slice(1))) {
    return digits.slice(1);
  }
  return null;
}

export function maskPhoneNumber(phone?: string, fallbackLoginId?: string): string {
  if (phone && /^\d{10}$/.test(phone)) {
    return `+91 ••••••${phone.slice(-4)}`;
  }
  if (fallbackLoginId) {
    return `@${fallbackLoginId}`;
  }
  return 'Player';
}

export type UpiAppKey = 'gpay' | 'phonepe' | 'paytm' | 'generic';

export function buildUpiPaymentUrl(
  app: UpiAppKey,
  amount: number,
  note: string,
  minDeposit = MIN_DEPOSIT,
  maxDeposit = MAX_DEPOSIT
): string {
  const safeAmount = roundMoney(Math.max(minDeposit, Math.min(maxDeposit, amount))).toFixed(2);
  const query = [
    `pa=${encodeURIComponent(HOST_UPI_ID)}`,
    `pn=${encodeURIComponent(HOST_UPI_NAME)}`,
    `am=${encodeURIComponent(safeAmount)}`,
    'cu=INR',
    `tn=${encodeURIComponent(note.slice(0, 50) || 'SkyPillar Deposit')}`,
  ].join('&');

  if (app === 'gpay') return `tez://upi/pay?${query}`;
  if (app === 'phonepe') return `phonepe://pay?${query}`;
  if (app === 'paytm') return `paytmmp://pay?${query}`;
  return `upi://pay?${query}`;
}

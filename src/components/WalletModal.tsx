import { FormEvent, useEffect, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  ArrowUpRight,
  Check,
  Copy,
  MessageSquare,
  Plus,
  QrCode,
  Smartphone,
  Wallet,
  X,
} from 'lucide-react';
import {
  HOST_UPI_ID,
  QR_IMAGE_PATH,
  buildUpiPaymentUrl,
  formatRupees,
} from '../../shared/types.ts';
import type {
  DepositRequest,
  PaymentLimits,
  WalletTransaction,
  WithdrawalRequest,
} from '../../shared/types.ts';

export type WalletTab = 'overview' | 'deposit' | 'withdraw';

interface WalletModalProps {
  open: boolean;
  initialTab: WalletTab;
  initialDepositAmount?: number;
  balance: number;
  refCode: string;
  limits: PaymentLimits;
  transactions: WalletTransaction[];
  deposits: DepositRequest[];
  withdrawals: WithdrawalRequest[];
  onClose: () => void;
  onSubmitDeposit: (amount: number, note: string) => Promise<{ ok: boolean; error?: string }>;
  onSubmitWithdraw: (amount: number, payoutDetails: string) => Promise<{ ok: boolean; error?: string }>;
  onOpenChat: () => void;
}

export function WalletModal({
  open,
  initialTab,
  initialDepositAmount,
  balance,
  refCode,
  limits,
  transactions,
  deposits,
  withdrawals,
  onClose,
  onSubmitDeposit,
  onSubmitWithdraw,
  onOpenChat,
}: WalletModalProps) {
  const [tab, setTab] = useState<WalletTab>(initialTab);
  const [depositStep, setDepositStep] = useState<'amount' | 'qr' | 'confirm'>('amount');
  const [depositAmount, setDepositAmount] = useState(String(initialDepositAmount || 20));
  const [depositNote, setDepositNote] = useState('');
  const [qrFailed, setQrFailed] = useState(false);
  const [copiedUpi, setCopiedUpi] = useState(false);

  const [withdrawAmount, setWithdrawAmount] = useState(String(limits.minWithdrawal));
  const [payoutDetails, setPayoutDetails] = useState('');

  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setTab(initialTab);
    setDepositStep('amount');
    if (initialDepositAmount && initialDepositAmount >= limits.minDeposit) {
      setDepositAmount(String(Math.min(limits.maxDeposit, Math.ceil(initialDepositAmount))));
    } else {
      setDepositAmount((prev) => {
        const num = Number(prev);
        if (!Number.isFinite(num) || num < limits.minDeposit) return String(limits.minDeposit);
        if (num > limits.maxDeposit) return String(limits.maxDeposit);
        return prev;
      });
    }
    setWithdrawAmount((prev) => {
      const num = Number(prev);
      if (!Number.isFinite(num) || num < limits.minWithdrawal) return String(limits.minWithdrawal);
      if (num > limits.maxWithdrawal) return String(limits.maxWithdrawal);
      return prev;
    });
    setError(null);
    setSuccess(null);
  }, [open, initialTab, initialDepositAmount, limits.minDeposit, limits.maxDeposit, limits.minWithdrawal, limits.maxWithdrawal]);

  if (!open) return null;

  const parsedDeposit = Number(depositAmount);
  const parsedWithdraw = Number(withdrawAmount);

  const handleCopyUpi = async () => {
    try {
      await navigator.clipboard.writeText(HOST_UPI_ID);
      setCopiedUpi(true);
      setTimeout(() => setCopiedUpi(false), 1800);
    } catch {
      // ignore clipboard errors
    }
  };


  const handleDepositNext = () => {
    setError(null);
    if (!Number.isFinite(parsedDeposit) || parsedDeposit < limits.minDeposit || parsedDeposit > limits.maxDeposit) {
      setError(`Enter an amount between ${formatRupees(limits.minDeposit)} and ${formatRupees(limits.maxDeposit)}.`);
      return;
    }
    setDepositStep('qr');
  };

  const handleConfirmDeposit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    const result = await onSubmitDeposit(parsedDeposit, depositNote.trim());
    setSubmitting(false);
    if (!result.ok) {
      setError(result.error || 'Could not submit deposit request.');
      return;
    }
    setDepositNote('');
    setDepositStep('amount');
    setSuccess(`Deposit request for ${formatRupees(parsedDeposit)} submitted. Share your screenshot in Host Chat for fast approval.`);
    setTab('overview');
  };

  const handleWithdrawSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setSuccess(null);
    if (!Number.isFinite(parsedWithdraw) || parsedWithdraw < limits.minWithdrawal) {
      setError(`Minimum withdrawal is ${formatRupees(limits.minWithdrawal)}.`);
      return;
    }
    if (parsedWithdraw > limits.maxWithdrawal) {
      setError(`Maximum withdrawal is ${formatRupees(limits.maxWithdrawal)}.`);
      return;
    }
    if (parsedWithdraw > balance) {
      setError(`You only have ${formatRupees(balance)} available.`);
      return;
    }
    if (payoutDetails.trim().length < 4) {
      setError('Enter your UPI ID or phone number to receive money.');
      return;
    }
    setSubmitting(true);
    const result = await onSubmitWithdraw(parsedWithdraw, payoutDetails.trim());
    setSubmitting(false);
    if (!result.ok) {
      setError(result.error || 'Could not submit withdrawal request.');
      return;
    }
    setPayoutDetails('');
    setSuccess(`Withdrawal of ${formatRupees(parsedWithdraw)} requested. The host will process it shortly.`);
    setTab('overview');
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center overflow-y-auto bg-slate-900/60 p-4 backdrop-blur-xs">
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="wallet-modal-title"
        className="animate-modal-in my-auto w-full max-w-lg rounded-2xl border border-slate-200 bg-white shadow-xl"
      >
        <div className="flex items-start justify-between gap-4 border-b border-slate-100 px-6 py-5">
          <div>
            <p className="text-xs font-semibold text-emerald-700">Wallet · {refCode}</p>
            <h2 id="wallet-modal-title" className="mt-0.5 font-display text-2xl font-bold text-slate-900 tabular-nums">
              {formatRupees(balance)}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close wallet"
            className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-900 cursor-pointer"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Segmented tabs */}
        <div className="border-b border-slate-100 px-6 py-3">
          <div className="grid grid-cols-3 gap-1 rounded-xl bg-slate-100 p-1">
            {(
              [
                ['overview', 'Balance'],
                ['deposit', 'Add Money'],
                ['withdraw', 'Withdraw'],
              ] as const
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                onClick={() => {
                  setTab(key);
                  setError(null);
                  setSuccess(null);
                  if (key === 'deposit') setDepositStep('amount');
                }}
                className={`rounded-lg px-3 py-2 text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                  tab === key ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        <div className="px-6 py-5">
          {error && (
            <div role="alert" className="mb-4 rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-sm text-red-800">
              {error}
            </div>
          )}

          {success && (
            <div className="mb-4 rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 py-3 text-sm text-emerald-900">
              <p>{success}</p>
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onOpenChat();
                }}
                className="mt-2 inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-800 underline cursor-pointer"
              >
                <MessageSquare className="h-3.5 w-3.5" aria-hidden="true" />
                Open Chat with Host
              </button>
            </div>
          )}

          {tab === 'overview' && (
            <div className="space-y-5">
              <div className="grid grid-cols-2 gap-3">
                <button
                  type="button"
                  onClick={() => {
                    setTab('deposit');
                    setDepositStep('amount');
                    setError(null);
                  }}
                  className="inline-flex items-center justify-center gap-2 rounded-xl bg-emerald-600 px-4 py-3 text-sm font-semibold text-white hover:bg-emerald-700 cursor-pointer"
                >
                  <Plus className="h-4 w-4" aria-hidden="true" />
                  Add Money
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setTab('withdraw');
                    setError(null);
                  }}
                  className="inline-flex items-center justify-center gap-2 rounded-xl border border-slate-300 bg-white px-4 py-3 text-sm font-semibold text-slate-800 hover:bg-slate-50 cursor-pointer"
                >
                  <ArrowUpRight className="h-4 w-4" aria-hidden="true" />
                  Withdraw (min {formatRupees(limits.minWithdrawal)})
                </button>
              </div>

              {(deposits.some((d) => d.status === 'PENDING') || withdrawals.some((w) => w.status === 'PENDING')) && (
                <div className="rounded-xl border border-amber-200 bg-amber-50 p-3.5 text-xs text-amber-900">
                  <p className="font-semibold">Pending requests</p>
                  <div className="mt-1.5 space-y-1">
                    {deposits
                      .filter((d) => d.status === 'PENDING')
                      .map((d) => (
                        <div key={d.id} className="flex items-center justify-between">
                          <span>Add money request</span>
                          <span className="font-mono font-semibold tabular-nums">{formatRupees(d.amount)}</span>
                        </div>
                      ))}
                    {withdrawals
                      .filter((w) => w.status === 'PENDING')
                      .map((w) => (
                        <div key={w.id} className="flex items-center justify-between">
                          <span>Withdrawal ({w.payoutDetails})</span>
                          <span className="font-mono font-semibold tabular-nums">{formatRupees(w.amount)}</span>
                        </div>
                      ))}
                  </div>
                </div>
              )}

              <div>
                <h3 className="text-sm font-semibold text-slate-900">Recent activity</h3>
                {transactions.length === 0 ? (
                  <p className="mt-3 flex items-center gap-2 text-sm text-slate-500">
                    <Wallet className="h-4 w-4 shrink-0 text-slate-400" aria-hidden="true" />
                    Add money via QR scanner to start playing with your balance.
                  </p>
                ) : (
                  <div className="mt-2 max-h-56 divide-y divide-slate-100 overflow-y-auto">
                    {transactions.slice(0, 15).map((tx) => (
                      <div key={tx.id} className="flex items-center justify-between gap-3 py-2.5 text-sm">
                        <div className="min-w-0">
                          <p className="truncate text-slate-800">{tx.note}</p>
                          <p className="text-xs text-slate-500">
                            {new Date(tx.timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                            {' · '}Balance: <span className="font-mono tabular-nums">{formatRupees(tx.balanceAfter)}</span>
                          </p>
                        </div>
                        <span
                          className={`font-mono text-sm font-bold whitespace-nowrap tabular-nums ${
                            tx.amount >= 0 ? 'text-emerald-700' : 'text-slate-900'
                          }`}
                        >
                          {tx.amount >= 0 ? `+${formatRupees(tx.amount)}` : formatRupees(tx.amount)}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}

          {tab === 'deposit' && depositStep === 'amount' && (
            <div className="space-y-5">
              <div>
                <label htmlFor="deposit-amount" className="block text-sm font-semibold text-slate-900">
                  How much money would you like to add?
                </label>
                <p className="mt-1 text-xs text-slate-500">
                  Min {formatRupees(limits.minDeposit)} · Max {formatRupees(limits.maxDeposit)}. Play ₹5–₹100 (10 pillars, 1.5x) or over ₹100 (20 pillars, 2x).
                </p>
                <div className="relative mt-3">
                  <span className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 font-mono text-base font-bold text-slate-500">
                    ₹
                  </span>
                  <input
                    id="deposit-amount"
                    type="number"
                    min={limits.minDeposit}
                    max={limits.maxDeposit}
                    step="1"
                    value={depositAmount}
                    onChange={(e) => setDepositAmount(e.target.value)}
                    className="block w-full rounded-xl border border-slate-300 py-3 pl-8 pr-4 font-mono text-lg font-bold text-slate-900 tabular-nums focus:border-emerald-600 focus:outline-none focus:ring-2 focus:ring-emerald-600/20"
                  />
                </div>
                <div className="mt-3 flex flex-wrap gap-2">
                  {[10, 25, 50, 100, 200, 500, 1000]
                    .filter((preset) => preset >= limits.minDeposit && preset <= limits.maxDeposit)
                    .slice(0, 5)
                    .map((preset) => (
                    <button
                      key={preset}
                      type="button"
                      onClick={() => setDepositAmount(String(preset))}
                      className={`rounded-lg px-3 py-1.5 font-mono text-xs font-semibold tabular-nums cursor-pointer ${
                        Number(depositAmount) === preset
                          ? 'bg-slate-900 text-white'
                          : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                      }`}
                    >
                      ₹{preset}
                    </button>
                  ))}
                </div>
              </div>

              <button
                type="button"
                onClick={handleDepositNext}
                className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-emerald-600 px-5 py-3 text-sm font-semibold text-white hover:bg-emerald-700 cursor-pointer"
              >
                Next: Pay via UPI / QR
                <ArrowRight className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>
          )}

          {tab === 'deposit' && depositStep === 'qr' && (
            <div className="space-y-4">
              <div>
                <h3 className="font-display text-lg font-bold text-slate-900">
                  Pay {formatRupees(parsedDeposit)} to UPI ID
                </h3>
                <p className="mt-1 text-xs text-slate-600">
                  Tap your payment app to pay directly with the amount prefilled, or scan the QR code below. Then click Next to send your screenshot in Host Chat.
                </p>
              </div>

              {/* Direct UPI ID card */}
              <div className="flex items-center justify-between gap-2 rounded-xl border border-emerald-200 bg-emerald-50/70 px-3.5 py-2.5">
                <div className="min-w-0">
                  <p className="text-[11px] font-semibold uppercase tracking-wide text-emerald-800">Pay to UPI ID</p>
                  <p className="truncate font-mono text-sm font-bold text-slate-900">{HOST_UPI_ID}</p>
                </div>
                <button
                  type="button"
                  onClick={handleCopyUpi}
                  className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-emerald-300 bg-white px-2.5 py-1.5 text-xs font-semibold text-emerald-800 hover:bg-emerald-50 cursor-pointer"
                >
                  {copiedUpi ? <Check className="h-3.5 w-3.5 text-emerald-600" /> : <Copy className="h-3.5 w-3.5" />}
                  {copiedUpi ? 'Copied' : 'Copy'}
                </button>
              </div>

              {/* Direct Payment App Launchers */}
              <div>
                <p className="mb-2 flex items-center gap-1.5 text-xs font-semibold text-slate-700">
                  <Smartphone className="h-3.5 w-3.5 text-slate-500" aria-hidden="true" />
                  Open payment app directly
                </p>
                <div className="grid grid-cols-2 gap-2">
                  <a
                    href={buildUpiPaymentUrl('gpay', parsedDeposit, `SkyPillar ${refCode}`, limits.minDeposit, limits.maxDeposit)}
                    className="flex items-center justify-between rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-sm font-semibold text-slate-900 transition-colors hover:border-blue-400 hover:bg-blue-50/50"
                  >
                    <span className="flex items-center gap-2">
                      <span className="inline-flex h-6 w-6 items-center justify-center rounded-md bg-blue-600 text-[10px] font-black text-white">
                        G
                      </span>
                      Google Pay
                    </span>
                    <ArrowUpRight className="h-3.5 w-3.5 text-slate-400" aria-hidden="true" />
                  </a>
                  <a
                    href={buildUpiPaymentUrl('phonepe', parsedDeposit, `SkyPillar ${refCode}`, limits.minDeposit, limits.maxDeposit)}
                    className="flex items-center justify-between rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-sm font-semibold text-slate-900 transition-colors hover:border-purple-400 hover:bg-purple-50/50"
                  >
                    <span className="flex items-center gap-2">
                      <span className="inline-flex h-6 w-6 items-center justify-center rounded-md bg-purple-700 text-[10px] font-black text-white">
                        Pe
                      </span>
                      PhonePe
                    </span>
                    <ArrowUpRight className="h-3.5 w-3.5 text-slate-400" aria-hidden="true" />
                  </a>
                  <a
                    href={buildUpiPaymentUrl('paytm', parsedDeposit, `SkyPillar ${refCode}`, limits.minDeposit, limits.maxDeposit)}
                    className="flex items-center justify-between rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-sm font-semibold text-slate-900 transition-colors hover:border-sky-400 hover:bg-sky-50/50"
                  >
                    <span className="flex items-center gap-2">
                      <span className="inline-flex h-6 w-6 items-center justify-center rounded-md bg-sky-500 text-[9px] font-black text-white">
                        PTM
                      </span>
                      Paytm
                    </span>
                    <ArrowUpRight className="h-3.5 w-3.5 text-slate-400" aria-hidden="true" />
                  </a>
                  <a
                    href={buildUpiPaymentUrl('generic', parsedDeposit, `SkyPillar ${refCode}`, limits.minDeposit, limits.maxDeposit)}
                    className="flex items-center justify-between rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-sm font-semibold text-slate-800 transition-colors hover:border-emerald-400 hover:bg-emerald-50/60"
                  >
                    <span className="flex items-center gap-2">
                      <span className="inline-flex h-6 w-6 items-center justify-center rounded-md bg-slate-900 text-[9px] font-black text-white">
                        UPI
                      </span>
                      Any UPI App
                    </span>
                    <ArrowUpRight className="h-3.5 w-3.5 text-slate-400" aria-hidden="true" />
                  </a>
                </div>
                <p className="mt-1.5 text-[11px] text-slate-500">
                  Direct app buttons open on mobile phones with GPay, PhonePe, or Paytm installed.
                </p>
              </div>

              <div className="overflow-hidden rounded-xl border border-slate-200 bg-[#1a1a1a] p-2.5">
                {qrFailed ? (
                  <div className="flex aspect-square max-h-[200px] w-full flex-col items-center justify-center rounded-lg bg-slate-800 px-4 text-center text-white">
                    <QrCode className="h-9 w-9 text-slate-300" aria-hidden="true" />
                    <p className="mt-2 text-sm font-semibold">QR image unavailable</p>
                    <p className="mt-1 text-xs text-slate-300">Pay {formatRupees(parsedDeposit)} to {HOST_UPI_ID}.</p>
                  </div>
                ) : (
                  <img
                    src={QR_IMAGE_PATH}
                    alt={`Scan to pay ${HOST_UPI_ID} with any UPI app`}
                    referrerPolicy="no-referrer"
                    onError={() => setQrFailed(true)}
                    className="mx-auto aspect-square w-full max-w-[200px] rounded-lg object-contain"
                  />
                )}
              </div>
              <div className="flex items-center gap-3">
                <button
                  type="button"
                  onClick={() => setDepositStep('amount')}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 px-4 py-3 text-sm font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
                >
                  <ArrowLeft className="h-4 w-4" aria-hidden="true" />
                  Back
                </button>
                <button
                  type="button"
                  onClick={() => setDepositStep('confirm')}
                  className="inline-flex flex-1 items-center justify-center gap-2 rounded-xl bg-slate-900 px-5 py-3 text-sm font-semibold text-white hover:bg-slate-800 cursor-pointer"
                >
                  Next
                  <ArrowRight className="h-4 w-4" aria-hidden="true" />
                </button>
              </div>
            </div>
          )}

          {tab === 'deposit' && depositStep === 'confirm' && (
            <form onSubmit={handleConfirmDeposit} className="space-y-4">
              <div>
                <h3 className="font-display text-lg font-bold text-slate-900">
                  Send screenshot in Host Chat
                </h3>
                <p className="mt-1 text-sm text-slate-600">
                  Submit your request for <strong className="font-mono text-slate-900 tabular-nums">{formatRupees(parsedDeposit)}</strong>, then upload your payment screenshot in the built-in Host Chat so your balance can be approved immediately.
                </p>
              </div>

              <div>
                <label htmlFor="deposit-note" className="block text-xs font-semibold text-slate-700">
                  UTR / payment note (optional)
                </label>
                <input
                  id="deposit-note"
                  type="text"
                  value={depositNote}
                  onChange={(e) => setDepositNote(e.target.value)}
                  placeholder="e.g. Last 4 digits of UPI Ref"
                  maxLength={140}
                  className="mt-1.5 block w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-emerald-600 focus:outline-none"
                />
              </div>

              <div className="flex items-center gap-3">
                <button
                  type="button"
                  onClick={() => setDepositStep('qr')}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 px-4 py-3 text-sm font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
                >
                  <ArrowLeft className="h-4 w-4" aria-hidden="true" />
                  Back
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="inline-flex flex-1 items-center justify-center gap-2 rounded-xl bg-emerald-600 px-5 py-3 text-sm font-semibold text-white hover:bg-emerald-700 disabled:bg-slate-300 cursor-pointer"
                >
                  {submitting ? 'Submitting...' : 'Submit & Notify Host'}
                </button>
              </div>
            </form>
          )}

          {tab === 'withdraw' && (
            <form onSubmit={handleWithdrawSubmit} className="space-y-4">
              <div className="rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 text-sm">
                <div className="flex items-center justify-between">
                  <span className="text-slate-600">Available balance</span>
                  <span className="font-mono font-bold text-slate-900 tabular-nums">{formatRupees(balance)}</span>
                </div>
                <p className="mt-1 text-xs text-slate-500">
                  Min withdrawal {formatRupees(limits.minWithdrawal)} · Max withdrawal {formatRupees(limits.maxWithdrawal)}.
                </p>
              </div>

              <div>
                <label htmlFor="withdraw-amount" className="block text-sm font-semibold text-slate-900">
                  Withdrawal amount
                </label>
                <div className="relative mt-1.5">
                  <span className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 font-mono text-base font-bold text-slate-500">
                    ₹
                  </span>
                  <input
                    id="withdraw-amount"
                    type="number"
                    min={limits.minWithdrawal}
                    max={Math.max(limits.minWithdrawal, Math.min(limits.maxWithdrawal, balance))}
                    step="1"
                    value={withdrawAmount}
                    onChange={(e) => setWithdrawAmount(e.target.value)}
                    disabled={balance < limits.minWithdrawal}
                    className="block w-full rounded-xl border border-slate-300 py-2.5 pl-8 pr-4 font-mono text-base font-bold text-slate-900 tabular-nums focus:border-slate-900 focus:outline-none disabled:bg-slate-100"
                  />
                </div>
              </div>

              <div>
                <label htmlFor="payout-details" className="block text-sm font-semibold text-slate-900">
                  Your UPI ID or mobile number
                </label>
                <input
                  id="payout-details"
                  type="text"
                  value={payoutDetails}
                  onChange={(e) => setPayoutDetails(e.target.value)}
                  placeholder="e.g. name@upi or 98XXXXXXXX"
                  maxLength={120}
                  disabled={balance < limits.minWithdrawal}
                  className="mt-1.5 block w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-slate-900 focus:outline-none disabled:bg-slate-100"
                />
              </div>

              {balance < limits.minWithdrawal && (
                <p className="text-xs text-amber-700">
                  You need at least {formatRupees(limits.minWithdrawal)} in your balance to request a withdrawal.
                </p>
              )}

              <button
                type="submit"
                disabled={submitting || balance < limits.minWithdrawal}
                className="w-full rounded-xl bg-slate-900 px-5 py-3 text-sm font-semibold text-white transition-colors hover:bg-slate-800 disabled:cursor-not-allowed disabled:bg-slate-300 cursor-pointer"
              >
                {submitting ? 'Submitting...' : `Request Withdrawal`}
              </button>
            </form>
          )}
        </div>
      </div>
    </div>
  );
}

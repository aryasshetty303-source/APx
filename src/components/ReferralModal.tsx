import { useState } from 'react';
import { Check, Copy, Gift, Share2, Users, X } from 'lucide-react';
import { REFERRAL_BONUS_AMOUNT, formatRupees } from '../../shared/types.ts';
import type { PlayerReferralSummary } from '../../shared/types.ts';

interface ReferralModalProps {
  open: boolean;
  refCode: string;
  referralSummary: PlayerReferralSummary | null;
  onClose: () => void;
}

export function ReferralModal({ open, refCode, referralSummary, onClose }: ReferralModalProps) {
  const [copiedCode, setCopiedCode] = useState(false);
  const [copiedLink, setCopiedLink] = useState(false);

  if (!open) return null;

  const activeCode = referralSummary?.refCode || refCode;
  const shareUrl =
    typeof window !== 'undefined'
      ? `${window.location.origin}/?ref=${encodeURIComponent(activeCode)}`
      : `/?ref=${encodeURIComponent(activeCode)}`;

  const totalInvited = referralSummary?.totalInvited ?? 0;
  const totalDeposited = referralSummary?.totalDeposited ?? 0;
  const totalEarned = referralSummary?.totalBonusEarned ?? 0;
  const items = referralSummary?.referrals ?? [];

  const copyText = async (value: string, target: 'code' | 'link') => {
    try {
      await navigator.clipboard.writeText(value);
      if (target === 'code') {
        setCopiedCode(true);
        setTimeout(() => setCopiedCode(false), 1800);
      } else {
        setCopiedLink(true);
        setTimeout(() => setCopiedLink(false), 1800);
      }
    } catch {
      // ignore clipboard errors
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-label="Refer and Earn"
    >
      <div className="flex max-h-[90vh] w-full max-w-lg flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl">
        {/* Header */}
        <div className="flex items-start justify-between gap-4 border-b border-slate-200 bg-emerald-50/70 px-6 py-4">
          <div className="flex items-center gap-3">
            <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-emerald-600 text-white shadow-xs">
              <Gift className="h-5 w-5" aria-hidden="true" />
            </span>
            <div>
              <h2 className="font-display text-lg font-bold text-slate-900">Refer &amp; Earn {formatRupees(REFERRAL_BONUS_AMOUNT)}</h2>
              <p className="text-xs text-slate-600">
                Invite a new player. When they make their first deposit, you get {formatRupees(REFERRAL_BONUS_AMOUNT)} bonus automatically.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-500 hover:bg-white hover:text-slate-900 cursor-pointer"
            aria-label="Close referral modal"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 space-y-5 overflow-y-auto p-6">
          {/* Stats strip */}
          <div className="grid grid-cols-3 gap-3">
            <div className="rounded-xl border border-slate-200 bg-slate-50 p-3 text-center">
              <p className="font-mono text-xl font-bold text-slate-900 tabular-nums">{totalInvited}</p>
              <p className="mt-0.5 text-[11px] font-medium text-slate-500">Invited</p>
            </div>
            <div className="rounded-xl border border-slate-200 bg-slate-50 p-3 text-center">
              <p className="font-mono text-xl font-bold text-emerald-700 tabular-nums">{totalDeposited}</p>
              <p className="mt-0.5 text-[11px] font-medium text-slate-500">Deposited</p>
            </div>
            <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-center">
              <p className="font-mono text-xl font-bold text-emerald-700 tabular-nums">{formatRupees(totalEarned)}</p>
              <p className="mt-0.5 text-[11px] font-medium text-emerald-800">Bonus Earned</p>
            </div>
          </div>

          {/* Code & Share link */}
          <div className="space-y-3 rounded-xl border border-slate-200 bg-white p-4">
            <div className="flex items-center justify-between gap-3">
              <div>
                <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">Your Referral Code</p>
                <p className="mt-0.5 font-mono text-xl font-bold tracking-wider text-slate-900">{activeCode}</p>
              </div>
              <button
                type="button"
                onClick={() => copyText(activeCode, 'code')}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-slate-50 px-3 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-100 cursor-pointer"
              >
                {copiedCode ? <Check className="h-3.5 w-3.5 text-emerald-600" /> : <Copy className="h-3.5 w-3.5" />}
                {copiedCode ? 'Copied' : 'Copy Code'}
              </button>
            </div>

            <div className="border-t border-slate-100 pt-3">
              <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">Share Referral Link</p>
              <div className="mt-1.5 flex items-center gap-2">
                <input
                  type="text"
                  readOnly
                  value={shareUrl}
                  aria-label="Referral share link"
                  className="min-w-0 flex-1 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 font-mono text-xs text-slate-700"
                />
                <button
                  type="button"
                  onClick={() => copyText(shareUrl, 'link')}
                  className="inline-flex shrink-0 items-center gap-1.5 rounded-lg bg-emerald-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-emerald-700 cursor-pointer"
                >
                  {copiedLink ? <Check className="h-3.5 w-3.5" /> : <Share2 className="h-3.5 w-3.5" />}
                  {copiedLink ? 'Copied' : 'Copy Link'}
                </button>
              </div>
            </div>
          </div>

          {/* Referred friends list */}
          <div>
            <div className="mb-2.5 flex items-center justify-between">
              <h3 className="flex items-center gap-1.5 text-sm font-bold text-slate-900">
                <Users className="h-4 w-4 text-slate-500" aria-hidden="true" />
                People You Referred
              </h3>
              <span className="text-xs font-medium text-slate-500">{items.length} total</span>
            </div>

            {items.length === 0 ? (
              <div className="rounded-xl border border-dashed border-slate-300 bg-slate-50 px-4 py-8 text-center">
                <p className="text-sm font-semibold text-slate-700">No referrals yet</p>
                <p className="mt-1 text-xs text-slate-500">
                  Share your code or link. When a new friend signs up and completes their first deposit, you earn {formatRupees(REFERRAL_BONUS_AMOUNT)} instantly.
                </p>
              </div>
            ) : (
              <div className="divide-y divide-slate-100 overflow-hidden rounded-xl border border-slate-200">
                {items.map((item) => (
                  <div key={item.id} className="flex items-center justify-between gap-3 bg-white px-4 py-3">
                    <div className="min-w-0">
                      <p className="truncate text-sm font-semibold text-slate-900">{item.referredName}</p>
                      <p className="text-xs text-slate-500">
                        <span className="font-mono">{item.referredMaskedContact}</span>
                        {' · Joined '}
                        {new Date(item.createdAt).toLocaleDateString([], { month: 'short', day: 'numeric' })}
                      </p>
                    </div>
                    <div className="shrink-0 text-right">
                      {item.hasDeposited ? (
                        <>
                          <span className="inline-block rounded-md bg-emerald-50 px-2 py-0.5 text-[11px] font-bold text-emerald-700 ring-1 ring-emerald-200">
                            Deposited{item.firstDepositAmount ? ` ${formatRupees(item.firstDepositAmount)}` : ''}
                          </span>
                          <p className="mt-1 font-mono text-[11px] font-semibold text-emerald-700">
                            {item.bonusCredited ? `+${formatRupees(item.bonusAmount)} Bonus Paid` : 'Bonus Processing'}
                          </p>
                        </>
                      ) : (
                        <>
                          <span className="inline-block rounded-md bg-amber-50 px-2 py-0.5 text-[11px] font-bold text-amber-800 ring-1 ring-amber-200">
                            Not Deposited Yet
                          </span>
                          <p className="mt-1 text-[11px] text-slate-500">
                            {formatRupees(item.bonusAmount)} waiting
                          </p>
                        </>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

import {
  Ban,
  CheckCircle2,
  Clock,
  Play,
  Target,
  Trophy,
  UserCheck,
  XCircle,
} from 'lucide-react';
import type { PlayerStatus } from '../../shared/types.ts';

interface StatusMeta {
  label: string;
  className: string;
  Icon: typeof Clock;
}

const STATUS_MAP: Record<PlayerStatus, StatusMeta> = {
  LOGGED_IN: {
    label: 'Choosing target',
    className: 'text-slate-600',
    Icon: Target,
  },
  TARGET_SELECTED: {
    label: 'Payment pending',
    className: 'text-amber-700',
    Icon: Clock,
  },
  WAITING_APPROVAL: {
    label: 'Waiting approval',
    className: 'text-amber-700',
    Icon: Clock,
  },
  APPROVED: {
    label: 'Approved',
    className: 'text-emerald-700',
    Icon: UserCheck,
  },
  PLAYING: {
    label: 'Playing live',
    className: 'text-sky-700',
    Icon: Play,
  },
  WON: {
    label: 'Target won',
    className: 'text-emerald-700',
    Icon: Trophy,
  },
  MISSED: {
    label: 'Missed target',
    className: 'text-slate-700',
    Icon: XCircle,
  },
  BLOCKED: {
    label: 'Blocked',
    className: 'text-red-700',
    Icon: Ban,
  },
};

export function getStatusLabel(status: PlayerStatus): string {
  return STATUS_MAP[status]?.label ?? status;
}

export function StatusLabel({ status, compact = false }: { status: PlayerStatus; compact?: boolean }) {
  const meta = STATUS_MAP[status] ?? {
    label: status,
    className: 'text-slate-600',
    Icon: CheckCircle2,
  };
  const Icon = meta.Icon;

  return (
    <span className={`inline-flex items-center gap-1.5 font-medium whitespace-nowrap ${compact ? 'text-xs' : 'text-sm'} ${meta.className}`}>
      <Icon className={compact ? 'h-3.5 w-3.5 shrink-0' : 'h-4 w-4 shrink-0'} aria-hidden="true" />
      <span>{meta.label}</span>
    </span>
  );
}

import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  Sparkles,
  Wrench,
  XCircle,
} from 'lucide-react';

interface StatusTextProps {
  value: string;
}

const STATUS_STYLE: Record<string, { color: string; label: string; kind: 'ok' | 'warn' | 'info' | 'bad' | 'muted' }> = {
  active: { color: 'text-emerald-700', label: 'Active', kind: 'ok' },
  available: { color: 'text-emerald-700', label: 'Available', kind: 'ok' },
  confirmed: { color: 'text-emerald-700', label: 'Confirmed', kind: 'ok' },
  completed: { color: 'text-emerald-700', label: 'Completed', kind: 'ok' },
  pending: { color: 'text-amber-700', label: 'Pending', kind: 'warn' },
  dirty: { color: 'text-amber-700', label: 'Dirty', kind: 'warn' },
  medium: { color: 'text-amber-700', label: 'Medium', kind: 'warn' },
  checked_in: { color: 'text-blue-700', label: 'Checked In', kind: 'info' },
  occupied: { color: 'text-blue-700', label: 'Occupied', kind: 'info' },
  cleaning: { color: 'text-teal-700', label: 'Cleaning', kind: 'info' },
  in_progress: { color: 'text-blue-700', label: 'In Progress', kind: 'info' },
  checked_out: { color: 'text-slate-600', label: 'Checked Out', kind: 'muted' },
  low: { color: 'text-slate-600', label: 'Low', kind: 'muted' },
  cancelled: { color: 'text-rose-700', label: 'Cancelled', kind: 'bad' },
  suspended: { color: 'text-rose-700', label: 'Suspended', kind: 'bad' },
  maintenance: { color: 'text-rose-700', label: 'Maintenance', kind: 'bad' },
  urgent: { color: 'text-rose-700', label: 'Urgent', kind: 'bad' },
  high: { color: 'text-rose-700', label: 'High', kind: 'bad' },
};

export function StatusText({ value }: StatusTextProps) {
  const cfg = STATUS_STYLE[value] || {
    color: 'text-slate-700',
    label: value.replace(/_/g, ' '),
    kind: 'muted' as const,
  };

  return (
    <span className={`inline-flex items-center gap-1.5 text-xs font-semibold whitespace-nowrap ${cfg.color}`}>
      {cfg.kind === 'ok' && <CheckCircle2 className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />}
      {cfg.kind === 'warn' && <Clock className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />}
      {cfg.kind === 'info' && <Sparkles className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />}
      {cfg.kind === 'bad' && (value === 'maintenance' ? <Wrench className="w-3.5 h-3.5 shrink-0" aria-hidden="true" /> : <AlertTriangle className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />)}
      {cfg.kind === 'muted' && <XCircle className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />}
      <span>{cfg.label}</span>
    </span>
  );
}

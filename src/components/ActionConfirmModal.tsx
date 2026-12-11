import React, { useState } from 'react';
import { ShieldAlert, CheckCircle2, X } from 'lucide-react';

export interface PendingExternalAction {
  id: string;
  serviceLabel: string;
  providerType: 'google' | 'third_party';
  providerId: string;
  actionName: string;
  title: string;
  description: string;
  details: Array<{ label: string; value: string }>;
  availableAccounts: Array<{ id: string; label: string; sublabel?: string }>;
  selectedAccountId: string;
  sensitive: boolean;
  params: Record<string, unknown>;
}

interface ActionConfirmModalProps {
  action: PendingExternalAction | null;
  executing: boolean;
  onConfirm: (action: PendingExternalAction, chosenAccountId: string) => void;
  onCancel: () => void;
}

export const ActionConfirmModal: React.FC<ActionConfirmModalProps> = ({
  action,
  executing,
  onConfirm,
  onCancel,
}) => {
  const [chosenAccountId, setChosenAccountId] = useState<string>(
    action?.selectedAccountId ?? action?.availableAccounts[0]?.id ?? ''
  );

  React.useEffect(() => {
    if (action) {
      setChosenAccountId(action.selectedAccountId || action.availableAccounts[0]?.id || '');
    }
  }, [action]);

  if (!action) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="jarvis-confirm-title"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4"
    >
      <div className="w-full max-w-lg rounded-xl border border-amber-500/40 bg-[#0A1122] p-6 space-y-4">
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-start gap-3">
            <div className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-amber-500/40 bg-amber-500/15 text-amber-300">
              <ShieldAlert className="h-5 w-5" />
            </div>
            <div>
              <h3 id="jarvis-confirm-title" className="font-display text-base font-semibold text-slate-100">
                {action.title}
              </h3>
              <p className="text-xs text-slate-400 mt-0.5">
                {action.serviceLabel} · Explicit Operator Confirmation Required
              </p>
            </div>
          </div>
          <button
            type="button"
            aria-label="Cancel action"
            disabled={executing}
            onClick={onCancel}
            className="rounded-md p-1.5 text-slate-400 hover:bg-slate-800 hover:text-slate-100 cursor-pointer disabled:opacity-40"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <p className="text-sm text-slate-300 leading-relaxed">{action.description}</p>

        {/* Account Selector when 1+ accounts are connected */}
        {action.availableAccounts.length > 0 && (
          <div className="space-y-1.5">
            <label
              htmlFor="confirm-account-select"
              className="block text-xs font-medium text-slate-300"
            >
              {action.availableAccounts.length > 1
                ? 'Multiple connected accounts found — choose which account to use:'
                : 'Executing with connected account:'}
            </label>
            <select
              id="confirm-account-select"
              value={chosenAccountId}
              disabled={executing}
              onChange={(e) => setChosenAccountId(e.target.value)}
              className="w-full rounded-lg border border-slate-700 bg-[#050811] px-3 py-2 text-sm text-slate-100 focus:border-sky-400 focus:outline-none"
            >
              {action.availableAccounts.map((acc) => (
                <option key={acc.id} value={acc.id}>
                  {acc.label}
                  {acc.sublabel ? ` (${acc.sublabel})` : ''}
                </option>
              ))}
            </select>
          </div>
        )}

        {/* Exact Action Parameters */}
        <div className="rounded-lg border border-slate-800 bg-[#060B18] p-3.5 space-y-2 text-xs">
          {action.details.map((d, idx) => (
            <div key={idx} className="flex flex-col sm:flex-row sm:justify-between gap-1">
              <span className="font-medium text-slate-400">{d.label}:</span>
              <span className="font-mono text-slate-200 break-all sm:text-right">{d.value}</span>
            </div>
          ))}
        </div>

        <p className="text-[11px] text-slate-400">
          J.A.R.V.I.S. will only report success after the official {action.serviceLabel} API verifies this operation.
        </p>

        <div className="flex items-center justify-end gap-2.5 pt-2">
          <button
            type="button"
            disabled={executing}
            onClick={onCancel}
            className="rounded-lg border border-slate-700 bg-slate-900 px-4 py-2 text-xs font-medium text-slate-300 hover:text-slate-100 cursor-pointer disabled:opacity-45"
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={executing || !chosenAccountId}
            onClick={() => onConfirm(action, chosenAccountId)}
            className="flex items-center gap-1.5 rounded-lg bg-sky-500 px-4 py-2 text-xs font-semibold text-slate-950 hover:bg-sky-400 transition-colors cursor-pointer disabled:opacity-45"
          >
            <CheckCircle2 className="h-4 w-4" />
            <span>{executing ? 'Executing via API...' : 'Confirm & Execute'}</span>
          </button>
        </div>
      </div>
    </div>
  );
};

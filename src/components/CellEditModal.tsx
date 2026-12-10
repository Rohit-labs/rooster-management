'use client';

import { useEffect, useState } from 'react';
import type {
  RosterConflict,
  RosterEntry,
  RosterEntryStatus,
} from '@/types/database';
import type { MasterDataResponse } from '@/lib/api-client';
import {
  ENTRY_STATUS_META,
  entryKey,
  type RosterViewModel,
} from '@/lib/roster-view-helpers';

interface CellEditModalProps {
  entry: RosterEntry | null;
  onClose: () => void;
  master: MasterDataResponse;
  viewModel: RosterViewModel;
  onSave: (
    entryId: string,
    patch: {
      status: RosterEntryStatus;
      backup_for_brand_id: string | null;
      backup_for_process_id: string | null;
      notes: string | null;
      is_manual_override: boolean;
    }
  ) => Promise<void>;
  isBusy: boolean;
}

const ALL_STATUSES: RosterEntryStatus[] = [
  'WORKING',
  'WEEKLY_OFF',
  'PUBLIC_HOLIDAY',
  'PLANNED_LEAVE',
  'COMP_OFF',
  'EMERGENCY_LEAVE',
];

export function CellEditModal({
  entry,
  onClose,
  master,
  viewModel,
  onSave,
  isBusy,
}: CellEditModalProps) {
  const [status, setStatus] = useState<RosterEntryStatus>('WORKING');
  const [backupBrandId, setBackupBrandId] = useState<string>('');
  const [backupProcessId, setBackupProcessId] = useState<string>('');
  const [notes, setNotes] = useState<string>('');
  const [keepOverrideFlag, setKeepOverrideFlag] = useState<boolean>(true);

  useEffect(() => {
    if (!entry) return;
    setStatus(entry.status);
    setBackupBrandId(entry.backup_for_brand_id ?? '');
    setBackupProcessId(entry.backup_for_process_id ?? '');
    setNotes(entry.notes ?? '');
    setKeepOverrideFlag(true);
  }, [entry]);

  if (!entry) return null;

  const employee = viewModel.lookup.employeeById.get(entry.employee_id);
  const pod = employee ? viewModel.lookup.podById.get(employee.pod_id) : null;
  const cellConflicts: RosterConflict[] =
    viewModel.conflictsByEmpDate.get(
      entryKey(entry.employee_id, entry.work_date)
    ) ?? [];

  const isWorking = status === 'WORKING';
  const brandRules = backupBrandId
    ? (viewModel.lookup.activeRulesByBrand.get(backupBrandId) ?? [])
    : [];

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const resolvedBrandId = isWorking && backupBrandId ? backupBrandId : null;
    const resolvedProcessId =
      resolvedBrandId && backupProcessId ? backupProcessId : null;

    void onSave(entry.id, {
      status,
      backup_for_brand_id: resolvedBrandId,
      backup_for_process_id: resolvedProcessId,
      notes: notes.trim() === '' ? null : notes.trim(),
      is_manual_override: keepOverrideFlag,
    });
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4 backdrop-blur-[1px]">
      <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white shadow-2xl">
        {/* Header */}
        <div className="flex items-start justify-between border-b border-slate-200 px-5 py-4">
          <div>
            <h2 className="text-sm font-bold text-slate-900">
              Edit Schedule Cell
            </h2>
            <p className="mt-0.5 text-xs text-slate-500">
              {employee?.full_name ?? entry.employee_id} ({employee?.emp_code}) •{' '}
              {pod?.code ?? 'Pod'} • {entry.work_date}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg border border-slate-200 px-2.5 py-1 text-xs font-semibold text-slate-600 hover:bg-slate-50"
          >
            Esc
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4 px-5 py-4">
          {/* Existing Cell Conflicts */}
          {cellConflicts.length > 0 && (
            <div className="space-y-1.5 rounded-xl border border-amber-200 bg-amber-50/70 p-3">
              <p className="text-[11px] font-bold uppercase tracking-wide text-amber-800">
                Active Alerts on This Cell ({cellConflicts.length})
              </p>
              {cellConflicts.map((c) => (
                <p key={c.id} className="text-xs text-slate-800">
                  • {c.message}
                </p>
              ))}
            </div>
          )}

          {/* Day Status */}
          <div>
            <label className="block text-xs font-semibold text-slate-700">
              Day Status
            </label>
            <div className="mt-1.5 grid grid-cols-2 gap-1.5">
              {ALL_STATUSES.map((st) => {
                const meta = ENTRY_STATUS_META[st];
                const active = status === st;
                return (
                  <button
                    key={st}
                    type="button"
                    onClick={() => {
                      setStatus(st);
                      if (st !== 'WORKING') {
                        setBackupBrandId('');
                        setBackupProcessId('');
                      }
                    }}
                    className={`flex items-center justify-between rounded-lg border px-2.5 py-2 text-xs font-semibold transition ${
                      active
                        ? 'border-slate-900 bg-slate-900 text-white'
                        : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                    }`}
                  >
                    <span>{meta.label}</span>
                    <span
                      className={`rounded px-1.5 py-0.5 text-[10px] font-bold ${
                        active
                          ? 'bg-white/20 text-white'
                          : 'bg-slate-100 text-slate-600'
                      }`}
                    >
                      {meta.short}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Backup Coverage Assignment (Only when WORKING) */}
          {isWorking && (
            <div className="space-y-3 rounded-xl border border-slate-200 bg-slate-50/70 p-3">
              <div className="flex items-center justify-between">
                <p className="text-xs font-semibold text-slate-800">
                  Backup Coverage (Optional)
                </p>
                {backupBrandId && (
                  <button
                    type="button"
                    onClick={() => {
                      setBackupBrandId('');
                      setBackupProcessId('');
                    }}
                    className="text-[11px] font-semibold text-rose-600 hover:underline"
                  >
                    Clear backup
                  </button>
                )}
              </div>

              <div>
                <label className="block text-[11px] font-medium text-slate-600">
                  Covering Brand
                </label>
                <select
                  value={backupBrandId}
                  onChange={(e) => {
                    setBackupBrandId(e.target.value);
                    setBackupProcessId('');
                  }}
                  className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-slate-800"
                >
                  <option value="">None (Primary duties only)</option>
                  {viewModel.lookup.activeBrands.map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.brand_code} — {b.name}
                    </option>
                  ))}
                </select>
              </div>

              {backupBrandId && (
                <div>
                  <label className="block text-[11px] font-medium text-slate-600">
                    Covering Process
                  </label>
                  <select
                    value={backupProcessId}
                    onChange={(e) => setBackupProcessId(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-slate-800"
                  >
                    <option value="">All Open Brand Processes</option>
                    {brandRules.map((r) => {
                      const proc = viewModel.lookup.processById.get(r.process_id);
                      return (
                        <option key={r.id} value={r.process_id}>
                          {proc?.code ?? r.process_id} — {proc?.name ?? 'Process'}
                        </option>
                      );
                    })}
                    {brandRules.length === 0 &&
                      master.processes.map((proc) => (
                        <option key={proc.id} value={proc.id}>
                          {proc.code} — {proc.name}
                        </option>
                      ))}
                  </select>
                </div>
              )}
            </div>
          )}

          {/* Notes */}
          <div>
            <label className="block text-xs font-semibold text-slate-700">
              Manager Notes
            </label>
            <input
              type="text"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Optional reason or handoff note..."
              className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs text-slate-800 placeholder:text-slate-400"
            />
          </div>

          {/* Manual Override Lock Toggle */}
          <label className="flex cursor-pointer items-center gap-2 text-xs text-slate-700 select-none">
            <input
              type="checkbox"
              checked={keepOverrideFlag}
              onChange={(e) => setKeepOverrideFlag(e.target.checked)}
              className="h-3.5 w-3.5 rounded border-slate-300"
            />
            <span>Lock as manual override (preserved on regeneration)</span>
          </label>

          {/* Footer Buttons */}
          <div className="flex items-center justify-end gap-2 border-t border-slate-100 pt-3">
            <button
              type="button"
              disabled={isBusy}
              onClick={onClose}
              className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={isBusy}
              className="rounded-lg bg-slate-900 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-50"
            >
              {isBusy ? 'Saving...' : 'Save & Re-validate'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

'use client';

import { useEffect, useMemo, useState } from 'react';
import type {
  BackupCandidate,
  ConflictType,
  RosterConflict,
  RosterEntry,
} from '@/types/database';
import {
  explainConflictApi,
  suggestBackupsApi,
  type ConflictExplainResponse,
  type ConflictSummary,
} from '@/lib/api-client';
import {
  CONFLICT_TYPE_LABELS,
  entryKey,
  type RosterViewModel,
} from '@/lib/roster-view-helpers';

export interface ActiveBackupTarget {
  brandId: string;
  processId: string | null;
  workDate: string;
  label?: string;
}

interface ConflictDrawerProps {
  open: boolean;
  onClose: () => void;
  month: string;
  conflicts: RosterConflict[];
  summary: ConflictSummary | null;
  viewModel: RosterViewModel;
  backupTarget: ActiveBackupTarget | null;
  onSelectBackupTarget: (target: ActiveBackupTarget | null) => void;
  onAcknowledgeWarning: (conflictId: string, ack: boolean) => Promise<void>;
  onAssignBackup: (params: {
    entry: RosterEntry;
    brandId: string;
    processId: string | null;
    notes: string;
  }) => Promise<void>;
  isBusy: boolean;
}

export function ConflictDrawer({
  open,
  onClose,
  month,
  conflicts,
  summary,
  viewModel,
  backupTarget,
  onSelectBackupTarget,
  onAcknowledgeWarning,
  onAssignBackup,
  isBusy,
}: ConflictDrawerProps) {
  const [severityFilter, setSeverityFilter] = useState<'ALL' | 'CRITICAL' | 'WARNING'>('ALL');
  const [typeFilter, setTypeFilter] = useState<string>('ALL');
  const [searchText, setSearchText] = useState<string>('');
  const [includeOverlapping, setIncludeOverlapping] = useState<boolean>(false);
  const [candidates, setCandidates] = useState<BackupCandidate[]>([]);
  const [loadingBackups, setLoadingBackups] = useState<boolean>(false);
  const [backupError, setBackupError] = useState<string | null>(null);
  const [explanations, setExplanations] = useState<
    Record<string, ConflictExplainResponse>
  >({});
  const [explainingId, setExplainingId] = useState<string | null>(null);
  const [explainErrorId, setExplainErrorId] = useState<string | null>(null);

  useEffect(() => {
    if (!open || !backupTarget) {
      setCandidates([]);
      setBackupError(null);
      return;
    }

    let cancelled = false;
    setLoadingBackups(true);
    setBackupError(null);

    suggestBackupsApi({
      brandId: backupTarget.brandId,
      processId: backupTarget.processId,
      workDate: backupTarget.workDate,
      includeOverlapping,
    })
      .then((res) => {
        if (!cancelled) {
          setCandidates(res.candidates);
        }
      })
      .catch((err: unknown) => {
        if (!cancelled) {
          setBackupError(
            err instanceof Error ? err.message : 'Failed to load backup suggestions'
          );
        }
      })
      .finally(() => {
        if (!cancelled) {
          setLoadingBackups(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [open, backupTarget, includeOverlapping]);

  const handleExplainConflict = async (c: RosterConflict): Promise<void> => {
    setExplainingId(c.id);
    setExplainErrorId(null);
    try {
      const brandName = c.brand_id
        ? (viewModel.lookup.brandById.get(c.brand_id)?.name ?? null)
        : null;
      const processCode = c.process_id
        ? (viewModel.lookup.processById.get(c.process_id)?.code ?? null)
        : null;
      const employeeName = c.employee_id
        ? (viewModel.lookup.employeeById.get(c.employee_id)?.full_name ?? null)
        : null;

      const matchingTargetCandidates =
        backupTarget &&
        backupTarget.brandId === c.brand_id &&
        backupTarget.workDate === c.conflict_date &&
        (backupTarget.processId ?? null) === (c.process_id ?? null)
          ? candidates.slice(0, 3).map((cand) => ({
              emp_code: cand.emp_code,
              full_name: cand.full_name,
              tier: cand.tier,
              score: cand.score,
              reasons: cand.reasons,
            }))
          : undefined;

      const res = await explainConflictApi({
        conflict: {
          id: c.id,
          conflict_type: c.conflict_type,
          severity: c.severity,
          conflict_date: c.conflict_date,
          message: c.message,
          suggested_action: c.suggested_action,
        },
        context: {
          month,
          brandName,
          processCode,
          employeeName,
          topCandidates: matchingTargetCandidates,
        },
      });

      setExplanations((prev) => ({ ...prev, [c.id]: res }));
    } catch {
      setExplainErrorId(c.id);
    } finally {
      setExplainingId(null);
    }
  };

  const filteredConflicts = useMemo(() => {
    const q = searchText.trim().toLowerCase();
    return conflicts.filter((c) => {
      if (severityFilter !== 'ALL' && c.severity !== severityFilter) {
        return false;
      }
      if (typeFilter !== 'ALL' && c.conflict_type !== typeFilter) {
        return false;
      }
      if (q) {
        const empName = c.employee_id
          ? (viewModel.lookup.employeeById.get(c.employee_id)?.full_name ?? '')
          : '';
        const brandName = c.brand_id
          ? (viewModel.lookup.brandById.get(c.brand_id)?.name ?? '')
          : '';
        const haystack =
          `${c.message} ${c.conflict_date} ${empName} ${brandName}`.toLowerCase();
        if (!haystack.includes(q)) return false;
      }
      return true;
    });
  }, [conflicts, severityFilter, typeFilter, searchText, viewModel.lookup]);

  if (!open) return null;

  const presentTypes = Array.from(
    new Set(conflicts.map((c) => c.conflict_type))
  ) as ConflictType[];

  const backupTargetTitle = backupTarget
    ? (backupTarget.label ??
      `${viewModel.lookup.brandById.get(backupTarget.brandId)?.name ?? 'Brand'}${
        backupTarget.processId
          ? ` (${viewModel.lookup.processById.get(backupTarget.processId)?.code ?? ''})`
          : ' (All Open Processes)'
      } — ${backupTarget.workDate}`)
    : null;

  return (
    <div className="fixed inset-0 z-40 flex justify-end bg-slate-900/30 backdrop-blur-[1px]">
      <aside className="flex h-full w-full max-w-xl flex-col border-l border-slate-200 bg-white shadow-2xl">
        {/* Drawer Header */}
        <div className="flex items-center justify-between border-b border-slate-200 px-5 py-3.5">
          <div>
            <h2 className="text-sm font-bold text-slate-900">
              Roster Conflicts &amp; Backup Suggester
            </h2>
            <p className="text-xs text-slate-500">
              {month} • {summary?.critical ?? 0} critical •{' '}
              {summary?.unacknowledgedWarnings ?? 0} unacked warnings
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg border border-slate-200 px-2.5 py-1 text-xs font-semibold text-slate-600 hover:bg-slate-50"
          >
            Close
          </button>
        </div>

        {/* Backup Suggester Sub-Panel */}
        {backupTarget && (
          <div className="border-b border-indigo-100 bg-indigo-50/60 px-5 py-3.5">
            <div className="flex items-start justify-between gap-2">
              <div>
                <p className="text-[11px] font-bold uppercase tracking-wide text-indigo-700">
                  Ranked Backup Candidates
                </p>
                <p className="text-xs font-semibold text-slate-900">
                  {backupTargetTitle}
                </p>
              </div>
              <button
                type="button"
                onClick={() => onSelectBackupTarget(null)}
                className="text-xs font-medium text-indigo-700 hover:underline"
              >
                Clear selection
              </button>
            </div>

            <div className="mt-2 flex items-center justify-between gap-2">
              <label className="flex cursor-pointer items-center gap-1.5 text-[11px] text-slate-700">
                <input
                  type="checkbox"
                  checked={includeOverlapping}
                  onChange={(e) => setIncludeOverlapping(e.target.checked)}
                  className="h-3.5 w-3.5 rounded border-slate-300"
                />
                <span>Include staff with active primary brands</span>
              </label>
              <span className="text-[11px] text-slate-500">
                {candidates.length} eligible
              </span>
            </div>

            <div className="mt-2.5 max-h-52 space-y-1.5 overflow-y-auto pr-1">
              {loadingBackups && (
                <p className="py-3 text-center text-xs text-slate-500">
                  Finding eligible backups...
                </p>
              )}
              {backupError && (
                <p className="rounded-lg border border-rose-200 bg-rose-50 p-2 text-xs text-rose-700">
                  {backupError}
                </p>
              )}
              {!loadingBackups && !backupError && candidates.length === 0 && (
                <p className="rounded-lg border border-slate-200 bg-white p-3 text-center text-xs text-slate-500">
                  No conflict-free backups match this slot. Try enabling overlapping
                  primary staff above.
                </p>
              )}
              {!loadingBackups &&
                candidates.map((cand, idx) => {
                  const empEntry = viewModel.entryMap.get(
                    entryKey(cand.employee_id, backupTarget.workDate)
                  );
                  const brandCode =
                    viewModel.lookup.brandById.get(backupTarget.brandId)
                      ?.brand_code ?? 'Brand';
                  const procCode = backupTarget.processId
                    ? (viewModel.lookup.processById.get(backupTarget.processId)
                        ?.code ?? '')
                    : 'ALL';

                  return (
                    <div
                      key={cand.employee_id}
                      className="flex items-center justify-between gap-3 rounded-lg border border-slate-200 bg-white px-3 py-2"
                    >
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="text-xs font-bold text-slate-900">
                            #{idx + 1} {cand.full_name}
                          </span>
                          <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-medium text-slate-600">
                            {cand.emp_code}
                          </span>
                          <span className="rounded bg-indigo-100 px-1.5 py-0.5 text-[10px] font-bold text-indigo-800">
                            Tier {cand.tier} • {cand.score} pts
                          </span>
                        </div>
                        <p className="mt-0.5 truncate text-[11px] text-slate-500">
                          {cand.reasons.join(' • ')}
                        </p>
                      </div>

                      <button
                        type="button"
                        disabled={isBusy || !empEntry}
                        onClick={() => {
                          if (!empEntry) return;
                          void onAssignBackup({
                            entry: empEntry,
                            brandId: backupTarget.brandId,
                            processId: backupTarget.processId,
                            notes: `Backup for ${brandCode} (${procCode}) on ${backupTarget.workDate}`,
                          });
                        }}
                        className="shrink-0 rounded-lg bg-indigo-600 px-2.5 py-1.5 text-xs font-semibold text-white transition hover:bg-indigo-700 disabled:opacity-50"
                      >
                        Assign
                      </button>
                    </div>
                  );
                })}
            </div>
          </div>
        )}

        {/* Filter Controls */}
        <div className="space-y-2 border-b border-slate-100 bg-slate-50/70 px-5 py-3">
          <div className="flex flex-wrap items-center gap-2">
            {(['ALL', 'CRITICAL', 'WARNING'] as const).map((sev) => (
              <button
                key={sev}
                type="button"
                onClick={() => setSeverityFilter(sev)}
                className={`rounded-lg px-2.5 py-1 text-xs font-semibold transition ${
                  severityFilter === sev
                    ? 'bg-slate-900 text-white'
                    : 'bg-white text-slate-600 border border-slate-200 hover:bg-slate-100'
                }`}
              >
                {sev === 'ALL'
                  ? `All (${conflicts.length})`
                  : sev === 'CRITICAL'
                    ? `Critical (${summary?.critical ?? 0})`
                    : `Warnings (${summary?.warning ?? 0})`}
              </button>
            ))}

            <select
              value={typeFilter}
              onChange={(e) => setTypeFilter(e.target.value)}
              className="rounded-lg border border-slate-200 bg-white px-2 py-1 text-xs font-medium text-slate-700"
            >
              <option value="ALL">All Types</option>
              {presentTypes.map((t) => (
                <option key={t} value={t}>
                  {CONFLICT_TYPE_LABELS[t] ?? t}
                </option>
              ))}
            </select>
          </div>

          <input
            type="text"
            value={searchText}
            onChange={(e) => setSearchText(e.target.value)}
            placeholder="Filter by brand, employee, date, or message..."
            className="w-full rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs text-slate-800 placeholder:text-slate-400"
          />
        </div>

        {/* Conflict Feed */}
        <div className="flex-1 space-y-2.5 overflow-y-auto px-5 py-3.5">
          {filteredConflicts.length === 0 ? (
            <div className="rounded-xl border border-slate-200 bg-slate-50 p-6 text-center text-xs text-slate-500">
              No conflicts match the active filters.
            </div>
          ) : (
            filteredConflicts.map((c) => {
              const isCritical = c.severity === 'CRITICAL';
              const canSuggestBackup = Boolean(c.brand_id);
              const explanation = explanations[c.id];
              const isExplaining = explainingId === c.id;

              return (
                <div
                  key={c.id}
                  className={`rounded-xl border p-3.5 ${
                    isCritical
                      ? 'border-rose-200 bg-rose-50/40'
                      : c.is_acknowledged
                        ? 'border-slate-200 bg-slate-50/60 opacity-75'
                        : 'border-amber-200 bg-amber-50/40'
                  }`}
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span
                        className={`rounded px-1.5 py-0.5 text-[10px] font-bold ${
                          isCritical
                            ? 'bg-rose-600 text-white'
                            : 'bg-amber-500 text-white'
                        }`}
                      >
                        {c.severity}
                      </span>
                      <span className="rounded bg-slate-200/80 px-1.5 py-0.5 text-[10px] font-semibold text-slate-800">
                        {CONFLICT_TYPE_LABELS[c.conflict_type] ?? c.conflict_type}
                      </span>
                      <span className="text-[11px] font-semibold text-slate-600">
                        {c.conflict_date}
                      </span>
                    </div>

                    {!isCritical && (
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() =>
                          void onAcknowledgeWarning(c.id, !c.is_acknowledged)
                        }
                        className="rounded-md border border-slate-300 bg-white px-2 py-0.5 text-[11px] font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
                      >
                        {c.is_acknowledged ? 'Unacknowledge' : 'Acknowledge'}
                      </button>
                    )}
                  </div>

                  <p className="mt-1.5 text-xs leading-relaxed text-slate-800">
                    {c.message}
                  </p>
                  {c.suggested_action && (
                    <p className="mt-1 text-[11px] text-slate-500">
                      Tip: {c.suggested_action}
                    </p>
                  )}

                  {explanation && (
                    <div className="mt-2.5 rounded-lg border border-slate-200 bg-white p-2.5 text-xs text-slate-700">
                      <div className="mb-1 flex items-center justify-between gap-2">
                        <span className="text-[10px] font-bold uppercase tracking-wide text-indigo-700">
                          {explanation.source === 'groq'
                            ? `AI Summary (${explanation.model ?? 'Groq'})`
                            : 'Deterministic Summary'}
                        </span>
                      </div>
                      <p className="leading-relaxed text-slate-800">
                        {explanation.explanation}
                      </p>
                      <p className="mt-1.5 text-[11px] font-medium text-slate-600">
                        Recommended next step: {explanation.recommendedAction}
                      </p>
                    </div>
                  )}

                  {explainErrorId === c.id && (
                    <p className="mt-2 text-[11px] text-rose-600">
                      Could not load explanation for this conflict.
                    </p>
                  )}

                  <div className="mt-2.5 flex items-center justify-end gap-2">
                    <button
                      type="button"
                      disabled={isBusy || isExplaining}
                      onClick={() => void handleExplainConflict(c)}
                      className="rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
                    >
                      {isExplaining
                        ? 'Explaining...'
                        : explanation
                          ? 'Re-explain'
                          : 'Explain'}
                    </button>

                    {canSuggestBackup && c.brand_id && (
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() =>
                          onSelectBackupTarget({
                            brandId: c.brand_id!,
                            processId: c.process_id,
                            workDate: c.conflict_date,
                          })
                        }
                        className="rounded-lg bg-slate-900 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-slate-800 disabled:opacity-50"
                      >
                        Find Backup
                      </button>
                    )}
                  </div>
                </div>
              );
            })
          )}
        </div>
      </aside>
    </div>
  );
}

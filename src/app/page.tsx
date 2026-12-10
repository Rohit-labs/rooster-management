'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import type { Roster, RosterConflict, RosterEntry } from '@/types/database';
import {
  ApiError,
  acknowledgeConflictApi,
  fetchMasterData,
  fetchRosterByMonth,
  generateRosterApi,
  publishRosterApi,
  updateRosterEntryApi,
  type ConflictSummary,
  type MasterDataResponse,
} from '@/lib/api-client';
import {
  buildRosterViewModel,
  exportRosterToCsv,
  formatMonthLabel,
  type RosterViewLens,
} from '@/lib/roster-view-helpers';
import { RosterHeader, type DashboardTab } from '@/components/RosterHeader';
import { RosterGrid } from '@/components/RosterGrid';
import {
  ConflictDrawer,
  type ActiveBackupTarget,
} from '@/components/ConflictDrawer';
import { CellEditModal } from '@/components/CellEditModal';
import { ConfigPanel } from '@/components/ConfigPanel';

const DEFAULT_MONTH = '2027-01';

export default function SmartRosterPage() {
  const [month, setMonth] = useState<string>(DEFAULT_MONTH);
  const [activeTab, setActiveTab] = useState<DashboardTab>('COMPANY');

  const [master, setMaster] = useState<MasterDataResponse | null>(null);
  const [rosterExists, setRosterExists] = useState<boolean>(false);
  const [roster, setRoster] = useState<Roster | null>(null);
  const [entries, setEntries] = useState<RosterEntry[]>([]);
  const [conflicts, setConflicts] = useState<RosterConflict[]>([]);
  const [summary, setSummary] = useState<ConflictSummary | null>(null);

  const [loadingInitial, setLoadingInitial] = useState<boolean>(true);
  const [isBusy, setIsBusy] = useState<boolean>(false);
  const [banner, setBanner] = useState<{
    type: 'info' | 'ok' | 'err' | 'warn-publish';
    text: string;
  } | null>(null);

  const [conflictDrawerOpen, setConflictDrawerOpen] = useState<boolean>(false);
  const [backupTarget, setBackupTarget] = useState<ActiveBackupTarget | null>(
    null
  );
  const [selectedEntry, setSelectedEntry] = useState<RosterEntry | null>(null);

  const loadMonthBundle = useCallback(
    async (targetMonth: string, includeMaster: boolean) => {
      if (includeMaster) {
        const [masterRes, rosterRes] = await Promise.all([
          fetchMasterData(),
          fetchRosterByMonth(targetMonth),
        ]);
        setMaster(masterRes);
        setRosterExists(rosterRes.exists);
        setRoster(rosterRes.roster);
        setEntries(rosterRes.entries);
        setConflicts(rosterRes.conflicts);
        setSummary(rosterRes.summary);
      } else {
        const rosterRes = await fetchRosterByMonth(targetMonth);
        setRosterExists(rosterRes.exists);
        setRoster(rosterRes.roster);
        setEntries(rosterRes.entries);
        setConflicts(rosterRes.conflicts);
        setSummary(rosterRes.summary);
      }
    },
    []
  );

  useEffect(() => {
    let cancelled = false;
    setLoadingInitial(true);
    setBanner(null);

    loadMonthBundle(month, true)
      .catch((err: unknown) => {
        if (!cancelled) {
          setBanner({
            type: 'err',
            text:
              err instanceof Error ? err.message : 'Failed to load dashboard data',
          });
        }
      })
      .finally(() => {
        if (!cancelled) {
          setLoadingInitial(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [month, loadMonthBundle]);

  const viewModel = useMemo(() => {
    if (!master || !rosterExists) return null;
    return buildRosterViewModel(month, master, entries, conflicts);
  }, [master, rosterExists, month, entries, conflicts]);

  const runAction = async (fn: () => Promise<void>): Promise<void> => {
    setIsBusy(true);
    setBanner(null);
    try {
      await fn();
    } catch (err: unknown) {
      const msg =
        err instanceof ApiError || err instanceof Error
          ? err.message
          : 'Action failed';
      setBanner({ type: 'err', text: msg });
    } finally {
      setIsBusy(false);
    }
  };

  const handleGenerate = (preserveManualOverrides: boolean) =>
    runAction(async () => {
      const res = await generateRosterApi({
        month,
        preserveManualOverrides,
      });
      setRosterExists(true);
      setRoster(res.roster);
      setEntries(res.entries);
      setConflicts(res.conflicts);
      setSummary(res.summary);
      setBanner({
        type: 'ok',
        text: `Generated ${formatMonthLabel(month)} (${res.entries.length} entries, ${res.summary.critical} critical conflicts).`,
      });
    });

  const handlePublish = (force = false) =>
    runAction(async () => {
      try {
        const res = await publishRosterApi(month, {
          status: 'PUBLISHED',
          force,
        });
        setRoster(res.roster);
        setEntries(res.entries);
        setConflicts(res.conflicts);
        setSummary(res.summary);
        setBanner({
          type: 'ok',
          text: `${formatMonthLabel(month)} roster is now PUBLISHED.`,
        });
      } catch (err: unknown) {
        if (err instanceof ApiError && err.status === 409) {
          setBanner({
            type: 'warn-publish',
            text: err.message,
          });
          return;
        }
        throw err;
      }
    });

  const handleUnpublish = () =>
    runAction(async () => {
      const res = await publishRosterApi(month, { status: 'DRAFT' });
      setRoster(res.roster);
      setEntries(res.entries);
      setConflicts(res.conflicts);
      setSummary(res.summary);
      setBanner({
        type: 'info',
        text: `${formatMonthLabel(month)} reverted to DRAFT.`,
      });
    });

  const handleAcknowledgeWarning = async (
    conflictId: string,
    ack: boolean
  ): Promise<void> => {
    await runAction(async () => {
      const res = await acknowledgeConflictApi(conflictId, ack);
      setConflicts((prev) =>
        prev.map((c) => (c.id === conflictId ? res.conflict : c))
      );
      setSummary(res.summary);
    });
  };

  const handleAssignBackup = async (params: {
    entry: RosterEntry;
    brandId: string;
    processId: string | null;
    notes: string;
  }): Promise<void> => {
    await runAction(async () => {
      const res = await updateRosterEntryApi(params.entry.id, {
        status: 'WORKING',
        backup_for_brand_id: params.brandId,
        backup_for_process_id: params.processId,
        notes: params.notes,
        is_manual_override: true,
      });
      setRoster(res.roster);
      setEntries(res.entries);
      setConflicts(res.conflicts);
      setSummary(res.summary);
      setBanner({
        type: 'ok',
        text: `Assigned backup and re-validated (${res.summary.critical} critical conflicts remaining).`,
      });
    });
  };

  const handleSaveEntryModal = async (
    entryId: string,
    patch: {
      status: RosterEntry['status'];
      backup_for_brand_id: string | null;
      backup_for_process_id: string | null;
      notes: string | null;
      is_manual_override: boolean;
    }
  ): Promise<void> => {
    await runAction(async () => {
      const res = await updateRosterEntryApi(entryId, patch);
      setRoster(res.roster);
      setEntries(res.entries);
      setConflicts(res.conflicts);
      setSummary(res.summary);
      setSelectedEntry(null);
      setBanner({
        type: 'ok',
        text: `Cell saved and re-validated (${res.summary.critical} critical conflicts).`,
      });
    });
  };

  const handleRefreshAfterConfig = useCallback(async () => {
    await loadMonthBundle(month, true);
  }, [month, loadMonthBundle]);

  const handleExportCsv = () => {
    if (!viewModel || !rosterExists) return;
    const count = exportRosterToCsv(viewModel, entries);
    setBanner({
      type: 'ok',
      text: `Exported ${count} roster entries for ${formatMonthLabel(month)} to CSV.`,
    });
  };

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900">
      <RosterHeader
        month={month}
        onMonthChange={(nextMonth) => {
          setBackupTarget(null);
          setSelectedEntry(null);
          setMonth(nextMonth);
        }}
        roster={roster}
        summary={summary}
        activeTab={activeTab}
        onTabChange={setActiveTab}
        conflictDrawerOpen={conflictDrawerOpen}
        onToggleConflictDrawer={() => setConflictDrawerOpen((prev) => !prev)}
        onGenerate={handleGenerate}
        onPublish={() => void handlePublish(false)}
        onUnpublish={() => void handleUnpublish()}
        onExportCsv={viewModel && rosterExists ? handleExportCsv : undefined}
        isBusy={isBusy || loadingInitial}
      />

      <main className="mx-auto max-w-[1600px] space-y-4 px-4 py-5 sm:px-6">
        {/* Feedback Banner */}
        {banner && (
          <div
            className={`flex flex-wrap items-center justify-between gap-3 rounded-xl border px-4 py-2.5 text-xs font-medium ${
              banner.type === 'ok'
                ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
                : banner.type === 'err'
                  ? 'border-rose-200 bg-rose-50 text-rose-800'
                  : banner.type === 'warn-publish'
                    ? 'border-amber-300 bg-amber-50 text-amber-900'
                    : 'border-slate-200 bg-white text-slate-800'
            }`}
          >
            <span>{banner.text}</span>
            <div className="flex items-center gap-2">
              {banner.type === 'warn-publish' && (
                <button
                  type="button"
                  disabled={isBusy}
                  onClick={() => void handlePublish(true)}
                  className="rounded-lg bg-amber-700 px-2.5 py-1 text-[11px] font-bold text-white hover:bg-amber-800 disabled:opacity-50"
                >
                  Publish Anyway
                </button>
              )}
              <button
                type="button"
                onClick={() => setBanner(null)}
                className="text-[11px] font-bold opacity-70 hover:opacity-100"
              >
                Dismiss
              </button>
            </div>
          </div>
        )}

        {loadingInitial || !master ? (
          <div className="rounded-2xl border border-slate-200 bg-white p-10 text-center text-sm text-slate-500">
            Loading Smart Roster workspace...
          </div>
        ) : activeTab === 'CONFIG' ? (
          <ConfigPanel
            master={master}
            currentMonth={month}
            onRefreshData={handleRefreshAfterConfig}
          />
        ) : !rosterExists || !viewModel ? (
          <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-12 text-center">
            <h2 className="text-base font-bold text-slate-900">
              No roster generated for {formatMonthLabel(month)}
            </h2>
            <p className="mx-auto mt-1 max-w-md text-xs text-slate-500">
              Generate the monthly schedule from your active brand SLA rules,
              employee allocations, shift constraints, and leave/holiday calendar.
            </p>
            <button
              type="button"
              disabled={isBusy}
              onClick={() => void handleGenerate(false)}
              className="mt-4 rounded-xl bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-50"
            >
              {isBusy
                ? 'Generating...'
                : `Generate ${formatMonthLabel(month)} Roster`}
            </button>
          </div>
        ) : (
          <>
            {/* KPI Summary Strip */}
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
              <div className="rounded-xl border border-slate-200 bg-white px-3.5 py-2.5">
                <p className="text-[10px] font-semibold uppercase tracking-wide text-slate-400">
                  Active Staff
                </p>
                <p className="mt-0.5 text-lg font-bold text-slate-900">
                  {viewModel.lookup.activeEmployees.length}
                </p>
              </div>
              <div className="rounded-xl border border-slate-200 bg-white px-3.5 py-2.5">
                <p className="text-[10px] font-semibold uppercase tracking-wide text-slate-400">
                  Operational Slots
                </p>
                <p className="mt-0.5 text-lg font-bold text-slate-900">
                  {viewModel.coverageTotals.operational}
                </p>
              </div>
              <div className="rounded-xl border border-emerald-200 bg-emerald-50/50 px-3.5 py-2.5">
                <p className="text-[10px] font-semibold uppercase tracking-wide text-emerald-700">
                  Fully Covered
                </p>
                <p className="mt-0.5 text-lg font-bold text-emerald-800">
                  {viewModel.coverageTotals.ok}
                </p>
              </div>
              <div className="rounded-xl border border-amber-200 bg-amber-50/50 px-3.5 py-2.5">
                <p className="text-[10px] font-semibold uppercase tracking-wide text-amber-700">
                  Understaffed
                </p>
                <p className="mt-0.5 text-lg font-bold text-amber-800">
                  {viewModel.coverageTotals.understaffed}
                </p>
              </div>
              <div className="rounded-xl border border-rose-200 bg-rose-50/50 px-3.5 py-2.5">
                <p className="text-[10px] font-semibold uppercase tracking-wide text-rose-700">
                  Coverage Gaps
                </p>
                <p className="mt-0.5 text-lg font-bold text-rose-800">
                  {viewModel.coverageTotals.gap}
                </p>
              </div>
            </div>

            {/* Active Calendar Lens */}
            <RosterGrid
              viewModel={viewModel}
              lens={activeTab as RosterViewLens}
              master={master}
              onSelectEntry={(entry) => setSelectedEntry(entry)}
              onFindBackup={(target) => {
                setBackupTarget(target);
                setConflictDrawerOpen(true);
              }}
            />
          </>
        )}
      </main>

      {/* Slide-over Conflict & Backup Drawer */}
      {viewModel && (
        <ConflictDrawer
          open={conflictDrawerOpen}
          onClose={() => setConflictDrawerOpen(false)}
          month={month}
          conflicts={conflicts}
          summary={summary}
          viewModel={viewModel}
          backupTarget={backupTarget}
          onSelectBackupTarget={setBackupTarget}
          onAcknowledgeWarning={handleAcknowledgeWarning}
          onAssignBackup={handleAssignBackup}
          isBusy={isBusy}
        />
      )}

      {/* Cell Override Modal */}
      {viewModel && master && (
        <CellEditModal
          entry={selectedEntry}
          onClose={() => setSelectedEntry(null)}
          master={master}
          viewModel={viewModel}
          onSave={handleSaveEntryModal}
          isBusy={isBusy}
        />
      )}
    </div>
  );
}

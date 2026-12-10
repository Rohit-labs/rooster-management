'use client';

import { useMemo, useState } from 'react';
import type {
  Employee,
  EmployeeAllocation,
  RosterEntry,
} from '@/types/database';
import type { MasterDataResponse } from '@/lib/api-client';
import { demandKey } from '@/lib/scheduler/demand';
import {
  ENTRY_STATUS_META,
  entryKey,
  formatDayHeader,
  type CoverageCell,
  type RosterViewLens,
  type RosterViewModel,
} from '@/lib/roster-view-helpers';

interface RosterGridProps {
  viewModel: RosterViewModel;
  lens: RosterViewLens;
  master: MasterDataResponse;
  onSelectEntry: (entry: RosterEntry) => void;
  onFindBackup: (params: {
    brandId: string;
    processId: string | null;
    workDate: string;
  }) => void;
}

function CoverageCellButton({
  cell,
  onClick,
}: {
  cell: CoverageCell | undefined;
  onClick?: () => void;
}) {
  if (!cell) {
    return (
      <div className="h-9 w-12 rounded border border-slate-100 bg-slate-50" />
    );
  }

  if (cell.status === 'CLOSED') {
    return (
      <div
        title={
          cell.demand.closed_reason === 'PUBLIC_HOLIDAY'
            ? 'Closed (Public Holiday)'
            : 'Closed (Sunday)'
        }
        className="flex h-9 w-12 items-center justify-center rounded border border-slate-100 bg-slate-50 text-[10px] font-medium text-slate-400"
      >
        —
      </div>
    );
  }

  const workerNames = cell.workers
    .map((w) => `${w.fullName}${w.isBackup ? ' (BK)' : ''}`)
    .join(', ');
  const title = `${cell.eligibleStaff}/${cell.demand.required_staff} eligible staff${
    workerNames ? ` — ${workerNames}` : ''
  }`;

  if (cell.status === 'OK') {
    return (
      <div
        title={title}
        className="flex h-9 w-12 flex-col items-center justify-center rounded border border-emerald-200 bg-emerald-50 text-[11px] font-semibold text-emerald-800"
      >
        <span>
          {cell.eligibleStaff}/{cell.demand.required_staff}
        </span>
      </div>
    );
  }

  const isGap = cell.status === 'GAP';
  return (
    <button
      type="button"
      onClick={onClick}
      title={`${title} — Click to find backup`}
      className={`flex h-9 w-12 flex-col items-center justify-center rounded border text-[11px] font-bold transition ${
        isGap
          ? 'border-rose-300 bg-rose-50 text-rose-700 hover:bg-rose-100'
          : 'border-amber-300 bg-amber-50 text-amber-800 hover:bg-amber-100'
      }`}
    >
      <span>
        {cell.eligibleStaff}/{cell.demand.required_staff}
      </span>
    </button>
  );
}

function EmployeeEntryCell({
  entry,
  hasCriticalConflict,
  backupBrandCode,
  onClick,
}: {
  entry: RosterEntry | undefined;
  hasCriticalConflict: boolean;
  backupBrandCode: string | null;
  onClick: () => void;
}) {
  if (!entry) {
    return (
      <div className="h-9 w-12 rounded border border-slate-100 bg-slate-50" />
    );
  }

  const meta = ENTRY_STATUS_META[entry.status];
  const tooltipParts = [meta.label];
  if (backupBrandCode) tooltipParts.push(`Backup for ${backupBrandCode}`);
  if (entry.is_manual_override) tooltipParts.push('Manual override');
  if (entry.notes) tooltipParts.push(entry.notes);

  return (
    <button
      type="button"
      onClick={onClick}
      title={tooltipParts.join(' • ')}
      className={`relative flex h-9 w-12 flex-col items-center justify-center rounded border text-[11px] font-semibold transition hover:brightness-95 ${
        meta.cellClass
      } ${hasCriticalConflict ? 'ring-2 ring-rose-500 ring-offset-1' : ''}`}
    >
      <span className="leading-none">{meta.short}</span>
      {backupBrandCode && (
        <span className="mt-0.5 rounded bg-indigo-600 px-1 text-[8px] font-bold leading-tight text-white">
          BK
        </span>
      )}
      {entry.is_manual_override && (
        <span
          className="absolute right-0.5 top-0.5 h-1.5 w-1.5 rounded-full bg-slate-700"
          aria-label="Manual override"
        />
      )}
    </button>
  );
}

export function RosterGrid({
  viewModel,
  lens,
  master,
  onSelectEntry,
  onFindBackup,
}: RosterGridProps) {
  const [selectedPodId, setSelectedPodId] = useState<string>(
    master.pods[0]?.id ?? ''
  );
  const [selectedProcessId, setSelectedProcessId] = useState<string>(
    master.processes[0]?.id ?? ''
  );
  const [selectedBrandId, setSelectedBrandId] = useState<string>('ALL');
  const [filterPodId, setFilterPodId] = useState<string>('ALL');
  const [filterRole, setFilterRole] = useState<string>('ALL');
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [onlyIssues, setOnlyIssues] = useState<boolean>(false);

  const { lookup } = viewModel;

  const sortedPods = useMemo(
    () =>
      [...master.pods].sort((a, b) =>
        a.code.localeCompare(b.code, undefined, { numeric: true })
      ),
    [master.pods]
  );

  const effectiveSelectedPodId = useMemo(() => {
    if (sortedPods.some((p) => p.id === selectedPodId)) return selectedPodId;
    return sortedPods[0]?.id ?? '';
  }, [sortedPods, selectedPodId]);

  const effectiveSelectedProcessId = useMemo(() => {
    if (master.processes.some((p) => p.id === selectedProcessId)) {
      return selectedProcessId;
    }
    return master.processes[0]?.id ?? '';
  }, [master.processes, selectedProcessId]);

  const brandDropdownOptions = useMemo(() => {
    return lookup.activeBrands
      .filter((b) => filterPodId === 'ALL' || b.pod_id === filterPodId)
      .sort((a, b) =>
        a.brand_code.localeCompare(b.brand_code, undefined, { numeric: true })
      );
  }, [lookup.activeBrands, filterPodId]);

  const effectiveSelectedBrandId = useMemo(() => {
    if (selectedBrandId === 'ALL') return 'ALL';
    return brandDropdownOptions.some((b) => b.id === selectedBrandId)
      ? selectedBrandId
      : 'ALL';
  }, [selectedBrandId, brandDropdownOptions]);

  const activeAllocationsByRule = useMemo(() => {
    const map = new Map<string, EmployeeAllocation[]>();
    for (const alloc of master.allocations) {
      if (!alloc.is_active) continue;
      const key = `${alloc.brand_id}:${alloc.process_id}`;
      const list = map.get(key) ?? [];
      list.push(alloc);
      map.set(key, list);
    }
    for (const list of map.values()) {
      list.sort((a, b) => {
        if (a.allocation_type !== b.allocation_type) {
          return a.allocation_type === 'PRIMARY' ? -1 : 1;
        }
        return (a.backup_priority ?? 99) - (b.backup_priority ?? 99);
      });
    }
    return map;
  }, [master.allocations]);

  const activeAllocationsByBrand = useMemo(() => {
    const map = new Map<string, EmployeeAllocation[]>();
    for (const alloc of master.allocations) {
      if (!alloc.is_active) continue;
      const list = map.get(alloc.brand_id) ?? [];
      list.push(alloc);
      map.set(alloc.brand_id, list);
    }
    return map;
  }, [master.allocations]);

  const dayHeaders = useMemo(
    () =>
      viewModel.dates.map((d) => ({
        date: d,
        ...formatDayHeader(d),
        holiday: viewModel.activeHolidayMap.get(d) ?? null,
      })),
    [viewModel.dates, viewModel.activeHolidayMap]
  );

  const filteredEmployees = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return lookup.activeEmployees.filter((emp) => {
      if (
        lens === 'POD' &&
        effectiveSelectedPodId &&
        emp.pod_id !== effectiveSelectedPodId
      ) {
        return false;
      }
      if (
        lens === 'EMPLOYEE' &&
        filterPodId !== 'ALL' &&
        emp.pod_id !== filterPodId
      ) {
        return false;
      }
      if (
        lens === 'EMPLOYEE' &&
        filterRole !== 'ALL' &&
        emp.role !== filterRole
      ) {
        return false;
      }
      if (
        q &&
        !emp.full_name.toLowerCase().includes(q) &&
        !emp.emp_code.toLowerCase().includes(q)
      ) {
        return false;
      }
      return true;
    });
  }, [
    lookup.activeEmployees,
    lens,
    effectiveSelectedPodId,
    filterPodId,
    filterRole,
    searchQuery,
  ]);

  const filteredRules = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return viewModel.activeRules
      .filter((rule) => {
        const brand = lookup.brandById.get(rule.brand_id);
        const proc = lookup.processById.get(rule.process_id);
        if (!brand || !proc) return false;

        if (
          lens === 'PROCESS' &&
          effectiveSelectedProcessId &&
          rule.process_id !== effectiveSelectedProcessId
        ) {
          return false;
        }
        if (
          lens === 'BRAND' &&
          filterPodId !== 'ALL' &&
          brand.pod_id !== filterPodId
        ) {
          return false;
        }
        if (
          lens === 'BRAND' &&
          effectiveSelectedBrandId !== 'ALL' &&
          rule.brand_id !== effectiveSelectedBrandId
        ) {
          return false;
        }
        if (
          q &&
          !brand.name.toLowerCase().includes(q) &&
          !brand.brand_code.toLowerCase().includes(q) &&
          !proc.code.toLowerCase().includes(q) &&
          !proc.name.toLowerCase().includes(q)
        ) {
          return false;
        }
        if (onlyIssues) {
          const hasIssue = viewModel.dates.some((d) => {
            const cell = viewModel.coverageMap.get(
              demandKey(rule.brand_id, rule.process_id, d)
            );
            return cell?.status === 'GAP' || cell?.status === 'UNDERSTAFFED';
          });
          if (!hasIssue) return false;
        }
        return true;
      })
      .sort((a, b) => {
        const bA = lookup.brandById.get(a.brand_id)?.brand_code ?? '';
        const bB = lookup.brandById.get(b.brand_id)?.brand_code ?? '';
        const brandCmp = bA.localeCompare(bB, undefined, { numeric: true });
        if (brandCmp !== 0) return brandCmp;
        const pA = lookup.processById.get(a.process_id)?.code ?? '';
        const pB = lookup.processById.get(b.process_id)?.code ?? '';
        return pA.localeCompare(pB);
      });
  }, [
    viewModel.activeRules,
    viewModel.dates,
    viewModel.coverageMap,
    lookup.brandById,
    lookup.processById,
    lens,
    effectiveSelectedProcessId,
    filterPodId,
    effectiveSelectedBrandId,
    searchQuery,
    onlyIssues,
  ]);

  const selectedPod = useMemo(
    () => sortedPods.find((p) => p.id === effectiveSelectedPodId) ?? null,
    [sortedPods, effectiveSelectedPodId]
  );

  const selectedPodBrands = useMemo(() => {
    if (!selectedPod) return [];
    return [...(lookup.brandsByPod.get(selectedPod.id) ?? [])].sort((a, b) =>
      a.brand_code.localeCompare(b.brand_code, undefined, { numeric: true })
    );
  }, [selectedPod, lookup.brandsByPod]);

  const selectedBrand = useMemo(() => {
    if (effectiveSelectedBrandId === 'ALL') return null;
    return lookup.brandById.get(effectiveSelectedBrandId) ?? null;
  }, [effectiveSelectedBrandId, lookup.brandById]);

  const selectedBrandStaffSummary = useMemo(() => {
    if (!selectedBrand) return [];
    const allocs = activeAllocationsByBrand.get(selectedBrand.id) ?? [];
    const grouped = new Map<
      string,
      {
        employee: Employee;
        primaryProcs: string[];
        backupProcs: string[];
      }
    >();

    for (const alloc of allocs) {
      const emp = lookup.employeeById.get(alloc.employee_id);
      const proc = lookup.processById.get(alloc.process_id);
      if (!emp || !proc) continue;
      const existing = grouped.get(emp.id) ?? {
        employee: emp,
        primaryProcs: [],
        backupProcs: [],
      };
      if (alloc.allocation_type === 'PRIMARY') {
        existing.primaryProcs.push(proc.code);
      } else {
        existing.backupProcs.push(proc.code);
      }
      grouped.set(emp.id, existing);
    }

    return [...grouped.values()].sort((a, b) => {
      const aPrimary = a.primaryProcs.length > 0 ? 0 : 1;
      const bPrimary = b.primaryProcs.length > 0 ? 0 : 1;
      if (aPrimary !== bPrimary) return aPrimary - bPrimary;
      return a.employee.emp_code.localeCompare(b.employee.emp_code, undefined, {
        numeric: true,
      });
    });
  }, [
    selectedBrand,
    activeAllocationsByBrand,
    lookup.employeeById,
    lookup.processById,
  ]);

  const renderEmployeeRows = (employees: Employee[]) => {
    if (employees.length === 0) {
      return (
        <tr>
          <td
            colSpan={dayHeaders.length + 1}
            className="px-4 py-8 text-center text-xs text-slate-500"
          >
            No active employees match the current filter.
          </td>
        </tr>
      );
    }

    return employees.map((emp) => {
      const pod = lookup.podById.get(emp.pod_id);
      return (
        <tr
          key={emp.id}
          className="border-b border-slate-100 hover:bg-slate-50/70"
        >
          <td className="sticky left-0 z-10 min-w-[230px] border-r border-slate-200 bg-white px-3 py-1.5">
            <div className="flex items-center justify-between gap-2">
              <div className="min-w-0">
                <p className="truncate text-xs font-semibold text-slate-900">
                  {emp.full_name}
                </p>
                <p className="truncate text-[10px] text-slate-500">
                  {emp.emp_code} • {pod?.code ?? 'Pod'} • {emp.shift_type}
                </p>
              </div>
              <span className="shrink-0 rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-medium text-slate-600">
                {emp.role === 'POD_LEAD'
                  ? 'Lead'
                  : emp.role === 'FLOATER'
                    ? 'Float'
                    : 'Spec'}
              </span>
            </div>
          </td>
          {dayHeaders.map((dh) => {
            const eKey = entryKey(emp.id, dh.date);
            const entry = viewModel.entryMap.get(eKey);
            const empConflicts = viewModel.conflictsByEmpDate.get(eKey) ?? [];
            const hasCritical = empConflicts.some(
              (c) => c.severity === 'CRITICAL'
            );
            const backupBrandCode = entry?.backup_for_brand_id
              ? (lookup.brandById.get(entry.backup_for_brand_id)?.brand_code ??
                'BK')
              : null;

            return (
              <td
                key={dh.date}
                className={`p-1 text-center ${
                  dh.holiday
                    ? 'bg-sky-50/40'
                    : dh.isSunday
                      ? 'bg-slate-50/70'
                      : ''
                }`}
              >
                <EmployeeEntryCell
                  entry={entry}
                  hasCriticalConflict={hasCritical}
                  backupBrandCode={backupBrandCode}
                  onClick={() => {
                    if (entry) onSelectEntry(entry);
                  }}
                />
              </td>
            );
          })}
        </tr>
      );
    });
  };

  return (
    <div className="space-y-3">
      {/* Lens Filter Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-white px-4 py-2.5">
        <div className="flex flex-wrap items-center gap-2">
          {lens === 'POD' && (
            <select
              value={effectiveSelectedPodId}
              onChange={(e) => setSelectedPodId(e.target.value)}
              className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs font-medium text-slate-800"
            >
              {sortedPods.map((pod) => {
                const lead = pod.pod_lead_id
                  ? lookup.employeeById.get(pod.pod_lead_id)
                  : null;
                return (
                  <option key={pod.id} value={pod.id}>
                    {pod.code} — {pod.name}
                    {lead ? ` (Lead: ${lead.full_name})` : ''}
                  </option>
                );
              })}
            </select>
          )}

          {lens === 'PROCESS' && (
            <div className="flex flex-wrap items-center gap-1">
              {master.processes.map((proc) => (
                <button
                  key={proc.id}
                  type="button"
                  onClick={() => setSelectedProcessId(proc.id)}
                  className={`rounded-lg px-2.5 py-1 text-xs font-semibold transition ${
                    effectiveSelectedProcessId === proc.id
                      ? 'bg-slate-900 text-white'
                      : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                  }`}
                >
                  {proc.code}
                </button>
              ))}
            </div>
          )}

          {(lens === 'BRAND' || lens === 'EMPLOYEE') && (
            <select
              value={filterPodId}
              onChange={(e) => {
                setFilterPodId(e.target.value);
                if (lens === 'BRAND') setSelectedBrandId('ALL');
              }}
              className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs font-medium text-slate-800"
            >
              <option value="ALL">All Pods</option>
              {sortedPods.map((pod) => (
                <option key={pod.id} value={pod.id}>
                  {pod.code} — {pod.name}
                </option>
              ))}
            </select>
          )}

          {lens === 'BRAND' && (
            <select
              value={effectiveSelectedBrandId}
              onChange={(e) => setSelectedBrandId(e.target.value)}
              className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs font-medium text-slate-800"
            >
              <option value="ALL">
                All Brands ({brandDropdownOptions.length})
              </option>
              {brandDropdownOptions.map((brand) => (
                <option key={brand.id} value={brand.id}>
                  {brand.brand_code} — {brand.name}
                </option>
              ))}
            </select>
          )}

          {lens === 'EMPLOYEE' && (
            <select
              value={filterRole}
              onChange={(e) => setFilterRole(e.target.value)}
              className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs font-medium text-slate-800"
            >
              <option value="ALL">All Roles</option>
              <option value="SPECIALIST">Specialists</option>
              <option value="FLOATER">Floaters</option>
              <option value="POD_LEAD">Pod Leads</option>
            </select>
          )}

          {lens !== 'COMPANY' && (
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder={
                lens === 'EMPLOYEE' || lens === 'POD'
                  ? 'Search employee...'
                  : 'Search brand or process...'
              }
              className="w-48 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-slate-800 placeholder:text-slate-400"
            />
          )}

          {(lens === 'BRAND' || lens === 'PROCESS') && (
            <label className="flex cursor-pointer items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs text-slate-700 select-none">
              <input
                type="checkbox"
                checked={onlyIssues}
                onChange={(e) => setOnlyIssues(e.target.checked)}
                className="h-3.5 w-3.5 rounded border-slate-300"
              />
              <span>Only gaps / understaffed</span>
            </label>
          )}
        </div>

        {/* Compact Legend */}
        <div className="flex flex-wrap items-center gap-2 text-[11px] text-slate-500">
          {lens === 'BRAND' || lens === 'PROCESS' ? (
            <>
              <span className="rounded border border-emerald-200 bg-emerald-50 px-1.5 py-0.5 font-semibold text-emerald-800">
                OK
              </span>
              <span className="rounded border border-amber-300 bg-amber-50 px-1.5 py-0.5 font-semibold text-amber-800">
                Understaffed
              </span>
              <span className="rounded border border-rose-300 bg-rose-50 px-1.5 py-0.5 font-semibold text-rose-700">
                Gap (Click for backup)
              </span>
            </>
          ) : (
            <>
              <span className="rounded border border-emerald-200 bg-emerald-50 px-1.5 py-0.5 font-semibold text-emerald-800">
                W
              </span>
              <span className="rounded border border-slate-200 bg-slate-100 px-1.5 py-0.5 font-semibold text-slate-600">
                WO
              </span>
              <span className="rounded border border-sky-200 bg-sky-50 px-1.5 py-0.5 font-semibold text-sky-700">
                PH
              </span>
              <span className="rounded border border-amber-200 bg-amber-50 px-1.5 py-0.5 font-semibold text-amber-800">
                PL
              </span>
              <span className="rounded border border-violet-200 bg-violet-50 px-1.5 py-0.5 font-semibold text-violet-800">
                CO
              </span>
              <span className="rounded border border-rose-200 bg-rose-50 px-1.5 py-0.5 font-semibold text-rose-800">
                EL
              </span>
            </>
          )}
        </div>
      </div>

      {/* Pod Summary Card */}
      {lens === 'POD' && selectedPod && (
        <div className="rounded-xl border border-slate-200 bg-white px-4 py-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <p className="text-xs font-bold text-slate-900">
                {selectedPod.code} — {selectedPod.name}
                {selectedPod.vertical ? (
                  <span className="ml-2 font-normal text-slate-500">
                    ({selectedPod.vertical})
                  </span>
                ) : null}
              </p>
              <p className="mt-0.5 text-[11px] text-slate-600">
                Pod Lead:{' '}
                <span className="font-semibold text-slate-800">
                  {selectedPod.pod_lead_id
                    ? (lookup.employeeById.get(selectedPod.pod_lead_id)
                        ?.full_name ?? 'Assigned')
                    : 'Unassigned'}
                </span>{' '}
                • {lookup.employeesByPod.get(selectedPod.id)?.length ?? 0} active
                staff • {selectedPodBrands.length} active brands
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-1.5">
              {selectedPodBrands.length === 0 ? (
                <span className="text-[11px] text-slate-400">
                  No brands assigned to this pod yet
                </span>
              ) : (
                selectedPodBrands.map((brand) => (
                  <span
                    key={brand.id}
                    className="rounded-md border border-slate-200 bg-slate-50 px-2 py-0.5 text-[10px] font-semibold text-slate-700"
                  >
                    {brand.brand_code} {brand.name}
                  </span>
                ))
              )}
            </div>
          </div>
        </div>
      )}

      {/* Selected Brand Summary Card */}
      {lens === 'BRAND' && selectedBrand && (
        <div className="rounded-xl border border-slate-200 bg-white px-4 py-3">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <p className="text-xs font-bold text-slate-900">
                {selectedBrand.brand_code} — {selectedBrand.name}
                {selectedBrand.category ? (
                  <span className="ml-2 font-normal text-slate-500">
                    ({selectedBrand.category})
                  </span>
                ) : null}
              </p>
              {(() => {
                const pod = lookup.podById.get(selectedBrand.pod_id);
                const lead = pod?.pod_lead_id
                  ? lookup.employeeById.get(pod.pod_lead_id)
                  : null;
                return (
                  <p className="mt-0.5 text-[11px] text-slate-600">
                    Pod:{' '}
                    <span className="font-semibold text-slate-800">
                      {pod ? `${pod.code} — ${pod.name}` : 'Unassigned'}
                    </span>
                    {lead ? ` • Lead: ${lead.full_name}` : ''} •{' '}
                    {filteredRules.length} active SLA rule(s)
                  </p>
                );
              })()}
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              {selectedBrandStaffSummary.length === 0 ? (
                <span className="rounded-md border border-amber-200 bg-amber-50 px-2 py-0.5 text-[11px] font-medium text-amber-800">
                  No employees allocated yet
                </span>
              ) : (
                selectedBrandStaffSummary.map(
                  ({ employee, primaryProcs, backupProcs }) => (
                    <span
                      key={employee.id}
                      className={`rounded-md border px-2 py-0.5 text-[10px] font-semibold ${
                        primaryProcs.length > 0
                          ? 'border-slate-300 bg-slate-900 text-white'
                          : 'border-indigo-200 bg-indigo-50 text-indigo-800'
                      }`}
                    >
                      {employee.full_name} ({employee.emp_code})
                      {primaryProcs.length > 0
                        ? ` • PRI: ${primaryProcs.join(', ')}`
                        : ''}
                      {backupProcs.length > 0
                        ? ` • BK: ${backupProcs.join(', ')}`
                        : ''}
                    </span>
                  )
                )
              )}
            </div>
          </div>
        </div>
      )}

      {/* Calendar Matrix Table */}
      <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white shadow-xs">
        <table className="w-full border-collapse text-left">
          <thead>
            <tr className="border-b border-slate-200 bg-slate-50">
              <th className="sticky left-0 z-20 min-w-[250px] border-r border-slate-200 bg-slate-50 px-3 py-2 text-xs font-semibold text-slate-700">
                {lens === 'COMPANY'
                  ? 'Company / Pod Overview'
                  : lens === 'POD'
                    ? 'Pod Staff'
                    : lens === 'BRAND' || lens === 'PROCESS'
                      ? 'Brand, Process SLA & Assigned Staff'
                      : 'Employee'}
              </th>
              {dayHeaders.map((dh) => (
                <th
                  key={dh.date}
                  title={
                    dh.holiday ? `Public Holiday: ${dh.holiday.name}` : dh.date
                  }
                  className={`min-w-[56px] px-1 py-2 text-center ${
                    dh.holiday
                      ? 'bg-sky-100/70 text-sky-900'
                      : dh.isSunday
                        ? 'bg-slate-100 text-slate-600'
                        : 'text-slate-700'
                  }`}
                >
                  <div className="text-[11px] font-bold leading-tight">
                    {dh.dayNum}
                  </div>
                  <div className="text-[10px] font-medium opacity-75">
                    {dh.dowShort}
                  </div>
                </th>
              ))}
            </tr>
          </thead>

          <tbody>
            {/* COMPANY LENS */}
            {lens === 'COMPANY' && (
              <>
                <tr className="border-b border-slate-200 bg-slate-50/50">
                  <td className="sticky left-0 z-10 border-r border-slate-200 bg-slate-50 px-3 py-2">
                    <p className="text-xs font-bold text-slate-900">
                      All Company
                    </p>
                    <p className="text-[10px] text-slate-500">
                      {lookup.activeEmployees.length} staff •{' '}
                      {viewModel.activeRules.length} SLAs
                    </p>
                  </td>
                  {viewModel.dailyCompanyRollups.map((r) => {
                    const hasIssues = r.gapSlots > 0 || r.understaffedSlots > 0;
                    return (
                      <td key={r.workDate} className="p-1 text-center">
                        <div
                          title={`${r.workingEmployees} working, ${r.offEmployees} off, ${r.leaveEmployees} leave, ${r.holidayEmployees} holiday | ${r.coveredSlots}/${r.operationalSlots} slots covered`}
                          className={`flex h-11 w-12 flex-col items-center justify-center rounded border text-[10px] font-semibold ${
                            hasIssues
                              ? 'border-rose-200 bg-rose-50 text-rose-800'
                              : 'border-emerald-200 bg-emerald-50 text-emerald-800'
                          }`}
                        >
                          <span>
                            {r.coveredSlots}/{r.operationalSlots}
                          </span>
                          <span className="text-[9px] font-normal opacity-80">
                            {r.workingEmployees}W
                          </span>
                        </div>
                      </td>
                    );
                  })}
                </tr>

                {sortedPods.map((pod) => {
                  const rollups = viewModel.dailyPodRollups.get(pod.id) ?? [];
                  const podEmps =
                    lookup.employeesByPod.get(pod.id)?.length ?? 0;
                  const podBrands =
                    lookup.brandsByPod.get(pod.id)?.length ?? 0;
                  return (
                    <tr
                      key={pod.id}
                      className="border-b border-slate-100 hover:bg-slate-50/70"
                    >
                      <td className="sticky left-0 z-10 border-r border-slate-200 bg-white px-3 py-2">
                        <p className="text-xs font-semibold text-slate-900">
                          {pod.code} — {pod.name}
                        </p>
                        <p className="text-[10px] text-slate-500">
                          {podEmps} staff • {podBrands} brands
                        </p>
                      </td>
                      {rollups.map((r) => {
                        const hasIssues =
                          r.gapSlots > 0 || r.understaffedSlots > 0;
                        return (
                          <td key={r.workDate} className="p-1 text-center">
                            <div
                              title={`${r.workingEmployees} working | ${r.coveredSlots}/${r.operationalSlots} covered (${r.gapSlots} gaps, ${r.understaffedSlots} understaffed)`}
                              className={`flex h-10 w-12 flex-col items-center justify-center rounded border text-[10px] font-semibold ${
                                r.operationalSlots === 0
                                  ? 'border-slate-100 bg-slate-50 text-slate-400'
                                  : hasIssues
                                    ? 'border-rose-200 bg-rose-50 text-rose-700'
                                    : 'border-emerald-200 bg-emerald-50 text-emerald-800'
                              }`}
                            >
                              <span>
                                {r.operationalSlots === 0
                                  ? '—'
                                  : `${r.coveredSlots}/${r.operationalSlots}`}
                              </span>
                              <span className="text-[9px] font-normal opacity-80">
                                {r.workingEmployees}W
                              </span>
                            </div>
                          </td>
                        );
                      })}
                    </tr>
                  );
                })}
              </>
            )}

            {/* POD LENS */}
            {lens === 'POD' && (
              <>
                <tr className="border-b border-slate-200 bg-slate-50/60">
                  <td className="sticky left-0 z-10 border-r border-slate-200 bg-slate-50 px-3 py-2">
                    <p className="text-xs font-bold text-slate-900">
                      Pod Coverage Rollup
                    </p>
                    <p className="text-[10px] text-slate-500">
                      Covered / Operational SLAs
                    </p>
                  </td>
                  {(
                    viewModel.dailyPodRollups.get(effectiveSelectedPodId) ?? []
                  ).map((r) => {
                    const hasIssues = r.gapSlots > 0 || r.understaffedSlots > 0;
                    return (
                      <td key={r.workDate} className="p-1 text-center">
                        <div
                          className={`flex h-9 w-12 items-center justify-center rounded border text-[10px] font-bold ${
                            r.operationalSlots === 0
                              ? 'border-slate-100 bg-slate-50 text-slate-400'
                              : hasIssues
                                ? 'border-rose-200 bg-rose-50 text-rose-700'
                                : 'border-emerald-200 bg-emerald-50 text-emerald-800'
                          }`}
                        >
                          {r.operationalSlots === 0
                            ? '—'
                            : `${r.coveredSlots}/${r.operationalSlots}`}
                        </div>
                      </td>
                    );
                  })}
                </tr>
                {renderEmployeeRows(filteredEmployees)}
              </>
            )}

            {/* BRAND & PROCESS LENSES */}
            {(lens === 'BRAND' || lens === 'PROCESS') &&
              (filteredRules.length === 0 ? (
                <tr>
                  <td
                    colSpan={dayHeaders.length + 1}
                    className="px-4 py-8 text-center text-xs text-slate-500"
                  >
                    {lens === 'BRAND' && selectedBrand
                      ? `No active process SLA rules found for ${selectedBrand.brand_code} (${selectedBrand.name})${onlyIssues ? ' with gaps/understaffing' : ''}. Add or enable a rule in Config & Rules → Brand SLAs.`
                      : 'No brand SLA rules match the current filters.'}
                  </td>
                </tr>
              ) : (
                filteredRules.map((rule) => {
                  const brand = lookup.brandById.get(rule.brand_id);
                  const proc = lookup.processById.get(rule.process_id);
                  const pod = brand ? lookup.podById.get(brand.pod_id) : null;
                  const ruleAllocs =
                    activeAllocationsByRule.get(
                      `${rule.brand_id}:${rule.process_id}`
                    ) ?? [];
                  const primaryNames = ruleAllocs
                    .filter((a) => a.allocation_type === 'PRIMARY')
                    .map((a) => lookup.employeeById.get(a.employee_id)?.full_name)
                    .filter((n): n is string => Boolean(n));
                  const backupNames = ruleAllocs
                    .filter((a) => a.allocation_type === 'BACKUP')
                    .map((a) => lookup.employeeById.get(a.employee_id)?.full_name)
                    .filter((n): n is string => Boolean(n));

                  return (
                    <tr
                      key={rule.id}
                      className="border-b border-slate-100 hover:bg-slate-50/70"
                    >
                      <td className="sticky left-0 z-10 min-w-[250px] border-r border-slate-200 bg-white px-3 py-1.5">
                        <div className="flex items-center justify-between gap-2">
                          <div className="min-w-0">
                            <p className="truncate text-xs font-semibold text-slate-900">
                              {brand?.name ?? rule.brand_id}
                            </p>
                            <p className="truncate text-[10px] text-slate-500">
                              {brand?.brand_code} • {pod?.code ?? 'Pod'} • Min{' '}
                              {rule.default_min_staff}
                            </p>
                            <p
                              title={[
                                primaryNames.length > 0
                                  ? `Primary: ${primaryNames.join(', ')}`
                                  : 'Primary: None',
                                backupNames.length > 0
                                  ? `Backup: ${backupNames.join(', ')}`
                                  : null,
                              ]
                                .filter(Boolean)
                                .join(' | ')}
                              className="truncate text-[10px] text-slate-500"
                            >
                              {primaryNames.length > 0 ? (
                                <>
                                  <span className="font-semibold text-slate-700">
                                    Pri:
                                  </span>{' '}
                                  {primaryNames.join(', ')}
                                </>
                              ) : (
                                <span className="font-semibold text-amber-700">
                                  No primary assigned
                                </span>
                              )}
                              {backupNames.length > 0 && (
                                <span className="text-indigo-600">
                                  {' '}
                                  • Bk: {backupNames.join(', ')}
                                </span>
                              )}
                            </p>
                          </div>
                          <div className="flex shrink-0 items-center gap-1">
                            <span className="rounded bg-slate-900 px-1.5 py-0.5 text-[10px] font-bold text-white">
                              {proc?.code ?? 'PROC'}
                            </span>
                            {rule.required_shift !== 'ANY' && (
                              <span className="rounded bg-indigo-50 px-1.5 py-0.5 text-[10px] font-semibold text-indigo-700">
                                {rule.required_shift}
                              </span>
                            )}
                          </div>
                        </div>
                      </td>
                      {dayHeaders.map((dh) => {
                        const cell = viewModel.coverageMap.get(
                          demandKey(rule.brand_id, rule.process_id, dh.date)
                        );
                        return (
                          <td
                            key={dh.date}
                            className={`p-1 text-center ${
                              dh.holiday
                                ? 'bg-sky-50/40'
                                : dh.isSunday
                                  ? 'bg-slate-50/70'
                                  : ''
                            }`}
                          >
                            <CoverageCellButton
                              cell={cell}
                              onClick={() =>
                                onFindBackup({
                                  brandId: rule.brand_id,
                                  processId: rule.process_id,
                                  workDate: dh.date,
                                })
                              }
                            />
                          </td>
                        );
                      })}
                    </tr>
                  );
                })
              ))}

            {/* EMPLOYEE LENS */}
            {lens === 'EMPLOYEE' && renderEmployeeRows(filteredEmployees)}
          </tbody>
        </table>
      </div>
    </div>
  );
}

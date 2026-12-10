'use client';

import { useMemo, useState } from 'react';
import type {
  BrandProcessRule,
  EmployeeAllocation,
  EmployeeLeave,
  PublicHoliday,
} from '@/types/database';
import {
  ApiError,
  createAllocationApi,
  createBrandApi,
  createHolidayApi,
  createLeaveApi,
  createPodApi,
  createProcessApi,
  createRuleApi,
  updateAllocationApi,
  updateHolidayApi,
  updateLeaveApi,
  updateRuleApi,
  type MasterDataResponse,
} from '@/lib/api-client';
import { buildMasterLookup } from '@/lib/roster-view-helpers';

type ConfigSubTab =
  | 'LEAVES'
  | 'HOLIDAYS'
  | 'RULES'
  | 'ALLOCATIONS'
  | 'STRUCTURE';

interface ConfigPanelProps {
  master: MasterDataResponse;
  currentMonth: string;
  onRefreshData: () => Promise<void>;
}

export function ConfigPanel({
  master,
  currentMonth,
  onRefreshData,
}: ConfigPanelProps) {
  const [subTab, setSubTab] = useState<ConfigSubTab>('LEAVES');
  const [busy, setBusy] = useState<boolean>(false);
  const [feedback, setFeedback] = useState<{
    type: 'ok' | 'err';
    text: string;
  } | null>(null);

  const lookup = useMemo(() => buildMasterLookup(master), [master]);

  // --- Leaves Form State ---
  const [leaveEmpId, setLeaveEmpId] = useState<string>(
    lookup.activeEmployees[0]?.id ?? ''
  );
  const [leaveStart, setLeaveStart] = useState<string>(`${currentMonth}-15`);
  const [leaveEnd, setLeaveEnd] = useState<string>(`${currentMonth}-15`);
  const [leaveType, setLeaveType] =
    useState<EmployeeLeave['leave_type']>('PLANNED_LEAVE');
  const [leaveStatus, setLeaveStatus] =
    useState<EmployeeLeave['status']>('APPROVED');
  const [leaveReason, setLeaveReason] = useState<string>('');

  // --- Holidays Form State ---
  const [holidayDate, setHolidayDate] = useState<string>('');
  const [holidayName, setHolidayName] = useState<string>('');

  // --- Rules Form State ---
  const [ruleBrandFilter, setRuleBrandFilter] = useState<string>('ALL');
  const [newRuleBrandId, setNewRuleBrandId] = useState<string>(
    lookup.activeBrands[0]?.id ?? ''
  );
  const [newRuleProcessId, setNewRuleProcessId] = useState<string>(
    master.processes[0]?.id ?? ''
  );
  const [newRuleCalendar, setNewRuleCalendar] =
    useState<BrandProcessRule['operating_calendar']>('DAILY_EXCEPT_HOLIDAYS');
  const [newRuleMinStaff, setNewRuleMinStaff] = useState<number>(1);
  const [newRuleShift, setNewRuleShift] =
    useState<BrandProcessRule['required_shift']>('ANY');

  // --- Allocations Form State ---
  const [allocBrandFilter, setAllocBrandFilter] = useState<string>('ALL');
  const [newAllocEmpId, setNewAllocEmpId] = useState<string>(
    lookup.activeEmployees[0]?.id ?? ''
  );
  const [newAllocBrandId, setNewAllocBrandId] = useState<string>(
    lookup.activeBrands[0]?.id ?? ''
  );
  const [newAllocProcessId, setNewAllocProcessId] = useState<string>(
    master.processes[0]?.id ?? ''
  );
  const [newAllocType, setNewAllocType] =
    useState<EmployeeAllocation['allocation_type']>('BACKUP');
  const [newAllocPriority, setNewAllocPriority] = useState<number>(1);

  // --- Dynamic Structure (Pod / Brand / Process) State ---
  const [podCode, setPodCode] = useState<string>('');
  const [podName, setPodName] = useState<string>('');
  const [podVertical, setPodVertical] = useState<string>('');
  const [podLeadId, setPodLeadId] = useState<string>('');

  const [brandPodId, setBrandPodId] = useState<string>(
    master.pods[0]?.id ?? ''
  );
  const [brandCode, setBrandCode] = useState<string>('');
  const [brandName, setBrandName] = useState<string>('');
  const [brandCategory, setBrandCategory] = useState<string>('');

  const [processCode, setProcessCode] = useState<string>('');
  const [processName, setProcessName] = useState<string>('');
  const [processDesc, setProcessDesc] = useState<string>('');

  const runMutation = async (
    fn: () => Promise<string>
  ): Promise<void> => {
    setBusy(true);
    setFeedback(null);
    try {
      const successMsg = await fn();
      await onRefreshData();
      setFeedback({ type: 'ok', text: successMsg });
    } catch (err: unknown) {
      const msg =
        err instanceof ApiError || err instanceof Error
          ? err.message
          : 'Operation failed';
      setFeedback({ type: 'err', text: msg });
    } finally {
      setBusy(false);
    }
  };

  const sortedLeaves = useMemo(
    () =>
      [...master.leaves].sort((a, b) =>
        b.start_date.localeCompare(a.start_date)
      ),
    [master.leaves]
  );

  const sortedHolidays = useMemo(
    () =>
      [...master.holidays].sort((a, b) =>
        a.holiday_date.localeCompare(b.holiday_date)
      ),
    [master.holidays]
  );

  const filteredRules = useMemo(() => {
    return master.rules
      .filter(
        (r) => ruleBrandFilter === 'ALL' || r.brand_id === ruleBrandFilter
      )
      .sort((a, b) => {
        const bA = lookup.brandById.get(a.brand_id)?.brand_code ?? '';
        const bB = lookup.brandById.get(b.brand_id)?.brand_code ?? '';
        if (bA !== bB) return bA.localeCompare(bB);
        const pA = lookup.processById.get(a.process_id)?.code ?? '';
        const pB = lookup.processById.get(b.process_id)?.code ?? '';
        return pA.localeCompare(pB);
      });
  }, [master.rules, ruleBrandFilter, lookup.brandById, lookup.processById]);

  const filteredAllocations = useMemo(() => {
    return master.allocations
      .filter(
        (a) => allocBrandFilter === 'ALL' || a.brand_id === allocBrandFilter
      )
      .sort((a, b) => {
        const bA = lookup.brandById.get(a.brand_id)?.brand_code ?? '';
        const bB = lookup.brandById.get(b.brand_id)?.brand_code ?? '';
        if (bA !== bB) return bA.localeCompare(bB);
        if (a.allocation_type !== b.allocation_type) {
          return a.allocation_type.localeCompare(b.allocation_type);
        }
        const eA = lookup.employeeById.get(a.employee_id)?.emp_code ?? '';
        const eB = lookup.employeeById.get(b.employee_id)?.emp_code ?? '';
        return eA.localeCompare(eB);
      });
  }, [
    master.allocations,
    allocBrandFilter,
    lookup.brandById,
    lookup.employeeById,
  ]);

  return (
    <div className="space-y-4">
      {/* Sub-tab Navigation */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white px-4 py-3">
        <div className="flex flex-wrap items-center gap-1.5">
          {(
            [
              { id: 'LEAVES', label: `Leaves (${master.leaves.length})` },
              {
                id: 'HOLIDAYS',
                label: `Public Holidays (${master.holidays.length})`,
              },
              { id: 'RULES', label: `Brand SLAs (${master.rules.length})` },
              {
                id: 'ALLOCATIONS',
                label: `Allocations (${master.allocations.length})`,
              },
              {
                id: 'STRUCTURE',
                label: `Pods / Brands / Processes (${master.pods.length}/${lookup.activeBrands.length}/${master.processes.length})`,
              },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => {
                setSubTab(tab.id);
                setFeedback(null);
              }}
              className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                subTab === tab.id
                  ? 'bg-slate-900 text-white'
                  : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        <p className="text-[11px] text-slate-500">
          Changes automatically re-validate generated monthly rosters.
        </p>
      </div>

      {/* Feedback Banner */}
      {feedback && (
        <div
          className={`flex items-center justify-between rounded-xl border px-4 py-2.5 text-xs font-medium ${
            feedback.type === 'ok'
              ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
              : 'border-rose-200 bg-rose-50 text-rose-800'
          }`}
        >
          <span>{feedback.text}</span>
          <button
            type="button"
            onClick={() => setFeedback(null)}
            className="text-[11px] font-bold opacity-70 hover:opacity-100"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* ------------------------------------------------------------------ */}
      {/* TAB 1: LEAVES                                                      */}
      {/* ------------------------------------------------------------------ */}
      {subTab === 'LEAVES' && (
        <div className="space-y-4">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void runMutation(async () => {
                const res = await createLeaveApi({
                  employee_id: leaveEmpId,
                  start_date: leaveStart,
                  end_date: leaveEnd,
                  leave_type: leaveType,
                  status: leaveStatus,
                  reason: leaveReason.trim() === '' ? null : leaveReason.trim(),
                });
                setLeaveReason('');
                return res.revalidatedMonths.length > 0
                  ? `Leave saved and re-validated ${res.revalidatedMonths.join(', ')}.`
                  : 'Leave saved.';
              });
            }}
            className="grid grid-cols-1 gap-3 rounded-xl border border-slate-200 bg-white p-4 sm:grid-cols-6"
          >
            <div className="sm:col-span-2">
              <label className="block text-[11px] font-semibold text-slate-600">
                Employee
              </label>
              <select
                value={leaveEmpId}
                onChange={(e) => setLeaveEmpId(e.target.value)}
                className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-slate-800"
              >
                {lookup.activeEmployees.map((emp) => (
                  <option key={emp.id} value={emp.id}>
                    {emp.emp_code} — {emp.full_name}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-[11px] font-semibold text-slate-600">
                Start Date
              </label>
              <input
                type="date"
                required
                value={leaveStart}
                onChange={(e) => setLeaveStart(e.target.value)}
                className="mt-1 w-full rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs text-slate-800"
              />
            </div>

            <div>
              <label className="block text-[11px] font-semibold text-slate-600">
                End Date
              </label>
              <input
                type="date"
                required
                value={leaveEnd}
                onChange={(e) => setLeaveEnd(e.target.value)}
                className="mt-1 w-full rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs text-slate-800"
              />
            </div>

            <div>
              <label className="block text-[11px] font-semibold text-slate-600">
                Leave Type
              </label>
              <select
                value={leaveType}
                onChange={(e) =>
                  setLeaveType(e.target.value as EmployeeLeave['leave_type'])
                }
                className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-slate-800"
              >
                <option value="PLANNED_LEAVE">Planned Leave</option>
                <option value="EMERGENCY_LEAVE">Emergency Leave</option>
                <option value="COMP_OFF">Comp Off</option>
              </select>
            </div>

            <div>
              <label className="block text-[11px] font-semibold text-slate-600">
                Initial Status
              </label>
              <select
                value={leaveStatus}
                onChange={(e) =>
                  setLeaveStatus(e.target.value as EmployeeLeave['status'])
                }
                className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-slate-800"
              >
                <option value="APPROVED">Approved (Sync Now)</option>
                <option value="PENDING">Pending Approval</option>
              </select>
            </div>

            <div className="sm:col-span-5">
              <input
                type="text"
                value={leaveReason}
                onChange={(e) => setLeaveReason(e.target.value)}
                placeholder="Reason / note (optional)..."
                className="w-full rounded-lg border border-slate-200 px-3 py-1.5 text-xs text-slate-800 placeholder:text-slate-400"
              />
            </div>

            <div className="flex items-end justify-end">
              <button
                type="submit"
                disabled={busy}
                className="w-full rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-50"
              >
                Add Leave
              </button>
            </div>
          </form>

          <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
            <table className="w-full border-collapse text-left text-xs">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold text-slate-600">
                  <th className="px-4 py-2.5">Employee</th>
                  <th className="px-4 py-2.5">Dates</th>
                  <th className="px-4 py-2.5">Type</th>
                  <th className="px-4 py-2.5">Reason</th>
                  <th className="px-4 py-2.5">Status</th>
                  <th className="px-4 py-2.5 text-right">Actions</th>
                </tr>
              </thead>
              <tbody>
                {sortedLeaves.map((lv) => {
                  const emp = lookup.employeeById.get(lv.employee_id);
                  return (
                    <tr
                      key={lv.id}
                      className="border-b border-slate-100 hover:bg-slate-50/70"
                    >
                      <td className="px-4 py-2.5 font-semibold text-slate-900">
                        {emp?.full_name ?? lv.employee_id}{' '}
                        <span className="font-normal text-slate-500">
                          ({emp?.emp_code})
                        </span>
                      </td>
                      <td className="px-4 py-2.5 text-slate-700">
                        {lv.start_date === lv.end_date
                          ? lv.start_date
                          : `${lv.start_date} → ${lv.end_date}`}
                      </td>
                      <td className="px-4 py-2.5 text-slate-700">
                        {lv.leave_type.replace('_', ' ')}
                      </td>
                      <td className="px-4 py-2.5 text-slate-500">
                        {lv.reason ?? '—'}
                      </td>
                      <td className="px-4 py-2.5">
                        <span
                          className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                            lv.status === 'APPROVED'
                              ? 'bg-emerald-100 text-emerald-800'
                              : lv.status === 'PENDING'
                                ? 'bg-amber-100 text-amber-800'
                                : 'bg-slate-100 text-slate-600'
                          }`}
                        >
                          {lv.status}
                        </span>
                      </td>
                      <td className="space-x-1.5 px-4 py-2.5 text-right">
                        {lv.status === 'PENDING' && (
                          <>
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() =>
                                void runMutation(async () => {
                                  await updateLeaveApi(lv.id, {
                                    status: 'APPROVED',
                                  });
                                  return 'Leave approved and synced to roster.';
                                })
                              }
                              className="rounded border border-emerald-200 bg-emerald-50 px-2 py-1 text-[11px] font-semibold text-emerald-700 hover:bg-emerald-100 disabled:opacity-50"
                            >
                              Approve
                            </button>
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() =>
                                void runMutation(async () => {
                                  await updateLeaveApi(lv.id, {
                                    status: 'REJECTED',
                                  });
                                  return 'Leave rejected.';
                                })
                              }
                              className="rounded border border-slate-200 bg-white px-2 py-1 text-[11px] font-semibold text-slate-600 hover:bg-slate-50 disabled:opacity-50"
                            >
                              Reject
                            </button>
                          </>
                        )}
                        {lv.status === 'APPROVED' && (
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() =>
                              void runMutation(async () => {
                                await updateLeaveApi(lv.id, {
                                  status: 'CANCELLED',
                                });
                                return 'Leave cancelled and working days restored.';
                              })
                            }
                            className="rounded border border-rose-200 bg-rose-50 px-2 py-1 text-[11px] font-semibold text-rose-700 hover:bg-rose-100 disabled:opacity-50"
                          >
                            Cancel Leave
                          </button>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* ------------------------------------------------------------------ */}
      {/* TAB 2: PUBLIC HOLIDAYS                                             */}
      {/* ------------------------------------------------------------------ */}
      {subTab === 'HOLIDAYS' && (
        <div className="space-y-4">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void runMutation(async () => {
                const res = await createHolidayApi({
                  holiday_date: holidayDate,
                  name: holidayName,
                  is_active: true,
                });
                setHolidayDate('');
                setHolidayName('');
                return res.revalidatedMonths.length > 0
                  ? `Holiday added and re-validated ${res.revalidatedMonths.join(', ')}.`
                  : 'Holiday added for future scheduling.';
              });
            }}
            className="flex flex-wrap items-end gap-3 rounded-xl border border-slate-200 bg-white p-4"
          >
            <div>
              <label className="block text-[11px] font-semibold text-slate-600">
                Holiday Date
              </label>
              <input
                type="date"
                required
                value={holidayDate}
                onChange={(e) => setHolidayDate(e.target.value)}
                className="mt-1 rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs text-slate-800"
              />
            </div>

            <div className="min-w-[240px] flex-1">
              <label className="block text-[11px] font-semibold text-slate-600">
                Holiday Name
              </label>
              <input
                type="text"
                required
                value={holidayName}
                onChange={(e) => setHolidayName(e.target.value)}
                placeholder="e.g., Chhatrapati Shivaji Maharaj Jayanti"
                className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-1.5 text-xs text-slate-800 placeholder:text-slate-400"
              />
            </div>

            <button
              type="submit"
              disabled={busy}
              className="rounded-lg bg-slate-900 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-50"
            >
              Declare Holiday
            </button>
          </form>

          <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
            <table className="w-full border-collapse text-left text-xs">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold text-slate-600">
                  <th className="px-4 py-2.5">Date</th>
                  <th className="px-4 py-2.5">Holiday Name</th>
                  <th className="px-4 py-2.5">Status</th>
                  <th className="px-4 py-2.5 text-right">Action</th>
                </tr>
              </thead>
              <tbody>
                {sortedHolidays.map((h: PublicHoliday) => (
                  <tr
                    key={h.id}
                    className="border-b border-slate-100 hover:bg-slate-50/70"
                  >
                    <td className="px-4 py-2.5 font-semibold text-slate-900">
                      {h.holiday_date}
                    </td>
                    <td className="px-4 py-2.5 text-slate-800">{h.name}</td>
                    <td className="px-4 py-2.5">
                      <span
                        className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                          h.is_active
                            ? 'bg-emerald-100 text-emerald-800'
                            : 'bg-slate-100 text-slate-500'
                        }`}
                      >
                        {h.is_active ? 'Active' : 'Inactive'}
                      </span>
                    </td>
                    <td className="px-4 py-2.5 text-right">
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() =>
                          void runMutation(async () => {
                            await updateHolidayApi({
                              id: h.id,
                              is_active: !h.is_active,
                            });
                            return `Holiday ${!h.is_active ? 'activated' : 'deactivated'}.`;
                          })
                        }
                        className="rounded border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
                      >
                        {h.is_active ? 'Deactivate' : 'Activate'}
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* ------------------------------------------------------------------ */}
      {/* TAB 3: BRAND SLA RULES                                             */}
      {/* ------------------------------------------------------------------ */}
      {subTab === 'RULES' && (
        <div className="space-y-4">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void runMutation(async () => {
                await createRuleApi({
                  brand_id: newRuleBrandId,
                  process_id: newRuleProcessId,
                  operating_calendar: newRuleCalendar,
                  default_min_staff: newRuleMinStaff,
                  required_shift: newRuleShift,
                  is_active: true,
                });
                return 'New brand SLA rule added and rosters re-validated.';
              });
            }}
            className="grid grid-cols-1 gap-3 rounded-xl border border-slate-200 bg-white p-4 sm:grid-cols-6"
          >
            <div>
              <label className="block text-[11px] font-semibold text-slate-600">
                Brand
              </label>
              <select
                value={newRuleBrandId}
                onChange={(e) => setNewRuleBrandId(e.target.value)}
                className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-2 py-1.5 text-xs text-slate-800"
              >
                {lookup.activeBrands.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.brand_code} — {b.name}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-[11px] font-semibold text-slate-600">
                Process
              </label>
              <select
                value={newRuleProcessId}
                onChange={(e) => setNewRuleProcessId(e.target.value)}
                className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-2 py-1.5 text-xs text-slate-800"
              >
                {master.processes.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.code} — {p.name}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-[11px] font-semibold text-slate-600">
                Operating Calendar
              </label>
              <select
                value={newRuleCalendar}
                onChange={(e) =>
                  setNewRuleCalendar(
                    e.target.value as BrandProcessRule['operating_calendar']
                  )
                }
                className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-2 py-1.5 text-xs text-slate-800"
              >
                <option value="365_DAYS">365 Days</option>
                <option value="DAILY_EXCEPT_HOLIDAYS">Daily (No Holidays)</option>
                <option value="NO_SUNDAYS_OR_HOLIDAYS">Mon–Sat (No Holidays)</option>
              </select>
            </div>

            <div>
              <label className="block text-[11px] font-semibold text-slate-600">
                Min Staff
              </label>
              <input
                type="number"
                min={1}
                max={20}
                value={newRuleMinStaff}
                onChange={(e) => setNewRuleMinStaff(Number(e.target.value) || 1)}
                className="mt-1 w-full rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs text-slate-800"
              />
            </div>

            <div>
              <label className="block text-[11px] font-semibold text-slate-600">
                Shift
              </label>
              <select
                value={newRuleShift}
                onChange={(e) =>
                  setNewRuleShift(
                    e.target.value as BrandProcessRule['required_shift']
                  )
                }
                className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-2 py-1.5 text-xs text-slate-800"
              >
                <option value="ANY">ANY</option>
                <option value="DAY">DAY</option>
                <option value="EVENING">EVENING</option>
              </select>
            </div>

            <div className="flex items-end">
              <button
                type="submit"
                disabled={busy}
                className="w-full rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-50"
              >
                Add Rule
              </button>
            </div>
          </form>

          <div className="flex items-center justify-between">
            <select
              value={ruleBrandFilter}
              onChange={(e) => setRuleBrandFilter(e.target.value)}
              className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-800"
            >
              <option value="ALL">All Brands ({master.rules.length} rules)</option>
              {lookup.activeBrands.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.brand_code} — {b.name}
                </option>
              ))}
            </select>
          </div>

          <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
            <table className="w-full border-collapse text-left text-xs">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold text-slate-600">
                  <th className="px-4 py-2.5">Brand</th>
                  <th className="px-4 py-2.5">Process</th>
                  <th className="px-4 py-2.5">Calendar</th>
                  <th className="px-4 py-2.5">Min Staff</th>
                  <th className="px-4 py-2.5">Shift</th>
                  <th className="px-4 py-2.5">Overrides</th>
                  <th className="px-4 py-2.5 text-right">Status</th>
                </tr>
              </thead>
              <tbody>
                {filteredRules.map((rule) => {
                  const brand = lookup.brandById.get(rule.brand_id);
                  const proc = lookup.processById.get(rule.process_id);
                  const overrideEntries = Object.entries(
                    rule.day_of_week_overrides ?? {}
                  );
                  return (
                    <tr
                      key={rule.id}
                      className="border-b border-slate-100 hover:bg-slate-50/70"
                    >
                      <td className="px-4 py-2 font-semibold text-slate-900">
                        {brand?.brand_code} — {brand?.name}
                      </td>
                      <td className="px-4 py-2 font-semibold text-slate-700">
                        {proc?.code}
                      </td>
                      <td className="px-4 py-2">
                        <select
                          disabled={busy}
                          value={rule.operating_calendar}
                          onChange={(e) =>
                            void runMutation(async () => {
                              await updateRuleApi(rule.id, {
                                operating_calendar: e.target
                                  .value as BrandProcessRule['operating_calendar'],
                              });
                              return 'Rule calendar updated.';
                            })
                          }
                          className="rounded border border-slate-200 bg-white px-2 py-1 text-xs text-slate-800"
                        >
                          <option value="365_DAYS">365_DAYS</option>
                          <option value="DAILY_EXCEPT_HOLIDAYS">
                            DAILY_EXCEPT_HOLIDAYS
                          </option>
                          <option value="NO_SUNDAYS_OR_HOLIDAYS">
                            NO_SUNDAYS_OR_HOLIDAYS
                          </option>
                        </select>
                      </td>
                      <td className="px-4 py-2">
                        <div className="flex items-center gap-1">
                          <button
                            type="button"
                            disabled={busy || rule.default_min_staff <= 1}
                            onClick={() =>
                              void runMutation(async () => {
                                await updateRuleApi(rule.id, {
                                  default_min_staff: rule.default_min_staff - 1,
                                });
                                return 'Decreased minimum staff.';
                              })
                            }
                            className="rounded border border-slate-200 px-1.5 py-0.5 text-xs font-bold hover:bg-slate-100 disabled:opacity-40"
                          >
                            -
                          </button>
                          <span className="min-w-[20px] text-center font-bold">
                            {rule.default_min_staff}
                          </span>
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() =>
                              void runMutation(async () => {
                                await updateRuleApi(rule.id, {
                                  default_min_staff: rule.default_min_staff + 1,
                                });
                                return 'Increased minimum staff.';
                              })
                            }
                            className="rounded border border-slate-200 px-1.5 py-0.5 text-xs font-bold hover:bg-slate-100 disabled:opacity-40"
                          >
                            +
                          </button>
                        </div>
                      </td>
                      <td className="px-4 py-2">
                        <select
                          disabled={busy}
                          value={rule.required_shift}
                          onChange={(e) =>
                            void runMutation(async () => {
                              await updateRuleApi(rule.id, {
                                required_shift: e.target
                                  .value as BrandProcessRule['required_shift'],
                              });
                              return 'Required shift updated.';
                            })
                          }
                          className="rounded border border-slate-200 bg-white px-2 py-1 text-xs text-slate-800"
                        >
                          <option value="ANY">ANY</option>
                          <option value="DAY">DAY</option>
                          <option value="EVENING">EVENING</option>
                        </select>
                      </td>
                      <td className="px-4 py-2 text-slate-500">
                        {overrideEntries.length === 0
                          ? '—'
                          : overrideEntries
                              .map(([dow, count]) => `D${dow}:${count}`)
                              .join(', ')}
                      </td>
                      <td className="px-4 py-2 text-right">
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() =>
                            void runMutation(async () => {
                              await updateRuleApi(rule.id, {
                                is_active: !rule.is_active,
                              });
                              return `Rule ${!rule.is_active ? 'enabled' : 'paused'}.`;
                            })
                          }
                          className={`rounded-full px-2.5 py-0.5 text-[10px] font-bold ${
                            rule.is_active
                              ? 'bg-emerald-100 text-emerald-800'
                              : 'bg-slate-100 text-slate-500'
                          }`}
                        >
                          {rule.is_active ? 'Active' : 'Paused'}
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* ------------------------------------------------------------------ */}
      {/* TAB 4: EMPLOYEE ALLOCATIONS                                        */}
      {/* ------------------------------------------------------------------ */}
      {subTab === 'ALLOCATIONS' && (
        <div className="space-y-4">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void runMutation(async () => {
                await createAllocationApi({
                  employee_id: newAllocEmpId,
                  brand_id: newAllocBrandId,
                  process_id: newAllocProcessId,
                  allocation_type: newAllocType,
                  backup_priority:
                    newAllocType === 'PRIMARY' ? null : newAllocPriority,
                  is_active: true,
                });
                return 'Allocation added and rosters re-validated.';
              });
            }}
            className="grid grid-cols-1 gap-3 rounded-xl border border-slate-200 bg-white p-4 sm:grid-cols-6"
          >
            <div className="sm:col-span-2">
              <label className="block text-[11px] font-semibold text-slate-600">
                Employee
              </label>
              <select
                value={newAllocEmpId}
                onChange={(e) => setNewAllocEmpId(e.target.value)}
                className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-slate-800"
              >
                {lookup.activeEmployees.map((emp) => (
                  <option key={emp.id} value={emp.id}>
                    {emp.emp_code} — {emp.full_name}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-[11px] font-semibold text-slate-600">
                Brand
              </label>
              <select
                value={newAllocBrandId}
                onChange={(e) => setNewAllocBrandId(e.target.value)}
                className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-2 py-1.5 text-xs text-slate-800"
              >
                {lookup.activeBrands.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.brand_code} — {b.name}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-[11px] font-semibold text-slate-600">
                Process
              </label>
              <select
                value={newAllocProcessId}
                onChange={(e) => setNewAllocProcessId(e.target.value)}
                className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-2 py-1.5 text-xs text-slate-800"
              >
                {master.processes.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.code} — {p.name}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-[11px] font-semibold text-slate-600">
                Type &amp; Priority
              </label>
              <div className="mt-1 flex gap-1">
                <select
                  value={newAllocType}
                  onChange={(e) =>
                    setNewAllocType(
                      e.target.value as EmployeeAllocation['allocation_type']
                    )
                  }
                  className="w-full rounded-lg border border-slate-200 bg-white px-2 py-1.5 text-xs text-slate-800"
                >
                  <option value="PRIMARY">PRIMARY</option>
                  <option value="BACKUP">BACKUP</option>
                </select>
                {newAllocType === 'BACKUP' && (
                  <input
                    type="number"
                    min={1}
                    max={10}
                    value={newAllocPriority}
                    onChange={(e) =>
                      setNewAllocPriority(Number(e.target.value) || 1)
                    }
                    className="w-14 rounded-lg border border-slate-200 px-2 py-1.5 text-xs text-slate-800"
                  />
                )}
              </div>
            </div>

            <div className="flex items-end">
              <button
                type="submit"
                disabled={busy}
                className="w-full rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-50"
              >
                Assign
              </button>
            </div>
          </form>

          <div>
            <select
              value={allocBrandFilter}
              onChange={(e) => setAllocBrandFilter(e.target.value)}
              className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-800"
            >
              <option value="ALL">
                All Brands ({master.allocations.length} allocations)
              </option>
              {lookup.activeBrands.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.brand_code} — {b.name}
                </option>
              ))}
            </select>
          </div>

          <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
            <table className="w-full border-collapse text-left text-xs">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold text-slate-600">
                  <th className="px-4 py-2.5">Brand</th>
                  <th className="px-4 py-2.5">Process</th>
                  <th className="px-4 py-2.5">Employee</th>
                  <th className="px-4 py-2.5">Type</th>
                  <th className="px-4 py-2.5">Backup Priority</th>
                  <th className="px-4 py-2.5 text-right">Status</th>
                </tr>
              </thead>
              <tbody>
                {filteredAllocations.map((alloc) => {
                  const brand = lookup.brandById.get(alloc.brand_id);
                  const proc = lookup.processById.get(alloc.process_id);
                  const emp = lookup.employeeById.get(alloc.employee_id);
                  return (
                    <tr
                      key={alloc.id}
                      className="border-b border-slate-100 hover:bg-slate-50/70"
                    >
                      <td className="px-4 py-2 font-semibold text-slate-900">
                        {brand?.brand_code} — {brand?.name}
                      </td>
                      <td className="px-4 py-2 font-semibold text-slate-700">
                        {proc?.code}
                      </td>
                      <td className="px-4 py-2 text-slate-800">
                        {emp?.emp_code} — {emp?.full_name}
                      </td>
                      <td className="px-4 py-2">
                        <span
                          className={`rounded px-2 py-0.5 text-[10px] font-bold ${
                            alloc.allocation_type === 'PRIMARY'
                              ? 'bg-slate-900 text-white'
                              : 'bg-indigo-100 text-indigo-800'
                          }`}
                        >
                          {alloc.allocation_type}
                        </span>
                      </td>
                      <td className="px-4 py-2 text-slate-600">
                        {alloc.allocation_type === 'BACKUP'
                          ? `P${alloc.backup_priority ?? 1}`
                          : '—'}
                      </td>
                      <td className="px-4 py-2 text-right">
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() =>
                            void runMutation(async () => {
                              await updateAllocationApi({
                                id: alloc.id,
                                is_active: !alloc.is_active,
                              });
                              return `Allocation ${!alloc.is_active ? 'activated' : 'deactivated'}.`;
                            })
                          }
                          className={`rounded-full px-2.5 py-0.5 text-[10px] font-bold ${
                            alloc.is_active
                              ? 'bg-emerald-100 text-emerald-800'
                              : 'bg-slate-100 text-slate-500'
                          }`}
                        >
                          {alloc.is_active ? 'Active' : 'Inactive'}
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* ------------------------------------------------------------------ */}
      {/* TAB 5: PODS / BRANDS / PROCESSES                                   */}
      {/* ------------------------------------------------------------------ */}
      {subTab === 'STRUCTURE' && (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
          {/* Add Pod */}
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void runMutation(async () => {
                const res = await createPodApi({
                  code: podCode.trim().toUpperCase(),
                  name: podName.trim(),
                  vertical: podVertical.trim() === '' ? null : podVertical.trim(),
                  pod_lead_id: podLeadId === '' ? null : podLeadId,
                });
                setPodCode('');
                setPodName('');
                setPodVertical('');
                setPodLeadId('');
                return `Pod ${res.pod.code} created.`;
              });
            }}
            className="space-y-3 rounded-xl border border-slate-200 bg-white p-4"
          >
            <h3 className="text-xs font-bold uppercase tracking-wide text-slate-800">
              Add Pod ({master.pods.length})
            </h3>
            <div>
              <label className="block text-[11px] font-semibold text-slate-600">
                Pod Code
              </label>
              <input
                type="text"
                required
                value={podCode}
                onChange={(e) => setPodCode(e.target.value)}
                placeholder="e.g., POD-E"
                className="mt-1 w-full rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs text-slate-800"
              />
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-slate-600">
                Pod Name
              </label>
              <input
                type="text"
                required
                value={podName}
                onChange={(e) => setPodName(e.target.value)}
                placeholder="e.g., Expansion Pod"
                className="mt-1 w-full rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs text-slate-800"
              />
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-slate-600">
                Vertical (Optional)
              </label>
              <input
                type="text"
                value={podVertical}
                onChange={(e) => setPodVertical(e.target.value)}
                placeholder="e.g., D2C Wellness"
                className="mt-1 w-full rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs text-slate-800"
              />
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-slate-600">
                Pod Lead (Optional)
              </label>
              <select
                value={podLeadId}
                onChange={(e) => setPodLeadId(e.target.value)}
                className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-slate-800"
              >
                <option value="">Unassigned</option>
                {lookup.activeEmployees.map((emp) => (
                  <option key={emp.id} value={emp.id}>
                    {emp.emp_code} — {emp.full_name}
                  </option>
                ))}
              </select>
            </div>
            <button
              type="submit"
              disabled={busy}
              className="w-full rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-50"
            >
              Create Pod
            </button>
          </form>

          {/* Add Brand */}
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void runMutation(async () => {
                const targetPodId = brandPodId || master.pods[0]?.id || '';
                const res = await createBrandApi({
                  pod_id: targetPodId,
                  brand_code: brandCode.trim().toUpperCase(),
                  name: brandName.trim(),
                  category:
                    brandCategory.trim() === '' ? null : brandCategory.trim(),
                  is_active: true,
                });
                setBrandCode('');
                setBrandName('');
                setBrandCategory('');
                return `Brand ${res.brand.brand_code} created.`;
              });
            }}
            className="space-y-3 rounded-xl border border-slate-200 bg-white p-4"
          >
            <h3 className="text-xs font-bold uppercase tracking-wide text-slate-800">
              Add Brand ({lookup.activeBrands.length})
            </h3>
            <div>
              <label className="block text-[11px] font-semibold text-slate-600">
                Pod
              </label>
              <select
                value={brandPodId || master.pods[0]?.id || ''}
                onChange={(e) => setBrandPodId(e.target.value)}
                className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-slate-800"
              >
                {master.pods.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.code} — {p.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-slate-600">
                Brand Code
              </label>
              <input
                type="text"
                required
                value={brandCode}
                onChange={(e) => setBrandCode(e.target.value)}
                placeholder="e.g., BRD-21"
                className="mt-1 w-full rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs text-slate-800"
              />
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-slate-600">
                Brand Name
              </label>
              <input
                type="text"
                required
                value={brandName}
                onChange={(e) => setBrandName(e.target.value)}
                placeholder="e.g., Lumina Skin"
                className="mt-1 w-full rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs text-slate-800"
              />
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-slate-600">
                Category (Optional)
              </label>
              <input
                type="text"
                value={brandCategory}
                onChange={(e) => setBrandCategory(e.target.value)}
                placeholder="e.g., Skincare"
                className="mt-1 w-full rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs text-slate-800"
              />
            </div>
            <button
              type="submit"
              disabled={busy}
              className="w-full rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-50"
            >
              Create Brand
            </button>
          </form>

          {/* Add Process */}
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void runMutation(async () => {
                const res = await createProcessApi({
                  code: processCode.trim().toUpperCase(),
                  name: processName.trim(),
                  description:
                    processDesc.trim() === '' ? null : processDesc.trim(),
                  is_active: true,
                });
                setProcessCode('');
                setProcessName('');
                setProcessDesc('');
                return `Process ${res.process.code} created.`;
              });
            }}
            className="space-y-3 rounded-xl border border-slate-200 bg-white p-4"
          >
            <h3 className="text-xs font-bold uppercase tracking-wide text-slate-800">
              Add Process ({master.processes.length})
            </h3>
            <div>
              <label className="block text-[11px] font-semibold text-slate-600">
                Process Code
              </label>
              <input
                type="text"
                required
                value={processCode}
                onChange={(e) => setProcessCode(e.target.value)}
                placeholder="e.g., RET"
                className="mt-1 w-full rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs text-slate-800"
              />
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-slate-600">
                Process Name
              </label>
              <input
                type="text"
                required
                value={processName}
                onChange={(e) => setProcessName(e.target.value)}
                placeholder="e.g., Retention & Winback"
                className="mt-1 w-full rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs text-slate-800"
              />
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-slate-600">
                Description (Optional)
              </label>
              <input
                type="text"
                value={processDesc}
                onChange={(e) => setProcessDesc(e.target.value)}
                placeholder="e.g., Subscription churn & repeat orders"
                className="mt-1 w-full rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs text-slate-800"
              />
            </div>
            <button
              type="submit"
              disabled={busy}
              className="w-full rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-50"
            >
              Create Process
            </button>
          </form>
        </div>
      )}
    </div>
  );
}

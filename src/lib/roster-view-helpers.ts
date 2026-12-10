import type {
  Brand,
  BrandProcessRule,
  ConflictType,
  DemandCell,
  Employee,
  EmployeeAllocation,
  Pod,
  Process,
  PublicHoliday,
  RosterConflict,
  RosterEntry,
  RosterEntryStatus,
} from '@/types/database';
import type { MasterDataResponse } from '@/lib/api-client';
import {
  buildDemandMatrix,
  demandKey,
  getDayOfWeek,
  isShiftCompatible,
} from '@/lib/scheduler/demand';

export type RosterViewLens =
  | 'COMPANY'
  | 'POD'
  | 'BRAND'
  | 'PROCESS'
  | 'EMPLOYEE';

export const DAY_SHORT_NAMES = [
  'Sun',
  'Mon',
  'Tue',
  'Wed',
  'Thu',
  'Fri',
  'Sat',
] as const;

const MONTH_NAMES = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
] as const;

export interface StatusMeta {
  short: string;
  label: string;
  cellClass: string;
  badgeClass: string;
}

export const ENTRY_STATUS_META: Record<RosterEntryStatus, StatusMeta> = {
  WORKING: {
    short: 'W',
    label: 'Working',
    cellClass: 'bg-emerald-50 text-emerald-800 border-emerald-200',
    badgeClass: 'bg-emerald-100 text-emerald-800 border-emerald-200',
  },
  WEEKLY_OFF: {
    short: 'WO',
    label: 'Weekly Off',
    cellClass: 'bg-slate-100 text-slate-600 border-slate-200',
    badgeClass: 'bg-slate-100 text-slate-700 border-slate-300',
  },
  PUBLIC_HOLIDAY: {
    short: 'PH',
    label: 'Public Holiday',
    cellClass: 'bg-sky-50 text-sky-700 border-sky-200',
    badgeClass: 'bg-sky-100 text-sky-800 border-sky-200',
  },
  PLANNED_LEAVE: {
    short: 'PL',
    label: 'Planned Leave',
    cellClass: 'bg-amber-50 text-amber-800 border-amber-200',
    badgeClass: 'bg-amber-100 text-amber-800 border-amber-200',
  },
  COMP_OFF: {
    short: 'CO',
    label: 'Comp Off',
    cellClass: 'bg-violet-50 text-violet-800 border-violet-200',
    badgeClass: 'bg-violet-100 text-violet-800 border-violet-200',
  },
  EMERGENCY_LEAVE: {
    short: 'EL',
    label: 'Emergency Leave',
    cellClass: 'bg-rose-50 text-rose-800 border-rose-200',
    badgeClass: 'bg-rose-100 text-rose-800 border-rose-200',
  },
};

export const CONFLICT_TYPE_LABELS: Record<ConflictType, string> = {
  COVERAGE_GAP: 'Coverage Gap',
  UNDERSTAFFED: 'Understaffed',
  MULTI_BRAND_IMPACT: 'Multi-Brand Impact',
  INCOMPATIBLE_SHIFT: 'Incompatible Shift',
  SKILL_MISMATCH: 'Skill Mismatch',
  OVERLAPPING_RESPONSIBILITY: 'Overlapping Duty',
  PREFERENCE_OVERRIDDEN: 'Preference Shifted',
  WEEKLY_OFF_QUOTA_UNMET: 'Off Quota Unmet',
};

export function entryKey(employeeId: string, workDate: string): string {
  return `${employeeId}::${workDate}`;
}

export function ruleKey(brandId: string, processId: string): string {
  return `${brandId}::${processId}`;
}

function skillKey(employeeId: string, processId: string): string {
  return `${employeeId}::${processId}`;
}

/**
 * Formats '2027-01' -> 'January 2027' in UTC without timezone drift.
 */
export function formatMonthLabel(month: string): string {
  const [yStr, mStr] = month.split('-');
  const monthIndex = Number(mStr) - 1;
  const name = MONTH_NAMES[monthIndex] ?? mStr;
  return `${name} ${yStr}`;
}

/**
 * Shifts 'YYYY-MM' forward or backward by `deltaMonths`.
 */
export function shiftMonth(month: string, deltaMonths: number): string {
  const [y, m] = month.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1 + deltaMonths, 1));
  const nextY = dt.getUTCFullYear();
  const nextM = String(dt.getUTCMonth() + 1).padStart(2, '0');
  return `${nextY}-${nextM}`;
}

/**
 * Returns compact column header metadata for a 'YYYY-MM-DD' date string.
 */
export function formatDayHeader(dateStr: string): {
  dayNum: string;
  dow: number;
  dowShort: string;
  isSunday: boolean;
  isWeekend: boolean;
} {
  const dow = getDayOfWeek(dateStr);
  return {
    dayNum: dateStr.slice(8, 10),
    dow,
    dowShort: DAY_SHORT_NAMES[dow],
    isSunday: dow === 0,
    isWeekend: dow === 0 || dow === 6,
  };
}

export interface MasterLookup {
  podById: Map<string, Pod>;
  processById: Map<string, Process>;
  employeeById: Map<string, Employee>;
  brandById: Map<string, Brand>;
  skillSet: Set<string>;
  skillsByEmp: Map<string, string[]>;
  activeEmployees: Employee[];
  activeBrands: Brand[];
  employeesByPod: Map<string, Employee[]>;
  brandsByPod: Map<string, Brand[]>;
  primaryAllocsByEmp: Map<string, EmployeeAllocation[]>;
  primaryEmpsByRule: Map<string, string[]>;
  activeRulesByBrand: Map<string, BrandProcessRule[]>;
  activeRulesByProcess: Map<string, BrandProcessRule[]>;
}

export function buildMasterLookup(master: MasterDataResponse): MasterLookup {
  const podById = new Map(master.pods.map((p) => [p.id, p]));
  const processById = new Map(master.processes.map((p) => [p.id, p]));
  const employeeById = new Map(master.employees.map((e) => [e.id, e]));
  const brandById = new Map(master.brands.map((b) => [b.id, b]));

  const skillSet = new Set<string>();
  const skillsByEmp = new Map<string, string[]>();
  for (const s of master.skills) {
    skillSet.add(skillKey(s.employee_id, s.process_id));
    const list = skillsByEmp.get(s.employee_id) ?? [];
    list.push(s.process_id);
    skillsByEmp.set(s.employee_id, list);
  }

  const activeEmployees = master.employees
    .filter((e) => e.is_active)
    .sort((a, b) => a.emp_code.localeCompare(b.emp_code));
  const activeEmployeeIds = new Set(activeEmployees.map((e) => e.id));

  const activeBrands = master.brands
    .filter((b) => b.is_active)
    .sort((a, b) => a.brand_code.localeCompare(b.brand_code));
  const activeBrandIds = new Set(activeBrands.map((b) => b.id));

  const employeesByPod = new Map<string, Employee[]>();
  for (const emp of activeEmployees) {
    const list = employeesByPod.get(emp.pod_id) ?? [];
    list.push(emp);
    employeesByPod.set(emp.pod_id, list);
  }

  const brandsByPod = new Map<string, Brand[]>();
  for (const brand of activeBrands) {
    const list = brandsByPod.get(brand.pod_id) ?? [];
    list.push(brand);
    brandsByPod.set(brand.pod_id, list);
  }

  const activeRules = master.rules.filter(
    (r) => r.is_active && activeBrandIds.has(r.brand_id)
  );
  const activeRuleKeys = new Set(
    activeRules.map((r) => ruleKey(r.brand_id, r.process_id))
  );

  const activeRulesByBrand = new Map<string, BrandProcessRule[]>();
  const activeRulesByProcess = new Map<string, BrandProcessRule[]>();
  for (const r of activeRules) {
    const bList = activeRulesByBrand.get(r.brand_id) ?? [];
    bList.push(r);
    activeRulesByBrand.set(r.brand_id, bList);

    const pList = activeRulesByProcess.get(r.process_id) ?? [];
    pList.push(r);
    activeRulesByProcess.set(r.process_id, pList);
  }

  const primaryAllocsByEmp = new Map<string, EmployeeAllocation[]>();
  const primaryEmpsByRule = new Map<string, string[]>();
  for (const alloc of master.allocations) {
    if (!alloc.is_active || alloc.allocation_type !== 'PRIMARY') continue;
    if (!activeEmployeeIds.has(alloc.employee_id)) continue;
    const rKey = ruleKey(alloc.brand_id, alloc.process_id);
    if (!activeRuleKeys.has(rKey)) continue;

    const eList = primaryAllocsByEmp.get(alloc.employee_id) ?? [];
    eList.push(alloc);
    primaryAllocsByEmp.set(alloc.employee_id, eList);

    const rList = primaryEmpsByRule.get(rKey) ?? [];
    rList.push(alloc.employee_id);
    primaryEmpsByRule.set(rKey, rList);
  }

  return {
    podById,
    processById,
    employeeById,
    brandById,
    skillSet,
    skillsByEmp,
    activeEmployees,
    activeBrands,
    employeesByPod,
    brandsByPod,
    primaryAllocsByEmp,
    primaryEmpsByRule,
    activeRulesByBrand,
    activeRulesByProcess,
  };
}

export interface CoverageWorker {
  employeeId: string;
  empCode: string;
  fullName: string;
  isBackup: boolean;
  hasSkill: boolean;
  shiftOk: boolean;
}

export type CoverageStatus = 'CLOSED' | 'OK' | 'UNDERSTAFFED' | 'GAP';

export interface CoverageCell {
  brandId: string;
  processId: string;
  workDate: string;
  demand: DemandCell;
  eligibleStaff: number;
  status: CoverageStatus;
  workers: CoverageWorker[];
  conflicts: RosterConflict[];
}

export interface DailyRollup {
  workDate: string;
  workingEmployees: number;
  offEmployees: number;
  leaveEmployees: number;
  holidayEmployees: number;
  operationalSlots: number;
  coveredSlots: number;
  understaffedSlots: number;
  gapSlots: number;
  closedSlots: number;
  criticalConflicts: number;
}

export interface RosterViewModel {
  month: string;
  dates: string[];
  activeHolidayMap: Map<string, PublicHoliday>;
  activeRules: BrandProcessRule[];
  lookup: MasterLookup;
  entryMap: Map<string, RosterEntry>;
  coverageMap: Map<string, CoverageCell>;
  conflictsByDate: Map<string, RosterConflict[]>;
  conflictsByEmpDate: Map<string, RosterConflict[]>;
  dailyCompanyRollups: DailyRollup[];
  dailyPodRollups: Map<string, DailyRollup[]>;
  coverageTotals: {
    operational: number;
    ok: number;
    understaffed: number;
    gap: number;
    closed: number;
  };
}

/**
 * Builds the unified client-side view model consumed by all 5 dashboard lenses.
 */
export function buildRosterViewModel(
  month: string,
  master: MasterDataResponse,
  entries: RosterEntry[],
  conflicts: RosterConflict[]
): RosterViewModel {
  const lookup = buildMasterLookup(master);
  const { dates, activeHolidayMap, demandMap, activeRules } = buildDemandMatrix(
    month,
    master.brands,
    master.rules,
    master.holidays
  );

  // Index entries by (employee_id, work_date) and by work_date
  const entryMap = new Map<string, RosterEntry>();
  const entriesByDate = new Map<string, RosterEntry[]>();
  for (const entry of entries) {
    entryMap.set(entryKey(entry.employee_id, entry.work_date), entry);
    const list = entriesByDate.get(entry.work_date) ?? [];
    list.push(entry);
    entriesByDate.set(entry.work_date, list);
  }

  // Index conflicts by date, by (employee_id, date), and by (brand_id, process_id, date)
  const conflictsByDate = new Map<string, RosterConflict[]>();
  const conflictsByEmpDate = new Map<string, RosterConflict[]>();
  const conflictsByCell = new Map<string, RosterConflict[]>();

  for (const c of conflicts) {
    const dList = conflictsByDate.get(c.conflict_date) ?? [];
    dList.push(c);
    conflictsByDate.set(c.conflict_date, dList);

    if (c.employee_id) {
      const eKey = entryKey(c.employee_id, c.conflict_date);
      const eList = conflictsByEmpDate.get(eKey) ?? [];
      eList.push(c);
      conflictsByEmpDate.set(eKey, eList);
    }

    if (c.brand_id && c.process_id) {
      const cKey = demandKey(c.brand_id, c.process_id, c.conflict_date);
      const cList = conflictsByCell.get(cKey) ?? [];
      cList.push(c);
      conflictsByCell.set(cKey, cList);
    }
  }

  // Build Brand-Process Coverage Matrix matching validator.ts logic
  const coverageMap = new Map<string, CoverageCell>();
  const coverageTotals = {
    operational: 0,
    ok: 0,
    understaffed: 0,
    gap: 0,
    closed: 0,
  };

  for (const workDate of dates) {
    const dayEntries = entriesByDate.get(workDate) ?? [];
    const backupsByBrand = new Map<string, RosterEntry[]>();
    for (const entry of dayEntries) {
      if (entry.status === 'WORKING' && entry.backup_for_brand_id) {
        const list = backupsByBrand.get(entry.backup_for_brand_id) ?? [];
        list.push(entry);
        backupsByBrand.set(entry.backup_for_brand_id, list);
      }
    }

    for (const rule of activeRules) {
      const dKey = demandKey(rule.brand_id, rule.process_id, workDate);
      const demand = demandMap.get(dKey)!;
      const cellConflicts = conflictsByCell.get(dKey) ?? [];

      if (!demand.is_operational || demand.required_staff === 0) {
        coverageTotals.closed++;
        coverageMap.set(dKey, {
          brandId: rule.brand_id,
          processId: rule.process_id,
          workDate,
          demand,
          eligibleStaff: 0,
          status: 'CLOSED',
          workers: [],
          conflicts: cellConflicts,
        });
        continue;
      }

      coverageTotals.operational++;

      const workerMap = new Map<string, boolean>(); // employeeId -> isBackup
      const primaryEmpIds =
        lookup.primaryEmpsByRule.get(ruleKey(rule.brand_id, rule.process_id)) ?? [];

      for (const empId of primaryEmpIds) {
        if (entryMap.get(entryKey(empId, workDate))?.status === 'WORKING') {
          workerMap.set(empId, false);
        }
      }

      const brandBackups = backupsByBrand.get(rule.brand_id) ?? [];
      for (const bEntry of brandBackups) {
        if (
          bEntry.backup_for_process_id === null ||
          bEntry.backup_for_process_id === rule.process_id
        ) {
          if (!workerMap.has(bEntry.employee_id)) {
            workerMap.set(bEntry.employee_id, true);
          }
        }
      }

      const workers: CoverageWorker[] = [];
      let eligibleStaff = 0;

      for (const [empId, isBackup] of workerMap.entries()) {
        const emp = lookup.employeeById.get(empId);
        if (!emp) continue;
        const hasSkill = lookup.skillSet.has(skillKey(emp.id, rule.process_id));
        const shiftOk = isShiftCompatible(demand.required_shift, emp.shift_type);
        if (hasSkill && shiftOk) {
          eligibleStaff++;
        }
        workers.push({
          employeeId: emp.id,
          empCode: emp.emp_code,
          fullName: emp.full_name,
          isBackup,
          hasSkill,
          shiftOk,
        });
      }

      let status: CoverageStatus;
      if (eligibleStaff >= demand.required_staff) {
        status = 'OK';
        coverageTotals.ok++;
      } else if (eligibleStaff === 0) {
        status = 'GAP';
        coverageTotals.gap++;
      } else {
        status = 'UNDERSTAFFED';
        coverageTotals.understaffed++;
      }

      coverageMap.set(dKey, {
        brandId: rule.brand_id,
        processId: rule.process_id,
        workDate,
        demand,
        eligibleStaff,
        status,
        workers,
        conflicts: cellConflicts,
      });
    }
  }

  // Helper to compute daily rollups for either whole company or a single pod
  function computeDailyRollups(
    podId: string | null
  ): DailyRollup[] {
    const scopedEmployees = podId
      ? (lookup.employeesByPod.get(podId) ?? [])
      : lookup.activeEmployees;
    const scopedRules = podId
      ? activeRules.filter((r) => lookup.brandById.get(r.brand_id)?.pod_id === podId)
      : activeRules;
    const scopedBrandIds = podId
      ? new Set((lookup.brandsByPod.get(podId) ?? []).map((b) => b.id))
      : null;
    const scopedEmpIds = podId
      ? new Set(scopedEmployees.map((e) => e.id))
      : null;

    return dates.map((workDate) => {
      let workingEmployees = 0;
      let offEmployees = 0;
      let leaveEmployees = 0;
      let holidayEmployees = 0;

      for (const emp of scopedEmployees) {
        const status = entryMap.get(entryKey(emp.id, workDate))?.status;
        if (status === 'WORKING') workingEmployees++;
        else if (status === 'WEEKLY_OFF') offEmployees++;
        else if (status === 'PUBLIC_HOLIDAY') holidayEmployees++;
        else if (
          status === 'PLANNED_LEAVE' ||
          status === 'COMP_OFF' ||
          status === 'EMERGENCY_LEAVE'
        ) {
          leaveEmployees++;
        }
      }

      let operationalSlots = 0;
      let coveredSlots = 0;
      let understaffedSlots = 0;
      let gapSlots = 0;
      let closedSlots = 0;

      for (const rule of scopedRules) {
        const cell = coverageMap.get(
          demandKey(rule.brand_id, rule.process_id, workDate)
        );
        if (!cell) continue;
        if (cell.status === 'CLOSED') {
          closedSlots++;
        } else {
          operationalSlots++;
          if (cell.status === 'OK') coveredSlots++;
          else if (cell.status === 'UNDERSTAFFED') understaffedSlots++;
          else if (cell.status === 'GAP') gapSlots++;
        }
      }

      const dayConflicts = conflictsByDate.get(workDate) ?? [];
      const criticalConflicts = dayConflicts.filter((c) => {
        if (c.severity !== 'CRITICAL') return false;
        if (!podId) return true;
        if (c.brand_id && scopedBrandIds?.has(c.brand_id)) return true;
        if (c.employee_id && scopedEmpIds?.has(c.employee_id)) return true;
        return false;
      }).length;

      return {
        workDate,
        workingEmployees,
        offEmployees,
        leaveEmployees,
        holidayEmployees,
        operationalSlots,
        coveredSlots,
        understaffedSlots,
        gapSlots,
        closedSlots,
        criticalConflicts,
      };
    });
  }

  const dailyCompanyRollups = computeDailyRollups(null);
  const dailyPodRollups = new Map<string, DailyRollup[]>();
  for (const pod of master.pods) {
    dailyPodRollups.set(pod.id, computeDailyRollups(pod.id));
  }

  return {
    month,
    dates,
    activeHolidayMap,
    activeRules,
    lookup,
    entryMap,
    coverageMap,
    conflictsByDate,
    conflictsByEmpDate,
    dailyCompanyRollups,
    dailyPodRollups,
    coverageTotals,
  };
}

function escapeCsvCell(value: string | number | boolean | null | undefined): string {
  if (value === null || value === undefined) return '';
  let str = String(value);
  if (/^[=+\-@]/.test(str)) {
    str = `'${str}`;
  }
  if (/[",\r\n]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

/**
 * Downloads a spreadsheet-safe CSV of roster entries for the active month.
 * Returns the count of exported rows (0 if unavailable or in non-browser environments).
 */
export function exportRosterToCsv(
  viewModel: RosterViewModel,
  entries: RosterEntry[]
): number {
  if (typeof window === 'undefined' || typeof document === 'undefined') {
    return 0;
  }

  const headers = [
    'Month',
    'Work Date',
    'Employee Code',
    'Employee Name',
    'Role',
    'Shift Type',
    'Pod Code',
    'Pod Name',
    'Status',
    'Status Label',
    'Backup Brand Code',
    'Backup Process Code',
    'Manual Override',
    'Notes',
  ];

  const sorted = [...entries].sort((a, b) => {
    if (a.work_date !== b.work_date) {
      return a.work_date.localeCompare(b.work_date);
    }
    const codeA = viewModel.lookup.employeeById.get(a.employee_id)?.emp_code ?? '';
    const codeB = viewModel.lookup.employeeById.get(b.employee_id)?.emp_code ?? '';
    return codeA.localeCompare(codeB);
  });

  const lines: string[] = [headers.map(escapeCsvCell).join(',')];

  for (const entry of sorted) {
    const emp = viewModel.lookup.employeeById.get(entry.employee_id);
    const pod = emp ? viewModel.lookup.podById.get(emp.pod_id) : undefined;
    const backupBrand = entry.backup_for_brand_id
      ? viewModel.lookup.brandById.get(entry.backup_for_brand_id)
      : undefined;
    const backupProcess = entry.backup_for_process_id
      ? viewModel.lookup.processById.get(entry.backup_for_process_id)
      : undefined;
    const statusMeta = ENTRY_STATUS_META[entry.status];

    lines.push(
      [
        viewModel.month,
        entry.work_date,
        emp?.emp_code ?? entry.employee_id,
        emp?.full_name ?? '',
        emp?.role ?? '',
        emp?.shift_type ?? '',
        pod?.code ?? '',
        pod?.name ?? '',
        entry.status,
        statusMeta?.label ?? entry.status,
        backupBrand?.brand_code ?? '',
        backupProcess?.code ?? '',
        entry.is_manual_override ? 'YES' : 'NO',
        entry.notes ?? '',
      ]
        .map(escapeCsvCell)
        .join(',')
    );
  }

  const csvContent = `\uFEFF${lines.join('\r\n')}`;
  const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);

  const link = document.createElement('a');
  link.href = url;
  link.download = `smart-roster-${viewModel.month}.csv`;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);

  return sorted.length;
}

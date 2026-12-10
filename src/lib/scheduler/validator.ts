import type {
  DraftRosterConflict,
  DraftRosterEntry,
  EmployeeAllocation,
  SchedulerInput,
} from '@/types/database';
import {
  buildDemandMatrix,
  DAY_NAMES,
  demandKey,
  getDayOfWeek,
  groupDatesIntoWeeks,
  isShiftCompatible,
} from './demand';
import { MIN_DAYS_FOR_WEEKLY_OFF_QUOTA } from './generator';

function entryKey(employeeId: string, workDate: string): string {
  return `${employeeId}::${workDate}`;
}

function ruleKey(brandId: string, processId: string): string {
  return `${brandId}::${processId}`;
}

function skillKey(employeeId: string, processId: string): string {
  return `${employeeId}::${processId}`;
}

/**
 * Pass 5: Deterministically validates a monthly roster against all client demand,
 * shift, skill, overlap, multi-brand, and weekly-off rules.
 */
export function validateRoster(
  input: SchedulerInput,
  entries: DraftRosterEntry[]
): DraftRosterConflict[] {
  const {
    month,
    processes,
    employees,
    skills,
    brands,
    rules,
    allocations,
    holidays,
  } = input;

  const { dates, demandMap, activeRules } = buildDemandMatrix(
    month,
    brands,
    rules,
    holidays
  );

  const activeEmployees = employees.filter((e) => e.is_active);
  const empById = new Map(activeEmployees.map((e) => [e.id, e]));
  const brandById = new Map(brands.map((b) => [b.id, b]));
  const processById = new Map(processes.map((p) => [p.id, p]));
  const activeRuleKeys = new Set(
    activeRules.map((r) => ruleKey(r.brand_id, r.process_id))
  );

  // Fast lookup: employee skills
  const skillSet = new Set(skills.map((s) => skillKey(s.employee_id, s.process_id)));

  // Fast lookup: roster entries by (employee_id, work_date) and by work_date
  const entryMap = new Map<string, DraftRosterEntry>();
  const entriesByDate = new Map<string, DraftRosterEntry[]>();
  for (const entry of entries) {
    if (!empById.has(entry.employee_id)) continue;
    entryMap.set(entryKey(entry.employee_id, entry.work_date), entry);
    const list = entriesByDate.get(entry.work_date) ?? [];
    list.push(entry);
    entriesByDate.set(entry.work_date, list);
  }

  // Map primary allocations by rule and by employee
  const primaryEmpsByRule = new Map<string, string[]>();
  const primaryAllocsByEmp = new Map<string, EmployeeAllocation[]>();

  for (const alloc of allocations) {
    if (!alloc.is_active || alloc.allocation_type !== 'PRIMARY') continue;
    if (!empById.has(alloc.employee_id)) continue;
    const rKey = ruleKey(alloc.brand_id, alloc.process_id);
    if (!activeRuleKeys.has(rKey)) continue;

    const rList = primaryEmpsByRule.get(rKey) ?? [];
    rList.push(alloc.employee_id);
    primaryEmpsByRule.set(rKey, rList);

    const eList = primaryAllocsByEmp.get(alloc.employee_id) ?? [];
    eList.push(alloc);
    primaryAllocsByEmp.set(alloc.employee_id, eList);
  }

  const conflicts: DraftRosterConflict[] = [];

  // Track short-staffed (brand_id, process_id) keys per date for MULTI_BRAND_IMPACT
  const shortRuleKeysByDate = new Map<string, Set<string>>();

  // --------------------------------------------------------------------------
  // Check 1: Brand-Process Coverage, Shift Compatibility, and Skill Validation
  // --------------------------------------------------------------------------
  for (const workDate of dates) {
    const dayEntries = entriesByDate.get(workDate) ?? [];

    // Index working backup assignments for this date
    const backupsByBrand = new Map<string, DraftRosterEntry[]>();
    for (const entry of dayEntries) {
      if (entry.status === 'WORKING' && entry.backup_for_brand_id) {
        const list = backupsByBrand.get(entry.backup_for_brand_id) ?? [];
        list.push(entry);
        backupsByBrand.set(entry.backup_for_brand_id, list);
      }
    }

    for (const rule of activeRules) {
      const demand = demandMap.get(
        demandKey(rule.brand_id, rule.process_id, workDate)
      );
      if (!demand || !demand.is_operational || demand.required_staff === 0) {
        continue;
      }

      const brand = brandById.get(rule.brand_id);
      const proc = processById.get(rule.process_id);
      const brandName = brand?.name ?? rule.brand_id;
      const procCode = proc?.code ?? rule.process_id;

      // Collect candidate workers: primary owners + explicit backups for this brand/process
      const candidateEmpIds = new Set<string>();
      const primaryEmpIds =
        primaryEmpsByRule.get(ruleKey(rule.brand_id, rule.process_id)) ?? [];

      for (const empId of primaryEmpIds) {
        if (entryMap.get(entryKey(empId, workDate))?.status === 'WORKING') {
          candidateEmpIds.add(empId);
        }
      }

      const brandBackups = backupsByBrand.get(rule.brand_id) ?? [];
      for (const backupEntry of brandBackups) {
        if (
          backupEntry.backup_for_process_id === null ||
          backupEntry.backup_for_process_id === rule.process_id
        ) {
          candidateEmpIds.add(backupEntry.employee_id);
        }
      }

      // Validate each working candidate's shift and skill
      let eligibleCount = 0;
      for (const empId of candidateEmpIds) {
        const emp = empById.get(empId);
        if (!emp) continue;

        const hasSkill = skillSet.has(skillKey(emp.id, rule.process_id));
        const shiftOk = isShiftCompatible(demand.required_shift, emp.shift_type);

        if (!hasSkill) {
          conflicts.push({
            conflict_date: workDate,
            severity: 'CRITICAL',
            conflict_type: 'SKILL_MISMATCH',
            brand_id: rule.brand_id,
            process_id: rule.process_id,
            employee_id: emp.id,
            required_staff: demand.required_staff,
            actual_staff: null,
            message: `${emp.full_name} (${emp.emp_code}) is assigned to ${brandName} ${procCode} on ${workDate} without the required ${procCode} skill.`,
            suggested_action: `Reassign an employee certified in ${procCode} or add ${procCode} to ${emp.full_name}'s skill profile.`,
          });
        }

        if (!shiftOk) {
          conflicts.push({
            conflict_date: workDate,
            severity: 'CRITICAL',
            conflict_type: 'INCOMPATIBLE_SHIFT',
            brand_id: rule.brand_id,
            process_id: rule.process_id,
            employee_id: emp.id,
            required_staff: demand.required_staff,
            actual_staff: null,
            message: `${emp.full_name} (${emp.shift_type} shift) cannot cover ${brandName} ${procCode} on ${workDate}, which requires ${demand.required_shift} shift.`,
            suggested_action: `Assign a ${demand.required_shift} or FLEX shift employee to cover ${brandName} ${procCode}.`,
          });
        }

        if (hasSkill && shiftOk) {
          eligibleCount++;
        }
      }

      // Emit COVERAGE_GAP or UNDERSTAFFED if eligible staff < required_staff
      if (eligibleCount < demand.required_staff) {
        const shortSet = shortRuleKeysByDate.get(workDate) ?? new Set<string>();
        shortSet.add(ruleKey(rule.brand_id, rule.process_id));
        shortRuleKeysByDate.set(workDate, shortSet);

        const absentPrimaryNames = primaryEmpIds
          .filter((id) => entryMap.get(entryKey(id, workDate))?.status !== 'WORKING')
          .map((id) => {
            const e = empById.get(id);
            const st = entryMap.get(entryKey(id, workDate))?.status ?? 'ABSENT';
            return e ? `${e.full_name} (${st})` : id;
          });

        const absenceSuffix =
          absentPrimaryNames.length > 0
            ? ` Primary off/absent: ${absentPrimaryNames.join(', ')}.`
            : '';

        if (eligibleCount === 0) {
          conflicts.push({
            conflict_date: workDate,
            severity: 'CRITICAL',
            conflict_type: 'COVERAGE_GAP',
            brand_id: rule.brand_id,
            process_id: rule.process_id,
            employee_id: null,
            required_staff: demand.required_staff,
            actual_staff: 0,
            message: `${brandName} (${procCode}) has 0/${demand.required_staff} eligible staff on ${workDate}.${absenceSuffix}`,
            suggested_action: `Assign an available ${procCode} (${demand.required_shift}) backup from the ranked suggestions drawer.`,
          });
        } else {
          const shortfall = demand.required_staff - eligibleCount;
          conflicts.push({
            conflict_date: workDate,
            severity: 'CRITICAL',
            conflict_type: 'UNDERSTAFFED',
            brand_id: rule.brand_id,
            process_id: rule.process_id,
            employee_id: null,
            required_staff: demand.required_staff,
            actual_staff: eligibleCount,
            message: `${brandName} (${procCode}) is understaffed (${eligibleCount}/${demand.required_staff}) on ${workDate}.${absenceSuffix}`,
            suggested_action: `Assign ${shortfall} additional ${procCode} (${demand.required_shift}) backup(s) for ${brandName}.`,
          });
        }
      }
    }

    // ------------------------------------------------------------------------
    // Check 2: OVERLAPPING_RESPONSIBILITY (Backup worker also owns open primary brand)
    // ------------------------------------------------------------------------
    for (const entry of dayEntries) {
      if (entry.status !== 'WORKING' || !entry.backup_for_brand_id) continue;

      const emp = empById.get(entry.employee_id);
      if (!emp) continue;

      const primaryAllocs = primaryAllocsByEmp.get(emp.id) ?? [];
      const activePrimaryBrandNames = new Set<string>();

      for (const alloc of primaryAllocs) {
        const isSameSlot =
          alloc.brand_id === entry.backup_for_brand_id &&
          (entry.backup_for_process_id === null ||
            alloc.process_id === entry.backup_for_process_id);
        if (isSameSlot) continue;

        const demand = demandMap.get(
          demandKey(alloc.brand_id, alloc.process_id, workDate)
        );
        if (demand?.is_operational) {
          activePrimaryBrandNames.add(
            brandById.get(alloc.brand_id)?.name ?? alloc.brand_id
          );
        }
      }

      if (activePrimaryBrandNames.size > 0) {
        const backupBrandName =
          brandById.get(entry.backup_for_brand_id)?.name ??
          entry.backup_for_brand_id;
        const primaryList = Array.from(activePrimaryBrandNames).join(', ');

        conflicts.push({
          conflict_date: workDate,
          severity: 'CRITICAL',
          conflict_type: 'OVERLAPPING_RESPONSIBILITY',
          brand_id: entry.backup_for_brand_id,
          process_id: entry.backup_for_process_id,
          employee_id: emp.id,
          required_staff: null,
          actual_staff: null,
          message: `${emp.full_name} (${emp.emp_code}) is covering backup for ${backupBrandName} on ${workDate} while also handling active primary duties for ${primaryList}.`,
          suggested_action: `Reassign ${backupBrandName} backup to an available Floater or Pod Lead without conflicting primary duties.`,
        });
      }
    }

    // ------------------------------------------------------------------------
    // Check 3: MULTI_BRAND_IMPACT (1 absent employee creates gaps across 2+ brands)
    // ------------------------------------------------------------------------
    const shortToday = shortRuleKeysByDate.get(workDate);
    if (shortToday && shortToday.size > 0) {
      for (const emp of activeEmployees) {
        const entry = entryMap.get(entryKey(emp.id, workDate));
        if (!entry || entry.status === 'WORKING') continue;

        const primaryAllocs = primaryAllocsByEmp.get(emp.id) ?? [];
        const impactedBrandNames = new Set<string>();

        for (const alloc of primaryAllocs) {
          if (shortToday.has(ruleKey(alloc.brand_id, alloc.process_id))) {
            impactedBrandNames.add(
              brandById.get(alloc.brand_id)?.name ?? alloc.brand_id
            );
          }
        }

        if (impactedBrandNames.size >= 2) {
          const brandList = Array.from(impactedBrandNames).sort().join(', ');
          conflicts.push({
            conflict_date: workDate,
            severity: 'CRITICAL',
            conflict_type: 'MULTI_BRAND_IMPACT',
            brand_id: null,
            process_id: null,
            employee_id: emp.id,
            required_staff: impactedBrandNames.size,
            actual_staff: 0,
            message: `${emp.full_name} (${entry.status}) is absent on ${workDate}, causing simultaneous staffing gaps across ${impactedBrandNames.size} brands: ${brandList}.`,
            suggested_action: `Coordinate backup coverage across ${brandList} (check Pod Lead or Floater availability).`,
          });
        }
      }
    }
  }

  // --------------------------------------------------------------------------
  // Check 4: Weekly Warnings (PREFERENCE_OVERRIDDEN & WEEKLY_OFF_QUOTA_UNMET)
  // --------------------------------------------------------------------------
  const weeks = groupDatesIntoWeeks(dates);

  for (const week of weeks) {
    if (week.dates.length < MIN_DAYS_FOR_WEEKLY_OFF_QUOTA) continue;

    const weekEndDate = week.dates[week.dates.length - 1];

    for (const emp of activeEmployees) {
      if (emp.weekly_offs_per_week <= 0) continue;

      const weeklyOffDates = week.dates.filter(
        (d) => entryMap.get(entryKey(emp.id, d))?.status === 'WEEKLY_OFF'
      );

      // 4a. Weekly off quota unmet
      if (weeklyOffDates.length < emp.weekly_offs_per_week) {
        const missing = emp.weekly_offs_per_week - weeklyOffDates.length;
        conflicts.push({
          conflict_date: weekEndDate,
          severity: 'WARNING',
          conflict_type: 'WEEKLY_OFF_QUOTA_UNMET',
          brand_id: null,
          process_id: null,
          employee_id: emp.id,
          required_staff: emp.weekly_offs_per_week,
          actual_staff: weeklyOffDates.length,
          message: `${emp.full_name} (${emp.emp_code}) has ${weeklyOffDates.length}/${emp.weekly_offs_per_week} weekly off(s) in the week of ${week.weekStart}.`,
          suggested_action: `Assign ${missing} weekly off day(s) in the week of ${week.weekStart} or grant a comp-off.`,
        });
      }

      // 4b. Preferred weekly off overridden
      if (emp.preferred_weekly_off !== null && weeklyOffDates.length > 0) {
        const gotPreferred = weeklyOffDates.some(
          (d) => getDayOfWeek(d) === emp.preferred_weekly_off
        );

        if (!gotPreferred) {
          const actualDate = weeklyOffDates[0];
          const actualDayName = DAY_NAMES[getDayOfWeek(actualDate)];
          const prefDayName = DAY_NAMES[emp.preferred_weekly_off];

          conflicts.push({
            conflict_date: actualDate,
            severity: 'WARNING',
            conflict_type: 'PREFERENCE_OVERRIDDEN',
            brand_id: null,
            process_id: null,
            employee_id: emp.id,
            required_staff: null,
            actual_staff: null,
            message: `${emp.full_name}'s preferred ${prefDayName} weekly off was shifted to ${actualDayName} (${actualDate}) to protect brand coverage.`,
            suggested_action: `Acknowledge if acceptable, or swap to ${prefDayName} after arranging backup coverage.`,
          });
        }
      }
    }
  }

  // Deterministic sort: CRITICAL first, then date ascending, then conflict_type
  conflicts.sort((a, b) => {
    if (a.severity !== b.severity) {
      return a.severity === 'CRITICAL' ? -1 : 1;
    }
    if (a.conflict_date !== b.conflict_date) {
      return a.conflict_date.localeCompare(b.conflict_date);
    }
    return a.conflict_type.localeCompare(b.conflict_type);
  });

  return conflicts;
}

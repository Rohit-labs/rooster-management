import type {
  DraftRosterEntry,
  Employee,
  EmployeeAllocation,
  SchedulerInput,
} from '@/types/database';
import {
  buildDemandMatrix,
  demandKey,
  getDayOfWeek,
  groupDatesIntoWeeks,
} from './demand';

/**
 * Minimum number of days in a Mon-Sun week slice inside the target month
 * required to enforce the full `weekly_offs_per_week` quota.
 */
export const MIN_DAYS_FOR_WEEKLY_OFF_QUOTA = 4;

function entryKey(employeeId: string, workDate: string): string {
  return `${employeeId}::${workDate}`;
}

function ruleKey(brandId: string, processId: string): string {
  return `${brandId}::${processId}`;
}

function circularDayDistance(dowA: number, dowB: number): number {
  const diff = Math.abs(dowA - dowB);
  return Math.min(diff, 7 - diff);
}

/**
 * Generates a deterministic monthly roster (Passes 2-4) from a database snapshot.
 */
export function generateRoster(input: SchedulerInput): DraftRosterEntry[] {
  const {
    month,
    employees,
    brands,
    rules,
    allocations,
    holidays,
    leaves,
    existingManualOverrides = [],
  } = input;

  // Pass 1: Demand Matrix
  const { dates, activeHolidayMap, demandMap, activeRules } = buildDemandMatrix(
    month,
    brands,
    rules,
    holidays
  );

  const activeRuleKeys = new Set(
    activeRules.map((r) => ruleKey(r.brand_id, r.process_id))
  );
  const brandById = new Map(brands.map((b) => [b.id, b]));
  const activeEmployees = employees
    .filter((e) => e.is_active)
    .sort((a, b) => a.emp_code.localeCompare(b.emp_code));
  const activeEmployeeIds = new Set(activeEmployees.map((e) => e.id));
  const dateSet = new Set(dates);

  // Map each employee -> active PRIMARY allocations targeting active rules
  const primaryAllocsByEmp = new Map<string, EmployeeAllocation[]>();
  // Map each (brand_id, process_id) -> list of PRIMARY employee IDs
  const primaryEmpsByRule = new Map<string, string[]>();

  for (const alloc of allocations) {
    if (!alloc.is_active || alloc.allocation_type !== 'PRIMARY') continue;
    if (!activeEmployeeIds.has(alloc.employee_id)) continue;
    const rKey = ruleKey(alloc.brand_id, alloc.process_id);
    if (!activeRuleKeys.has(rKey)) continue;

    const empList = primaryAllocsByEmp.get(alloc.employee_id) ?? [];
    empList.push(alloc);
    primaryAllocsByEmp.set(alloc.employee_id, empList);

    const ruleEmps = primaryEmpsByRule.get(rKey) ?? [];
    ruleEmps.push(alloc.employee_id);
    primaryEmpsByRule.set(rKey, ruleEmps);
  }

  // Map each pod -> active rules in that pod (used for Pod Lead/Floater holiday check)
  const activeRulesByPod = new Map<string, typeof activeRules>();
  for (const rule of activeRules) {
    const brand = brandById.get(rule.brand_id);
    if (!brand) continue;
    const list = activeRulesByPod.get(brand.pod_id) ?? [];
    list.push(rule);
    activeRulesByPod.set(brand.pod_id, list);
  }

  // Initialize every active employee x date cell as WORKING
  const grid = new Map<string, DraftRosterEntry>();
  for (const emp of activeEmployees) {
    for (const workDate of dates) {
      grid.set(entryKey(emp.id, workDate), {
        employee_id: emp.id,
        work_date: workDate,
        status: 'WORKING',
        is_manual_override: false,
        backup_for_brand_id: null,
        backup_for_process_id: null,
        notes: null,
      });
    }
  }

  const lockedKeys = new Set<string>();

  // Pass 2a: Re-apply preserved manual overrides (if any)
  for (const override of existingManualOverrides) {
    if (!override.is_manual_override) continue;
    if (!activeEmployeeIds.has(override.employee_id)) continue;
    if (!dateSet.has(override.work_date)) continue;

    const key = entryKey(override.employee_id, override.work_date);
    grid.set(key, { ...override });
    lockedKeys.add(key);
  }

  // Pass 2b: Lock APPROVED leaves (PLANNED_LEAVE, COMP_OFF, EMERGENCY_LEAVE)
  const approvedLeaves = leaves
    .filter((l) => l.status === 'APPROVED' && activeEmployeeIds.has(l.employee_id))
    .sort((a, b) => a.start_date.localeCompare(b.start_date));

  for (const leave of approvedLeaves) {
    for (const workDate of dates) {
      if (workDate < leave.start_date || workDate > leave.end_date) continue;
      const key = entryKey(leave.employee_id, workDate);
      if (lockedKeys.has(key)) continue;

      const cell = grid.get(key)!;
      cell.status = leave.leave_type;
      cell.notes = leave.reason;
      lockedKeys.add(key);
    }
  }

  // Pass 3: Apply PUBLIC_HOLIDAY when all of an employee's primary responsibilities are closed
  for (const workDate of dates) {
    const holiday = activeHolidayMap.get(workDate);
    if (!holiday) continue;

    for (const emp of activeEmployees) {
      const key = entryKey(emp.id, workDate);
      if (lockedKeys.has(key)) continue;

      const primaryAllocs = primaryAllocsByEmp.get(emp.id) ?? [];
      let hasOperationalDuty = false;

      if (primaryAllocs.length > 0) {
        hasOperationalDuty = primaryAllocs.some((alloc) => {
          const demand = demandMap.get(
            demandKey(alloc.brand_id, alloc.process_id, workDate)
          );
          return demand?.is_operational === true;
        });
      } else {
        // Pod Leads & Floaters stay available if their pod has any open 365-day brand
        const podRules = activeRulesByPod.get(emp.pod_id) ?? [];
        hasOperationalDuty = podRules.some((rule) => {
          const demand = demandMap.get(
            demandKey(rule.brand_id, rule.process_id, workDate)
          );
          return demand?.is_operational === true;
        });
      }

      if (!hasOperationalDuty) {
        const cell = grid.get(key)!;
        cell.status = 'PUBLIC_HOLIDAY';
        cell.notes = holiday.name;
        lockedKeys.add(key);
      }
    }
  }

  // Pass 4: Assign Weekly Offs week-by-week (Specialists first, then Floaters, then Pod Leads)
  const rolePriority: Record<Employee['role'], number> = {
    SPECIALIST: 0,
    FLOATER: 1,
    POD_LEAD: 2,
  };
  const orderedEmployees = [...activeEmployees].sort((a, b) => {
    if (rolePriority[a.role] !== rolePriority[b.role]) {
      return rolePriority[a.role] - rolePriority[b.role];
    }
    return a.emp_code.localeCompare(b.emp_code);
  });

  const empById = new Map(activeEmployees.map((e) => [e.id, e]));
  const weeks = groupDatesIntoWeeks(dates);

  for (const week of weeks) {
    for (const emp of orderedEmployees) {
      if (emp.weekly_offs_per_week <= 0) continue;

      const primaryAllocs = primaryAllocsByEmp.get(emp.id) ?? [];

      // Determine target weekly offs for this week slice
      let targetOffs = 0;
      if (week.dates.length >= MIN_DAYS_FOR_WEEKLY_OFF_QUOTA) {
        targetOffs = emp.weekly_offs_per_week;
      } else {
        // Partial boundary week (< 4 days): assign 1 off only if employee's preferred day
        // falls on a non-holiday inside this slice, OR all primary brands are closed on Sunday.
        const prefDayInSlice =
          emp.preferred_weekly_off !== null
            ? week.dates.find(
                (d) =>
                  getDayOfWeek(d) === emp.preferred_weekly_off &&
                  !activeHolidayMap.has(d)
              )
            : undefined;

        const closedSundayInSlice =
          primaryAllocs.length > 0
            ? week.dates.find(
                (d) =>
                  getDayOfWeek(d) === 0 &&
                  primaryAllocs.every(
                    (alloc) =>
                      demandMap.get(
                        demandKey(alloc.brand_id, alloc.process_id, d)
                      )?.is_operational === false
                  )
              )
            : undefined;

        if (prefDayInSlice || closedSundayInSlice) {
          targetOffs = 1;
        }
      }

      if (targetOffs <= 0) continue;

      const alreadyAssignedOffs = week.dates.filter(
        (d) => grid.get(entryKey(emp.id, d))?.status === 'WEEKLY_OFF'
      ).length;
      const neededOffs = targetOffs - alreadyAssignedOffs;
      if (neededOffs <= 0) continue;

      // Collect teammates' preferred days on shared brand-processes so we avoid stealing them
      const teammatePreferredDows = new Set<number>();
      for (const alloc of primaryAllocs) {
        const peers = primaryEmpsByRule.get(ruleKey(alloc.brand_id, alloc.process_id)) ?? [];
        for (const peerId of peers) {
          if (peerId === emp.id) continue;
          const peer = empById.get(peerId);
          if (peer && peer.preferred_weekly_off !== null) {
            teammatePreferredDows.add(peer.preferred_weekly_off);
          }
        }
      }

      for (let slot = 0; slot < neededOffs; slot++) {
        const candidateDates = week.dates.filter((d) => {
          const key = entryKey(emp.id, d);
          return !lockedKeys.has(key) && grid.get(key)?.status === 'WORKING';
        });

        if (candidateDates.length === 0) break;

        let bestDate = candidateDates[0];
        let bestCost = Number.POSITIVE_INFINITY;

        for (const workDate of candidateDates) {
          const dow = getDayOfWeek(workDate);
          let cost = 0;

          // 1. Coverage impact across all of this employee's primary brand-processes
          for (const alloc of primaryAllocs) {
            const demand = demandMap.get(
              demandKey(alloc.brand_id, alloc.process_id, workDate)
            );
            if (!demand || !demand.is_operational || demand.required_staff === 0) {
              continue;
            }

            const peers =
              primaryEmpsByRule.get(ruleKey(alloc.brand_id, alloc.process_id)) ?? [];
            let workingWithoutEmp = 0;
            for (const peerId of peers) {
              if (peerId === emp.id) continue;
              if (grid.get(entryKey(peerId, workDate))?.status === 'WORKING') {
                workingWithoutEmp++;
              }
            }

            if (workingWithoutEmp === 0) {
              // Total blackout (0 staff on an operational process)
              cost += 10_000;
            } else if (workingWithoutEmp < demand.required_staff) {
              // Understaffed (still at least 1 person working, e.g., 1/2)
              cost += 1_000 * (demand.required_staff - workingWithoutEmp);
            }
          }

          // 2. For Floaters & Pod Leads, gently stagger offs within the same pod
          if (emp.role === 'FLOATER' || emp.role === 'POD_LEAD') {
            const supportOffSameDay = activeEmployees.filter(
              (other) =>
                other.id !== emp.id &&
                other.pod_id === emp.pod_id &&
                (other.role === 'FLOATER' || other.role === 'POD_LEAD') &&
                grid.get(entryKey(other.id, workDate))?.status === 'WEEKLY_OFF'
            ).length;
            cost += supportOffSameDay * 20;
          }

          // 3. Avoid stealing a teammate's preferred weekly off day if another safe day exists
          if (
            emp.preferred_weekly_off !== dow &&
            teammatePreferredDows.has(dow)
          ) {
            cost += 50;
          }

          // 4. Avoid putting a weekly off on a public holiday when non-holiday days exist
          if (activeHolidayMap.has(workDate)) {
            cost += 40;
          }

          // 5. Soft employee preference (closest day wins if preferred day is unsafe)
          if (emp.preferred_weekly_off !== null && dow !== emp.preferred_weekly_off) {
            cost += 10 + circularDayDistance(dow, emp.preferred_weekly_off);
          }

          if (cost < bestCost) {
            bestCost = cost;
            bestDate = workDate;
          }
        }

        const chosenCell = grid.get(entryKey(emp.id, bestDate))!;
        chosenCell.status = 'WEEKLY_OFF';
      }
    }
  }

  // Return entries in deterministic employee -> date order
  const result: DraftRosterEntry[] = [];
  for (const emp of activeEmployees) {
    for (const workDate of dates) {
      result.push(grid.get(entryKey(emp.id, workDate))!);
    }
  }
  return result;
}

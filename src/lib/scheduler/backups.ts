import type {
  BackupCandidate,
  DraftRosterEntry,
  EmployeeAllocation,
  SchedulerInput,
} from '@/types/database';
import {
  buildDemandMatrix,
  demandKey,
  isShiftCompatible,
} from './demand';

export interface SuggestBackupsQuery {
  brandId: string;
  /** Optional: omit to find candidates qualified to cover ALL open processes of the brand on workDate */
  processId?: string | null;
  workDate: string;
  /** Default false: excludes workers who already have an operational primary brand on workDate */
  includeOverlapping?: boolean;
}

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
 * Ranks eligible WORKING employees who can cover a brand (or specific brand + process)
 * on a given date without introducing skill, shift, or overlapping-duty conflicts.
 */
export function suggestBackups(
  input: SchedulerInput,
  entries: DraftRosterEntry[],
  query: SuggestBackupsQuery
): BackupCandidate[] {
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

  const {
    brandId,
    processId = null,
    workDate,
    includeOverlapping = false,
  } = query;

  const targetBrand = brands.find((b) => b.id === brandId && b.is_active);
  if (!targetBrand) return [];

  const { demandMap, activeRules } = buildDemandMatrix(
    month,
    brands,
    rules,
    holidays
  );

  // Identify target operational rules on workDate
  const targetRules = activeRules.filter((r) => {
    if (r.brand_id !== brandId) return false;
    if (processId && r.process_id !== processId) return false;
    const demand = demandMap.get(demandKey(r.brand_id, r.process_id, workDate));
    return demand?.is_operational === true;
  });

  if (targetRules.length === 0) return [];

  const processById = new Map(processes.map((p) => [p.id, p]));
  const skillSet = new Set(skills.map((s) => skillKey(s.employee_id, s.process_id)));
  const activeRuleKeys = new Set(
    activeRules.map((r) => ruleKey(r.brand_id, r.process_id))
  );

  // Index entries on workDate + count existing monthly backup shifts per employee
  const entryMap = new Map<string, DraftRosterEntry>();
  const monthlyBackupCount = new Map<string, number>();
  for (const entry of entries) {
    entryMap.set(entryKey(entry.employee_id, entry.work_date), entry);
    if (entry.status === 'WORKING' && entry.backup_for_brand_id !== null) {
      monthlyBackupCount.set(
        entry.employee_id,
        (monthlyBackupCount.get(entry.employee_id) ?? 0) + 1
      );
    }
  }

  // Index PRIMARY and BACKUP allocations
  const primaryAllocsByEmp = new Map<string, EmployeeAllocation[]>();
  const designatedBackupsByEmp = new Map<string, EmployeeAllocation[]>();

  for (const alloc of allocations) {
    if (!alloc.is_active) continue;
    if (!activeRuleKeys.has(ruleKey(alloc.brand_id, alloc.process_id))) continue;

    if (alloc.allocation_type === 'PRIMARY') {
      const list = primaryAllocsByEmp.get(alloc.employee_id) ?? [];
      list.push(alloc);
      primaryAllocsByEmp.set(alloc.employee_id, list);
    } else if (alloc.allocation_type === 'BACKUP' && alloc.brand_id === brandId) {
      const list = designatedBackupsByEmp.get(alloc.employee_id) ?? [];
      list.push(alloc);
      designatedBackupsByEmp.set(alloc.employee_id, list);
    }
  }

  const candidates: BackupCandidate[] = [];

  for (const emp of employees) {
    if (!emp.is_active) continue;

    // Must be WORKING on workDate and not already assigned as a backup that day
    const dayEntry = entryMap.get(entryKey(emp.id, workDate));
    if (!dayEntry || dayEntry.status !== 'WORKING') continue;
    if (dayEntry.backup_for_brand_id !== null) continue;

    // Exclude employees who are already PRIMARY owners of all target rules
    const empPrimaryAllocs = primaryAllocsByEmp.get(emp.id) ?? [];
    const alreadyPrimaryForAllTargets = targetRules.every((r) =>
      empPrimaryAllocs.some(
        (a) => a.brand_id === r.brand_id && a.process_id === r.process_id
      )
    );
    if (alreadyPrimaryForAllTargets) continue;

    // Hard filter: must have required skill + compatible shift for every target rule
    const passesSkillsAndShifts = targetRules.every((r) => {
      const hasSkill = skillSet.has(skillKey(emp.id, r.process_id));
      const shiftOk = isShiftCompatible(r.required_shift, emp.shift_type);
      return hasSkill && shiftOk;
    });
    if (!passesSkillsAndShifts) continue;

    // Count other operational primary brands on workDate
    const activeOtherPrimaryBrands = new Set<string>();
    for (const alloc of empPrimaryAllocs) {
      const isTarget =
        alloc.brand_id === brandId &&
        (processId === null || alloc.process_id === processId);
      if (isTarget) continue;

      const demand = demandMap.get(
        demandKey(alloc.brand_id, alloc.process_id, workDate)
      );
      if (demand?.is_operational) {
        activeOtherPrimaryBrands.add(alloc.brand_id);
      }
    }

    if (!includeOverlapping && activeOtherPrimaryBrands.size > 0) {
      continue;
    }

    // Check Tier-1 designated backup match
    const empDesignated = designatedBackupsByEmp.get(emp.id) ?? [];
    const matchingDesignated = targetRules
      .map((r) => empDesignated.find((a) => a.process_id === r.process_id))
      .filter((a): a is EmployeeAllocation => Boolean(a));
    const isDesignatedForAll =
      matchingDesignated.length === targetRules.length;

    const isSamePod = emp.pod_id === targetBrand.pod_id;
    const reasons: string[] = [];
    let tier: 1 | 2 | 3;
    let score = 0;

    if (isDesignatedForAll) {
      tier = 1;
      const bestPriority = Math.min(
        ...matchingDesignated.map((a) => a.backup_priority ?? 1)
      );
      score = 100 - (bestPriority - 1) * 5;
      reasons.push(`Designated Tier-1 backup (priority ${bestPriority})`);
    } else if (isSamePod) {
      tier = 2;
      score = 70;
      reasons.push('Same pod as target brand');
    } else {
      tier = 3;
      score = 40;
      reasons.push('Cross-pod support');
    }

    // Role preference: Floaters > Pod Leads > free Specialists
    if (emp.role === 'FLOATER') {
      score += 10;
      reasons.push('Dedicated Floater');
    } else if (emp.role === 'POD_LEAD') {
      score += 5;
      reasons.push('Pod Lead');
    }

    // Shift & skill clarity
    const requiredProcCodes = targetRules
      .map((r) => processById.get(r.process_id)?.code ?? r.process_id)
      .join(', ');
    reasons.push(`Certified in ${requiredProcCodes} (${emp.shift_type} shift)`);

    // Penalize overlapping primary duties if includeOverlapping was enabled
    if (activeOtherPrimaryBrands.size > 0) {
      score -= activeOtherPrimaryBrands.size * 30;
      reasons.push(
        `Warning: also covers ${activeOtherPrimaryBrands.size} active primary brand(s)`
      );
    }

    // Gentle fairness penalty based on monthly backup load
    const priorBackups = monthlyBackupCount.get(emp.id) ?? 0;
    if (priorBackups > 0) {
      score -= priorBackups * 2;
      reasons.push(`${priorBackups} backup shift(s) already assigned this month`);
    }

    candidates.push({
      employee_id: emp.id,
      emp_code: emp.emp_code,
      full_name: emp.full_name,
      role: emp.role,
      shift_type: emp.shift_type,
      pod_id: emp.pod_id,
      tier,
      score,
      reasons,
      already_assigned_primary_brands: activeOtherPrimaryBrands.size,
    });
  }

  // Deterministic sort: tier asc -> score desc -> emp_code asc
  candidates.sort((a, b) => {
    if (a.tier !== b.tier) return a.tier - b.tier;
    if (a.score !== b.score) return b.score - a.score;
    return a.emp_code.localeCompare(b.emp_code);
  });

  return candidates;
}

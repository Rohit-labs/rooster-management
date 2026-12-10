import type {
  Brand,
  BrandProcessRule,
  DemandCell,
  PublicHoliday,
  RequiredShift,
  ShiftType,
} from '@/types/database';

export const DAY_NAMES = [
  'Sunday',
  'Monday',
  'Tuesday',
  'Wednesday',
  'Thursday',
  'Friday',
  'Saturday',
] as const;

/**
 * Returns every 'YYYY-MM-DD' date string inside a 'YYYY-MM' month in UTC.
 */
export function getMonthDates(month: string): string[] {
  const match = /^(\d{4})-(0[1-9]|1[0-2])$/.exec(month);
  if (!match) {
    throw new Error(`Invalid month format "${month}". Expected YYYY-MM.`);
  }

  const year = Number(match[1]);
  const monthIndex = Number(match[2]) - 1;
  const daysInMonth = new Date(Date.UTC(year, monthIndex + 1, 0)).getUTCDate();

  const dates: string[] = [];
  for (let day = 1; day <= daysInMonth; day++) {
    const dd = String(day).padStart(2, '0');
    dates.push(`${month}-${dd}`);
  }
  return dates;
}

/**
 * Returns 0 (Sunday) .. 6 (Saturday) for a 'YYYY-MM-DD' string without timezone drift.
 */
export function getDayOfWeek(dateStr: string): number {
  const [y, m, d] = dateStr.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d)).getUTCDay();
}

/**
 * Groups month dates into Monday-to-Sunday calendar weeks.
 */
export function groupDatesIntoWeeks(
  dates: string[]
): Array<{ weekStart: string; dates: string[] }> {
  const map = new Map<string, string[]>();

  for (const dateStr of dates) {
    const [y, m, d] = dateStr.split('-').map(Number);
    const utcDate = new Date(Date.UTC(y, m - 1, d));
    const dow = utcDate.getUTCDay();
    const diffToMonday = dow === 0 ? 6 : dow - 1;
    utcDate.setUTCDate(utcDate.getUTCDate() - diffToMonday);

    const wy = utcDate.getUTCFullYear();
    const wm = String(utcDate.getUTCMonth() + 1).padStart(2, '0');
    const wd = String(utcDate.getUTCDate()).padStart(2, '0');
    const weekStart = `${wy}-${wm}-${wd}`;

    const bucket = map.get(weekStart) ?? [];
    bucket.push(dateStr);
    map.set(weekStart, bucket);
  }

  return Array.from(map.entries()).map(([weekStart, weekDates]) => ({
    weekStart,
    dates: weekDates,
  }));
}

/**
 * Single source of truth for shift compatibility across validator & backup ranking.
 */
export function isShiftCompatible(
  requiredShift: RequiredShift,
  employeeShift: ShiftType
): boolean {
  if (requiredShift === 'ANY') return true;
  if (employeeShift === 'FLEX') return true;
  return requiredShift === employeeShift;
}

/**
 * Computes demand for one (brand, process) rule on one specific date.
 * Precedence:
 *   1. Operating calendar + public holidays (closed => required_staff = 0)
 *   2. day_of_week_overrides[dayOfWeek] (replaces default, never adds)
 *   3. default_min_staff
 */
export function evaluateRuleDemand(
  rule: BrandProcessRule,
  workDate: string,
  activeHolidayDates: Set<string>
): DemandCell {
  const dow = getDayOfWeek(workDate);
  const isSunday = dow === 0;
  const isHoliday = activeHolidayDates.has(workDate);

  let closedReason: 'SUNDAY' | 'PUBLIC_HOLIDAY' | null = null;

  if (rule.operating_calendar === 'DAILY_EXCEPT_HOLIDAYS' && isHoliday) {
    closedReason = 'PUBLIC_HOLIDAY';
  } else if (rule.operating_calendar === 'NO_SUNDAYS_OR_HOLIDAYS') {
    if (isHoliday) {
      closedReason = 'PUBLIC_HOLIDAY';
    } else if (isSunday) {
      closedReason = 'SUNDAY';
    }
  }

  if (closedReason !== null) {
    return {
      brand_id: rule.brand_id,
      process_id: rule.process_id,
      work_date: workDate,
      is_operational: false,
      required_staff: 0,
      required_shift: rule.required_shift,
      closed_reason: closedReason,
    };
  }

  const overrideVal = rule.day_of_week_overrides?.[String(dow)];
  const requiredStaff =
    typeof overrideVal === 'number' && overrideVal >= 1
      ? overrideVal
      : rule.default_min_staff;

  return {
    brand_id: rule.brand_id,
    process_id: rule.process_id,
    work_date: workDate,
    is_operational: true,
    required_staff: requiredStaff,
    required_shift: rule.required_shift,
    closed_reason: null,
  };
}

/**
 * Composite key helper for O(1) demand lookups across generator & validator.
 */
export function demandKey(
  brandId: string,
  processId: string,
  workDate: string
): string {
  return `${brandId}::${processId}::${workDate}`;
}

/**
 * Builds the full Pass 1 Demand Matrix for all active brands and active rules in a month.
 */
export function buildDemandMatrix(
  month: string,
  brands: Brand[],
  rules: BrandProcessRule[],
  holidays: PublicHoliday[]
): {
  dates: string[];
  activeHolidayMap: Map<string, PublicHoliday>;
  demandMap: Map<string, DemandCell>;
  activeRules: BrandProcessRule[];
} {
  const dates = getMonthDates(month);
  const activeBrandIds = new Set(
    brands.filter((b) => b.is_active).map((b) => b.id)
  );
  const activeRules = rules.filter(
    (r) => r.is_active && activeBrandIds.has(r.brand_id)
  );

  const activeHolidayMap = new Map<string, PublicHoliday>();
  for (const h of holidays) {
    if (h.is_active) {
      activeHolidayMap.set(h.holiday_date, h);
    }
  }
  const activeHolidayDates = new Set(activeHolidayMap.keys());

  const demandMap = new Map<string, DemandCell>();
  for (const rule of activeRules) {
    for (const workDate of dates) {
      const cell = evaluateRuleDemand(rule, workDate, activeHolidayDates);
      demandMap.set(demandKey(rule.brand_id, rule.process_id, workDate), cell);
    }
  }

  return { dates, activeHolidayMap, demandMap, activeRules };
}

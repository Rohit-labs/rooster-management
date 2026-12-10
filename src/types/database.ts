export type EmployeeRole = 'POD_LEAD' | 'SPECIALIST' | 'FLOATER';
export type ShiftType = 'DAY' | 'EVENING' | 'FLEX';
export type RequiredShift = 'DAY' | 'EVENING' | 'ANY';

export type OperatingCalendar =
  | '365_DAYS'
  | 'DAILY_EXCEPT_HOLIDAYS'
  | 'NO_SUNDAYS_OR_HOLIDAYS';

export type AllocationType = 'PRIMARY' | 'BACKUP';

export type LeaveType = 'PLANNED_LEAVE' | 'COMP_OFF' | 'EMERGENCY_LEAVE';
export type LeaveStatus = 'PENDING' | 'APPROVED' | 'REJECTED' | 'CANCELLED';

export type RosterStatus = 'DRAFT' | 'PUBLISHED';

export type RosterEntryStatus =
  | 'WORKING'
  | 'WEEKLY_OFF'
  | 'PUBLIC_HOLIDAY'
  | 'PLANNED_LEAVE'
  | 'COMP_OFF'
  | 'EMERGENCY_LEAVE';

export type ConflictSeverity = 'CRITICAL' | 'WARNING';

export type ConflictType =
  | 'COVERAGE_GAP'
  | 'UNDERSTAFFED'
  | 'MULTI_BRAND_IMPACT'
  | 'INCOMPATIBLE_SHIFT'
  | 'OVERLAPPING_RESPONSIBILITY'
  | 'SKILL_MISMATCH'
  | 'PREFERENCE_OVERRIDDEN'
  | 'WEEKLY_OFF_QUOTA_UNMET';

export interface Pod {
  id: string;
  code: string;
  name: string;
  vertical: string | null;
  pod_lead_id: string | null;
  created_at: string;
}

export interface Process {
  id: string;
  code: string;
  name: string;
  description: string | null;
  is_active: boolean;
  created_at: string;
}

export interface Employee {
  id: string;
  emp_code: string;
  full_name: string;
  email: string;
  pod_id: string;
  role: EmployeeRole;
  shift_type: ShiftType;
  preferred_weekly_off: number | null;
  weekly_offs_per_week: number;
  comp_off_balance: number;
  is_active: boolean;
  created_at: string;
}

export interface EmployeeSkill {
  employee_id: string;
  process_id: string;
  created_at: string;
}

export interface Brand {
  id: string;
  brand_code: string;
  name: string;
  pod_id: string;
  category: string | null;
  is_active: boolean;
  created_at: string;
}

export interface BrandProcessRule {
  id: string;
  brand_id: string;
  process_id: string;
  operating_calendar: OperatingCalendar;
  default_min_staff: number;
  day_of_week_overrides: Record<string, number>;
  required_shift: RequiredShift;
  is_active: boolean;
  created_at: string;
}

export interface EmployeeAllocation {
  id: string;
  employee_id: string;
  brand_id: string;
  process_id: string;
  allocation_type: AllocationType;
  backup_priority: number | null;
  is_active: boolean;
  created_at: string;
}

export interface PublicHoliday {
  id: string;
  holiday_date: string;
  name: string;
  is_active: boolean;
  created_at: string;
}

export interface EmployeeLeave {
  id: string;
  employee_id: string;
  start_date: string;
  end_date: string;
  leave_type: LeaveType;
  status: LeaveStatus;
  reason: string | null;
  created_at: string;
  updated_at: string;
}

export interface Roster {
  id: string;
  month: string;
  status: RosterStatus;
  generated_at: string;
  last_validated_at: string;
  published_at: string | null;
  notes: string | null;
  created_at: string;
  updated_at: string;
}

export interface RosterEntry {
  id: string;
  roster_id: string;
  employee_id: string;
  work_date: string;
  status: RosterEntryStatus;
  is_manual_override: boolean;
  backup_for_brand_id: string | null;
  backup_for_process_id: string | null;
  notes: string | null;
  created_at: string;
  updated_at: string;
}

export interface RosterConflict {
  id: string;
  roster_id: string;
  conflict_date: string;
  severity: ConflictSeverity;
  conflict_type: ConflictType;
  brand_id: string | null;
  process_id: string | null;
  employee_id: string | null;
  required_staff: number | null;
  actual_staff: number | null;
  message: string;
  suggested_action: string | null;
  is_acknowledged: boolean;
  created_at: string;
}

export type DraftRosterEntry = Omit<
  RosterEntry,
  'id' | 'roster_id' | 'created_at' | 'updated_at'
>;

export type DraftRosterConflict = Omit<
  RosterConflict,
  'id' | 'roster_id' | 'is_acknowledged' | 'created_at'
>;

export interface SchedulerInput {
  month: string;
  pods: Pod[];
  processes: Process[];
  employees: Employee[];
  skills: EmployeeSkill[];
  brands: Brand[];
  rules: BrandProcessRule[];
  allocations: EmployeeAllocation[];
  holidays: PublicHoliday[];
  leaves: EmployeeLeave[];
  existingManualOverrides?: DraftRosterEntry[];
}

export interface DemandCell {
  brand_id: string;
  process_id: string;
  work_date: string;
  is_operational: boolean;
  required_staff: number;
  required_shift: RequiredShift;
  closed_reason: 'SUNDAY' | 'PUBLIC_HOLIDAY' | null;
}

export interface BackupCandidate {
  employee_id: string;
  emp_code: string;
  full_name: string;
  role: EmployeeRole;
  shift_type: ShiftType;
  pod_id: string;
  tier: 1 | 2 | 3;
  score: number;
  reasons: string[];
  already_assigned_primary_brands: number;
}

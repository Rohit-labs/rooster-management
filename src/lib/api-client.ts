import type {
  BackupCandidate,
  Brand,
  BrandProcessRule,
  ConflictType,
  Employee,
  EmployeeAllocation,
  EmployeeLeave,
  EmployeeSkill,
  Pod,
  Process,
  PublicHoliday,
  Roster,
  RosterConflict,
  RosterEntry,
  RosterEntryStatus,
} from '@/types/database';

export interface ConflictSummary {
  total: number;
  critical: number;
  warning: number;
  unacknowledgedWarnings: number;
  byType: Partial<Record<ConflictType, number>>;
}

export interface RosterBundle {
  roster: Roster;
  entries: RosterEntry[];
  conflicts: RosterConflict[];
  summary: ConflictSummary;
}

export interface MasterDataResponse {
  pods: Pod[];
  processes: Process[];
  employees: Employee[];
  skills: EmployeeSkill[];
  brands: Brand[];
  rules: BrandProcessRule[];
  allocations: EmployeeAllocation[];
  holidays: PublicHoliday[];
  leaves: EmployeeLeave[];
}

export interface RosterGetResponse {
  exists: boolean;
  month: string;
  roster: Roster | null;
  entries: RosterEntry[];
  conflicts: RosterConflict[];
  summary: ConflictSummary | null;
}

export interface RosterMutationResponse extends RosterBundle {
  exists: true;
  month: string;
}

export interface UpdateEntryResponse extends RosterBundle {
  entry: RosterEntry;
  month: string;
}

export interface BackupSuggestResponse {
  month: string;
  brandId: string;
  processId: string | null;
  workDate: string;
  includeOverlapping: boolean;
  count: number;
  candidates: BackupCandidate[];
}

export interface UpdateConflictResponse {
  conflict: RosterConflict;
  summary: ConflictSummary;
}

export interface ConflictExplainResponse {
  source: 'groq' | 'fallback';
  model: string | null;
  explanation: string;
  recommendedAction: string;
  note?: string;
}

export interface RevalidatedResponse {
  revalidatedMonths: string[];
  revalidatedRosters: Record<string, RosterBundle>;
}

export class ApiError extends Error {
  readonly status: number;
  readonly payload: unknown;

  constructor(message: string, status: number, payload?: unknown) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.payload = payload;
  }
}

async function requestJson<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, {
    ...init,
    headers: {
      'Content-Type': 'application/json',
      ...(init?.headers ?? {}),
    },
    cache: 'no-store',
  });

  let data: unknown = null;
  const text = await res.text();
  if (text.trim().length > 0) {
    try {
      data = JSON.parse(text);
    } catch {
      data = { error: text };
    }
  }

  if (!res.ok) {
    const errMessage =
      typeof data === 'object' &&
      data !== null &&
      'error' in data &&
      typeof (data as { error: unknown }).error === 'string'
        ? (data as { error: string }).error
        : `Request failed with status ${res.status}`;
    throw new ApiError(errMessage, res.status, data);
  }

  return data as T;
}

// ---------------------------------------------------------------------------
// Master Data & Rosters
// ---------------------------------------------------------------------------

export function fetchMasterData(): Promise<MasterDataResponse> {
  return requestJson<MasterDataResponse>('/api/master-data');
}

export function createPodApi(payload: {
  code: string;
  name: string;
  vertical?: string | null;
  pod_lead_id?: string | null;
}): Promise<{ pod: Pod }> {
  return requestJson<{ pod: Pod }>('/api/master-data', {
    method: 'POST',
    body: JSON.stringify({ entity: 'pod', ...payload }),
  });
}

export function createBrandApi(payload: {
  pod_id: string;
  brand_code: string;
  name: string;
  category?: string | null;
  is_active?: boolean;
}): Promise<{ brand: Brand }> {
  return requestJson<{ brand: Brand }>('/api/master-data', {
    method: 'POST',
    body: JSON.stringify({ entity: 'brand', ...payload }),
  });
}

export function createProcessApi(payload: {
  code: string;
  name: string;
  description?: string | null;
  is_active?: boolean;
}): Promise<{ process: Process }> {
  return requestJson<{ process: Process }>('/api/master-data', {
    method: 'POST',
    body: JSON.stringify({ entity: 'process', ...payload }),
  });
}

export function fetchRosterByMonth(month: string): Promise<RosterGetResponse> {
  return requestJson<RosterGetResponse>(
    `/api/rosters/${encodeURIComponent(month)}`
  );
}

export function generateRosterApi(payload: {
  month: string;
  preserveManualOverrides?: boolean;
  notes?: string | null;
}): Promise<RosterMutationResponse> {
  return requestJson<RosterMutationResponse>('/api/rosters/generate', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export function publishRosterApi(
  month: string,
  payload: { status?: Roster['status']; force?: boolean } = {}
): Promise<RosterMutationResponse> {
  return requestJson<RosterMutationResponse>(
    `/api/rosters/${encodeURIComponent(month)}/publish`,
    {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }
  );
}

// ---------------------------------------------------------------------------
// Roster Entries, Backups & Conflicts
// ---------------------------------------------------------------------------

export function updateRosterEntryApi(
  entryId: string,
  patch: {
    status?: RosterEntryStatus;
    backup_for_brand_id?: string | null;
    backup_for_process_id?: string | null;
    notes?: string | null;
    is_manual_override?: boolean;
  }
): Promise<UpdateEntryResponse> {
  return requestJson<UpdateEntryResponse>(
    `/api/entries/${encodeURIComponent(entryId)}`,
    {
      method: 'PATCH',
      body: JSON.stringify(patch),
    }
  );
}

export function suggestBackupsApi(params: {
  brandId: string;
  workDate: string;
  processId?: string | null;
  includeOverlapping?: boolean;
}): Promise<BackupSuggestResponse> {
  const qs = new URLSearchParams({
    brandId: params.brandId,
    workDate: params.workDate,
  });
  if (params.processId) {
    qs.set('processId', params.processId);
  }
  if (params.includeOverlapping) {
    qs.set('includeOverlapping', 'true');
  }
  return requestJson<BackupSuggestResponse>(
    `/api/backups/suggest?${qs.toString()}`
  );
}

export function acknowledgeConflictApi(
  conflictId: string,
  isAcknowledged: boolean
): Promise<UpdateConflictResponse> {
  return requestJson<UpdateConflictResponse>(
    `/api/conflicts/${encodeURIComponent(conflictId)}`,
    {
      method: 'PATCH',
      body: JSON.stringify({ is_acknowledged: isAcknowledged }),
    }
  );
}

export function explainConflictApi(payload: {
  conflict: {
    id?: string;
    conflict_type: string;
    severity: 'CRITICAL' | 'WARNING';
    conflict_date: string;
    message: string;
    suggested_action?: string | null;
  };
  context?: {
    month?: string;
    brandName?: string | null;
    processCode?: string | null;
    employeeName?: string | null;
    topCandidates?: Array<{
      emp_code: string;
      full_name: string;
      tier: number;
      score: number;
      reasons: string[];
    }>;
  };
}): Promise<ConflictExplainResponse> {
  return requestJson<ConflictExplainResponse>('/api/conflicts/explain', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

// ---------------------------------------------------------------------------
// Leaves
// ---------------------------------------------------------------------------

export function createLeaveApi(payload: {
  employee_id: string;
  start_date: string;
  end_date: string;
  leave_type: EmployeeLeave['leave_type'];
  status?: EmployeeLeave['status'];
  reason?: string | null;
}): Promise<{ leave: EmployeeLeave } & RevalidatedResponse> {
  return requestJson<{ leave: EmployeeLeave } & RevalidatedResponse>(
    '/api/leaves',
    {
      method: 'POST',
      body: JSON.stringify(payload),
    }
  );
}

export function updateLeaveApi(
  leaveId: string,
  patch: {
    start_date?: string;
    end_date?: string;
    leave_type?: EmployeeLeave['leave_type'];
    status?: EmployeeLeave['status'];
    reason?: string | null;
  }
): Promise<{ leave: EmployeeLeave } & RevalidatedResponse> {
  return requestJson<{ leave: EmployeeLeave } & RevalidatedResponse>(
    `/api/leaves/${encodeURIComponent(leaveId)}`,
    {
      method: 'PATCH',
      body: JSON.stringify(patch),
    }
  );
}

// ---------------------------------------------------------------------------
// Public Holidays
// ---------------------------------------------------------------------------

export function createHolidayApi(payload: {
  holiday_date: string;
  name: string;
  is_active?: boolean;
}): Promise<{ holiday: PublicHoliday } & RevalidatedResponse> {
  return requestJson<{ holiday: PublicHoliday } & RevalidatedResponse>(
    '/api/holidays',
    {
      method: 'POST',
      body: JSON.stringify(payload),
    }
  );
}

export function updateHolidayApi(payload: {
  id: string;
  holiday_date?: string;
  name?: string;
  is_active?: boolean;
}): Promise<{ holiday: PublicHoliday } & RevalidatedResponse> {
  return requestJson<{ holiday: PublicHoliday } & RevalidatedResponse>(
    '/api/holidays',
    {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }
  );
}

// ---------------------------------------------------------------------------
// Brand Process Rules
// ---------------------------------------------------------------------------

export function createRuleApi(payload: {
  brand_id: string;
  process_id: string;
  operating_calendar: BrandProcessRule['operating_calendar'];
  default_min_staff: number;
  day_of_week_overrides?: Record<string, number>;
  required_shift?: BrandProcessRule['required_shift'];
  is_active?: boolean;
}): Promise<{ rule: BrandProcessRule } & RevalidatedResponse> {
  return requestJson<{ rule: BrandProcessRule } & RevalidatedResponse>(
    '/api/rules',
    {
      method: 'POST',
      body: JSON.stringify(payload),
    }
  );
}

export function updateRuleApi(
  ruleId: string,
  patch: {
    operating_calendar?: BrandProcessRule['operating_calendar'];
    default_min_staff?: number;
    day_of_week_overrides?: Record<string, number>;
    required_shift?: BrandProcessRule['required_shift'];
    is_active?: boolean;
  }
): Promise<{ rule: BrandProcessRule } & RevalidatedResponse> {
  return requestJson<{ rule: BrandProcessRule } & RevalidatedResponse>(
    `/api/rules/${encodeURIComponent(ruleId)}`,
    {
      method: 'PATCH',
      body: JSON.stringify(patch),
    }
  );
}

// ---------------------------------------------------------------------------
// Employee Allocations
// ---------------------------------------------------------------------------

export function createAllocationApi(payload: {
  employee_id: string;
  brand_id: string;
  process_id: string;
  allocation_type: EmployeeAllocation['allocation_type'];
  backup_priority?: number | null;
  is_active?: boolean;
}): Promise<{ allocation: EmployeeAllocation } & RevalidatedResponse> {
  return requestJson<{ allocation: EmployeeAllocation } & RevalidatedResponse>(
    '/api/allocations',
    {
      method: 'POST',
      body: JSON.stringify(payload),
    }
  );
}

export function updateAllocationApi(payload: {
  id: string;
  allocation_type?: EmployeeAllocation['allocation_type'];
  backup_priority?: number | null;
  is_active?: boolean;
}): Promise<{ allocation: EmployeeAllocation } & RevalidatedResponse> {
  return requestJson<{ allocation: EmployeeAllocation } & RevalidatedResponse>(
    '/api/allocations',
    {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }
  );
}

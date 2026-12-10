import type {
  BackupCandidate,
  Brand,
  BrandProcessRule,
  ConflictType,
  DraftRosterConflict,
  DraftRosterEntry,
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
  SchedulerInput,
} from '@/types/database';
import { supabaseAdmin } from './supabase-server';
import { generateRoster } from './scheduler/generator';
import { validateRoster } from './scheduler/validator';
import { suggestBackups, type SuggestBackupsQuery } from './scheduler/backups';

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

export interface UpdateEntryPatch {
  status?: RosterEntryStatus;
  backup_for_brand_id?: string | null;
  backup_for_process_id?: string | null;
  notes?: string | null;
  is_manual_override?: boolean;
}

const PAGE_SIZE = 1000;
const INSERT_CHUNK_SIZE = 500;

function conflictSignature(c: {
  conflict_date: string;
  conflict_type: ConflictType;
  brand_id: string | null;
  process_id: string | null;
  employee_id: string | null;
}): string {
  return [
    c.conflict_date,
    c.conflict_type,
    c.brand_id ?? '',
    c.process_id ?? '',
    c.employee_id ?? '',
  ].join('::');
}

export function buildConflictSummary(
  conflicts: Array<Pick<RosterConflict, 'severity' | 'conflict_type' | 'is_acknowledged'>>
): ConflictSummary {
  const byType: Partial<Record<ConflictType, number>> = {};
  let critical = 0;
  let warning = 0;
  let unacknowledgedWarnings = 0;

  for (const c of conflicts) {
    byType[c.conflict_type] = (byType[c.conflict_type] ?? 0) + 1;
    if (c.severity === 'CRITICAL') {
      critical++;
    } else {
      warning++;
      if (!c.is_acknowledged) {
        unacknowledgedWarnings++;
      }
    }
  }

  return {
    total: conflicts.length,
    critical,
    warning,
    unacknowledgedWarnings,
    byType,
  };
}

async function fetchAllRosterEntries(rosterId: string): Promise<RosterEntry[]> {
  const rows: RosterEntry[] = [];
  let from = 0;

  while (true) {
    const { data, error } = await supabaseAdmin
      .from('roster_entries')
      .select('*')
      .eq('roster_id', rosterId)
      .order('work_date', { ascending: true })
      .order('employee_id', { ascending: true })
      .range(from, from + PAGE_SIZE - 1);

    if (error) {
      throw new Error(`Failed to fetch roster_entries: ${error.message}`);
    }

    const batch = (data ?? []) as RosterEntry[];
    rows.push(...batch);
    if (batch.length < PAGE_SIZE) break;
    from += PAGE_SIZE;
  }

  return rows;
}

async function fetchAllRosterConflicts(rosterId: string): Promise<RosterConflict[]> {
  const rows: RosterConflict[] = [];
  let from = 0;

  while (true) {
    const { data, error } = await supabaseAdmin
      .from('roster_conflicts')
      .select('*')
      .eq('roster_id', rosterId)
      .order('severity', { ascending: true })
      .order('conflict_date', { ascending: true })
      .order('conflict_type', { ascending: true })
      .range(from, from + PAGE_SIZE - 1);

    if (error) {
      throw new Error(`Failed to fetch roster_conflicts: ${error.message}`);
    }

    const batch = (data ?? []) as RosterConflict[];
    rows.push(...batch);
    if (batch.length < PAGE_SIZE) break;
    from += PAGE_SIZE;
  }

  return rows;
}

async function insertInChunks(
  table: 'roster_entries' | 'roster_conflicts',
  rows: Record<string, unknown>[]
): Promise<void> {
  for (let i = 0; i < rows.length; i += INSERT_CHUNK_SIZE) {
    const chunk = rows.slice(i, i + INSERT_CHUNK_SIZE);
    const { error } = await supabaseAdmin.from(table).insert(chunk);
    if (error) {
      throw new Error(`Failed inserting into ${table}: ${error.message}`);
    }
  }
}

function toDraftEntry(entry: RosterEntry): DraftRosterEntry {
  return {
    employee_id: entry.employee_id,
    work_date: entry.work_date,
    status: entry.status,
    is_manual_override: entry.is_manual_override,
    backup_for_brand_id: entry.backup_for_brand_id,
    backup_for_process_id: entry.backup_for_process_id,
    notes: entry.notes,
  };
}

/**
 * Loads all 9 master/input tables in parallel to feed the pure scheduling engine.
 */
export async function loadSchedulerInput(
  month: string,
  existingManualOverrides?: DraftRosterEntry[]
): Promise<SchedulerInput> {
  const [
    podsRes,
    processesRes,
    employeesRes,
    skillsRes,
    brandsRes,
    rulesRes,
    allocationsRes,
    holidaysRes,
    leavesRes,
  ] = await Promise.all([
    supabaseAdmin.from('pods').select('*').order('code'),
    supabaseAdmin.from('processes').select('*').order('code'),
    supabaseAdmin.from('employees').select('*').order('emp_code'),
    supabaseAdmin.from('employee_skills').select('*'),
    supabaseAdmin.from('brands').select('*').order('brand_code'),
    supabaseAdmin.from('brand_process_rules').select('*'),
    supabaseAdmin.from('employee_allocations').select('*'),
    supabaseAdmin.from('public_holidays').select('*').order('holiday_date'),
    supabaseAdmin.from('employee_leaves').select('*').order('start_date'),
  ]);

  const checks = [
    ['pods', podsRes.error],
    ['processes', processesRes.error],
    ['employees', employeesRes.error],
    ['employee_skills', skillsRes.error],
    ['brands', brandsRes.error],
    ['brand_process_rules', rulesRes.error],
    ['employee_allocations', allocationsRes.error],
    ['public_holidays', holidaysRes.error],
    ['employee_leaves', leavesRes.error],
  ] as const;

  for (const [tableName, err] of checks) {
    if (err) {
      throw new Error(`Failed to load ${tableName}: ${err.message}`);
    }
  }

  return {
    month,
    pods: (podsRes.data ?? []) as Pod[],
    processes: (processesRes.data ?? []) as Process[],
    employees: (employeesRes.data ?? []) as Employee[],
    skills: (skillsRes.data ?? []) as EmployeeSkill[],
    brands: (brandsRes.data ?? []) as Brand[],
    rules: (rulesRes.data ?? []) as BrandProcessRule[],
    allocations: (allocationsRes.data ?? []) as EmployeeAllocation[],
    holidays: (holidaysRes.data ?? []) as PublicHoliday[],
    leaves: (leavesRes.data ?? []) as EmployeeLeave[],
    existingManualOverrides,
  };
}

/**
 * Fetches an existing monthly roster along with all its entries and conflicts.
 */
export async function getRosterByMonth(
  month: string
): Promise<RosterBundle | null> {
  const { data: rosterData, error } = await supabaseAdmin
    .from('rosters')
    .select('*')
    .eq('month', month)
    .maybeSingle();

  if (error) {
    throw new Error(`Failed to fetch roster for ${month}: ${error.message}`);
  }
  if (!rosterData) return null;

  const roster = rosterData as Roster;
  const [entries, conflicts] = await Promise.all([
    fetchAllRosterEntries(roster.id),
    fetchAllRosterConflicts(roster.id),
  ]);

  return {
    roster,
    entries,
    conflicts,
    summary: buildConflictSummary(conflicts),
  };
}

/**
 * Runs Passes 1-5 for a month, persists the roster, entries, and conflicts to Supabase,
 * and returns the saved bundle.
 */
export async function generateAndSaveRoster(
  month: string,
  options?: { preserveManualOverrides?: boolean; notes?: string | null }
): Promise<RosterBundle> {
  const preserveManualOverrides = options?.preserveManualOverrides ?? false;
  const nowIso = new Date().toISOString();

  // Check if a roster already exists for this month
  const { data: existingRoster, error: lookupErr } = await supabaseAdmin
    .from('rosters')
    .select('*')
    .eq('month', month)
    .maybeSingle();

  if (lookupErr) {
    throw new Error(`Failed checking existing roster: ${lookupErr.message}`);
  }

  let manualOverrides: DraftRosterEntry[] | undefined;
  if (existingRoster && preserveManualOverrides) {
    const prevEntries = await fetchAllRosterEntries((existingRoster as Roster).id);
    manualOverrides = prevEntries
      .filter((e) => e.is_manual_override)
      .map(toDraftEntry);
  }

  // Run pure engine
  const input = await loadSchedulerInput(month, manualOverrides);
  const draftEntries = generateRoster(input);
  const draftConflicts = validateRoster(input, draftEntries);

  // Upsert roster header (always resets to DRAFT until explicitly published)
  const { data: savedRosterData, error: upsertErr } = await supabaseAdmin
    .from('rosters')
    .upsert(
      {
        month,
        status: 'DRAFT',
        generated_at: nowIso,
        last_validated_at: nowIso,
        published_at: null,
        notes: options?.notes ?? (existingRoster as Roster | null)?.notes ?? null,
      },
      { onConflict: 'month' }
    )
    .select('*')
    .single();

  if (upsertErr || !savedRosterData) {
    throw new Error(
      `Failed saving roster header: ${upsertErr?.message ?? 'Unknown error'}`
    );
  }

  const roster = savedRosterData as Roster;

  // Replace entries and conflicts cleanly
  const { error: delEntriesErr } = await supabaseAdmin
    .from('roster_entries')
    .delete()
    .eq('roster_id', roster.id);
  if (delEntriesErr) {
    throw new Error(`Failed clearing old roster_entries: ${delEntriesErr.message}`);
  }

  const { error: delConflictsErr } = await supabaseAdmin
    .from('roster_conflicts')
    .delete()
    .eq('roster_id', roster.id);
  if (delConflictsErr) {
    throw new Error(
      `Failed clearing old roster_conflicts: ${delConflictsErr.message}`
    );
  }

  await insertInChunks(
    'roster_entries',
    draftEntries.map((e) => ({ ...e, roster_id: roster.id }))
  );

  await insertInChunks(
    'roster_conflicts',
    draftConflicts.map((c: DraftRosterConflict) => ({
      ...c,
      roster_id: roster.id,
      is_acknowledged: false,
    }))
  );

  const [entries, conflicts] = await Promise.all([
    fetchAllRosterEntries(roster.id),
    fetchAllRosterConflicts(roster.id),
  ]);

  return {
    roster,
    entries,
    conflicts,
    summary: buildConflictSummary(conflicts),
  };
}

/**
 * Re-runs Pass 5 validation against the current DB entries and master rules,
 * refreshing `roster_conflicts` while preserving acknowledged WARNING flags.
 */
export async function revalidateRosterById(
  rosterId: string
): Promise<RosterBundle> {
  const { data: rosterData, error: rosterErr } = await supabaseAdmin
    .from('rosters')
    .select('*')
    .eq('id', rosterId)
    .single();

  if (rosterErr || !rosterData) {
    throw new Error(
      `Roster not found (${rosterId}): ${rosterErr?.message ?? 'Not found'}`
    );
  }

  const roster = rosterData as Roster;
  const [input, entries, previousConflicts] = await Promise.all([
    loadSchedulerInput(roster.month),
    fetchAllRosterEntries(roster.id),
    fetchAllRosterConflicts(roster.id),
  ]);

  const ackedWarningSignatures = new Set(
    previousConflicts
      .filter((c) => c.severity === 'WARNING' && c.is_acknowledged)
      .map(conflictSignature)
  );

  const draftConflicts = validateRoster(input, entries.map(toDraftEntry));

  const { error: delErr } = await supabaseAdmin
    .from('roster_conflicts')
    .delete()
    .eq('roster_id', roster.id);
  if (delErr) {
    throw new Error(`Failed clearing conflicts during re-validation: ${delErr.message}`);
  }

  await insertInChunks(
    'roster_conflicts',
    draftConflicts.map((c) => ({
      ...c,
      roster_id: roster.id,
      is_acknowledged:
        c.severity === 'WARNING' &&
        ackedWarningSignatures.has(conflictSignature(c)),
    }))
  );

  const nowIso = new Date().toISOString();
  const { data: updatedRosterData, error: updErr } = await supabaseAdmin
    .from('rosters')
    .update({ last_validated_at: nowIso })
    .eq('id', roster.id)
    .select('*')
    .single();

  if (updErr || !updatedRosterData) {
    throw new Error(
      `Failed updating roster last_validated_at: ${updErr?.message ?? 'Unknown error'}`
    );
  }

  const conflicts = await fetchAllRosterConflicts(roster.id);

  return {
    roster: updatedRosterData as Roster,
    entries,
    conflicts,
    summary: buildConflictSummary(conflicts),
  };
}

/**
 * Re-validates an existing roster by month if one exists (handy after rule/holiday/leave edits).
 */
export async function revalidateRosterByMonth(
  month: string
): Promise<RosterBundle | null> {
  const { data, error } = await supabaseAdmin
    .from('rosters')
    .select('id')
    .eq('month', month)
    .maybeSingle();

  if (error) {
    throw new Error(`Failed looking up roster for ${month}: ${error.message}`);
  }
  if (!data) return null;

  return revalidateRosterById((data as { id: string }).id);
}

/**
 * Updates a single roster cell (manual edit or backup assignment) while keeping
 * Postgres check constraints intact, then immediately re-validates the month.
 */
export async function updateRosterEntryAndRevalidate(
  entryId: string,
  patch: UpdateEntryPatch
): Promise<{ entry: RosterEntry; bundle: RosterBundle }> {
  const { data: existingData, error: fetchErr } = await supabaseAdmin
    .from('roster_entries')
    .select('*')
    .eq('id', entryId)
    .single();

  if (fetchErr || !existingData) {
    throw new Error(
      `Roster entry not found (${entryId}): ${fetchErr?.message ?? 'Not found'}`
    );
  }

  const existing = existingData as RosterEntry;
  const nextStatus = patch.status ?? existing.status;
  let nextBackupBrand =
    patch.backup_for_brand_id !== undefined
      ? patch.backup_for_brand_id
      : existing.backup_for_brand_id;
  let nextBackupProcess =
    patch.backup_for_process_id !== undefined
      ? patch.backup_for_process_id
      : existing.backup_for_process_id;

  // Enforce DB constraints cleanly:
  // 1. Non-working entries cannot carry a backup assignment
  if (nextStatus !== 'WORKING') {
    nextBackupBrand = null;
    nextBackupProcess = null;
  }
  // 2. Process backup cannot be set without a brand
  if (nextBackupBrand === null) {
    nextBackupProcess = null;
  }

  const { data: updatedEntryData, error: updateErr } = await supabaseAdmin
    .from('roster_entries')
    .update({
      status: nextStatus,
      backup_for_brand_id: nextBackupBrand,
      backup_for_process_id: nextBackupProcess,
      notes: patch.notes !== undefined ? patch.notes : existing.notes,
      is_manual_override: patch.is_manual_override ?? true,
    })
    .eq('id', entryId)
    .select('*')
    .single();

  if (updateErr || !updatedEntryData) {
    throw new Error(
      `Failed updating roster entry: ${updateErr?.message ?? 'Unknown error'}`
    );
  }

  const bundle = await revalidateRosterById(existing.roster_id);
  return { entry: updatedEntryData as RosterEntry, bundle };
}

/**
 * Returns ranked backup candidates against the persisted roster for a given month.
 */
export async function getBackupSuggestionsForRoster(
  month: string,
  query: SuggestBackupsQuery
): Promise<BackupCandidate[]> {
  const bundle = await getRosterByMonth(month);
  if (!bundle) {
    throw new Error(`No roster generated yet for month ${month}`);
  }

  const input = await loadSchedulerInput(month);
  return suggestBackups(input, bundle.entries.map(toDraftEntry), query);
}

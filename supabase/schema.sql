-- ============================================================================
-- Smart Roster Management System — PostgreSQL / Supabase Schema
-- 12 normalized tables covering org structure, client demand, supply/leaves,
-- monthly schedules, and deterministic conflict tracking.
-- ============================================================================

CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- ----------------------------------------------------------------------------
-- Helper Functions
-- ----------------------------------------------------------------------------

-- Validates brand_process_rules.day_of_week_overrides JSONB:
-- Must be a JSON object whose keys are '0'..'6' (Sun..Sat)
-- and whose values are strictly positive integers (>= 1).
CREATE OR REPLACE FUNCTION is_valid_dow_overrides(val JSONB)
RETURNS BOOLEAN
LANGUAGE sql
IMMUTABLE
AS $$
  SELECT
    jsonb_typeof(val) = 'object'
    AND NOT EXISTS (
      SELECT 1
      FROM jsonb_each(val) AS kv(k, v)
      WHERE k NOT IN ('0', '1', '2', '3', '4', '5', '6')
         OR jsonb_typeof(v) <> 'number'
         OR v::text !~ '^[1-9][0-9]*$'
    );
$$;

-- Automatically updates `updated_at` timestamp on row updates.
CREATE OR REPLACE FUNCTION set_updated_at()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$;

-- ============================================================================
-- LAYER 1: ORGANIZATION & SKILLS
-- ============================================================================

-- 1. Operational Pods
CREATE TABLE pods (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  code TEXT UNIQUE NOT NULL,                      -- e.g., 'POD-A'
  name TEXT UNIQUE NOT NULL,                      -- e.g., 'Pod Alpha'
  vertical TEXT,                                  -- e.g., 'Beauty & Wellness'
  pod_lead_id UUID,                               -- FK to employees(id) added below
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 2. Master Process Catalog
CREATE TABLE processes (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  code TEXT UNIQUE NOT NULL,                      -- e.g., 'CS', 'ACC', 'NDR', 'RET', 'RTN'
  name TEXT UNIQUE NOT NULL,                      -- e.g., 'Customer Support'
  description TEXT,
  is_active BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 3. Employees (Specialists, Pod Leads, and Floaters)
CREATE TABLE employees (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  emp_code TEXT UNIQUE NOT NULL,                  -- e.g., 'EMP-001'
  full_name TEXT NOT NULL,
  email TEXT UNIQUE NOT NULL,
  pod_id UUID NOT NULL REFERENCES pods(id) ON DELETE RESTRICT,
  role TEXT NOT NULL CHECK (
    role IN ('POD_LEAD', 'SPECIALIST', 'FLOATER')
  ),
  shift_type TEXT NOT NULL DEFAULT 'DAY' CHECK (
    shift_type IN ('DAY', 'EVENING', 'FLEX')
  ),
  preferred_weekly_off SMALLINT CHECK (preferred_weekly_off BETWEEN 0 AND 6), -- 0=Sun..6=Sat
  weekly_offs_per_week SMALLINT NOT NULL DEFAULT 1 CHECK (weekly_offs_per_week BETWEEN 0 AND 3),
  comp_off_balance INT NOT NULL DEFAULT 0 CHECK (comp_off_balance >= 0),
  is_active BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Close the circular FK between pods.pod_lead_id and employees.id
ALTER TABLE pods
  ADD CONSTRAINT fk_pods_lead
  FOREIGN KEY (pod_lead_id) REFERENCES employees(id) ON DELETE SET NULL;

CREATE INDEX idx_employees_pod ON employees (pod_id) WHERE is_active = true;

-- 4. Employee Process Skills (Many-to-Many)
CREATE TABLE employee_skills (
  employee_id UUID NOT NULL REFERENCES employees(id) ON DELETE CASCADE,
  process_id UUID NOT NULL REFERENCES processes(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (employee_id, process_id)
);

CREATE INDEX idx_employee_skills_process ON employee_skills (process_id);

-- ============================================================================
-- LAYER 2: CLIENT DEMAND
-- ============================================================================

-- 5. D2C Client Brands
CREATE TABLE brands (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  brand_code TEXT UNIQUE NOT NULL,                -- e.g., 'BRD-01'
  name TEXT UNIQUE NOT NULL,                      -- e.g., 'VelvetSkin'
  pod_id UUID NOT NULL REFERENCES pods(id) ON DELETE RESTRICT,
  category TEXT,                                  -- e.g., 'Skincare', 'Activewear'
  is_active BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX idx_brands_pod ON brands (pod_id) WHERE is_active = true;

-- 6. Brand & Process Operating Rules (Client Demand Layer)
-- Precedence in engine: operating_calendar + public_holidays -> day_of_week_overrides -> default_min_staff
CREATE TABLE brand_process_rules (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  brand_id UUID NOT NULL REFERENCES brands(id) ON DELETE CASCADE,
  process_id UUID NOT NULL REFERENCES processes(id) ON DELETE RESTRICT,
  operating_calendar TEXT NOT NULL CHECK (
    operating_calendar IN (
      '365_DAYS',
      'DAILY_EXCEPT_HOLIDAYS',
      'NO_SUNDAYS_OR_HOLIDAYS'
    )
  ),
  default_min_staff SMALLINT NOT NULL DEFAULT 1 CHECK (default_min_staff >= 1),
  day_of_week_overrides JSONB NOT NULL DEFAULT '{}'::jsonb,
  required_shift TEXT NOT NULL DEFAULT 'DAY' CHECK (
    required_shift IN ('DAY', 'EVENING', 'ANY')
  ),
  is_active BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),

  UNIQUE (brand_id, process_id),
  CONSTRAINT chk_valid_dow_overrides CHECK (is_valid_dow_overrides(day_of_week_overrides))
);

CREATE INDEX idx_rules_brand ON brand_process_rules (brand_id) WHERE is_active = true;
CREATE INDEX idx_rules_process ON brand_process_rules (process_id) WHERE is_active = true;

-- ============================================================================
-- LAYER 3: SUPPLY & EXCEPTIONS
-- ============================================================================

-- 7. Employee-to-Brand/Process Allocations
CREATE TABLE employee_allocations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  employee_id UUID NOT NULL REFERENCES employees(id) ON DELETE CASCADE,
  brand_id UUID NOT NULL,
  process_id UUID NOT NULL,
  allocation_type TEXT NOT NULL DEFAULT 'PRIMARY' CHECK (
    allocation_type IN ('PRIMARY', 'BACKUP')
  ),
  backup_priority SMALLINT CHECK (
    (allocation_type = 'PRIMARY' AND backup_priority IS NULL)
    OR (allocation_type = 'BACKUP' AND backup_priority >= 1)
  ),
  is_active BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),

  CONSTRAINT fk_alloc_brand_process
    FOREIGN KEY (brand_id, process_id)
    REFERENCES brand_process_rules(brand_id, process_id)
    ON DELETE CASCADE,

  UNIQUE (employee_id, brand_id, process_id)
);

CREATE INDEX idx_alloc_employee
  ON employee_allocations (employee_id)
  WHERE is_active = true;

CREATE INDEX idx_alloc_brand_process
  ON employee_allocations (brand_id, process_id)
  WHERE is_active = true;

-- 8. Public Holidays (Standalone Company Calendar)
CREATE TABLE public_holidays (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  holiday_date DATE UNIQUE NOT NULL,              -- e.g., '2027-01-01', '2027-01-26'
  name TEXT NOT NULL,
  is_active BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 9. Employee Leaves & Comp-Offs
CREATE TABLE employee_leaves (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  employee_id UUID NOT NULL REFERENCES employees(id) ON DELETE CASCADE,
  start_date DATE NOT NULL,
  end_date DATE NOT NULL,
  leave_type TEXT NOT NULL CHECK (
    leave_type IN ('PLANNED_LEAVE', 'COMP_OFF', 'EMERGENCY_LEAVE')
  ),
  status TEXT NOT NULL DEFAULT 'APPROVED' CHECK (
    status IN ('PENDING', 'APPROVED', 'REJECTED', 'CANCELLED')
  ),
  reason TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),

  CONSTRAINT chk_leave_date_order CHECK (end_date >= start_date)
);

CREATE INDEX idx_leaves_employee_dates
  ON employee_leaves (employee_id, start_date, end_date)
  WHERE status = 'APPROVED';

CREATE TRIGGER trg_employee_leaves_updated_at
  BEFORE UPDATE ON employee_leaves
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- ============================================================================
-- LAYER 4: MONTHLY ROSTERS & CONFLICT VALIDATION
-- ============================================================================

-- 10. Monthly Roster Headers
CREATE TABLE rosters (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  month TEXT UNIQUE NOT NULL CHECK (month ~ '^\d{4}-(0[1-9]|1[0-2])$'), -- 'YYYY-MM'
  status TEXT NOT NULL DEFAULT 'DRAFT' CHECK (
    status IN ('DRAFT', 'PUBLISHED')
  ),
  generated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  last_validated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  published_at TIMESTAMPTZ,
  notes TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),

  CONSTRAINT chk_published_timestamp CHECK (
    status <> 'PUBLISHED' OR published_at IS NOT NULL
  )
);

CREATE TRIGGER trg_rosters_updated_at
  BEFORE UPDATE ON rosters
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- 11. Daily Employee Roster Entries
CREATE TABLE roster_entries (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  roster_id UUID NOT NULL REFERENCES rosters(id) ON DELETE CASCADE,
  employee_id UUID NOT NULL REFERENCES employees(id) ON DELETE CASCADE,
  work_date DATE NOT NULL,
  status TEXT NOT NULL CHECK (
    status IN (
      'WORKING',
      'WEEKLY_OFF',
      'PUBLIC_HOLIDAY',
      'PLANNED_LEAVE',
      'COMP_OFF',
      'EMERGENCY_LEAVE'
    )
  ),
  is_manual_override BOOLEAN NOT NULL DEFAULT false,
  backup_for_brand_id UUID REFERENCES brands(id) ON DELETE RESTRICT,
  backup_for_process_id UUID,
  notes TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),

  UNIQUE (roster_id, employee_id, work_date),

  -- When both brand and process are set, enforces a valid brand_process_rules pair
  CONSTRAINT fk_entry_backup_rule
    FOREIGN KEY (backup_for_brand_id, backup_for_process_id)
    REFERENCES brand_process_rules(brand_id, process_id)
    ON DELETE SET NULL,

  CONSTRAINT chk_backup_requires_working
    CHECK (backup_for_brand_id IS NULL OR status = 'WORKING'),

  CONSTRAINT chk_backup_process_needs_brand
    CHECK (backup_for_process_id IS NULL OR backup_for_brand_id IS NOT NULL)
);

CREATE INDEX idx_entries_roster_date ON roster_entries (roster_id, work_date);
CREATE INDEX idx_entries_roster_employee ON roster_entries (roster_id, employee_id);

CREATE TRIGGER trg_roster_entries_updated_at
  BEFORE UPDATE ON roster_entries
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- 12. Roster Conflicts & Validation Alerts
CREATE TABLE roster_conflicts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  roster_id UUID NOT NULL REFERENCES rosters(id) ON DELETE CASCADE,
  conflict_date DATE NOT NULL,
  severity TEXT NOT NULL CHECK (
    severity IN ('CRITICAL', 'WARNING')
  ),
  conflict_type TEXT NOT NULL CHECK (
    conflict_type IN (
      'COVERAGE_GAP',
      'UNDERSTAFFED',
      'MULTI_BRAND_IMPACT',
      'INCOMPATIBLE_SHIFT',
      'OVERLAPPING_RESPONSIBILITY',
      'SKILL_MISMATCH',
      'PREFERENCE_OVERRIDDEN',
      'WEEKLY_OFF_QUOTA_UNMET'
    )
  ),
  brand_id UUID REFERENCES brands(id) ON DELETE CASCADE,
  process_id UUID REFERENCES processes(id) ON DELETE CASCADE,
  employee_id UUID REFERENCES employees(id) ON DELETE CASCADE,
  required_staff SMALLINT CHECK (required_staff IS NULL OR required_staff >= 0),
  actual_staff SMALLINT CHECK (actual_staff IS NULL OR actual_staff >= 0),
  message TEXT NOT NULL,
  suggested_action TEXT,
  is_acknowledged BOOLEAN NOT NULL DEFAULT false,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),

  CONSTRAINT chk_conflict_has_target
    CHECK (brand_id IS NOT NULL OR employee_id IS NOT NULL),

  CONSTRAINT chk_conflict_process_needs_brand
    CHECK (process_id IS NULL OR brand_id IS NOT NULL),

  CONSTRAINT chk_ack_warning_only
    CHECK (is_acknowledged = false OR severity = 'WARNING')
);

CREATE INDEX idx_conflicts_roster_severity ON roster_conflicts (roster_id, severity);
CREATE INDEX idx_conflicts_roster_date ON roster_conflicts (roster_id, conflict_date);
CREATE INDEX idx_conflicts_roster_brand
  ON roster_conflicts (roster_id, brand_id)
  WHERE brand_id IS NOT NULL;

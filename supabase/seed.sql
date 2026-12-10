-- ============================================================================
-- Smart Roster Management System — Seed Dataset (January 2027)
-- 4 Pods | 5 Processes | 32 Employees | 20 D2C Brands (16 single, 4 multi)
-- 48 Brand-Process Rules | 2 Public Holidays | 9 Pre-Seeded Leaves/Comp-Offs
-- Safe to re-run: truncates and repopulates cleanly inside a transaction.
-- ============================================================================

BEGIN;

-- Reset existing data cleanly (useful for 'Reset Demo Data' workflow)
TRUNCATE TABLE
  roster_conflicts,
  roster_entries,
  rosters,
  employee_leaves,
  public_holidays,
  employee_allocations,
  brand_process_rules,
  brands,
  employee_skills,
  employees,
  processes,
  pods
RESTART IDENTITY CASCADE;

-- ----------------------------------------------------------------------------
-- 1. Operational Pods (4)
-- ----------------------------------------------------------------------------
INSERT INTO pods (code, name, vertical) VALUES
  ('POD-A', 'Pod Alpha', 'Beauty & Wellness'),
  ('POD-B', 'Pod Beta', 'Apparel & Lifestyle'),
  ('POD-C', 'Pod Gamma', 'Food & Beverage'),
  ('POD-D', 'Pod Delta', 'Home & Tech Accessories');

-- ----------------------------------------------------------------------------
-- 2. Master Processes (5)
-- ----------------------------------------------------------------------------
INSERT INTO processes (code, name, description) VALUES
  ('CS', 'Customer Support', 'Order inquiries, tickets, live chat, and email support'),
  ('ACC', 'Abandoned Cart Conversions', 'Outbound calls and WhatsApp recovery for dropped checkouts'),
  ('NDR', 'Non-Delivery Report Management', 'Failed delivery coordination with courier partners'),
  ('RET', 'Retention', 'Subscription renewals, win-back outreach, and VIP support'),
  ('RTN', 'Returns & Refunds', 'Reverse pickup tracking, QC coordination, and refund resolution');

-- ----------------------------------------------------------------------------
-- 3. Employees (32: 4 Pod Leads, 26 Specialists, 2 Floaters)
-- ----------------------------------------------------------------------------
INSERT INTO employees (emp_code, full_name, email, pod_id, role, shift_type, preferred_weekly_off, weekly_offs_per_week, comp_off_balance)
SELECT v.emp_code, v.full_name, v.email, p.id, v.role, v.shift_type, v.preferred_weekly_off, 1, v.comp_off_balance
FROM (VALUES
  ('EMP-001', 'Ananya Deshmukh', 'ananya.deshmukh@d2cops.demo', 'POD-A', 'POD_LEAD', 'FLEX', 0, 0),
  ('EMP-002', 'Rohan Kulkarni', 'rohan.kulkarni@d2cops.demo', 'POD-A', 'SPECIALIST', 'DAY', 2, 1),
  ('EMP-003', 'Meera Nair', 'meera.nair@d2cops.demo', 'POD-A', 'SPECIALIST', 'DAY', 3, 2),
  ('EMP-004', 'Vikram Joshi', 'vikram.joshi@d2cops.demo', 'POD-A', 'SPECIALIST', 'DAY', 0, 0),
  ('EMP-005', 'Sneha Patil', 'sneha.patil@d2cops.demo', 'POD-A', 'SPECIALIST', 'DAY', 4, 0),
  ('EMP-006', 'Arjun Mehta', 'arjun.mehta@d2cops.demo', 'POD-A', 'SPECIALIST', 'DAY', 3, 1),
  ('EMP-007', 'Kavya Iyer', 'kavya.iyer@d2cops.demo', 'POD-A', 'SPECIALIST', 'EVENING', 2, 0),
  ('EMP-008', 'Devansh Shah', 'devansh.shah@d2cops.demo', 'POD-A', 'SPECIALIST', 'DAY', 0, 0),
  ('EMP-009', 'Siddharth Rao', 'siddharth.rao@d2cops.demo', 'POD-B', 'POD_LEAD', 'FLEX', 0, 0),
  ('EMP-010', 'Pooja Verma', 'pooja.verma@d2cops.demo', 'POD-B', 'SPECIALIST', 'DAY', 4, 1),
  ('EMP-011', 'Nikhil Gupta', 'nikhil.gupta@d2cops.demo', 'POD-B', 'SPECIALIST', 'DAY', 2, 0),
  ('EMP-012', 'Riya Kapoor', 'riya.kapoor@d2cops.demo', 'POD-B', 'SPECIALIST', 'DAY', 0, 0),
  ('EMP-013', 'Kabir Malhotra', 'kabir.malhotra@d2cops.demo', 'POD-B', 'SPECIALIST', 'DAY', 6, 1),
  ('EMP-014', 'Tanvi Sharma', 'tanvi.sharma@d2cops.demo', 'POD-B', 'SPECIALIST', 'DAY', 0, 2),
  ('EMP-015', 'Aditya Banerjee', 'aditya.banerjee@d2cops.demo', 'POD-B', 'SPECIALIST', 'DAY', 0, 0),
  ('EMP-016', 'Nisha Menon', 'nisha.menon@d2cops.demo', 'POD-B', 'FLOATER', 'FLEX', 1, 0),
  ('EMP-017', 'Priyanka Chatterjee', 'priyanka.chatterjee@d2cops.demo', 'POD-C', 'POD_LEAD', 'FLEX', 0, 0),
  ('EMP-018', 'Aman Tiwari', 'aman.tiwari@d2cops.demo', 'POD-C', 'SPECIALIST', 'DAY', 5, 1),
  ('EMP-019', 'Divya Reddy', 'divya.reddy@d2cops.demo', 'POD-C', 'SPECIALIST', 'DAY', 2, 1),
  ('EMP-020', 'Harshvardhan Singh', 'harshvardhan.singh@d2cops.demo', 'POD-C', 'SPECIALIST', 'DAY', 3, 0),
  ('EMP-021', 'Sakshi Agarwal', 'sakshi.agarwal@d2cops.demo', 'POD-C', 'SPECIALIST', 'DAY', 0, 0),
  ('EMP-022', 'Manish Yadav', 'manish.yadav@d2cops.demo', 'POD-C', 'SPECIALIST', 'DAY', 1, 0),
  ('EMP-023', 'Shreya Ghosh', 'shreya.ghosh@d2cops.demo', 'POD-C', 'SPECIALIST', 'DAY', 4, 0),
  ('EMP-024', 'Varun Saxena', 'varun.saxena@d2cops.demo', 'POD-C', 'FLOATER', 'FLEX', 3, 0),
  ('EMP-025', 'Rajeshwari Pillai', 'rajeshwari.pillai@d2cops.demo', 'POD-D', 'POD_LEAD', 'FLEX', 0, 0),
  ('EMP-026', 'Karan Bhatia', 'karan.bhatia@d2cops.demo', 'POD-D', 'SPECIALIST', 'DAY', 2, 0),
  ('EMP-027', 'Ishita Sengupta', 'ishita.sengupta@d2cops.demo', 'POD-D', 'SPECIALIST', 'DAY', 4, 0),
  ('EMP-028', 'Pranav Choudhary', 'pranav.choudhary@d2cops.demo', 'POD-D', 'SPECIALIST', 'DAY', 0, 0),
  ('EMP-029', 'Abhishek Jain', 'abhishek.jain@d2cops.demo', 'POD-D', 'SPECIALIST', 'DAY', 3, 0),
  ('EMP-030', 'Neha Mishra', 'neha.mishra@d2cops.demo', 'POD-D', 'SPECIALIST', 'DAY', 2, 1),
  ('EMP-031', 'Gaurav Pandey', 'gaurav.pandey@d2cops.demo', 'POD-D', 'SPECIALIST', 'DAY', 4, 1),
  ('EMP-032', 'Swati Kulkarni', 'swati.kulkarni@d2cops.demo', 'POD-D', 'SPECIALIST', 'DAY', 0, 0)
) AS v(emp_code, full_name, email, pod_code, role, shift_type, preferred_weekly_off, comp_off_balance)
JOIN pods p ON p.code = v.pod_code;

-- Assign Pod Leads now that employees exist
UPDATE pods p
SET pod_lead_id = e.id
FROM (VALUES
  ('POD-A', 'EMP-001'),
  ('POD-B', 'EMP-009'),
  ('POD-C', 'EMP-017'),
  ('POD-D', 'EMP-025')
) AS v(pod_code, emp_code)
JOIN employees e ON e.emp_code = v.emp_code
WHERE p.code = v.pod_code;

-- ----------------------------------------------------------------------------
-- 4. Employee Skills
-- ----------------------------------------------------------------------------
INSERT INTO employee_skills (employee_id, process_id)
SELECT e.id, pr.id
FROM (VALUES
  ('EMP-001', 'CS'),
  ('EMP-001', 'ACC'),
  ('EMP-001', 'NDR'),
  ('EMP-001', 'RET'),
  ('EMP-002', 'CS'),
  ('EMP-002', 'NDR'),
  ('EMP-003', 'CS'),
  ('EMP-003', 'ACC'),
  ('EMP-003', 'RET'),
  ('EMP-004', 'CS'),
  ('EMP-004', 'NDR'),
  ('EMP-005', 'CS'),
  ('EMP-005', 'RET'),
  ('EMP-006', 'CS'),
  ('EMP-007', 'ACC'),
  ('EMP-007', 'CS'),
  ('EMP-008', 'NDR'),
  ('EMP-009', 'CS'),
  ('EMP-009', 'ACC'),
  ('EMP-009', 'NDR'),
  ('EMP-009', 'RET'),
  ('EMP-009', 'RTN'),
  ('EMP-010', 'CS'),
  ('EMP-010', 'ACC'),
  ('EMP-010', 'NDR'),
  ('EMP-011', 'CS'),
  ('EMP-011', 'RTN'),
  ('EMP-012', 'CS'),
  ('EMP-012', 'NDR'),
  ('EMP-013', 'CS'),
  ('EMP-013', 'ACC'),
  ('EMP-014', 'CS'),
  ('EMP-014', 'RET'),
  ('EMP-015', 'NDR'),
  ('EMP-015', 'RET'),
  ('EMP-016', 'CS'),
  ('EMP-016', 'ACC'),
  ('EMP-016', 'NDR'),
  ('EMP-016', 'RTN'),
  ('EMP-017', 'CS'),
  ('EMP-017', 'ACC'),
  ('EMP-017', 'NDR'),
  ('EMP-017', 'RET'),
  ('EMP-018', 'CS'),
  ('EMP-018', 'NDR'),
  ('EMP-019', 'CS'),
  ('EMP-019', 'RET'),
  ('EMP-020', 'CS'),
  ('EMP-020', 'ACC'),
  ('EMP-021', 'CS'),
  ('EMP-021', 'NDR'),
  ('EMP-021', 'RET'),
  ('EMP-022', 'CS'),
  ('EMP-022', 'RET'),
  ('EMP-023', 'CS'),
  ('EMP-023', 'RET'),
  ('EMP-024', 'CS'),
  ('EMP-024', 'ACC'),
  ('EMP-024', 'NDR'),
  ('EMP-024', 'RET'),
  ('EMP-025', 'CS'),
  ('EMP-025', 'ACC'),
  ('EMP-025', 'NDR'),
  ('EMP-025', 'RTN'),
  ('EMP-026', 'CS'),
  ('EMP-026', 'NDR'),
  ('EMP-027', 'CS'),
  ('EMP-027', 'ACC'),
  ('EMP-027', 'RTN'),
  ('EMP-028', 'CS'),
  ('EMP-028', 'NDR'),
  ('EMP-029', 'CS'),
  ('EMP-029', 'NDR'),
  ('EMP-029', 'RTN'),
  ('EMP-030', 'CS'),
  ('EMP-030', 'ACC'),
  ('EMP-031', 'CS'),
  ('EMP-031', 'ACC'),
  ('EMP-032', 'NDR'),
  ('EMP-032', 'RTN')
) AS v(emp_code, proc_code)
JOIN employees e ON e.emp_code = v.emp_code
JOIN processes pr ON pr.code = v.proc_code;

-- ----------------------------------------------------------------------------
-- 5. D2C Client Brands (20: 16 Single-Resource [80%], 4 Multi-Resource [20%])
-- ----------------------------------------------------------------------------
INSERT INTO brands (brand_code, name, pod_id, category)
SELECT v.brand_code, v.name, p.id, v.category
FROM (VALUES
  ('BRD-01', 'VelvetSkin', 'POD-A', 'Skincare'),
  ('BRD-02', 'GlowLab', 'POD-A', 'Beauty & Serums'),
  ('BRD-03', 'Botanica Care', 'POD-A', 'Organic Wellness'),
  ('BRD-04', 'PureLuxe Bath', 'POD-A', 'Bath & Body'),
  ('BRD-05', 'FitPulse Gear', 'POD-B', 'Fitness Accessories'),
  ('BRD-06', 'ThreadCraft', 'POD-B', 'Apparel'),
  ('BRD-07', 'SoleStride', 'POD-B', 'Footwear'),
  ('BRD-08', 'SpiceRoute', 'POD-C', 'Gourmet Spices'),
  ('BRD-09', 'PureSip Organics', 'POD-C', 'Beverages'),
  ('BRD-10', 'BeanBox Roasters', 'POD-C', 'Artisanal Coffee'),
  ('BRD-11', 'NutriJar', 'POD-C', 'Healthy Snacks'),
  ('BRD-12', 'NomadGear', 'POD-D', 'Travel Accessories'),
  ('BRD-13', 'CozyLoom', 'POD-D', 'Home Furnishings'),
  ('BRD-14', 'SmartDesk', 'POD-D', 'Workspace Tech'),
  ('BRD-15', 'PixelCase', 'POD-D', 'Phone Accessories'),
  ('BRD-16', 'DeskFlow', 'POD-D', 'Desk Organizers'),
  ('BRD-17', 'AuraGlow Skincare', 'POD-A', 'Premium Skincare'),
  ('BRD-18', 'Kinetix Activewear', 'POD-B', 'Activewear'),
  ('BRD-19', 'BrewCraft Coffee Co.', 'POD-C', 'Specialty Coffee'),
  ('BRD-20', 'UrbanNest Home', 'POD-D', 'Home & Living')
) AS v(brand_code, name, pod_code, category)
JOIN pods p ON p.code = v.pod_code;

-- ----------------------------------------------------------------------------
-- 6. Brand & Process Operating Rules (48 rules)
-- ----------------------------------------------------------------------------
INSERT INTO brand_process_rules (brand_id, process_id, operating_calendar, default_min_staff, day_of_week_overrides, required_shift)
SELECT b.id, pr.id, v.operating_calendar, v.default_min_staff, v.day_of_week_overrides::jsonb, v.required_shift
FROM (VALUES
  ('BRD-01', 'CS', '365_DAYS', 1, '{}', 'DAY'),
  ('BRD-01', 'NDR', '365_DAYS', 1, '{}', 'DAY'),
  ('BRD-02', 'CS', '365_DAYS', 1, '{}', 'DAY'),
  ('BRD-02', 'ACC', '365_DAYS', 1, '{}', 'DAY'),
  ('BRD-02', 'RET', '365_DAYS', 1, '{}', 'DAY'),
  ('BRD-03', 'CS', 'NO_SUNDAYS_OR_HOLIDAYS', 1, '{}', 'DAY'),
  ('BRD-03', 'NDR', 'NO_SUNDAYS_OR_HOLIDAYS', 1, '{}', 'DAY'),
  ('BRD-04', 'CS', 'DAILY_EXCEPT_HOLIDAYS', 1, '{}', 'DAY'),
  ('BRD-04', 'RET', 'DAILY_EXCEPT_HOLIDAYS', 1, '{}', 'DAY'),
  ('BRD-05', 'CS', '365_DAYS', 1, '{}', 'DAY'),
  ('BRD-05', 'ACC', '365_DAYS', 1, '{}', 'DAY'),
  ('BRD-05', 'NDR', '365_DAYS', 1, '{}', 'DAY'),
  ('BRD-06', 'CS', 'DAILY_EXCEPT_HOLIDAYS', 1, '{}', 'DAY'),
  ('BRD-06', 'RTN', 'DAILY_EXCEPT_HOLIDAYS', 1, '{}', 'DAY'),
  ('BRD-07', 'CS', 'NO_SUNDAYS_OR_HOLIDAYS', 1, '{}', 'DAY'),
  ('BRD-07', 'NDR', 'NO_SUNDAYS_OR_HOLIDAYS', 1, '{}', 'DAY'),
  ('BRD-08', 'CS', '365_DAYS', 1, '{}', 'DAY'),
  ('BRD-08', 'NDR', '365_DAYS', 1, '{}', 'DAY'),
  ('BRD-09', 'CS', '365_DAYS', 1, '{}', 'DAY'),
  ('BRD-09', 'RET', '365_DAYS', 1, '{}', 'DAY'),
  ('BRD-10', 'CS', 'DAILY_EXCEPT_HOLIDAYS', 1, '{}', 'DAY'),
  ('BRD-10', 'ACC', 'DAILY_EXCEPT_HOLIDAYS', 1, '{}', 'DAY'),
  ('BRD-11', 'CS', 'NO_SUNDAYS_OR_HOLIDAYS', 1, '{}', 'DAY'),
  ('BRD-11', 'NDR', 'NO_SUNDAYS_OR_HOLIDAYS', 1, '{}', 'DAY'),
  ('BRD-11', 'RET', 'NO_SUNDAYS_OR_HOLIDAYS', 1, '{}', 'DAY'),
  ('BRD-12', 'CS', 'DAILY_EXCEPT_HOLIDAYS', 1, '{}', 'DAY'),
  ('BRD-12', 'NDR', 'DAILY_EXCEPT_HOLIDAYS', 1, '{}', 'DAY'),
  ('BRD-13', 'CS', 'DAILY_EXCEPT_HOLIDAYS', 1, '{}', 'DAY'),
  ('BRD-13', 'ACC', 'DAILY_EXCEPT_HOLIDAYS', 1, '{}', 'DAY'),
  ('BRD-13', 'RTN', 'DAILY_EXCEPT_HOLIDAYS', 1, '{}', 'DAY'),
  ('BRD-14', 'CS', 'NO_SUNDAYS_OR_HOLIDAYS', 1, '{}', 'DAY'),
  ('BRD-14', 'NDR', 'NO_SUNDAYS_OR_HOLIDAYS', 1, '{}', 'DAY'),
  ('BRD-15', 'CS', 'DAILY_EXCEPT_HOLIDAYS', 1, '{}', 'DAY'),
  ('BRD-15', 'NDR', 'DAILY_EXCEPT_HOLIDAYS', 1, '{}', 'DAY'),
  ('BRD-16', 'CS', 'NO_SUNDAYS_OR_HOLIDAYS', 1, '{}', 'DAY'),
  ('BRD-16', 'RTN', 'NO_SUNDAYS_OR_HOLIDAYS', 1, '{}', 'DAY'),
  ('BRD-17', 'CS', '365_DAYS', 1, '{}', 'DAY'),
  ('BRD-17', 'ACC', 'DAILY_EXCEPT_HOLIDAYS', 1, '{}', 'EVENING'),
  ('BRD-17', 'NDR', 'NO_SUNDAYS_OR_HOLIDAYS', 1, '{}', 'DAY'),
  ('BRD-18', 'CS', '365_DAYS', 1, '{"1": 2, "2": 2, "3": 2, "4": 2, "5": 2}', 'DAY'),
  ('BRD-18', 'NDR', 'NO_SUNDAYS_OR_HOLIDAYS', 1, '{}', 'DAY'),
  ('BRD-18', 'RET', 'NO_SUNDAYS_OR_HOLIDAYS', 1, '{}', 'DAY'),
  ('BRD-19', 'CS', 'DAILY_EXCEPT_HOLIDAYS', 1, '{"1": 2}', 'DAY'),
  ('BRD-19', 'RET', 'DAILY_EXCEPT_HOLIDAYS', 1, '{"1": 2}', 'DAY'),
  ('BRD-20', 'CS', '365_DAYS', 1, '{"0": 2, "6": 2}', 'DAY'),
  ('BRD-20', 'ACC', '365_DAYS', 1, '{"0": 2, "6": 2}', 'DAY'),
  ('BRD-20', 'NDR', 'NO_SUNDAYS_OR_HOLIDAYS', 1, '{}', 'DAY'),
  ('BRD-20', 'RTN', 'NO_SUNDAYS_OR_HOLIDAYS', 1, '{}', 'DAY')
) AS v(brand_code, proc_code, operating_calendar, default_min_staff, day_of_week_overrides, required_shift)
JOIN brands b ON b.brand_code = v.brand_code
JOIN processes pr ON pr.code = v.proc_code;

-- ----------------------------------------------------------------------------
-- 7. Employee Allocations (Primary Ownership + Tier-1 Designated Backups)
-- ----------------------------------------------------------------------------
INSERT INTO employee_allocations (employee_id, brand_id, process_id, allocation_type, backup_priority)
SELECT e.id, b.id, pr.id, v.allocation_type, v.backup_priority::smallint
FROM (VALUES
  ('EMP-002', 'BRD-01', 'CS', 'PRIMARY', NULL),
  ('EMP-002', 'BRD-01', 'NDR', 'PRIMARY', NULL),
  ('EMP-003', 'BRD-02', 'CS', 'PRIMARY', NULL),
  ('EMP-003', 'BRD-02', 'ACC', 'PRIMARY', NULL),
  ('EMP-003', 'BRD-02', 'RET', 'PRIMARY', NULL),
  ('EMP-004', 'BRD-03', 'CS', 'PRIMARY', NULL),
  ('EMP-004', 'BRD-03', 'NDR', 'PRIMARY', NULL),
  ('EMP-005', 'BRD-04', 'CS', 'PRIMARY', NULL),
  ('EMP-005', 'BRD-04', 'RET', 'PRIMARY', NULL),
  ('EMP-010', 'BRD-05', 'CS', 'PRIMARY', NULL),
  ('EMP-010', 'BRD-05', 'ACC', 'PRIMARY', NULL),
  ('EMP-010', 'BRD-05', 'NDR', 'PRIMARY', NULL),
  ('EMP-011', 'BRD-06', 'CS', 'PRIMARY', NULL),
  ('EMP-011', 'BRD-06', 'RTN', 'PRIMARY', NULL),
  ('EMP-012', 'BRD-07', 'CS', 'PRIMARY', NULL),
  ('EMP-012', 'BRD-07', 'NDR', 'PRIMARY', NULL),
  ('EMP-018', 'BRD-08', 'CS', 'PRIMARY', NULL),
  ('EMP-018', 'BRD-08', 'NDR', 'PRIMARY', NULL),
  ('EMP-019', 'BRD-09', 'CS', 'PRIMARY', NULL),
  ('EMP-019', 'BRD-09', 'RET', 'PRIMARY', NULL),
  ('EMP-020', 'BRD-10', 'CS', 'PRIMARY', NULL),
  ('EMP-020', 'BRD-10', 'ACC', 'PRIMARY', NULL),
  ('EMP-021', 'BRD-11', 'CS', 'PRIMARY', NULL),
  ('EMP-021', 'BRD-11', 'NDR', 'PRIMARY', NULL),
  ('EMP-021', 'BRD-11', 'RET', 'PRIMARY', NULL),
  ('EMP-026', 'BRD-12', 'CS', 'PRIMARY', NULL),
  ('EMP-026', 'BRD-12', 'NDR', 'PRIMARY', NULL),
  ('EMP-027', 'BRD-13', 'CS', 'PRIMARY', NULL),
  ('EMP-027', 'BRD-13', 'ACC', 'PRIMARY', NULL),
  ('EMP-027', 'BRD-13', 'RTN', 'PRIMARY', NULL),
  ('EMP-028', 'BRD-14', 'CS', 'PRIMARY', NULL),
  ('EMP-028', 'BRD-14', 'NDR', 'PRIMARY', NULL),
  ('EMP-029', 'BRD-15', 'CS', 'PRIMARY', NULL),
  ('EMP-029', 'BRD-15', 'NDR', 'PRIMARY', NULL),
  ('EMP-029', 'BRD-16', 'CS', 'PRIMARY', NULL),
  ('EMP-029', 'BRD-16', 'RTN', 'PRIMARY', NULL),
  ('EMP-006', 'BRD-17', 'CS', 'PRIMARY', NULL),
  ('EMP-007', 'BRD-17', 'ACC', 'PRIMARY', NULL),
  ('EMP-008', 'BRD-17', 'NDR', 'PRIMARY', NULL),
  ('EMP-013', 'BRD-18', 'CS', 'PRIMARY', NULL),
  ('EMP-014', 'BRD-18', 'CS', 'PRIMARY', NULL),
  ('EMP-015', 'BRD-18', 'NDR', 'PRIMARY', NULL),
  ('EMP-015', 'BRD-18', 'RET', 'PRIMARY', NULL),
  ('EMP-022', 'BRD-19', 'CS', 'PRIMARY', NULL),
  ('EMP-022', 'BRD-19', 'RET', 'PRIMARY', NULL),
  ('EMP-023', 'BRD-19', 'CS', 'PRIMARY', NULL),
  ('EMP-023', 'BRD-19', 'RET', 'PRIMARY', NULL),
  ('EMP-030', 'BRD-20', 'CS', 'PRIMARY', NULL),
  ('EMP-030', 'BRD-20', 'ACC', 'PRIMARY', NULL),
  ('EMP-031', 'BRD-20', 'CS', 'PRIMARY', NULL),
  ('EMP-031', 'BRD-20', 'ACC', 'PRIMARY', NULL),
  ('EMP-032', 'BRD-20', 'NDR', 'PRIMARY', NULL),
  ('EMP-032', 'BRD-20', 'RTN', 'PRIMARY', NULL),
  ('EMP-001', 'BRD-01', 'CS', 'BACKUP', 1),
  ('EMP-001', 'BRD-01', 'NDR', 'BACKUP', 1),
  ('EMP-001', 'BRD-17', 'CS', 'BACKUP', 1),
  ('EMP-016', 'BRD-05', 'CS', 'BACKUP', 1),
  ('EMP-016', 'BRD-05', 'ACC', 'BACKUP', 1),
  ('EMP-016', 'BRD-05', 'NDR', 'BACKUP', 1),
  ('EMP-016', 'BRD-06', 'CS', 'BACKUP', 1),
  ('EMP-016', 'BRD-06', 'RTN', 'BACKUP', 1),
  ('EMP-016', 'BRD-18', 'CS', 'BACKUP', 1),
  ('EMP-024', 'BRD-08', 'CS', 'BACKUP', 1),
  ('EMP-024', 'BRD-08', 'NDR', 'BACKUP', 1),
  ('EMP-024', 'BRD-09', 'CS', 'BACKUP', 1),
  ('EMP-024', 'BRD-09', 'RET', 'BACKUP', 1),
  ('EMP-025', 'BRD-15', 'CS', 'BACKUP', 1),
  ('EMP-025', 'BRD-15', 'NDR', 'BACKUP', 1),
  ('EMP-025', 'BRD-16', 'CS', 'BACKUP', 1),
  ('EMP-025', 'BRD-16', 'RTN', 'BACKUP', 1)
) AS v(emp_code, brand_code, proc_code, allocation_type, backup_priority)
JOIN employees e ON e.emp_code = v.emp_code
JOIN brands b ON b.brand_code = v.brand_code
JOIN processes pr ON pr.code = v.proc_code;

-- ----------------------------------------------------------------------------
-- 8. Public Holidays — January 2027 (2)
-- ----------------------------------------------------------------------------
INSERT INTO public_holidays (holiday_date, name) VALUES
  ('2027-01-01', 'New Year''s Day'),
  ('2027-01-26', 'Republic Day');

-- ----------------------------------------------------------------------------
-- 9. Pre-Seeded Approved Leaves & Comp-Offs — January 2027 (9)
-- ----------------------------------------------------------------------------
INSERT INTO employee_leaves (employee_id, start_date, end_date, leave_type, status, reason)
SELECT e.id, v.start_date::date, v.end_date::date, v.leave_type, v.status, v.reason
FROM (VALUES
  ('EMP-018', '2027-01-06', '2027-01-06', 'COMP_OFF', 'APPROVED', 'Comp-off in lieu of New Year''s Day shift on SpiceRoute'),
  ('EMP-004', '2027-01-08', '2027-01-09', 'PLANNED_LEAVE', 'APPROVED', 'Family function out of town'),
  ('EMP-014', '2027-01-12', '2027-01-12', 'COMP_OFF', 'APPROVED', 'Comp-off in lieu of holiday coverage on Kinetix CS'),
  ('EMP-014', '2027-01-17', '2027-01-17', 'PLANNED_LEAVE', 'APPROVED', 'Personal errand (Sunday; min_staff = 1 covered by Kabir)'),
  ('EMP-029', '2027-01-14', '2027-01-15', 'PLANNED_LEAVE', 'APPROVED', 'Planned medical appointment (impacts PixelCase & DeskFlow)'),
  ('EMP-011', '2027-01-18', '2027-01-19', 'PLANNED_LEAVE', 'APPROVED', 'Pre-approved short travel'),
  ('EMP-006', '2027-01-21', '2027-01-22', 'PLANNED_LEAVE', 'APPROVED', 'Personal leave (AuraGlow CS only)'),
  ('EMP-030', '2027-01-23', '2027-01-23', 'COMP_OFF', 'APPROVED', 'Comp-off on Saturday surge day for UrbanNest CS/ACC'),
  ('EMP-026', '2027-01-27', '2027-01-28', 'PLANNED_LEAVE', 'APPROVED', 'Post-Republic Day planned family trip')
) AS v(emp_code, start_date, end_date, leave_type, status, reason)
JOIN employees e ON e.emp_code = v.emp_code;

COMMIT;

-- Quick verification counts after running:
SELECT 'pods' AS table_name, COUNT(*) FROM pods
UNION ALL SELECT 'processes', COUNT(*) FROM processes
UNION ALL SELECT 'employees', COUNT(*) FROM employees
UNION ALL SELECT 'employee_skills', COUNT(*) FROM employee_skills
UNION ALL SELECT 'brands', COUNT(*) FROM brands
UNION ALL SELECT 'brand_process_rules', COUNT(*) FROM brand_process_rules
UNION ALL SELECT 'employee_allocations', COUNT(*) FROM employee_allocations
UNION ALL SELECT 'public_holidays', COUNT(*) FROM public_holidays
UNION ALL SELECT 'employee_leaves', COUNT(*) FROM employee_leaves;

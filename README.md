# Smart Roster Management System

A full-stack operational workforce scheduling application built for managing monthly rosters across multiple D2C brands, processes, and operational pods—combining a deterministic TypeScript scheduling engine, a 12-table normalized PostgreSQL schema, tiered workload-aware backup recommendations, and on-demand AI conflict explanations.

* **Live Application:** https://rooster-management-five.vercel.app/
* **GitHub Repository:** https://github.com/Rohit-labs/Roster-Management.git
* **Demo Video:** [Add Demo Video Link]

---

## Key Features

* **5 Operational Views (`RosterGrid`):** Switch seamlessly between **Company**, **Pod** (with Pod Lead & assigned brands summary), **Brand** (with Brand selector, assigned Primary/Backup staff, and daily SLA coverage), **Process**, and **Employee** views.
* **Deterministic Monthly Scheduling Engine:** Resolves client operating calendars (`365_DAYS`, `DAILY_EXCEPT_HOLIDAYS`, `NO_SUNDAYS_OR_HOLIDAYS`), public holidays, day-of-week staffing overrides, approved leaves, comp-offs, and employee weekly-off preferences.
* **Real-Time Validation & 8 Conflict Types:** Automatically re-validates affected months after every schedule edit, leave approval, holiday change, rule update, or allocation change—flagging `CRITICAL` (`COVERAGE_GAP`, `UNDERSTAFFED`, `INCOMPATIBLE_SHIFT`, `SKILL_MISMATCH`, `MULTI_BRAND_IMPACT`) and `WARNING` (`PREFERENCE_OVERRIDDEN`, `WEEKLY_OFF_QUOTA_UNMET`, `OVERLAPPING_RESPONSIBILITY`) issues.
* **`409` Publish Gate:** Prevents publishing a monthly roster (`DRAFT` → `PUBLISHED`) while any `CRITICAL` conflict remains unresolved; non-blocking warnings can be explicitly acknowledged (`is_acknowledged = true`).
* **Workload-Aware Backup Suggester (`POST /api/backups/suggest`):** Ranks eligible working staff who are not already double-booked, pass skill and shift compatibility checks, and by default have no conflicting active primary brands—penalizing prior monthly backups (`-2` pts each) for fairness, with an opt-in override for overlapping primary-brand staff (`-30` pts + explicit warning).
* **AI-Assisted Conflict Explanations (`POST /api/conflicts/explain`):** On-demand read-only operational summaries powered by Groq (`openai/gpt-oss-120b`) with an automatic deterministic fallback if no API key is configured.
* **Dynamic Master Configuration & CSV Export:** Add new Pods, Brands, Processes, SLA rules, allocations, leaves, and public holidays directly from **Config & Rules**, preserve manual overrides during regeneration (`Keep manual edits`), and export monthly rosters to formula-safe CSV.

---

## Tech Stack

* **Frontend & API:** Next.js (App Router), React, TypeScript, Tailwind CSS
* **Database:** Supabase (PostgreSQL) — 12 normalized tables with strict `CHECK` and composite foreign-key constraints
* **Scheduling & Validation:** Pure deterministic TypeScript engine (`src/lib/scheduler/`)
* **AI Explanations:** Groq API (`openai/gpt-oss-120b`) with deterministic fallback
* **Deployment:** Vercel

---

## Project Structure

```text
├── supabase/
│   ├── schema.sql                  # 12-table PostgreSQL schema, triggers, and CHECK constraints
│   └── seed.sql                    # Realistic dataset (32 active staff, 20 brands, 4 pods, multi-process rules)
├── src/
│   ├── app/
│   │   ├── api/                    # REST routes (rosters, entries, conflicts, backups, leaves, holidays, rules, allocations, master-data)
│   │   └── page.tsx                # Main operational workspace
│   ├── components/
│   │   ├── RosterHeader.tsx        # Month navigation, Generate/Regenerate, Publish gate, Export CSV, Conflicts badge
│   │   ├── RosterGrid.tsx          # Company, Pod, Brand, Process, and Employee views
│   │   ├── ConflictDrawer.tsx      # Conflict triage, AI Explain, Ranked Backup Finder, Warning Acknowledge
│   │   ├── CellEditModal.tsx       # Manual day-level overrides & backup assignment
│   │   └── ConfigPanel.tsx         # Leaves, Holidays, Brand SLAs, Allocations, Dynamic Pods/Brands/Processes
│   ├── lib/
│   │   ├── scheduler/
│   │   │   ├── demand.ts           # Operating calendar, holiday, and day-of-week override resolution
│   │   │   ├── generator.ts        # Deterministic monthly roster generator & weekly-off allocator
│   │   │   ├── validator.ts        # 8-type conflict detector & publish readiness summary
│   │   │   └── backups.ts          # Hard-filtered, tiered workload-aware backup recommendation engine
│   │   ├── roster-service.ts       # DB orchestration & automatic re-validation
│   │   ├── roster-view-helpers.ts  # View-model aggregation & CSV export helper
│   │   ├── api-client.ts           # Typed frontend API client
│   │   └── supabase-server.ts      # Server-side Supabase client
│   └── types/database.ts           # Strict TypeScript database models
├── .env.example                    # Required environment variable placeholders
└── README.md
```

---

## Sample Data & Assumptions

The seeded dataset (`supabase/seed.sql`) models realistic D2C operations:

* **Team & Structure:** 32 active employees (Specialists, Pod Leads, and Floaters) across 4 operational pods (`POD-A` through `POD-D`) and multiple processes (including Customer Support `CS`, Abandoned Cart Conversions `ACC`, Retention, NDR, and Returns).
* **Brand Mix:** 20 active D2C brands (`BRD-01` through `BRD-20`) reflecting ~80% single-employee dedicated brands and ~20% multi-employee brands with both split-process and shared-process (`default_min_staff >= 2`) staffing requirements.
* **Operating Rules & Exceptions:** Mix of `365_DAYS`, `DAILY_EXCEPT_HOLIDAYS`, and `NO_SUNDAYS_OR_HOLIDAYS` calendars, day-of-week staffing overrides, standalone public holidays, and sample planned/emergency leaves.
* **Key Assumptions:**
  * One employee holds one primary attendance status per date (`WORKING`, `WEEKLY_OFF`, `PUBLIC_HOLIDAY`, `PLANNED_LEAVE`, `COMP_OFF`, `EMERGENCY_LEAVE`) and can cover at most one backup brand/process assignment per working day.
  * Mandatory client operating SLAs take precedence over soft employee weekly-off preferences.
  * Authentication was intentionally omitted from the deployed prototype so evaluators can test all workflows immediately without demo credentials.

---

## Local Setup Instructions

### 1. Prerequisites
* Node.js 20+
* A Supabase project (PostgreSQL)
* *(Optional)* A Groq API key for AI conflict explanations (the app falls back to deterministic explanations automatically if omitted)

### 2. Clone & Install
```bash
git clone https://github.com/Rohit-labs/Roster-Management.git
cd Roster-Management
npm install
```

### 3. Configure Environment Variables
Copy `.env.example` to `.env.local` and fill in your credentials:
```bash
cp .env.example .env.local
```

Required variables:
```env
NEXT_PUBLIC_SUPABASE_URL=your_supabase_project_url
NEXT_PUBLIC_SUPABASE_ANON_KEY=your_supabase_anon_key
SUPABASE_SERVICE_ROLE_KEY=your_supabase_service_role_key
GROQ_API_KEY=your_groq_api_key
GROQ_MODEL=openai/gpt-oss-120b
```

### 4. Initialize the Database
In the **Supabase SQL Editor**:
1. Run `supabase/schema.sql` to create all 12 tables, helper functions, triggers, and constraints.
2. Run `supabase/seed.sql` to populate the realistic sample dataset.

### 5. Run Locally
```bash
npm run dev
```
Open `http://localhost:3000`, select a month (e.g., **January 2027**), and click **Generate Roster** (or explore the pre-generated roster).

---

## Design Decisions & Architecture ("Tell Us How You Think")

### 1. How did you model employees, brands, processes, pods, and their relationships?
I organized the database into **12 PostgreSQL tables** grouped into four simple parts:

* **Team & Skills (`pods`, `employees`, `processes`, `employee_skills`):** Every employee belongs to a pod, has a role (Specialist, Pod Lead, or Floater), a shift (`DAY`, `EVENING`, or `FLEX`), and a list of processes they are trained to handle. Each pod also points to its Pod Lead.
* **Client Needs (`brands`, `brand_process_rules`):** Each brand belongs to a pod. Its working rules are stored per **brand + process** (for example, Brand A's Customer Support vs. Brand A's NDR)—including its operating calendar (365 days, daily except holidays, or Mon–Sat without holidays), minimum daily staff, required shift, and any busy-day overrides.
* **Assignments & Time Off (`employee_allocations`, `public_holidays`, `employee_leaves`):** Links employees to specific brand-process rules as either `PRIMARY` or prioritized `BACKUP`, alongside company public holidays and employee leaves (planned, comp-off, or emergency).
* **Monthly Rosters (`rosters`, `roster_entries`, `roster_conflicts`):** Stores each month's status (`DRAFT` or `PUBLISHED`), one daily cell per employee (including manual edits and backup tags), and any detected conflicts.

I also added database-level checks so invalid data can't sneak in—for example, someone cannot be marked as covering a backup shift on a day they are on leave, and a `CRITICAL` conflict can never be marked as "acknowledged."

### 2. How does your system generate a roster and determine whether it satisfies the required constraints?
Roster generation and checking happen in clear, predictable TypeScript steps (no guessing or AI hallucination):

1. **Check Daily Brand Needs:** For each day of the month, the system looks at every active brand-process rule, checks if the day is a Sunday or public holiday, and figures out whether the brand is open and how many people it needs.
2. **Lock Fixed Time Off:** Approved leaves and applicable public holidays are placed first so they never get overwritten.
3. **Place Weekly Offs:** The generator assigns weekly offs across the team, trying to match each employee's preferred day off whenever client coverage allows. If a brand needs that person on their preferred day, their off-day moves to a safer day instead. If you regenerate a month, you can check **Keep manual edits** so your hand-tweaked cells stay untouched.
4. **Validate the Whole Month:** After generating (or after any edit), the validator scans every day and brand against **8 conflict types**:
   * **Critical (blocks publishing):** `COVERAGE_GAP` (0 staff), `UNDERSTAFFED` (fewer than needed), `INCOMPATIBLE_SHIFT`, `SKILL_MISMATCH`, and `MULTI_BRAND_IMPACT`.
   * **Warnings (reviewable):** `PREFERENCE_OVERRIDDEN`, `WEEKLY_OFF_QUOTA_UNMET`, and `OVERLAPPING_RESPONSIBILITY`.
5. **Publish Check:** A roster can only be published when there are **0 critical conflicts**; otherwise, the server blocks it (`409 Conflict`).

### 3. How did you handle the difference between single-resource brands and brands with multiple employees?
Because working rules and employee assignments are stored at the **brand + process** level instead of just the brand level, both setups work naturally using the exact same logic:

* **Single-employee brands (~80% of accounts):** One person is assigned as `PRIMARY` across all active processes for that brand. If they are off on a required working day, every active process for that brand is flagged as a coverage gap right away.
* **Multi-employee brands:** Different people can handle separate processes (like one person on CS and another on ACC), or multiple people can share the same process when `min_staff` is 2 or more. If one employee becomes unavailable, the validator checks each process separately—keeping covered processes green and flagging only the short-staffed process as `UNDERSTAFFED` (amber, e.g., `1/2`).

### 4. What happens when an employee manages all processes for a brand but is unavailable on a required working day?
1. **Instant Alert:** Whether the person is off due to roster generation, a sudden emergency leave, or a manual edit, the system automatically re-checks the month, flags a `CRITICAL` coverage gap (plus `MULTI_BRAND_IMPACT` if they cover more than one brand), and blocks publishing.
2. **Quick Summary:** The manager opens the **Conflicts** drawer and can click **Explain** to get a short, plain-English summary and next step (powered by Groq AI, with a built-in fallback if the AI key isn't set).
3. **Finding a Safe Backup:** Clicking **Find Backup** searches everyone working that day and filters out anyone who is off, already doing another backup, missing the needed skills, or on the wrong shift. By default, it only shows people who are **genuinely free** (floaters, pod leads, or staff whose own brand is closed that day) and ranks people with fewer backup shifts that month higher so nobody gets overworked.
4. **One-Click Fix:** If no completely free person is available, the manager can check **Include staff with active primary brands** to see stretched staff (with a clear warning label). Clicking **Assign** updates that employee's entry for the day, re-checks the month, and clears the red gap automatically.

### 5. How does your system handle conflicting requirements or insufficient staffing?
* **Client Needs Come Before Preferences:** Mandatory brand coverage always takes priority over preferred days off. If someone's preferred weekly off would leave a brand uncovered, the system moves their day off and logs a `WARNING` (`PREFERENCE_OVERRIDDEN`) so the manager knows why it moved.
* **No Silent Failures:** When there truly aren't enough people on a given day, the app never hides it or pretends the schedule is valid. It highlights exact counts on the grid—red (`0/1`) for a full gap and amber (`1/2`) for understaffing—and lists every issue in the Conflicts drawer.
* **Clear Sign-Off:** Every `CRITICAL` issue must be fixed (by assigning a backup, swapping a day off, or adjusting a leave/rule) before publishing. `WARNING` issues don't block publishing and can be marked as **Acknowledged** once reviewed.

### 6. Which parts of the process did you automate, and which did you leave under human control? Why?
* **Automated:** Calculating daily brand demand from calendar and holiday rules, building the initial monthly draft, re-checking conflicts after every change, ranking available backups fairly, and generating quick conflict explanations.
* **Human Control:** Approving or rejecting leaves, choosing which backup to assign (especially when deciding whether to stretch someone across two active brands), making manual day-level overrides, acknowledging warnings, editing brand/pod rules, and clicking **Publish**.
* **Why:** Software is much better than humans at checking hundreds of date rules without missing a single gap. Managers are much better at real-world judgment calls—like knowing which teammate can realistically handle two demanding accounts during an emergency leave.

### 7. If the company doubled its team and brand count, what would you change about your solution?
If we grew to 60+ employees and 40+ brands, I would make four practical upgrades:

* **Faster Re-Validation:** Right now, a schedule edit re-checks the whole month. At double the size, I would only re-check the specific dates, brands, and employees touched by the change.
* **Smarter Optimization:** Upgrade the roster generator to a proper constraint solver so weekend offs, holiday work, and backup shifts stay even fairer across a larger team.
* **Safe Multi-Manager Editing:** Wrap roster updates in database transactions and version checks so two pod leads editing at the same time can't accidentally overwrite each other's changes.
* **Cleaner Large-Scale UI:** Virtualize the calendar table so scrolling 60–150+ rows stays smooth, and default pod leads directly into their own pod's view.

### 8. If you had one additional week to work on this, what would you improve first?
1. **Login & Role Permissions:** I left out a login wall so reviewers can test the live app immediately. In production, I would add Supabase Auth with separate roles for Operations Managers (full edit/publish), Pod Leads (their own pod), and Specialists (view their schedule and request leave).
2. **Automated Test Suite:** Add unit and API tests covering all 8 conflict types, emergency leave updates, and the publish blocker so future changes can't break core scheduling rules.
3. **Change History & Notifications:** Track who edited a published roster and send automatic Slack or email alerts when a last-minute leave changes someone's shift.
4. **Compare Two Draft Rosters:** Let managers generate two draft options for a month and compare them side-by-side (for example, higher preference match vs. fewer backup shifts) before publishing one.

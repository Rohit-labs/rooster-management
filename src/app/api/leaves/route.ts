import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { supabaseAdmin } from '@/lib/supabase-server';
import { revalidateRosterById, type RosterBundle } from '@/lib/roster-service';
import { getMonthDates } from '@/lib/scheduler/demand';
import type { EmployeeLeave } from '@/types/database';

export const dynamic = 'force-dynamic';

function isValidCalendarDate(dateStr: string): boolean {
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return (
    dt.getUTCFullYear() === y &&
    dt.getUTCMonth() === m - 1 &&
    dt.getUTCDate() === d
  );
}

function getMonthsInRange(startDate: string, endDate: string): string[] {
  const [sy, sm] = startDate.split('-').map(Number);
  const [ey, em] = endDate.split('-').map(Number);
  const months: string[] = [];
  let y = sy;
  let m = sm;

  while (y < ey || (y === ey && m <= em)) {
    months.push(`${y}-${String(m).padStart(2, '0')}`);
    m++;
    if (m > 12) {
      m = 1;
      y++;
    }
  }
  return months;
}

const dateSchema = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, 'Invalid date format. Expected YYYY-MM-DD.')
  .refine(isValidCalendarDate, 'Invalid calendar date.');

const monthSchema = z
  .string()
  .regex(/^\d{4}-\d{2}$/, 'Invalid month format. Expected YYYY-MM.')
  .refine((val) => {
    const monthNum = Number(val.slice(5, 7));
    return monthNum >= 1 && monthNum <= 12;
  }, 'Invalid month value. Month must be between 01 and 12.');

const leaveTypeEnum = z.enum([
  'PLANNED_LEAVE',
  'COMP_OFF',
  'EMERGENCY_LEAVE',
]);

const leaveStatusEnum = z.enum([
  'PENDING',
  'APPROVED',
  'REJECTED',
  'CANCELLED',
]);

const listQuerySchema = z.object({
  employeeId: z.string().uuid('Invalid employeeId.').optional(),
  status: leaveStatusEnum.optional(),
  month: monthSchema.optional(),
});

const createLeaveSchema = z
  .object({
    employee_id: z.string().uuid('Invalid employee_id.'),
    start_date: dateSchema,
    end_date: dateSchema,
    leave_type: leaveTypeEnum,
    status: leaveStatusEnum.optional().default('APPROVED'),
    reason: z.string().max(1000).nullable().optional().default(null),
  })
  .refine((data) => data.end_date >= data.start_date, {
    message: 'end_date must be on or after start_date.',
    path: ['end_date'],
  });

export async function GET(request: NextRequest) {
  try {
    const { searchParams } = new URL(request.url);

    const rawEmployeeId = searchParams.get('employeeId');
    const rawStatus = searchParams.get('status');
    const rawMonth = searchParams.get('month');

    const parsed = listQuerySchema.safeParse({
      employeeId: rawEmployeeId || undefined,
      status: rawStatus || undefined,
      month: rawMonth || undefined,
    });

    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message ?? 'Invalid query parameters.' },
        { status: 400 }
      );
    }

    let query = supabaseAdmin
      .from('employee_leaves')
      .select('*')
      .order('start_date', { ascending: true });

    if (parsed.data.employeeId) {
      query = query.eq('employee_id', parsed.data.employeeId);
    }
    if (parsed.data.status) {
      query = query.eq('status', parsed.data.status);
    }
    if (parsed.data.month) {
      const dates = getMonthDates(parsed.data.month);
      const monthStart = dates[0];
      const monthEnd = dates[dates.length - 1];
      query = query.lte('start_date', monthEnd).gte('end_date', monthStart);
    }

    const { data, error } = await query;
    if (error) {
      throw new Error(`Failed loading leaves: ${error.message}`);
    }

    const leaves = (data ?? []) as EmployeeLeave[];
    return NextResponse.json({
      count: leaves.length,
      leaves,
    });
  } catch (error) {
    const message =
      error instanceof Error ? error.message : 'Failed to load leaves';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

export async function POST(request: NextRequest) {
  try {
    let rawBody: unknown;
    try {
      rawBody = await request.json();
    } catch {
      return NextResponse.json(
        { error: 'Invalid JSON request body.' },
        { status: 400 }
      );
    }

    const parsed = createLeaveSchema.safeParse(rawBody);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message ?? 'Invalid leave payload.' },
        { status: 400 }
      );
    }

    const payload = parsed.data;

    const { data: insertedData, error: insertErr } = await supabaseAdmin
      .from('employee_leaves')
      .insert({
        employee_id: payload.employee_id,
        start_date: payload.start_date,
        end_date: payload.end_date,
        leave_type: payload.leave_type,
        status: payload.status,
        reason: payload.reason,
      })
      .select('*')
      .single();

    if (insertErr || !insertedData) {
      if (insertErr?.message.includes('violates foreign key constraint')) {
        return NextResponse.json(
          { error: 'Referenced employee_id does not exist.' },
          { status: 400 }
        );
      }
      throw new Error(
        `Failed creating leave: ${insertErr?.message ?? 'Unknown error'}`
      );
    }

    const leave = insertedData as EmployeeLeave;
    const revalidatedRosters: Record<string, RosterBundle> = {};

    // If the leave is APPROVED, sync existing monthly rosters overlapping the range
    if (leave.status === 'APPROVED') {
      const affectedMonths = getMonthsInRange(leave.start_date, leave.end_date);

      const { data: existingRosters, error: rosterLookupErr } = await supabaseAdmin
        .from('rosters')
        .select('id, month')
        .in('month', affectedMonths);

      if (rosterLookupErr) {
        throw new Error(
          `Failed checking affected rosters: ${rosterLookupErr.message}`
        );
      }

      for (const r of (existingRosters ?? []) as Array<{ id: string; month: string }>) {
        const { error: syncErr } = await supabaseAdmin
          .from('roster_entries')
          .update({
            status: leave.leave_type,
            backup_for_brand_id: null,
            backup_for_process_id: null,
            notes: leave.reason,
          })
          .eq('roster_id', r.id)
          .eq('employee_id', leave.employee_id)
          .gte('work_date', leave.start_date)
          .lte('work_date', leave.end_date);

        if (syncErr) {
          throw new Error(
            `Failed syncing leave to roster ${r.month}: ${syncErr.message}`
          );
        }

        revalidatedRosters[r.month] = await revalidateRosterById(r.id);
      }
    }

    return NextResponse.json(
      {
        leave,
        revalidatedMonths: Object.keys(revalidatedRosters),
        revalidatedRosters,
      },
      { status: 201 }
    );
  } catch (error) {
    const message =
      error instanceof Error ? error.message : 'Failed to create leave';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

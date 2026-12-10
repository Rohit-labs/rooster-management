import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { supabaseAdmin } from '@/lib/supabase-server';
import { revalidateRosterById, type RosterBundle } from '@/lib/roster-service';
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

const uuidSchema = z.string().uuid('Invalid leave ID.');

const dateSchema = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, 'Invalid date format. Expected YYYY-MM-DD.')
  .refine(isValidCalendarDate, 'Invalid calendar date.');

const updateLeaveSchema = z
  .object({
    start_date: dateSchema.optional(),
    end_date: dateSchema.optional(),
    leave_type: z
      .enum(['PLANNED_LEAVE', 'COMP_OFF', 'EMERGENCY_LEAVE'])
      .optional(),
    status: z
      .enum(['PENDING', 'APPROVED', 'REJECTED', 'CANCELLED'])
      .optional(),
    reason: z.string().max(1000).nullable().optional(),
  })
  .refine(
    (data) =>
      data.start_date !== undefined ||
      data.end_date !== undefined ||
      data.leave_type !== undefined ||
      data.status !== undefined ||
      data.reason !== undefined,
    'At least one updatable field must be provided.'
  );

export async function PATCH(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await context.params;
    const parsedId = uuidSchema.safeParse(id);

    if (!parsedId.success) {
      return NextResponse.json(
        { error: parsedId.error.issues[0]?.message ?? 'Invalid leave ID.' },
        { status: 400 }
      );
    }

    let rawBody: unknown;
    try {
      rawBody = await request.json();
    } catch {
      return NextResponse.json(
        { error: 'Invalid JSON request body.' },
        { status: 400 }
      );
    }

    const parsedBody = updateLeaveSchema.safeParse(rawBody);
    if (!parsedBody.success) {
      return NextResponse.json(
        {
          error:
            parsedBody.error.issues[0]?.message ?? 'Invalid leave payload.',
        },
        { status: 400 }
      );
    }

    const { data: existingData, error: fetchErr } = await supabaseAdmin
      .from('employee_leaves')
      .select('*')
      .eq('id', parsedId.data)
      .maybeSingle();

    if (fetchErr) {
      throw new Error(`Failed loading leave: ${fetchErr.message}`);
    }
    if (!existingData) {
      return NextResponse.json(
        { error: `Leave not found (${parsedId.data}).` },
        { status: 404 }
      );
    }

    const existing = existingData as EmployeeLeave;
    const patch = parsedBody.data;

    const nextStartDate = patch.start_date ?? existing.start_date;
    const nextEndDate = patch.end_date ?? existing.end_date;
    if (nextEndDate < nextStartDate) {
      return NextResponse.json(
        { error: 'end_date must be on or after start_date.' },
        { status: 400 }
      );
    }

    const nextLeaveType = patch.leave_type ?? existing.leave_type;
    const nextStatus = patch.status ?? existing.status;
    const nextReason =
      patch.reason !== undefined ? patch.reason : existing.reason;

    const { data: updatedData, error: updateErr } = await supabaseAdmin
      .from('employee_leaves')
      .update({
        start_date: nextStartDate,
        end_date: nextEndDate,
        leave_type: nextLeaveType,
        status: nextStatus,
        reason: nextReason,
      })
      .eq('id', existing.id)
      .select('*')
      .single();

    if (updateErr || !updatedData) {
      throw new Error(
        `Failed updating leave: ${updateErr?.message ?? 'Unknown error'}`
      );
    }

    const updated = updatedData as EmployeeLeave;
    const wasApproved = existing.status === 'APPROVED';
    const isApproved = updated.status === 'APPROVED';
    const revalidatedRosters: Record<string, RosterBundle> = {};

    if (wasApproved || isApproved) {
      const affectedMonths = new Set<string>();
      if (wasApproved) {
        for (const m of getMonthsInRange(existing.start_date, existing.end_date)) {
          affectedMonths.add(m);
        }
      }
      if (isApproved) {
        for (const m of getMonthsInRange(updated.start_date, updated.end_date)) {
          affectedMonths.add(m);
        }
      }

      const { data: existingRosters, error: rosterLookupErr } = await supabaseAdmin
        .from('rosters')
        .select('id, month')
        .in('month', Array.from(affectedMonths));

      if (rosterLookupErr) {
        throw new Error(
          `Failed checking affected rosters: ${rosterLookupErr.message}`
        );
      }

      const targetRosters = (existingRosters ?? []) as Array<{
        id: string;
        month: string;
      }>;

      if (targetRosters.length > 0) {
        let otherApprovedLeaves: EmployeeLeave[] = [];
        if (wasApproved) {
          const { data: otherData, error: otherErr } = await supabaseAdmin
            .from('employee_leaves')
            .select('*')
            .eq('employee_id', updated.employee_id)
            .eq('status', 'APPROVED')
            .neq('id', updated.id)
            .lte('start_date', existing.end_date)
            .gte('end_date', existing.start_date);

          if (otherErr) {
            throw new Error(
              `Failed checking overlapping leaves: ${otherErr.message}`
            );
          }
          otherApprovedLeaves = (otherData ?? []) as EmployeeLeave[];
        }

        for (const r of targetRosters) {
          if (wasApproved) {
            const { error: revertErr } = await supabaseAdmin
              .from('roster_entries')
              .update({
                status: 'WORKING',
                notes: null,
              })
              .eq('roster_id', r.id)
              .eq('employee_id', existing.employee_id)
              .eq('status', existing.leave_type)
              .gte('work_date', existing.start_date)
              .lte('work_date', existing.end_date);

            if (revertErr) {
              throw new Error(
                `Failed reverting old leave entries on roster ${r.month}: ${revertErr.message}`
              );
            }

            for (const other of otherApprovedLeaves) {
              const { error: reapplyErr } = await supabaseAdmin
                .from('roster_entries')
                .update({
                  status: other.leave_type,
                  backup_for_brand_id: null,
                  backup_for_process_id: null,
                  notes: other.reason,
                })
                .eq('roster_id', r.id)
                .eq('employee_id', other.employee_id)
                .gte('work_date', other.start_date)
                .lte('work_date', other.end_date);

              if (reapplyErr) {
                throw new Error(
                  `Failed re-applying overlapping leave on roster ${r.month}: ${reapplyErr.message}`
                );
              }
            }
          }

          if (isApproved) {
            const { error: applyErr } = await supabaseAdmin
              .from('roster_entries')
              .update({
                status: updated.leave_type,
                backup_for_brand_id: null,
                backup_for_process_id: null,
                notes: updated.reason,
              })
              .eq('roster_id', r.id)
              .eq('employee_id', updated.employee_id)
              .gte('work_date', updated.start_date)
              .lte('work_date', updated.end_date);

            if (applyErr) {
              throw new Error(
                `Failed applying updated leave on roster ${r.month}: ${applyErr.message}`
              );
            }
          }

          revalidatedRosters[r.month] = await revalidateRosterById(r.id);
        }
      }
    }

    return NextResponse.json({
      leave: updated,
      revalidatedMonths: Object.keys(revalidatedRosters),
      revalidatedRosters,
    });
  } catch (error) {
    const message =
      error instanceof Error ? error.message : 'Failed to update leave';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

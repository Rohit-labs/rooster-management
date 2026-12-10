import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { supabaseAdmin } from '@/lib/supabase-server';
import { revalidateRosterById, type RosterBundle } from '@/lib/roster-service';
import type { EmployeeAllocation } from '@/types/database';

export const dynamic = 'force-dynamic';

const allocationTypeEnum = z.enum(['PRIMARY', 'BACKUP']);

const listQuerySchema = z.object({
  employeeId: z.string().uuid('Invalid employeeId.').optional(),
  brandId: z.string().uuid('Invalid brandId.').optional(),
  processId: z.string().uuid('Invalid processId.').optional(),
  allocationType: allocationTypeEnum.optional(),
  activeOnly: z
    .enum(['true', 'false'])
    .optional()
    .transform((val) => val === 'true'),
});

const createAllocationSchema = z
  .object({
    employee_id: z.string().uuid('Invalid employee_id.'),
    brand_id: z.string().uuid('Invalid brand_id.'),
    process_id: z.string().uuid('Invalid process_id.'),
    allocation_type: allocationTypeEnum,
    backup_priority: z
      .number()
      .int('backup_priority must be an integer.')
      .min(1, 'backup_priority must be at least 1.')
      .max(10, 'backup_priority must be 10 or fewer.')
      .nullable()
      .optional(),
    is_active: z.boolean().optional().default(true),
  })
  .refine(
    (data) =>
      !(
        data.allocation_type === 'PRIMARY' &&
        data.backup_priority !== undefined &&
        data.backup_priority !== null
      ),
    {
      message: 'backup_priority must be null for PRIMARY allocations.',
      path: ['backup_priority'],
    }
  );

const updateAllocationSchema = z
  .object({
    id: z.string().uuid('Invalid allocation ID.'),
    allocation_type: allocationTypeEnum.optional(),
    backup_priority: z
      .number()
      .int('backup_priority must be an integer.')
      .min(1, 'backup_priority must be at least 1.')
      .max(10, 'backup_priority must be 10 or fewer.')
      .nullable()
      .optional(),
    is_active: z.boolean().optional(),
  })
  .refine(
    (data) =>
      data.allocation_type !== undefined ||
      data.backup_priority !== undefined ||
      data.is_active !== undefined,
    'At least one updatable field (allocation_type, backup_priority, or is_active) must be provided.'
  );

async function revalidateAllExistingRosters(): Promise<
  Record<string, RosterBundle>
> {
  const { data: rosters, error } = await supabaseAdmin
    .from('rosters')
    .select('id, month')
    .order('month', { ascending: true });

  if (error) {
    throw new Error(`Failed loading rosters for re-validation: ${error.message}`);
  }

  const revalidated: Record<string, RosterBundle> = {};
  for (const r of (rosters ?? []) as Array<{ id: string; month: string }>) {
    revalidated[r.month] = await revalidateRosterById(r.id);
  }
  return revalidated;
}

export async function GET(request: NextRequest) {
  try {
    const { searchParams } = new URL(request.url);

    const parsed = listQuerySchema.safeParse({
      employeeId: searchParams.get('employeeId') || undefined,
      brandId: searchParams.get('brandId') || undefined,
      processId: searchParams.get('processId') || undefined,
      allocationType: searchParams.get('allocationType') || undefined,
      activeOnly: searchParams.get('activeOnly') || undefined,
    });

    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message ?? 'Invalid query parameters.' },
        { status: 400 }
      );
    }

    let query = supabaseAdmin
      .from('employee_allocations')
      .select('*')
      .order('brand_id', { ascending: true })
      .order('process_id', { ascending: true })
      .order('allocation_type', { ascending: true });

    if (parsed.data.employeeId) {
      query = query.eq('employee_id', parsed.data.employeeId);
    }
    if (parsed.data.brandId) {
      query = query.eq('brand_id', parsed.data.brandId);
    }
    if (parsed.data.processId) {
      query = query.eq('process_id', parsed.data.processId);
    }
    if (parsed.data.allocationType) {
      query = query.eq('allocation_type', parsed.data.allocationType);
    }
    if (parsed.data.activeOnly) {
      query = query.eq('is_active', true);
    }

    const { data, error } = await query;
    if (error) {
      throw new Error(`Failed loading allocations: ${error.message}`);
    }

    const allocations = (data ?? []) as EmployeeAllocation[];
    return NextResponse.json({
      count: allocations.length,
      allocations,
    });
  } catch (error) {
    const message =
      error instanceof Error ? error.message : 'Failed to load allocations';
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

    const parsed = createAllocationSchema.safeParse(rawBody);
    if (!parsed.success) {
      return NextResponse.json(
        {
          error:
            parsed.error.issues[0]?.message ?? 'Invalid allocation payload.',
        },
        { status: 400 }
      );
    }

    const payload = parsed.data;
    const backupPriority =
      payload.allocation_type === 'PRIMARY'
        ? null
        : (payload.backup_priority ?? 1);

    const { data: insertedData, error: insertErr } = await supabaseAdmin
      .from('employee_allocations')
      .insert({
        employee_id: payload.employee_id,
        brand_id: payload.brand_id,
        process_id: payload.process_id,
        allocation_type: payload.allocation_type,
        backup_priority: backupPriority,
        is_active: payload.is_active,
      })
      .select('*')
      .single();

    if (insertErr || !insertedData) {
      if (
        insertErr?.code === '23505' ||
        insertErr?.message.includes('duplicate key')
      ) {
        return NextResponse.json(
          { error: 'This allocation already exists for the employee, brand, and process.' },
          { status: 409 }
        );
      }
      if (insertErr?.message.includes('violates foreign key constraint')) {
        return NextResponse.json(
          { error: 'Referenced employee_id, brand_id, or process_id does not exist.' },
          { status: 400 }
        );
      }
      throw new Error(
        `Failed creating allocation: ${insertErr?.message ?? 'Unknown error'}`
      );
    }

    const allocation = insertedData as EmployeeAllocation;
    const revalidatedRosters = await revalidateAllExistingRosters();

    return NextResponse.json(
      {
        allocation,
        revalidatedMonths: Object.keys(revalidatedRosters),
        revalidatedRosters,
      },
      { status: 201 }
    );
  } catch (error) {
    const message =
      error instanceof Error ? error.message : 'Failed to create allocation';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

export async function PATCH(request: NextRequest) {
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

    const parsed = updateAllocationSchema.safeParse(rawBody);
    if (!parsed.success) {
      return NextResponse.json(
        {
          error:
            parsed.error.issues[0]?.message ?? 'Invalid allocation update payload.',
        },
        { status: 400 }
      );
    }

    const patch = parsed.data;

    const { data: existingData, error: fetchErr } = await supabaseAdmin
      .from('employee_allocations')
      .select('*')
      .eq('id', patch.id)
      .maybeSingle();

    if (fetchErr) {
      throw new Error(`Failed loading allocation: ${fetchErr.message}`);
    }
    if (!existingData) {
      return NextResponse.json(
        { error: `Allocation not found (${patch.id}).` },
        { status: 404 }
      );
    }

    const existing = existingData as EmployeeAllocation;
    const nextAllocationType = patch.allocation_type ?? existing.allocation_type;

    if (
      nextAllocationType === 'PRIMARY' &&
      patch.backup_priority !== undefined &&
      patch.backup_priority !== null
    ) {
      return NextResponse.json(
        { error: 'backup_priority must be null for PRIMARY allocations.' },
        { status: 400 }
      );
    }

    if (nextAllocationType === 'BACKUP' && patch.backup_priority === null) {
      return NextResponse.json(
        { error: 'backup_priority cannot be null for BACKUP allocations.' },
        { status: 400 }
      );
    }

    const nextBackupPriority =
      nextAllocationType === 'PRIMARY'
        ? null
        : (patch.backup_priority ?? existing.backup_priority ?? 1);

    const { data: updatedData, error: updateErr } = await supabaseAdmin
      .from('employee_allocations')
      .update({
        allocation_type: nextAllocationType,
        backup_priority: nextBackupPriority,
        is_active: patch.is_active ?? existing.is_active,
      })
      .eq('id', existing.id)
      .select('*')
      .single();

    if (updateErr || !updatedData) {
      if (
        updateErr?.code === '23505' ||
        updateErr?.message.includes('duplicate key')
      ) {
        return NextResponse.json(
          { error: 'This allocation already exists for the employee, brand, and process.' },
          { status: 409 }
        );
      }
      throw new Error(
        `Failed updating allocation: ${updateErr?.message ?? 'Unknown error'}`
      );
    }

    const allocation = updatedData as EmployeeAllocation;
    const revalidatedRosters = await revalidateAllExistingRosters();

    return NextResponse.json({
      allocation,
      revalidatedMonths: Object.keys(revalidatedRosters),
      revalidatedRosters,
    });
  } catch (error) {
    const message =
      error instanceof Error ? error.message : 'Failed to update allocation';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

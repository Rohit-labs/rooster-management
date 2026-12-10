import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { updateRosterEntryAndRevalidate } from '@/lib/roster-service';

export const dynamic = 'force-dynamic';

const uuidSchema = z.string().uuid('Invalid roster entry ID.');

const updateEntrySchema = z
  .object({
    status: z
      .enum([
        'WORKING',
        'WEEKLY_OFF',
        'PUBLIC_HOLIDAY',
        'PLANNED_LEAVE',
        'COMP_OFF',
        'EMERGENCY_LEAVE',
      ])
      .optional(),
    backup_for_brand_id: z.string().uuid('Invalid brand ID.').nullable().optional(),
    backup_for_process_id: z
      .string()
      .uuid('Invalid process ID.')
      .nullable()
      .optional(),
    notes: z.string().max(1000).nullable().optional(),
    is_manual_override: z.boolean().optional(),
  })
  .refine(
    (data) =>
      data.status !== undefined ||
      data.backup_for_brand_id !== undefined ||
      data.backup_for_process_id !== undefined ||
      data.notes !== undefined ||
      data.is_manual_override !== undefined,
    'At least one updatable field must be provided.'
  )
  .refine(
    (data) =>
      !(data.backup_for_process_id && data.backup_for_brand_id === null),
    'Cannot set backup_for_process_id when backup_for_brand_id is null.'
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
        { error: parsedId.error.issues[0]?.message ?? 'Invalid entry ID.' },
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

    const parsedBody = updateEntrySchema.safeParse(rawBody);
    if (!parsedBody.success) {
      return NextResponse.json(
        {
          error:
            parsedBody.error.issues[0]?.message ?? 'Invalid request payload.',
        },
        { status: 400 }
      );
    }

    const { entry, bundle } = await updateRosterEntryAndRevalidate(
      parsedId.data,
      parsedBody.data
    );

    return NextResponse.json({
      entry,
      month: bundle.roster.month,
      roster: bundle.roster,
      entries: bundle.entries,
      conflicts: bundle.conflicts,
      summary: bundle.summary,
    });
  } catch (error) {
    const message =
      error instanceof Error ? error.message : 'Failed to update roster entry';

    if (message.startsWith('Roster entry not found')) {
      return NextResponse.json({ error: message }, { status: 404 });
    }
    if (message.includes('violates foreign key constraint')) {
      return NextResponse.json(
        { error: 'Referenced brand or process ID does not exist.' },
        { status: 400 }
      );
    }

    return NextResponse.json({ error: message }, { status: 500 });
  }
}

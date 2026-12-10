import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { supabaseAdmin } from '@/lib/supabase-server';
import { revalidateRosterById, type RosterBundle } from '@/lib/roster-service';
import type { BrandProcessRule } from '@/types/database';

export const dynamic = 'force-dynamic';

const uuidSchema = z.string().uuid('Invalid rule ID.');

const operatingCalendarEnum = z.enum([
  '365_DAYS',
  'DAILY_EXCEPT_HOLIDAYS',
  'NO_SUNDAYS_OR_HOLIDAYS',
]);

const requiredShiftEnum = z.enum(['DAY', 'EVENING', 'ANY']);

const dayOverridesSchema = z
  .record(
    z.string(),
    z
      .number()
      .int('Override headcount must be an integer.')
      .min(1, 'Override headcount must be at least 1.')
      .max(50, 'Override headcount must be 50 or fewer.')
  )
  .refine(
    (obj) => Object.keys(obj).every((k) => /^[0-6]$/.test(k)),
    'day_of_week_overrides keys must be day numbers "0" (Sun) through "6" (Sat).'
  );

const updateRuleSchema = z
  .object({
    operating_calendar: operatingCalendarEnum.optional(),
    default_min_staff: z
      .number()
      .int('default_min_staff must be an integer.')
      .min(1, 'default_min_staff must be at least 1.')
      .max(50, 'default_min_staff must be 50 or fewer.')
      .optional(),
    day_of_week_overrides: dayOverridesSchema.optional(),
    required_shift: requiredShiftEnum.optional(),
    is_active: z.boolean().optional(),
  })
  .refine(
    (data) =>
      data.operating_calendar !== undefined ||
      data.default_min_staff !== undefined ||
      data.day_of_week_overrides !== undefined ||
      data.required_shift !== undefined ||
      data.is_active !== undefined,
    'At least one updatable field must be provided.'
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

export async function PATCH(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await context.params;
    const parsedId = uuidSchema.safeParse(id);

    if (!parsedId.success) {
      return NextResponse.json(
        { error: parsedId.error.issues[0]?.message ?? 'Invalid rule ID.' },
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

    const parsedBody = updateRuleSchema.safeParse(rawBody);
    if (!parsedBody.success) {
      return NextResponse.json(
        { error: parsedBody.error.issues[0]?.message ?? 'Invalid rule payload.' },
        { status: 400 }
      );
    }

    const { data: existingData, error: fetchErr } = await supabaseAdmin
      .from('brand_process_rules')
      .select('*')
      .eq('id', parsedId.data)
      .maybeSingle();

    if (fetchErr) {
      throw new Error(`Failed loading rule: ${fetchErr.message}`);
    }
    if (!existingData) {
      return NextResponse.json(
        { error: `Rule not found (${parsedId.data}).` },
        { status: 404 }
      );
    }

    const existing = existingData as BrandProcessRule;
    const patch = parsedBody.data;

    const { data: updatedData, error: updateErr } = await supabaseAdmin
      .from('brand_process_rules')
      .update({
        operating_calendar: patch.operating_calendar ?? existing.operating_calendar,
        default_min_staff: patch.default_min_staff ?? existing.default_min_staff,
        day_of_week_overrides:
          patch.day_of_week_overrides ?? existing.day_of_week_overrides,
        required_shift: patch.required_shift ?? existing.required_shift,
        is_active: patch.is_active ?? existing.is_active,
      })
      .eq('id', existing.id)
      .select('*')
      .single();

    if (updateErr || !updatedData) {
      throw new Error(
        `Failed updating rule: ${updateErr?.message ?? 'Unknown error'}`
      );
    }

    const rule = updatedData as BrandProcessRule;
    const revalidatedRosters = await revalidateAllExistingRosters();

    return NextResponse.json({
      rule,
      revalidatedMonths: Object.keys(revalidatedRosters),
      revalidatedRosters,
    });
  } catch (error) {
    const message =
      error instanceof Error ? error.message : 'Failed to update rule';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

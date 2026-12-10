import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { supabaseAdmin } from '@/lib/supabase-server';
import { revalidateRosterById, type RosterBundle } from '@/lib/roster-service';
import type { BrandProcessRule } from '@/types/database';

export const dynamic = 'force-dynamic';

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

const listQuerySchema = z.object({
  brandId: z.string().uuid('Invalid brandId.').optional(),
  processId: z.string().uuid('Invalid processId.').optional(),
  activeOnly: z
    .enum(['true', 'false'])
    .optional()
    .transform((val) => val === 'true'),
});

const createRuleSchema = z.object({
  brand_id: z.string().uuid('Invalid brand_id.'),
  process_id: z.string().uuid('Invalid process_id.'),
  operating_calendar: operatingCalendarEnum,
  default_min_staff: z
    .number()
    .int('default_min_staff must be an integer.')
    .min(1, 'default_min_staff must be at least 1.')
    .max(50, 'default_min_staff must be 50 or fewer.'),
  day_of_week_overrides: dayOverridesSchema.optional().default({}),
  required_shift: requiredShiftEnum.optional().default('ANY'),
  is_active: z.boolean().optional().default(true),
});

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
      brandId: searchParams.get('brandId') || undefined,
      processId: searchParams.get('processId') || undefined,
      activeOnly: searchParams.get('activeOnly') || undefined,
    });

    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message ?? 'Invalid query parameters.' },
        { status: 400 }
      );
    }

    let query = supabaseAdmin
      .from('brand_process_rules')
      .select('*')
      .order('brand_id', { ascending: true })
      .order('process_id', { ascending: true });

    if (parsed.data.brandId) {
      query = query.eq('brand_id', parsed.data.brandId);
    }
    if (parsed.data.processId) {
      query = query.eq('process_id', parsed.data.processId);
    }
    if (parsed.data.activeOnly) {
      query = query.eq('is_active', true);
    }

    const { data, error } = await query;
    if (error) {
      throw new Error(`Failed loading brand_process_rules: ${error.message}`);
    }

    const rules = (data ?? []) as BrandProcessRule[];
    return NextResponse.json({
      count: rules.length,
      rules,
    });
  } catch (error) {
    const message =
      error instanceof Error ? error.message : 'Failed to load rules';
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

    const parsed = createRuleSchema.safeParse(rawBody);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message ?? 'Invalid rule payload.' },
        { status: 400 }
      );
    }

    const payload = parsed.data;

    const { data: insertedData, error: insertErr } = await supabaseAdmin
      .from('brand_process_rules')
      .insert({
        brand_id: payload.brand_id,
        process_id: payload.process_id,
        operating_calendar: payload.operating_calendar,
        default_min_staff: payload.default_min_staff,
        day_of_week_overrides: payload.day_of_week_overrides,
        required_shift: payload.required_shift,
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
          { error: 'A rule for this brand and process already exists.' },
          { status: 409 }
        );
      }
      if (insertErr?.message.includes('violates foreign key constraint')) {
        return NextResponse.json(
          { error: 'Referenced brand_id or process_id does not exist.' },
          { status: 400 }
        );
      }
      throw new Error(
        `Failed creating rule: ${insertErr?.message ?? 'Unknown error'}`
      );
    }

    const rule = insertedData as BrandProcessRule;
    const revalidatedRosters = await revalidateAllExistingRosters();

    return NextResponse.json(
      {
        rule,
        revalidatedMonths: Object.keys(revalidatedRosters),
        revalidatedRosters,
      },
      { status: 201 }
    );
  } catch (error) {
    const message =
      error instanceof Error ? error.message : 'Failed to create rule';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { supabaseAdmin } from '@/lib/supabase-server';
import {
  revalidateRosterByMonth,
  type RosterBundle,
} from '@/lib/roster-service';
import { getMonthDates } from '@/lib/scheduler/demand';
import type { PublicHoliday } from '@/types/database';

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

const listQuerySchema = z.object({
  month: monthSchema.optional(),
  year: z
    .string()
    .regex(/^\d{4}$/, 'Invalid year format. Expected YYYY.')
    .optional(),
  activeOnly: z
    .enum(['true', 'false'])
    .optional()
    .transform((val) => val === 'true'),
});

const createHolidaySchema = z.object({
  holiday_date: dateSchema,
  name: z
    .string()
    .trim()
    .min(1, 'Holiday name is required.')
    .max(200, 'Holiday name must be 200 characters or fewer.'),
  is_active: z.boolean().optional().default(true),
});

const updateHolidaySchema = z
  .object({
    id: z.string().uuid('Invalid holiday ID.'),
    holiday_date: dateSchema.optional(),
    name: z
      .string()
      .trim()
      .min(1, 'Holiday name cannot be empty.')
      .max(200, 'Holiday name must be 200 characters or fewer.')
      .optional(),
    is_active: z.boolean().optional(),
  })
  .refine(
    (data) =>
      data.holiday_date !== undefined ||
      data.name !== undefined ||
      data.is_active !== undefined,
    'At least one updatable field (holiday_date, name, or is_active) must be provided.'
  );

export async function GET(request: NextRequest) {
  try {
    const { searchParams } = new URL(request.url);

    const parsed = listQuerySchema.safeParse({
      month: searchParams.get('month') || undefined,
      year: searchParams.get('year') || undefined,
      activeOnly: searchParams.get('activeOnly') || undefined,
    });

    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message ?? 'Invalid query parameters.' },
        { status: 400 }
      );
    }

    let query = supabaseAdmin
      .from('public_holidays')
      .select('*')
      .order('holiday_date', { ascending: true });

    if (parsed.data.activeOnly) {
      query = query.eq('is_active', true);
    }

    if (parsed.data.month) {
      const dates = getMonthDates(parsed.data.month);
      query = query
        .gte('holiday_date', dates[0])
        .lte('holiday_date', dates[dates.length - 1]);
    } else if (parsed.data.year) {
      query = query
        .gte('holiday_date', `${parsed.data.year}-01-01`)
        .lte('holiday_date', `${parsed.data.year}-12-31`);
    }

    const { data, error } = await query;
    if (error) {
      throw new Error(`Failed loading public holidays: ${error.message}`);
    }

    const holidays = (data ?? []) as PublicHoliday[];
    return NextResponse.json({
      count: holidays.length,
      holidays,
    });
  } catch (error) {
    const message =
      error instanceof Error ? error.message : 'Failed to load public holidays';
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

    const parsed = createHolidaySchema.safeParse(rawBody);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message ?? 'Invalid holiday payload.' },
        { status: 400 }
      );
    }

    const { holiday_date, name, is_active } = parsed.data;

    const { data: insertedData, error: insertErr } = await supabaseAdmin
      .from('public_holidays')
      .insert({ holiday_date, name, is_active })
      .select('*')
      .single();

    if (insertErr || !insertedData) {
      if (
        insertErr?.code === '23505' ||
        insertErr?.message.includes('duplicate key')
      ) {
        return NextResponse.json(
          { error: `A public holiday already exists on ${holiday_date}.` },
          { status: 409 }
        );
      }
      throw new Error(
        `Failed creating public holiday: ${insertErr?.message ?? 'Unknown error'}`
      );
    }

    const holiday = insertedData as PublicHoliday;
    const month = holiday.holiday_date.slice(0, 7);
    const revalidatedRosters: Record<string, RosterBundle> = {};

    const bundle = await revalidateRosterByMonth(month);
    if (bundle) {
      revalidatedRosters[month] = bundle;
    }

    return NextResponse.json(
      {
        holiday,
        revalidatedMonths: Object.keys(revalidatedRosters),
        revalidatedRosters,
      },
      { status: 201 }
    );
  } catch (error) {
    const message =
      error instanceof Error ? error.message : 'Failed to create public holiday';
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

    const parsed = updateHolidaySchema.safeParse(rawBody);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message ?? 'Invalid holiday update payload.' },
        { status: 400 }
      );
    }

    const { id, holiday_date, name, is_active } = parsed.data;

    const { data: existingData, error: fetchErr } = await supabaseAdmin
      .from('public_holidays')
      .select('*')
      .eq('id', id)
      .maybeSingle();

    if (fetchErr) {
      throw new Error(`Failed loading public holiday: ${fetchErr.message}`);
    }
    if (!existingData) {
      return NextResponse.json(
        { error: `Public holiday not found (${id}).` },
        { status: 404 }
      );
    }

    const existing = existingData as PublicHoliday;

    const { data: updatedData, error: updateErr } = await supabaseAdmin
      .from('public_holidays')
      .update({
        holiday_date: holiday_date ?? existing.holiday_date,
        name: name ?? existing.name,
        is_active: is_active ?? existing.is_active,
      })
      .eq('id', id)
      .select('*')
      .single();

    if (updateErr || !updatedData) {
      if (
        updateErr?.code === '23505' ||
        updateErr?.message.includes('duplicate key')
      ) {
        return NextResponse.json(
          { error: `A public holiday already exists on ${holiday_date}.` },
          { status: 409 }
        );
      }
      throw new Error(
        `Failed updating public holiday: ${updateErr?.message ?? 'Unknown error'}`
      );
    }

    const updated = updatedData as PublicHoliday;
    const affectedMonths = new Set<string>([
      existing.holiday_date.slice(0, 7),
      updated.holiday_date.slice(0, 7),
    ]);

    const revalidatedRosters: Record<string, RosterBundle> = {};
    for (const month of affectedMonths) {
      const bundle = await revalidateRosterByMonth(month);
      if (bundle) {
        revalidatedRosters[month] = bundle;
      }
    }

    return NextResponse.json({
      holiday: updated,
      revalidatedMonths: Object.keys(revalidatedRosters),
      revalidatedRosters,
    });
  } catch (error) {
    const message =
      error instanceof Error ? error.message : 'Failed to update public holiday';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

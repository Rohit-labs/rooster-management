import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { getRosterByMonth } from '@/lib/roster-service';

export const dynamic = 'force-dynamic';

const monthSchema = z
  .string()
  .regex(/^\d{4}-\d{2}$/, 'Invalid month format. Expected YYYY-MM.')
  .refine((val) => {
    const monthNum = Number(val.slice(5, 7));
    return monthNum >= 1 && monthNum <= 12;
  }, 'Invalid month value. Month must be between 01 and 12.');

export async function GET(
  _request: NextRequest,
  context: { params: Promise<{ month: string }> }
) {
  try {
    const { month } = await context.params;
    const parsed = monthSchema.safeParse(month);

    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message ?? 'Invalid month format.' },
        { status: 400 }
      );
    }

    const bundle = await getRosterByMonth(parsed.data);

    if (!bundle) {
      return NextResponse.json({
        exists: false,
        month: parsed.data,
        roster: null,
        entries: [],
        conflicts: [],
        summary: null,
      });
    }

    return NextResponse.json({
      exists: true,
      month: parsed.data,
      ...bundle,
    });
  } catch (error) {
    const message =
      error instanceof Error ? error.message : 'Failed to load monthly roster';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

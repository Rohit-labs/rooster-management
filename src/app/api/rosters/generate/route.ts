import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { generateAndSaveRoster } from '@/lib/roster-service';

export const dynamic = 'force-dynamic';

const generateSchema = z.object({
  month: z
    .string()
    .regex(/^\d{4}-\d{2}$/, 'Invalid month format. Expected YYYY-MM.')
    .refine((val) => {
      const monthNum = Number(val.slice(5, 7));
      return monthNum >= 1 && monthNum <= 12;
    }, 'Invalid month value. Month must be between 01 and 12.'),
  preserveManualOverrides: z.boolean().optional().default(false),
  notes: z.string().max(1000).nullable().optional(),
});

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

    const parsed = generateSchema.safeParse(rawBody);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message ?? 'Invalid request payload.' },
        { status: 400 }
      );
    }

    const { month, preserveManualOverrides, notes } = parsed.data;
    const bundle = await generateAndSaveRoster(month, {
      preserveManualOverrides,
      notes,
    });

    return NextResponse.json({
      exists: true,
      month,
      ...bundle,
    });
  } catch (error) {
    const message =
      error instanceof Error ? error.message : 'Failed to generate monthly roster';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

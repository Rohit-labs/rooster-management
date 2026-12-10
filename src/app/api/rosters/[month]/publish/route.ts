import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { supabaseAdmin } from '@/lib/supabase-server';
import { revalidateRosterByMonth } from '@/lib/roster-service';
import type { Roster } from '@/types/database';

export const dynamic = 'force-dynamic';

const monthSchema = z
  .string()
  .regex(/^\d{4}-\d{2}$/, 'Invalid month format. Expected YYYY-MM.')
  .refine((val) => {
    const monthNum = Number(val.slice(5, 7));
    return monthNum >= 1 && monthNum <= 12;
  }, 'Invalid month value. Month must be between 01 and 12.');

const publishSchema = z.object({
  status: z.enum(['PUBLISHED', 'DRAFT']).optional().default('PUBLISHED'),
  force: z.boolean().optional().default(false),
});

export async function PATCH(
  request: NextRequest,
  context: { params: Promise<{ month: string }> }
) {
  try {
    const { month } = await context.params;
    const parsedMonth = monthSchema.safeParse(month);

    if (!parsedMonth.success) {
      return NextResponse.json(
        { error: parsedMonth.error.issues[0]?.message ?? 'Invalid month.' },
        { status: 400 }
      );
    }

    let rawBody: unknown = {};
    const text = await request.text();
    if (text.trim().length > 0) {
      try {
        rawBody = JSON.parse(text);
      } catch {
        return NextResponse.json(
          { error: 'Invalid JSON request body.' },
          { status: 400 }
        );
      }
    }

    const parsedBody = publishSchema.safeParse(rawBody);
    if (!parsedBody.success) {
      return NextResponse.json(
        {
          error:
            parsedBody.error.issues[0]?.message ?? 'Invalid request payload.',
        },
        { status: 400 }
      );
    }

    const bundle = await revalidateRosterByMonth(parsedMonth.data);
    if (!bundle) {
      return NextResponse.json(
        { error: `No roster found for ${parsedMonth.data}. Generate it first.` },
        { status: 404 }
      );
    }

    const { status, force } = parsedBody.data;

    if (status === 'PUBLISHED' && !force && bundle.summary.critical > 0) {
      return NextResponse.json(
        {
          error: `Cannot publish roster with ${bundle.summary.critical} unresolved CRITICAL conflict(s). Resolve them first or pass force: true.`,
          summary: bundle.summary,
        },
        { status: 409 }
      );
    }

    const publishedAt =
      status === 'PUBLISHED' ? new Date().toISOString() : null;

    const { data: updatedRosterData, error: updateErr } = await supabaseAdmin
      .from('rosters')
      .update({
        status,
        published_at: publishedAt,
      })
      .eq('id', bundle.roster.id)
      .select('*')
      .single();

    if (updateErr || !updatedRosterData) {
      throw new Error(
        `Failed updating roster status: ${updateErr?.message ?? 'Unknown error'}`
      );
    }

    return NextResponse.json({
      exists: true,
      month: parsedMonth.data,
      roster: updatedRosterData as Roster,
      entries: bundle.entries,
      conflicts: bundle.conflicts,
      summary: bundle.summary,
    });
  } catch (error) {
    const message =
      error instanceof Error ? error.message : 'Failed to update roster status';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

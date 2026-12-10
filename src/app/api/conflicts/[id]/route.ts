import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { supabaseAdmin } from '@/lib/supabase-server';
import { buildConflictSummary } from '@/lib/roster-service';
import type { RosterConflict } from '@/types/database';

export const dynamic = 'force-dynamic';

const uuidSchema = z.string().uuid('Invalid conflict ID.');

const updateConflictSchema = z.object({
  is_acknowledged: z.boolean(),
});

export async function PATCH(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await context.params;
    const parsedId = uuidSchema.safeParse(id);

    if (!parsedId.success) {
      return NextResponse.json(
        { error: parsedId.error.issues[0]?.message ?? 'Invalid conflict ID.' },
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

    const parsedBody = updateConflictSchema.safeParse(rawBody);
    if (!parsedBody.success) {
      return NextResponse.json(
        {
          error:
            parsedBody.error.issues[0]?.message ?? 'Invalid request payload.',
        },
        { status: 400 }
      );
    }

    const { data: existingData, error: fetchErr } = await supabaseAdmin
      .from('roster_conflicts')
      .select('*')
      .eq('id', parsedId.data)
      .maybeSingle();

    if (fetchErr) {
      throw new Error(`Failed loading conflict: ${fetchErr.message}`);
    }

    if (!existingData) {
      return NextResponse.json(
        { error: `Conflict not found (${parsedId.data}).` },
        { status: 404 }
      );
    }

    const existing = existingData as RosterConflict;
    if (existing.severity !== 'WARNING') {
      return NextResponse.json(
        {
          error:
            'Only WARNING conflicts can be acknowledged. CRITICAL conflicts must be resolved.',
        },
        { status: 400 }
      );
    }

    const { data: updatedData, error: updateErr } = await supabaseAdmin
      .from('roster_conflicts')
      .update({ is_acknowledged: parsedBody.data.is_acknowledged })
      .eq('id', parsedId.data)
      .select('*')
      .single();

    if (updateErr || !updatedData) {
      throw new Error(
        `Failed updating conflict: ${updateErr?.message ?? 'Unknown error'}`
      );
    }

    const updated = updatedData as RosterConflict;

    const { data: allConflicts, error: listErr } = await supabaseAdmin
      .from('roster_conflicts')
      .select('severity, conflict_type, is_acknowledged')
      .eq('roster_id', updated.roster_id);

    if (listErr) {
      throw new Error(`Failed refreshing conflict summary: ${listErr.message}`);
    }

    const summary = buildConflictSummary(
      (allConflicts ?? []) as Array<
        Pick<RosterConflict, 'severity' | 'conflict_type' | 'is_acknowledged'>
      >
    );

    return NextResponse.json({
      conflict: updated,
      summary,
    });
  } catch (error) {
    const message =
      error instanceof Error ? error.message : 'Failed to update conflict';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { supabaseAdmin } from '@/lib/supabase-server';
import { loadSchedulerInput } from '@/lib/roster-service';

export const dynamic = 'force-dynamic';

const optionalNullableString = (maxLen: number) =>
  z
    .string()
    .trim()
    .max(maxLen)
    .nullable()
    .optional()
    .transform((val) => (val && val.length > 0 ? val : null));

const optionalNullableUuid = z
  .union([z.string().trim().uuid('Invalid UUID.'), z.literal('')])
  .nullable()
  .optional()
  .transform((val) => (val && val.length > 0 ? val : null));

const createMasterEntitySchema = z.discriminatedUnion('entity', [
  z.object({
    entity: z.literal('pod'),
    code: z.string().trim().min(1, 'Pod code is required.').max(30),
    name: z.string().trim().min(1, 'Pod name is required.').max(120),
    vertical: optionalNullableString(120),
    pod_lead_id: optionalNullableUuid,
  }),
  z.object({
    entity: z.literal('brand'),
    pod_id: z.string().trim().uuid('Invalid pod_id.'),
    brand_code: z.string().trim().min(1, 'Brand code is required.').max(30),
    name: z.string().trim().min(1, 'Brand name is required.').max(120),
    category: optionalNullableString(120),
    is_active: z.boolean().optional().default(true),
  }),
  z.object({
    entity: z.literal('process'),
    code: z.string().trim().min(1, 'Process code is required.').max(30),
    name: z.string().trim().min(1, 'Process name is required.').max(120),
    description: optionalNullableString(400),
    is_active: z.boolean().optional().default(true),
  }),
]);

export async function GET() {
  try {
    const data = await loadSchedulerInput('1970-01');

    return NextResponse.json({
      pods: data.pods,
      processes: data.processes,
      employees: data.employees,
      skills: data.skills,
      brands: data.brands,
      rules: data.rules,
      allocations: data.allocations,
      holidays: data.holidays,
      leaves: data.leaves,
    });
  } catch (error) {
    const message =
      error instanceof Error ? error.message : 'Failed to load master data';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

export async function POST(request: NextRequest) {
  let rawBody: unknown;
  try {
    rawBody = await request.json();
  } catch {
    return NextResponse.json(
      { error: 'Invalid JSON request body.' },
      { status: 400 }
    );
  }

  const parsed = createMasterEntitySchema.safeParse(rawBody);
  if (!parsed.success) {
    return NextResponse.json(
      {
        error:
          parsed.error.issues[0]?.message ?? 'Invalid master entity payload.',
      },
      { status: 400 }
    );
  }

  const payload = parsed.data;

  try {
    if (payload.entity === 'pod') {
      const { data, error } = await supabaseAdmin
        .from('pods')
        .insert({
          code: payload.code.toUpperCase(),
          name: payload.name,
          vertical: payload.vertical ?? null,
          pod_lead_id: payload.pod_lead_id ?? null,
        })
        .select('*')
        .single();

      if (error) {
        const status =
          error.code === '23505' || error.message.includes('duplicate key')
            ? 409
            : 400;
        return NextResponse.json({ error: error.message }, { status });
      }
      return NextResponse.json({ pod: data }, { status: 201 });
    }

    if (payload.entity === 'brand') {
      const { data, error } = await supabaseAdmin
        .from('brands')
        .insert({
          pod_id: payload.pod_id,
          brand_code: payload.brand_code.toUpperCase(),
          name: payload.name,
          category: payload.category ?? null,
          is_active: payload.is_active,
        })
        .select('*')
        .single();

      if (error) {
        const status =
          error.code === '23505' || error.message.includes('duplicate key')
            ? 409
            : 400;
        return NextResponse.json({ error: error.message }, { status });
      }
      return NextResponse.json({ brand: data }, { status: 201 });
    }

    const { data, error } = await supabaseAdmin
      .from('processes')
      .insert({
        code: payload.code.toUpperCase(),
        name: payload.name,
        description: payload.description ?? null,
        is_active: payload.is_active,
      })
      .select('*')
      .single();

    if (error) {
      const status =
        error.code === '23505' || error.message.includes('duplicate key')
          ? 409
          : 400;
      return NextResponse.json({ error: error.message }, { status });
    }
    return NextResponse.json({ process: data }, { status: 201 });
  } catch (error) {
    const message =
      error instanceof Error ? error.message : 'Failed to create master record.';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

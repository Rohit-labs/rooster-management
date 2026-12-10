import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { getBackupSuggestionsForRoster } from '@/lib/roster-service';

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

const querySchema = z.object({
  brandId: z.string().uuid('Invalid brandId. Expected a valid UUID.'),
  processId: z
    .string()
    .uuid('Invalid processId. Expected a valid UUID.')
    .nullable()
    .optional(),
  workDate: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, 'Invalid workDate format. Expected YYYY-MM-DD.')
    .refine(isValidCalendarDate, 'Invalid calendar date for workDate.'),
  includeOverlapping: z
    .enum(['true', 'false'])
    .optional()
    .transform((val) => val === 'true'),
});

export async function GET(request: NextRequest) {
  try {
    const { searchParams } = new URL(request.url);

    const rawProcessId = searchParams.get('processId');
    const rawIncludeOverlapping = searchParams.get('includeOverlapping');

    const parsed = querySchema.safeParse({
      brandId: searchParams.get('brandId') ?? '',
      processId: rawProcessId && rawProcessId.trim() !== '' ? rawProcessId : null,
      workDate: searchParams.get('workDate') ?? '',
      includeOverlapping: rawIncludeOverlapping ?? undefined,
    });

    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message ?? 'Invalid query parameters.' },
        { status: 400 }
      );
    }

    const { brandId, processId, workDate, includeOverlapping } = parsed.data;
    const month = workDate.slice(0, 7);

    const candidates = await getBackupSuggestionsForRoster(month, {
      brandId,
      processId: processId ?? null,
      workDate,
      includeOverlapping,
    });

    return NextResponse.json({
      month,
      brandId,
      processId: processId ?? null,
      workDate,
      includeOverlapping,
      count: candidates.length,
      candidates,
    });
  } catch (error) {
    const message =
      error instanceof Error ? error.message : 'Failed to suggest backups';

    if (message.startsWith('No roster generated yet')) {
      return NextResponse.json({ error: message }, { status: 404 });
    }

    return NextResponse.json({ error: message }, { status: 500 });
  }
}

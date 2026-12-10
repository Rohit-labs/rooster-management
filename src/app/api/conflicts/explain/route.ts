import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';

export const dynamic = 'force-dynamic';

const GROQ_CHAT_URL = 'https://api.groq.com/openai/v1/chat/completions';
const DEFAULT_GROQ_MODEL = 'openai/gpt-oss-120b';

const explainRequestSchema = z.object({
  conflict: z.object({
    id: z.string().optional(),
    conflict_type: z.string().min(1),
    severity: z.enum(['CRITICAL', 'WARNING']),
    conflict_date: z.string().min(1),
    message: z.string().min(1),
    suggested_action: z.string().nullable().optional(),
  }),
  context: z
    .object({
      month: z.string().optional(),
      brandName: z.string().nullable().optional(),
      processCode: z.string().nullable().optional(),
      employeeName: z.string().nullable().optional(),
      topCandidates: z
        .array(
          z.object({
            emp_code: z.string(),
            full_name: z.string(),
            tier: z.number(),
            score: z.number(),
            reasons: z.array(z.string()),
          })
        )
        .max(5)
        .optional(),
    })
    .optional(),
});

interface ExplanationResult {
  source: 'groq' | 'fallback';
  model: string | null;
  explanation: string;
  recommendedAction: string;
}

function buildFallbackExplanation(
  conflict: z.infer<typeof explainRequestSchema>['conflict'],
  context?: z.infer<typeof explainRequestSchema>['context']
): ExplanationResult {
  const scopeParts = [
    context?.brandName ? `Brand: ${context.brandName}` : null,
    context?.processCode ? `Process: ${context.processCode}` : null,
    context?.employeeName ? `Employee: ${context.employeeName}` : null,
    `Date: ${conflict.conflict_date}`,
  ].filter(Boolean);

  const topCand = context?.topCandidates?.[0];
  const recommendedAction =
    conflict.suggested_action?.trim() ||
    (topCand
      ? `Assign ${topCand.full_name} (${topCand.emp_code}, Tier ${topCand.tier}, score ${topCand.score}) as backup for this date.`
      : 'Review eligible backup staff or adjust working/leave status and re-validate.');

  return {
    source: 'fallback',
    model: null,
    explanation: `${conflict.message}${
      scopeParts.length > 0 ? ` (${scopeParts.join(' • ')})` : ''
    }`,
    recommendedAction,
  };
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

  const parsed = explainRequestSchema.safeParse(rawBody);
  if (!parsed.success) {
    return NextResponse.json(
      {
        error:
          parsed.error.issues[0]?.message ?? 'Invalid conflict explanation payload.',
      },
      { status: 400 }
    );
  }

  const { conflict, context } = parsed.data;
  const fallback = buildFallbackExplanation(conflict, context);
  const apiKey = process.env.GROQ_API_KEY?.trim();

  if (!apiKey) {
    return NextResponse.json({
      ...fallback,
      note: 'GROQ_API_KEY not configured; showing deterministic explanation.',
    });
  }

  const model = process.env.GROQ_MODEL?.trim() || DEFAULT_GROQ_MODEL;

  try {
    const res = await fetch(GROQ_CHAT_URL, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        model,
        temperature: 0.2,
        response_format: { type: 'json_object' },
        messages: [
          {
            role: 'system',
            content:
              'You are an operations scheduling assistant for Smart Roster. Explain the given deterministic scheduling conflict concisely (2-3 sentences) and provide one concrete recommendedAction based strictly on the provided facts and backup candidates. Never invent counts, dates, or names not in the input. Respond only as JSON with keys "explanation" and "recommendedAction".',
          },
          {
            role: 'user',
            content: JSON.stringify({ conflict, context: context ?? {} }),
          },
        ],
      }),
    });

    if (!res.ok) {
      return NextResponse.json({
        ...fallback,
        note: `Groq API returned ${res.status}; showing deterministic explanation.`,
      });
    }

    const data = (await res.json()) as {
      choices?: Array<{ message?: { content?: string } }>;
    };
    const rawContent = data.choices?.[0]?.message?.content?.trim();
    if (!rawContent) {
      return NextResponse.json(fallback);
    }

    const jsonMatch = rawContent.match(/\{[\s\S]*\}/);
    if (!jsonMatch) {
      return NextResponse.json({
        source: 'groq',
        model,
        explanation: rawContent,
        recommendedAction: fallback.recommendedAction,
      });
    }

    const parsedAi = JSON.parse(jsonMatch[0]) as {
      explanation?: unknown;
      recommendedAction?: unknown;
    };

    return NextResponse.json({
      source: 'groq',
      model,
      explanation:
        typeof parsedAi.explanation === 'string' && parsedAi.explanation.trim()
          ? parsedAi.explanation.trim()
          : fallback.explanation,
      recommendedAction:
        typeof parsedAi.recommendedAction === 'string' &&
        parsedAi.recommendedAction.trim()
          ? parsedAi.recommendedAction.trim()
          : fallback.recommendedAction,
    });
  } catch {
    return NextResponse.json({
      ...fallback,
      note: 'Groq request failed; showing deterministic explanation.',
    });
  }
}

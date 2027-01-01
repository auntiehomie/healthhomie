import type { VercelResponse } from "@vercel/node";
import { getSql } from "./db";

/**
 * Daily AI allowance per account. Sign-up can be open to anyone, and every AI call costs money, so
 * the count lives in the database: the in-memory limiter in rateLimit.ts is per server instance and
 * per IP, which does not cap what one account can spend.
 */
export const AI_DAILY_LIMITS = {
  photo: 20,
  match: 60,
  suggestions: 5,
} as const;
export type AiFeature = keyof typeof AI_DAILY_LIMITS;

export const AI_USAGE_TABLE = `CREATE TABLE IF NOT EXISTS ai_usage_daily (
    "userId" TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    date TEXT NOT NULL,
    feature TEXT NOT NULL,
    count INTEGER NOT NULL DEFAULT 0,
    PRIMARY KEY ("userId", date, feature)
  );`;

const UNDEFINED_TABLE = "42P01";

async function addOne(userId: string, feature: AiFeature): Promise<number> {
  const date = new Date().toISOString().slice(0, 10);
  const rows = await getSql()`
    INSERT INTO ai_usage_daily ("userId", date, feature, count)
    VALUES (${userId}, ${date}, ${feature}, 1)
    ON CONFLICT ("userId", date, feature) DO UPDATE SET count = ai_usage_daily.count + 1
    RETURNING count
  `;
  return Number(rows[0].count);
}

/**
 * Counts one AI request and answers 429 when the account is over today's allowance. Call it after
 * validating the request and right before the AI call. It throws if the count can't be stored, so a
 * database problem stops AI spending instead of uncapping it.
 */
export async function overDailyAiLimit(
  userId: string,
  feature: AiFeature,
  res: VercelResponse,
): Promise<boolean> {
  let count: number;
  try {
    count = await addOne(userId, feature);
  } catch (error) {
    if ((error as { code?: string } | null)?.code !== UNDEFINED_TABLE)
      throw error;
    // First use after a deploy, before /api/admin/migrate has been run.
    await getSql().query(AI_USAGE_TABLE);
    count = await addOne(userId, feature);
  }
  if (count <= AI_DAILY_LIMITS[feature]) return false;
  res
    .status(429)
    .json({
      error:
        "You've reached today's limit for this AI feature. It resets at midnight UTC.",
    });
  return true;
}

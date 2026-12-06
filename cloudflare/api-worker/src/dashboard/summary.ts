import type { ProjectUser } from '../projects/access';
import { json } from '../lib/http';

interface Env {
  whatsapp_greeting_agent_db: D1Database;
}

const DAY_MS = 86_400_000;

/** Days from today until the next occurrence of a MM-DD date (UTC). */
function daysUntil(monthDay: string, now: Date): number {
  const [m, d] = monthDay.split('-').map(Number);
  const today = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
  for (const year of [now.getUTCFullYear(), now.getUTCFullYear() + 1]) {
    // 29 Feb in a non-leap year falls on 28 Feb.
    let date = new Date(Date.UTC(year, m - 1, d));
    if (date.getUTCMonth() !== m - 1) date = new Date(Date.UTC(year, 1, 28));
    if (date.getTime() >= today) return Math.round((date.getTime() - today) / DAY_MS);
  }
  return 365;
}

export async function handleDashboardSummary(
  _request: Request,
  env: Env,
  user: ProjectUser
): Promise<Response> {
  const db = env.whatsapp_greeting_agent_db;

  const [counts, messages, plans, people] = await Promise.all([
    db
      .prepare(
        `SELECT
           (SELECT COUNT(*) FROM Recipients WHERE ProjectId = ?1) AS recipients,
           (SELECT COUNT(*) FROM Recipients WHERE ProjectId = ?1
            AND OptInConfirmedAtUtc IS NOT NULL AND OptedOutAtUtc IS NULL) AS optedIn,
           (SELECT COUNT(*) FROM RecipientGroups WHERE ProjectId = ?1) AS groups`
      )
      .bind(user.projectId)
      .first<{ recipients: number; optedIn: number; groups: number }>(),
    db
      .prepare(
        `SELECT m.Status, COUNT(*) AS n FROM ScheduledMessages m
         INNER JOIN SchedulePlans p ON p.Id = m.PlanId
         WHERE p.ProjectId = ? GROUP BY m.Status`
      )
      .bind(user.projectId)
      .all<{ Status: string; n: number }>(),
    db
      .prepare(
        `SELECT Status, COUNT(*) AS n FROM SchedulePlans
         WHERE ProjectId = ? GROUP BY Status`
      )
      .bind(user.projectId)
      .all<{ Status: string; n: number }>(),
    db
      .prepare(
        `SELECT Id, Name, DateOfBirth, Place FROM Recipients
         WHERE ProjectId = ? AND DateOfBirth IS NOT NULL LIMIT 5000`
      )
      .bind(user.projectId)
      .all<{ Id: string; Name: string; DateOfBirth: string; Place: string | null }>(),
  ]);

  const now = new Date();
  const upcomingBirthdays = people.results
    .map(p => ({
      id: p.Id,
      name: p.Name,
      place: p.Place,
      date: p.DateOfBirth.slice(5),
      daysAway: daysUntil(p.DateOfBirth.slice(5), now),
    }))
    .filter(p => p.daysAway <= 30)
    .sort((a, b) => a.daysAway - b.daysAway || a.name.localeCompare(b.name))
    .slice(0, 8);

  const byStatus = (rows: { Status: string; n: number }[]) =>
    Object.fromEntries(rows.map(r => [r.Status, r.n]));

  return json({
    recipients: counts?.recipients ?? 0,
    optedIn: counts?.optedIn ?? 0,
    groups: counts?.groups ?? 0,
    plans: byStatus(plans.results),
    messages: byStatus(messages.results),
    upcomingBirthdays,
  });
}

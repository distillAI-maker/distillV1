import { Repository, sql, type Database } from '@distill/data';
import { engineCatalog } from '../../../lib/catalog/engine';
import { catalog } from '../../../lib/catalog/server';
import { exploreBank } from '../../../lib/explore/bank';
import { progressSchema, type Progress } from '../../../lib/progress/types';
import { Engine } from '../engine';
import { EngineStore } from '../engine-store';
import { Journey } from '../journey';
import { REVIEW_TIME_ZONE, reviewEvents, reviewOnboardedAt, reviewProgress } from './person';

/**
 * Fills the App Review account the way a week of use would: their onboarding saved, the first
 * Ritual made and accepted, then what they let go, kept and wrote, each at its own time, through the
 * same engine and journey the app uses. Rules only (no Claude): it's quick, free and always the
 * same. Once the account is open, the app runs as it does for anyone, Claude included.
 *
 * Runs only for an account with nothing saved, so a reviewer's own changes are never overwritten.
 * After "Delete everything" the account is gone, and the next sign-in makes and fills a new one.
 */
export async function seedReviewAccount(db: Database, userId: string, now = new Date()): Promise<boolean> {
  const journey = new Journey(db);
  if (await journey.load(userId)) return false;
  let clock = reviewOnboardedAt(now);
  let progress: Progress = progressSchema.parse(reviewProgress(now));
  await new Repository(db).ensureAccount(userId);
  // Claimed in one statement, so two devices signing in at once never fill it twice.
  const claimed = await db.execute(sql`insert into public.app_journeys(user_id, progress) values (${userId}::uuid, ${JSON.stringify(progress)}::jsonb)
    on conflict (user_id) do nothing returning user_id`);
  if (!(Array.isArray(claimed) ? claimed : (claimed as { rows: unknown[] }).rows).length) return false;
  await db.execute(sql`insert into public.app_profiles(user_id) values (${userId}::uuid) on conflict (user_id) do nothing`);
  const save = async (next: Progress) => {
    progress = next;
    await journey.save(userId, progress);
  };

  const store = new EngineStore(db);
  const engine = new Engine({
    store,
    loadProgress: (id) => journey.load(id),
    loadNights: async () => [],
    client: null,
    catalog: engineCatalog(),
    toneRules: catalog.toneRules,
    bank: exploreBank,
    now: () => clock,
  });
  const opts = { timeZone: REVIEW_TIME_ZONE };
  const first = await engine.run(userId, { kind: 'onboarding' }, opts);
  if (first.versionId) await engine.accept(userId, first.versionId, opts);

  for (const event of reviewEvents(now)) {
    clock = new Date(event.at);
    switch (event.kind) {
      case 'note': {
        await save({
          ...progress,
          items: progress.items.map((i) =>
            i.id === event.stackItemId ? { ...i, notes: [...i.notes, { id: `n${i.notes.length + 1}`, text: event.text, at: event.at }] } : i,
          ),
          updatedAt: event.at,
        });
        await engine.run(userId, { kind: 'note', stackItemId: event.stackItemId, text: event.text }, opts);
        break;
      }
      case 'answer':
        await save({ ...progress, asks: [...progress.asks, { q: event.q, a: event.a, at: event.at }], updatedAt: event.at });
        await engine.run(userId, { kind: 'answer', q: event.q, a: event.a }, opts);
        break;
      case 'decision-answer': {
        const open = (await store.decisions(userId)).filter((d) => d.stackItemId === event.stackItemId && d.status === 'proposed');
        const decision = open.find((d) => d.kind === 'clear') ?? open[0];
        if (!decision) break;
        // As the app does: a let-go or a "this is mine" goes on their list first, then to the engine.
        const status = event.answer === 'yes' && decision.kind === 'clear' && decision.reason !== 'UNLOVED_HABIT' ? 'cut' : event.answer === 'theirs' ? 'kept' : null;
        if (status)
          await save({
            ...progress,
            items: progress.items.map((i) => (i.id === decision.stackItemId ? { ...i, status } : i)),
            updatedAt: event.at,
          });
        await engine.run(userId, { kind: 'decision-answer', decisionId: decision.id, answer: event.answer }, opts);
        break;
      }
      case 'explore-in':
        await engine.exploreGo(userId, event.eventId, 'in', { ...opts, thread: event.thread });
        break;
    }
  }

  // Today, what has already happened is ticked off, as she would have done. The Ritual tab looks
  // only at today and the days ahead, so without this a week-old account opens on "Your first day".
  clock = now;
  const today = (await engine.state(userId, opts)).ritual.today;
  const minutesNow = localMinutes(now, REVIEW_TIME_ZONE);
  for (const part of today.parts) {
    const at = part.when.at ? clockMinutes(part.when.at) : SLOT_STARTS[part.when.slot];
    if (part.check || minutesNow < at + 60) continue;
    await engine.run(userId, { kind: 'part', partId: part.id, date: today.date, done: true }, opts);
  }
  return true;
}

/** When a part with no time of its own usually happens, in minutes after midnight. */
const SLOT_STARTS = { morning: 7 * 60 + 30, midday: 12 * 60 + 30, evening: 18 * 60 + 30, night: 22 * 60 } as const;
const clockMinutes = (hhmm: string) => {
  const [h, m] = hhmm.split(':').map(Number);
  return (h ?? 0) * 60 + (m ?? 0);
};
const localMinutes = (at: Date, timeZone: string) =>
  clockMinutes(new Intl.DateTimeFormat('en-GB', { timeZone, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(at));

import { drizzle } from 'drizzle-orm/pglite';
import { beforeAll, describe, expect, it } from 'vitest';
import type { Database } from '@distill/data';
import * as schema from '../../../../../packages/data/src/schema';
import { engineCatalog } from '../../../lib/catalog/engine';
import { catalog } from '../../../lib/catalog/server';
import { exploreBank } from '../../../lib/explore/bank';
import { memoryDatabase } from '../../eval/golden';
import { Engine } from '../engine';
import { EngineStore } from '../engine-store';
import { Journey } from '../journey';
import { REVIEW_TIME_ZONE } from './person';
import { seedReviewAccount } from './seed';

const user = '40000000-0000-4000-8000-00000000a991';
// Midday in San Francisco: the morning has happened, the night hasn't.
const now = new Date('2026-11-30T20:00:00Z');
let db: Database;
let store: EngineStore;
let addUser: (id: string) => Promise<unknown>;

beforeAll(async () => {
  const mem = await memoryDatabase();
  db = drizzle(mem.pg, { schema }) as unknown as Database;
  store = mem.store;
  addUser = mem.addUser;
  await addUser(user);
});

const engineAt = (at: Date) =>
  new Engine({
    store: new EngineStore(db),
    loadProgress: (id) => new Journey(db).load(id),
    loadNights: async () => [],
    client: null,
    catalog: engineCatalog(),
    toneRules: catalog.toneRules,
    bank: exploreBank,
    now: () => at,
  });

describe('the App Review account', () => {
  it('opens on a week already lived: a Ritual, a let-go, notes and answers, proposals still open', async () => {
    expect(await seedReviewAccount(db, user, now)).toBe(true);
    const progress = (await new Journey(db).load(user))!;
    expect(progress.step).toBe('done');
    expect(progress.member).toBe(true);
    expect(progress.region).toBe('San Francisco');
    expect(progress.items.find((i) => i.id === 'tess-led')?.status).toBe('cut');
    expect(progress.items.find((i) => i.id === 'tess-sailing')?.notes).toHaveLength(2);
    expect(progress.asks).toHaveLength(2);
    // Everything happened in the week before, never in the future.
    for (const at of [progress.updatedAt, ...progress.asks.map((a) => a.at), ...progress.items.flatMap((i) => i.notes.map((n) => n.at))])
      expect(Date.parse(at)).toBeLessThan(now.getTime());

    const state = await engineAt(now).state(user, { timeZone: REVIEW_TIME_ZONE });
    expect(state.ritual.status).toBe('accepted');
    const versions = await store.versions(user);
    const base = versions.filter((v) => v.scope.kind === 'base' && v.status === 'accepted').at(-1);
    expect(base?.parts.filter((p) => p.status !== 'removed').length).toBeGreaterThanOrEqual(5);
    expect(state.ritual.week).toHaveLength(7);
    expect(state.ritual.week.some((d) => d.parts.length > 0)).toBe(true);
    const decisions = await store.decisions(user);
    expect(decisions.some((d) => d.stackItemId === 'tess-led' && d.status === 'yes')).toBe(true);
    expect(decisions.some((d) => d.stackItemId === 'tess-nuface' && d.status === 'not-now')).toBe(true);
    // This morning is ticked off and tonight isn't, so the Ritual tab never says "Your first day".
    const today = state.ritual.today.parts;
    expect(today.filter((p) => p.when.slot === 'morning').every((p) => p.check === 'done')).toBe(true);
    expect(today.filter((p) => p.when.slot === 'night').some((p) => p.check)).toBe(false);
    expect(state.ritual.week.some((d) => d.parts.some((p) => p.check))).toBe(true);
    // The cooking class she said yes to in Explore is in her week now.
    expect(state.explore.going.map((e) => e.id)).toContain('idea:sf-18-reasons-cooking-class');
    expect(base?.parts.some((p) => p.id === 'part:explore:sf-18-reasons-cooking-class')).toBe(true);
    // Something is still waiting for the reviewer's own answer.
    expect(decisions.some((d) => d.status === 'proposed' && d.kind === 'clear')).toBe(true);
    // Rules only: not one Claude call, not one cent.
    expect(await store.usage(user, '2000-01-01T00:00:00Z')).toEqual({ calls: 0, costUsd: 0 });

    if (process.env.PRINT_REVIEW) {
      const today = state.ritual.today;
      (await import("node:fs")).writeFileSync(process.env.PRINT_REVIEW, JSON.stringify({ summary: state.ritual.summary, today: today.parts.map((p) => [p.moment, p.title, p.why]), anyDay: state.ritual.anyDay.map((p) => p.title), lastChange: state.ritual.lastChange, decisions: decisions.map((d) => [d.stackItemId, d.kind, d.reason, d.status, d.line]), todayPick: state.today, knows: state.knows, explore: state.explore, items: state.items, person: state.person }, null, 1) + "\n");
      (await import("node:fs")).appendFileSync(process.env.PRINT_REVIEW, JSON.stringify(state.thread, null, 1));
    }
  });

  it('does what the review notes say to try: "Out late tonight" reshapes the next day, and it can be undone', async () => {
    const engine = engineAt(now);
    const told = await engine.run(user, { kind: 'message', text: 'Out late tonight' }, { timeZone: REVIEW_TIME_ZONE });
    expect(told.reply).toBeTruthy();
    expect(told.versionId).toBeTruthy();
    expect(told.state.ritual.lastChange?.undoable).toBe(true);
    expect(told.state.ritual.week.some((d) => d.changed)).toBe(true);
    const undone = await engine.undo(user, told.versionId!, { timeZone: REVIEW_TIME_ZONE });
    expect(undone.state.ritual.week.some((d) => d.changed)).toBe(false);
    if (process.env.PRINT_REVIEW) (await import('node:fs')).appendFileSync(process.env.PRINT_REVIEW, `\nREPLY ${told.reply}\n`);
  });

  it('never fills an account that already has something saved', async () => {
    const before = await new Journey(db).load(user);
    expect(await seedReviewAccount(db, user, new Date(now.getTime() + 86_400_000))).toBe(false);
    expect(await new Journey(db).load(user)).toEqual(before);
  });
});

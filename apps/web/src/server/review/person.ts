import type { Progress } from '../../../lib/progress/types';

/**
 * The App Review demo person: Tess from the golden set (eval/people/tess-37.json), without the
 * wearable, with a city for Explore. Apple asks for a demo account "with pre-populated content"
 * (guideline 2.1), so the account opens on a week already lived: a Ritual, things let go, notes,
 * answers, and proposals still waiting for a yes. Nothing here is a real person.
 *
 * Every date is counted back from the moment the account is filled, so it always reads as recent.
 */
export const REVIEW_TIME_ZONE = 'America/Los_Angeles';

const DAY = 86_400_000;
const back = (now: Date, days: number, hours = 0) => new Date(now.getTime() - days * DAY + hours * 3_600_000).toISOString();

export type ReviewEvent =
  | { readonly kind: 'note'; readonly at: string; readonly stackItemId: string; readonly text: string }
  | { readonly kind: 'answer'; readonly at: string; readonly q: string; readonly a: string }
  | { readonly kind: 'decision-answer'; readonly at: string; readonly stackItemId: string; readonly answer: 'yes' | 'not-now' | 'theirs' }
  /** A place in Explore she said "I'm in" to: a bank idea, so it goes in her week. */
  | { readonly kind: 'explore-in'; readonly at: string; readonly eventId: string; readonly thread: string };

/** When the account's first Ritual was made: a week before it's filled. */
export const reviewOnboardedAt = (now: Date) => new Date(now.getTime() - 7 * DAY);

export function reviewProgress(now: Date): Progress {
  const onboarded = reviewOnboardedAt(now).toISOString();
  // Written during onboarding, just before the first Ritual.
  const wrote = back(now, 7, -0.5);
  return {
    version: 1,
    step: 'done',
    goals: ['skin / hair', 'fitness', 'mood / anxiety'],
    name: 'Tess',
    lifeText:
      'Solidcore at 6, a big day of calls where I actually close, home by 7 to make something green. Sundays on the Bay with my dad, windburned and pretending I don’t love it.',
    member: true,
    region: 'San Francisco',
    items: [
      {
        id: 'tess-led',
        itemKey: 'led-face-mask',
        monthlyCost: 25,
        origin: 'online',
        answers: { daysSinceLastUse: 40 },
        chips: {},
        unknown: [],
        status: 'listed',
        notes: [{ id: 'n1', text: 'Used it every night for a month. Now it lives in a drawer next to the NuFace.', at: wrote }],
        position: 0,
      },
      {
        id: 'tess-nuface',
        itemKey: 'microcurrent-device-nuface',
        label: 'NuFace',
        monthlyCost: 20,
        origin: 'online',
        answers: { usesLast30Days: 4 },
        chips: {},
        unknown: [],
        status: 'listed',
        notes: [],
        position: 1,
      },
      {
        id: 'tess-facial',
        itemKey: 'facials-monthly',
        monthlyCost: 165,
        origin: 'friend',
        answers: { visitsLast30Days: 1 },
        chips: {},
        unknown: [],
        status: 'listed',
        notes: [{ id: 'n1', text: 'Monthly with Inês. She’s the only person who tells me to relax and I actually listen.', at: wrote }],
        position: 2,
      },
      {
        id: 'tess-vitc',
        itemKey: 'vitamin-c-serum',
        monthlyCost: 60,
        origin: 'online',
        answers: { usesLast30Days: 20 },
        chips: {},
        unknown: [],
        status: 'listed',
        notes: [],
        position: 3,
      },
      {
        id: 'tess-retinol',
        itemKey: 'retinol-retinoid-nightly',
        monthlyCost: 40,
        origin: 'online',
        answers: { usesLast30Days: 22 },
        chips: {},
        unknown: [],
        status: 'listed',
        notes: [],
        position: 4,
      },
      {
        id: 'tess-sunscreen',
        itemKey: 'sunscreen-daily-spf-30',
        monthlyCost: 30,
        origin: 'friend',
        answers: { usesLast30Days: 30 },
        chips: {},
        unknown: [],
        status: 'listed',
        notes: [],
        position: 5,
      },
      {
        id: 'tess-collagen',
        itemKey: 'collagen-drinks-and-beauty-gummies',
        monthlyCost: 40,
        origin: 'online',
        answers: { usesLast30Days: 15 },
        chips: {},
        unknown: [],
        status: 'listed',
        notes: [],
        position: 6,
      },
      {
        id: 'tess-barrys',
        itemKey: 'boutique-class-membership-barry-s-soulcycle-f45-orangetheory',
        label: 'Barry’s',
        monthlyCost: 220,
        origin: 'friend',
        answers: { visitsLast30Days: 1, stillPaying: true },
        chips: {},
        unknown: [],
        status: 'listed',
        notes: [{ id: 'n1', text: 'I went with my work wife before she left the company. Now maybe once a month.', at: wrote }],
        position: 7,
      },
      {
        id: 'tess-solidcore',
        itemKey: 'second-gym-or-studio-membership',
        label: 'Solidcore',
        monthlyCost: 180,
        origin: 'friend',
        answers: { visitsLast30Days: 9 },
        chips: {},
        unknown: [],
        status: 'listed',
        notes: [],
        position: 8,
      },
      {
        id: 'tess-sailing',
        itemKey: null,
        customName: 'Sunday sailing with my dad',
        monthlyCost: 0,
        origin: 'other',
        answers: {},
        chips: {},
        unknown: [],
        status: 'kept',
        notes: [
          {
            id: 'n1',
            text: 'He’s had the same little boat since I was nine. We barely talk. He hands me the jib sheet and that’s love.',
            at: wrote,
          },
        ],
        position: 9,
      },
      {
        id: 'tess-silk',
        itemKey: 'silk-pillowcase',
        monthlyCost: 3,
        origin: 'online',
        answers: {},
        chips: {},
        unknown: [],
        status: 'listed',
        notes: [],
        position: 10,
      },
    ],
    seenQuestions: [],
    dayOne: { overlapChoices: {}, yours: ['tess-sailing'], runAnyway: [], keepAnyway: [], started: false },
    taps: {},
    verdictChoices: {},
    reducedMotion: false,
    asks: [
      {
        q: 'When do you feel most like yourself?',
        a: 'On the boat with my dad when the wind picks up and neither of us is on our phone.',
        at: back(now, 7, -0.2),
      },
    ],
    demoSkipDays: 0,
    updatedAt: onboarded,
  };
}

/** The week after onboarding, oldest first: what she let go, what she kept, what she wrote. */
export function reviewEvents(now: Date): ReviewEvent[] {
  return [
    { kind: 'decision-answer', at: back(now, 6), stackItemId: 'tess-led', answer: 'yes' },
    { kind: 'decision-answer', at: back(now, 6, 0.1), stackItemId: 'tess-nuface', answer: 'not-now' },
    { kind: 'explore-in', at: back(now, 4), eventId: 'idea:sf-18-reasons-cooking-class', thread: 'together' },
    {
      kind: 'note',
      at: back(now, 3),
      stackItemId: 'tess-sailing',
      text: 'Wind picked up past Alcatraz. Dad let me take the helm the whole way back.',
    },
    {
      kind: 'answer',
      at: back(now, 1),
      q: 'What would you miss most if your mornings got busy?',
      a: 'Solidcore at 6. It’s the only hour nobody can call me.',
    },
  ];
}

import type { AirContext, PlanOption, Preferences } from './contracts';

const WHO = 'https://www.who.int/news-room/questions-and-answers/item/air-pollution-personal-interventions-and-risk-communication';
const TRANSPORT = 'https://www.who.int/activities/promoting-sustainable-transport';

/** Compare usable day plans; never infer a clean hour or a route from one air snapshot. */
export function buildPlan(context: AirContext, preferences: Preferences): PlanOption[] {
  const hasReading = context.status === 'ready' && context.reading !== null;
  const sensitiveStep = preferences.sensitiveHousehold
    ? 'For a child or sensitive household member, keep strenuous outdoor activity optional.'
    : 'Move optional strenuous outdoor activity when conditions or symptoms warrant it.';
  const outdoorStep = preferences.outdoorTime === 'a_lot'
    ? `${sensitiveStep} Break up long outdoor tasks with indoor time when practical.`
    : preferences.outdoorTime === 'little'
      ? 'Keep necessary short outdoor trips, and avoid adding a long optional outdoor task if conditions concern you.'
      : sensitiveStep;
  const travelStep = preferences.travelMode === 'car'
    ? 'Combine errands or share one car journey if that fits your schedule.'
    : 'Compare transit or a shared trip with driving alone for a suitable journey.';

  return [
    {
      goal: 'lowerExposure',
      steps: [
        outdoorStep,
        'Choose routes farther from heavy traffic when an alternative exists.',
        preferences.indoorConcern
          ? 'Reduce indoor smoke and use suitable particle filtration if available.'
          : 'Avoid creating indoor smoke; check ventilation against actual outdoor conditions.',
      ],
      tradeoff: hasReading
        ? 'This uses the current source-labelled snapshot, not a forecast of a safe time or a measurement inside your home.'
        : 'Local air data is unavailable, so these are general exposure choices rather than a timed recommendation.',
      evidenceUrl: WHO,
    },
    {
      goal: 'lowerEmissions',
      steps: [
        travelStep,
        'Bundle nearby tasks so one journey covers more of the day.',
        'Share the plan with another household member if a shared trip is practical.',
      ],
      tradeoff: 'Walking or cycling may increase time outdoors; consider the actual route and your health needs. No exact savings are estimated.',
      evidenceUrl: TRANSPORT,
    },
    {
      goal: 'balanced',
      steps: [
        'Keep essential travel, but postpone an avoidable extra trip if possible.',
        'Pick the less traffic-heavy route you already know, if practical.',
        'Keep indoor particle sources low when you return.',
      ],
      tradeoff: 'A single current reading cannot prove that a different hour will be cleaner.',
      evidenceUrl: WHO,
    },
  ];
}

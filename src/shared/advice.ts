import type { Advice, AirContext, AirReading, Preferences } from './contracts';

const WHO = 'https://www.who.int/news-room/questions-and-answers/item/air-pollution-personal-interventions-and-risk-communication';
const EPA_AIR = 'https://www.epa.gov/indoor-air-quality-iaq/guide-air-cleaners-home';
const US_AQI_GUIDE = 'https://www.airnow.gov/aqi/aqi-basics/';
export const CAUTIOUS_PM25_UG_M3 = 60;
export const CAUTIOUS_PM10_UG_M3 = 100;
/** App screening cutoff for modeled US AQI, never an India CPCB AQI category. */
export const CAUTIOUS_MODELED_US_AQI = 101;

function hasHighObservedPm(reading: AirReading | null): boolean {
  return reading?.kind === 'observed'
    && ((reading.pm25 !== null && reading.pm25 >= CAUTIOUS_PM25_UG_M3)
      || (reading.pm10 !== null && reading.pm10 >= CAUTIOUS_PM10_UG_M3));
}

/** Use one conservative signal across cards and generated answers. */
export function hasExposureConcern(context: AirContext, preferences: Preferences): boolean {
  const reading = context.reading;
  return preferences.sensitiveHousehold
    || (reading?.kind === 'modeled' && reading.usAqi !== null && reading.usAqi >= CAUTIOUS_MODELED_US_AQI)
    || hasHighObservedPm(reading);
}

/** Produce three actionable cards without turning a single reading into a medical or AQI claim. */
export function buildAdvice(context: AirContext, preferences: Preferences): [Advice, Advice, Advice] {
  const reading = context.reading;
  const higherModeledAqi = reading?.kind === 'modeled' && reading.usAqi !== null && reading.usAqi >= CAUTIOUS_MODELED_US_AQI;
  // Conservative single-reading screening rule, not an Indian AQI or health diagnosis.
  const highObservedPm = hasHighObservedPm(reading);
  const concern = hasExposureConcern(context, preferences);
  const sourcePhrase = reading
    ? `${reading.kind === 'observed' ? 'station measurement' : 'model estimate'} for ${context.city?.name ?? 'your area'}`
    : 'general air-quality guidance';

  const exposure: Advice = {
    id: 'exposure',
    title: concern ? 'Move optional strenuous activity indoors' : 'Choose lower-traffic outdoor space',
    action: highObservedPm
      ? 'Consider shortening or moving optional heavy outdoor activity, especially for children or anyone sensitive to pollution.'
      : concern
      ? 'Move optional strenuous outdoor activity indoors when practical, especially for children or anyone sensitive to pollution.'
      : 'If you have a choice, put longer outdoor activity away from busy roads and heavy traffic.',
    reason: highObservedPm
      ? `A recent station particle reading crossed this app's cautious PM screening level (PM2.5 ${CAUTIOUS_PM25_UG_M3} or PM10 ${CAUTIOUS_PM10_UG_M3} µg/m³). This is one reading, not an Indian AQI category or a measure of personal exposure.`
      : reading
      ? `This suggestion uses the ${sourcePhrase}; one reading cannot establish a safe hour or your personal dose.`
      : 'Traffic and local conditions can vary. Choose the less polluted setting when you can.',
    impactDirection: 'May reduce exposure; no exact personal dose is estimated.',
    evidenceUrl: higherModeledAqi ? US_AQI_GUIDE : WHO,
    confidence: reading ? 'medium' : 'general',
  };

  const indoor: Advice = {
    id: 'indoor',
    title: 'Reduce indoor smoke',
    action: preferences.indoorConcern
      ? 'Reduce smoke, incense, and other indoor particle sources. If available, run a suitably sized HEPA air cleaner.'
      : 'Keep smoke and other particle sources out of living spaces. A suitable HEPA air cleaner can help where one is available.',
    reason: 'Outdoor readings do not measure indoor air. Source control and appropriate filtration are practical indoor steps.',
    impactDirection: 'Can reduce indoor particles when the source and filter are appropriate.',
    evidenceUrl: EPA_AIR,
    confidence: 'high',
  };

  const travel: Advice = {
    id: 'travel',
    title: preferences.travelMode === 'car' ? 'Combine car trips when possible'
      : concern ? 'Prefer public transport or a shared ride' : 'Choose a lower-emission trip',
    action: preferences.travelMode === 'car'
      ? 'Combine errands into one journey or share a ride when it fits your day.'
      : concern
      ? 'For a suitable trip, prefer public transport or a shared ride when practical, and avoid unnecessary time near busy traffic.'
      : 'For a suitable trip, compare public transport, a shared ride, walking, or cycling with driving alone.',
    reason: 'The best choice depends on distance, route, and exposure. This app does not invent route times or emission savings.',
    impactDirection: 'Can lower transport emissions when it replaces a solo car trip.',
    evidenceUrl: 'https://www.who.int/activities/promoting-sustainable-transport',
    confidence: 'general',
  };

  return [exposure, indoor, travel];
}

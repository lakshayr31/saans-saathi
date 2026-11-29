/** A city or explicitly requested point. Coordinates are WGS84. */
export interface City {
  id: string;
  name: string;
  region: string;
  latitude: number;
  longitude: number;
  provenance: 'inferred' | 'chosen' | 'precise';
}

/** A single source-labelled snapshot. Values are concentrations in µg/m³. */
export interface AirReading {
  kind: 'observed' | 'modeled';
  provider: string;
  station: string | null;
  sampledAt: string;
  latitude: number;
  longitude: number;
  pm25: number | null;
  pm10: number | null;
  /** United States AQI. Never presented as India's CPCB AQI. */
  usAqi: number | null;
  stale: boolean;
  sourceUrl: string;
}

export interface AirContext {
  city: City | null;
  reading: AirReading | null;
  status: 'ready' | 'general' | 'unavailable';
  fetchedAt: string;
  reason: string | null;
}

export interface Preferences {
  travelMode: 'car' | 'transit' | 'walk' | 'cycle' | 'mixed' | null;
  outdoorTime: 'little' | 'some' | 'a_lot' | null;
  sensitiveHousehold: boolean;
  indoorConcern: boolean;
}

export interface Advice {
  id: string;
  title: string;
  action: string;
  reason: string;
  impactDirection: string;
  evidenceUrl: string;
  confidence: 'high' | 'medium' | 'general';
}

export interface PlanOption {
  goal: 'lowerExposure' | 'lowerEmissions' | 'balanced';
  steps: string[];
  tradeoff: string;
  evidenceUrl: string;
}

export interface ContextPayload {
  context: AirContext;
  advice: Advice[];
  plan: PlanOption[];
}

export interface AskRequest {
  question: string;
  city: City;
  preferences?: Preferences;
}

export interface AskResponse {
  answer: string;
  citedSourceUrl: string | null;
  sampledAt: string | null;
  /** The source verifies the input reading, not every generated sentence. */
  answerType: 'ai-generated' | 'rule-based' | 'safety-guidance';
  grounded: boolean;
  fallback: boolean;
}

export interface PlanGenerationRequest {
  city: City;
  goal: PlanOption['goal'];
  preferences: Preferences;
}

export interface PlanGenerationResponse {
  plan: PlanOption;
  generatedBy: 'ai' | 'built-in';
  sourceLabel: string;
}

export const DEFAULT_PREFERENCES: Preferences = {
  travelMode: null,
  outdoorTime: null,
  sensitiveHousehold: false,
  indoorConcern: false,
};

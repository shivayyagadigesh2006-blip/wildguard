export type SpeciesCategory = 'carnivore' | 'herbivore' | 'avian' | 'other';
export type SpeciesFilterKey = 'all' | SpeciesCategory;

export interface WildlifeStory {
  id: string;
  commonName: string;
  scientificName: string;
  region: string;
  conservationStatus: string;
  category: Exclude<SpeciesCategory, 'other'>;
  imageUrl: string;
  aspectClass: string;
  storyHeadline: string;
  storyExcerpt: string;
  conservationFact: string;
}

export interface AICapability {
  id: string;
  index: string;
  title: string;
  subtitle: string;
  description: string;
  backendReadiness: string;
  endpointHint: string;
  iconKey: 'detection' | 'classification' | 'behavior' | 'acoustic' | 'knowledge';
}

export interface DetectionBox {
  ymin: number;
  xmin: number;
  ymax: number;
  xmax: number;
}

export interface AnimalDetection {
  commonName: string;
  scientificName: string;
  category: SpeciesCategory;
  confidence: number;
  detectionBox: DetectionBox;
  observedActivity: string;
  iucnStatus: string;
  habitatBiome: string;
  primaryBehaviorSummary: string;
  behaviorKeyPoints: string[];
  ecologicalKnowledgePoints: string[];
  acousticAndMovementSignals: string;
  conservationInsight: string;
}

export interface LiveDetectionResult extends AnimalDetection {
  animalDetected: boolean;
  animals: AnimalDetection[];
}

export interface ObservationLocation {
  latitude: number;
  longitude: number;
  accuracyMeters: number;
  capturedAt: string;
}

export interface MonitoringRecord {
  id: string;
  observationId?: string;
  species: string;
  scientificName: string;
  category: SpeciesCategory;
  sourceType: 'Live Camera' | 'Image Upload';
  behaviorLabel: string;
  confidence: number;
  timestampLabel: string;
  summary: string;
  iucnStatus: string;
  location?: ObservationLocation;
}

export interface CorridorStation {
  id: string;
  name: string;
  sectorCode: string;
  speciesFocus: string;
  elevationMeters: number;
  position: [number, number, number];
  cameraOffset: [number, number, number];
  sensorType: string;
  notes: string;
}

export type AtlasGuildKey =
  | 'all'
  | 'mammals'
  | 'birds'
  | 'reptiles'
  | 'amphibians'
  | 'marine'
  | 'insects'
  | 'arachnids'
  | 'molluscs';

export interface GlobalSpeciesEntry {
  id: number;
  commonName: string;
  scientificName: string;
  taxonomicClass: string;
  conservationStatus: string;
  observationsCount: number;
  photoUrl: string | null;
  wikipediaUrl: string | null;
}

export interface SpeciesMonograph {
  title: string;
  description: string;
  extract: string;
  thumbnailUrl: string | null;
  articleUrl: string | null;
}

export type TaxonomicClass = 'Mammalia' | 'Aves' | 'Reptilia' | 'Amphibia';
export type TaxonomicClassFilter = 'All' | TaxonomicClass;
export type IucnStatusCode = 'CR' | 'EN' | 'VU' | 'NT' | 'LC' | 'DD' | 'NE';
export type IucnStatusFilter = 'All' | IucnStatusCode;
export type SpeciesSortKey = 'priority' | 'name' | 'class';

export interface SpeciesDatabaseEntry {
  id: string;
  commonName: string;
  scientificName: string;
  taxonomicClass: TaxonomicClass;
  taxonomicOrder: string;
  family: string;
  iucnCode: IucnStatusCode;
  iucnLabel: string;
  populationTrend: string;
  biome: string;
  geographicRange: string;
  dietGuild: string;
  typicalMass: string;
  lifespanYears: string;
  activityPattern: string;
  thumbnailUrl: string;
  fieldSummary: string;
  acousticAndBehaviorTrait: string;
  detailedGuide?: SpeciesGuideDetails;
}

export interface SpeciesGuideDetails {
  type?: string;
  habitat?: string;
  regions?: string[];
  diet?: string;
  physical?: Record<string, string>;
  lifespanWild?: string;
  socialStructure?: string;
  activityPattern?: string;
  conservationStatus?: string;
  dangerLevel?: string;
  behaviours?: string[];
  communication?: string;
  reproduction?: string;
  encounterDo?: string[];
  encounterDont?: string[];
  ifAttacked?: string;
  ifCharged?: string;
  interestingFacts?: string[];
  threats?: string[];
  importantPoints?: string[];
}


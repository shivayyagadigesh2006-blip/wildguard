import type {
  AtlasGuildKey,
  GlobalSpeciesEntry,
  IucnStatusCode,
  IucnStatusFilter,
  LiveDetectionResult,
  AnimalDetection,
  MonitoringRecord,
  SpeciesCategory,
  SpeciesDatabaseEntry,
  SpeciesFilterKey,
  SpeciesSortKey,
  TaxonomicClassFilter,
} from '../types/wildlife';

export interface MediaValidationResult {
  valid: boolean;
  mediaKind: 'image' | 'unsupported';
  error?: string;
}

const ALLOWED_IMAGE_TYPES = new Set([
  'image/jpeg',
  'image/png',
  'image/webp',
]);
const MAX_UPLOAD_BYTES = 15 * 1024 * 1024;

export function validateMediaFile(file: {
  name: string;
  type: string;
  size: number;
}): MediaValidationResult {
  if (!file.name.trim()) {
    return { valid: false, mediaKind: 'unsupported', error: 'File name is missing.' };
  }
  if (file.size <= 0) {
    return { valid: false, mediaKind: 'unsupported', error: 'The selected file appears empty.' };
  }
  if (file.size > MAX_UPLOAD_BYTES) {
    return {
      valid: false,
      mediaKind: 'unsupported',
      error: 'Image exceeds the 15 MB field-frame upload limit.',
    };
  }

  const lowerType = file.type.toLowerCase();
  if (ALLOWED_IMAGE_TYPES.has(lowerType)) {
    return { valid: true, mediaKind: 'image' };
  }

  return {
    valid: false,
    mediaKind: 'unsupported',
    error: 'Unsupported format. Upload a JPG, PNG, or WEBP wildlife frame for visual detection.',
  };
}

export interface SessionTelemetrySummary {
  totalDetections: number;
  uniqueSpeciesCount: number;
  averageConfidence: number;
  liveCameraDetections: number;
  behaviorBreakdown: Array<{ label: string; count: number; percentage: number }>;
}

export interface DetectionLocationGroup {
  key: string;
  position: [number, number];
  species: string[];
  observationCount: number;
  latestTimestamp: string;
  accuracyMeters: number;
}

export function buildTelemetrySummary(records: MonitoringRecord[]): SessionTelemetrySummary {
  if (records.length === 0) {
    return {
      totalDetections: 0,
      uniqueSpeciesCount: 0,
      averageConfidence: 0,
      liveCameraDetections: 0,
      behaviorBreakdown: [],
    };
  }

  const uniqueSpecies = new Set(records.map((r) => r.species.toLowerCase()));
  const liveCameraDetections = records.filter((r) => r.sourceType === 'Live Camera').length;
  const totalConfidence = records.reduce((sum, r) => sum + r.confidence, 0);

  const behaviorCounts = new Map<string, number>();
  for (const record of records) {
    behaviorCounts.set(
      record.behaviorLabel,
      (behaviorCounts.get(record.behaviorLabel) ?? 0) + 1
    );
  }

  const behaviorBreakdown = Array.from(behaviorCounts.entries())
    .map(([label, count]) => ({
      label,
      count,
      percentage: Math.round((count / records.length) * 100),
    }))
    .sort((a, b) => b.count - a.count);

  return {
    totalDetections: records.length,
    uniqueSpeciesCount: uniqueSpecies.size,
    averageConfidence: Number((totalConfidence / records.length).toFixed(1)),
    liveCameraDetections,
    behaviorBreakdown,
  };
}

export function groupObservationLocations(
  records: MonitoringRecord[]
): DetectionLocationGroup[] {
  const groups = new Map<
    string,
    {
      position: [number, number];
      species: Set<string>;
      observations: Set<string>;
      latestTimestamp: string;
      accuracyMeters: number;
    }
  >();

  for (const record of records) {
    const location = record.location;
    if (
      !location ||
      !Number.isFinite(location.latitude) ||
      !Number.isFinite(location.longitude) ||
      location.latitude < -90 ||
      location.latitude > 90 ||
      location.longitude < -180 ||
      location.longitude > 180
    ) {
      continue;
    }

    const key = `${location.latitude.toFixed(3)},${location.longitude.toFixed(3)}`;
    let group = groups.get(key);
    if (!group) {
      group = {
        position: [location.latitude, location.longitude],
        species: new Set<string>(),
        observations: new Set<string>(),
        latestTimestamp: record.timestampLabel,
        accuracyMeters: location.accuracyMeters,
      };
      groups.set(key, group);
    }
    group.species.add(record.species);
    group.observations.add(record.observationId ?? record.id);
  }

  return Array.from(groups, ([key, group]) => ({
    key,
    position: group.position,
    species: Array.from(group.species),
    observationCount: group.observations.size,
    latestTimestamp: group.latestTimestamp,
    accuracyMeters: group.accuracyMeters,
  }));
}

export function filterAnalysisRecords(
  records: MonitoringRecord[],
  categoryFilter: SpeciesFilterKey,
  searchQuery: string
): MonitoringRecord[] {
  const normalizedQuery = searchQuery.trim().toLowerCase();
  return records.filter((record) => {
    const matchesCategory =
      categoryFilter === 'all' || record.category === categoryFilter;
    if (!matchesCategory) {
      return false;
    }
    if (!normalizedQuery) {
      return true;
    }
    return (
      record.species.toLowerCase().includes(normalizedQuery) ||
      record.scientificName.toLowerCase().includes(normalizedQuery) ||
      record.sourceType.toLowerCase().includes(normalizedQuery) ||
      record.behaviorLabel.toLowerCase().includes(normalizedQuery)
    );
  });
}

export function parsePersistedDetectionRecords(raw: unknown): MonitoringRecord[] {
  if (!raw || typeof raw !== 'object') {
    throw new Error('Detection history returned an invalid response.');
  }
  const records = (raw as { records?: unknown }).records;
  if (!Array.isArray(records)) {
    throw new Error('Detection history returned an invalid record list.');
  }

  return records.map((value, index) => {
    if (!value || typeof value !== 'object') {
      throw new Error(`Detection history record ${index + 1} is invalid.`);
    }
    const record = value as Record<string, unknown>;
    if (
      typeof record.id !== 'string' ||
      typeof record.species !== 'string' ||
      typeof record.confidence !== 'number' ||
      typeof record.detectedAt !== 'string'
    ) {
      throw new Error(`Detection history record ${index + 1} is missing required fields.`);
    }

    const detectedAt = new Date(record.detectedAt);
    if (Number.isNaN(detectedAt.getTime())) {
      throw new Error(`Detection history record ${index + 1} has an invalid timestamp.`);
    }
    const sourceType =
      record.sourceType === 'Live Camera' ? 'Live Camera' : 'Image Upload';

    return {
      id: record.id,
      observationId:
        typeof record.observationId === 'string' ? record.observationId : record.id,
      species: record.species,
      scientificName:
        typeof record.scientificName === 'string'
          ? record.scientificName
          : 'Taxon identified via vision',
      category: normalizeCategory(record.category),
      sourceType,
      behaviorLabel:
        typeof record.behaviorLabel === 'string'
          ? record.behaviorLabel
          : 'Observed in Frame',
      confidence: Math.max(0, Math.min(100, record.confidence)),
      timestampLabel: detectedAt.toLocaleTimeString([], {
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
      }),
      summary: typeof record.summary === 'string' ? record.summary : '',
      iucnStatus:
        typeof record.iucnStatus === 'string' ? record.iucnStatus : 'Status Pending',
    };
  });
}

export function formatConfidenceLabel(confidence: number): {
  formatted: string;
  tier: 'High Confidence' | 'Moderate Confidence' | 'Review Needed';
} {
  const clamped = Math.max(0, Math.min(100, confidence));
  const formatted = `${clamped.toFixed(1)}%`;
  if (clamped >= 90) {
    return { formatted, tier: 'High Confidence' };
  }
  if (clamped >= 75) {
    return { formatted, tier: 'Moderate Confidence' };
  }
  return { formatted, tier: 'Review Needed' };
}

function normalizeCategory(raw: unknown): SpeciesCategory {
  if (raw === 'carnivore' || raw === 'herbivore' || raw === 'avian') {
    return raw;
  }
  return 'other';
}

function clampCoord(val: unknown, fallback: number): number {
  if (typeof val !== 'number' || Number.isNaN(val)) return fallback;
  return Math.max(0, Math.min(1000, Math.round(val)));
}

export function parseLiveDetectionResponse(rawJson: string): LiveDetectionResult | null {
  try {
    const data = JSON.parse(rawJson) as Partial<LiveDetectionResult>;
    if (!data || typeof data !== 'object' || typeof data.animalDetected !== 'boolean') {
      return null;
    }

    const parsedAnimal = parseAnimalDetection(data);
    if (!parsedAnimal) return null;
    const animals = Array.isArray(data.animals)
      ? data.animals
          .map((animal) => parseAnimalDetection(animal))
          .filter((animal): animal is AnimalDetection => animal !== null)
      : data.animalDetected
        ? [parsedAnimal]
        : [];
    return {
      ...parsedAnimal,
      animalDetected: data.animalDetected,
      animals,
    };
  } catch {
    return null;
  }
}

export interface SpeciesDetectionGroup {
  animal: AnimalDetection;
  count: number;
}

export function groupDetectionsBySpecies(animals: AnimalDetection[]): SpeciesDetectionGroup[] {
  const groups = new Map<string, SpeciesDetectionGroup>();
  for (const animal of animals) {
    const key = (animal.scientificName || animal.commonName).trim().toLocaleLowerCase();
    const group = groups.get(key);
    if (!group) {
      groups.set(key, { animal, count: 1 });
      continue;
    }

    group.count += 1;
    if (animal.confidence > group.animal.confidence) {
      group.animal = animal;
    }
  }
  return Array.from(groups.values());
}

function parseAnimalDetection(raw: unknown): AnimalDetection | null {
  if (!raw || typeof raw !== 'object') return null;
  const data = raw as Partial<AnimalDetection>;
  const box = data.detectionBox ?? { ymin: 0, xmin: 0, ymax: 0, xmax: 0 };
  return {
    commonName:
      typeof data.commonName === 'string' && data.commonName.trim()
        ? data.commonName.trim()
        : 'Unidentified Animal',
    scientificName: typeof data.scientificName === 'string' ? data.scientificName : '',
    category: normalizeCategory(data.category),
    confidence:
      typeof data.confidence === 'number' && !Number.isNaN(data.confidence)
        ? Math.max(0, Math.min(100, Number(data.confidence.toFixed(1))))
        : 0,
    detectionBox: {
      ymin: clampCoord(box.ymin, 0),
      xmin: clampCoord(box.xmin, 0),
      ymax: clampCoord(box.ymax, 0),
      xmax: clampCoord(box.xmax, 0),
    },
    observedActivity: typeof data.observedActivity === 'string' ? data.observedActivity : '',
    iucnStatus: typeof data.iucnStatus === 'string' ? data.iucnStatus : '',
    habitatBiome: typeof data.habitatBiome === 'string' ? data.habitatBiome : '',
    primaryBehaviorSummary:
      typeof data.primaryBehaviorSummary === 'string' ? data.primaryBehaviorSummary : '',
    behaviorKeyPoints: Array.isArray(data.behaviorKeyPoints)
      ? data.behaviorKeyPoints.filter((x): x is string => typeof x === 'string')
      : [],
    ecologicalKnowledgePoints: Array.isArray(data.ecologicalKnowledgePoints)
      ? data.ecologicalKnowledgePoints.filter((x): x is string => typeof x === 'string')
      : [],
    acousticAndMovementSignals:
      typeof data.acousticAndMovementSignals === 'string' ? data.acousticAndMovementSignals : '',
    conservationInsight: typeof data.conservationInsight === 'string' ? data.conservationInsight : '',
  };
}

const ATLAS_GUILD_TAXON_IDS: Record<AtlasGuildKey, number> = {
  all: 1,
  mammals: 40151,
  birds: 3,
  reptiles: 26036,
  amphibians: 20978,
  marine: 47178,
  insects: 47158,
  arachnids: 47119,
  molluscs: 47115,
};

export function resolveAtlasTaxonId(guild: string | undefined): number {
  if (!guild) return 1;
  const key = guild.toLowerCase() as AtlasGuildKey;
  return ATLAS_GUILD_TAXON_IDS[key] ?? 1;
}

function toTitleCase(input: string): string {
  return input
    .trim()
    .split(/\s+/)
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1).toLowerCase())
    .join(' ');
}

export interface RawAtlasTaxon {
  id?: unknown;
  name?: unknown;
  rank?: unknown;
  preferred_common_name?: unknown;
  iconic_taxon_name?: unknown;
  observations_count?: unknown;
  wikipedia_url?: unknown;
  conservation_status?: { status_name?: unknown } | null;
  default_photo?: { medium_url?: unknown; url?: unknown } | null;
}

export function normalizeAtlasTaxaResponse(rawResults: unknown): GlobalSpeciesEntry[] {
  if (!Array.isArray(rawResults)) return [];

  const seen = new Set<number>();
  const entries: GlobalSpeciesEntry[] = [];

  for (const item of rawResults) {
    if (!item || typeof item !== 'object') continue;
    const taxon = item as RawAtlasTaxon;
    if (typeof taxon.id !== 'number' || seen.has(taxon.id)) continue;
    if (typeof taxon.name !== 'string' || !taxon.name.trim()) continue;

    seen.add(taxon.id);

    const scientificName = taxon.name.trim();
    const commonName =
      typeof taxon.preferred_common_name === 'string' &&
      taxon.preferred_common_name.trim()
        ? toTitleCase(taxon.preferred_common_name)
        : scientificName;

    const rawStatus = taxon.conservation_status?.status_name;
    const conservationStatus =
      typeof rawStatus === 'string' && rawStatus.trim()
        ? toTitleCase(rawStatus)
        : 'Documented Taxon';

    const photoUrl =
      typeof taxon.default_photo?.medium_url === 'string' &&
      taxon.default_photo.medium_url
        ? taxon.default_photo.medium_url
        : typeof taxon.default_photo?.url === 'string' && taxon.default_photo.url
        ? taxon.default_photo.url
        : null;

    entries.push({
      id: taxon.id,
      commonName,
      scientificName,
      taxonomicClass:
        typeof taxon.iconic_taxon_name === 'string' && taxon.iconic_taxon_name
          ? taxon.iconic_taxon_name
          : 'Animalia',
      conservationStatus,
      observationsCount:
        typeof taxon.observations_count === 'number' && taxon.observations_count >= 0
          ? taxon.observations_count
          : 0,
      photoUrl,
      wikipediaUrl:
        typeof taxon.wikipedia_url === 'string' && taxon.wikipedia_url
          ? taxon.wikipedia_url
          : null,
    });
  }

  return entries;
}

const IUCN_PRIORITY_ORDER: Record<IucnStatusCode, number> = {
  CR: 0,
  EN: 1,
  VU: 2,
  NT: 3,
  LC: 4,
  DD: 5,
  NE: 6,
};

export interface SpeciesDatabaseFilterOptions {
  searchQuery: string;
  taxonomicClass: TaxonomicClassFilter;
  iucnFilter: IucnStatusFilter;
  sortBy: SpeciesSortKey;
}

export function filterSpeciesDatabase(
  entries: SpeciesDatabaseEntry[],
  options: SpeciesDatabaseFilterOptions
): SpeciesDatabaseEntry[] {
  const q = options.searchQuery.trim().toLowerCase();

  const filtered = entries.filter((entry) => {
    if (
      options.taxonomicClass !== 'All' &&
      entry.taxonomicClass !== options.taxonomicClass
    ) {
      return false;
    }

    if (options.iucnFilter !== 'All' && entry.iucnCode !== options.iucnFilter) {
      return false;
    }

    if (!q) return true;

    const haystack = [
      entry.commonName,
      entry.scientificName,
      entry.taxonomicClass,
      entry.taxonomicOrder,
      entry.family,
      entry.biome,
      entry.geographicRange,
      entry.dietGuild,
      entry.iucnLabel,
    ]
      .join(' ')
      .toLowerCase();

    return haystack.includes(q);
  });

  return [...filtered].sort((a, b) => {
    if (options.sortBy === 'priority') {
      const diff = IUCN_PRIORITY_ORDER[a.iucnCode] - IUCN_PRIORITY_ORDER[b.iucnCode];
      if (diff !== 0) return diff;
      return a.commonName.localeCompare(b.commonName);
    }

    if (options.sortBy === 'class') {
      const classDiff = a.taxonomicClass.localeCompare(b.taxonomicClass);
      if (classDiff !== 0) return classDiff;
      return a.commonName.localeCompare(b.commonName);
    }

    return a.commonName.localeCompare(b.commonName);
  });
}

import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildTelemetrySummary,
  filterAnalysisRecords,
  filterSpeciesDatabase,
  formatConfidenceLabel,
  groupDetectionsBySpecies,
  groupObservationLocations,
  normalizeAtlasTaxaResponse,
  parsePersistedDetectionRecords,
  parseLiveDetectionResponse,
  resolveAtlasTaxonId,
  validateMediaFile,
} from './wildlifeAnalytics';
import { SPECIES_DATABASE } from '../data/wildlifeCatalog';
import type { MonitoringRecord } from '../types/wildlife';

const LIVE_RECORDS: MonitoringRecord[] = [
  {
    id: 'live-1',
    species: 'Bengal Tiger',
    scientificName: 'Panthera tigris tigris',
    category: 'carnivore',
    sourceType: 'Live Camera',
    behaviorLabel: 'Territorial Patrol',
    confidence: 96.4,
    timestampLabel: '06:05:12',
    summary: 'Detected in live camera feed moving across trail.',
    iucnStatus: 'Endangered',
  },
  {
    id: 'live-2',
    species: 'Great Hornbill',
    scientificName: 'Buceros bicornis',
    category: 'avian',
    sourceType: 'Image Upload',
    behaviorLabel: 'Perched Vigilance',
    confidence: 88.6,
    timestampLabel: '06:08:40',
    summary: 'Uploaded frame showing perched hornbill.',
    iucnStatus: 'Vulnerable',
  },
];

test('validateMediaFile accepts valid wildlife images and rejects oversized or unsupported files', () => {
  assert.deepEqual(
    validateMediaFile({ name: 'tiger_frame.jpg', type: 'image/jpeg', size: 2_400_000 }),
    { valid: true, mediaKind: 'image' }
  );

  const tooLarge = validateMediaFile({
    name: 'huge.png',
    type: 'image/png',
    size: 20 * 1024 * 1024,
  });
  assert.equal(tooLarge.valid, false);
  assert.match(tooLarge.error ?? '', /15 MB/);

  const badMime = validateMediaFile({
    name: 'notes.txt',
    type: 'text/plain',
    size: 1024,
  });
  assert.equal(badMime.valid, false);
});

test('buildTelemetrySummary starts at zero when empty and computes live session stats accurately', () => {
  assert.deepEqual(buildTelemetrySummary([]), {
    totalDetections: 0,
    uniqueSpeciesCount: 0,
    averageConfidence: 0,
    liveCameraDetections: 0,
    behaviorBreakdown: [],
  });

  const summary = buildTelemetrySummary(LIVE_RECORDS);
  assert.equal(summary.totalDetections, 2);
  assert.equal(summary.uniqueSpeciesCount, 2);
  assert.equal(summary.liveCameraDetections, 1);
  assert.equal(summary.averageConfidence, 92.5);
  assert.equal(summary.behaviorBreakdown.length, 2);
});

test('groupObservationLocations combines species from the same observation and ignores missing GPS', () => {
  const location = {
    latitude: 12.97161,
    longitude: 77.59461,
    accuracyMeters: 25,
    capturedAt: '2026-11-28T17:00:00.000Z',
  };
  const groups = groupObservationLocations([
    { ...LIVE_RECORDS[0], observationId: 'frame-1', location },
    {
      ...LIVE_RECORDS[1],
      observationId: 'frame-1',
      location: { ...location, latitude: 12.97162 },
    },
    { ...LIVE_RECORDS[0], observationId: 'frame-2', location },
    {
      ...LIVE_RECORDS[1],
      observationId: 'frame-3',
      location: { ...location, latitude: 12.976 },
    },
    { ...LIVE_RECORDS[0], observationId: 'no-gps' },
  ]);

  assert.equal(groups.length, 2);
  assert.deepEqual(groups[0].species, ['Bengal Tiger', 'Great Hornbill']);
  assert.equal(groups[0].observationCount, 2);
  assert.equal(groups[0].accuracyMeters, 25);
  assert.deepEqual(groups[1].position, [12.976, 77.59461]);
});

test('filterAnalysisRecords filters by category and search text', () => {
  const carnivores = filterAnalysisRecords(LIVE_RECORDS, 'carnivore', '');
  assert.equal(carnivores.length, 1);
  assert.equal(carnivores[0].species, 'Bengal Tiger');

  const cameraHits = filterAnalysisRecords(LIVE_RECORDS, 'all', 'live camera');
  assert.equal(cameraHits.length, 1);
  assert.equal(cameraHits[0].species, 'Bengal Tiger');
});

test('formatConfidenceLabel maps thresholds accurately', () => {
  assert.deepEqual(formatConfidenceLabel(95.44), {
    formatted: '95.4%',
    tier: 'High Confidence',
  });
  assert.deepEqual(formatConfidenceLabel(81.2), {
    formatted: '81.2%',
    tier: 'Moderate Confidence',
  });
  assert.deepEqual(formatConfidenceLabel(62), {
    formatted: '62.0%',
    tier: 'Review Needed',
  });
});

test('parseLiveDetectionResponse handles detected and empty-frame responses safely', () => {
  const rawDetected = JSON.stringify({
    animalDetected: true,
    commonName: 'Indian Leopard',
    scientificName: 'Panthera pardus fusca',
    category: 'carnivore',
    confidence: 94.23,
    detectionBox: { ymin: 120, xmin: 200, ymax: 880, xmax: 1200 },
    observedActivity: 'Resting on branch',
    iucnStatus: 'Vulnerable',
    habitatBiome: 'Tropical Moist Broadleaf Forest',
    primaryBehaviorSummary: 'Solitary arboreal resting posture.',
    behaviorKeyPoints: ['Elevated canopy ambush vantage'],
    ecologicalKnowledgePoints: ['Nocturnal forest edge predator'],
    acousticAndMovementSignals: 'Low rasping territorial call.',
    conservationInsight: 'Preserve forest corridor connectivity.',
  });

  const parsed = parseLiveDetectionResponse(rawDetected);
  assert.ok(parsed);
  assert.equal(parsed.animalDetected, true);
  assert.equal(parsed.confidence, 94.2);
  assert.equal(parsed.detectionBox.xmax, 1000);
  assert.equal(parsed.animals.length, 1);

  const rawEmpty = JSON.stringify({
    animalDetected: false,
    commonName: 'No animal detected',
    scientificName: '',
    category: 'other',
    confidence: 0,
    detectionBox: { ymin: 0, xmin: 0, ymax: 0, xmax: 0 },
    observedActivity: '',
    iucnStatus: '',
    habitatBiome: '',
    primaryBehaviorSummary: '',
    behaviorKeyPoints: [],
    ecologicalKnowledgePoints: [],
    acousticAndMovementSignals: '',
    conservationInsight: '',
  });
  const emptyParsed = parseLiveDetectionResponse(rawEmpty);
  assert.ok(emptyParsed);
  assert.equal(emptyParsed.animalDetected, false);
  assert.equal(parseLiveDetectionResponse('invalid'), null);
});

test('parsePersistedDetectionRecords maps stored MongoDB records and rejects malformed data', () => {
  const [record] = parsePersistedDetectionRecords({
    source: 'mongodb',
    records: [
      {
        id: 'mongo-id-0',
        observationId: 'mongo-id',
        species: 'Bengal Tiger',
        scientificName: 'Panthera tigris',
        category: 'carnivore',
        sourceType: 'Live Camera',
        behaviorLabel: 'Moving',
        confidence: 91,
        detectedAt: '2026-12-10T00:00:00+00:00',
        summary: 'Walking on a forest trail',
        iucnStatus: 'Endangered',
      },
    ],
  });

  assert.equal(record.id, 'mongo-id-0');
  assert.equal(record.species, 'Bengal Tiger');
  assert.equal(record.category, 'carnivore');
  assert.equal(record.sourceType, 'Live Camera');
  assert.equal(record.confidence, 91);
  assert.throws(() => parsePersistedDetectionRecords({ records: [{}] }), /missing required fields/);
});

test('parseLiveDetectionResponse preserves multiple individual animal detections', () => {
  const parsed = parseLiveDetectionResponse(
    JSON.stringify({
      animalDetected: true,
      commonName: 'Tiger',
      confidence: 95,
      detectionBox: { ymin: 50, xmin: 40, ymax: 500, xmax: 450 },
      animals: [
        {
          commonName: 'Tiger',
          confidence: 95,
          detectionBox: { ymin: 50, xmin: 40, ymax: 500, xmax: 450 },
        },
        {
          commonName: 'Elephant',
          confidence: 88,
          detectionBox: { ymin: 200, xmin: 520, ymax: 900, xmax: 980 },
        },
      ],
    })
  );

  assert.ok(parsed);
  assert.equal(parsed.animals.length, 2);
  assert.equal(parsed.animals[1].commonName, 'Elephant');
  assert.equal(parsed.animals[1].detectionBox.xmax, 980);
  assert.equal(parsed.animals[1].confidence, 88);
});

test('groupDetectionsBySpecies shows repeated species details once and counts individuals', () => {
  const parsed = parseLiveDetectionResponse(
    JSON.stringify({
      animalDetected: true,
      commonName: 'Tiger',
      animals: [
        {
          commonName: 'Tiger',
          scientificName: 'Panthera tigris',
          confidence: 90,
          detectionBox: { ymin: 40, xmin: 20, ymax: 500, xmax: 450 },
        },
        {
          commonName: 'Bengal Tiger',
          scientificName: 'Panthera tigris',
          confidence: 96,
          detectionBox: { ymin: 60, xmin: 520, ymax: 800, xmax: 950 },
        },
        {
          commonName: 'Elephant',
          scientificName: 'Elephas maximus',
          confidence: 88,
          detectionBox: { ymin: 100, xmin: 100, ymax: 700, xmax: 600 },
        },
      ],
    })
  );
  assert.ok(parsed);

  const groups = groupDetectionsBySpecies(parsed.animals);
  assert.equal(parsed.animals.length, 3);
  assert.equal(groups.length, 2);
  assert.equal(groups[0].count, 2);
  assert.equal(groups[0].animal.commonName, 'Bengal Tiger');
  assert.equal(groups[0].animal.confidence, 96);
});

test('resolveAtlasTaxonId and normalizeAtlasTaxaResponse map global wildlife taxa cleanly', () => {
  assert.equal(resolveAtlasTaxonId('mammals'), 40151);
  assert.equal(resolveAtlasTaxonId('birds'), 3);
  assert.equal(resolveAtlasTaxonId('unknown'), 1);

  const normalized = normalizeAtlasTaxaResponse([
    {
      id: 41967,
      name: 'Panthera uncia',
      preferred_common_name: 'snow leopard',
      iconic_taxon_name: 'Mammalia',
      observations_count: 1420,
      conservation_status: { status_name: 'vulnerable' },
      default_photo: { medium_url: 'https://example.org/snow-leopard.jpg' },
      wikipedia_url: 'https://en.wikipedia.org/wiki/Snow_leopard',
    },
    {
      id: 41967,
      name: 'Panthera uncia',
    },
  ]);

  assert.equal(normalized.length, 1);
  assert.equal(normalized[0].commonName, 'Snow Leopard');
  assert.equal(normalized[0].conservationStatus, 'Vulnerable');
  assert.equal(normalized[0].taxonomicClass, 'Mammalia');
  assert.equal(normalized[0].photoUrl, 'https://example.org/snow-leopard.jpg');
});

test('filterSpeciesDatabase filters by search query, taxonomic class, IUCN code, and sort order', () => {
  const allByPriority = filterSpeciesDatabase(SPECIES_DATABASE, {
    searchQuery: '',
    taxonomicClass: 'All',
    iucnFilter: 'All',
    sortBy: 'priority',
  });
  assert.equal(allByPriority.length, SPECIES_DATABASE.length);
  assert.equal(allByPriority[0].iucnCode, 'EN');

  const scientificSearch = filterSpeciesDatabase(SPECIES_DATABASE, {
    searchQuery: 'Panthera uncia',
    taxonomicClass: 'All',
    iucnFilter: 'All',
    sortBy: 'name',
  });
  assert.equal(scientificSearch.length, 1);
  assert.equal(scientificSearch[0].commonName, 'Snow Leopard');

  const avianOnly = filterSpeciesDatabase(SPECIES_DATABASE, {
    searchQuery: '',
    taxonomicClass: 'Aves',
    iucnFilter: 'All',
    sortBy: 'name',
  });
  assert.equal(avianOnly.length, 2);
  assert.deepEqual(
    avianOnly.map((s) => s.commonName),
    ['Great Hornbill', 'Peregrine Falcon']
  );

  const endangeredReptiles = filterSpeciesDatabase(SPECIES_DATABASE, {
    searchQuery: 'volcanic',
    taxonomicClass: 'Reptilia',
    iucnFilter: 'EN',
    sortBy: 'class',
  });
  assert.equal(endangeredReptiles.length, 1);
  assert.equal(endangeredReptiles[0].commonName, 'Komodo Dragon');
});

test('filterSpeciesDatabase sorts newly supported IUCN statuses by conservation priority', () => {
  const base = SPECIES_DATABASE[0];
  const sorted = filterSpeciesDatabase(
    [
      { ...base, id: 'not-evaluated', commonName: 'Not Evaluated', iucnCode: 'NE' },
      { ...base, id: 'data-deficient', commonName: 'Data Deficient', iucnCode: 'DD' },
      { ...base, id: 'near-threatened', commonName: 'Near Threatened', iucnCode: 'NT' },
      { ...base, id: 'critically-endangered', commonName: 'Critically Endangered', iucnCode: 'CR' },
    ],
    {
      searchQuery: '',
      taxonomicClass: 'All',
      iucnFilter: 'All',
      sortBy: 'priority',
    }
  );

  assert.deepEqual(
    sorted.map((species) => species.iucnCode),
    ['CR', 'NT', 'DD', 'NE']
  );
});



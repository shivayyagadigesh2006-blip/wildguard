import { useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  ArrowUpRight,
  LayoutGrid,
  List,
  Search,
  X,
} from 'lucide-react';
import { SPECIES_DATABASE } from '../data/wildlifeCatalog';
import type {
  IucnStatusFilter,
  SpeciesDatabaseEntry,
  SpeciesSortKey,
  TaxonomicClassFilter,
} from '../types/wildlife';
import { filterSpeciesDatabase } from '../utils/wildlifeAnalytics';
import { apiUrl } from '../utils/api';

interface SpeciesDatabaseProps {
  onOpenObservatory: () => void;
}

const EASE = [0.16, 1, 0.3, 1] as const;

const CLASS_FILTERS: Array<{ key: TaxonomicClassFilter; label: string }> = [
  { key: 'All', label: 'All Classes' },
  { key: 'Mammalia', label: 'Mammalia' },
  { key: 'Aves', label: 'Aves' },
  { key: 'Reptilia', label: 'Reptilia' },
  { key: 'Amphibia', label: 'Amphibia' },
];

const IUCN_FILTERS: Array<{ key: IucnStatusFilter; label: string }> = [
  { key: 'All', label: 'All IUCN Statuses' },
  { key: 'CR', label: 'Critically Endangered (CR)' },
  { key: 'EN', label: 'Endangered (EN)' },
  { key: 'VU', label: 'Vulnerable (VU)' },
  { key: 'NT', label: 'Near Threatened (NT)' },
  { key: 'LC', label: 'Least Concern (LC)' },
  { key: 'DD', label: 'Data Deficient (DD)' },
  { key: 'NE', label: 'Not Evaluated (NE)' },
];

function formatIucnAccent(code: SpeciesDatabaseEntry['iucnCode']): string {
  if (code === 'CR' || code === 'EN') return 'text-[#b5482e]';
  if (code === 'VU' || code === 'NT') return 'text-[#9e6f1e]';
  return 'text-[#526B45]';
}

function isSpeciesDatabaseEntry(value: unknown): value is SpeciesDatabaseEntry {
  if (!value || typeof value !== 'object') return false;
  const entry = value as Record<string, unknown>;
  return (
    typeof entry.id === 'string' &&
    typeof entry.commonName === 'string' &&
    typeof entry.scientificName === 'string' &&
    typeof entry.taxonomicClass === 'string' &&
    typeof entry.iucnCode === 'string' &&
    typeof entry.iucnLabel === 'string' &&
    typeof entry.thumbnailUrl === 'string'
  );
}

function SpeciesImage({
  species,
  className,
  linkToSource = false,
}: {
  species: SpeciesDatabaseEntry;
  className: string;
  linkToSource?: boolean;
}) {
  const imageContainerRef = useRef<HTMLDivElement | null>(null);
  const fallbackAttemptedRef = useRef(false);
  const [imageUrl, setImageUrl] = useState<string | null>(
    species.thumbnailUrl || null
  );
  const [sourceUrl, setSourceUrl] = useState<string | null>(null);
  const [isLoadingFallback, setIsLoadingFallback] = useState(false);
  const [imageError, setImageError] = useState<string | null>(null);

  useEffect(() => {
    fallbackAttemptedRef.current = false;
    setImageUrl(species.thumbnailUrl || null);
    setSourceUrl(null);
    setIsLoadingFallback(false);
    setImageError(null);
  }, [species.id, species.thumbnailUrl]);

  useEffect(() => {
    if (imageUrl || fallbackAttemptedRef.current) return;
    const placeholder = imageContainerRef.current;
    if (!placeholder) return;

    const controller = new AbortController();
    const loadFallbackPhoto = async () => {
      fallbackAttemptedRef.current = true;
      setIsLoadingFallback(true);
      setImageError(null);
      try {
        const candidates = [
          ...new Set([species.commonName, species.scientificName].filter(Boolean)),
        ];
        let photoFound = false;
        let lastLookupError: string | null = null;
        for (const candidate of candidates) {
          try {
            const response = await fetch(
              apiUrl(`/api/species/detail?name=${encodeURIComponent(candidate)}`),
              { signal: controller.signal }
            );
            if (!response.ok) {
              lastLookupError = `Photo lookup failed (${response.status}).`;
              continue;
            }
            const payload: unknown = await response.json();
            if (!payload || typeof payload !== 'object') {
              lastLookupError = 'Photo lookup returned invalid data.';
              continue;
            }
            const data = payload as { thumbnailUrl?: unknown; articleUrl?: unknown };
            if (typeof data.thumbnailUrl !== 'string' || !data.thumbnailUrl) {
              lastLookupError = `No photo was found for ${candidate}.`;
              continue;
            }

            setImageUrl(data.thumbnailUrl);
            setSourceUrl(
              typeof data.articleUrl === 'string' && data.articleUrl
                ? data.articleUrl
                : data.thumbnailUrl
            );
            photoFound = true;
            break;
          } catch {
            if (controller.signal.aborted) return;
            lastLookupError = `Unable to reach the photo source for ${candidate}.`;
          }
        }
        if (!photoFound) {
          throw new Error(
            lastLookupError ?? `No online photo is available for ${species.commonName}.`
          );
        }
      } catch (error) {
        if (controller.signal.aborted) return;
        setImageError(
          error instanceof Error
            ? error.message
            : `Unable to load a photo for ${species.commonName}.`
        );
      } finally {
        if (!controller.signal.aborted) setIsLoadingFallback(false);
      }
    };

    if (typeof IntersectionObserver === 'undefined') {
      void loadFallbackPhoto();
      return () => controller.abort();
    }

    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          observer.disconnect();
          void loadFallbackPhoto();
        }
      },
      { rootMargin: '200px' }
    );
    observer.observe(placeholder);
    return () => {
      observer.disconnect();
      controller.abort();
    };
  }, [imageUrl, species.commonName]);

  if (!imageUrl) {
    return (
      <div
        ref={imageContainerRef}
        role="img"
        aria-label={
          imageError
            ? `${imageError} Photo unavailable for ${species.commonName}.`
            : `Loading photo for ${species.commonName}.`
        }
        className={`${className} flex items-center justify-center text-center text-xs text-[#D7CEB8]/75`}
      >
        {imageError
          ? 'Photo unavailable'
          : isLoadingFallback
            ? 'Finding photo…'
            : 'Photo loading nearby…'}
      </div>
    );
  }

  const image = (
    <img
      src={imageUrl}
      alt={`${species.commonName} (${species.scientificName})`}
      loading="lazy"
      className={className}
      onError={() => {
        setImageUrl(null);
        if (fallbackAttemptedRef.current) {
          setImageError(`The photo for ${species.commonName} could not be loaded.`);
        }
      }}
    />
  );
  if (!linkToSource) return image;

  return (
    <a
      href={sourceUrl ?? imageUrl}
      target="_blank"
      rel="noreferrer"
      aria-label={`Open photo source for ${species.commonName} in a new tab`}
    >
      {image}
    </a>
  );
}

function SpeciesDetailDrawer({
  species,
  onClose,
  onOpenObservatory,
}: {
  species: SpeciesDatabaseEntry;
  onClose: () => void;
  onOpenObservatory: () => void;
}) {
  return (
    <motion.div
      key={species.id}
      role="region"
      aria-label={`Scientific profile for ${species.commonName}`}
      initial={{ opacity: 0, y: 12 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, y: -8 }}
      transition={{ duration: 0.3, ease: EASE }}
      className="mt-8 overflow-hidden rounded-2xl border border-[#D6AC63]/25 bg-gradient-to-br from-[#183626] to-[#102A20] p-5 text-[#FAFAF5] shadow-[0_20px_50px_rgba(0,0,0,0.2)] sm:p-8"
    >
      <div className="flex flex-wrap items-start justify-between gap-4 pb-5 border-b border-[#D7CEB8]/15">
        <div>
          <p className="text-xs font-mono tracking-wider text-[#D6AC63]">
            {species.taxonomicClass} · {species.taxonomicOrder} · {species.family}
          </p>
          <h3 className="font-serif text-3xl sm:text-4xl font-medium text-[#FAFAF5] mt-1">
            {species.commonName}
          </h3>
          <p className="font-serif italic text-lg text-[#D7CEB8]">
            {species.scientificName}
          </p>
        </div>

        <button
          type="button"
          onClick={onClose}
          aria-label="Close scientific profile"
          className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium border border-[#D7CEB8]/25 text-[#D7CEB8] hover:text-[#FAFAF5] hover:border-[#D6AC63] transition-colors cursor-pointer"
        >
          <X className="w-3.5 h-3.5" />
          <span>Close Dossier</span>
        </button>
      </div>

      <div className="mt-6 grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
        <div className="lg:col-span-5 aspect-[4/3] overflow-hidden rounded-xl bg-[#091711]">
          <SpeciesImage
            species={species}
            className="w-full h-full object-cover"
            linkToSource
          />
        </div>

        <div className="lg:col-span-7 space-y-5">
          <p className="text-base leading-relaxed text-[#F3F0E5]">
            {species.fieldSummary}
          </p>

          <dl className="grid grid-cols-2 sm:grid-cols-3 gap-x-6 gap-y-4 py-4 border-t border-b border-[#D7CEB8]/15 text-xs">
            <div>
              <dt className="text-[#D7CEB8]/60 uppercase tracking-wider mb-1">
                IUCN Red List
              </dt>
              <dd className="font-mono font-medium text-[#D6AC63]">
                {species.iucnCode} · {species.iucnLabel}
              </dd>
            </div>
            <div>
              <dt className="text-[#D7CEB8]/60 uppercase tracking-wider mb-1">
                Population Trend
              </dt>
              <dd className="font-medium text-[#FAFAF5]">{species.populationTrend}</dd>
            </div>
            <div>
              <dt className="text-[#D7CEB8]/60 uppercase tracking-wider mb-1">
                Typical Mass
              </dt>
              <dd className="font-mono tabular-nums text-[#FAFAF5]">
                {species.typicalMass}
              </dd>
            </div>
            <div>
              <dt className="text-[#D7CEB8]/60 uppercase tracking-wider mb-1">
                Lifespan
              </dt>
              <dd className="font-mono tabular-nums text-[#FAFAF5]">
                {species.lifespanYears}
              </dd>
            </div>
            <div>
              <dt className="text-[#D7CEB8]/60 uppercase tracking-wider mb-1">
                Trophic Guild
              </dt>
              <dd className="text-[#FAFAF5]">{species.dietGuild}</dd>
            </div>
            <div>
              <dt className="text-[#D7CEB8]/60 uppercase tracking-wider mb-1">
                Activity Cycle
              </dt>
              <dd className="text-[#FAFAF5]">{species.activityPattern}</dd>
            </div>
          </dl>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-5 text-xs">
            <div>
              <p className="font-medium text-[#D6AC63] mb-1">
                Primary Biome &amp; Geographic Range
              </p>
              <p className="text-[#D7CEB8] leading-relaxed">
                {species.biome} — {species.geographicRange}
              </p>
            </div>
            <div>
              <p className="font-medium text-[#D6AC63] mb-1">
                Bioacoustic &amp; Behavioral Signature
              </p>
              <p className="text-[#D7CEB8] leading-relaxed">
                {species.acousticAndBehaviorTrait}
              </p>
            </div>
          </div>

          {species.detailedGuide && (
            <section className="pt-5 border-t border-[#D7CEB8]/15 space-y-5">
              <h4 className="font-serif text-xl text-[#FAFAF5]">Wildlife Guide Details</h4>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-5 text-xs">
                {species.detailedGuide.type && (
                  <div>
                    <p className="font-medium text-[#D6AC63] mb-1">Type &amp; Diet</p>
                    <p className="text-[#D7CEB8] leading-relaxed">
                      {species.detailedGuide.type}
                      {species.detailedGuide.diet ? ` · ${species.detailedGuide.diet}` : ''}
                    </p>
                  </div>
                )}
                {species.detailedGuide.habitat && (
                  <div>
                    <p className="font-medium text-[#D6AC63] mb-1">Habitat</p>
                    <p className="text-[#D7CEB8] leading-relaxed">
                      {species.detailedGuide.habitat}
                    </p>
                  </div>
                )}
                {species.detailedGuide.socialStructure && (
                  <div>
                    <p className="font-medium text-[#D6AC63] mb-1">Social Structure</p>
                    <p className="text-[#D7CEB8] leading-relaxed">
                      {species.detailedGuide.socialStructure}
                    </p>
                  </div>
                )}
                {species.detailedGuide.regions?.length ? (
                  <div>
                    <p className="font-medium text-[#D6AC63] mb-1">Regions</p>
                    <p className="text-[#D7CEB8] leading-relaxed">
                      {species.detailedGuide.regions.join(', ')}
                    </p>
                  </div>
                ) : null}
                {species.detailedGuide.physical &&
                  Object.keys(species.detailedGuide.physical).length > 0 && (
                    <div>
                      <p className="font-medium text-[#D6AC63] mb-1">Physical</p>
                      <ul className="space-y-1 text-[#D7CEB8]">
                        {Object.entries(species.detailedGuide.physical).map(([key, value]) => (
                          <li key={key}>
                            <span className="capitalize">{key.replaceAll('_', ' ')}</span>: {value}
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}
                {species.detailedGuide.lifespanWild && (
                  <p className="text-[#D7CEB8]">
                    Wild lifespan: {species.detailedGuide.lifespanWild}
                  </p>
                )}
                {species.detailedGuide.reproduction && (
                  <p className="text-[#D7CEB8]">
                    Reproduction: {species.detailedGuide.reproduction}
                  </p>
                )}
                {species.detailedGuide.dangerLevel && (
                  <p className="text-[#D7CEB8]">
                    Danger level: {species.detailedGuide.dangerLevel}
                  </p>
                )}
                {species.detailedGuide.communication && (
                  <p className="text-[#D7CEB8]">
                    Communication: {species.detailedGuide.communication}
                  </p>
                )}
              </div>
              {species.detailedGuide.behaviours?.length ? (
                <div>
                  <p className="font-medium text-[#D6AC63] mb-1">Behaviours</p>
                  <ul className="list-disc pl-5 space-y-1 text-[#D7CEB8]">
                    {species.detailedGuide.behaviours.map((item) => <li key={item}>{item}</li>)}
                  </ul>
                </div>
              ) : null}
              {species.detailedGuide.interestingFacts?.length ? (
                <div>
                  <p className="font-medium text-[#D6AC63] mb-1">Interesting Facts</p>
                  <ul className="list-disc pl-5 space-y-1 text-[#D7CEB8]">
                    {species.detailedGuide.interestingFacts.map((item) => <li key={item}>{item}</li>)}
                  </ul>
                </div>
              ) : null}
              {species.detailedGuide.threats?.length ? (
                <div>
                  <p className="font-medium text-[#D6AC63] mb-1">Threats</p>
                  <ul className="list-disc pl-5 space-y-1 text-[#D7CEB8]">
                    {species.detailedGuide.threats.map((item) => <li key={item}>{item}</li>)}
                  </ul>
                </div>
              ) : null}
              {species.detailedGuide.importantPoints?.length ? (
                <div>
                  <p className="font-medium text-[#D6AC63] mb-1">Important Points</p>
                  <ul className="list-disc pl-5 space-y-1 text-[#D7CEB8]">
                    {species.detailedGuide.importantPoints.map((item) => <li key={item}>{item}</li>)}
                  </ul>
                </div>
              ) : null}
              {(species.detailedGuide.encounterDo?.length ||
                species.detailedGuide.encounterDont?.length ||
                species.detailedGuide.ifAttacked ||
                species.detailedGuide.ifCharged) && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-5">
                  {species.detailedGuide.encounterDo?.length ? (
                    <div>
                      <p className="font-medium text-[#D6AC63] mb-1">If Encountered — Do</p>
                      <ul className="list-disc pl-5 space-y-1 text-[#D7CEB8]">
                        {species.detailedGuide.encounterDo.map((item) => <li key={item}>{item}</li>)}
                      </ul>
                    </div>
                  ) : null}
                  {species.detailedGuide.encounterDont?.length ? (
                    <div>
                      <p className="font-medium text-[#D6AC63] mb-1">If Encountered — Don’t</p>
                      <ul className="list-disc pl-5 space-y-1 text-[#D7CEB8]">
                        {species.detailedGuide.encounterDont.map((item) => <li key={item}>{item}</li>)}
                      </ul>
                    </div>
                  ) : null}
                  {(species.detailedGuide.ifAttacked || species.detailedGuide.ifCharged) && (
                    <p className="sm:col-span-2 text-[#D7CEB8] leading-relaxed">
                      {species.detailedGuide.ifAttacked || species.detailedGuide.ifCharged}
                    </p>
                  )}
                </div>
              )}
            </section>
          )}

          <div className="pt-2">
            <button
              type="button"
              onClick={onOpenObservatory}
              className="inline-flex items-center gap-2 px-5 py-2.5 text-xs font-medium bg-[#D6AC63] text-[#091711] hover:bg-[#e1bc79] rounded-sm transition-colors cursor-pointer"
            >
              <span>Detect in Live Observatory</span>
              <ArrowUpRight className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      </div>
    </motion.div>
  );
}

export function SpeciesDatabase({ onOpenObservatory }: SpeciesDatabaseProps) {
  const [searchQuery, setSearchQuery] = useState('');
  const [taxonomicClass, setTaxonomicClass] = useState<TaxonomicClassFilter>('All');
  const [iucnFilter, setIucnFilter] = useState<IucnStatusFilter>('All');
  const [sortBy, setSortBy] = useState<SpeciesSortKey>('priority');
  const [viewMode, setViewMode] = useState<'grid' | 'list'>('grid');
  const [selectedSpecies, setSelectedSpecies] = useState<SpeciesDatabaseEntry | null>(
    null
  );
  const [speciesDatabase, setSpeciesDatabase] = useState(SPECIES_DATABASE);
  const [speciesDataSource, setSpeciesDataSource] = useState('local');
  const [catalogError, setCatalogError] = useState<string | null>(null);
  const dossierRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    const loadSpeciesCatalog = async () => {
      try {
        const response = await fetch(apiUrl('/api/species/catalog'), {
          signal: controller.signal,
        });
        if (!response.ok) {
          throw new Error(`Species catalogue request failed (${response.status}).`);
        }
        const payload: unknown = await response.json();
        if (!payload || typeof payload !== 'object') {
          throw new Error('Species catalogue returned an invalid response.');
        }
        const data = payload as { species?: unknown; source?: unknown };
        if (!Array.isArray(data.species) || !data.species.every(isSpeciesDatabaseEntry)) {
          throw new Error('Species catalogue contains invalid entries.');
        }
        setSpeciesDatabase(data.species);
        setSpeciesDataSource(data.source === 'mongodb' ? 'mongodb' : 'local');
        setCatalogError(null);
      } catch (error) {
        if (controller.signal.aborted) return;
        setCatalogError(
          error instanceof Error ? error.message : 'Unable to load species catalogue.'
        );
      }
    };
    void loadSpeciesCatalog();
    return () => controller.abort();
  }, []);

  useEffect(() => {
    if (selectedSpecies && dossierRef.current) {
      dossierRef.current.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  }, [selectedSpecies]);

  const filteredSpecies = useMemo(
    () =>
      filterSpeciesDatabase(speciesDatabase, {
        searchQuery,
        taxonomicClass,
        iucnFilter,
        sortBy,
      }),
    [speciesDatabase, searchQuery, taxonomicClass, iucnFilter, sortBy]
  );

  const hasActiveFilters =
    searchQuery.trim() !== '' || taxonomicClass !== 'All' || iucnFilter !== 'All';

  const resetFilters = () => {
    setSearchQuery('');
    setTaxonomicClass('All');
    setIucnFilter('All');
    setSortBy('priority');
  };

  return (
    <section
      id="species-database"
      aria-label="Searchable wildlife species database"
      className="border-b border-[#102A20]/10 bg-gradient-to-b from-[#FAFAF5] to-[#F2F1E8] py-12 text-[#102A20] sm:py-16 lg:py-24"
    >
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-10">
        {/* Section Heading */}
        <motion.div
          initial={{ opacity: 0, y: 14 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.5, ease: EASE }}
          className="flex flex-col justify-between gap-5 border-b border-[#102A20]/12 pb-8 sm:pb-10 lg:flex-row lg:items-end lg:gap-6"
        >
          <div className="max-w-2xl">
            <p className="text-xs font-medium tracking-[0.22em] uppercase text-[#526B45] mb-3">
              Verified Taxonomic Field Database · {speciesDataSource === 'mongodb' ? 'MongoDB' : 'Local'}
            </p>
            <h2 className="font-serif text-4xl sm:text-5xl lg:text-6xl font-medium leading-[1.06] text-[#102A20]">
              Species Taxonomy &amp; Conservation Index.
            </h2>
          </div>

          <p className="text-sm sm:text-base text-[#102A20]/75 max-w-md lg:text-right leading-relaxed">
            Instantly filter curated field profiles across mammals, birds, reptiles, and
            amphibians by binomial taxonomy, habitat biome, or IUCN Red List status.
          </p>
        </motion.div>

        {catalogError && (
          <p role="alert" className="mt-5 text-xs text-[#9e3f2d]">
            {catalogError} Showing the bundled species records.
          </p>
        )}

        {/* Client-Side Search & Filter Bar */}
        <div className="mt-6 space-y-4 rounded-2xl border border-[#102A20]/10 bg-white/70 p-4 shadow-[0_12px_35px_rgba(16,42,32,0.06)] backdrop-blur-xl sm:mt-8 sm:space-y-5 sm:p-6">
          <div className="flex flex-col lg:flex-row gap-4 items-stretch lg:items-center justify-between">
            <div className="relative flex-1">
              <Search
                aria-hidden="true"
                className="w-4 h-4 text-[#526B45] absolute left-3.5 top-1/2 -translate-y-1/2"
              />
              <input
                type="search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                aria-label="Search wildlife species database"
                placeholder="Filter by common name, binomial (e.g. Panthera uncia), family, biome, or range..."
                className="w-full rounded-xl border border-[#102A20]/15 bg-[#FAFAF5] py-3 pl-10 pr-10 text-sm text-[#102A20] placeholder:text-[#102A20]/45 focus:border-[#526B45] focus:outline-none focus:ring-2 focus:ring-[#526B45]/15"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  aria-label="Clear species database search"
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-[#102A20]/55 hover:text-[#102A20] cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-3">
              <label className="inline-flex items-center gap-2 text-xs text-[#102A20]/75">
                <span className="whitespace-nowrap">IUCN Status</span>
                <select
                  aria-label="Filter by IUCN conservation status"
                  value={iucnFilter}
                  onChange={(e) => setIucnFilter(e.target.value as IucnStatusFilter)}
                  className="cursor-pointer rounded-xl border border-[#102A20]/15 bg-[#FAFAF5] px-3 py-2.5 text-xs font-medium text-[#102A20] focus:border-[#526B45] focus:outline-none focus:ring-2 focus:ring-[#526B45]/15"
                >
                  {IUCN_FILTERS.map((opt) => (
                    <option key={opt.key} value={opt.key}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </label>

              <label className="inline-flex items-center gap-2 text-xs text-[#102A20]/75">
                <span className="whitespace-nowrap">Sort</span>
                <select
                  aria-label="Sort species database"
                  value={sortBy}
                  onChange={(e) => setSortBy(e.target.value as SpeciesSortKey)}
                  className="cursor-pointer rounded-xl border border-[#102A20]/15 bg-[#FAFAF5] px-3 py-2.5 text-xs font-medium text-[#102A20] focus:border-[#526B45] focus:outline-none focus:ring-2 focus:ring-[#526B45]/15"
                >
                  <option value="priority">Conservation Priority</option>
                  <option value="name">Common Name (A–Z)</option>
                  <option value="class">Taxonomic Class</option>
                </select>
              </label>

              <div
                role="group"
                aria-label="Species database layout mode"
                className="inline-flex items-center gap-1 p-1 bg-[#FAFAF5] border border-[#102A20]/15"
              >
                <button
                  type="button"
                  aria-label="Grid view"
                  aria-pressed={viewMode === 'grid'}
                  onClick={() => setViewMode('grid')}
                  className={`p-2 transition-colors cursor-pointer ${
                    viewMode === 'grid'
                      ? 'bg-[#102A20] text-[#FAFAF5]'
                      : 'text-[#102A20]/65 hover:text-[#102A20]'
                  }`}
                >
                  <LayoutGrid className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  aria-label="List view"
                  aria-pressed={viewMode === 'list'}
                  onClick={() => setViewMode('list')}
                  className={`p-2 transition-colors cursor-pointer ${
                    viewMode === 'list'
                      ? 'bg-[#102A20] text-[#FAFAF5]'
                      : 'text-[#102A20]/65 hover:text-[#102A20]'
                  }`}
                >
                  <List className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          </div>

          {/* Taxonomic Class Segmented Bar */}
          <div className="flex flex-wrap items-center justify-between gap-4 pt-3 border-t border-[#102A20]/10">
            <div
              role="group"
              aria-label="Filter species database by taxonomic class"
              className="flex flex-wrap items-center gap-1 p-1 bg-[#D7CEB8]/40 rounded-sm"
            >
              {CLASS_FILTERS.map((cls) => {
                const active = taxonomicClass === cls.key;
                return (
                  <button
                    key={cls.key}
                    type="button"
                    onClick={() => setTaxonomicClass(cls.key)}
                    className={`relative px-3.5 py-2 text-xs font-medium rounded-sm transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                      active
                        ? 'text-[#FAFAF5]'
                        : 'text-[#102A20]/75 hover:text-[#102A20]'
                    }`}
                  >
                    {active && (
                      <motion.span
                        layoutId="species-db-class-active"
                        transition={{ type: 'spring', stiffness: 400, damping: 32 }}
                        className="absolute inset-0 bg-[#102A20] rounded-sm"
                      />
                    )}
                    <span className="relative z-10">{cls.label}</span>
                  </button>
                );
              })}
            </div>

            <div className="flex items-center gap-4 text-xs text-[#526B45]">
              <span className="font-mono tabular-nums">
                Showing {filteredSpecies.length} of {speciesDatabase.length} species
              </span>
              {hasActiveFilters && (
                <button
                  type="button"
                  onClick={resetFilters}
                  className="underline text-[#102A20] hover:text-[#526B45] cursor-pointer"
                >
                  Reset filters
                </button>
              )}
            </div>
          </div>
        </div>

        {/* Selected Scientific Dossier Drawer */}
        <div ref={dossierRef} className="scroll-mt-24">
          <AnimatePresence mode="wait">
            {selectedSpecies && (
              <SpeciesDetailDrawer
                species={selectedSpecies}
                onClose={() => setSelectedSpecies(null)}
                onOpenObservatory={onOpenObservatory}
              />
            )}
          </AnimatePresence>
        </div>

        {/* Filtered Results */}
        {filteredSpecies.length === 0 ? (
          <div className="mt-10 p-12 bg-[#F3F0E5] border border-[#102A20]/12 text-center">
            <p className="font-serif text-2xl text-[#102A20] mb-2">
              No documented species match your current filters.
            </p>
            <p className="text-sm text-[#102A20]/70 mb-5">
              Try broadening your search keywords, switching taxonomic classes, or resetting
              the IUCN Red List filter.
            </p>
            <button
              type="button"
              onClick={resetFilters}
              className="px-5 py-2.5 text-xs font-medium bg-[#102A20] text-[#FAFAF5] hover:bg-[#193d2f] rounded-sm transition-colors cursor-pointer"
            >
              Reset Database Filters
            </button>
          </div>
        ) : viewMode === 'grid' ? (
          <div className="mt-7 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:mt-10 lg:grid-cols-3 lg:gap-5">
            {filteredSpecies.map((species, idx) => {
              const isSelected = selectedSpecies?.id === species.id;
              return (
                <motion.button
                  key={species.id}
                  type="button"
                  initial={{ opacity: 0, y: 14 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{
                    duration: 0.4,
                    delay: Math.min(idx * 0.04, 0.24),
                    ease: EASE,
                  }}
                  whileHover={{ y: -3 }}
                  whileTap={{ scale: 0.99 }}
                  onClick={() =>
                    setSelectedSpecies((prev) =>
                      prev?.id === species.id ? null : species
                    )
                  }
                  className={`group flex flex-col justify-between overflow-hidden rounded-2xl border bg-white text-left shadow-[0_12px_30px_rgba(16,42,32,0.06)] transition-all duration-300 hover:-translate-y-1 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#102A20] ${
                    isSelected
                      ? 'border-[#526B45]/60 ring-2 ring-[#526B45]/15 shadow-xl'
                      : 'border-[#102A20]/10 hover:border-[#526B45]/35 hover:shadow-xl'
                  }`}
                >
                  <div>
                    <div className="relative aspect-[4/3] w-full overflow-hidden bg-[#102A20]">
                      <SpeciesImage
                        species={species}
                        className="w-full h-full object-cover transition-transform duration-500 ease-out group-hover:scale-105"
                      />
                      <div
                        aria-hidden="true"
                        className="absolute inset-0 bg-gradient-to-t from-[#091711]/75 via-transparent to-transparent pointer-events-none"
                      />
                      <p className="absolute bottom-3 left-4 right-4 text-[11px] font-mono tracking-wider text-[#D6AC63]">
                        {species.taxonomicClass} · {species.taxonomicOrder}
                      </p>
                    </div>

                    <div className="p-5">
                      <div className="flex items-baseline justify-between gap-3">
                        <h3 className="font-serif text-2xl font-medium text-[#102A20] group-hover:text-[#526B45] transition-colors">
                          {species.commonName}
                        </h3>
                        <span
                          className={`font-mono text-xs font-medium shrink-0 ${formatIucnAccent(
                            species.iucnCode
                          )}`}
                        >
                          {species.iucnCode}
                        </span>
                      </div>
                      <p className="font-serif italic text-sm text-[#526B45] mt-0.5">
                        {species.scientificName}
                      </p>
                      <p className="text-xs leading-relaxed text-[#102A20]/75 mt-3 line-clamp-2">
                        {species.fieldSummary}
                      </p>
                    </div>
                  </div>

                  <div className="px-5 py-3.5 border-t border-[#102A20]/10 flex items-center justify-between gap-2 text-[11px] text-[#102A20]/70">
                    <span className="truncate">
                      {species.family} · {species.biome}
                    </span>
                    <span className="font-mono tabular-nums shrink-0 text-[#526B45]">
                      {species.typicalMass}
                    </span>
                  </div>
                </motion.button>
              );
            })}
          </div>
        ) : (
          <div className="mt-7 divide-y divide-[#102A20]/8 overflow-hidden rounded-2xl border border-[#102A20]/10 bg-white/80 shadow-[0_12px_30px_rgba(16,42,32,0.06)] lg:mt-10">
            {filteredSpecies.map((species, idx) => {
              const isSelected = selectedSpecies?.id === species.id;
              return (
                <motion.button
                  key={species.id}
                  type="button"
                  initial={{ opacity: 0, y: 10 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{
                    duration: 0.35,
                    delay: Math.min(idx * 0.03, 0.2),
                    ease: EASE,
                  }}
                  onClick={() =>
                    setSelectedSpecies((prev) =>
                      prev?.id === species.id ? null : species
                    )
                  }
                  className={`w-full text-left p-4 sm:p-5 grid grid-cols-1 md:grid-cols-12 gap-4 items-center transition-colors cursor-pointer ${
                    isSelected ? 'bg-[#102A20]/8' : 'hover:bg-[#FAFAF5]'
                  }`}
                >
                  <div className="md:col-span-4 flex items-center gap-4">
                    <SpeciesImage
                      species={species}
                      className="w-20 h-15 object-cover shrink-0 bg-[#102A20]"
                    />
                    <div className="min-w-0">
                      <h3 className="font-serif text-xl font-medium text-[#102A20] truncate">
                        {species.commonName}
                      </h3>
                      <p className="font-serif italic text-xs text-[#526B45] truncate">
                        {species.scientificName}
                      </p>
                    </div>
                  </div>

                  <div className="md:col-span-3 text-xs text-[#102A20]/80">
                    <span className="font-mono text-[#526B45]">
                      {species.taxonomicClass}
                    </span>
                    <span className="mx-1.5 text-[#102A20]/40">·</span>
                    <span>
                      {species.taxonomicOrder} ({species.family})
                    </span>
                  </div>

                  <div className="md:col-span-3 text-xs text-[#102A20]/75 truncate">
                    {species.biome}
                  </div>

                  <div className="md:col-span-2 flex items-center md:justify-end gap-3 text-xs font-mono tabular-nums">
                    <span className={formatIucnAccent(species.iucnCode)}>
                      {species.iucnLabel}
                    </span>
                    <span className="text-[#102A20]/60">{species.typicalMass}</span>
                  </div>
                </motion.button>
              );
            })}
          </div>
        )}
      </div>
    </section>
  );
}

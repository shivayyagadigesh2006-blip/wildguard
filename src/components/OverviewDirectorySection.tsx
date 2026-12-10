import { ArrowUpRight } from 'lucide-react';
import { motion } from 'motion/react';
import type { AppRoute } from '../utils/navigation';

interface OverviewDirectorySectionProps {
  onNavigate: (route: AppRoute) => void;
}

const EXPEDITION_PAGES: Array<{
  index: string;
  route: AppRoute;
  eyebrow: string;
  title: string;
  summary: string;
  cta: string;
}> = [
  {
    index: '01',
    route: '/ai-monitoring',
    eyebrow: 'Multimodal Systems & 3D Terrain',
    title: 'AI Monitoring & Bio-Telemetry',
    summary:
      'Explore the five-layer computer-vision and bioacoustic architecture alongside an interactive 3D rainforest corridor.',
    cta: 'Open AI Monitoring',
  },
  {
    index: '02',
    route: '/species',
    eyebrow: 'Field Ethnography',
    title: 'Species Stories',
    summary:
      'Step inside misty bamboo trails, elephant migration ridges, and emergent hornbill canopies with filterable species narratives.',
    cta: 'Explore Species',
  },
  {
    index: '03',
    route: '/dashboard',
    eyebrow: 'Real-Time Vision',
    title: 'Live Camera Observatory',
    summary:
      'Stream from a live device camera or upload field photographs for automated bounding-box detection.',
    cta: 'Launch Dashboard',
  },
  {
    index: '04',
    route: '/conservation',
    eyebrow: 'Stewardship Philosophy',
    title: 'Conservation Mission',
    summary:
      'Discover how non-invasive wildlife observation supports field biologists, corridor connectivity, and peaceful coexistence.',
    cta: 'Read Conservation',
  },
];

const EASE_CINEMATIC: [number, number, number, number] = [0.16, 1, 0.3, 1];

export function OverviewDirectorySection({ onNavigate }: OverviewDirectorySectionProps) {
  return (
    <section className="border-t border-white/8 bg-[#091711]/75 py-16 text-[#FAFAF5] sm:py-20 lg:py-28">
      <div className="max-w-7xl mx-auto px-5 sm:px-6 lg:px-10">
        <motion.div
          initial={{ opacity: 0, y: 20 }}
          whileInView={{ opacity: 1, y: 0 }}
          viewport={{ once: true, amount: 'some' }}
          transition={{ duration: 0.65, ease: EASE_CINEMATIC }}
          className="flex flex-col justify-between gap-5 border-b border-white/10 pb-8 sm:pb-10 lg:flex-row lg:items-end lg:gap-6"
        >
          <div className="max-w-2xl">
            <p className="mb-3 text-[10px] font-semibold uppercase tracking-[0.2em] text-[#E4C681] sm:text-xs sm:tracking-[0.22em]">
              Field Dispatch Index
            </p>
            <h2 className="font-serif text-3xl font-medium leading-tight text-[#FAFAF5] sm:text-5xl">
              Navigate the Conservation Observatory.
            </h2>
          </div>
          <p className="text-sm text-[#D7CEB8]/80 max-w-md leading-relaxed">
            Each discipline of WildGuard AI lives on its own dedicated page—from species
            storytelling and 3D habitat mapping to live camera detection.
          </p>
        </motion.div>

        <div className="mt-8 grid grid-cols-1 gap-3 sm:mt-10 sm:grid-cols-2 lg:mt-12 lg:grid-cols-4">
          {EXPEDITION_PAGES.map((item, idx) => (
            <motion.button
              key={item.route}
              type="button"
              initial={{ opacity: 0, y: 22 }}
              whileInView={{ opacity: 1, y: 0 }}
              viewport={{ once: true, amount: 'some' }}
              transition={{ duration: 0.55, delay: idx * 0.08, ease: EASE_CINEMATIC }}
              whileHover={{ y: -3 }}
              whileTap={{ scale: 0.99 }}
              onClick={() => onNavigate(item.route)}
              className="group relative flex min-h-[230px] flex-col justify-between overflow-hidden rounded-2xl border border-white/10 bg-gradient-to-br from-white/[0.055] to-white/[0.015] p-5 text-left shadow-[0_12px_30px_rgba(0,0,0,0.12)] transition-all duration-300 hover:-translate-y-1 hover:border-[#D6AC63]/35 hover:bg-[#102A20] focus-visible:outline-2 focus-visible:outline-inset focus-visible:outline-[#D6AC63] sm:min-h-[260px] sm:p-6"
            >
              <span
                aria-hidden="true"
                className="absolute left-5 right-5 top-0 h-px origin-left scale-x-0 bg-[#D6AC63] transition-transform duration-300 group-hover:scale-x-100"
              />
              <div>
                <div className="mb-5 flex items-center justify-between gap-3">
                  <span className="font-mono text-xs text-[#D6AC63]">{item.index}</span>
                  <span className="text-[11px] uppercase tracking-[0.14em] text-[#81966A]">
                    {item.eyebrow}
                  </span>
                </div>
                <h3 className="mb-3 font-serif text-xl font-medium text-[#FAFAF5] transition-colors group-hover:text-[#D6AC63] sm:text-2xl">
                  {item.title}
                </h3>
                <p className="text-sm leading-relaxed text-[#D7CEB8]/80">{item.summary}</p>
              </div>

              <span className="mt-6 inline-flex items-center gap-1.5 text-xs font-semibold text-[#D6AC63] transition-colors group-hover:text-[#FAFAF5]">
                <span>{item.cta}</span>
                <ArrowUpRight className="w-3.5 h-3.5 transition-transform duration-300 group-hover:translate-x-0.5 group-hover:-translate-y-0.5" />
              </span>
            </motion.button>
          ))}
        </div>
      </div>
    </section>
  );
}


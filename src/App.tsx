import { useCallback, useEffect, useState } from 'react';
import { AnimatePresence, MotionConfig, motion } from 'motion/react';
import { App as CapacitorApp } from '@capacitor/app';
import { Capacitor } from '@capacitor/core';
import { SplashScreen } from '@capacitor/splash-screen';
import { StatusBar, Style } from '@capacitor/status-bar';
import { Navbar } from './components/Navbar';
import { HeroSection } from './components/HeroSection';
import { OverviewDirectorySection } from './components/OverviewDirectorySection';
import { PageBackdropBanner } from './components/PageBackdropBanner';
import { SpeciesDatabase } from './components/SpeciesDatabase';
import { StorytellingSection } from './components/StorytellingSection';
import { CapabilitiesSection } from './components/CapabilitiesSection';
import { Habitat3DObservatory } from './components/Habitat3DObservatory';
import { MonitoringDashboard } from './components/MonitoringDashboard';
import { ConservationImpactSection } from './components/ConservationImpactSection';
import { WILDLIFE_STORIES } from './data/wildlifeCatalog';
import type { LiveDetectionResult, MonitoringRecord } from './types/wildlife';
import {
  getPageTitle,
  resolveRoute,
  type AppRoute,
} from './utils/navigation';

export default function App() {
  const [route, setRoute] = useState<AppRoute>(() =>
    resolveRoute(window.location.pathname, window.location.search)
  );
  const [records, setRecords] = useState<MonitoringRecord[]>([]);
  const [lastDetection, setLastDetection] = useState<LiveDetectionResult | null>(null);

  const navigate = useCallback((nextRoute: AppRoute) => {
    if (window.location.pathname !== nextRoute || window.location.search) {
      window.history.pushState(null, '', nextRoute);
    }
    setRoute(nextRoute);
    window.scrollTo({ top: 0, behavior: 'auto' });
  }, []);

  useEffect(() => {
    const onPopState = () => {
      setRoute(resolveRoute(window.location.pathname, window.location.search));
      window.scrollTo({ top: 0, behavior: 'auto' });
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  useEffect(() => {
    document.title = getPageTitle(route);
  }, [route]);

  useEffect(() => {
    if (!Capacitor.isNativePlatform()) return;

    let disposed = false;
    let removeBackButtonListener: (() => void) | undefined;

    void StatusBar.setStyle({ style: Style.Light }).catch((error: unknown) => {
      console.error('Unable to set the Android status bar style.', error);
    });
    void StatusBar.setBackgroundColor({ color: '#091711' }).catch(
      (error: unknown) => {
        console.error('Unable to set the Android status bar color.', error);
      }
    );
    void SplashScreen.hide().catch((error: unknown) => {
      console.error('Unable to hide the native splash screen.', error);
    });

    void CapacitorApp.addListener('backButton', ({ canGoBack }) => {
      if (canGoBack) {
        window.history.back();
      } else if (route !== '/') {
        navigate('/');
      } else {
        void CapacitorApp.exitApp().catch((error: unknown) => {
          console.error('Unable to close the Android application.', error);
        });
      }
    })
      .then((listener) => {
        if (disposed) {
          void listener.remove();
        } else {
          removeBackButtonListener = () => {
            void listener.remove();
          };
        }
      })
      .catch((error: unknown) => {
        console.error('Unable to register Android back-button handling.', error);
      });

    return () => {
      disposed = true;
      removeBackButtonListener?.();
    };
  }, [navigate, route]);

  const handleAddRecord = useCallback((record: MonitoringRecord) => {
    setRecords((prev) => [
      record,
      ...prev.filter((existing) => existing.id !== record.id),
    ]);
  }, []);

  const handleDetectionResult = useCallback((result: LiveDetectionResult | null) => {
    setLastDetection(result);
  }, []);

  // Distinct wildlife photography backdrops for each dedicated page
  const elephantBackdrop = WILDLIFE_STORIES[1].imageUrl;
  const leopardBackdrop = WILDLIFE_STORIES[2].imageUrl;
  const deerBackdrop = WILDLIFE_STORIES[3].imageUrl;
  const hornbillBackdrop = WILDLIFE_STORIES[4].imageUrl;

  return (
    <MotionConfig reducedMotion="user">
      <div className="min-h-[100svh] bg-[#091711] text-[#FAFAF5] flex flex-col">
        <Navbar currentRoute={route} onNavigate={navigate} />

        <main className="mobile-content-safe flex-1 md:pb-0">
          <AnimatePresence mode="wait">
            <motion.div
              key={route}
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -6 }}
              transition={{ duration: 0.28, ease: [0.16, 1, 0.3, 1] }}
            >
              {route === '/' && (
                <>
                  <HeroSection
                    onExploreIntelligence={() => navigate('/ai-monitoring')}
                    onDiscoverMission={() => navigate('/conservation')}
                  />
                  <OverviewDirectorySection onNavigate={navigate} />
                </>
              )}

              {route === '/ai-monitoring' && (
                <>
                  <PageBackdropBanner
                    imageUrl={leopardBackdrop}
                    imageAlt="Indian leopard resting on a mossy emerald rainforest branch"
                    eyebrow="AI Monitoring & Spatial Telemetry"
                    title="Observing the Canopy Without Intrusion."
                    subtitle="Five modular computer-vision and bioacoustic layers paired with a live 3D rainforest corridor observatory."
                    photoCreditScientific="Panthera pardus fusca"
                    photoCreditRegion="Satpura & Sahyadri Canopy"
                  />
                  <CapabilitiesSection onOpenDashboard={() => navigate('/dashboard')} />
                  <Habitat3DObservatory />
                </>
              )}

              {route === '/species' && (
                <>
                  <PageBackdropBanner
                    imageUrl={deerBackdrop}
                    imageAlt="Chital spotted deer grazing across a sunlit forest clearing"
                    eyebrow="Global Wildlife & Field Stories"
                    title="Every Species Across Earth’s Biomes."
                    subtitle="Explore our client-side searchable species database, flagship rainforest field stories, and a live global wildlife atlas spanning Earth’s taxonomic classes."
                    photoCreditScientific="Axis axis"
                    photoCreditRegion="Central Indian Sal Glades"
                  />
                  <SpeciesDatabase onOpenObservatory={() => navigate('/dashboard')} />
                  <StorytellingSection onOpenObservatory={() => navigate('/dashboard')} />
                </>
              )}

              {route === '/conservation' && (
                <>
                  <PageBackdropBanner
                    imageUrl={elephantBackdrop}
                    imageAlt="Asian elephant standing in a misty dawn rainforest corridor"
                    eyebrow="Conservation Mission & Stewardship"
                    title="Protecting Corridors Through Understanding."
                    subtitle="How non-invasive sensing, movement intelligence, and ecological context empower rangers and biologists in the field."
                    photoCreditScientific="Elephas maximus"
                    photoCreditRegion="Nilgiri Biosphere Corridor"
                  />
                  <ConservationImpactSection onOpenDashboard={() => navigate('/dashboard')} />
                </>
              )}

              {route === '/dashboard' && (
                <>
                  <PageBackdropBanner
                    imageUrl={hornbillBackdrop}
                    imageAlt="Great hornbill perched high in an emergent rainforest canopy"
                    eyebrow="Live Conservation Observatory"
                    title="Real-Time Camera & Visual Wildlife Detection."
                    subtitle="Stream from your live camera or upload field frames for automated local-model bounding-box localization."
                    photoCreditScientific="Buceros bicornis"
                    photoCreditRegion="Eastern Himalayan Rainforests"
                    compact
                  />
                  <MonitoringDashboard
                    records={records}
                    onAddRecord={handleAddRecord}
                    detection={lastDetection}
                    onDetectionResult={handleDetectionResult}
                  />
                </>
              )}
            </motion.div>
          </AnimatePresence>
        </main>

      </div>
    </MotionConfig>
  );
}

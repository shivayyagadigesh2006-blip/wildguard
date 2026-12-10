import { useEffect, useState } from 'react';
import { Activity, Camera, Home, Leaf, ShieldCheck } from 'lucide-react';
import { motion } from 'motion/react';
import type { AppRoute } from '../utils/navigation';

interface NavbarProps {
  currentRoute: AppRoute;
  onNavigate: (route: AppRoute) => void;
}

const NAV_LINKS: Array<{ label: string; route: AppRoute }> = [
  { label: 'Overview', route: '/' },
  { label: 'AI Monitoring', route: '/ai-monitoring' },
  { label: 'Species', route: '/species' },
  { label: 'Conservation', route: '/conservation' },
];

const MOBILE_LINKS = [
  { label: 'Home', route: '/' as AppRoute, icon: Home },
  { label: 'Monitor', route: '/ai-monitoring' as AppRoute, icon: Activity },
  { label: 'Species', route: '/species' as AppRoute, icon: Leaf },
  { label: 'Observe', route: '/dashboard' as AppRoute, icon: Camera },
  { label: 'Mission', route: '/conservation' as AppRoute, icon: ShieldCheck },
];

export function Navbar({ currentRoute, onNavigate }: NavbarProps) {
  const [scrolled, setScrolled] = useState(false);

  useEffect(() => {
    const onScroll = () => {
      setScrolled(window.scrollY > 36);
    };
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  const handleRouteClick = (
    e: React.MouseEvent<HTMLAnchorElement>,
    route: AppRoute
  ) => {
    if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) {
      return;
    }
    e.preventDefault();
    onNavigate(route);
  };

  return (
    <header
      className="fixed inset-x-0 top-0 z-50 pt-[env(safe-area-inset-top)]"
    >
      <div className="mx-auto max-w-[1440px] px-3 pt-2 sm:px-6 lg:px-8">
        <div
          className={`flex h-14 items-center justify-between gap-4 rounded-2xl border px-3.5 backdrop-blur-2xl transition-all duration-300 sm:px-5 ${
            scrolled || currentRoute !== '/'
              ? 'border-white/10 bg-[#0A1912]/90 shadow-[0_12px_36px_rgba(0,0,0,0.25)]'
              : 'border-white/10 bg-[#0A1912]/55'
          }`}
        >
          <a
            href="/"
            onClick={(e) => handleRouteClick(e, '/')}
            className="group flex shrink-0 items-center gap-2.5 rounded-xl focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#D6AC63]"
          >
            <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-[#D6AC63]/15 text-[#E8C987] transition-transform duration-300 group-hover:rotate-[-8deg]">
              <Leaf className="h-[18px] w-[18px]" />
            </span>
            <span className="font-serif text-lg font-semibold tracking-tight text-[#FAFAF5] sm:text-xl">
              WildGuard <span className="text-[#D6AC63]">AI</span>
            </span>
          </a>

          <nav
            aria-label="Primary navigation"
            className="hidden items-center gap-1 rounded-xl border border-white/5 bg-black/10 p-1 md:flex"
          >
            {NAV_LINKS.map((link) => {
              const isActive = currentRoute === link.route;
              return (
                <a
                  key={link.route}
                  href={link.route}
                  aria-current={isActive ? 'page' : undefined}
                  onClick={(e) => handleRouteClick(e, link.route)}
                  className={`relative rounded-lg px-3.5 py-2 text-xs font-medium transition-colors duration-200 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#D6AC63] ${
                    isActive ? 'text-[#F6D99A]' : 'text-[#C4CEBF] hover:text-white'
                  }`}
                >
                  {isActive && (
                    <motion.span
                      layoutId="desktop-nav-pill"
                      className="absolute inset-0 rounded-lg bg-white/[0.07]"
                      transition={{ type: 'spring', stiffness: 420, damping: 34 }}
                    />
                  )}
                  <span className="relative">{link.label}</span>
                </a>
              );
            })}
          </nav>

          <button
            type="button"
            onClick={() => onNavigate('/dashboard')}
            aria-current={currentRoute === '/dashboard' ? 'page' : undefined}
            className={`hidden shrink-0 items-center gap-2 rounded-xl px-4 py-2.5 text-xs font-semibold transition-all duration-200 hover:-translate-y-0.5 hover:shadow-lg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#FAFAF5] sm:inline-flex ${
              currentRoute === '/dashboard'
                ? 'bg-white/10 text-[#F6D99A]'
                : 'bg-[#D6AC63] text-[#142318] hover:bg-[#E1BD79]'
            }`}
          >
            <Camera className="h-4 w-4" />
            Open Observatory
          </button>
        </div>
      </div>

      <nav
        aria-label="App navigation"
        className="fixed inset-x-0 bottom-0 z-50 border-t border-white/10 bg-[#08140E]/90 px-2 pt-2 backdrop-blur-2xl md:hidden"
        style={{ paddingBottom: 'max(0.5rem, env(safe-area-inset-bottom))' }}
      >
        <div className="mx-auto grid max-w-lg grid-cols-5">
          {MOBILE_LINKS.map(({ label, route, icon: Icon }) => {
            const isActive = currentRoute === route;
            return (
              <a
                key={route}
                href={route}
                aria-current={isActive ? 'page' : undefined}
                onClick={(e) => handleRouteClick(e, route)}
                className={`relative flex min-h-14 flex-col items-center justify-center gap-1 rounded-xl px-1 text-[10px] font-medium transition-colors duration-200 focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-[#D6AC63] ${
                  isActive ? 'text-[#F0D396]' : 'text-[#AEBBAF] hover:text-white'
                }`}
              >
                {isActive && (
                  <motion.span
                    layoutId="mobile-nav-active"
                    className="absolute inset-x-2 top-0 h-full rounded-xl bg-[#D6AC63]/10"
                    transition={{ type: 'spring', stiffness: 420, damping: 34 }}
                  />
                )}
                <Icon className="relative h-[18px] w-[18px]" strokeWidth={isActive ? 2.2 : 1.8} />
                <span className="relative">{label}</span>
              </a>
            );
          })}
        </div>
      </nav>
    </header>
  );
}


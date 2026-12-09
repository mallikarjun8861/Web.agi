import { lazy, Suspense, useEffect, useState, type MouseEvent } from 'react';
import { ErrorBoundary } from '@/components/error-boundary';
import { publicPageMeta } from '@/data/page-meta';
import {
  ArrowRight,
  ArrowUpRight,
  Menu,
  Phone,
  X,
  FileText,
  PackageCheck,
  Headset,
  MessageCircle,
} from 'lucide-react';
import { Link, Redirect, Route, Router as WouterRouter, Switch, useLocation } from 'wouter';
import { FaFacebookF, FaInstagram, FaLinkedinIn, FaXTwitter } from 'react-icons/fa6';
import { CareersAdminPage } from '@/pages/careers-admin-page';
import { AdminPortalPage, SuperAdminPortalPage } from '@/pages/admin-portal-page';
import {
  AboutPage,
  BusinessPage,
  CareersPage,
  ContactPage,
  HomePage,
  NotFoundPage,
  OpportunitiesPage,
  QuotePage,
  ResourcesPage,
  ServicesPage,
  TrackingPage,
} from '@/pages/site-pages';

const EMAIL = 'connect@atlantglobalindia.com';
const PHONE = '+917411708958';
const HOME_REPLAY_EVENT = 'agi:replay-home-entrance';
const SuperAdminLoginPage = lazy(() => import('@/pages/super-admin-login-page').then((module) => ({
  default: module.SuperAdminLoginPage,
})));
const UserTypeSelectionPage = lazy(() => import('@/pages/user-type-selection-page').then((module) => ({
  default: module.UserTypeSelectionPage,
})));

const privatePageMeta: Record<string, { title: string; description: string }> = {
  '/login': {
    title: 'Select Your User Type | Atlant Global India',
    description: 'Choose your AGI-WEB account type to continue to its existing sign-in page.',
  },
  '/super-admin': {
    title: 'Super Admin Dashboard | Atlant Global India',
    description: 'Restricted Super Admin administration portal.',
  },
  '/super-admin/login': {
    title: 'Super Admin Sign In | Atlant Global India',
    description: 'Restricted Super Admin sign-in portal.',
  },
  '/hr/careers': {
    title: 'HR Careers Administration | Atlant Global India',
    description: 'Restricted HR careers administration portal.',
  },
  '/admin/careers': {
    title: 'HR Careers Administration | Atlant Global India',
    description: 'Restricted HR careers administration portal.',
  },
  '/admin': {
    title: 'Business Administration Portal | Atlant Global India',
    description: 'Private lead management and business administration portal.',
  },
  '/user': {
    title: 'Business Administration Portal | Atlant Global India',
    description: 'Private lead management and business administration portal.',
  },
};

function RouteMeta() {
  const [location] = useLocation();
  useEffect(() => {
    const pathname = location.split(/[?#]/)[0].replace(/\/+$/, '') || '/';
    const meta = publicPageMeta[pathname as keyof typeof publicPageMeta] ?? privatePageMeta[pathname] ?? {
      title: 'Page not found | Atlant Global India',
      description: 'The requested Atlant Global India page could not be found.',
    };
    const applyMeta = (pageMeta: { title: string; description: string }) => {
      document.title = pageMeta.title;
      let description = document.querySelector<HTMLMetaElement>('meta[name="description"]');
      if (!description) {
        description = document.createElement('meta');
        description.name = 'description';
        document.head.appendChild(description);
      }
      description.content = pageMeta.description;
      const ogTitle = document.querySelector<HTMLMetaElement>('meta[property="og:title"]');
      if (ogTitle) ogTitle.content = pageMeta.title;
      const ogDescription = document.querySelector<HTMLMetaElement>('meta[property="og:description"]');
      if (ogDescription) ogDescription.content = pageMeta.description;
      const twitterTitle = document.querySelector<HTMLMetaElement>('meta[name="twitter:title"]');
      if (twitterTitle) twitterTitle.content = pageMeta.title;
      const twitterDescription = document.querySelector<HTMLMetaElement>('meta[name="twitter:description"]');
      if (twitterDescription) twitterDescription.content = pageMeta.description;
    };
    applyMeta(meta);
    if (!Object.prototype.hasOwnProperty.call(publicPageMeta, pathname)) return;

    const controller = new AbortController();
    void fetch(`/api/website/seo?page=${encodeURIComponent(pathname)}`, {
      cache: 'no-store',
      signal: controller.signal,
    })
      .then(async (response) => {
        if (!response.ok) throw new Error(`Page metadata returned HTTP ${response.status}.`);
        const payload: unknown = await response.json();
        if (
          !payload ||
          typeof payload !== 'object' ||
          !('page' in payload) ||
          !payload.page ||
          typeof payload.page !== 'object' ||
          !('title' in payload.page) ||
          typeof payload.page.title !== 'string' ||
          !('description' in payload.page) ||
          typeof payload.page.description !== 'string'
        ) return;
        applyMeta({ title: payload.page.title, description: payload.page.description });
      })
      .catch((error: unknown) => {
        if (error instanceof DOMException && error.name === 'AbortError') return;
        console.warn('Saved page metadata could not be loaded; using the page defaults.', error);
      });
    return () => controller.abort();
  }, [location]);
  return null;
}

function ScrollProgress() {
  const [progress, setProgress] = useState(0);
  const [location] = useLocation();

  useEffect(() => {
    const updateProgress = () => {
      const totalHeight = document.documentElement.scrollHeight - window.innerHeight;
      const nextProgress = totalHeight > 0 ? (window.scrollY / totalHeight) * 100 : 0;
      setProgress(Math.min(Math.max(nextProgress, 0), 100));

      const header = document.querySelector<HTMLElement>('.header');
      if (header) {
        header.classList.toggle('header-scrolled', window.scrollY > 20);
      }
    };

    updateProgress();
    window.addEventListener('scroll', updateProgress, { passive: true });
    return () => window.removeEventListener('scroll', updateProgress);
  }, []);

  if (location === '/tracking') return null;

  return (
    <div className="page-progress" aria-hidden="true">
      <span style={{ width: `${progress}%` }} />
    </div>
  );
}

function ScrollReveal() {
  const [location] = useLocation();
  const pathname = location.split(/[?#]/)[0].replace(/\/+$/, '') || '/';
  const isAdminRoute = pathname === '/login' || pathname.startsWith('/admin') || pathname.startsWith('/user') || pathname.startsWith('/hr/careers') || pathname.startsWith('/super-admin');

  useEffect(() => {
    if (
      typeof IntersectionObserver === 'undefined'
    ) {
      return;
    }

    const mobileViewport = window.matchMedia(
      '(max-width: 767px), (max-height: 500px) and (pointer: coarse)',
    );
    const desktopViewport = window.matchMedia('(min-width: 1025px)');
    const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
    const homeReplayTargetSelector =
      '.hero-photo, .hero-content > .eyebrow, .hero-content > h1, .hero-content > p, .hero-content > .hero-actions, .hero-content > .hero-note, .hero-tracking-wrap';
    const desktopTargetSelector =
      '.section, .quick-card, .service-card, .trust-item, .contact-card, .quote-form, .tracking-panel, .tracking-status-card, .detail-card, .track-side-info, .job-card, .career-form-card, .hero-photo, .careers-hero-copy, .careers-hero-visual, .intro-photo-wrap, .intro-copy, .business-image-wrap, .network-visual, .leadership, .resource-card, .opportunity-card, .about-benefit-card, .careers-purpose-card, .careers-benefit-card, .careers-culture-card, .careers-job-card, .careers-job-detail-view, .page-heading, .tracking-result';
    const enhancedDesktopTargetSelector =
      'main > section, .section, .quick-card, .service-card, .trust-item, .contact-card, .quote-form, .tracking-panel, .tracking-page-hero, .tracking-status-panel, .tracking-status-card, .tracking-status-topline, .tracking-page-heading, .tracking-search-card, .tracking-feedback, .tracking-journey-card, .tracking-timeline > li, .tracking-details-card, .tracking-history, .tracking-history-event, .detail-card, .track-side-info, .job-card, .career-form-card, .careers-hero-copy, .careers-hero-visual, .intro-photo-wrap, .intro-copy, .business-image-wrap, .network-visual, .leadership, .resource-card, .opportunity-card, .about-benefit-card, .careers-purpose-card, .careers-benefit-card, .careers-culture-card, .careers-job-card, .careers-job-detail-view, .page-heading, .tracking-result, .about-value, .home-facts > div, .fact-row > .fact, .hero-photo, .hero-content > .eyebrow, .hero-content > h1, .hero-content > p, .hero-content > .hero-actions, .hero-content > .hero-note, .hero-tracking-wrap';
    const mobileTargetSelector = [
      '.section',
      '.hero-photo',
      '.careers-hero-copy',
      '.careers-hero-visual',
      '.quick-card',
      '.service-card',
      '.trust-item',
      '.contact-card',
      '.quote-form',
      '.tracking-panel',
      '.tracking-status-panel',
      '.tracking-status-card',
      '.tracking-status-topline',
      '.detail-card',
      '.track-side-info',
      '.job-card',
      '.career-form-card',
      '.intro-photo-wrap',
      '.intro-copy',
      '.business-image-wrap',
      '.network-visual',
      '.leadership',
      '.resource-card',
      '.opportunity-card',
      '.about-benefit-card',
      '.careers-purpose-card',
      '.careers-benefit-card',
      '.careers-culture-card',
      '.careers-job-card',
      '.careers-job-detail-view',
      '.page-heading',
      '.tracking-result',
      '.hero-photo',
      '.hero-content .eyebrow',
      '.hero-content h1',
      '.hero-content p',
      '.hero-actions',
      '.hero-note',
      '.hero-tracking-wrap',
      '.tracking-timeline > li',
      '.service-visual',
      '.home-facts > div',
      '.about-value',
    ].join(', ');
    const adminTargetSelector = [
      '.admin-topbar',
      '.admin-content .admin-panel',
      '.admin-content .admin-stat-card',
      '.careers-admin-header',
      '.careers-admin-section',
      '.careers-admin-job',
      '.careers-admin-application',
      '.careers-admin-title-row',
    ].join(', ');
    const visualSelector = '.intro-photo-wrap, .business-image-wrap, .network-visual, .service-visual';
    const serviceCardSelector = '.service-card';
    let observer: IntersectionObserver | undefined;
    let contentObserver: MutationObserver | undefined;
    let revealTargets: HTMLElement[] = [];
    const pendingRevealFrames = new Map<Element, number>();
    let activeMobileMode: boolean | undefined;
    let activeDesktopMode: boolean | undefined;
    let activeReducedMotion: boolean | undefined;
    const replayFromBelow = new Set<Element>();
    const selectTargetSelector = () => isAdminRoute
      ? adminTargetSelector
      : activeMobileMode
        ? mobileTargetSelector
        : activeDesktopMode
          ? enhancedDesktopTargetSelector
          : desktopTargetSelector;

    const restartHomeEntrance = (target: Element) => {
      if (!(target instanceof HTMLElement)) return;
      target.classList.remove('desktop-home-replay');
      void target.offsetHeight;
      target.classList.add('desktop-home-replay');
    };

    const finishHomeEntrance = (event: AnimationEvent) => {
      if (
        event.animationName === 'desktop-home-entrance' &&
        event.target instanceof HTMLElement
      ) {
        event.target.classList.remove('desktop-home-replay');
      }
    };

    const clearReveals = () => {
      observer?.disconnect();
      observer = undefined;
      contentObserver?.disconnect();
      contentObserver = undefined;
      pendingRevealFrames.forEach((frame) => window.cancelAnimationFrame(frame));
      pendingRevealFrames.clear();
      replayFromBelow.clear();
      document.documentElement.classList.remove('home-mobile-reveal');
      revealTargets.forEach((target) => {
        target.classList.remove(
          'reveal-on-scroll',
          'reveal-from-left',
          'reveal-from-right',
          'reveal-zoom',
          'desktop-scroll-reveal',
          'desktop-reveal-from-above',
          'desktop-reveal-exit-up',
          'desktop-reveal-exit-down',
          'is-visible',
        );
        target.style.removeProperty('transition-delay');
      });
      revealTargets = [];
    };

    const setupReveals = (force = false) => {
      if (
        !force &&
        activeMobileMode === mobileViewport.matches &&
        activeDesktopMode === (!mobileViewport.matches && desktopViewport.matches) &&
        activeReducedMotion === reducedMotion.matches
      ) {
        return;
      }
      clearReveals();
      activeMobileMode = mobileViewport.matches;
      activeDesktopMode = !activeMobileMode && desktopViewport.matches;
      activeReducedMotion = reducedMotion.matches;
      if (activeMobileMode && pathname === '/') {
        document.documentElement.classList.add('home-mobile-reveal');
      }
      if (activeReducedMotion) return;

      revealTargets = Array.from(
        document.querySelectorAll<HTMLElement>(
          selectTargetSelector(),
        ),
      );
      if (activeMobileMode) {
        const visuals = Array.from(document.querySelectorAll<HTMLElement>(visualSelector));
        visuals.forEach((visual, index) => {
          const serviceCard = visual.closest<HTMLElement>(serviceCardSelector);
          const visualIndex = serviceCard
            ? Array.from(document.querySelectorAll(serviceCardSelector)).indexOf(serviceCard)
            : index;
          visual.classList.add(visualIndex % 2 === 0 ? 'reveal-from-left' : 'reveal-from-right');
        });
        document.querySelectorAll<HTMLElement>(serviceCardSelector).forEach((card, index) => {
          card.classList.add(index % 2 === 0 ? 'reveal-from-left' : 'reveal-from-right');
        });
        document.querySelector('.hero-photo')?.classList.add('reveal-zoom');
      }
      if (!revealTargets.length && !isAdminRoute) return;

      observer = new IntersectionObserver(
        (entries) => {
          entries.forEach((entry) => {
            if (entry.isIntersecting) {
              const replayingHero = activeDesktopMode && replayFromBelow.delete(entry.target);
              const isReplayTarget = activeDesktopMode && entry.target.matches(homeReplayTargetSelector);
              if (entry.target.classList.contains('is-visible') && !replayingHero) {
                if (!isReplayTarget) observer?.unobserve(entry.target);
                return;
              }
              if (replayingHero) {
                entry.target.classList.add('is-visible');
                restartHomeEntrance(entry.target);
              } else {
                const pendingFrame = pendingRevealFrames.get(entry.target);
                if (pendingFrame !== undefined) window.cancelAnimationFrame(pendingFrame);
                const frame = window.requestAnimationFrame(() => {
                  pendingRevealFrames.delete(entry.target);
                  if (entry.target.isConnected) entry.target.classList.add('is-visible');
                });
                pendingRevealFrames.set(entry.target, frame);
              }
              if (!isReplayTarget) observer?.unobserve(entry.target);
            }
          });
        },
        {
          threshold: activeMobileMode || activeDesktopMode ? 0 : 0.12,
          rootMargin: activeMobileMode ? '0px 0px -32px 0px' : activeDesktopMode ? '0px 0px -12px 0px' : '0px 0px -20px 0px',
        },
      );

      const observeTarget = (target: HTMLElement) => {
        const revealClass = activeDesktopMode ? 'desktop-scroll-reveal' : 'reveal-on-scroll';
        if (target.classList.contains(revealClass)) return;
        target.classList.add(revealClass);
        if (activeMobileMode && target.matches(serviceCardSelector)) {
          const cardIndex = Array.from(document.querySelectorAll(serviceCardSelector)).indexOf(target);
          target.classList.add(cardIndex % 2 === 0 ? 'reveal-from-left' : 'reveal-from-right');
        } else if (activeMobileMode && target.matches(visualSelector)) {
          const serviceCard = target.closest(serviceCardSelector);
          const visualIndex = serviceCard
            ? Array.from(document.querySelectorAll(serviceCardSelector)).indexOf(serviceCard)
            : revealTargets.filter((item) => item.matches(visualSelector)).length;
          target.classList.add(visualIndex % 2 === 0 ? 'reveal-from-left' : 'reveal-from-right');
        }
        if (
          target.classList.contains('page-heading') ||
          (!activeDesktopMode && target.classList.contains('hero-content'))
        ) {
          target.style.transitionDelay = '80ms';
        }
        revealTargets.push(target);
        observer?.observe(target);
      };

      revealTargets = [];
      const targetSelector = selectTargetSelector();
      document.querySelectorAll<HTMLElement>(targetSelector)
        .forEach(observeTarget);

      if (typeof MutationObserver !== 'undefined') {
        contentObserver = new MutationObserver((mutations) => {
          const removedTargets = new Set<HTMLElement>();
          mutations.forEach((mutation) => {
            mutation.removedNodes.forEach((node) => {
              if (!(node instanceof HTMLElement)) return;
              if (node.matches(targetSelector)) removedTargets.add(node);
              node.querySelectorAll<HTMLElement>(targetSelector).forEach((target) => removedTargets.add(target));
            });
          });
          removedTargets.forEach((target) => {
            observer?.unobserve(target);
            const pendingFrame = pendingRevealFrames.get(target);
            if (pendingFrame !== undefined) window.cancelAnimationFrame(pendingFrame);
            pendingRevealFrames.delete(target);
            replayFromBelow.delete(target);
            target.classList.remove(
              'reveal-on-scroll',
              'reveal-from-left',
              'reveal-from-right',
              'reveal-zoom',
              'desktop-scroll-reveal',
              'is-visible',
            );
            target.style.removeProperty('transition-delay');
          });
          if (removedTargets.size > 0) {
            revealTargets = revealTargets.filter((target) => !removedTargets.has(target));
          }
          mutations.forEach((mutation) => {
            mutation.addedNodes.forEach((node) => {
              if (!(node instanceof HTMLElement)) return;
              if (node.matches(targetSelector)) observeTarget(node);
              node.querySelectorAll<HTMLElement>(targetSelector).forEach(observeTarget);
            });
          });
        });
        contentObserver.observe(document.querySelector('main') ?? document.body, { childList: true, subtree: true });
      }
    };

    const replayHomeEntrance = () => {
      if (
        pathname !== '/' ||
        !activeDesktopMode ||
        activeReducedMotion ||
        !observer
      ) {
        return;
      }

      const heroTargets = revealTargets.filter((target) => target.matches(homeReplayTargetSelector));
      heroTargets.forEach((target) => {
        const pendingFrame = pendingRevealFrames.get(target);
        if (pendingFrame !== undefined) {
          window.cancelAnimationFrame(pendingFrame);
          pendingRevealFrames.delete(target);
        }
        const bounds = target.getBoundingClientRect();
        if (bounds.bottom > 0 && bounds.top < window.innerHeight) {
          replayFromBelow.delete(target);
          restartHomeEntrance(target);
        } else {
          replayFromBelow.add(target);
        }
      });
    };

    setupReveals();
    window.addEventListener(HOME_REPLAY_EVENT, replayHomeEntrance);
    document.addEventListener('animationend', finishHomeEntrance);
    const handleViewportChange = () => setupReveals();
    if (typeof mobileViewport.addEventListener === 'function') {
      mobileViewport.addEventListener('change', handleViewportChange);
    } else {
      mobileViewport.addListener(handleViewportChange);
    }
    if (typeof desktopViewport.addEventListener === 'function') {
      desktopViewport.addEventListener('change', handleViewportChange);
    } else {
      desktopViewport.addListener(handleViewportChange);
    }
    if (typeof reducedMotion.addEventListener === 'function') {
      reducedMotion.addEventListener('change', handleViewportChange);
    } else {
      reducedMotion.addListener(handleViewportChange);
    }
    window.addEventListener('resize', handleViewportChange, { passive: true });
    window.addEventListener('orientationchange', handleViewportChange, { passive: true });

    return () => {
      if (typeof mobileViewport.removeEventListener === 'function') {
        mobileViewport.removeEventListener('change', handleViewportChange);
      } else {
        mobileViewport.removeListener(handleViewportChange);
      }
      if (typeof desktopViewport.removeEventListener === 'function') {
        desktopViewport.removeEventListener('change', handleViewportChange);
      } else {
        desktopViewport.removeListener(handleViewportChange);
      }
      if (typeof reducedMotion.removeEventListener === 'function') {
        reducedMotion.removeEventListener('change', handleViewportChange);
      } else {
        reducedMotion.removeListener(handleViewportChange);
      }
      window.removeEventListener('resize', handleViewportChange);
      window.removeEventListener('orientationchange', handleViewportChange);
      window.removeEventListener(HOME_REPLAY_EVENT, replayHomeEntrance);
      document.removeEventListener('animationend', finishHomeEntrance);
      clearReveals();
    };
  }, [pathname]);

  return null;
}

function SiteHeader() {
  const [menuOpen, setMenuOpen] = useState(false);
  const [location] = useLocation();
  useEffect(() => setMenuOpen(false), [location]);
  const closeMenu = () => setMenuOpen(false);
  useEffect(() => {
    if (!menuOpen) return;

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') closeMenu();
    };
    const isMobileMenu = window.matchMedia('(max-width: 540px)').matches;
    const previousOverflow = document.body.style.overflow;
    if (isMobileMenu) document.body.style.overflow = 'hidden';
    document.addEventListener('keydown', handleKeyDown);

    return () => {
      if (isMobileMenu) document.body.style.overflow = previousOverflow;
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [menuOpen]);

  const isActive = (path: string) => {
    const currentPath = location.split(/[?#]/)[0].replace(/\/+$/, '') || '/';
    if (path === '/') return currentPath === '/';
    return currentPath.startsWith(path);
  };

  const handleHomeLogoClick = (event: MouseEvent<HTMLAnchorElement>) => {
    closeMenu();
    const currentPath = location.split(/[?#]/)[0].replace(/\/+$/, '') || '/';
    if (currentPath !== '/') return;

    event.preventDefault();
    const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    window.scrollTo({ top: 0, behavior: reducedMotion ? 'instant' : 'smooth' });
    window.dispatchEvent(new Event(HOME_REPLAY_EVENT));
  };

  return (
    <>
      <div className="topbar">
        <span>Serving Bengaluru South &amp; East</span>
        <div className="topbar-right">
          <a href={`tel:${PHONE}`} data-testid="link-top-phone">+91 7411 708 958</a>
          <span>Mon–Sat · 10am–6pm</span>
        </div>
      </div>
      <header className="header">
        <nav className="nav" aria-label="Main navigation">
          <Link className="brand" href="/" onClick={handleHomeLogoClick} aria-label="Atlant Global India home">
            <img className="brand-logo" src={`${import.meta.env.BASE_URL}images/AGI%20PNG%20Black.png`} alt="Atlant Global India logo" />
          </Link>
          <button
            className="menu-toggle"
            type="button"
            aria-label={menuOpen ? 'Close navigation menu' : 'Open navigation menu'}
            aria-controls="mobile-navigation"
            aria-expanded={menuOpen}
            onClick={() => setMenuOpen((open) => !open)}
            data-testid="button-mobile-menu"
          >
            {menuOpen ? <X size={22} /> : <Menu size={22} />}
          </button>
          <div id="mobile-navigation" className={`nav-menu ${menuOpen ? 'open' : ''}`}>
            <div className="nav-menu-heading">
              <span>Menu</span>
              <button className="nav-menu-close" type="button" onClick={closeMenu} aria-label="Close navigation menu">
                <X size={20} />
              </button>
            </div>
            <div className={`nav-links ${menuOpen ? 'open' : ''}`}>
              <Link href="/" className={isActive('/') ? 'active' : ''} aria-current={isActive('/') ? 'page' : undefined} onClick={closeMenu}>Home</Link>
              <Link href="/services" className={isActive('/services') ? 'active' : ''} aria-current={isActive('/services') ? 'page' : undefined} onClick={closeMenu}>Services</Link>
              <Link href="/about" className={isActive('/about') ? 'active' : ''} aria-current={isActive('/about') ? 'page' : undefined} onClick={closeMenu}>About Us</Link>
              <Link href="/business" className={isActive('/business') ? 'active' : ''} aria-current={isActive('/business') ? 'page' : undefined} onClick={closeMenu}>Franchise</Link>
              <Link href="/quote" className={isActive('/quote') ? 'active' : ''} aria-current={isActive('/quote') ? 'page' : undefined} onClick={closeMenu}>Quote</Link>
              <Link href="/tracking" className={isActive('/tracking') ? 'active' : ''} aria-current={isActive('/tracking') ? 'page' : undefined} onClick={closeMenu}>Tracking</Link>
              <Link href="/careers" className={isActive('/careers') ? 'active' : ''} aria-current={isActive('/careers') ? 'page' : undefined} onClick={closeMenu}>Jobs</Link>
              <Link href="/resources" className={isActive('/resources') ? 'active' : ''} aria-current={isActive('/resources') ? 'page' : undefined} onClick={closeMenu}>FAQs</Link>
              <Link href="/contact" className={isActive('/contact') ? 'active' : ''} aria-current={isActive('/contact') ? 'page' : undefined} onClick={closeMenu}>Contact Us</Link>
              <Link href="/login" className={isActive('/login') ? 'active' : ''} aria-current={isActive('/login') ? 'page' : undefined} onClick={closeMenu}>Portal Login</Link>
            </div>
            <div className="nav-cta">
              <Link className="btn btn-outline" href="/tracking" onClick={closeMenu}>Track</Link>
              <Link className="btn btn-primary" href="/quote" onClick={closeMenu}>Get a quote <ArrowRight size={14} /></Link>
            </div>
          </div>
        </nav>
      </header>
      <button
        className={`nav-menu-backdrop${menuOpen ? ' open' : ''}`}
        type="button"
        aria-label="Close navigation menu"
        tabIndex={menuOpen ? 0 : -1}
        onClick={closeMenu}
      />
    </>
  );
}

function SiteFooter({ hideMobileActions = false }: { hideMobileActions?: boolean }) {
  return (
    <>
      <footer className="footer">
        <div className="container">
          <div className="footer-top">
            <div className="footer-brand">
              <Link href="/" aria-label="Atlant Global India home" className="footer-brand-link">
                <img className="footer-brand-logo" src={`${import.meta.env.BASE_URL}images/AGI%20PNG%20White.png`} alt="Atlant Global India logo" />
              </Link>
              <p>Courier, cargo and warehousing services in Bengaluru South and East, with access to a wider network under The Professional Couriers.</p>
              <nav className="footer-social" aria-label="Follow Atlant Global India">
                <a href="https://www.instagram.com/atlantglobalindia/" target="_blank" rel="noreferrer" aria-label="Instagram" title="Instagram"><FaInstagram /></a>
                <a href="https://www.facebook.com/atlantglobalindia/" target="_blank" rel="noreferrer" aria-label="Facebook" title="Facebook"><FaFacebookF /></a>
                <a href="https://in.linkedin.com/company/atlantglobalindia" target="_blank" rel="noreferrer" aria-label="LinkedIn" title="LinkedIn"><FaLinkedinIn /></a>
                <a href="https://x.com/AtlantInc" target="_blank" rel="noreferrer" aria-label="X" title="X"><FaXTwitter /></a>
              </nav>
            </div>
            <div className="footer-col">
              <h4>Services</h4>
              <Link href="/services">Domestic Courier</Link>
              <Link href="/services">Pro Premium</Link>
              <Link href="/services">Priority Class</Link>
              <Link href="/services">International</Link>
              <Link href="/services">Warehousing</Link>
            </div>
            <div className="footer-col">
              <h4>Company</h4>
              <Link href="/about">About Us</Link>
              <Link href="/about#leadership">Leadership</Link>
              <Link href="/about#infrastructure">Operations Hub</Link>
              <Link href="/opportunities">Opportunities</Link>
              <Link href="/careers">Careers</Link>
              <Link href="/business">Franchise Application</Link>
            </div>
            <div className="footer-col">
              <h4>Help &amp; contact</h4>
              <Link href="/tracking">Shipment Tracking</Link>
              <Link href="/resources">FAQs &amp; Resources</Link>
              <Link href="/contact">Branch Locator</Link>
              <Link href="/services#quote">Get a Quote</Link>
              <div className="footer-map-card">
                <span className="footer-map-badge">Find us</span>
                <a href="https://maps.app.goo.gl/PrDEJi5HG4fnZYEo6" target="_blank" rel="noreferrer">Open in Google Maps</a>
              </div>
              <a href={`mailto:${EMAIL}`}>{EMAIL}</a>
            </div>
          </div>
          <div className="footer-bottom">
            <span>© {new Date().getFullYear()} Atlant Global India (Inc). Company information presented for public reference.</span>
            <div className="footer-bottom-links">
              <a href="https://www.atlantglobalindia.in/" target="_blank" rel="noreferrer">Official website <ArrowUpRight size={11} /></a>
              <Link href="/">Home</Link>
            </div>
          </div>
        </div>
      </footer>
      {!hideMobileActions && (
        <div className="mobile-actions" aria-label="Quick contact actions">
          <Link href="/tracking"><PackageCheck size={18} />Track</Link>
          <Link href="/services#quote"><FileText size={18} />Quote</Link>
          <a href={`https://wa.me/${PHONE.replace('+', '')}`} target="_blank" rel="noreferrer"><Headset size={18} />WhatsApp</a>
          <a href={`tel:${PHONE}`}><Phone size={18} />Call</a>
        </div>
      )}
    </>
  );
}

function SiteRoutes() {
  const [location] = useLocation();
  const pathname = location.split(/[?#]/)[0].replace(/\/+$/, '') || '/';
  const isAdminRoute = pathname === '/login' || pathname.startsWith('/admin') || pathname.startsWith('/user') || pathname.startsWith('/hr/careers') || pathname.startsWith('/super-admin');

  useEffect(() => {
    if (window.location.hash) {
      const id = window.location.hash.replace('#', '');
      const el = document.getElementById(id);
      if (el) {
        const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
        window.setTimeout(() => el.scrollIntoView({
          behavior: reducedMotion ? 'instant' : 'smooth',
          block: 'start',
        }), 80);
        return;
      }
    }
    window.scrollTo({ top: 0, behavior: 'instant' });
  }, [location]);
  return (
    <>
      <RouteMeta />
      <main key={pathname} className={isAdminRoute ? 'admin-page-transition' : 'page-transition'}>
        <Switch>
          <Route path="/" component={HomePage} />
          <Route path="/login" component={UserTypeSelectionRoute} />
          <Route path="/services" component={ServicesPage} />
          <Route path="/quote" component={QuotePage} />
          <Route path="/tracking" component={TrackingPage} />
          <Route path="/opportunities" component={OpportunitiesPage} />
          <Route path="/business" component={BusinessPage} />
          <Route path="/about" component={AboutPage} />
          <Route path="/resources" component={ResourcesPage} />
          <Route path="/careers" component={CareersPage} />
          <Route path="/super-admin/login" component={SuperAdminLoginRoute} />
          <Route path="/super-admin" component={SuperAdminPortalRoute} />
          <Route path="/user" component={AdminPortalPage} />
          <Route path="/hr/careers" component={CareersAdminPage} />
          <Route path="/admin/careers" component={CareersAdminPage} />
          <Route path="/admin" component={LegacyAdminRoute} />
          <Route path="/contact" component={ContactPage} />
          <Route component={NotFoundPage} />
        </Switch>
      </main>
    </>
  );
}

function SuperAdminLoginRoute() {
  return (
    <Suspense
      fallback={
        <main className="super-admin-login-page super-admin-login-loading">
          <p role="status">Loading secure sign-in…</p>
        </main>
      }
    >
      <SuperAdminLoginPage />
    </Suspense>
  );
}

function UserTypeSelectionRoute() {
  return (
    <Suspense
      fallback={
        <main className="user-type-loading">
          <p role="status">Loading sign-in options…</p>
        </main>
      }
    >
      <UserTypeSelectionPage />
    </Suspense>
  );
}

function SuperAdminPortalRoute() {
  return <SuperAdminPortalPage />;
}

function LegacyAdminRoute() {
  return <Redirect to="/user" />;
}

function RouterApp() {
  const [location] = useLocation();
  const [assistOpen, setAssistOpen] = useState(false);
  const [maintenance, setMaintenance] = useState<{
    enabled: boolean;
    message: string;
    contactInfo: string | null;
    endsAt: string | null;
  } | null>(null);
  const isAdminArea = location === '/login' || location.startsWith('/admin') || location.startsWith('/user') || location.startsWith('/hr/careers') || location.startsWith('/super-admin');
  const currentPath = location.split(/[?#]/)[0];
  const isFormPage = ['/quote', '/business', '/services'].includes(currentPath);

  useEffect(() => {
    if (isFormPage) setAssistOpen(false);
  }, [isFormPage]);

  useEffect(() => {
    if (isAdminArea) {
      setMaintenance(null);
      return;
    }
    let active = true;
    const checkMaintenance = async () => {
      try {
        const response = await fetch('/api/maintenance-status', { cache: 'no-store' });
        if (!response.ok) throw new Error(`Maintenance status returned HTTP ${response.status}.`);
        const payload: unknown = await response.json();
        if (!payload || typeof payload !== 'object' || !('maintenance' in payload)) {
          throw new Error('Maintenance status response was invalid.');
        }
        const value = payload.maintenance;
        if (!value || typeof value !== 'object' || !('enabled' in value) ||
          typeof value.enabled !== 'boolean') {
          throw new Error('Maintenance status response was invalid.');
        }
        if (active) {
          setMaintenance({
            enabled: value.enabled,
            message: 'message' in value && typeof value.message === 'string' ? value.message : '',
            contactInfo: 'contactInfo' in value && typeof value.contactInfo === 'string' ? value.contactInfo : null,
            endsAt: 'endsAt' in value && typeof value.endsAt === 'string' ? value.endsAt : null,
          });
        }
      } catch (error) {
        console.warn('Website availability status could not be checked.', error);
      }
    };
    void checkMaintenance();
    const timer = window.setInterval(() => void checkMaintenance(), 30_000);
    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, [isAdminArea]);

  useEffect(() => {
    if (maintenance?.enabled && !isAdminArea) {
      document.title = 'Scheduled Maintenance | Atlant Global India';
    }
  }, [isAdminArea, maintenance]);

  return (
    <WouterRouter base={import.meta.env.BASE_URL.replace(/\/$/, '')}>
      {!isAdminArea && maintenance?.enabled ? (
        <main className="maintenance-screen">
          <section className="maintenance-card" aria-labelledby="maintenance-title">
            <img
              className="maintenance-logo"
              src={`${import.meta.env.BASE_URL}images/AGI%20PNG%20Black.png`}
              alt="Atlant Global India"
            />
            <span className="maintenance-badge">Scheduled maintenance</span>
            <h1 id="maintenance-title">We’ll be back soon</h1>
            <p>{maintenance.message || 'We are carrying out scheduled maintenance and will be back shortly.'}</p>
            {maintenance.endsAt && <p className="maintenance-eta">Estimated completion: {new Date(maintenance.endsAt).toLocaleString()}</p>}
            {maintenance.contactInfo && <p className="maintenance-contact">{maintenance.contactInfo}</p>}
            <button type="button" className="maintenance-refresh" onClick={() => window.location.reload()}>
              Check again
            </button>
          </section>
        </main>
      ) : (
        <>
          <div className={`site-wrap${isAdminArea ? " is-admin-area" : ""}`}>
            {!isAdminArea && <ScrollProgress />}
            <ScrollReveal />
            {!isAdminArea && <SiteHeader />}
            <ErrorTelemetry />
            <ErrorBoundary resetKey={location}>
              <SiteRoutes />
            </ErrorBoundary>
            {!isAdminArea && <SiteFooter hideMobileActions={isFormPage} />}
          </div>
          {!isAdminArea && !isFormPage && assistOpen && (
            <section className="agi-chat-panel" aria-label="AGI Assist chat" aria-live="polite">
              <header className="agi-chat-header">
                <span className="agi-chat-avatar"><MessageCircle size={20} /></span>
                <span className="agi-chat-title"><strong>AGI Assist</strong><small>Chat support coming soon</small></span>
                <button className="agi-chat-close" type="button" onClick={() => setAssistOpen(false)} aria-label="Close AGI Assist"><X size={18} /></button>
              </header>
              <div className="agi-chat-messages">
                <div className="agi-chat-message">Hi! I’m AGI Assist. I’ll be here to help with your courier questions soon.</div>
                <Link className="btn btn-primary agi-chat-track-link" href="/tracking" onClick={() => setAssistOpen(false)}>Track a shipment <ArrowRight size={14} /></Link>
              </div>
              <div className="agi-chat-footer">Messaging will be available soon.</div>
            </section>
          )}
          {!isAdminArea && !isFormPage && (
            <button className="agi-assist-launcher" type="button" onClick={() => setAssistOpen((open) => !open)} aria-expanded={assistOpen} aria-label={assistOpen ? 'Close AGI Assist' : 'Open AGI Assist'}>
              {assistOpen ? <X size={20} aria-hidden="true" /> : <MessageCircle size={20} aria-hidden="true" />}
              <span>AGI Assist</span>
            </button>
          )}
        </>
      )}
    </WouterRouter>
  );
}

function ErrorTelemetry() {
  const [location] = useLocation();
  useEffect(() => {
    let lastSentAt = 0;
    const send = (type: 'runtime_error' | 'unhandled_rejection' | 'resource_load_failure') => {
      if (Date.now() - lastSentAt < 3000) return;
      lastSentAt = Date.now();
      const route = location.split(/[?#]/)[0].replace(/[^a-zA-Z0-9/_-]/g, '').slice(0, 200) || '/';
      void fetch('/api/telemetry/errors', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ type, route, statusCode: null }),
        keepalive: true,
      }).catch((error: unknown) => console.warn('Browser error telemetry could not be submitted.', error));
    };
    const onError = (event: Event) => {
      send(event.target instanceof HTMLElement ? 'resource_load_failure' : 'runtime_error');
    };
    const onRejection = () => send('unhandled_rejection');
    window.addEventListener('error', onError, true);
    window.addEventListener('unhandledrejection', onRejection);
    return () => {
      window.removeEventListener('error', onError, true);
      window.removeEventListener('unhandledrejection', onRejection);
    };
  }, [location]);
  return null;
}

function App() {
  return <RouterApp />;
}

export default App;

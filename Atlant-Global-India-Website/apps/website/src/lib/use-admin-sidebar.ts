import { useCallback, useEffect, useRef, useState } from "react";

const SIDEBAR_PREFERENCE_KEY = "agi-admin-sidebar-collapsed";
const TABLET_QUERY = "(min-width: 768px) and (max-width: 1023px)";
const MOBILE_QUERY = "(max-width: 767px)";

type SidebarTooltip = {
  label: string;
  top: number;
};

function getInitialCollapsedState() {
  if (typeof window === "undefined") return false;
  const savedState = window.localStorage.getItem(SIDEBAR_PREFERENCE_KEY);
  if (savedState === "true") return true;
  if (savedState === "false") return false;
  return window.matchMedia(TABLET_QUERY).matches;
}

export function useAdminSidebar(enabled: boolean) {
  const [isCollapsed, setIsCollapsed] = useState(getInitialCollapsedState);
  const [isTablet, setIsTablet] = useState(
    () => typeof window !== "undefined" && window.matchMedia(TABLET_QUERY).matches,
  );
  const [isMobile, setIsMobile] = useState(
    () => typeof window !== "undefined" && window.matchMedia(MOBILE_QUERY).matches,
  );
  const [isMobileOpen, setIsMobileOpen] = useState(false);
  const [tooltip, setTooltip] = useState<SidebarTooltip | null>(null);
  const tooltipTimer = useRef<number | null>(null);

  const hideTooltip = useCallback(() => {
    if (tooltipTimer.current !== null) {
      window.clearTimeout(tooltipTimer.current);
      tooltipTimer.current = null;
    }
    setTooltip(null);
  }, []);

  const setCollapsed = useCallback((collapsed: boolean) => {
    window.localStorage.setItem(SIDEBAR_PREFERENCE_KEY, String(collapsed));
    setIsCollapsed(collapsed);
    hideTooltip();
  }, [hideTooltip]);

  const toggleCollapsed = useCallback(() => {
    setIsCollapsed((current) => {
      const next = !current;
      window.localStorage.setItem(SIDEBAR_PREFERENCE_KEY, String(next));
      return next;
    });
    hideTooltip();
  }, [hideTooltip]);

  const toggleMobileOpen = useCallback(() => {
    setIsMobileOpen((current) => !current);
  }, []);

  const closeOverlay = useCallback(() => {
    setIsMobileOpen(false);
    if (isTablet) setCollapsed(true);
    hideTooltip();
  }, [hideTooltip, isTablet, setCollapsed]);

  const showTooltip = useCallback((label: string, element: HTMLElement) => {
    if (!isCollapsed || isMobile) return;
    if (tooltipTimer.current !== null) window.clearTimeout(tooltipTimer.current);
    const bounds = element.getBoundingClientRect();
    const top = bounds.top + bounds.height / 2;
    tooltipTimer.current = window.setTimeout(() => setTooltip({ label, top }), 200);
  }, [isCollapsed, isMobile]);

  useEffect(() => {
    const tabletQuery = window.matchMedia(TABLET_QUERY);
    const mobileQuery = window.matchMedia(MOBILE_QUERY);
    const syncViewport = () => {
      setIsTablet(tabletQuery.matches);
      setIsMobile(mobileQuery.matches);
      if (!mobileQuery.matches) setIsMobileOpen(false);
      hideTooltip();
      if (window.localStorage.getItem(SIDEBAR_PREFERENCE_KEY) === null) {
        setIsCollapsed(tabletQuery.matches);
      }
    };
    tabletQuery.addEventListener("change", syncViewport);
    mobileQuery.addEventListener("change", syncViewport);
    return () => {
      tabletQuery.removeEventListener("change", syncViewport);
      mobileQuery.removeEventListener("change", syncViewport);
    };
  }, [hideTooltip]);

  useEffect(() => {
    const syncStoredState = (event: StorageEvent) => {
      if (event.key !== SIDEBAR_PREFERENCE_KEY) return;
      if (event.newValue === "true" || event.newValue === "false") {
        setIsCollapsed(event.newValue === "true");
      } else {
        setIsCollapsed(window.matchMedia(TABLET_QUERY).matches);
      }
      setTooltip(null);
    };
    window.addEventListener("storage", syncStoredState);
    return () => window.removeEventListener("storage", syncStoredState);
  }, []);

  useEffect(() => {
    if (!enabled) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (
        !(event.ctrlKey || event.metaKey) ||
        event.altKey ||
        event.shiftKey ||
        event.key.toLowerCase() !== "b"
      ) return;
      const target = event.target;
      if (
        target instanceof HTMLElement &&
        (target.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName))
      ) return;
      event.preventDefault();
      if (isMobile) toggleMobileOpen();
      else toggleCollapsed();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [enabled, isMobile, toggleCollapsed, toggleMobileOpen]);

  useEffect(() => () => {
    if (tooltipTimer.current !== null) window.clearTimeout(tooltipTimer.current);
  }, []);

  return {
    isCollapsed,
    isMobile,
    isMobileOpen,
    isTablet,
    setCollapsed,
    toggleCollapsed,
    toggleMobileOpen,
    closeOverlay,
    tooltip,
    showTooltip,
    hideTooltip,
  };
}

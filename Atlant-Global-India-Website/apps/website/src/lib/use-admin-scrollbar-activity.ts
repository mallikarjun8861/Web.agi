import { useEffect } from "react";

const SCROLLING_CLASS = "has-active-scrollbar";
const SCROLLING_CLASS_TIMEOUT = 700;

export function useAdminScrollbarActivity() {
  useEffect(() => {
    const activeScrollTargets = new Map<HTMLElement, number>();

    const handleScroll = (event: Event) => {
      const target = event.target;
      if (!(target instanceof HTMLElement) || !target.closest(".admin-portal, .careers-admin-page")) return;

      target.classList.add(SCROLLING_CLASS);
      const previousTimeout = activeScrollTargets.get(target);
      if (previousTimeout !== undefined) window.clearTimeout(previousTimeout);

      const timeout = window.setTimeout(() => {
        target.classList.remove(SCROLLING_CLASS);
        activeScrollTargets.delete(target);
      }, SCROLLING_CLASS_TIMEOUT);
      activeScrollTargets.set(target, timeout);
    };

    document.addEventListener("scroll", handleScroll, true);
    return () => {
      document.removeEventListener("scroll", handleScroll, true);
      activeScrollTargets.forEach((timeout, target) => {
        window.clearTimeout(timeout);
        target.classList.remove(SCROLLING_CLASS);
      });
    };
  }, []);
}

import { useRef, type PointerEvent, type ReactNode } from "react";

type AdminToastStackProps = {
  children: ReactNode;
};

function resetMagnet(toast: HTMLElement | null) {
  if (!toast) return;
  toast.style.removeProperty("--admin-toast-x");
  toast.style.removeProperty("--admin-toast-y");
  toast.style.removeProperty("--admin-toast-rotate-x");
  toast.style.removeProperty("--admin-toast-rotate-y");
}

export function AdminToastStack({ children }: AdminToastStackProps) {
  const activeToast = useRef<HTMLElement | null>(null);

  const handlePointerMove = (event: PointerEvent<HTMLDivElement>) => {
    if (
      event.pointerType === "touch" ||
      window.matchMedia("(prefers-reduced-motion: reduce)").matches
    ) {
      resetMagnet(activeToast.current);
      activeToast.current = null;
      return;
    }

    const target = event.target;
    const toast =
      target instanceof Element
        ? target.closest<HTMLElement>(".admin-toast-stack > *")
        : null;

    if (!toast || !event.currentTarget.contains(toast)) {
      resetMagnet(activeToast.current);
      activeToast.current = null;
      return;
    }

    if (activeToast.current !== toast) {
      resetMagnet(activeToast.current);
      activeToast.current = toast;
    }

    const bounds = toast.getBoundingClientRect();
    if (!bounds.width || !bounds.height) return;

    const x = (event.clientX - bounds.left) / bounds.width - 0.5;
    const y = (event.clientY - bounds.top) / bounds.height - 0.5;
    toast.style.setProperty("--admin-toast-x", `${x * 5}px`);
    toast.style.setProperty("--admin-toast-y", `${y * 4}px`);
    toast.style.setProperty("--admin-toast-rotate-x", `${-y * 2}deg`);
    toast.style.setProperty("--admin-toast-rotate-y", `${x * 2}deg`);
  };

  const handlePointerLeave = () => {
    resetMagnet(activeToast.current);
    activeToast.current = null;
  };

  return (
    <div
      className="admin-toast-stack"
      onPointerMove={handlePointerMove}
      onPointerLeave={handlePointerLeave}
    >
      {children}
    </div>
  );
}

import { ArrowLeft, BriefcaseBusiness, ShieldCheck, UsersRound } from "lucide-react";
import "./admin-portal-header-bar.css";

type PortalPageType = "selection" | "business" | "hr" | "super-admin";

const pageIcons = {
  selection: UsersRound,
  business: UsersRound,
  hr: BriefcaseBusiness,
  "super-admin": ShieldCheck,
} as const;

export function AdminPortalHeaderBar({
  backHref,
  backLabel,
  pageName,
  pageType,
}: {
  backHref: string;
  backLabel: string;
  pageName: string;
  pageType: PortalPageType;
}) {
  const PageIcon = pageIcons[pageType];

  return (
    <header className="admin-portal-header-bar">
      <a href={backHref} className="admin-portal-header-back">
        <ArrowLeft size={16} aria-hidden="true" />
        {backLabel}
      </a>
      <span className="admin-portal-header-name">
        <PageIcon size={18} aria-hidden="true" />
        {pageName}
      </span>
    </header>
  );
}

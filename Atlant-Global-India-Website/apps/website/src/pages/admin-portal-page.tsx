import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ComponentProps, type CSSProperties, type FormEvent } from "react";
import { fetchWithTimeout } from "../lib/fetch-with-timeout";
import { isDocumentReload } from "../lib/navigation";
import { useAdminScrollbarActivity } from "../lib/use-admin-scrollbar-activity";
import { useAdminSidebar } from "../lib/use-admin-sidebar";
import { useLoginCaptcha } from "../lib/use-login-captcha";
import { AdminToastStack } from "../components/admin-toast-stack";
import { AdminPortalHeaderBar } from "../components/admin-portal-header-bar";
import { ManagedTokenRedemption } from "../components/managed-token-redemption";
import "../components/admin-portal-login-card.css";
import {
  Activity,
  ArrowDownToLine,
  ArrowLeft,
  BriefcaseBusiness,
  Building2,
  Bell,
  CalendarClock,
  ChartNoAxesCombined,
  Check,
  ChevronLeft,
  ChevronDown,
  CircleAlert,
  ClipboardList,
  Copy,
  Eye,
  EyeOff,
  FileText,
  GitBranch,
  KeyRound,
  LayoutDashboard,
  LoaderCircle,
  LogOut,
  Menu,
  Plus,
  RefreshCw,
  Search,
  Database,
  Server,
  Shield,
  Wrench,
  UserRound,
  X,
} from "lucide-react";
import officesData from "../data/offices.json";
import { publicPageMeta } from "../data/page-meta";
import "./admin-portal.css";

type AdminUser = {
  id: string;
  name: string;
  email: string;
  role: "admin" | "staff";
  adminRoleKey: string;
  isSuperAdmin: boolean;
  permissions: string[];
  status: "active" | "disabled" | "deleted";
  createdAt?: string;
  lastLoginAt?: string | null;
  employeeId?: string | null;
  department?: string | null;
  designation?: string | null;
  mobile?: string | null;
  departmentId?: string | null;
  officeId?: string | null;
  mustChangePassword?: boolean;
  careersActivatedAt?: string | null;
};

type AdminManagedTokenPurpose = "api_access" | "account_activation" | "password_reset" | "temporary_access";
type ManagedTokenPurpose = Exclude<AdminManagedTokenPurpose, "api_access">;

function managedTokenPurposesFor(account: AdminUser): ManagedTokenPurpose[] {
  const isHrAccount = account.adminRoleKey === "hr_manager" || account.adminRoleKey === "hr_executive";
  if (isHrAccount && !account.careersActivatedAt) return ["account_activation"];
  if (account.adminRoleKey === "employee" && account.mustChangePassword) return ["account_activation"];
  if (!account.mustChangePassword && (!isHrAccount || Boolean(account.careersActivatedAt))) {
    return ["password_reset", "temporary_access"];
  }
  return [];
}

type AdminSecurityToken = {
  id: string;
  userId: string;
  createdByUserId: string;
  name: string;
  purpose?: AdminManagedTokenPurpose;
  recipientRole?: string;
  recipientName?: string;
  recipientEmail?: string;
  permissions: string[];
  expiresAt: string;
  revokedAt: string | null;
  usedAt?: string | null;
  lastUsedAt: string | null;
  usageCount: number;
  failedAttempts?: number;
  createdAt: string;
};

type AdminRoleRecord = {
  key: string;
  name: string;
  permissions: string[];
  isSystem: boolean;
  createdAt: string;
  updatedAt: string;
};

type Assignee = {
  id: string;
  name: string;
  employeeId: string | null;
  department: string | null;
  role: "admin" | "staff";
  status: "active";
};

type Lead = {
  id: string;
  type: "shipping" | "franchise";
  name: string;
  company: string | null;
  email: string;
  phone: string;
  source: string;
  submittedAt: string;
  status: string;
  score: number;
  priority: "Hot" | "Warm" | "Cold";
  assignedUserId: string | null;
  departmentId?: string | null;
  assignedOfficeId?: string | null;
  lastContactedAt: string | null;
  estimatedBusinessValue: number | null;
  details: Record<string, unknown>;
};

type FollowUp = {
  id: string;
  leadType: "shipping" | "franchise";
  leadId: string;
  assignedUserId: string | null;
  dueAt: string;
  remarks: string | null;
  completedAt: string | null;
  lead?: Lead | null;
};

type OfficeRecord = {
  id: string;
  branchCode: string | null;
  name: string;
  franchisee: string | null;
  address: string;
  state: string;
  city: string;
  area: string;
  pincode: string;
  phone: string | null;
  landline: string | null;
  email: string | null;
  mapLink: string | null;
  businessHours: string | null;
  latitude: string | null;
  longitude: string | null;
  published: boolean;
};

type DepartmentRecord = {
  id: string;
  name: string;
  description: string | null;
  status: "active" | "inactive";
  userCount: number;
};

type RequestRoutingRule = {
  requestType: "quote" | "franchise" | "job_application";
  departmentId: string;
  officeId: string | null;
  assignmentMode: "manual" | "automatic";
  assignmentStrategy: "round_robin" | "least_workload" | "designated_employee";
  eligibleUserIds: string[];
  designatedUserId: string | null;
  lastAssignedUserId: string | null;
  active: boolean;
  updatedByUserId: string | null;
};

type DashboardData = {
  stats: Record<string, number>;
  recentLeads: Lead[];
  recentActivity: Array<{
    id: string | number;
    action: string;
    entityType?: string;
    result?: string;
    userName?: string;
    description?: string | null;
    createdAt: string;
  }>;
  upcomingFollowUps: FollowUp[];
};

type AdminNotification = {
  id: string;
  type: string;
  title: string;
  body: string | null;
  entityType: string | null;
  entityId: string | null;
  readAt: string | null;
  createdAt: string;
};

type ScoringWeights = {
  shipping: Record<string, number>;
  franchise: Record<string, number>;
};

type HRCareerJob = {
  id: string;
  title: string;
  department: string;
  location: string;
  employmentType: string;
  published: boolean;
  filled: boolean;
};

type HRCareerApplication = {
  id: string;
  referenceNumber: string;
  jobTitle: string;
  fullName: string;
  email: string;
  phone: string;
  experience: string;
  status: "new" | "reviewing" | "shortlisted" | "rejected" | "hired";
  rejectionReason: string | null;
  assignedUserId: string | null;
  createdAt: string;
};

type HRCareerHistoryItem = {
  previousStatus: string | null;
  status: string;
  rejectionReason: string | null;
  changedAt: string;
  changedByUserId: string | null;
};

type HRCareerAssignmentHistoryItem = {
  id: string;
  previousAssigneeName: string | null;
  assigneeName: string | null;
  source: string;
  createdAt: string;
};

type HRCareersData = {
  jobs: HRCareerJob[];
  applications: HRCareerApplication[];
  total: number;
  hasMore: boolean;
  statusCounts: Record<string, number>;
};

type ApiResult<T> = { ok: true } & T;
type SeoPage = { path: string; title: string; description: string };
type PortalView = "dashboard" | "my-requests" | "leads" | "follow-ups" | "careers" | "offices" | "departments" | "routing" | "reports" | "users" | "roles" | "activity" | "notifications" | "claim" | "profile" | "password-admin" | "tokens" | "system" | "website-seo";

type PortalNavigationItem = {
  id: string;
  view: PortalView;
  label: string;
  icon: typeof LayoutDashboard;
  leadType?: "all" | "shipping" | "franchise";
};

const navigationGroups: Array<{ label: string; items: PortalNavigationItem[] }> = [
  { label: "Overview", items: [
    { id: "dashboard", view: "dashboard", label: "Dashboard", icon: LayoutDashboard },
  ] },
  { label: "Enquiries", items: [
    { id: "my-requests", view: "my-requests", label: "My Requests", icon: ClipboardList, leadType: "all" },
    { id: "all-leads", view: "leads", label: "All Leads", icon: ClipboardList, leadType: "all" },
    { id: "follow-ups", view: "follow-ups", label: "Follow-ups", icon: CalendarClock },
  ] },
  { label: "Management", items: [
    { id: "careers", view: "careers", label: "Careers", icon: BriefcaseBusiness },
    { id: "office-directory", view: "offices", label: "Branch Directory", icon: Building2 },
    { id: "website-seo", view: "website-seo", label: "SEO Management", icon: FileText },
  ] },
  { label: "Monitoring", items: [
    { id: "reports", view: "reports", label: "Reports", icon: ChartNoAxesCombined },
    { id: "activity", view: "activity", label: "Activity Log", icon: Activity },
    { id: "notifications", view: "notifications", label: "Notifications", icon: Bell },
  ] },
  { label: "Administration", items: [
    { id: "departments", view: "departments", label: "Departments", icon: Building2 },
    { id: "request-routing", view: "routing", label: "Request Routing", icon: GitBranch },
    { id: "admin-users", view: "users", label: "Admin Users & Permissions", icon: Shield },
    { id: "roles", view: "roles", label: "Roles & Permissions", icon: Shield },
    { id: "system-controls", view: "system", label: "System Controls", icon: Wrench },
  ] },
];
const navigation = navigationGroups.flatMap((group) => group.items);

type MaintenanceSettings = {
  enabled: boolean;
  message: string;
  durationMinutes: number | null;
  contactInfo: string | null;
  updatedAt: string | null;
  updatedByUserId: string | null;
};

type MaintenanceHistoryItem = {
  id: string | number;
  userName: string;
  action: string;
  description: string | null;
  result: string;
  createdAt: string;
};

type SystemHealth = {
  api: { status: string; responseTimeMs: number; uptimeSeconds: number };
  adminPortal: { status: string };
  database: { status: string; latencyMs: number | null; message: string };
  maintenance: { status: string };
  recentErrors24Hours: number | null;
  openWebsiteErrors: number | null;
  backups: { status: string; message: string };
  externalMonitoring: { status: string; message: string };
  checkedAt: string;
};

type WebsiteError = {
  id: string;
  category: string;
  statusCode: number | null;
  message: string;
  route: string;
  severity: string;
  requestId: string | null;
  resolvedAt: string | null;
  resolvedByUserId: string | null;
  resolution: string | null;
  createdAt: string;
};

const shippingStatuses = ["New", "Contacted", "Follow-up Required", "Quotation in Progress", "Quotation Sent", "Negotiation", "Converted", "Lost"];
const franchiseStatuses = ["New", "Under Review", "Contacted", "Follow-up Required", "Site Assessment", "Approved", "Rejected", "On Hold"];
const defaultSeoPages: SeoPage[] = Object.entries(publicPageMeta).map(([path, page]) => ({
  path,
  title: page.title,
  description: page.description,
}));
const dataDrivenViews = new Set<PortalView>([
  "dashboard", "my-requests", "leads", "follow-ups", "careers", "offices", "departments", "routing", "reports", "users", "roles",
  "activity", "notifications", "password-admin", "tokens", "system", "website-seo",
]);
const superAdminOnlyViews = new Set<PortalView>([
  "departments", "routing", "users", "roles", "password-admin", "tokens", "system", "website-seo",
]);

let pendingAdminRequests = 0;
const adminRequestListeners = new Set<(pending: number) => void>();

function notifyAdminRequestListeners() {
  adminRequestListeners.forEach((listener) => listener(pendingAdminRequests));
}

class AdminApiRequestError extends Error {
  constructor(message: string, readonly status: number) {
    super(message);
    this.name = "AdminApiRequestError";
  }
}

function subscribeToAdminRequests(listener: (pending: number) => void) {
  adminRequestListeners.add(listener);
  listener(pendingAdminRequests);
  return () => {
    adminRequestListeners.delete(listener);
  };
}

async function apiRequest<T>(url: string, init?: RequestInit): Promise<T> {
  pendingAdminRequests += 1;
  notifyAdminRequestListeners();
  try {
    const response = await fetchWithTimeout(url, {
      ...init,
      credentials: "same-origin",
      headers: {
        ...(init?.headers ?? {}),
        ...(init?.body && !(init.body instanceof FormData) ? { "Content-Type": "application/json" } : {}),
      },
      cache: "no-store",
    });
    const payload: unknown = await response.json().catch(() => null);
    if (!response.ok) {
      if (response.status >= 500) {
        void fetch("/api/telemetry/errors", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ type: "api_request_failure", route: "/user", statusCode: response.status }),
          keepalive: true,
        }).catch((telemetryError: unknown) => console.warn("Admin request telemetry could not be submitted.", telemetryError));
      }
      const message = payload && typeof payload === "object" && "message" in payload && typeof payload.message === "string"
        ? payload.message
        : `Request failed (HTTP ${response.status}).`;
      throw new AdminApiRequestError(message, response.status);
    }
    if (!payload || typeof payload !== "object" || !("ok" in payload) || payload.ok !== true) {
      throw new Error("The admin service returned an unexpected response.");
    }
    return payload as T;
  } finally {
    pendingAdminRequests = Math.max(0, pendingAdminRequests - 1);
    notifyAdminRequestListeners();
  }
}

function formatDate(value: string) {
  return new Date(value).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });
}

function formatUptime(seconds: number) {
  if (seconds < 60) return `${seconds} sec uptime`;
  const totalHours = Math.floor(seconds / 3600);
  if (totalHours < 1) return `${Math.floor(seconds / 60)} min uptime`;
  if (totalHours < 24) return `${totalHours} hr uptime`;
  return `${Math.floor(totalHours / 24)} d ${totalHours % 24} hr uptime`;
}

function money(value: number | null) {
  return value == null ? "—" : new Intl.NumberFormat(undefined, { style: "currency", currency: "INR", maximumFractionDigits: 0 }).format(value);
}

function leadTypeLabel(type: Lead["type"]) {
  return type === "franchise" ? "Franchisee" : "Shipping";
}

function assignedRequestsOnlyUser(user: AdminUser | null) {
  return Boolean(user?.permissions.includes("requests.assigned.view") &&
    !user.permissions.includes("shipping.view") &&
    !user.permissions.includes("franchise.view"));
}

function AdminPageLoader() {
  return (
    <div className="admin-portal-loading" role="status" aria-live="polite">
      <LoaderCircle className="admin-api-spinner admin-page-spinner" size={34} aria-hidden="true" />
      <span>Loading admin portal…</span>
    </div>
  );
}

function SkeletonBlock({ className = "" }: { className?: string }) {
  return <span className={`admin-skeleton-block ${className}`} aria-hidden="true" />;
}

function SkeletonTable({ rows = 5, columns = 5 }: { rows?: number; columns?: number }) {
  const gridStyle = { gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))` };
  return (
    <div className="admin-skeleton-table" aria-hidden="true">
      <div className="admin-skeleton-row" style={gridStyle}>
        {Array.from({ length: columns }, (_, index) => <SkeletonBlock className="is-heading" key={`heading-${index}`} />)}
      </div>
      {Array.from({ length: rows }, (_, row) => (
        <div className="admin-skeleton-row" style={gridStyle} key={`row-${row}`}>
          {Array.from({ length: columns }, (_, column) => <SkeletonBlock key={`cell-${row}-${column}`} />)}
        </div>
      ))}
    </div>
  );
}

function SkeletonList({ rows = 5 }: { rows?: number }) {
  return (
    <div className="admin-skeleton-list" aria-hidden="true">
      {Array.from({ length: rows }, (_, index) => <div className="admin-skeleton-list-item" key={index}>
        <SkeletonBlock className="is-list-icon" />
        <div><SkeletonBlock className="is-title" /><SkeletonBlock className="is-copy" /></div>
      </div>)}
    </div>
  );
}

function SkeletonPanel({ tableRows = 0, tableColumns = 4, formRows = 0, listRows = 0, className = "" }: {
  tableRows?: number;
  tableColumns?: number;
  formRows?: number;
  listRows?: number;
  className?: string;
}) {
  return (
    <section className={`admin-panel admin-skeleton-panel ${className}`} aria-hidden="true">
      <div className="admin-panel-heading">
        <div><SkeletonBlock className="is-label" /><SkeletonBlock className="is-title" /></div>
        <SkeletonBlock className="is-control" />
      </div>
      {className.includes("with-filters") && <div className="admin-skeleton-fields is-filter-grid">
        {Array.from({ length: 8 }, (_, index) => <SkeletonBlock className="is-field" key={index} />)}
      </div>}
      {tableRows > 0 && <SkeletonTable rows={tableRows} columns={tableColumns} />}
      {formRows > 0 && <div className="admin-skeleton-fields">
        {Array.from({ length: formRows }, (_, index) => <SkeletonBlock className="is-field" key={index} />)}
      </div>}
      {listRows > 0 && <SkeletonList rows={listRows} />}
    </section>
  );
}

function AdminViewSkeleton({ view }: { view: PortalView }) {
  const label = navigation.find((item) => item.view === view)?.label ?? ({
    "password-admin": "Password Administration",
    tokens: "Token Management",
    departments: "Departments",
    routing: "Request Routing",
    system: "System Controls",
    activity: "Activity Log",
  } as Partial<Record<PortalView, string>>)[view] ?? "Admin data";

  return (
    <div className={`admin-view-skeleton admin-skeleton-${view}`} role="status" aria-live="polite" aria-busy="true">
      <span className="admin-sr-only">Loading {label}…</span>
      {view === "dashboard" && <>
        <div className="admin-stat-grid">{Array.from({ length: 6 }, (_, index) => <div className="admin-stat-card" aria-hidden="true" key={index}><SkeletonBlock className="is-label" /><SkeletonBlock className="is-stat" /><SkeletonBlock className="is-copy" /></div>)}</div>
        <div className="admin-dashboard-grid">
          <SkeletonPanel className="admin-panel-wide" tableRows={5} tableColumns={5} />
          <SkeletonPanel formRows={4} />
          <SkeletonPanel listRows={3} />
        </div>
      </>}
      {view === "leads" && <SkeletonPanel tableRows={6} tableColumns={6} className="admin-skeleton-with-filters" />}
      {view === "follow-ups" && <div className="admin-followup-layout"><SkeletonPanel listRows={5} /><SkeletonPanel formRows={5} /></div>}
      {view === "careers" && <><SkeletonPanel formRows={3} /><SkeletonPanel tableRows={5} tableColumns={6} /></>}
      {view === "reports" && <div className="admin-reports-grid"><SkeletonPanel formRows={5} /><SkeletonPanel formRows={4} /><SkeletonPanel formRows={6} /></div>}
      {(view === "users" || view === "password-admin" || view === "tokens") && <div className={view === "users" ? "admin-user-layout" : "admin-security-grid"}><SkeletonPanel tableRows={5} tableColumns={4} /><SkeletonPanel formRows={6} /></div>}
      {(view === "roles" || view === "offices") && <div className="admin-office-layout"><SkeletonPanel listRows={5} /><SkeletonPanel formRows={7} /></div>}
      {view === "system" && <>
        <div className="admin-system-health-grid" aria-hidden="true">{Array.from({ length: 4 }, (_, index) => <article className="admin-system-health-card" key={index}><SkeletonBlock className="is-icon" /><span><SkeletonBlock className="is-label" /><SkeletonBlock className="is-title" /><SkeletonBlock className="is-copy" /></span></article>)}</div>
        <SkeletonPanel formRows={6} />
        <div className="admin-system-columns"><SkeletonPanel formRows={5} /><SkeletonPanel tableRows={4} tableColumns={4} /></div>
        <SkeletonPanel tableRows={5} tableColumns={5} />
      </>}
      {view === "website-seo" && <SkeletonPanel formRows={8} />}
      {view === "activity" && <SkeletonList rows={8} />}
      {view === "notifications" && <SkeletonPanel listRows={7} />}
    </div>
  );
}

function AdminLoadError({ message, onRetry }: { message: string; onRetry: () => void }) {
  const [dismissed, setDismissed] = useState(false);
  if (dismissed) return null;

  return (
    <div className="admin-load-error" role="alert">
      <CircleAlert size={18} aria-hidden="true" />
      <div><strong>Unable to load this page</strong><p>{message}</p></div>
      <button className="admin-secondary-button" type="button" onClick={onRetry}>Retry</button>
      <button className="admin-icon-button admin-load-error-dismiss" type="button" onClick={() => setDismissed(true)} aria-label="Dismiss page load error"><X size={16} aria-hidden="true" /></button>
    </div>
  );
}

function viewFromLocation(): PortalView {
  const requested = new URLSearchParams(window.location.search).get("view");
  const allowedViews: PortalView[] = [
    "dashboard", "leads", "follow-ups", "careers", "offices", "reports", "users", "roles",
    "activity", "notifications", "claim", "profile", "password-admin", "tokens", "system", "website-seo",
  ];
  return allowedViews.includes(requested as PortalView) ? requested as PortalView : "dashboard";
}

function AdminPasswordField({ label, ...inputProps }: { label: string } & Omit<ComponentProps<"input">, "type">) {
  const [visible, setVisible] = useState(false);
  return (
    <label>{label}<span className="admin-password-field">
      <input {...inputProps} type={visible ? "text" : "password"} />
      <button
        type="button"
        className="admin-password-toggle"
        onClick={() => setVisible((current) => !current)}
        aria-label={visible ? `Hide ${label.toLowerCase()}` : `Show ${label.toLowerCase()}`}
        aria-pressed={visible}
      >
        {visible ? <EyeOff size={17} /> : <Eye size={17} />}
      </button>
    </span></label>
  );
}

export function AdminPortalPage() {
  return <AdminPortalPageContent />;
}

export function SuperAdminPortalPage() {
  return <AdminPortalPageContent requireSuperAdmin />;
}

function AdminPortalPageContent({ requireSuperAdmin = false }: { requireSuperAdmin?: boolean }) {
  useAdminScrollbarActivity();

  const [user, setUser] = useState<AdminUser | null>(null);
  const [needsBootstrap, setNeedsBootstrap] = useState(false);
  const [authLoading, setAuthLoading] = useState(true);
  const [authCheckFailed, setAuthCheckFailed] = useState(false);
  const [authSubmitting, setAuthSubmitting] = useState(false);
  const [authError, setAuthError] = useState("");
  const [authErrorFading, setAuthErrorFading] = useState(false);
  const [view, setView] = useState<PortalView>(viewFromLocation);
  const sidebar = useAdminSidebar(Boolean(user));
  const [busy, setBusy] = useState(false);
  const [pendingRequests, setPendingRequests] = useState(0);
  const [loadedViews, setLoadedViews] = useState<Partial<Record<PortalView, boolean>>>({});
  const [viewLoadErrors, setViewLoadErrors] = useState<Partial<Record<PortalView, string>>>({});
  const [viewNavigationPending, setViewNavigationPending] = useState<Partial<Record<PortalView, boolean>>>({});
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [errorFading, setErrorFading] = useState(false);
  const [noticeFading, setNoticeFading] = useState(false);
  const [dashboard, setDashboard] = useState<DashboardData | null>(null);
  const [careersData, setCareersData] = useState<HRCareersData | null>(null);
  const [careerOffset, setCareerOffset] = useState(0);
  const [careerHistory, setCareerHistory] = useState<Record<string, HRCareerHistoryItem[]>>({});
  const [careerAssignmentHistory, setCareerAssignmentHistory] = useState<Record<string, HRCareerAssignmentHistoryItem[]>>({});
  const [leads, setLeads] = useState<Lead[]>([]);
  const [leadTotal, setLeadTotal] = useState(0);
  const [leadType, setLeadType] = useState("all");
  const [leadStatus, setLeadStatus] = useState("");
  const [priority, setPriority] = useState("");
  const [search, setSearch] = useState("");
  const [departmentFilter, setDepartmentFilter] = useState("");
  const [officeFilter, setOfficeFilter] = useState("");
  const [assignmentFilter, setAssignmentFilter] = useState("");
  const [locationFilter, setLocationFilter] = useState("");
  const [frequencyFilter, setFrequencyFilter] = useState("");
  const [dateFrom, setDateFrom] = useState("");
  const [dateTo, setDateTo] = useState("");
  const [leadOffset, setLeadOffset] = useState(0);
  const [users, setUsers] = useState<AdminUser[]>([]);
  const [assignees, setAssignees] = useState<Assignee[]>([]);
  const [roles, setRoles] = useState<AdminRoleRecord[]>([]);
  const [availablePermissions, setAvailablePermissions] = useState<string[]>([]);
  const [notifications, setNotifications] = useState<AdminNotification[]>([]);
  const [unreadNotifications, setUnreadNotifications] = useState(0);
  const [scoringWeights, setScoringWeights] = useState<ScoringWeights | null>(null);
  const [offices, setOffices] = useState<OfficeRecord[]>([]);
  const [departments, setDepartments] = useState<DepartmentRecord[]>([]);
  const [routingRules, setRoutingRules] = useState<RequestRoutingRule[]>([]);
  const [followUps, setFollowUps] = useState<FollowUp[]>([]);
  const [followUpStatus, setFollowUpStatus] = useState("pending");
  const [formName, setFormName] = useState("");
  const [formEmail, setFormEmail] = useState("");
  const [formPassword, setFormPassword] = useState("");
  const [formIdentifier, setFormIdentifier] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [showManagedTokenRedemption, setShowManagedTokenRedemption] = useState(false);
  const loginCaptcha = useLoginCaptcha(
    "business",
    !authLoading && !user && !needsBootstrap && !requireSuperAdmin && !showManagedTokenRedemption,
  );
  const [bootstrapToken, setBootstrapToken] = useState("");
  const [leadDetail, setLeadDetail] = useState<Lead | null>(null);
  const [newFollowUp, setNewFollowUp] = useState({ leadType: "shipping", leadId: "", dueAt: "", assignedUserId: "", remarks: "" });
  const [superAdminToken, setSuperAdminToken] = useState("");
  const [profileMenuOpen, setProfileMenuOpen] = useState(false);
  const [securityTokens, setSecurityTokens] = useState<AdminSecurityToken[]>([]);
  const [passwordResets, setPasswordResets] = useState<Array<{
    id: string; targetUserId: string; initiatedByUserId: string; reason: string; result: string; createdAt: string;
  }>>([]);
  const [systemHealth, setSystemHealth] = useState<SystemHealth | null>(null);
  const [maintenanceSettings, setMaintenanceSettings] = useState<MaintenanceSettings | null>(null);
  const [maintenanceHistory, setMaintenanceHistory] = useState<MaintenanceHistoryItem[]>([]);
  const [maintenanceDraft, setMaintenanceDraft] = useState({
    enabled: false,
    message: "",
    durationMinutes: "",
    contactInfo: "",
  });
  const [maintenanceCurrentPassword, setMaintenanceCurrentPassword] = useState("");
  const [websiteErrors, setWebsiteErrors] = useState<WebsiteError[]>([]);
  const [websiteSeoPages, setWebsiteSeoPages] = useState<SeoPage[]>(defaultSeoPages);
  const [errorFilters, setErrorFilters] = useState({ search: "", severity: "", status: "open", from: "", to: "" });
  const [oneTimeApiToken, setOneTimeApiToken] = useState("");
  const [oneTimeApiTokenCopied, setOneTimeApiTokenCopied] = useState(false);
  const oneTimeApiTokenInputRef = useRef<HTMLInputElement>(null);
  const [oneTimeManagedToken, setOneTimeManagedToken] = useState("");
  const [managedTokenCopied, setManagedTokenCopied] = useState(false);
  const oneTimeManagedTokenInputRef = useRef<HTMLInputElement>(null);
  const [managedTokenTargetUserId, setManagedTokenTargetUserId] = useState("");
  const [managedTokenPurpose, setManagedTokenPurpose] = useState<ManagedTokenPurpose>("account_activation");
  const [tokenManagementType, setTokenManagementType] = useState<"managed" | "api_access">("managed");
  const [revokingManagedTokenId, setRevokingManagedTokenId] = useState("");
  const [securityTargetUserId, setSecurityTargetUserId] = useState("");
  const [securityReauthPassword, setSecurityReauthPassword] = useState("");
  const [securityReason, setSecurityReason] = useState("");
  const [apiTokenName, setApiTokenName] = useState("");
  const [apiTokenPermissions, setApiTokenPermissions] = useState<string[]>([]);
  const [apiTokenExpiresAt, setApiTokenExpiresAt] = useState(() => {
    const date = new Date(Date.now() + 90 * 24 * 60 * 60 * 1000);
    date.setMinutes(date.getMinutes() - date.getTimezoneOffset());
    return date.toISOString().slice(0, 16);
  });
  const [revokingTokenId, setRevokingTokenId] = useState("");
  const [rotatingTokenId, setRotatingTokenId] = useState("");
  const profileMenuRef = useRef<HTMLDivElement>(null);
  const refreshingRef = useRef(false);
  const adminSessionActiveRef = useRef(false);
  const careerOffsetRef = useRef(careerOffset);
  const currentViewRef = useRef(view);
  const previousViewRef = useRef(view);
  const managedTokenTarget = useMemo(
    () => users.find((item) => item.id === managedTokenTargetUserId),
    [users, managedTokenTargetUserId],
  );
  const eligibleManagedTokenPurposes = useMemo(
    () => managedTokenTarget ? managedTokenPurposesFor(managedTokenTarget) : [],
    [managedTokenTarget],
  );

  useEffect(() => {
    if (eligibleManagedTokenPurposes.includes(managedTokenPurpose)) return;
    setManagedTokenPurpose(eligibleManagedTokenPurposes[0] ?? "account_activation");
  }, [eligibleManagedTokenPurposes, managedTokenPurpose]);

  useEffect(() => {
    if (!authError) {
      setAuthErrorFading(false);
      return;
    }
    setAuthErrorFading(false);
    const fadeTimer = window.setTimeout(() => setAuthErrorFading(true), 9500);
    const dismissTimer = window.setTimeout(() => setAuthError(""), 10000);
    return () => {
      window.clearTimeout(fadeTimer);
      window.clearTimeout(dismissTimer);
    };
  }, [authError]);

  useEffect(() => {
    if (!error) {
      setErrorFading(false);
      return;
    }
    setErrorFading(false);
    const fadeTimer = window.setTimeout(() => setErrorFading(true), 9500);
    const dismissTimer = window.setTimeout(() => setError(""), 10000);
    return () => {
      window.clearTimeout(fadeTimer);
      window.clearTimeout(dismissTimer);
    };
  }, [error]);

  useEffect(() => {
    if (!notice) {
      setNoticeFading(false);
      return;
    }
    setNoticeFading(false);
    const fadeTimer = window.setTimeout(() => setNoticeFading(true), 9500);
    const dismissTimer = window.setTimeout(() => setNotice(""), 10000);
    return () => {
      window.clearTimeout(fadeTimer);
      window.clearTimeout(dismissTimer);
    };
  }, [notice]);
  const loadSequenceRef = useRef(0);
  const viewLoadSequencesRef = useRef<Partial<Record<PortalView, number>>>({});
  const leadsLoadSequenceRef = useRef(0);
  const websiteErrorsLoadSequenceRef = useRef(0);
  careerOffsetRef.current = careerOffset;
  currentViewRef.current = view;

  const checkAdminBootstrap = useCallback(async () => {
    setAuthCheckFailed(false);
    setAuthError("");
    setAuthLoading(true);
    try {
      const status = await apiRequest<{ needsBootstrap: boolean }>("/api/admin/auth/bootstrap-status");
      setNeedsBootstrap(status.needsBootstrap);
    } catch (statusError) {
      setAuthError(statusError instanceof Error ? statusError.message : "Unable to check administrator setup.");
      setAuthCheckFailed(true);
    } finally {
      setAuthLoading(false);
    }
  }, []);

  const revokeAdminSessionOnExit = useCallback(async (force = false) => {
    if (!force && !adminSessionActiveRef.current) return;
    adminSessionActiveRef.current = false;
    try {
      const response = await fetch("/api/admin/auth/logout", {
        method: "POST",
        credentials: "same-origin",
        cache: "no-store",
        keepalive: true,
      });
      if (!response.ok && response.status !== 401) {
        console.warn(`Admin session sign-out on exit failed (HTTP ${response.status}).`);
      }
    } catch (logoutError: unknown) {
      console.warn("Admin session sign-out on exit could not reach the server.", logoutError);
    }
  }, []);

  const initializeAdminPortal = useCallback(async () => {
    const superAdminLoginHandoff = new URLSearchParams(window.location.search).get("auth") === "super-admin";
    if (superAdminLoginHandoff) window.history.replaceState(null, "", window.location.pathname);
    if (!isDocumentReload() && !superAdminLoginHandoff && !requireSuperAdmin) {
      await revokeAdminSessionOnExit(true);
      await checkAdminBootstrap();
      return;
    }

    setAuthCheckFailed(false);
    setAuthError("");
    setAuthLoading(true);
    try {
      const session = await apiRequest<{ user: AdminUser }>("/api/admin/auth/me");
      if (requireSuperAdmin && !session.user.isSuperAdmin) {
        window.location.replace("/super-admin/login");
        return;
      }
      if (!requireSuperAdmin && session.user.isSuperAdmin) {
        window.location.replace("/super-admin");
        return;
      }
      adminSessionActiveRef.current = true;
      setUser(session.user);
      if (session.user.mustChangePassword) setView("profile");
    } catch (sessionError) {
      if (sessionError instanceof AdminApiRequestError && sessionError.status === 401) {
        if (requireSuperAdmin) {
          window.location.replace("/super-admin/login");
          return;
        }
        await checkAdminBootstrap();
        return;
      }
      if (requireSuperAdmin) {
        window.location.replace("/super-admin/login");
        return;
      }
      setAuthError(sessionError instanceof Error ? sessionError.message : "Unable to restore the administrator session.");
      setAuthCheckFailed(true);
    } finally {
      setAuthLoading(false);
    }
  }, [checkAdminBootstrap, requireSuperAdmin, revokeAdminSessionOnExit]);

  useEffect(() => {
    void initializeAdminPortal();
  }, [initializeAdminPortal]);

  useEffect(() => {
    let pageIsHiding = false;
    const clearClientSession = () => {
      adminSessionActiveRef.current = false;
      setUser(null);
      setFormIdentifier("");
      setFormPassword("");
      setBootstrapToken("");
      setShowPassword(false);
      setDashboard(null);
      setLeads([]);
      setFollowUps([]);
      setUsers([]);
      setAssignees([]);
      setRoles([]);
      setAvailablePermissions([]);
      setNotifications([]);
      setUnreadNotifications(0);
      setLoadedViews({});
      setViewLoadErrors({});
      setAuthLoading(false);
    };
    const handlePageHide = (event: PageTransitionEvent) => {
      pageIsHiding = true;
      if (event.persisted) void revokeAdminSessionOnExit(true);
      clearClientSession();
    };
    const handlePageShow = (event: PageTransitionEvent) => {
      pageIsHiding = false;
      if (event.persisted) {
        clearClientSession();
        void revokeAdminSessionOnExit(true);
        void checkAdminBootstrap();
      }
    };
    window.addEventListener("pagehide", handlePageHide);
    window.addEventListener("pageshow", handlePageShow);
    return () => {
      window.removeEventListener("pagehide", handlePageHide);
      window.removeEventListener("pageshow", handlePageShow);
      if (!pageIsHiding) void revokeAdminSessionOnExit();
    };
  }, [checkAdminBootstrap, revokeAdminSessionOnExit]);

  useEffect(() => subscribeToAdminRequests(setPendingRequests), []);

  useEffect(() => {
    if (!profileMenuOpen) return;
    const closeOnOutsideClick = (event: PointerEvent) => {
      if (!profileMenuRef.current?.contains(event.target as Node)) setProfileMenuOpen(false);
    };
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape") setProfileMenuOpen(false);
    };
    document.addEventListener("pointerdown", closeOnOutsideClick);
    document.addEventListener("keydown", closeOnEscape);
    return () => {
      document.removeEventListener("pointerdown", closeOnOutsideClick);
      document.removeEventListener("keydown", closeOnEscape);
    };
  }, [profileMenuOpen]);

  useEffect(() => {
    let robots = document.querySelector<HTMLMetaElement>('meta[name="robots"]');
    const created = !robots;
    if (!robots) {
      robots = document.createElement("meta");
      robots.name = "robots";
      document.head.appendChild(robots);
    }
    const previousContent = robots.content;
    robots.content = "noindex,nofollow";
    return () => {
      if (created) robots?.remove();
      else if (robots) robots.content = previousContent;
    };
  }, []);

  const loadDashboard = useCallback(async () => {
    const data = await apiRequest<DashboardData>("/api/admin/dashboard");
    setDashboard(data);
  }, []);

  const loadLeads = useCallback(async (limit = 25) => {
    const sequence = ++leadsLoadSequenceRef.current;
    const query = new URLSearchParams({
      type: leadType, q: search, location: locationFilter, frequency: frequencyFilter,
      offset: String(limit === 25 ? leadOffset : 0), limit: String(limit),
    });
    if (departmentFilter) query.set("departmentId", departmentFilter);
    if (officeFilter) query.set("officeId", officeFilter);
    if (assignmentFilter) query.set("unassigned", assignmentFilter);
    if (leadStatus) query.set("status", leadStatus);
    if (priority) query.set("priority", priority);
    if (dateFrom) query.set("dateFrom", dateFrom);
    if (dateTo) query.set("dateTo", dateTo);
    try {
      const data = await apiRequest<{ leads: Lead[]; total: number }>(`/api/admin/leads?${query}`);
      if (sequence !== leadsLoadSequenceRef.current) return;
      setLeads(data.leads);
      setLeadTotal(data.total);
    } catch (loadError) {
      if (sequence === leadsLoadSequenceRef.current) throw loadError;
    }
  }, [leadType, leadStatus, priority, search, departmentFilter, officeFilter, assignmentFilter, locationFilter, frequencyFilter, dateFrom, dateTo, leadOffset]);

  const loadNotifications = useCallback(async () => {
    const data = await apiRequest<{ notifications: AdminNotification[]; unreadCount: number }>("/api/admin/notifications");
    setNotifications(data.notifications);
    setUnreadNotifications(data.unreadCount);
  }, []);

  const loadScoringWeights = useCallback(async () => {
    const data = await apiRequest<{ weights: ScoringWeights }>("/api/admin/settings/scoring");
    setScoringWeights(data.weights);
  }, []);

  const loadUsers = useCallback(async () => {
    if (!user?.isSuperAdmin) return;
    const data = await apiRequest<{ users: AdminUser[] }>("/api/admin/users");
    setUsers(data.users);
  }, [user]);

  const loadAssignees = useCallback(async () => {
    if (!user || !["shipping.assign", "franchise.assign", "followups.assign"].some((permission) => user.isSuperAdmin || user.permissions.includes(permission))) return;
    const data = await apiRequest<{ assignees: Assignee[] }>("/api/admin/assignees");
    setAssignees(data.assignees);
  }, [user]);

  const loadRoles = useCallback(async () => {
    if (!user?.isSuperAdmin) return;
    const data = await apiRequest<{ roles: AdminRoleRecord[]; availablePermissions: string[] }>("/api/admin/roles");
    setRoles(data.roles);
    setAvailablePermissions(data.availablePermissions);
  }, [user]);

  const loadSecurityTokens = useCallback(async () => {
    const data = await apiRequest<{ tokens: typeof securityTokens }>("/api/admin/access-tokens");
    setSecurityTokens(data.tokens);
  }, []);

  const loadPasswordResets = useCallback(async () => {
    const data = await apiRequest<{ resets: typeof passwordResets }>("/api/admin/password-resets");
    setPasswordResets(data.resets);
  }, []);

  const loadSystemHealth = useCallback(async () => {
    const data = await apiRequest<SystemHealth>("/api/admin/system/health");
    setSystemHealth(data);
  }, []);

  const loadMaintenance = useCallback(async () => {
    const data = await apiRequest<{ maintenance: MaintenanceSettings; history: MaintenanceHistoryItem[] }>("/api/admin/system/maintenance");
    setMaintenanceSettings(data.maintenance);
    setMaintenanceHistory(data.history);
    setMaintenanceDraft({
      enabled: data.maintenance.enabled,
      message: data.maintenance.message,
      durationMinutes: data.maintenance.durationMinutes?.toString() ?? "",
      contactInfo: data.maintenance.contactInfo ?? "",
    });
  }, []);

  const loadWebsiteErrors = useCallback(async () => {
    const sequence = ++websiteErrorsLoadSequenceRef.current;
    const query = new URLSearchParams();
    if (errorFilters.search) query.set("search", errorFilters.search);
    if (errorFilters.severity) query.set("severity", errorFilters.severity);
    if (errorFilters.status) query.set("status", errorFilters.status);
    if (errorFilters.from) query.set("from", errorFilters.from);
    if (errorFilters.to) query.set("to", errorFilters.to);
    try {
      const data = await apiRequest<{ errors: WebsiteError[] }>(`/api/admin/system/errors?${query.toString()}`);
      if (sequence === websiteErrorsLoadSequenceRef.current) setWebsiteErrors(data.errors);
    } catch (loadError) {
      if (sequence === websiteErrorsLoadSequenceRef.current) throw loadError;
    }
  }, [errorFilters]);

  const loadWebsiteSeo = useCallback(async () => {
    const data = await apiRequest<{ pages: Record<string, { title: string; description: string }> }>("/api/admin/website/seo");
    setWebsiteSeoPages(defaultSeoPages.map((page) => ({ ...page, ...data.pages[page.path] })));
  }, []);

  const loadOffices = useCallback(async () => {
    const data = await apiRequest<{ offices: OfficeRecord[] }>("/api/admin/offices");
    setOffices(data.offices);
  }, []);

  const loadDepartments = useCallback(async () => {
    const data = await apiRequest<{ departments: DepartmentRecord[] }>("/api/admin/departments");
    setDepartments(data.departments);
  }, []);

  const loadSystemView = useCallback(async () => {
    await Promise.all([
      loadSystemHealth(),
      loadMaintenance(),
      loadWebsiteErrors(),
      loadUsers(),
      loadDepartments(),
      loadOffices(),
    ]);
  }, [loadSystemHealth, loadMaintenance, loadWebsiteErrors, loadUsers, loadDepartments, loadOffices]);

  const loadRoutingRules = useCallback(async () => {
    const data = await apiRequest<{ rules: RequestRoutingRule[] }>("/api/admin/request-routing");
    setRoutingRules(data.rules);
  }, []);

  const loadCareers = useCallback(async (offset = careerOffsetRef.current) => {
    const data = await apiRequest<HRCareersData>(`/api/admin/hr/careers?offset=${offset}`);
    setCareersData(data);
  }, []);

  const updateCareerStatus = useCallback(async (application: HRCareerApplication, status: HRCareerApplication["status"]) => {
    const rejectionReason = status === "rejected"
      ? window.prompt("Enter the reason for rejecting this application:")
      : null;
    if (status === "rejected" && !rejectionReason?.trim()) {
      setError("A rejection reason is required.");
      return;
    }
    try {
      await apiRequest(`/api/admin/hr/careers/applications/${application.id}`, {
        method: "PATCH",
        body: JSON.stringify({
          status,
          ...(status === "rejected" ? { rejectionReason: rejectionReason?.trim() } : {}),
        }),
      });
      setNotice(`Application ${application.referenceNumber} updated.`);
      await loadCareers();
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : "Unable to update the application.");
    }
  }, [loadCareers]);

  const updateCareerAssignee = useCallback(async (application: HRCareerApplication, assignedUserId: string) => {
    try {
      await apiRequest(`/api/admin/hr/careers/applications/${application.id}/assignment`, {
        method: "PATCH",
        body: JSON.stringify({ assignedUserId: assignedUserId || null }),
      });
      setNotice(`Application ${application.referenceNumber} reassigned.`);
      await loadCareers();
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : "Unable to update the application assignment.");
    }
  }, [loadCareers]);

  const loadCareerHistory = useCallback(async (applicationId: string) => {
    try {
      const data = await apiRequest<{ history: HRCareerHistoryItem[]; assignments: HRCareerAssignmentHistoryItem[] }>(
        `/api/admin/hr/careers/applications/${applicationId}/history`,
      );
      setCareerHistory((current) => ({ ...current, [applicationId]: data.history }));
      setCareerAssignmentHistory((current) => ({ ...current, [applicationId]: data.assignments }));
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : "Unable to load application history.");
    }
  }, []);

  const downloadCareerResume = useCallback(async (application: HRCareerApplication) => {
    try {
      const response = await fetchWithTimeout(`/api/admin/hr/careers/applications/${application.id}/resume`, {
        credentials: "same-origin",
      });
      if (!response.ok) {
        const payload: unknown = await response.json().catch(() => null);
        const message = payload && typeof payload === "object" && "message" in payload && typeof payload.message === "string"
          ? payload.message
          : `Unable to download resume (HTTP ${response.status}).`;
        throw new Error(message);
      }
      const blob = await response.blob();
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = `${application.referenceNumber}-resume`;
      link.click();
      URL.revokeObjectURL(url);
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : "Unable to download the resume.");
    }
  }, []);

  const loadFollowUps = useCallback(async () => {
    const data = await apiRequest<{ followUps: FollowUp[] }>(`/api/admin/follow-ups?status=${followUpStatus}&limit=100`);
    setFollowUps(data.followUps);
  }, [followUpStatus]);

  const runLoad = useCallback(async (action: () => Promise<void>, targetView: PortalView | null = currentViewRef.current) => {
    const sequence = ++loadSequenceRef.current;
    if (targetView) {
      viewLoadSequencesRef.current[targetView] = sequence;
      setViewLoadErrors((current) => {
        if (!current[targetView]) return current;
        const next = { ...current };
        delete next[targetView];
        return next;
      });
    } else {
      setError("");
    }
    try {
      await action();
      if (targetView && viewLoadSequencesRef.current[targetView] === sequence) {
        setLoadedViews((current) => ({ ...current, [targetView]: true }));
        setViewNavigationPending((current) => ({ ...current, [targetView]: false }));
      }
    } catch (loadError) {
      const message = loadError instanceof Error ? loadError.message : "Unable to load admin data.";
      if (targetView && viewLoadSequencesRef.current[targetView] === sequence) {
        setViewLoadErrors((current) => ({ ...current, [targetView]: message }));
        setViewNavigationPending((current) => ({ ...current, [targetView]: false }));
      } else if (!targetView) {
        setError(message);
      }
    }
  }, []);

  useLayoutEffect(() => {
    if (previousViewRef.current === view) return;
    previousViewRef.current = view;
    if (!dataDrivenViews.has(view)) return;
    setViewNavigationPending((current) => ({ ...current, [view]: true }));
    setViewLoadErrors((current) => {
      if (!current[view]) return current;
      const next = { ...current };
      delete next[view];
      return next;
    });
  }, [view]);

  useEffect(() => {
    if (user && (user.isSuperAdmin || user.permissions.includes("notifications.view"))) {
      void runLoad(loadNotifications, null);
    }
  }, [user, runLoad, loadNotifications]);

  useEffect(() => {
    if (!user || user.mustChangePassword || view !== "dashboard" ||
      user.isSuperAdmin || user.permissions.includes("dashboard.view")) return;
    setView(user.permissions.includes("requests.assigned.view") ? "my-requests" : "profile");
  }, [user, view]);

  useEffect(() => {
    if (!user || user.isSuperAdmin || !superAdminOnlyViews.has(view)) return;
    setView(user.permissions.includes("dashboard.view")
      ? "dashboard"
      : user.permissions.includes("requests.assigned.view")
        ? "my-requests"
        : "profile");
  }, [user, view]);

  useEffect(() => {
    if (!user) return;
    if (user.mustChangePassword) {
      setView("profile");
      return;
    }
    if (view === "dashboard" && (user.isSuperAdmin || user.permissions.includes("dashboard.view"))) {
      void runLoad(loadDashboard);
    }
    if (view === "my-requests") void runLoad(loadLeads);
    if (view === "leads") void runLoad(async () => {
      await Promise.all([
        loadLeads(),
        user.isSuperAdmin ? loadUsers() : Promise.resolve(),
        user.isSuperAdmin ? loadDepartments() : Promise.resolve(),
        user.isSuperAdmin ? loadOffices() : Promise.resolve(),
        loadAssignees(),
      ]);
    });
    if (view === "follow-ups") void runLoad(async () => {
      await Promise.all([
        loadFollowUps(),
        loadLeads(100),
        user.isSuperAdmin ? loadUsers() : Promise.resolve(),
        loadAssignees(),
      ]);
    });
    if (view === "users") void runLoad(async () => {
      await Promise.all([loadUsers(), loadRoles(), loadDepartments(), loadOffices()]);
    });
    if (view === "departments" && user.isSuperAdmin) void runLoad(async () => {
      await Promise.all([loadDepartments(), loadUsers()]);
    });
    if (view === "routing" && user.isSuperAdmin) void runLoad(async () => {
      await Promise.all([loadRoutingRules(), loadDepartments(), loadUsers(), loadOffices()]);
    });
    if (view === "roles") void runLoad(loadRoles);
    if (view === "password-admin" && user.isSuperAdmin) void runLoad(async () => {
      await Promise.all([loadUsers(), loadPasswordResets()]);
    });
    if (view === "tokens" && user.isSuperAdmin) void runLoad(async () => {
      await Promise.all([loadUsers(), loadRoles(), loadSecurityTokens()]);
    });
    if (view === "system" && user.isSuperAdmin) void runLoad(loadSystemView);
    if (view === "website-seo" && user.isSuperAdmin) void runLoad(loadWebsiteSeo);
    if (view === "offices") void runLoad(loadOffices);
    if (view === "careers") void runLoad(async () => {
      await Promise.all([
        loadCareers(),
        user.isSuperAdmin || user.permissions.includes("applications.assign") ? loadAssignees() : Promise.resolve(),
      ]);
    });
    if (view === "reports") void runLoad(async () => {
      await Promise.all([
        loadDashboard(),
        loadLeads(100),
        user.permissions.includes("lead_scoring.view") || user.isSuperAdmin ? loadScoringWeights() : Promise.resolve(),
      ]);
    });
    if (view === "activity") {
      void runLoad(async () => {
        const data = await apiRequest<{ activity: DashboardData["recentActivity"] }>("/api/admin/activity");
        setDashboard((current) => ({ stats: current?.stats ?? {}, recentLeads: current?.recentLeads ?? [], upcomingFollowUps: current?.upcomingFollowUps ?? [], recentActivity: data.activity }));
      });
    }
    if (view === "notifications") void runLoad(loadNotifications);
  }, [user, view, runLoad, loadDashboard, loadLeads, loadFollowUps, loadUsers, loadAssignees, loadRoles, loadOffices, loadDepartments, loadRoutingRules, loadCareers, loadNotifications, loadScoringWeights, loadPasswordResets, loadSecurityTokens, loadSystemView, loadWebsiteSeo]);

  useEffect(() => {
    const url = new URL(window.location.href);
    if (view === "dashboard") url.searchParams.delete("view");
    else url.searchParams.set("view", view);
    window.history.replaceState(window.history.state, "", `${url.pathname}${url.search}${url.hash}`);
  }, [view]);

  const refreshActiveView = useCallback(async () => {
    if (!user || user.mustChangePassword || document.hidden || refreshingRef.current) return;
    refreshingRef.current = true;
    try {
      await runLoad(async () => {
        if (view === "dashboard") {
          return loadDashboard();
        }
        if (view === "my-requests") return loadLeads();
        if (view === "leads") return Promise.all([
          loadLeads(),
          loadAssignees(),
          user.isSuperAdmin ? loadUsers() : Promise.resolve(),
          user.isSuperAdmin ? loadDepartments() : Promise.resolve(),
          user.isSuperAdmin ? loadOffices() : Promise.resolve(),
        ]).then(() => undefined);
        if (view === "follow-ups") return Promise.all([loadFollowUps(), loadLeads(100), loadAssignees()]).then(() => undefined);
        if (view === "users") return Promise.all([loadUsers(), loadRoles(), loadDepartments(), loadOffices()]).then(() => undefined);
        if (view === "departments" && user.isSuperAdmin) return Promise.all([loadDepartments(), loadUsers()]).then(() => undefined);
        if (view === "routing" && user.isSuperAdmin) return Promise.all([loadRoutingRules(), loadDepartments(), loadUsers(), loadOffices()]).then(() => undefined);
        if (view === "roles") return loadRoles();
        if (view === "password-admin" && user.isSuperAdmin) return Promise.all([loadUsers(), loadPasswordResets()]).then(() => undefined);
        if (view === "tokens" && user.isSuperAdmin) return Promise.all([loadUsers(), loadRoles(), loadSecurityTokens()]).then(() => undefined);
        if (view === "system" && user.isSuperAdmin) return loadSystemView();
        if (view === "offices") return loadOffices();
        if (view === "careers") {
          await Promise.all([
            loadCareers(),
            user.isSuperAdmin || user.permissions.includes("applications.assign") ? loadAssignees() : Promise.resolve(),
          ]);
          return;
        }
        if (view === "website-seo") return loadWebsiteSeo();
        if (view === "reports") {
          await Promise.all([
            loadDashboard(),
            loadLeads(100),
            user.isSuperAdmin || user.permissions.includes("lead_scoring.view") ? loadScoringWeights() : Promise.resolve(),
          ]);
          return;
        }
        if (view === "activity") {
          const data = await apiRequest<{ activity: DashboardData["recentActivity"] }>("/api/admin/activity");
          setDashboard((current) => ({
            stats: current?.stats ?? {},
            recentLeads: current?.recentLeads ?? [],
            upcomingFollowUps: current?.upcomingFollowUps ?? [],
            recentActivity: data.activity,
          }));
          return;
        }
        if (view === "notifications") return loadNotifications();
      });
    } finally {
      refreshingRef.current = false;
    }
  }, [user, view, runLoad, loadDashboard, loadLeads, loadAssignees, loadFollowUps, loadUsers, loadRoles, loadOffices, loadDepartments, loadRoutingRules, loadCareers, loadScoringWeights, loadNotifications, loadPasswordResets, loadSecurityTokens, loadSystemView]);

  useEffect(() => {
    if (view !== "tokens") {
      setOneTimeApiToken("");
      setOneTimeApiTokenCopied(false);
      setOneTimeManagedToken("");
      setManagedTokenCopied(false);
    }
  }, [view]);

  const submitAuthentication = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!needsBootstrap) {
      const identifier = formIdentifier.trim();
      const validEmail = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(identifier);
      if (identifier.length < 2 || identifier.length > 254 || (identifier.includes("@") && !validEmail)) {
        setAuthError("Enter a valid email address or User ID.");
        return;
      }
      if (!loginCaptcha.challengeId || !loginCaptcha.answer.trim()) {
        setAuthError("Complete the CAPTCHA challenge before signing in.");
        return;
      }
    }
    setAuthSubmitting(true);
    setAuthError("");
    try {
      if (needsBootstrap) {
        const result = await apiRequest<{ user: AdminUser }>("/api/admin/auth/bootstrap", {
          method: "POST",
          body: JSON.stringify({ token: bootstrapToken, name: formName, email: formEmail, password: formPassword }),
        });
        setUser(result.user);
        setNeedsBootstrap(false);
        setBootstrapToken("");
      } else {
        const result = await apiRequest<{ user: AdminUser }>("/api/admin/auth/login", {
          method: "POST",
          body: JSON.stringify({
            identifier: formIdentifier.trim(),
            password: formPassword,
            captchaId: loginCaptcha.challengeId,
            captchaAnswer: loginCaptcha.answer.trim(),
          }),
        });
        setUser(result.user);
        setView(result.user.mustChangePassword ? "profile" : "dashboard");
      }
      adminSessionActiveRef.current = true;
      setFormPassword("");
      setShowPassword(false);
    } catch (authFailure) {
      setAuthError(authFailure instanceof Error ? authFailure.message : "Unable to sign in.");
      if (!needsBootstrap) void loginCaptcha.refresh();
    } finally {
      setAuthSubmitting(false);
    }
  };

  const signOut = async () => {
    const isSuperAdminSession = user?.isSuperAdmin === true;
    try {
      await apiRequest("/api/admin/auth/logout", { method: "POST" });
    } catch (signOutError) {
      setError(signOutError instanceof Error ? signOutError.message : "Unable to complete sign out.");
      return;
    }
    adminSessionActiveRef.current = false;
    if (isSuperAdminSession) {
      window.location.replace("/super-admin/login");
      return;
    }
    setUser(null);
    setDashboard(null);
    setLeads([]);
    setFollowUps([]);
    setUsers([]);
    setAssignees([]);
    setRoles([]);
    setAvailablePermissions([]);
    setNotifications([]);
    setUnreadNotifications(0);
    setLoadedViews({});
    setViewLoadErrors({});
    setViewNavigationPending({});
    setSuperAdminToken("");
    setProfileMenuOpen(false);
    setFormIdentifier("");
    setView("dashboard");
  };

  const saveMaintenance = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const durationMinutes = maintenanceDraft.durationMinutes === "" ? null : Number(maintenanceDraft.durationMinutes);
    if (durationMinutes !== null && (!Number.isInteger(durationMinutes) || durationMinutes < 5 || durationMinutes > 10080)) {
      setError("Enter a maintenance duration between 5 minutes and 7 days.");
      return;
    }
    await runLoad(async () => {
      const data = await apiRequest<{ maintenance: MaintenanceSettings; history: MaintenanceHistoryItem[] }>("/api/admin/system/maintenance", {
        method: "PUT",
        body: JSON.stringify({
          enabled: maintenanceDraft.enabled,
          message: maintenanceDraft.message,
          durationMinutes,
          contactInfo: maintenanceDraft.contactInfo || null,
          currentPassword: maintenanceCurrentPassword,
        }),
      });
      setMaintenanceSettings(data.maintenance);
      setMaintenanceHistory(data.history);
      setMaintenanceCurrentPassword("");
      setNotice(data.maintenance.enabled ? "Website maintenance mode enabled." : "Website maintenance mode disabled.");
      await Promise.all([loadSystemHealth(), loadWebsiteErrors()]);
    });
  };

  const resolveWebsiteErrorEntry = async (id: string, resolution: string) => {
    await runLoad(async () => {
      await apiRequest(`/api/admin/system/errors/${id}/resolve`, {
        method: "POST",
        body: JSON.stringify({ resolution }),
      });
      await Promise.all([loadWebsiteErrors(), loadSystemHealth()]);
      setNotice("Website error marked resolved.");
    });
  };

  const saveWebsiteSeo = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    await runLoad(async () => {
      const pages = Object.fromEntries(websiteSeoPages.map(({ path, title, description }) => [
        path,
        { title, description },
      ]));
      const data = await apiRequest<{ pages: Record<string, { title: string; description: string }> }>("/api/admin/website/seo", {
        method: "PUT",
        body: JSON.stringify({ pages }),
      });
      setWebsiteSeoPages(defaultSeoPages.map((page) => ({ ...page, ...data.pages[page.path] })));
      setNotice("Website page metadata saved.");
    });
  };

  const updateWebsiteSeo = (path: string, field: "title" | "description", value: string) => {
    setWebsiteSeoPages((pages) => pages.map((page) => page.path === path ? { ...page, [field]: value } : page));
  };

  const saveAdminProfile = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    try {
      const result = await apiRequest<{ user: AdminUser }>("/api/admin/auth/profile", {
        method: "PATCH",
        body: JSON.stringify({
          name: form.get("name"),
          employeeId: form.get("employeeId") || null,
          department: form.get("department") || null,
          designation: form.get("designation") || null,
          mobile: form.get("mobile") || null,
        }),
      });
      setUser(result.user);
      setNotice("Profile updated.");
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : "Unable to update your profile.");
    }
  };

  const changeAdminPassword = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const newPassword = String(form.get("newPassword") ?? "");
    if (newPassword !== String(form.get("confirmPassword") ?? "")) {
      setError("New passwords do not match.");
      return;
    }
    try {
      await apiRequest("/api/admin/auth/password", {
        method: "POST",
        body: JSON.stringify({ currentPassword: form.get("currentPassword"), newPassword }),
      });
      setUser((current) => current ? { ...current, mustChangePassword: false } : current);
      setNotice("Password updated. Other sessions and API tokens have been revoked.");
      setView("dashboard");
    } catch (changeError) {
      setError(changeError instanceof Error ? changeError.message : "Unable to change your password.");
    }
  };

  const submitPasswordReset = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = event.currentTarget;
    const formData = new FormData(form);
    const newPassword = String(formData.get("newPassword") ?? "");
    const confirmPassword = String(formData.get("confirmPassword") ?? "");
    if (newPassword !== confirmPassword) {
      setError("New passwords do not match.");
      return;
    }
    try {
      await apiRequest<{ ok: boolean }>("/api/admin/password-resets", {
        method: "POST",
        body: JSON.stringify({
          targetUserId: securityTargetUserId,
          newPassword,
          confirmPassword,
          reason: securityReason,
        }),
      });
      form.reset();
      setSecurityReauthPassword("");
      setSecurityReason("");
      setNotice("Password reset. Share the new password securely with the account holder.");
      await Promise.all([loadUsers(), loadPasswordResets()]);
    } catch (resetError) {
      setError(resetError instanceof Error ? resetError.message : "Unable to reset the account password.");
    }
  };

  const createApiToken = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    try {
      const result = await apiRequest<{ token: string }>("/api/admin/access-tokens", {
        method: "POST",
        body: JSON.stringify({
          userId: securityTargetUserId,
          currentPassword: securityReauthPassword,
          name: apiTokenName,
          permissions: apiTokenPermissions,
          expiresAt: new Date(apiTokenExpiresAt).toISOString(),
        }),
      });
      setOneTimeManagedToken("");
      setManagedTokenCopied(false);
      setOneTimeApiToken(result.token);
      setOneTimeApiTokenCopied(false);
      setSecurityReauthPassword("");
      setApiTokenName("");
      setNotice("API token created. Copy it now; it will not be shown again.");
      await loadSecurityTokens();
    } catch (tokenError) {
      setError(tokenError instanceof Error ? tokenError.message : "Unable to create the API token.");
    }
  };

  const createManagedToken = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    try {
      const result = await apiRequest<{ token: string }>("/api/admin/managed-tokens", {
        method: "POST",
        body: JSON.stringify({
          targetUserId: managedTokenTargetUserId,
          purpose: managedTokenPurpose,
          currentPassword: securityReauthPassword,
        }),
      });
      setOneTimeApiToken("");
      setOneTimeApiTokenCopied(false);
      setOneTimeManagedToken(result.token);
      setManagedTokenCopied(false);
      setManagedTokenTargetUserId("");
      setSecurityReauthPassword("");
      setNotice("Managed token created. Copy it now; it cannot be viewed again.");
      await loadSecurityTokens();
    } catch (tokenError) {
      setError(tokenError instanceof Error ? tokenError.message : "Unable to create the account token.");
    }
  };

  const copyManagedToken = async () => {
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(oneTimeManagedToken);
        setManagedTokenCopied(true);
        setNotice("Managed token copied to clipboard.");
        return;
      }
    } catch {
      // Fall back to the selected token field when Clipboard API access is denied.
    }
    oneTimeManagedTokenInputRef.current?.focus();
    oneTimeManagedTokenInputRef.current?.select();
    if (typeof document.execCommand === "function" && document.execCommand("copy")) {
      setManagedTokenCopied(true);
      setNotice("Managed token copied to clipboard.");
      return;
    }
    setError("Automatic copy is unavailable. The token is selected; press Ctrl+C (or Command+C) to copy it.");
  };

  const revokeManagedToken = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    try {
      await apiRequest(`/api/admin/managed-tokens/${revokingManagedTokenId}`, {
        method: "DELETE",
        body: JSON.stringify({ currentPassword: form.get("currentPassword") }),
      });
      setRevokingManagedTokenId("");
      setNotice("Managed token revoked.");
      await loadSecurityTokens();
    } catch (revokeError) {
      setError(revokeError instanceof Error ? revokeError.message : "Unable to revoke the managed token.");
    }
  };

  const copyOneTimeApiToken = async () => {
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(oneTimeApiToken);
        setOneTimeApiTokenCopied(true);
        setNotice("API token copied to clipboard.");
        return;
      }
    } catch {
      // Fall back to the selected token field when Clipboard API access is denied.
    }

    const tokenInput = oneTimeApiTokenInputRef.current;
    tokenInput?.focus();
    tokenInput?.select();
    try {
      if (typeof document.execCommand === "function" && document.execCommand("copy")) {
        setOneTimeApiTokenCopied(true);
        setNotice("API token copied to clipboard.");
        return;
      }
    } catch {
      // Keep the token selected so it can still be copied manually.
    }
    setError("Automatic copy is unavailable. The token is selected; press Ctrl+C (or Command+C) to copy it.");
  };

  const restoreManagedTokenSession = async () => {
    const session = await apiRequest<{ user: AdminUser }>("/api/admin/auth/me");
    if (!session.user || (requireSuperAdmin && !session.user.isSuperAdmin)) {
      throw new Error("The token was redeemed, but this account cannot sign in to this portal.");
    }
    setUser(session.user);
    setView(session.user.mustChangePassword ? "profile" : "dashboard");
    setNeedsBootstrap(false);
    adminSessionActiveRef.current = true;
  };

  const revokeApiToken = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    try {
      await apiRequest(`/api/admin/access-tokens/${revokingTokenId}`, {
        method: "DELETE",
        body: JSON.stringify({ currentPassword: form.get("currentPassword") }),
      });
      setRevokingTokenId("");
      setNotice("API token revoked.");
      await loadSecurityTokens();
    } catch (revokeError) {
      setError(revokeError instanceof Error ? revokeError.message : "Unable to revoke the API token.");
    }
  };

  const rotateApiToken = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    try {
      const result = await apiRequest<{ token: string }>(`/api/admin/access-tokens/${rotatingTokenId}/rotate`, {
        method: "POST",
        body: JSON.stringify({ currentPassword: form.get("currentPassword") }),
      });
      setRotatingTokenId("");
      setOneTimeApiToken(result.token);
      setOneTimeApiTokenCopied(false);
      setNotice("API token rotated. The old token is revoked; copy the new token now.");
      await loadSecurityTokens();
    } catch (rotateError) {
      setError(rotateError instanceof Error ? rotateError.message : "Unable to rotate the API token.");
    }
  };

  const updateLead = async (lead: Lead, changes: Record<string, unknown>) => {
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await apiRequest(`/api/admin/leads/${lead.type}/${lead.id}`, {
        method: "PATCH",
        body: JSON.stringify(changes),
      });
      await Promise.all([loadLeads(), loadDashboard()]);
      setNotice("Lead updated.");
    } catch (updateError) {
      setError(updateError instanceof Error ? updateError.message : "Unable to update lead.");
    } finally {
      setBusy(false);
    }
  };

  const createFollowUp = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setError("");
    setNotice("");
    try {
      await apiRequest("/api/admin/follow-ups", {
        method: "POST",
        body: JSON.stringify({
          ...newFollowUp,
          assignedUserId: newFollowUp.assignedUserId || null,
          dueAt: new Date(newFollowUp.dueAt).toISOString(),
        }),
      });
      setNewFollowUp({ leadType: "shipping", leadId: "", dueAt: "", assignedUserId: "", remarks: "" });
      await Promise.all([loadFollowUps(), loadDashboard()]);
      setNotice("Follow-up scheduled.");
    } catch (createError) {
      setError(createError instanceof Error ? createError.message : "Unable to schedule follow-up.");
    }
  };

  const completeFollowUp = async (item: FollowUp) => {
    try {
      await apiRequest(`/api/admin/follow-ups/${item.id}/complete`, { method: "PATCH" });
      await loadFollowUps();
    } catch (completeError) {
      setError(completeError instanceof Error ? completeError.message : "Unable to complete follow-up.");
    }
  };

  const createDepartment = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = event.currentTarget;
    const data = new FormData(form);
    try {
      await apiRequest("/api/admin/departments", {
        method: "POST",
        body: JSON.stringify({ name: data.get("name"), description: data.get("description") || null }),
      });
      form.reset();
      await loadDepartments();
      setNotice("Department created.");
    } catch (createError) {
      setError(createError instanceof Error ? createError.message : "Unable to create department.");
    }
  };

  const updateDepartment = async (department: DepartmentRecord, changes: Record<string, unknown>) => {
    try {
      await apiRequest(`/api/admin/departments/${department.id}`, {
        method: "PATCH",
        body: JSON.stringify(changes),
      });
      await loadDepartments();
      setNotice("Department updated.");
      return true;
    } catch (updateError) {
      setError(updateError instanceof Error ? updateError.message : "Unable to update department.");
      return false;
    }
  };

  const deleteDepartment = async (department: DepartmentRecord) => {
    if (!window.confirm(`Delete ${department.name}? Reassign any users, requests, and routing rules first.`)) return;
    try {
      await apiRequest(`/api/admin/departments/${department.id}`, { method: "DELETE" });
      await loadDepartments();
      setNotice("Department deleted.");
    } catch (deleteError) {
      setError(deleteError instanceof Error ? deleteError.message : "Unable to delete department.");
    }
  };

  const saveRoutingRule = async (requestType: RequestRoutingRule["requestType"], rule: RequestRoutingRule) => {
    try {
      await apiRequest(`/api/admin/request-routing/${requestType}`, {
        method: "PUT",
        body: JSON.stringify({
          departmentId: rule.departmentId,
          officeId: rule.officeId,
          assignmentMode: rule.assignmentMode,
          assignmentStrategy: rule.assignmentStrategy,
          eligibleUserIds: rule.eligibleUserIds,
          designatedUserId: rule.designatedUserId,
          active: rule.active,
        }),
      });
      await loadRoutingRules();
      setNotice("Request routing saved.");
      return true;
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : "Unable to save request routing.");
      return false;
    }
  };

  const createUser = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = event.currentTarget;
    const data = new FormData(form);
    try {
      await apiRequest("/api/admin/users", {
        method: "POST",
        body: JSON.stringify({
          name: data.get("name"),
          email: data.get("email"),
          password: data.get("password"),
          role: data.get("role"),
          adminRoleKey: data.get("adminRoleKey"),
          employeeId: data.get("employeeId") || null,
          departmentId: data.get("departmentId") || null,
          officeId: data.get("officeId") || null,
          designation: data.get("designation") || null,
          mobile: data.get("mobile") || null,
        }),
      });
      form.reset();
      await loadUsers();
      setNotice("Account created. Employee IDs are generated automatically for Employee accounts.");
    } catch (createError) {
      setError(createError instanceof Error ? createError.message : "Unable to create user.");
    }
  };

  const createRole = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = event.currentTarget;
    const data = new FormData(form);
    try {
      await apiRequest("/api/admin/roles", {
        method: "POST",
        body: JSON.stringify({
          key: data.get("key"),
          name: data.get("name"),
          permissions: data.getAll("permissions"),
        }),
      });
      form.reset();
      await loadRoles();
      setNotice("Role created.");
    } catch (createError) {
      setError(createError instanceof Error ? createError.message : "Unable to create role.");
    }
  };

  const updateRole = async (role: AdminRoleRecord, changes: Record<string, unknown>) => {
    try {
      await apiRequest(`/api/admin/roles/${role.key}`, { method: "PATCH", body: JSON.stringify(changes) });
      await loadRoles();
      setNotice("Role permissions updated.");
    } catch (updateError) {
      setError(updateError instanceof Error ? updateError.message : "Unable to update role.");
    }
  };

  const deleteRole = async (role: AdminRoleRecord) => {
    if (!window.confirm(`Delete the "${role.name}" role?`)) return;
    try {
      await apiRequest(`/api/admin/roles/${role.key}`, { method: "DELETE" });
      await loadRoles();
      setNotice("Role deleted.");
    } catch (deleteError) {
      setError(deleteError instanceof Error ? deleteError.message : "Unable to delete role.");
    }
  };

  const claimSuperAdmin = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    try {
      const result = await apiRequest<{ user: AdminUser }>("/api/admin/auth/claim-super-admin", {
        method: "POST",
        body: JSON.stringify({ token: superAdminToken }),
      });
      setUser(result.user);
      setSuperAdminToken("");
      setView("dashboard");
      setNotice("Super Admin access activated.");
    } catch (claimError) {
      setError(claimError instanceof Error ? claimError.message : "Unable to claim Super Admin access.");
    }
  };

  const importExistingOffices = async () => {
    setError("");
    try {
      const result = await apiRequest<{ imported: number }>("/api/admin/offices/import", {
        method: "POST",
        body: JSON.stringify(officesData),
      });
      await loadOffices();
      setNotice(`${result.imported} existing branch records imported.`);
    } catch (importError) {
      setError(importError instanceof Error ? importError.message : "Unable to import branch records.");
    }
  };

  const createOffice = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const formData = new FormData(event.currentTarget);
    const payload = Object.fromEntries(formData.entries());
    payload.published = String(formData.get("published") === "on");
    try {
      await apiRequest("/api/admin/offices", { method: "POST", body: JSON.stringify(payload) });
      event.currentTarget.reset();
      await loadOffices();
      setNotice("Office record created.");
    } catch (createError) {
      setError(createError instanceof Error ? createError.message : "Unable to create office.");
    }
  };

  const updateOffice = async (office: OfficeRecord, changes: Record<string, unknown>) => {
    try {
      await apiRequest(`/api/admin/offices/${office.id}`, { method: "PATCH", body: JSON.stringify(changes) });
      await loadOffices();
      setNotice("Office record updated.");
    } catch (updateError) {
      setError(updateError instanceof Error ? updateError.message : "Unable to update office.");
    }
  };

  const deleteOffice = async (office: OfficeRecord) => {
    if (!window.confirm(`Delete "${office.name}"?`)) return;
    try {
      await apiRequest(`/api/admin/offices/${office.id}`, { method: "DELETE" });
      await loadOffices();
      setNotice("Office record deleted.");
    } catch (deleteError) {
      setError(deleteError instanceof Error ? deleteError.message : "Unable to delete office.");
    }
  };

  const exportLeads = async () => {
    setError("");
    try {
      const filters = new URLSearchParams({
        type: leadType, q: search, location: locationFilter, frequency: frequencyFilter,
        offset: "0", limit: "100",
      });
      if (leadStatus) filters.set("status", leadStatus);
      if (priority) filters.set("priority", priority);
      if (dateFrom) filters.set("dateFrom", dateFrom);
      if (dateTo) filters.set("dateTo", dateTo);
      const exportRows: Lead[] = [];
      let offset = 0;
      let total = 0;
      do {
        filters.set("offset", String(offset));
        const page = await apiRequest<{ leads: Lead[]; total: number; hasMore: boolean }>(`/api/admin/leads?${filters}`);
        exportRows.push(...page.leads);
        total = page.total;
        offset += page.leads.length;
        if (!page.hasMore) break;
      } while (offset < total);
    const rows = [
      ["Type", "Name", "Company", "Email", "Phone", "Status", "Score", "Priority", "Submitted"],
      ...exportRows.map((lead) => [leadTypeLabel(lead.type), lead.name, lead.company ?? "", lead.email, lead.phone, lead.status, String(lead.score), lead.priority, lead.submittedAt]),
    ];
    const csv = rows.map((row) => row.map((field) => `"${field.replaceAll('"', '""')}"`).join(",")).join("\r\n");
    const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = "agi-leads.csv";
    anchor.click();
    URL.revokeObjectURL(url);
    } catch (exportError) {
      setError(exportError instanceof Error ? exportError.message : "Unable to export leads.");
    }
  };

  const markNotificationRead = async (item: AdminNotification) => {
    if (item.readAt) return;
    try {
      await apiRequest(`/api/admin/notifications/${item.id}/read`, { method: "PATCH" });
      await loadNotifications();
    } catch (notificationError) {
      setError(notificationError instanceof Error ? notificationError.message : "Unable to update notification.");
    }
  };

  const saveScoringWeights = async () => {
    if (!scoringWeights) return;
    setError("");
    try {
      await apiRequest("/api/admin/settings/scoring", {
        method: "PUT",
        body: JSON.stringify({ weights: scoringWeights }),
      });
      setNotice("Lead scoring criteria saved.");
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : "Unable to save scoring criteria.");
    }
  };

  const statusOptions = useMemo(() => leadType === "franchise" ? franchiseStatuses : shippingStatuses, [leadType]);
  const can = (permission: string) =>
    Boolean(user?.isSuperAdmin || user?.permissions.includes("*") || user?.permissions.includes(permission));
  const activeNavigationId = view === "leads"
    ? "all-leads"
    : navigation.find((item) => item.view === view)?.id ?? view;
  const viewHasLoaded = loadedViews[view] === true;
  const initialViewLoading = dataDrivenViews.has(view) && !viewLoadErrors[view] && (!viewHasLoaded || viewNavigationPending[view] === true);
  const initialViewFailed = dataDrivenViews.has(view) && !viewHasLoaded && Boolean(viewLoadErrors[view]);

  if (authLoading) return <AdminPageLoader />;
  if (!user) {
    return (
      <main className="admin-login-page">
        <AdminPortalHeaderBar
          backHref="/login"
          backLabel="Back to user types"
          pageName="Business Portal"
          pageType="business"
        />
        <div className="admin-login-content">
          {authError && <AdminToastStack>
            <div className={`admin-error${authErrorFading ? " is-fading" : ""}`} role="alert">
              <CircleAlert size={16} aria-hidden="true" />
              <span>{authError}</span>
              <button type="button" onClick={() => setAuthError("")} aria-label="Dismiss error"><X size={16} /></button>
            </div>
          </AdminToastStack>}
          {showManagedTokenRedemption && !requireSuperAdmin && !needsBootstrap ? (
            <section className="admin-login-card admin-portal-login-card">
              <img
                className="admin-login-logo"
                src={`${import.meta.env.BASE_URL}images/AGI%20PNG%20Black.png`}
                alt="Atlant Global India"
              />
              <span className="admin-portal-login-role">Business Portal</span>
              <ManagedTokenRedemption
                portalKind="business"
                onBack={() => setShowManagedTokenRedemption(false)}
                onSessionCreated={restoreManagedTokenSession}
              />
            </section>
          ) : <form className="admin-login-card admin-portal-login-card" onSubmit={submitAuthentication}>
            <img
              className="admin-login-logo"
              src={`${import.meta.env.BASE_URL}images/AGI%20PNG%20Black.png`}
              alt="Atlant Global India"
            />
            <span className="admin-portal-login-role">Business Portal</span>
            <h1>{needsBootstrap ? "Set up administrator" : "Sign in"}</h1>
            <p>{needsBootstrap ? "Create the first administrator account to enable secure staff access." : "Sign in with your work email or User ID."}</p>
            {authCheckFailed && <button className="admin-text-button" type="button" onClick={() => void checkAdminBootstrap()}>Retry connection</button>}
            {needsBootstrap && <>
              <label>Bootstrap token<input type="password" value={bootstrapToken} onChange={(event) => setBootstrapToken(event.target.value)} required autoComplete="off" /></label>
              <label>Administrator name<input value={formName} onChange={(event) => setFormName(event.target.value)} required minLength={2} maxLength={120} /></label>
              <label>Email address<input type="email" value={formEmail} onChange={(event) => setFormEmail(event.target.value)} required autoComplete="username" /></label>
            </>}
            {!needsBootstrap && <>
              <label htmlFor="admin-login-identifier">User ID or email
                <input id="admin-login-identifier" value={formIdentifier} onChange={(event) => { setFormIdentifier(event.target.value); setAuthError(""); }} required maxLength={254} autoComplete="username" autoFocus />
              </label>
              <label htmlFor="admin-login-password">Password
                <span className="admin-password-field">
                  <input id="admin-login-password" type={showPassword ? "text" : "password"} value={formPassword} onChange={(event) => { setFormPassword(event.target.value); setAuthError(""); }} required autoComplete="current-password" />
                  <button type="button" className="admin-password-toggle" onClick={() => setShowPassword((visible) => !visible)} aria-label={showPassword ? "Hide password" : "Show password"} aria-pressed={showPassword}>{showPassword ? <EyeOff size={17} /> : <Eye size={17} />}</button>
                </span>
              </label>
              <section className="admin-login-captcha" aria-label="CAPTCHA verification">
                <div className="admin-login-captcha-prompt" aria-live="polite">
                  {loginCaptcha.loading ? "Loading CAPTCHA challenge…" : loginCaptcha.prompt || "CAPTCHA challenge unavailable."}
                </div>
                <label htmlFor="admin-login-captcha-answer">CAPTCHA answer</label>
                <div className="admin-login-captcha-controls">
                  <input
                    id="admin-login-captcha-answer"
                    type="text"
                    inputMode="numeric"
                    autoComplete="off"
                    pattern="[0-9]{1,2}"
                    maxLength={2}
                    value={loginCaptcha.answer}
                    onChange={(event) => { loginCaptcha.setAnswer(event.target.value); setAuthError(""); }}
                    required
                    disabled={loginCaptcha.loading || !loginCaptcha.challengeId}
                  />
                  <button
                    type="button"
                    className="admin-login-captcha-refresh"
                    onClick={() => { setAuthError(""); void loginCaptcha.refresh(); }}
                    disabled={loginCaptcha.loading}
                    aria-label="Get a new CAPTCHA challenge"
                  >
                    <RefreshCw size={16} aria-hidden="true" />
                    Refresh
                  </button>
                </div>
                {loginCaptcha.loadError && <p className="admin-login-captcha-error" role="alert">{loginCaptcha.loadError}</p>}
              </section>
            </>}
            {needsBootstrap && <label>Password<span className="admin-password-field"><input type={showPassword ? "text" : "password"} value={formPassword} onChange={(event) => setFormPassword(event.target.value)} required minLength={12} autoComplete="new-password" /><button type="button" className="admin-password-toggle" onClick={() => setShowPassword((visible) => !visible)} aria-label={showPassword ? "Hide password" : "Show password"} aria-pressed={showPassword}>{showPassword ? <EyeOff size={17} /> : <Eye size={17} />}</button></span></label>}
            <button
              type="submit"
              className="admin-primary-button"
              disabled={authSubmitting || (!needsBootstrap && (
                !formIdentifier.trim() ||
                !formPassword ||
                !loginCaptcha.challengeId ||
                !loginCaptcha.answer.trim() ||
                loginCaptcha.loading
              ))}
            >
              {authSubmitting ? "Please wait…" : needsBootstrap ? "Create administrator" : "Login"}
            </button>
            {!requireSuperAdmin && !needsBootstrap && <button
              className="admin-text-button"
              type="button"
              onClick={() => { setShowManagedTokenRedemption(true); setAuthError(""); }}
            >Use a one-time token</button>}
          </form>}
        </div>
      </main>
    );
  }

  return (
    <div className={`admin-portal${user.isSuperAdmin ? " is-super-admin" : ""}${sidebar.isCollapsed && !sidebar.isMobile ? " is-sidebar-collapsed" : ""}${sidebar.isMobileOpen ? " is-mobile-nav-open" : ""}`}>
      <aside className={`admin-sidebar${sidebar.isMobileOpen ? " is-open" : ""}`}>
        <div className="admin-sidebar-brand">
          <span className="admin-sidebar-brand-copy">
            <img className="admin-sidebar-logo" src={`${import.meta.env.BASE_URL}images/AGI%20PNG%20Black.png`} alt="Atlant Global India" />
            <img
              className="admin-sidebar-collapsed-logo"
              src={`${import.meta.env.BASE_URL}images/Nav_Bar_Log_agi.svg`}
              alt=""
              aria-hidden="true"
            />
            <small>{user.isSuperAdmin ? "Super Admin portal" : "Business portal"}</small>
          </span>
          <button
            className="admin-sidebar-toggle"
            type="button"
            onClick={sidebar.toggleCollapsed}
            aria-label={sidebar.isCollapsed ? "Show menu" : "Hide menu"}
            aria-expanded={!sidebar.isCollapsed}
            aria-controls="admin-sidebar-nav"
            title={sidebar.isCollapsed ? "Show menu" : "Hide menu"}
          ><ChevronLeft size={16} aria-hidden="true" /></button>
          <button className="admin-mobile-close" type="button" onClick={() => sidebar.closeOverlay()} aria-label="Close navigation"><X size={18} /></button>
        </div>
        <nav id="admin-sidebar-nav" aria-label="Admin navigation">
          {navigationGroups.map((group) => {
            const items = group.items.filter((item) => {
              if (user.mustChangePassword) return false;
              if ((item.view === "users" || item.view === "roles" || item.view === "system" || item.view === "website-seo" || item.view === "departments" || item.view === "routing") && !user.isSuperAdmin) return false;
              if (item.view === "dashboard" && !can("dashboard.view")) return false;
              if (item.view === "my-requests" && !can("requests.assigned.view")) return false;
              if (item.leadType === "shipping" && !can("shipping.view")) return false;
              if (item.leadType === "franchise" && !can("franchise.view")) return false;
              if (item.leadType === "all" && item.view !== "my-requests" && !can("shipping.view") && !can("franchise.view")) return false;
              if (item.view === "follow-ups" && !can("followups.view")) return false;
              if (item.view === "careers" &&
                !((can("careers.view") && can("applications.view")) || can("applications.assigned.view"))) return false;
              if (item.view === "offices" && !can("offices.view")) return false;
              if (item.view === "reports" && !can("reports.view") && !can("reports.assigned.view")) return false;
              if (item.view === "activity" && !can("audit.view")) return false;
              if (item.view === "notifications" && !can("notifications.view")) return false;
              return true;
            });
            if (!items.length) return null;
            return <div className="admin-nav-group" key={group.label}>
              <span className="admin-nav-group-label" aria-hidden={sidebar.isCollapsed && !sidebar.isMobile || undefined}>{group.label}</span>
              {items.map(({ id, view: targetView, label, icon: Icon, leadType: targetLeadType }) => <button
                key={id}
                type="button"
                className={`admin-nav-link${activeNavigationId === id ? " is-active" : ""}`}
                aria-label={label}
                aria-describedby={sidebar.tooltip?.label === label ? "admin-sidebar-tooltip" : undefined}
                onMouseEnter={(event) => sidebar.showTooltip(label, event.currentTarget)}
                onMouseLeave={sidebar.hideTooltip}
                onFocus={(event) => sidebar.showTooltip(label, event.currentTarget)}
                onBlur={sidebar.hideTooltip}
                onClick={() => {
                  if (targetLeadType) {
                    setLeadType(targetLeadType);
                    setLeadOffset(0);
                  }
                  setView(targetView);
                  sidebar.closeOverlay();
                }}
              >
                <Icon size={17} aria-hidden="true" /><span className="admin-nav-link-label">{label}</span>
                {id === "notifications" && unreadNotifications > 0 && <span className="admin-notification-count">{unreadNotifications}</span>}
              </button>)}
            </div>;
          })}
        </nav>
        <div className="admin-sidebar-user"><span className="admin-avatar">{user.name.slice(0, 1).toUpperCase()}</span><span><strong>{user.name}</strong></span></div>
      </aside>
      {sidebar.tooltip && <div className="admin-sidebar-tooltip" id="admin-sidebar-tooltip" role="tooltip" style={{ top: sidebar.tooltip.top }}>{sidebar.tooltip.label}</div>}
      {(sidebar.isMobileOpen || (sidebar.isTablet && !sidebar.isCollapsed)) && <button
        className="admin-mobile-scrim"
        type="button"
        onClick={sidebar.closeOverlay}
        aria-label="Close navigation"
      />}
      <main className="admin-main">
        <header className="admin-topbar">
          <button className="admin-mobile-menu" type="button" onClick={sidebar.toggleMobileOpen} aria-label="Open navigation"><Menu size={20} /></button>
          <div>
            <span className="admin-eyebrow">{user.isSuperAdmin ? "Super Admin" : "Business administration"}</span>
            <h1>{({
              profile: "My profile",
              "password-admin": "Password Administration",
              tokens: "Token Management",
              system: "System Controls",
            } as Partial<Record<PortalView, string>>)[view] ?? navigation.find((item) => item.id === activeNavigationId)?.label ?? "Admin portal"}</h1>
          </div>
          <div className="admin-topbar-actions">
            <a className="admin-type-back-link" href="/login" aria-label="Back to user type selection" title="Back to user type selection"><ArrowLeft size={15} aria-hidden="true" />Back</a>
            {can("notifications.view") && !user.mustChangePassword && <button className="admin-icon-button" type="button" onClick={() => setView("notifications")} aria-label={`Notifications${unreadNotifications ? `, ${unreadNotifications} unread` : ""}`}><Bell size={17} />{unreadNotifications > 0 && <span className="admin-notification-dot" />}</button>}
            {!user.mustChangePassword && <button className="admin-icon-button" type="button" onClick={() => void refreshActiveView()} aria-label="Refresh current view" title="Refresh current view"><RefreshCw size={17} /></button>}
            <div className="admin-profile-menu" ref={profileMenuRef}>
              <button className="admin-profile-trigger" type="button" onClick={() => setProfileMenuOpen((open) => !open)} aria-haspopup="menu" aria-expanded={profileMenuOpen}>
                <span className="admin-avatar"><UserRound size={16} /></span><span>{user.name}</span><ChevronDown size={15} />
              </button>
              {profileMenuOpen && <div className="admin-profile-dropdown" role="menu">
                <button type="button" role="menuitem" onClick={() => { setView("profile"); setProfileMenuOpen(false); }}><UserRound size={15} /> Profile & password</button>
                {user.isSuperAdmin && !user.mustChangePassword && <>
                  <button type="button" role="menuitem" onClick={() => { setView("password-admin"); setProfileMenuOpen(false); }}><KeyRound size={15} /> Password Administration</button>
                  <button type="button" role="menuitem" onClick={() => { setView("tokens"); setProfileMenuOpen(false); }}><KeyRound size={15} /> Token Management</button>
                </>}
                {!user.mustChangePassword && !user.isSuperAdmin && user.role === "admin" && <button type="button" role="menuitem" onClick={() => { setView("claim"); setProfileMenuOpen(false); }}><Shield size={15} /> Claim Super Admin</button>}
                <button type="button" role="menuitem" onClick={() => void signOut()}><LogOut size={15} /> Sign out</button>
              </div>}
            </div>
          </div>
        </header>
        {(error || notice || viewLoadErrors[view]) && <AdminToastStack>
          {error && <div key={error} className={`admin-error${errorFading ? " is-fading" : ""}`} role="alert"><CircleAlert size={16} aria-hidden="true" /><span>{error}</span><button type="button" onClick={() => setError("")} aria-label="Dismiss error"><X size={16} /></button></div>}
          {notice && <div key={notice} className={`admin-notice${noticeFading ? " is-fading" : ""}`} role="status"><Check size={16} aria-hidden="true" /><span>{notice}</span><button type="button" onClick={() => setNotice("")} aria-label="Dismiss notice"><X size={16} /></button></div>}
          {viewLoadErrors[view] && <AdminLoadError message={viewLoadErrors[view] ?? "Unable to load admin data."} onRetry={() => void refreshActiveView()} />}
        </AdminToastStack>}
        <section className="admin-content" aria-busy={pendingRequests > 0}>
          {(busy || pendingRequests > 0) && <div className="admin-loading-line" role="status" aria-live="polite"><LoaderCircle className="admin-api-spinner" size={14} />Loading…</div>}
          <div className="admin-view-transition" key={view}>
          {initialViewLoading ? <AdminViewSkeleton view={view} /> : !initialViewFailed && <>
          {view === "dashboard" && <DashboardView data={dashboard} onSelectLead={(lead) => { setLeadDetail(lead); setView("leads"); }} onViewActivity={() => setView("activity")} />}
          {(view === "leads" || view === "my-requests") && <LeadsView
            leads={leads} total={leadTotal} offset={leadOffset} type={leadType} status={leadStatus} priority={priority} search={search}
            location={locationFilter} frequency={frequencyFilter} dateFrom={dateFrom} dateTo={dateTo}
            statusOptions={statusOptions} users={assignees}
            departments={departments} offices={offices}
            department={departmentFilter} office={officeFilter} assignment={assignmentFilter}
            canAssign={(lead) => can(`${lead.type}.assign`)}
            assignedOnly={view === "my-requests"}
            onType={(value) => { setLeadType(value); setLeadOffset(0); }}
            onStatus={(value) => { setLeadStatus(value); setLeadOffset(0); }}
            onPriority={(value) => { setPriority(value); setLeadOffset(0); }}
            onSearch={(value) => { setSearch(value); setLeadOffset(0); }}
            onDepartment={(value) => { setDepartmentFilter(value); setLeadOffset(0); }}
            onOffice={(value) => { setOfficeFilter(value); setLeadOffset(0); }}
            onAssignment={(value) => { setAssignmentFilter(value); setLeadOffset(0); }}
            onLocation={(value) => { setLocationFilter(value); setLeadOffset(0); }}
            onFrequency={(value) => { setFrequencyFilter(value); setLeadOffset(0); }}
            onDateFrom={(value) => { setDateFrom(value); setLeadOffset(0); }}
            onDateTo={(value) => { setDateTo(value); setLeadOffset(0); }}
            onPage={setLeadOffset}
            onStatusChange={(lead, value) => void updateLead(lead, { status: value })}
            onAssign={(lead, value) => void updateLead(lead, { assignedUserId: value || null })}
            onView={setLeadDetail} onExport={exportLeads} />
          }
          {view === "follow-ups" && <FollowUpsView
            leads={leads} followUps={followUps} users={assignees} status={followUpStatus} draft={newFollowUp}
            onStatus={setFollowUpStatus} onDraft={setNewFollowUp} onCreate={createFollowUp} onComplete={(item) => void completeFollowUp(item)} />
          }
          {view === "careers" && careersData && <CareersView
            data={careersData}
            offset={careerOffset}
            history={careerHistory}
            assignmentHistory={careerAssignmentHistory}
            canViewJobs={can("careers.view")}
            users={assignees}
            canAssign={can("applications.assign")}
            canEdit={can("applications.edit")}
            canShortlist={can("applications.shortlist")}
            canReject={can("applications.reject")}
            canManageJobs={can("careers.create") || can("careers.edit") || can("careers.publish") || user.isSuperAdmin}
            onPage={(offset) => {
              setCareerOffset(offset);
              void runLoad(() => loadCareers(offset), "careers");
            }}
            onStatusChange={(application, status) => void updateCareerStatus(application, status)}
            onAssign={(application, assignedUserId) => void updateCareerAssignee(application, assignedUserId)}
            onResume={(application) => void downloadCareerResume(application)}
            onHistory={(applicationId) => void loadCareerHistory(applicationId)}
          />}
          {view === "offices" && can("offices.view") && <OfficesView offices={offices} onImport={() => void importExistingOffices()} onCreate={createOffice} onUpdate={updateOffice} onDelete={(office) => void deleteOffice(office)} />}
          {view === "reports" && <ReportsView
            data={dashboard}
            leads={leads}
            weights={scoringWeights}
            isSuperAdmin={user.isSuperAdmin}
            canEditScoring={can("lead_scoring.manage")}
            onWeightsChange={setScoringWeights}
            onSaveWeights={() => void saveScoringWeights()}
            onLoad={() => void runLoad(async () => {
              await Promise.all([
                loadDashboard(),
                loadLeads(),
                can("lead_scoring.view") ? loadScoringWeights() : Promise.resolve(),
              ]);
            })}
            onExport={exportLeads}
          />}
          {view === "profile" && <div className="admin-security-grid">
            {user.mustChangePassword && <div className="admin-security-alert" role="alert"><Shield size={17} /> Your administrator issued a temporary password. Change it before continuing.</div>}
            {!user.mustChangePassword && <section className="admin-panel"><div className="admin-panel-heading"><div><span className="admin-eyebrow">Account details</span><h2>My profile</h2></div></div><form className="admin-form" onSubmit={saveAdminProfile}>
              <label>Full name<input name="name" required minLength={2} maxLength={120} defaultValue={user.name} /></label>
              <label>Email address<input value={user.email} readOnly aria-readonly="true" /></label>
              <label>User ID<input name="employeeId" maxLength={80} defaultValue={user.employeeId ?? ""} /></label>
              <label>Department<input name="department" maxLength={120} defaultValue={user.department ?? ""} /></label>
              <label>Designation<input name="designation" maxLength={120} defaultValue={user.designation ?? ""} /></label>
              <label>Mobile<input name="mobile" maxLength={25} defaultValue={user.mobile ?? ""} /></label>
              <button className="admin-primary-button" type="submit">Save profile</button>
            </form></section>}
            <section className="admin-panel"><div className="admin-panel-heading"><div><span className="admin-eyebrow">Security</span><h2>{user.mustChangePassword ? "Set a new password" : "Change password"}</h2></div></div><form className="admin-form" onSubmit={changeAdminPassword}>
              <AdminPasswordField label="Current password" name="currentPassword" required autoComplete="current-password" />
              <AdminPasswordField label="New password" name="newPassword" required minLength={12} autoComplete="new-password" />
              <AdminPasswordField label="Confirm new password" name="confirmPassword" required minLength={12} autoComplete="new-password" />
              <p className="admin-muted-note">Use at least 12 characters. Changing your password revokes existing sessions and API tokens.</p>
              <button className="admin-primary-button" type="submit">Update password</button>
            </form></section>
          </div>}
          {view === "password-admin" && user.isSuperAdmin && <div className="admin-security-grid">
            <section className="admin-panel"><div className="admin-panel-heading"><div><span className="admin-eyebrow">Super Admin only</span><h2>Reset an account password</h2></div></div><form className="admin-form" onSubmit={submitPasswordReset}>
              <label>Administrator or staff account<select required value={securityTargetUserId} onChange={(event) => setSecurityTargetUserId(event.target.value)}><option value="">Select an account</option>{users.filter((item) => item.id !== user.id).map((item) => <option key={item.id} value={item.id}>{item.name} · {item.email}</option>)}</select></label>
              <label>Reset reason<input required minLength={3} maxLength={500} value={securityReason} onChange={(event) => setSecurityReason(event.target.value)} /></label>
              <label>New password<input name="newPassword" required type="password" minLength={12} maxLength={200} autoComplete="new-password" /></label>
              <label>Confirm new password<input name="confirmPassword" required type="password" minLength={12} maxLength={200} autoComplete="new-password" /></label>
              <p className="admin-muted-note">The new password takes effect immediately. Share it securely with the account holder; active sessions and API tokens are revoked. Email delivery is not configured.</p>
              <button className="admin-primary-button" type="submit">Set new password</button>
            </form></section>
            <section className="admin-panel"><div className="admin-panel-heading"><div><span className="admin-eyebrow">Audit trail</span><h2>Recent password resets</h2></div></div><div className="admin-table-wrap"><table className="admin-table"><thead><tr><th>Account</th><th>Reason</th><th>Result</th><th>Created</th></tr></thead><tbody>{passwordResets.map((reset) => <tr key={reset.id}><td>{users.find((item) => item.id === reset.targetUserId)?.email ?? reset.targetUserId}</td><td>{reset.reason}</td><td>{reset.result.replaceAll("_", " ")}</td><td>{formatDate(reset.createdAt)}</td></tr>)}</tbody></table>{passwordResets.length === 0 && <p className="admin-muted-note">No password resets recorded.</p>}</div></section>
          </div>}
          {view === "tokens" && user.isSuperAdmin && <div className="admin-security-grid">
            <section className="admin-panel">
              <div className="admin-panel-heading"><div><span className="admin-eyebrow">Manage account and API access</span><h2>Create a token</h2></div></div>
              <form className="admin-form" onSubmit={tokenManagementType === "managed" ? createManagedToken : createApiToken}>
                <label>Token type<select value={tokenManagementType} onChange={(event) => setTokenManagementType(event.target.value as "managed" | "api_access")}><option value="managed">Account access (activation, reset, temporary)</option><option value="api_access">Scoped API access</option></select></label>
                {tokenManagementType === "managed" ? <>
                  <label>Account<select required value={managedTokenTargetUserId} onChange={(event) => {
                    const targetUserId = event.target.value;
                    setManagedTokenTargetUserId(targetUserId);
                    const target = users.find((item) => item.id === targetUserId);
                    const purposes = target ? managedTokenPurposesFor(target) : [];
                    setManagedTokenPurpose(purposes[0] ?? "account_activation");
                  }}><option value="">Select an account</option>{users.filter((item) => !item.isSuperAdmin && item.status === "active").map((item) => <option key={item.id} value={item.id}>{item.name} · {item.adminRoleKey} · {item.email}</option>)}</select></label>
                  {eligibleManagedTokenPurposes.length > 0 ? <>
                    <label>Purpose<select required value={managedTokenPurpose} onChange={(event) => setManagedTokenPurpose(event.target.value as ManagedTokenPurpose)}>{eligibleManagedTokenPurposes.map((purpose) => <option key={purpose} value={purpose}>{purpose === "account_activation" ? "Account activation" : purpose === "password_reset" ? "Password reset" : "Temporary access"}</option>)}</select></label>
                    <p className="admin-muted-note">{managedTokenPurpose === "account_activation" ? "Expires after 24 hours. This account needs activation before sign-in." : managedTokenPurpose === "password_reset" ? "Expires after 1 hour. The recipient sets a new password; existing sessions are revoked." : "Expires after 15 minutes. Redeeming creates a short-lived session with the recipient's existing permissions."}</p>
                  </> : <p className="admin-muted-note">{managedTokenTargetUserId ? "No token purpose is currently available for this account. Activation is only for unactivated HR or employee accounts; password reset and temporary access require an activated account." : "Select an account to see its eligible token purposes."}</p>}
                </> : <>
                  <label>Account<select required value={securityTargetUserId} onChange={(event) => setSecurityTargetUserId(event.target.value)}><option value="">Select an account</option>{users.filter((item) => item.id !== user.id && !item.isSuperAdmin && item.status === "active" && (item.adminRoleKey === "hr_manager" || item.adminRoleKey === "hr_executive")).map((item) => <option key={item.id} value={item.id}>{item.name} · {item.email}</option>)}</select></label>
                  <div className="admin-token-presets"><button className="admin-secondary-button" type="button" onClick={() => { setApiTokenName("HR Workspace"); setApiTokenPermissions(["notifications.view", "notifications.read", "careers.view", "careers.create", "careers.edit", "careers.publish", "careers.close", "applications.view", "applications.edit", "applications.shortlist", "applications.reject"]); }}>HR workspace preset</button></div>
                  <label>Token name<input required minLength={2} maxLength={100} value={apiTokenName} onChange={(event) => setApiTokenName(event.target.value)} /></label>
                  <label>Expires at<input type="datetime-local" required value={apiTokenExpiresAt} onChange={(event) => setApiTokenExpiresAt(event.target.value)} /></label>
                  <fieldset className="admin-permission-fieldset"><legend>Allowed permissions</legend>{availablePermissions.map((permission) => <label key={permission}><input type="checkbox" checked={apiTokenPermissions.includes(permission)} onChange={(event) => setApiTokenPermissions((current) => event.target.checked ? [...current, permission] : current.filter((value) => value !== permission))} />{permission}</label>)}</fieldset>
                  <p className="admin-muted-note">Permissions are limited to the selected account&apos;s role. API tokens cannot authenticate as Super Admin.</p>
                </>}
                <label>Your current password<input required type="password" autoComplete="current-password" value={securityReauthPassword} onChange={(event) => setSecurityReauthPassword(event.target.value)} /></label>
                <button className="admin-primary-button" type="submit" disabled={tokenManagementType === "managed" ? !managedTokenTargetUserId || eligibleManagedTokenPurposes.length === 0 : !securityTargetUserId}>
                  Create {tokenManagementType === "managed" ? "account" : "API"} token
                </button>
              </form>
              {(oneTimeManagedToken || oneTimeApiToken) && <div className="admin-one-time-secret">
                <strong>Copy this {oneTimeManagedToken ? "account" : "API"} token now</strong>
                <input ref={oneTimeManagedToken ? oneTimeManagedTokenInputRef : oneTimeApiTokenInputRef} readOnly value={oneTimeManagedToken || oneTimeApiToken} aria-label="One-time token" />
                <div className="admin-one-time-secret-actions">
                  <button className="admin-secondary-button" type="button" onClick={() => void (oneTimeManagedToken ? copyManagedToken() : copyOneTimeApiToken())}><Copy size={14} aria-hidden="true" />{oneTimeManagedToken ? (managedTokenCopied ? "Copied" : "Copy token") : (oneTimeApiTokenCopied ? "Copied" : "Copy token")}</button>
                  <button className="admin-secondary-button" type="button" onClick={() => { setOneTimeManagedToken(""); setManagedTokenCopied(false); setOneTimeApiToken(""); setOneTimeApiTokenCopied(false); }}>Hide token</button>
                </div>
                <p className="admin-one-time-secret-note">The token secret is shown once and cannot be viewed again after hiding it or leaving Token Management.</p>
              </div>}
            </section>
            <section className="admin-panel">
              <div className="admin-panel-heading"><div><span className="admin-eyebrow">Unified token register</span><h2>All tokens</h2></div></div>
              <div className="admin-table-wrap">
                <table className="admin-table">
                  <thead><tr><th>Recipient / token</th><th>Role</th><th>Purpose / permissions</th><th>Created</th><th>Expires</th><th>Status</th><th>Actions</th></tr></thead>
                  <tbody>{securityTokens.map((token) => {
                    const isApiToken = !token.purpose || token.purpose === "api_access";
                    const expired = Date.parse(token.expiresAt) <= Date.now();
                    const failedAttempts = token.failedAttempts ?? 0;
                    const status = failedAttempts >= 3
                      ? "Disabled after 3 failed attempts"
                      : token.revokedAt ? "Revoked" : token.usedAt ? "Used" : expired ? "Expired" : "Active";
                    const purpose = token.purpose === "account_activation" ? "Activation"
                      : token.purpose === "password_reset" ? "Password reset"
                        : token.purpose === "temporary_access" ? "Temporary access" : "API access";
                    const recipient = users.find((item) => item.id === token.userId);
                    const canRevokeManaged = !isApiToken && !token.revokedAt && !expired && (!token.usedAt || token.purpose === "temporary_access");
                    return <tr key={token.id}>
                      <td>{isApiToken ? token.name : token.recipientName ?? recipient?.name ?? token.userId}<small>{isApiToken ? recipient?.email ?? token.userId : token.recipientEmail ?? recipient?.email}</small></td>
                      <td>{(token.recipientRole ?? recipient?.adminRoleKey ?? "unknown").replace(":", " · ").replaceAll("_", " ")}</td>
                      <td>{purpose}{isApiToken && <small>{token.permissions.join(", ")}</small>}</td>
                      <td>{formatDate(token.createdAt)}</td>
                      <td>{formatDate(token.expiresAt)}</td>
                      <td>{status}{token.usedAt && <small>{formatDate(token.usedAt)}</small>}{isApiToken && <small>Used {token.usageCount} times{token.lastUsedAt ? ` · ${formatDate(token.lastUsedAt)}` : ""}</small>}</td>
                      <td>{isApiToken
                        ? !token.revokedAt && !expired && <span className="admin-token-actions"><button className="admin-secondary-button" type="button" onClick={() => { setRevokingTokenId(""); setRotatingTokenId(token.id); }}>Rotate</button><button className="admin-secondary-button" type="button" onClick={() => { setRotatingTokenId(""); setRevokingTokenId(token.id); }}>Revoke</button></span>
                        : canRevokeManaged && <button className="admin-secondary-button" type="button" onClick={() => setRevokingManagedTokenId(token.id)}>Revoke</button>}</td>
                    </tr>;
                  })}</tbody>
                </table>
                {securityTokens.length === 0 && <p className="admin-muted-note">No tokens have been created.</p>}
              </div>
              {revokingManagedTokenId && <form className="admin-form admin-revoke-form" onSubmit={revokeManagedToken}>
                <strong>Revoke selected token</strong>
                <p className="admin-muted-note">The token will stop working immediately.</p>
                <label>Your current password<input name="currentPassword" required type="password" autoComplete="current-password" /></label>
                <button className="admin-primary-button" type="submit">Confirm revocation</button>
                <button className="admin-secondary-button" type="button" onClick={() => setRevokingManagedTokenId("")}>Cancel</button>
              </form>}
              {rotatingTokenId && <form className="admin-form admin-revoke-form" onSubmit={rotateApiToken}><strong>Rotate selected API token</strong><p className="admin-muted-note">The current token will be revoked immediately. The new token keeps the same scopes and expiration.</p><label>Your current password<input name="currentPassword" required type="password" autoComplete="current-password" /></label><button className="admin-primary-button" type="submit">Confirm rotation</button><button className="admin-secondary-button" type="button" onClick={() => setRotatingTokenId("")}>Cancel</button></form>}
              {revokingTokenId && <form className="admin-form admin-revoke-form" onSubmit={revokeApiToken}><strong>Revoke selected API token</strong><label>Your current password<input name="currentPassword" required type="password" autoComplete="current-password" /></label><button className="admin-primary-button" type="submit">Confirm revocation</button><button className="admin-secondary-button" type="button" onClick={() => setRevokingTokenId("")}>Cancel</button></form>}
            </section>
          </div>}
          {view === "system" && user.isSuperAdmin && <SystemAdministrationView
            health={systemHealth}
            maintenance={maintenanceSettings}
            maintenanceDraft={maintenanceDraft}
            maintenancePassword={maintenanceCurrentPassword}
            history={maintenanceHistory}
            errors={websiteErrors}
            errorFilters={errorFilters}
            onDraftChange={setMaintenanceDraft}
            onPasswordChange={setMaintenanceCurrentPassword}
            onSaveMaintenance={saveMaintenance}
            onApplyErrorFilters={setErrorFilters}
            onResolveError={resolveWebsiteErrorEntry}
            onManageRoles={() => setView("roles")}
            accountOverview={{
              managedAccounts: users.length,
              activeAccounts: users.filter((item) => item.status === "active").length,
              inactiveAccounts: users.filter((item) => item.status !== "active").length,
              administratorAccounts: users.filter((item) => item.role === "admin").length,
              departments: departments.length,
              branches: offices.length,
            }}
          />}
          {view === "website-seo" && user.isSuperAdmin && <WebsiteSeoView
            pages={websiteSeoPages}
            busy={busy || pendingRequests > 0}
            onChange={updateWebsiteSeo}
            onSave={saveWebsiteSeo}
          />}
          {view === "departments" && user.isSuperAdmin && <DepartmentsView
            departments={departments}
            onCreate={createDepartment}
            onUpdate={updateDepartment}
            onDelete={deleteDepartment}
          />}
          {view === "routing" && user.isSuperAdmin && <RequestRoutingView
            rules={routingRules}
            departments={departments}
            offices={offices}
            employees={users.filter((item) => item.role === "staff" && item.status === "active" && !item.isSuperAdmin)}
            onSave={saveRoutingRule}
          />}
          {view === "users" && user.isSuperAdmin && <UsersView users={users} roles={roles} departments={departments} offices={offices} currentUserId={user.id} onCreate={createUser} onReset={(target) => {
            setSecurityTargetUserId(target.id);
            setView("password-admin");
          }} onDelete={async (target) => {
            if (!window.confirm(`Soft-delete ${target.name}'s account? This will prevent sign-in and preserve audit history.`)) return;
            try {
              await apiRequest(`/api/admin/users/${target.id}`, { method: "DELETE" });
              await loadUsers();
              setNotice("User account soft-deleted; audit history has been retained.");
            } catch (deleteError) {
              setError(deleteError instanceof Error ? deleteError.message : "Unable to delete user.");
            }
          }} onUpdate={async (target, changes) => {
            try {
              await apiRequest(`/api/admin/users/${target.id}`, { method: "PATCH", body: JSON.stringify(changes) });
              await loadUsers();
              setNotice("User account updated.");
              return true;
            } catch (updateError) {
              setError(updateError instanceof Error ? updateError.message : "Unable to update user.");
              return false;
            }
          }} />}
          {view === "roles" && user.isSuperAdmin && <RolesView roles={roles} permissions={availablePermissions} onCreate={createRole} onUpdate={updateRole} onDelete={deleteRole} />}
          {view === "claim" && user.role === "admin" && !user.isSuperAdmin && <section className="admin-panel"><div className="admin-panel-heading"><div><span className="admin-eyebrow">First-time setup</span><h2>Claim Super Admin</h2></div></div><p className="admin-muted-note">This one-time claim requires the private bootstrap token. Keep the token secret.</p><form className="admin-form" onSubmit={claimSuperAdmin}><label>Bootstrap token<input type="password" value={superAdminToken} onChange={(event) => setSuperAdminToken(event.target.value)} required autoComplete="off" /></label><button className="admin-secondary-button" type="submit">Claim Super Admin</button></form></section>}
          {view === "activity" && <ActivityView activity={dashboard?.recentActivity ?? []} />}
          {view === "notifications" && <NotificationsView notifications={notifications} onRead={(item) => void markNotificationRead(item)} />}
          </>}
          </div>
        </section>
      </main>
      {leadDetail && <LeadDetailsDialog
        lead={leadDetail}
        users={assignees}
        canAssign={can(`${leadDetail.type}.assign`)}
        canOverrideScore={can("lead_scoring.manage")}
        onClose={() => setLeadDetail(null)}
        onAssign={(userId) => void updateLead(leadDetail, { assignedUserId: userId || null })}
        onUpdated={() => void Promise.all([loadLeads(), loadDashboard()])}
      />}
    </div>
  );
}

function DashboardView({ data, onSelectLead, onViewActivity }: {
  data: DashboardData | null;
  onSelectLead: (lead: Lead) => void;
  onViewActivity: () => void;
}) {
  const stats = data?.stats ?? {};
  const cards = [
    ["Total leads", stats.totalLeads, "Across shipping and franchise applications"],
    ["New leads", stats.newLeads, "Awaiting first contact"],
    ["Hot leads", stats.hotLeads, "Priority opportunities"],
    ["Follow-ups", stats.pendingFollowUps, "Pending reminders"],
    ["Applications", stats.totalJobApplications, "Candidate submissions"],
    ["Open positions", stats.activeJobOpenings, "Published and unfilled"],
  ] as const;
  return <>
    <div className="admin-stat-grid">{cards.map(([label, value, caption]) => {
      const count = Number(value ?? 0);
      const formattedCount = count.toLocaleString();
      const counterStyle = {
        "--target-count": count,
      } as CSSProperties & { "--target-count": number };
      return <article className="admin-stat-card" key={label}>
        <span>{label}</span>
        <strong
          className={data ? "admin-stat-number" : undefined}
          role="group"
          aria-label={data ? `${formattedCount} ${label}` : `${label} loading`}
          style={data ? counterStyle : undefined}
        >
          {data ? <span aria-hidden="true">{formattedCount}</span> : "—"}
        </strong>
        <small>{caption}</small>
      </article>;
    })}</div>
    <div className="admin-dashboard-grid">
      <section className="admin-panel admin-panel-wide"><div className="admin-panel-heading"><div><span className="admin-eyebrow">Pipeline</span><h2>Recent enquiries</h2></div><span>{data?.recentLeads.length ?? 0} recent</span></div>
        {data?.recentLeads.length ? <div className="admin-table-wrap"><table className="admin-table"><thead><tr><th>Enquiry</th><th>Type</th><th>Score</th><th>Status</th><th>Received</th></tr></thead><tbody>{data.recentLeads.map((lead) => <tr key={`${lead.type}-${lead.id}`} onClick={() => onSelectLead(lead)}><td><strong>{lead.name}</strong><small>{lead.company || lead.email}</small></td><td>{leadTypeLabel(lead.type)}</td><td><span className={`admin-priority priority-${lead.priority.toLowerCase()}`}>{lead.priority} · {lead.score}</span></td><td>{lead.status}</td><td>{new Date(lead.submittedAt).toLocaleDateString()}</td></tr>)}</tbody></table></div> : <EmptyState text="No enquiries have been submitted yet." />}</section>
      <section className="admin-panel"><div className="admin-panel-heading"><div><span className="admin-eyebrow">Priority</span><h2>Lead temperature</h2></div></div><div className="admin-priority-bars">{[["Hot", stats.hotLeads], ["Warm", stats.warmLeads], ["Cold", stats.coldLeads]].map(([label, value]) => <div key={String(label)}><span>{label}<b>{Number(value ?? 0)}</b></span><i className={`priority-${String(label).toLowerCase()}`} style={{ width: `${stats.totalLeads ? Math.min(100, Number(value ?? 0) / stats.totalLeads * 100) : 0}%` }} /></div>)}</div><p className="admin-muted-note">Lead score is an enquiry qualification aid, not a revenue or credit assessment.</p></section>
      <section className="admin-panel">
        <div className="admin-panel-heading"><div><span className="admin-eyebrow">Audit</span><h2>Recent activity</h2></div><button className="admin-text-button" type="button" onClick={onViewActivity}>View all</button></div>
        <details className="admin-activity-disclosure">
          <summary><span>Show {data?.recentActivity.length ?? 0} recent events</span><ChevronDown size={16} /></summary>
          <ActivityView activity={data?.recentActivity ?? []} compact />
        </details>
      </section>
    </div>
  </>;
}

function LeadsView(props: {
  leads: Lead[]; total: number; offset: number; type: string; status: string; priority: string; search: string;
  location: string; frequency: string; dateFrom: string; dateTo: string;
  statusOptions: string[]; users: Assignee[]; departments: DepartmentRecord[]; offices: OfficeRecord[];
  department: string; office: string; assignment: string; canAssign: (lead: Lead) => boolean; assignedOnly: boolean;
  onType: (value: string) => void; onStatus: (value: string) => void;
  onPriority: (value: string) => void; onSearch: (value: string) => void;
  onDepartment: (value: string) => void; onOffice: (value: string) => void; onAssignment: (value: string) => void;
  onLocation: (value: string) => void; onFrequency: (value: string) => void;
  onDateFrom: (value: string) => void; onDateTo: (value: string) => void; onPage: (offset: number) => void;
  onStatusChange: (lead: Lead, value: string) => void;
  onAssign: (lead: Lead, value: string) => void; onView: (lead: Lead) => void; onExport: () => void;
}) {
  return <section className="admin-panel"><div className="admin-panel-heading"><div><span className="admin-eyebrow">{props.assignedOnly ? "Your assigned work" : "Lead management"}</span><h2>{props.assignedOnly ? "My requests" : "All enquiries"} <small>{props.total}</small></h2></div><button className="admin-secondary-button" type="button" onClick={props.onExport}><ArrowDownToLine size={15} /> Export CSV</button></div>
    <div className="admin-filters">
      <label className="admin-search"><Search size={16} /><input value={props.search} onChange={(event) => props.onSearch(event.target.value)} placeholder="Search name, email, phone or company" /></label>
      <select value={props.type} onChange={(event) => props.onType(event.target.value)}><option value="all">All lead types</option><option value="shipping">Shipping</option><option value="franchise">Franchisee</option></select>
      <select value={props.status} onChange={(event) => props.onStatus(event.target.value)}><option value="">All statuses</option>{[...new Set([...shippingStatuses, ...franchiseStatuses])].map((value) => <option key={value}>{value}</option>)}</select>
      <select value={props.priority} onChange={(event) => props.onPriority(event.target.value)}><option value="">All priorities</option><option>Hot</option><option>Warm</option><option>Cold</option></select>
      {!props.assignedOnly && <select value={props.assignment} onChange={(event) => props.onAssignment(event.target.value)}><option value="">All assignments</option><option value="false">Assigned</option><option value="true">Unassigned</option></select>}
      {props.departments.length > 0 && <select value={props.department} onChange={(event) => props.onDepartment(event.target.value)}><option value="">All departments</option>{props.departments.map((department) => <option key={department.id} value={department.id}>{department.name}</option>)}</select>}
      {props.offices.length > 0 && <select value={props.office} onChange={(event) => props.onOffice(event.target.value)}><option value="">All branches</option>{props.offices.map((office) => <option key={office.id} value={office.id}>{office.name}</option>)}</select>}
      <input aria-label="Filter by location" placeholder="Location" value={props.location} onChange={(event) => props.onLocation(event.target.value)} />
      <input aria-label="Shipment frequency" placeholder="Shipment frequency" value={props.frequency} onChange={(event) => props.onFrequency(event.target.value)} />
      <label className="admin-date-filter">From<input aria-label="From date" type="date" value={props.dateFrom} onChange={(event) => props.onDateFrom(event.target.value)} /></label>
      <label className="admin-date-filter">To<input aria-label="To date" type="date" value={props.dateTo} onChange={(event) => props.onDateTo(event.target.value)} /></label>
    </div>
    <div className="admin-table-wrap"><table className="admin-table"><thead><tr><th>Lead</th><th>Type & score</th><th>Status</th><th>Assigned to</th><th>Value</th><th>Submitted</th></tr></thead><tbody>{props.leads.map((lead) => <tr key={`${lead.type}-${lead.id}`}><td><button className="admin-table-link" type="button" onClick={() => props.onView(lead)}><strong>{lead.name}</strong><small>{lead.company || lead.email}</small></button></td><td><span className={`admin-priority priority-${lead.priority.toLowerCase()}`}>{lead.priority} · {lead.score}</span><small>{lead.type === "franchise" ? "Franchisee" : "Shipping"}</small></td><td><select value={lead.status} onChange={(event) => props.onStatusChange(lead, event.target.value)} aria-label={`Status for ${lead.name}`}>{(lead.type === "shipping" ? shippingStatuses : franchiseStatuses).map((value) => <option key={value}>{value}</option>)}</select></td><td>{props.canAssign(lead) ? <select value={lead.assignedUserId ?? ""} onChange={(event) => props.onAssign(lead, event.target.value)} aria-label={`Assignee for ${lead.name}`}><option value="">Unassigned</option>{props.users.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}</select> : <span>{props.assignedOnly ? "Assigned to you" : "—"}</span>}</td><td>{money(lead.estimatedBusinessValue)}</td><td>{new Date(lead.submittedAt).toLocaleDateString()}</td></tr>)}</tbody></table>{!props.leads.length && <EmptyState text="No requests match these filters." />}</div>
    <div className="admin-table-footer"><span>Showing {props.total ? props.offset + 1 : 0}–{props.offset + props.leads.length} of {props.total} enquiries.</span><div><button className="admin-secondary-button" type="button" disabled={props.offset === 0} onClick={() => props.onPage(Math.max(0, props.offset - 25))}>Previous</button><button className="admin-secondary-button" type="button" disabled={props.offset + props.leads.length >= props.total} onClick={() => props.onPage(props.offset + 25)}>Next</button></div></div>
  </section>;
}

function FollowUpsView(props: {
  leads: Lead[]; followUps: FollowUp[]; users: Assignee[]; status: string;
  draft: { leadType: string; leadId: string; dueAt: string; assignedUserId: string; remarks: string };
  onStatus: (value: string) => void; onDraft: (value: FollowUpsViewProps["draft"]) => void;
  onCreate: (event: FormEvent<HTMLFormElement>) => void; onComplete: (item: FollowUp) => void;
}) {
  const options = props.leads.filter((lead) => lead.type === props.draft.leadType);
  return <div className="admin-followup-layout">
    <section className="admin-panel"><div className="admin-panel-heading"><div><span className="admin-eyebrow">Follow-up management</span><h2>Reminders</h2></div><select value={props.status} onChange={(event) => props.onStatus(event.target.value)}><option value="pending">Pending</option><option value="overdue">Overdue</option><option value="completed">Completed</option><option value="all">All</option></select></div>
      <div className="admin-followup-list">{props.followUps.map((item) => <article className="admin-followup-item" key={item.id}><span className={`admin-followup-dot${item.completedAt ? " is-complete" : Date.parse(item.dueAt) < Date.now() ? " is-overdue" : ""}`} /><div><strong>{item.lead?.name ?? `${item.leadType} enquiry`}</strong><small>{formatDate(item.dueAt)}{item.remarks ? ` · ${item.remarks}` : ""}</small></div>{!item.completedAt && <button type="button" className="admin-icon-button" onClick={() => props.onComplete(item)} aria-label="Mark follow-up complete"><Check size={16} /></button>}</article>)}{!props.followUps.length && <EmptyState text="No follow-ups in this view." />}</div>
    </section>
    <section className="admin-panel"><div className="admin-panel-heading"><div><span className="admin-eyebrow">Create reminder</span><h2>Schedule follow-up</h2></div></div><form className="admin-form" onSubmit={props.onCreate}>
      <label>Lead type<select value={props.draft.leadType} onChange={(event) => props.onDraft({ ...props.draft, leadType: event.target.value, leadId: "" })}><option value="shipping">Shipping</option><option value="franchise">Franchisee</option></select></label>
      <label>Lead<select required value={props.draft.leadId} onChange={(event) => props.onDraft({ ...props.draft, leadId: event.target.value })}>      <option value="">Select a lead</option>{options.map((lead) => <option key={lead.id} value={lead.id}>{lead.name} · {lead.company ?? lead.email}</option>)}</select></label>
      <label>Due date and time<input type="datetime-local" required value={props.draft.dueAt} onChange={(event) => props.onDraft({ ...props.draft, dueAt: event.target.value })} /></label>
      <label>Assign to<select value={props.draft.assignedUserId} onChange={(event) => props.onDraft({ ...props.draft, assignedUserId: event.target.value })}><option value="">Me</option>{props.users.map((item) => <option value={item.id} key={item.id}>{item.name}</option>)}</select></label>
      <label>Remarks<textarea rows={3} maxLength={2000} value={props.draft.remarks} onChange={(event) => props.onDraft({ ...props.draft, remarks: event.target.value })} /></label>
      <button className="admin-primary-button" type="submit"><Plus size={16} /> Schedule reminder</button>
    </form></section>
  </div>;
}

type FollowUpsViewProps = Parameters<typeof FollowUpsView>[0];

function CareersView({ data, offset, history, assignmentHistory, canViewJobs, users, canAssign, canEdit, canShortlist, canReject, canManageJobs, onPage, onStatusChange, onAssign, onResume, onHistory }: {
  data: HRCareersData;
  offset: number;
  history: Record<string, HRCareerHistoryItem[]>;
  assignmentHistory: Record<string, HRCareerAssignmentHistoryItem[]>;
  canViewJobs: boolean;
  users: Assignee[];
  canAssign: boolean;
  canEdit: boolean;
  canShortlist: boolean;
  canReject: boolean;
  canManageJobs: boolean;
  onPage: (offset: number) => void;
  onStatusChange: (application: HRCareerApplication, status: HRCareerApplication["status"]) => void;
  onAssign: (application: HRCareerApplication, assignedUserId: string) => void;
  onResume: (application: HRCareerApplication) => void;
  onHistory: (applicationId: string) => void;
}) {
  const [expandedApplicationId, setExpandedApplicationId] = useState<string | null>(null);
  const pageSize = 50;
  const statusOptions: HRCareerApplication["status"][] = ["new", "reviewing", "shortlisted", "rejected", "hired"];
  return <div className="admin-careers-view">
    {canViewJobs && <section className="admin-panel">
      <div className="admin-panel-heading">
        <div><span className="admin-eyebrow">Recruitment overview</span><h2>Careers and applications</h2></div>
        {canManageJobs && <a className="admin-primary-button" href="/hr/careers"><BriefcaseBusiness size={16} /> Open HR Careers sign-in</a>}
      </div>
      <div className="admin-careers-stats">
        {Object.entries(data.statusCounts).map(([status, count]) => (
          <div className="admin-careers-stat" key={status}><span>{status.replaceAll("_", " ")}</span><strong>{Number(count).toLocaleString()}</strong></div>
        ))}
        {!Object.keys(data.statusCounts).length && <EmptyState text="No applications have been received yet." />}
      </div>
      <h3 className="admin-careers-section-title">Job openings</h3>
      <div className="admin-careers-jobs">
        {data.jobs.map((job) => (
          <article className="admin-careers-job" key={job.id}>
            <div><strong>{job.title}</strong><small>{job.department} · {job.location} · {job.employmentType}</small></div>
            <span className={`admin-careers-job-status${job.published && !job.filled ? " is-open" : ""}`}>
              {job.filled ? "Filled" : job.published ? "Published" : "Draft"}
            </span>
          </article>
        ))}
        {!data.jobs.length && <EmptyState text="No job openings are listed." />}
      </div>
    </section>}
    <section className="admin-panel">
      <div className="admin-panel-heading">
        <div><span className="admin-eyebrow">Applicant tracking</span><h2>Applications</h2></div>
        <span className="admin-careers-total">{data.total.toLocaleString()} total</span>
      </div>
      <div className="admin-table-wrap">
        <table className="admin-table admin-careers-table">
          <thead><tr><th>Applicant</th><th>Position</th><th>Experience</th><th>Reference</th><th>Status</th><th>Submitted</th><th>Actions</th></tr></thead>
          <tbody>
            {data.applications.map((application) => (
              <>
                <tr key={application.id}>
                  <td><strong>{application.fullName}</strong><small>{application.email} · {application.phone}</small>{canAssign && <select value={application.assignedUserId ?? ""} onChange={(event) => onAssign(application, event.target.value)} aria-label={`Assignee for ${application.fullName}`}><option value="">Unassigned</option>{users.filter((item) => item.role === "staff").map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}</select>}</td>
                  <td>{application.jobTitle}</td>
                  <td>{application.experience}</td>
                  <td><strong>{application.referenceNumber}</strong>{application.rejectionReason && <small>{application.rejectionReason}</small>}</td>
                  <td>
                    <select
                      value={application.status}
                      disabled={!canEdit && !canShortlist && !canReject}
                      onChange={(event) => onStatusChange(application, event.target.value as HRCareerApplication["status"])}
                      aria-label={`Application status for ${application.fullName}`}
                    >
                      {statusOptions.map((status) => (
                        <option
                          key={status}
                          value={status}
                          disabled={(status === "shortlisted" && !canShortlist) || (status === "rejected" && !canReject)}
                        >
                          {status.replaceAll("_", " ")}
                        </option>
                      ))}
                    </select>
                  </td>
                  <td>{formatDate(application.createdAt)}</td>
                  <td>
                    <div className="admin-careers-actions">
                      <button className="admin-icon-button" type="button" onClick={() => onResume(application)} aria-label={`Download ${application.fullName}'s resume`}><ArrowDownToLine size={16} /></button>
                      <button
                        className="admin-secondary-button"
                        type="button"
                        onClick={() => {
                          const nextId = expandedApplicationId === application.id ? null : application.id;
                          setExpandedApplicationId(nextId);
                          if (nextId) onHistory(application.id);
                        }}
                      >
                        {expandedApplicationId === application.id ? "Hide history" : "History"}
                      </button>
                    </div>
                  </td>
                </tr>
                {expandedApplicationId === application.id && <tr key={`${application.id}-history`}><td colSpan={7}>
                  <div className="admin-careers-history">
                    {(history[application.id] ?? []).map((item, index) => (
                      <div key={`${item.changedAt}-${index}`}><strong>{item.status.replaceAll("_", " ")}</strong><span>{formatDate(item.changedAt)}</span>{item.rejectionReason && <p>{item.rejectionReason}</p>}</div>
                    ))}
                    {(assignmentHistory[application.id] ?? []).map((item) => (
                      <div key={item.id}><strong>Assigned to {item.assigneeName ?? "Unassigned"}{item.previousAssigneeName ? ` from ${item.previousAssigneeName}` : ""}</strong><span>{item.source.replaceAll("_", " ")} · {formatDate(item.createdAt)}</span></div>
                    ))}
                    {history[application.id]?.length === 0 && assignmentHistory[application.id]?.length === 0 && <span>No status or assignment history is available.</span>}
                    {!history[application.id] && <span>Loading status history…</span>}
                  </div>
                </td></tr>}
              </>
            ))}
            {!data.applications.length && <tr><td colSpan={7}><EmptyState text="No applications on this page." /></td></tr>}
          </tbody>
        </table>
      </div>
      <div className="admin-table-footer">
        <span>Showing {data.total ? offset + 1 : 0}–{offset + data.applications.length} of {data.total} applications.</span>
        <div>
          <button className="admin-secondary-button" type="button" disabled={offset === 0} onClick={() => onPage(Math.max(0, offset - pageSize))}>Previous</button>
          <button className="admin-secondary-button" type="button" disabled={!data.hasMore} onClick={() => onPage(offset + pageSize)}>Next</button>
        </div>
      </div>
    </section>
  </div>;
}

function ReportsView({ data, leads, weights, isSuperAdmin, canEditScoring, onWeightsChange, onSaveWeights, onLoad, onExport }: {
  data: DashboardData | null;
  leads: Lead[];
  weights: ScoringWeights | null;
  isSuperAdmin: boolean;
  canEditScoring: boolean;
  onWeightsChange: (weights: ScoringWeights | null) => void;
  onSaveWeights: () => void;
  onLoad: () => void;
  onExport: () => void;
}) {
  const [selectedTypes, setSelectedTypes] = useState<Array<"shipping" | "franchise" | "jobs">>([
    "shipping", "franchise", "jobs",
  ]);
  const [period, setPeriod] = useState<"all" | "daily" | "weekly" | "monthly" | "custom">("all");
  const [customFrom, setCustomFrom] = useState("");
  const [customTo, setCustomTo] = useState("");
  const [reportStatus, setReportStatus] = useState("");
  const [reportError, setReportError] = useState("");
  const [exporting, setExporting] = useState(false);
  const stats = data?.stats ?? {};
  const hasScoringWeights = Boolean(weights?.shipping && weights.franchise);
  const converted = Number(stats.convertedLeads ?? 0);
  const total = Number(stats.totalLeads ?? 0);
  const updateWeight = (type: keyof ScoringWeights, key: string, value: string) => {
    if (!weights) return;
    onWeightsChange({
      ...weights,
      [type]: { ...weights[type], [key]: value === "" ? 0 : Number(value) },
    });
  };
  const dateString = (date: Date) => [
    date.getUTCFullYear(),
    String(date.getUTCMonth() + 1).padStart(2, "0"),
    String(date.getUTCDate()).padStart(2, "0"),
  ].join("-");
  const downloadEnquiryReport = async () => {
    setReportError("");
    if (!selectedTypes.length) {
      setReportError("Select at least one enquiry type.");
      return;
    }
    let from = "";
    let to = "";
    const today = new Date();
    if (period === "daily") {
      from = dateString(today);
      to = from;
    } else if (period === "weekly") {
      const start = new Date(today);
      start.setUTCDate(start.getUTCDate() - 6);
      from = dateString(start);
      to = dateString(today);
    } else if (period === "monthly") {
      from = dateString(new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), 1)));
      to = dateString(today);
    } else if (period === "custom") {
      if (!customFrom || !customTo) {
        setReportError("Choose both a start date and an end date for a custom report.");
        return;
      }
      if (customFrom > customTo) {
        setReportError("The start date must be on or before the end date.");
        return;
      }
      from = customFrom;
      to = customTo;
    }
    const query = new URLSearchParams({ types: selectedTypes.join(",") });
    if (from) query.set("from", from);
    if (to) query.set("to", to);
    if (reportStatus) query.set("status", reportStatus);
    setExporting(true);
    try {
      const response = await fetchWithTimeout(`/api/admin/reports/enquiries.xlsx?${query}`, {
        credentials: "same-origin",
        cache: "no-store",
      });
      if (!response.ok) {
        const result: unknown = await response.json().catch(() => null);
        const message = typeof result === "object" && result !== null && "message" in result &&
          typeof result.message === "string"
          ? result.message
          : `Unable to download the Excel report (HTTP ${response.status}).`;
        throw new Error(message);
      }
      const blob = await response.blob();
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement("a");
      anchor.href = url;
      anchor.download = `agi-enquiries-${from || "all"}-to-${to || "all"}.xlsx`;
      anchor.click();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (downloadError) {
      setReportError(downloadError instanceof Error ? downloadError.message : "Unable to download the Excel report.");
    } finally {
      setExporting(false);
    }
  };
  return <div className="admin-reports-grid">
    <section className="admin-panel admin-enquiry-report">
      <div className="admin-panel-heading">
        <div><span className="admin-eyebrow">Enquiry exports</span><h2>Download Excel report</h2></div>
      </div>
      {isSuperAdmin ? <>
        <fieldset className="admin-report-type-selection">
          <legend>Enquiry types</legend>
          <div className="admin-report-selection-actions">
            <button className="admin-text-button" type="button" onClick={() => setSelectedTypes(["shipping", "franchise", "jobs"])}>Select all enquiries</button>
            <button className="admin-text-button" type="button" onClick={() => setSelectedTypes([])}>Clear selection</button>
          </div>
          <div className="admin-report-checkboxes">
            {([
              ["shipping", "Shipping quotes"],
              ["franchise", "Franchise applications"],
              ["jobs", "Job applications"],
            ] as const).map(([type, label]) => <label key={type}>
              <input
                type="checkbox"
                checked={selectedTypes.includes(type)}
                onChange={(event) => setSelectedTypes((current) => event.target.checked
                  ? [...current, type]
                  : current.filter((item) => item !== type))}
              />
              {label}
            </label>)}
          </div>
        </fieldset>
        <div className="admin-report-filters">
          <label>Date range
            <select value={period} onChange={(event) => setPeriod(event.target.value as typeof period)}>
              <option value="all">All dates</option>
              <option value="daily">Daily · today (UTC)</option>
              <option value="weekly">Weekly · last 7 days (UTC)</option>
              <option value="monthly">Monthly · month to date (UTC)</option>
              <option value="custom">Custom date range</option>
            </select>
          </label>
          {period === "custom" && <>
            <label>Start date<input type="date" value={customFrom} onChange={(event) => setCustomFrom(event.target.value)} /></label>
            <label>End date<input type="date" value={customTo} onChange={(event) => setCustomTo(event.target.value)} /></label>
          </>}
          <label>Status
            <select value={reportStatus} onChange={(event) => setReportStatus(event.target.value)}>
              <option value="">All statuses</option>
              <option value="New">New · CRM enquiries</option>
              <option value="new">New · job applications</option>
              <option value="Contacted">Contacted</option>
              <option value="Follow-up Required">Follow-up Required</option>
              <option value="Quotation in Progress">Quotation in Progress</option>
              <option value="Quotation Sent">Quotation Sent</option>
              <option value="Negotiation">Negotiation</option>
              <option value="Converted">Converted</option>
              <option value="Lost">Lost</option>
              <option value="Under Review">Under Review</option>
              <option value="Site Assessment">Site Assessment</option>
              <option value="Approved">Approved</option>
              <option value="Rejected">Rejected · CRM enquiries</option>
              <option value="On Hold">On Hold</option>
              <option value="reviewing">Reviewing</option>
              <option value="shortlisted">Shortlisted</option>
              <option value="rejected">Rejected · job applications</option>
              <option value="hired">Hired</option>
            </select>
          </label>
        </div>
        <div className="admin-report-notes">
          <p className="admin-muted-note">Date presets and custom date inputs are interpreted in UTC.</p>
          <p className="admin-muted-note">Select all three categories for an All Enquiries report, or choose specific categories. Each type is exported to its own worksheet with a summary sheet. Contact Us is not listed because the public page has no enquiry form.</p>
        </div>
        {reportError && <p className="admin-report-error" role="alert">{reportError}</p>}
        <button className="admin-primary-button" type="button" disabled={exporting || !selectedTypes.length} onClick={() => void downloadEnquiryReport()}>
          <ArrowDownToLine size={16} />{exporting ? "Preparing Excel report…" : "Download Excel (.xlsx)"}
        </button>
      </> : <p className="admin-muted-note">Detailed enquiry exports are available to Super Admin accounts only.</p>}
    </section>
    <section className="admin-panel">
      <div className="admin-panel-heading"><div><span className="admin-eyebrow">Lead analytics</span><h2>Conversion overview</h2></div><button className="admin-secondary-button" type="button" onClick={onLoad}><RefreshCw size={15} /> Refresh</button></div>
      <div className="admin-report-kpi"><strong>{total ? `${(converted / total * 100).toFixed(1)}%` : "0%"}</strong><span>Conversion rate · converted leads / all recorded leads</span></div>
      <div className="admin-report-bars"><div><span>Shipping leads</span><b>{stats.shippingLeads ?? 0}</b></div><div><span>Franchise applications</span><b>{stats.franchiseLeads ?? 0}</b></div><div><span>Converted / approved</span><b>{converted}</b></div><div><span>Lost / rejected</span><b>{stats.lostLeads ?? 0}</b></div></div>
      <button className="admin-primary-button" type="button" onClick={onExport}><ArrowDownToLine size={16} /> Export filtered leads as CSV</button>
    </section>
    <section className="admin-panel">
      <div className="admin-panel-heading"><div><span className="admin-eyebrow">Score distribution</span><h2>Lead quality</h2></div></div>
      <div className="admin-priority-bars">{["Hot", "Warm", "Cold"].map((item) => { const count = leads.filter((lead) => lead.priority === item).length; return <div key={item}><span>{item}<b>{count}</b></span><i className={`priority-${item.toLowerCase()}`} style={{ width: `${leads.length ? count / leads.length * 100 : 0}%` }} /></div>; })}</div>
      <p className="admin-muted-note">These are calculated scores from actual enquiries and should be used as guidance only.</p>
    </section>
    <section className="admin-panel admin-scoring-settings">
      <div className="admin-panel-heading"><div><span className="admin-eyebrow">Qualification settings</span><h2>Lead scoring weights</h2></div></div>
      <p className="admin-muted-note">Each lead type must total 100 points. Changes apply to new leads; existing scores require an administrator override.</p>
      {hasScoringWeights ? (["shipping", "franchise"] as const).map((type) => {
        const criteria = weights?.[type] ?? {};
        const criteriaEntries = Object.entries(criteria);
        const sum = criteriaEntries.reduce((total, [, value]) => total + Number(value || 0), 0);
        return <div className="admin-score-criteria" key={type}><h3>{type === "shipping" ? "Shipping" : "Franchisee"} · {sum}/100</h3>{criteriaEntries.map(([key, value]) => <label key={key}>{key.replace(/([A-Z])/g, " $1")}<input type="number" min={0} max={100} step={1} value={value} disabled={!canEditScoring} onChange={(event) => updateWeight(type, key, event.target.value)} /></label>)}</div>;
      }) : <p className="admin-muted-note">{weights ? "Scoring criteria are unavailable. Refresh to reload settings before editing." : "Scoring criteria are loading."}</p>}
      {canEditScoring && <button className="admin-primary-button" type="button" disabled={!hasScoringWeights} onClick={onSaveWeights}>Save scoring weights</button>}
    </section>
  </div>;
}

function DepartmentsView({ departments, onCreate, onUpdate, onDelete }: {
  departments: DepartmentRecord[];
  onCreate: (event: FormEvent<HTMLFormElement>) => void;
  onUpdate: (department: DepartmentRecord, changes: Record<string, unknown>) => Promise<boolean>;
  onDelete: (department: DepartmentRecord) => void;
}) {
  return <div className="admin-user-layout">
    <section className="admin-panel">
      <div className="admin-panel-heading"><div><span className="admin-eyebrow">Organization setup</span><h2>Departments</h2></div></div>
      <div className="admin-table-wrap"><table className="admin-table"><thead><tr><th>Department</th><th>Employees</th><th>Status</th><th /></tr></thead><tbody>
        {departments.map((department) => <DepartmentRow key={department.id} department={department} onUpdate={onUpdate} onDelete={onDelete} />)}
      </tbody></table>{!departments.length && <EmptyState text="No departments have been added yet." />}</div>
    </section>
    <section className="admin-panel">
      <div className="admin-panel-heading"><div><span className="admin-eyebrow">Add a team</span><h2>Create department</h2></div></div>
      <form className="admin-form" onSubmit={onCreate}>
        <label>Department name<input name="name" required minLength={2} maxLength={100} /></label>
        <label>Description<textarea name="description" rows={3} maxLength={500} /></label>
        <button className="admin-primary-button" type="submit"><Plus size={16} /> Create department</button>
      </form>
    </section>
  </div>;
}

function DepartmentRow({ department, onUpdate, onDelete }: {
  department: DepartmentRecord;
  onUpdate: (department: DepartmentRecord, changes: Record<string, unknown>) => Promise<boolean>;
  onDelete: (department: DepartmentRecord) => void;
}) {
  const [name, setName] = useState(department.name);
  const [description, setDescription] = useState(department.description ?? "");
  const [status, setStatus] = useState(department.status);
  const [saving, setSaving] = useState(false);
  const save = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (saving) return;
    setSaving(true);
    await onUpdate(department, { name, description: description || null, status });
    setSaving(false);
  };
  return <tr>
    <td colSpan={4}><form className="admin-user-edit" onSubmit={save}>
      <label>Name<input value={name} onChange={(event) => setName(event.target.value)} required minLength={2} maxLength={100} /></label>
      <label>Description<input value={description} onChange={(event) => setDescription(event.target.value)} maxLength={500} /></label>
      <label>Status<select value={status} onChange={(event) => setStatus(event.target.value as DepartmentRecord["status"])}><option value="active">Active</option><option value="inactive">Inactive</option></select></label>
      <span>{department.userCount} employees</span>
      <div className="admin-office-actions"><button className="admin-primary-button" type="submit" disabled={saving}>{saving ? "Saving…" : "Save"}</button><button className="admin-danger-button" type="button" onClick={() => onDelete(department)}>Delete</button></div>
    </form></td>
  </tr>;
}

function RequestRoutingView({ rules, departments, offices, employees, onSave }: {
  rules: RequestRoutingRule[];
  departments: DepartmentRecord[];
  offices: OfficeRecord[];
  employees: AdminUser[];
  onSave: (requestType: RequestRoutingRule["requestType"], rule: RequestRoutingRule) => Promise<boolean>;
}) {
  const requestTypes: Array<{ type: RequestRoutingRule["requestType"]; label: string }> = [
    { type: "quote", label: "Quote requests" },
    { type: "franchise", label: "Franchise applications" },
    { type: "job_application", label: "Job applications" },
  ];
  return <div className="admin-routing-layout">
    <section className="admin-panel admin-routing-intro"><div className="admin-panel-heading"><div><span className="admin-eyebrow">Incoming requests</span><h2>Request routing</h2></div></div>
      <p className="admin-muted-note">Choose the department and branch for each form. Automatic assignment uses only active staff selected for that department; requests stay unassigned if no eligible employee is available.</p>
    </section>
    {requestTypes.map(({ type, label }) => <RequestRoutingEditor key={type} type={type} label={label} rule={rules.find((item) => item.requestType === type)} departments={departments} offices={offices} employees={employees} onSave={onSave} />)}
  </div>;
}

function RequestRoutingEditor({ type, label, rule, departments, offices, employees, onSave }: {
  type: RequestRoutingRule["requestType"];
  label: string;
  rule?: RequestRoutingRule;
  departments: DepartmentRecord[];
  offices: OfficeRecord[];
  employees: AdminUser[];
  onSave: (requestType: RequestRoutingRule["requestType"], rule: RequestRoutingRule) => Promise<boolean>;
}) {
  const initialRule = useMemo<RequestRoutingRule>(() => rule ?? ({
    requestType: type,
    departmentId: departments.find((department) => department.status === "active")?.id ?? "",
    officeId: null,
    assignmentMode: "manual",
    assignmentStrategy: "least_workload",
    eligibleUserIds: [],
    designatedUserId: null,
    lastAssignedUserId: null,
    active: true,
    updatedByUserId: null,
  }), [departments, rule, type]);
  const [draft, setDraft] = useState(initialRule);
  const [saving, setSaving] = useState(false);
  useEffect(() => setDraft(initialRule), [initialRule]);
  const candidates = employees.filter((employee) =>
    employee.departmentId === draft.departmentId && employee.status === "active",
  );
  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (saving || !draft.departmentId) return;
    setSaving(true);
    await onSave(type, draft);
    setSaving(false);
  };
  return <section className="admin-panel admin-routing-panel">
    <div className="admin-panel-heading"><div><span className="admin-eyebrow">Form destination</span><h2>{label}</h2></div></div>
    <form className="admin-form admin-routing-form" onSubmit={submit}>
      <label className="admin-routing-toggle"><input type="checkbox" checked={draft.active} onChange={(event) => setDraft((current) => ({ ...current, active: event.target.checked }))} /> Enable routing</label>
      <label>Department<select required value={draft.departmentId} onChange={(event) => setDraft((current) => ({
        ...current,
        departmentId: event.target.value,
        eligibleUserIds: [],
        designatedUserId: null,
      }))}><option value="">Select department</option>{departments.filter((department) => department.status === "active").map((department) => <option key={department.id} value={department.id}>{department.name}</option>)}</select></label>
      <label>Branch<select value={draft.officeId ?? ""} onChange={(event) => setDraft((current) => ({ ...current, officeId: event.target.value || null }))}><option value="">No specific branch</option>{offices.map((office) => <option key={office.id} value={office.id}>{office.name}{office.city ? ` · ${office.city}` : ""}</option>)}</select></label>
      <label>Assignment<select value={draft.assignmentMode} onChange={(event) => setDraft((current) => ({ ...current, assignmentMode: event.target.value as RequestRoutingRule["assignmentMode"] }))}><option value="manual">Manual assignment</option><option value="automatic">Automatic assignment</option></select></label>
      {draft.assignmentMode === "automatic" && <>
        <label>Assignment strategy<select value={draft.assignmentStrategy} onChange={(event) => setDraft((current) => ({ ...current, assignmentStrategy: event.target.value as RequestRoutingRule["assignmentStrategy"] }))}><option value="round_robin">Round robin</option><option value="least_workload">Least open requests</option><option value="designated_employee">Designated employee</option></select></label>
        <fieldset className="admin-permission-fieldset admin-routing-employees"><legend>Eligible employees</legend>{candidates.map((employee) => <label key={employee.id}><input type="checkbox" checked={draft.eligibleUserIds.includes(employee.id)} onChange={(event) => setDraft((current) => ({
          ...current,
          eligibleUserIds: event.target.checked
            ? [...new Set([...current.eligibleUserIds, employee.id])]
            : current.eligibleUserIds.filter((id) => id !== employee.id),
          designatedUserId: event.target.checked ? current.designatedUserId : current.designatedUserId === employee.id ? null : current.designatedUserId,
        }))} />{employee.name}{employee.employeeId ? ` · ${employee.employeeId}` : ""}</label>)}{!candidates.length && <p className="admin-muted-note">No active staff are assigned to this department.</p>}</fieldset>
        {draft.assignmentStrategy === "designated_employee" && <label>Designated employee<select required value={draft.designatedUserId ?? ""} onChange={(event) => setDraft((current) => ({ ...current, designatedUserId: event.target.value || null }))}><option value="">Select an eligible employee</option>{candidates.filter((employee) => draft.eligibleUserIds.includes(employee.id)).map((employee) => <option key={employee.id} value={employee.id}>{employee.name}</option>)}</select></label>}
      </>}
      <button className="admin-primary-button admin-routing-submit" type="submit" disabled={saving || !draft.departmentId}>{saving ? "Saving…" : "Save routing"}</button>
    </form>
  </section>;
}

function UsersView({ users, roles, departments, offices, currentUserId, onCreate, onUpdate, onDelete, onReset }: {
  users: AdminUser[];
  roles: AdminRoleRecord[];
  departments: DepartmentRecord[];
  offices: OfficeRecord[];
  currentUserId: string;
  onCreate: (event: FormEvent<HTMLFormElement>) => void;
  onUpdate: (user: AdminUser, changes: Record<string, unknown>) => Promise<boolean>;
  onDelete: (user: AdminUser) => void;
  onReset: (user: AdminUser) => void;
}) {
  const roleName = (key: string) => roles.find((role) => role.key === key)?.name ?? key;
  const sortedUsers = [...users].sort((left, right) =>
    Number(right.isSuperAdmin) - Number(left.isSuperAdmin) ||
    (left.isSuperAdmin ? 0 : roleName(left.adminRoleKey).localeCompare(roleName(right.adminRoleKey))) ||
    left.name.localeCompare(right.name),
  );
  return <div className="admin-user-layout">
    <section className="admin-panel">
      <div className="admin-panel-heading"><div><span className="admin-eyebrow">Access control</span><h2>Admin users</h2></div></div>
      <div className="admin-table-wrap"><table className="admin-table"><thead><tr><th>User</th><th>Access role</th><th>Account</th><th>Actions</th></tr></thead><tbody>{sortedUsers.map((item) => <AdminUserRow
        key={item.id}
        item={item}
        roles={roles}
        departments={departments}
        offices={offices}
        currentUserId={currentUserId}
        roleName={roleName(item.adminRoleKey)}
        onUpdate={onUpdate}
        onDelete={onDelete}
        onReset={onReset}
      />)}</tbody></table></div>
    </section>
    <section className="admin-panel">
      <div className="admin-panel-heading"><div><span className="admin-eyebrow">Staff lifecycle</span><h2>Create account</h2></div></div>
      <form className="admin-form" onSubmit={onCreate}>
        <label>Full name<input name="name" required minLength={2} maxLength={120} /></label>
        <label>Email<input name="email" type="email" required maxLength={254} /></label>
        <AdminPasswordField name="password" label="Temporary password" required minLength={12} autoComplete="new-password" />
        <small>Use at least 12 characters. Share credentials securely.</small>
        <label>Access role<select name="adminRoleKey" required>{roles.filter((role) => role.key !== "super_admin").map((role) => <option key={role.key} value={role.key}>{role.name}</option>)}</select></label>
        <label>Account class<select name="role"><option value="staff">Staff</option><option value="admin">Admin</option></select></label>
        <label>Employee ID<input name="employeeId" maxLength={80} placeholder="Generated automatically for Employee accounts" /></label>
        <label>Department<select name="departmentId" defaultValue=""><option value="">No department</option>{departments.filter((department) => department.status === "active").map((department) => <option key={department.id} value={department.id}>{department.name}</option>)}</select></label>
        <label>Branch<select name="officeId" defaultValue=""><option value="">No branch</option>{offices.map((office) => <option key={office.id} value={office.id}>{office.name}{office.city ? ` · ${office.city}` : ""}</option>)}</select></label>
        <label>Designation<input name="designation" maxLength={120} /></label>
        <label>Mobile<input name="mobile" maxLength={25} /></label>
        <button className="admin-primary-button" type="submit"><Plus size={16} /> Create user</button>
      </form>
    </section>
  </div>;
}

function AdminUserRow({ item, roles, departments, offices, currentUserId, roleName, onUpdate, onDelete, onReset }: {
  item: AdminUser;
  roles: AdminRoleRecord[];
  departments: DepartmentRecord[];
  offices: OfficeRecord[];
  currentUserId: string;
  roleName: string;
  onUpdate: (user: AdminUser, changes: Record<string, unknown>) => Promise<boolean>;
  onDelete: (user: AdminUser) => void;
  onReset: (user: AdminUser) => void;
}) {
  const [editing, setEditing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [draft, setDraft] = useState({
    name: item.name,
    email: item.email,
    departmentId: item.departmentId ?? "",
    officeId: item.officeId ?? "",
    designation: item.designation ?? "",
    mobile: item.mobile ?? "",
    adminRoleKey: item.adminRoleKey,
    role: item.role,
  });
  const updateDraft = (field: keyof typeof draft, value: string) => setDraft((current) => ({ ...current, [field]: value }));
  const save = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (saving || item.isSuperAdmin) return;
    setSaving(true);
    const updated = await onUpdate(item, {
      name: draft.name,
      email: draft.email,
      departmentId: draft.departmentId || null,
      officeId: draft.officeId || null,
      designation: draft.designation || null,
      mobile: draft.mobile || null,
      adminRoleKey: draft.adminRoleKey,
      role: draft.role,
    });
    setSaving(false);
    if (updated) setEditing(false);
  };

  return <>
    <tr key={item.id}>
      <td>
        <strong className={item.isSuperAdmin ? "admin-user-name is-super-admin" : "admin-user-name"}>
          {item.isSuperAdmin && <Shield size={14} aria-hidden="true" />}
          {item.name}
          {item.isSuperAdmin && <span className="admin-super-admin-badge">Super Admin</span>}
        </strong>
        <small>{item.email}{item.employeeId ? ` · ${item.employeeId}` : ""}{item.department ? ` · ${item.department}` : ""}</small>
      </td>
      <td>{roleName}</td>
      <td>{item.status === "deleted" ? "Deleted" : item.status}</td>
      <td><div className="admin-user-actions">
        {!item.isSuperAdmin && item.status !== "deleted" && <>
          <button className="admin-secondary-button" type="button" onClick={() => setEditing((current) => !current)}>{editing ? "Cancel edit" : "Edit"}</button>
          <button className="admin-secondary-button" type="button" onClick={() => onReset(item)}>Reset password</button>
          <button className="admin-secondary-button" type="button" onClick={() => void onUpdate(item, { status: item.status === "active" ? "disabled" : "active" })}>{item.status === "active" ? "Disable" : "Enable"}</button>
          <button className="admin-danger-button" type="button" disabled={item.id === currentUserId} onClick={() => onDelete(item)}>{item.id === currentUserId ? "Your account" : "Delete user"}</button>
        </>}
        {item.status === "deleted" && <span className="admin-muted-note">Soft-deleted; audit history retained</span>}
      </div></td>
    </tr>
    {editing && <tr key={`${item.id}-edit`} className="admin-user-edit-row"><td colSpan={4}>
      <form className="admin-user-edit" onSubmit={save}>
        <label>Full name<input value={draft.name} onChange={(event) => updateDraft("name", event.target.value)} required minLength={2} maxLength={120} /></label>
        <label>Email<input type="email" value={draft.email} onChange={(event) => updateDraft("email", event.target.value)} required maxLength={254} /></label>
        <label>Department<select value={draft.departmentId} onChange={(event) => updateDraft("departmentId", event.target.value)}><option value="">No department</option>{departments.filter((department) => department.status === "active").map((department) => <option key={department.id} value={department.id}>{department.name}</option>)}</select></label>
        <label>Branch<select value={draft.officeId} onChange={(event) => updateDraft("officeId", event.target.value)}><option value="">No branch</option>{offices.map((office) => <option key={office.id} value={office.id}>{office.name}{office.city ? ` · ${office.city}` : ""}</option>)}</select></label>
        <label>Designation<input value={draft.designation} onChange={(event) => updateDraft("designation", event.target.value)} maxLength={120} /></label>
        <label>Mobile<input value={draft.mobile} onChange={(event) => updateDraft("mobile", event.target.value)} maxLength={25} /></label>
        <label>Access role<select value={draft.adminRoleKey} onChange={(event) => updateDraft("adminRoleKey", event.target.value)} required>{roles.filter((role) => role.key !== "super_admin").map((role) => <option key={role.key} value={role.key}>{role.name}</option>)}</select></label>
        <label>Account class<select value={draft.role} onChange={(event) => setDraft((current) => ({ ...current, role: event.target.value === "admin" ? "admin" : "staff" }))}><option value="staff">Staff</option><option value="admin">Admin</option></select></label>
        <div className="admin-office-actions"><button className="admin-primary-button" type="submit" disabled={saving}>{saving ? "Saving…" : "Save changes"}</button><button className="admin-secondary-button" type="button" disabled={saving} onClick={() => setEditing(false)}>Cancel</button></div>
      </form>
    </td></tr>}
  </>;
}

function RolesView({ roles, permissions, onCreate, onUpdate, onDelete }: {
  roles: AdminRoleRecord[];
  permissions: string[];
  onCreate: (event: FormEvent<HTMLFormElement>) => void;
  onUpdate: (role: AdminRoleRecord, changes: Record<string, unknown>) => void;
  onDelete: (role: AdminRoleRecord) => void;
}) {
  return <div className="admin-office-layout">
    <section className="admin-panel">
      <div className="admin-panel-heading"><div><span className="admin-eyebrow">Role-based access</span><h2>Roles & permissions</h2></div></div>
      <div className="admin-office-list">{roles.map((role) => <RoleEditor key={role.key} role={role} permissions={permissions} onSave={(changes) => onUpdate(role, changes)} onDelete={() => onDelete(role)} />)}</div>
    </section>
    <section className="admin-panel">
      <div className="admin-panel-heading"><div><span className="admin-eyebrow">Custom role</span><h2>Create role</h2></div></div>
      <form className="admin-form" onSubmit={onCreate}>
        <label>Role key<input name="key" required pattern="[a-z][a-z0-9_]{1,39}" maxLength={40} /></label>
        <label>Display name<input name="name" required minLength={2} maxLength={80} /></label>
        <fieldset className="admin-permission-grid"><legend>Permissions</legend>{permissions.map((permission) => <label key={permission}><input type="checkbox" name="permissions" value={permission} />{permission}</label>)}</fieldset>
        <button className="admin-primary-button" type="submit"><Plus size={16} /> Create role</button>
      </form>
    </section>
  </div>;
}

function RoleEditor({ role, permissions, onSave, onDelete }: {
  role: AdminRoleRecord;
  permissions: string[];
  onSave: (changes: { permissions: string[] }) => void;
  onDelete: () => void;
}) {
  const [selected, setSelected] = useState(role.permissions);
  return <details className="admin-office-item">
    <summary><span><strong>{role.name}</strong><small>{role.key} · {role.isSystem ? "System role" : "Custom role"}</small></span><ChevronDown size={16} /></summary>
    <div className="admin-office-edit">
      <fieldset className="admin-permission-grid"><legend>Permissions</legend>{permissions.map((permission) => <label key={permission}><input type="checkbox" checked={selected.includes(permission)} disabled={role.isSystem} onChange={(event) => setSelected((current) => event.target.checked ? [...current, permission] : current.filter((value) => value !== permission))} />{permission}</label>)}</fieldset>
      {!role.isSystem && <div className="admin-office-actions"><button type="button" className="admin-primary-button" onClick={() => onSave({ permissions: selected })}>Save permissions</button><button type="button" className="admin-secondary-button" onClick={onDelete}>Delete role</button></div>}
    </div>
  </details>;
}

function OfficesView({ offices, onImport, onCreate, onUpdate, onDelete }: {
  offices: OfficeRecord[];
  onImport: () => void;
  onCreate: (event: FormEvent<HTMLFormElement>) => void;
  onUpdate: (office: OfficeRecord, changes: Record<string, unknown>) => void;
  onDelete: (office: OfficeRecord) => void;
}) {
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);
  const pageSize = 7;
  const normalizedSearch = search.trim().toLowerCase();
  const filteredOffices = offices.filter((office) => [
    office.name, office.branchCode, office.city, office.state, office.franchisee,
  ].some((value) => value?.toLowerCase().includes(normalizedSearch)));
  const pageCount = Math.max(1, Math.ceil(filteredOffices.length / pageSize));
  const currentPage = Math.min(page, pageCount);
  const pageStart = (currentPage - 1) * pageSize;
  const pageOffices = filteredOffices.slice(pageStart, pageStart + pageSize);
  const visiblePageCount = Math.min(3, pageCount);
  const visiblePageStart = Math.max(1, Math.min(currentPage - 1, pageCount - visiblePageCount + 1));
  const pageNumbers = Array.from({ length: visiblePageCount }, (_, index) => visiblePageStart + index);
  useEffect(() => {
    setPage((current) => Math.min(current, pageCount));
  }, [pageCount]);
  const editOffice = (event: FormEvent<HTMLFormElement>, office: OfficeRecord) => {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const changes: Record<string, unknown> = Object.fromEntries(data.entries());
    changes.published = data.get("published") === "on";
    onUpdate(office, changes);
  };
  return <div className="admin-office-layout">
    <section className="admin-panel">
      <div className="admin-panel-heading">
        <div><span className="admin-eyebrow">Office management</span><h2>Directory records <small>{offices.length}</small></h2></div>
        {!offices.length && <button className="admin-secondary-button" type="button" onClick={onImport}><Building2 size={15} /> Import current directory</button>}
      </div>
      <label className="admin-office-search"><Search size={16} aria-hidden="true" /><input value={search} onChange={(event) => { setSearch(event.target.value); setPage(1); }} placeholder="Search branch name, code, city, state or franchisee" aria-label="Search office directory" /></label>
      <div className="admin-office-list">{pageOffices.map((office) => <details className="admin-office-item" key={office.id}>
        <summary><span><strong>{office.name}</strong><small>Branch code: {office.branchCode || "Not set"} · {office.area} · {office.city}, {office.state}</small></span><span className={`admin-office-state${office.published ? " is-published" : ""}`}>{office.published ? "Published" : "Hidden"}</span><ChevronDown size={16} /></summary>
        <form className="admin-office-edit" onSubmit={(event) => editOffice(event, office)}>
          <label>Branch code<input name="branchCode" defaultValue={office.branchCode ?? ""} maxLength={20} /></label>
          <label>Office name<input name="name" defaultValue={office.name} required minLength={2} maxLength={160} /></label>
          <label>Franchisee<input name="franchisee" defaultValue={office.franchisee ?? ""} maxLength={160} /></label>
          <label>Area<input name="area" defaultValue={office.area} required minLength={2} maxLength={160} /></label>
          <label>City<input name="city" defaultValue={office.city} required minLength={2} maxLength={100} /></label>
          <label>State<input name="state" defaultValue={office.state} required minLength={2} maxLength={100} /></label>
          <label>PIN code<input name="pincode" defaultValue={office.pincode} required minLength={3} maxLength={12} /></label>
          <label>Phone<input name="phone" defaultValue={office.phone ?? ""} maxLength={25} /></label>
          <label>Landline<input name="landline" defaultValue={office.landline ?? ""} maxLength={25} /></label>
          <label>Email<input name="email" type="email" defaultValue={office.email ?? ""} maxLength={254} /></label>
          <label>Map link<input name="mapLink" type="url" defaultValue={office.mapLink ?? ""} maxLength={1000} /></label>
          <label>Business hours<input name="businessHours" defaultValue={office.businessHours ?? ""} maxLength={200} /></label>
          <label className="admin-office-published"><input name="published" type="checkbox" defaultChecked={office.published} /> Published on public directory</label>
          <label className="admin-office-address">Address<textarea name="address" defaultValue={office.address} required minLength={5} maxLength={1000} rows={3} /></label>
          <div className="admin-office-actions"><button type="submit" className="admin-primary-button">Save changes</button><button type="button" className="admin-secondary-button" onClick={(event) => event.currentTarget.closest("form")?.reset()}>Cancel changes</button><button type="button" className="admin-danger-button" onClick={() => onDelete(office)}>Delete office</button></div>
        </form>
      </details>)}{offices.length > 0 && !filteredOffices.length && <EmptyState text="No office records match this search." />}{!offices.length && <EmptyState text="No managed office records yet. Import the current directory or add an office." />}</div>
      {filteredOffices.length > 0 && <nav className="admin-office-pagination" aria-label="Branch directory pages">
        <div className="admin-office-page-controls">
          <button className="admin-secondary-button" type="button" disabled={currentPage === 1} onClick={() => setPage(currentPage - 1)}>Previous</button>
          {pageNumbers.map((pageNumber) => <button
            key={pageNumber}
            className={`admin-office-page-number${currentPage === pageNumber ? " is-active" : ""}`}
            type="button"
            aria-label={`Go to page ${pageNumber}`}
            aria-current={currentPage === pageNumber ? "page" : undefined}
            onClick={() => setPage(pageNumber)}
          >{pageNumber}</button>)}
          <button className="admin-secondary-button" type="button" disabled={currentPage === pageCount} onClick={() => setPage(currentPage + 1)}>Next</button>
        </div>
      </nav>}
    </section>
    <section className="admin-panel admin-office-create-panel"><div className="admin-panel-heading"><div><span className="admin-eyebrow">Add location</span><h2>New office record</h2></div></div><form className="admin-form admin-office-create-form" onSubmit={onCreate}>
      <label>Branch code<input name="branchCode" maxLength={20} /></label>
      <label>Office name<input name="name" required minLength={2} maxLength={160} /></label>
      <label>Franchisee<input name="franchisee" maxLength={160} /></label>
      <label className="admin-office-create-address">Address<textarea name="address" required minLength={5} maxLength={1000} rows={3} /></label>
      <label>State<input name="state" required minLength={2} maxLength={100} /></label>
      <label>City<input name="city" required minLength={2} maxLength={100} /></label>
      <label>Area<input name="area" required minLength={2} maxLength={160} /></label>
      <label>PIN code<input name="pincode" required minLength={3} maxLength={12} /></label>
      <label>Phone<input name="phone" maxLength={25} /></label>
      <label>Landline<input name="landline" maxLength={25} /></label>
      <label>Email<input name="email" type="email" maxLength={254} /></label>
      <label>Map link<input name="mapLink" type="url" maxLength={1000} /></label>
      <label>Business hours<input name="businessHours" maxLength={200} /></label>
      <label className="admin-office-published"><input name="published" type="checkbox" /> Publish on public directory</label>
      <button className="admin-primary-button" type="submit"><Plus size={16} /> Add office</button>
    </form></section>
  </div>;
}

function WebsiteSeoView(props: {
  pages: SeoPage[];
  busy: boolean;
  onChange: (path: string, field: "title" | "description", value: string) => void;
  onSave: (event: FormEvent<HTMLFormElement>) => void;
}) {
  return <section className="admin-panel">
    <div className="admin-panel-heading">
      <div><span className="admin-eyebrow">Super Admin only</span><h2>Public page titles & descriptions</h2></div>
      <span>{props.pages.length} pages</span>
    </div>
    <p className="admin-muted-note">These values update each page’s browser title, search description, and social preview metadata. Public pages keep their built-in defaults if no saved settings are available.</p>
    <form className="admin-form" onSubmit={props.onSave}>
      <div className="admin-office-list">{props.pages.map((page, index) => <details className="admin-office-item" key={page.path} open={index === 0}>
        <summary><span><strong>{page.path === "/" ? "Home" : page.path.slice(1).replaceAll("-", " ")}</strong><small>{page.path}</small></span><ChevronDown size={16} /></summary>
        <div className="admin-office-edit">
          <label>Page title<input required maxLength={120} value={page.title} onChange={(event) => props.onChange(page.path, "title", event.target.value)} /></label>
          <label>Search and social description<textarea required minLength={10} maxLength={320} rows={3} value={page.description} onChange={(event) => props.onChange(page.path, "description", event.target.value)} /></label>
        </div>
      </details>)}</div>
      <button className="admin-primary-button" type="submit" disabled={props.busy}>Save page metadata</button>
    </form>
  </section>;
}

function SystemAdministrationView(props: {
  health: SystemHealth | null;
  maintenance: MaintenanceSettings | null;
  maintenanceDraft: { enabled: boolean; message: string; durationMinutes: string; contactInfo: string };
  maintenancePassword: string;
  history: MaintenanceHistoryItem[];
  errors: WebsiteError[];
  errorFilters: { search: string; severity: string; status: string; from: string; to: string };
  onDraftChange: (draft: SystemAdministrationViewProps["maintenanceDraft"]) => void;
  onPasswordChange: (password: string) => void;
  onSaveMaintenance: (event: FormEvent<HTMLFormElement>) => void;
  onApplyErrorFilters: (filters: SystemAdministrationViewProps["errorFilters"]) => void;
  onResolveError: (id: string, resolution: string) => Promise<void>;
  onManageRoles: () => void;
  accountOverview: {
    managedAccounts: number;
    activeAccounts: number;
    inactiveAccounts: number;
    administratorAccounts: number;
    departments: number;
    branches: number;
  };
}) {
  const [filterDraft, setFilterDraft] = useState(props.errorFilters);
  const [resolvingId, setResolvingId] = useState("");
  const [resolution, setResolution] = useState("");
  const overviewCards = [
    { label: "Managed accounts", value: props.accountOverview.managedAccounts, detail: "Admin and staff accounts", Icon: UserRound },
    { label: "Active accounts", value: props.accountOverview.activeAccounts, detail: "Currently enabled", Icon: UserRound },
    { label: "Inactive accounts", value: props.accountOverview.inactiveAccounts, detail: "Not currently active", Icon: UserRound },
    { label: "Administrator accounts", value: props.accountOverview.administratorAccounts, detail: "Accounts with admin role", Icon: Shield },
    { label: "Departments", value: props.accountOverview.departments, detail: "Configured departments", Icon: Building2 },
    { label: "Branches", value: props.accountOverview.branches, detail: "Configured office locations", Icon: GitBranch },
  ];
  const healthCards = [
    { label: "Website API", status: props.health?.api.status ?? "unknown", detail: props.health ? `${props.health.api.responseTimeMs} ms response · ${formatUptime(props.health.api.uptimeSeconds)}` : "Checking service status", Icon: Server },
    { label: "Admin portal", status: props.health?.adminPortal.status ?? "unknown", detail: props.health?.adminPortal.status === "online" ? "Current admin session is active." : "Admin portal status is unknown.", Icon: Shield },
    { label: "Database", status: props.health?.database.status ?? "unknown", detail: props.health?.database.message ?? "Database status is unknown.", Icon: Database },
    { label: "Public site", status: props.health?.maintenance.status === "enabled" ? "maintenance" : props.health?.maintenance.status ?? "unknown", detail: props.health?.maintenance.status === "enabled" ? "Maintenance mode is active." : "Public pages are available.", Icon: Wrench },
    { label: "Backups", status: props.health?.backups.status ?? "unknown", detail: props.health?.backups.message ?? "Backup status is unavailable.", Icon: Database },
    { label: "External monitoring", status: props.health?.externalMonitoring.status ?? "unknown", detail: props.health?.externalMonitoring.message ?? "External monitoring status is unavailable.", Icon: Server },
  ];

  const submitResolution = (event: FormEvent<HTMLFormElement>, errorId: string) => {
    event.preventDefault();
    void props.onResolveError(errorId, resolution);
    setResolvingId("");
    setResolution("");
  };

  return <div className="admin-system-layout">
    <section className="admin-panel">
      <div className="admin-panel-heading">
        <div><span className="admin-eyebrow">Super Admin only</span><h2>Master Control Centre</h2></div>
        <span className="admin-muted-note">Account and organization overview</span>
      </div>
      <div className="admin-system-health-grid">
        {overviewCards.map(({ label, value, detail, Icon }) => <article className="admin-system-health-card" key={label}>
          <span className="admin-system-health-icon"><Icon size={17} aria-hidden="true" /></span>
          <span><small>{label}</small><strong>{value.toLocaleString()}</strong><p>{detail}</p></span>
        </article>)}
        {[
          ["Active sessions", "No persistent admin-session inventory is available."],
          ["Failed logins", "General admin login failures are not currently recorded."],
          ["Pending approvals", "No central approval workflow is configured."],
        ].map(([label, detail]) => <article className="admin-system-health-card is-unknown" key={label}>
          <span className="admin-system-health-icon"><Shield size={17} aria-hidden="true" /></span>
          <span><small>{label}</small><strong>Unavailable</strong><p>{detail}</p></span>
        </article>)}
      </div>
    </section>
    <section className="admin-panel">
      <div className="admin-panel-heading">
        <div><span className="admin-eyebrow">Super Admin only</span><h2>System health</h2></div>
        <span className="admin-muted-note">{props.health ? `Checked ${formatDate(props.health.checkedAt)}` : "Health status loading"}</span>
      </div>
      <div className="admin-system-health-grid">
        {healthCards.map(({ label, status, detail, Icon }) => <article className={`admin-system-health-card is-${status.replaceAll("_", "-")}`} key={label}>
          <span className="admin-system-health-icon"><Icon size={17} /></span>
          <span><small>{label}</small><strong>{status.replaceAll("_", " ")}</strong><p>{detail}</p></span>
        </article>)}
      </div>
      <div className="admin-system-integrations is-single">
        <p><strong>Recent website errors</strong><span>{props.health?.recentErrors24Hours == null ? "Unknown" : `${props.health.recentErrors24Hours} in the last 24 hours`}{props.health?.openWebsiteErrors != null ? ` · ${props.health.openWebsiteErrors} open` : ""}</span></p>
      </div>
    </section>

    <div className="admin-system-columns">
      <section className="admin-panel">
        <div className="admin-panel-heading"><div><span className="admin-eyebrow">Public site availability</span><h2>Maintenance controls</h2></div><span className={`admin-maintenance-state${props.maintenance?.enabled ? " is-enabled" : ""}`}>{props.maintenance?.enabled ? "Enabled" : "Disabled"}</span></div>
        <form className="admin-form" onSubmit={props.onSaveMaintenance}>
          <label className="admin-maintenance-toggle"><input type="checkbox" checked={props.maintenanceDraft.enabled} onChange={(event) => props.onDraftChange({ ...props.maintenanceDraft, enabled: event.target.checked })} /> Enable maintenance mode for public pages and APIs</label>
          <label>Public maintenance message<textarea rows={3} minLength={props.maintenanceDraft.enabled ? 10 : 0} maxLength={500} required={props.maintenanceDraft.enabled} value={props.maintenanceDraft.message} onChange={(event) => props.onDraftChange({ ...props.maintenanceDraft, message: event.target.value })} placeholder="Explain what visitors can expect." /></label>
          <label>Estimated duration in minutes<input type="number" min={5} max={10080} value={props.maintenanceDraft.durationMinutes} onChange={(event) => props.onDraftChange({ ...props.maintenanceDraft, durationMinutes: event.target.value })} placeholder="Optional" /></label>
          <label>Public contact information<input maxLength={200} value={props.maintenanceDraft.contactInfo} onChange={(event) => props.onDraftChange({ ...props.maintenanceDraft, contactInfo: event.target.value })} placeholder="Optional support email or phone" /></label>
          <label>Your current password<input type="password" autoComplete="current-password" required value={props.maintenancePassword} onChange={(event) => props.onPasswordChange(event.target.value)} /></label>
          <p className="admin-muted-note">Public requests receive HTTP 503 with Retry-After. Admin access and health checks remain available. Changes are audited.</p>
          <button className="admin-primary-button" type="submit">{props.maintenanceDraft.enabled ? "Enable maintenance" : "Save settings / disable maintenance"}</button>
        </form>
      </section>

      <section className="admin-panel">
        <div className="admin-panel-heading"><div><span className="admin-eyebrow">Audit history</span><h2>Maintenance changes</h2></div></div>
        <div className="admin-table-wrap"><table className="admin-table"><thead><tr><th>Action</th><th>Administrator</th><th>Result</th><th>Time</th></tr></thead><tbody>
          {props.history.map((item) => <tr key={item.id}><td><strong>{item.action.replaceAll(".", " ")}</strong><small>{item.description}</small></td><td>{item.userName}</td><td>{item.result}</td><td>{formatDate(item.createdAt)}</td></tr>)}
        </tbody></table>{!props.history.length && <EmptyState text="No maintenance changes have been recorded." />}</div>
      </section>
    </div>

    <section className="admin-panel">
      <div className="admin-panel-heading"><div><span className="admin-eyebrow">Monitoring</span><h2>Website error logs <small>{props.errors.length}</small></h2></div></div>
      <div className="admin-system-error-filters">
        <label>Search<input value={filterDraft.search} maxLength={80} onChange={(event) => setFilterDraft({ ...filterDraft, search: event.target.value })} placeholder="Message or route" /></label>
        <label>Severity<select value={filterDraft.severity} onChange={(event) => setFilterDraft({ ...filterDraft, severity: event.target.value })}><option value="">All severities</option><option value="critical">Critical</option><option value="high">High</option><option value="medium">Medium</option><option value="low">Low</option></select></label>
        <label>Status<select value={filterDraft.status} onChange={(event) => setFilterDraft({ ...filterDraft, status: event.target.value })}><option value="open">Open</option><option value="resolved">Resolved</option><option value="all">All</option></select></label>
        <label>From<input type="date" value={filterDraft.from} onChange={(event) => setFilterDraft({ ...filterDraft, from: event.target.value })} /></label>
        <label>To<input type="date" value={filterDraft.to} onChange={(event) => setFilterDraft({ ...filterDraft, to: event.target.value })} /></label>
        <button className="admin-secondary-button" type="button" onClick={() => props.onApplyErrorFilters(filterDraft)}>Apply filters</button>
      </div>
      <div className="admin-table-wrap"><table className="admin-table"><thead><tr><th>Time</th><th>Severity</th><th>Category / route</th><th>Message</th><th>Status</th></tr></thead><tbody>
        {props.errors.map((item) => <tr key={item.id}>
          <td>{formatDate(item.createdAt)}{item.requestId && <small>Ref: {item.requestId}</small>}</td>
          <td><span className={`admin-error-severity is-${item.severity}`}>{item.severity}</span></td>
          <td>{item.category}<small>{item.route}{item.statusCode ? ` · HTTP ${item.statusCode}` : ""}</small></td>
          <td>{item.message}{item.resolution && <small>Resolution: {item.resolution}</small>}</td>
          <td>{item.resolvedAt ? <span>Resolved {formatDate(item.resolvedAt)}</span> : resolvingId === item.id ? <form className="admin-error-resolution" onSubmit={(event) => submitResolution(event, item.id)}><input required minLength={3} maxLength={500} value={resolution} onChange={(event) => setResolution(event.target.value)} aria-label="Resolution note" placeholder="Resolution note" /><button className="admin-secondary-button" type="submit">Save</button></form> : <button className="admin-secondary-button" type="button" onClick={() => { setResolvingId(item.id); setResolution(""); }}>Resolve</button>}</td>
        </tr>)}
      </tbody></table>{!props.errors.length && <EmptyState text="No errors match these filters." />}</div>
      <div className="admin-system-footer"><span>Only sanitized messages and normalized routes are retained.</span><button className="admin-secondary-button" type="button" onClick={props.onManageRoles}>Manage roles and permissions</button></div>
    </section>
  </div>;
}

type SystemAdministrationViewProps = Parameters<typeof SystemAdministrationView>[0];

function ActivityView({ activity, compact = false }: { activity: DashboardData["recentActivity"]; compact?: boolean }) {
  return <div className={`admin-activity-list${compact ? " is-compact" : ""}`}>{activity.map((item) => <article key={item.id}><span className="admin-activity-icon"><Activity size={15} /></span><div><strong>{item.description || item.action}</strong><small>{item.userName ?? "System"} · {item.entityType ?? "admin"} · {item.action} · {item.result ?? "success"} · {formatDate(item.createdAt)}</small></div></article>)}{!activity.length && <EmptyState text="No admin activity has been recorded yet." />}</div>;
}

function NotificationsView({ notifications, onRead }: { notifications: AdminNotification[]; onRead: (item: AdminNotification) => void }) {
  return <section className="admin-panel"><div className="admin-panel-heading"><div><span className="admin-eyebrow">Updates</span><h2>Notifications <small>{notifications.filter((item) => !item.readAt).length} unread</small></h2></div></div><div className="admin-notification-list">{notifications.map((item) => <article key={item.id} className={!item.readAt ? "is-unread" : ""}><span className="admin-activity-icon"><Bell size={15} /></span><div><strong>{item.title}</strong>{item.body && <p>{item.body}</p>}<small>{formatDate(item.createdAt)}</small></div>{!item.readAt && <button className="admin-secondary-button" type="button" onClick={() => onRead(item)}>Mark read</button>}</article>)}{!notifications.length && <EmptyState text="You’re all caught up." />}</div></section>;
}

function LeadDetailsDialog({ lead, users, canOverrideScore, canAssign, onClose, onAssign, onUpdated }: {
  lead: Lead;
  users: Assignee[];
  canOverrideScore: boolean;
  canAssign: boolean;
  onClose: () => void;
  onAssign: (id: string) => void;
  onUpdated: () => void;
}) {
  const [note, setNote] = useState("");
  const [reason, setReason] = useState("");
  const [score, setScore] = useState(String(lead.score));
  const [history, setHistory] = useState<{
    interactions: Array<{ id: string; action?: string; description?: string | null; details?: { note?: string }; createdAt: string }>;
    scores: Array<{ id: string; score: number; priority: string; overrideReason: string | null; createdAt: string }>;
    assignments: Array<{
      id: string;
      previousAssigneeName: string | null;
      assigneeName: string | null;
      source: string;
      createdAt: string;
    }>;
  }>({ interactions: [], scores: [], assignments: [] });
  const [historyLoading, setHistoryLoading] = useState(true);
  const [historyLoadError, setHistoryLoadError] = useState("");
  const [historyRetry, setHistoryRetry] = useState(0);
  const [dialogError, setDialogError] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const details = Object.entries(lead.details).filter(([, value]) => value != null && value !== "");
  useEffect(() => {
    let active = true;
    setHistoryLoading(true);
    setHistoryLoadError("");
    void apiRequest<typeof history>(`/api/admin/leads/${lead.type}/${lead.id}/history`)
      .then((data) => { if (active) setHistory(data); })
      .catch((loadError: unknown) => { if (active) setHistoryLoadError(loadError instanceof Error ? loadError.message : "Unable to load lead history."); })
      .finally(() => { if (active) setHistoryLoading(false); });
    return () => { active = false; };
  }, [lead.id, lead.type, historyRetry]);

  const addNote = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setSubmitting(true);
    setDialogError("");
    try {
      await apiRequest(`/api/admin/leads/${lead.type}/${lead.id}/notes`, { method: "POST", body: JSON.stringify({ note }) });
      setNote("");
      const data = await apiRequest<typeof history>(`/api/admin/leads/${lead.type}/${lead.id}/history`);
      setHistory(data);
      setHistoryLoadError("");
    } catch (submitError) {
      setDialogError(submitError instanceof Error ? submitError.message : "Unable to add this note.");
    } finally {
      setSubmitting(false);
    }
  };

  const overrideScore = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setSubmitting(true);
    setDialogError("");
    try {
      await apiRequest(`/api/admin/leads/${lead.type}/${lead.id}/score-override`, {
        method: "POST",
        body: JSON.stringify({ score: Number(score), reason }),
      });
      setReason("");
      const data = await apiRequest<typeof history>(`/api/admin/leads/${lead.type}/${lead.id}/history`);
      setHistory(data);
      setHistoryLoadError("");
      onUpdated();
    } catch (submitError) {
      setDialogError(submitError instanceof Error ? submitError.message : "Unable to override the lead score.");
    } finally {
      setSubmitting(false);
    }
  };

  return <div className="admin-dialog-scrim" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}><section className="admin-lead-dialog" role="dialog" aria-modal="true" aria-labelledby="admin-lead-title"><button type="button" className="admin-icon-button admin-dialog-close" onClick={onClose} aria-label="Close"><X size={18} /></button><span className="admin-eyebrow">{leadTypeLabel(lead.type)} lead · {lead.priority} ({lead.score})</span><h2 id="admin-lead-title">{lead.name}</h2><p>{lead.company || "Individual enquiry"} · {formatDate(lead.submittedAt)}</p><div className="admin-lead-contact"><a href={`mailto:${lead.email}`}>{lead.email}</a><a href={`tel:${lead.phone}`}>{lead.phone}</a></div>{canAssign && <label className="admin-inline-label">Assigned to<select value={lead.assignedUserId ?? ""} onChange={(event) => onAssign(event.target.value)}><option value="">Unassigned</option>{users.filter((item) => item.status === "active").map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}</select></label>}<h3>Submission details</h3><dl>{details.map(([key, value]) => <div key={key}><dt>{key.replace(/([A-Z])/g, " $1")}</dt><dd>{String(value)}</dd></div>)}</dl>
    <h3>Internal notes</h3>{dialogError && <p className="admin-error" role="alert">{dialogError}</p>}{historyLoadError && <div className="admin-load-error" role="alert"><CircleAlert size={18} aria-hidden="true" /><span>{historyLoadError}</span><button className="admin-secondary-button" type="button" onClick={() => { setHistoryLoading(true); setHistoryRetry((current) => current + 1); }}>Retry history</button></div>}<form className="admin-note-form" onSubmit={addNote}><textarea value={note} onChange={(event) => setNote(event.target.value)} rows={3} minLength={2} maxLength={2000} required placeholder="Add an internal note for the team" /><button className="admin-secondary-button" type="submit" disabled={submitting}>Add note</button></form><div className="admin-lead-history" aria-busy={historyLoading}>{historyLoading ? <div className="admin-skeleton-fields" role="status" aria-label="Loading lead notes"><SkeletonBlock className="is-field" /><SkeletonBlock className="is-field" /></div> : !historyLoadError && (history.interactions.map((item) => <article key={item.id}><strong>{item.description || item.details?.note || item.action || "Lead activity"}</strong><small>{formatDate(item.createdAt)}</small></article>))}{!historyLoading && !historyLoadError && !history.interactions.length && <p className="admin-muted-note">No internal notes or activity yet.</p>}</div>
    <h3>Assignment history</h3><div className="admin-lead-history" aria-busy={historyLoading}>{historyLoading ? <SkeletonBlock className="is-field" /> : !historyLoadError && history.assignments.map((item) => <article key={item.id}><strong>{item.assigneeName ?? "Unassigned"}{item.previousAssigneeName ? ` · from ${item.previousAssigneeName}` : ""}</strong><small>{item.source.replaceAll("_", " ")} · {formatDate(item.createdAt)}</small></article>)}{!historyLoading && !historyLoadError && !history.assignments.length && <p className="admin-muted-note">No assignment changes recorded.</p>}</div>
    {canOverrideScore && <><h3>Scoring override</h3><form className="admin-score-form" onSubmit={overrideScore}><label>Score<input type="number" min={0} max={100} step={1} required value={score} onChange={(event) => setScore(event.target.value)} /></label><label>Reason<textarea value={reason} onChange={(event) => setReason(event.target.value)} rows={2} minLength={10} maxLength={1000} required /></label><button className="admin-secondary-button" type="submit" disabled={submitting}>Save override</button></form></>}
    <h3>Score history</h3><div className="admin-lead-history" aria-busy={historyLoading}>{historyLoading ? <SkeletonBlock className="is-field" /> : !historyLoadError && history.scores.map((item) => <article key={item.id}><strong>{item.score} · {item.priority}{item.overrideReason ? ` — ${item.overrideReason}` : ""}</strong><small>{formatDate(item.createdAt)}</small></article>)}{!historyLoading && !historyLoadError && !history.scores.length && <p className="admin-muted-note">No score history is available.</p>}</div>
  </section></div>;
}

function EmptyState({ text }: { text: string }) {
  return <div className="admin-empty-state">{text}</div>;
}

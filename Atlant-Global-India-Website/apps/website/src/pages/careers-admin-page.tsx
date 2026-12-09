import { useEffect, useRef, useState, type CSSProperties, type FormEvent } from "react";
import {
  ArrowDownToLine,
  ArrowLeft,
  Bell,
  BriefcaseBusiness,
  Check,
  ChevronLeft,
  ChevronDown,
  ClipboardList,
  CircleAlert,
  Eye,
  EyeOff,
  LayoutDashboard,
  LoaderCircle,
  LogOut,
  Menu,
  Plus,
  RefreshCw,
  Save,
  Trash2,
  UserRound,
  X,
} from "lucide-react";
import { fetchWithTimeout } from "../lib/fetch-with-timeout";
import { isDocumentReload } from "../lib/navigation";
import { useAdminScrollbarActivity } from "../lib/use-admin-scrollbar-activity";
import { useAdminSidebar } from "../lib/use-admin-sidebar";
import { useLoginCaptcha } from "../lib/use-login-captcha";
import { AdminToastStack } from "../components/admin-toast-stack";
import { AdminPortalHeaderBar } from "../components/admin-portal-header-bar";
import { ManagedTokenRedemption } from "../components/managed-token-redemption";
import "../components/admin-portal-login-card.css";
import type { CareerApplication, CareerApplicationStatus, CareerJob, CareerJobDraft } from "./careers-types";
import "./admin-portal.css";

type JobEditorState = Omit<CareerJobDraft, "requiredSkills"> & { requiredSkillsText: string };
type ApiEnvelope<T> = {
  ok: boolean;
  message?: string;
  jobs?: T;
  applications?: T;
  total?: number;
  hasMore?: boolean;
  job?: CareerJob;
};
type HRView = "dashboard" | "leads" | "careers" | "notifications" | "profile";
type HRProfile = {
  id: string;
  name: string;
  email: string;
  role: string;
  adminRoleKey: string;
  employeeId: string | null;
  department: string | null;
  designation: string | null;
  mobile: string | null;
  createdAt: string;
};
type HRNotification = {
  id: string;
  title: string;
  body: string | null;
  readAt: string | null;
  createdAt: string;
};
type HRPortalEnvelope = {
  ok: boolean;
  message?: string;
  user?: HRProfile;
  notifications?: HRNotification[];
  unreadCount?: number;
  total?: number;
  hasMore?: boolean;
};
type HRDashboardData = {
  ok: boolean;
  stats: Record<string, number>;
  recentApplications: CareerApplication[];
};

const hrNavigation: Array<{ id: HRView; label: string; icon: typeof LayoutDashboard }> = [
  { id: "dashboard", label: "Dashboard", icon: LayoutDashboard },
  { id: "leads", label: "All Leads", icon: ClipboardList },
  { id: "careers", label: "Careers", icon: BriefcaseBusiness },
  { id: "notifications", label: "Notifications", icon: Bell },
];

const hrViewTitles: Record<HRView, string> = {
  dashboard: "Dashboard",
  leads: "All Leads",
  careers: "Careers",
  notifications: "Notifications",
  profile: "My account",
};

function viewFromLocation(): HRView {
  const requested = new URLSearchParams(window.location.search).get("view");
  const allowedViews: HRView[] = ["dashboard", "leads", "careers", "notifications", "profile"];
  return allowedViews.includes(requested as HRView) ? requested as HRView : "dashboard";
}

const emptyDraft: JobEditorState = {
  title: "",
  department: "",
  location: "",
  employmentType: "Full-Time",
  experienceRequired: "",
  summary: "",
  description: "",
  requiredSkillsText: "",
  published: false,
  filled: false,
};

const applicationStatuses: CareerApplicationStatus[] = ["new", "reviewing", "shortlisted", "rejected", "hired"];

function messageFrom(payload: unknown, fallback: string) {
  if (payload && typeof payload === "object" && "message" in payload && typeof payload.message === "string") {
    return payload.message;
  }
  return fallback;
}

class CareersAdminRequestError extends Error {
  constructor(message: string, readonly status: number) {
    super(message);
    this.name = "CareersAdminRequestError";
  }
}

async function adminRequest<T>(url: string, init?: RequestInit): Promise<T> {
  const response = await fetchWithTimeout(url, {
    ...init,
    headers: {
      ...(init?.headers ?? {}),
      "X-HR-Portal": "1",
      ...(init?.body && !(init.body instanceof FormData) ? { "Content-Type": "application/json" } : {}),
    },
    cache: "no-store",
    credentials: "same-origin",
  });
  const payload: unknown = await response.json().catch(() => null);
  if (!response.ok) {
    throw new CareersAdminRequestError(
      messageFrom(payload, `The administrator request failed (HTTP ${response.status}).`),
      response.status,
    );
  }
  if (!payload || typeof payload !== "object" || !("ok" in payload) || payload.ok !== true) {
    throw new Error("The administrator service returned an unexpected response.");
  }
  return payload as T;
}

function editorFromJob(job: CareerJob): JobEditorState {
  return {
    title: job.title,
    department: job.department,
    location: job.location,
    employmentType: job.employmentType,
    experienceRequired: job.experienceRequired,
    summary: job.summary,
    description: job.description,
    requiredSkillsText: job.requiredSkills.join(", "),
    published: job.published,
    filled: job.filled,
  };
}

function editorPayload(draft: JobEditorState): CareerJobDraft {
  return {
    title: draft.title.trim(),
    department: draft.department.trim(),
    location: draft.location.trim(),
    employmentType: draft.employmentType,
    experienceRequired: draft.experienceRequired.trim(),
    summary: draft.summary.trim(),
    description: draft.description.trim(),
    requiredSkills: draft.requiredSkillsText.split(",").map((skill) => skill.trim()).filter(Boolean),
    published: draft.published,
    filled: draft.filled,
  };
}

function CareersAdminSkeleton() {
  return (
    <div className="careers-admin-loading" role="status" aria-live="polite" aria-busy="true">
      <span className="careers-admin-sr-only">Loading careers data…</span>
      <div className="careers-admin-loading-heading"><LoaderCircle className="careers-admin-loading-spinner" size={20} aria-hidden="true" /><span>Loading careers data…</span></div>
      <section className="careers-admin-section careers-admin-skeleton-section" aria-hidden="true">
        <span className="careers-admin-skeleton careers-admin-skeleton-title" />
        <div className="careers-admin-skeleton-form">{Array.from({ length: 6 }, (_, index) => <span className="careers-admin-skeleton" key={index} />)}</div>
      </section>
      <section className="careers-admin-section careers-admin-skeleton-section" aria-hidden="true">
        <span className="careers-admin-skeleton careers-admin-skeleton-title" />
        <div className="careers-admin-skeleton-list">{Array.from({ length: 3 }, (_, index) => <span className="careers-admin-skeleton" key={index} />)}</div>
      </section>
      <section className="careers-admin-section careers-admin-skeleton-section" aria-hidden="true">
        <span className="careers-admin-skeleton careers-admin-skeleton-title" />
        <div className="careers-admin-skeleton-list">{Array.from({ length: 4 }, (_, index) => <span className="careers-admin-skeleton" key={index} />)}</div>
      </section>
    </div>
  );
}

export function CareersAdminPage() {
  useAdminScrollbarActivity();

  const [identifier, setIdentifier] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [showManagedTokenRedemption, setShowManagedTokenRedemption] = useState(false);
  const [isAuthenticated, setIsAuthenticated] = useState(false);
  const [sessionLoading, setSessionLoading] = useState(true);
  const loginCaptcha = useLoginCaptcha(
    "hr",
    !sessionLoading && !isAuthenticated && !showManagedTokenRedemption,
  );
  const careersSessionActiveRef = useRef(false);
  const [activeView, setActiveView] = useState<HRView>(viewFromLocation);
  const [profile, setProfile] = useState<HRProfile | null>(null);
  const [dashboardData, setDashboardData] = useState<HRDashboardData | null>(null);
  const [notifications, setNotifications] = useState<HRNotification[]>([]);
  const [unreadNotifications, setUnreadNotifications] = useState(0);
  const [portalTotal, setPortalTotal] = useState(0);
  const [portalHasMore, setPortalHasMore] = useState(false);
  const [portalLoading, setPortalLoading] = useState(false);
  const sidebar = useAdminSidebar(isAuthenticated);
  const [profileMenuOpen, setProfileMenuOpen] = useState(false);
  const [jobs, setJobs] = useState<CareerJob[]>([]);
  const [applications, setApplications] = useState<CareerApplication[]>([]);
  const [applicationTotal, setApplicationTotal] = useState(0);
  const [applicationStatusFilter, setApplicationStatusFilter] = useState<CareerApplicationStatus | "all">("all");
  const [applicationJobFilter, setApplicationJobFilter] = useState("all");
  const [hasMoreApplications, setHasMoreApplications] = useState(false);
  const [draft, setDraft] = useState<JobEditorState>(emptyDraft);
  const [editingJobId, setEditingJobId] = useState<string | null>(null);
  const [connecting, setConnecting] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [savingJob, setSavingJob] = useState(false);
  const [loadingMoreApplications, setLoadingMoreApplications] = useState(false);
  const [filteringApplications, setFilteringApplications] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [errorFading, setErrorFading] = useState(false);
  const [noticeFading, setNoticeFading] = useState(false);
  const profileMenuRef = useRef<HTMLDivElement>(null);
  const applicationRequestIdRef = useRef(0);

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

  useEffect(() => {
    const closeProfileMenu = (event: PointerEvent) => {
      if (event.target instanceof Node && !profileMenuRef.current?.contains(event.target)) {
        setProfileMenuOpen(false);
      }
    };
    document.addEventListener("pointerdown", closeProfileMenu);
    return () => document.removeEventListener("pointerdown", closeProfileMenu);
  }, []);

  const loadApplications = async (
    offset = 0,
    append = false,
    status = applicationStatusFilter,
    jobId = applicationJobFilter,
  ) => {
    const requestId = ++applicationRequestIdRef.current;
    const params = new URLSearchParams({ offset: String(offset), status });
    if (jobId !== "all") params.set("jobId", jobId);
    const payload = await adminRequest<ApiEnvelope<CareerApplication[]>>(
      `/api/admin/careers/applications?${params.toString()}`,
    );
    if (requestId !== applicationRequestIdRef.current) return null;
    if (!Array.isArray(payload.applications)) {
      throw new Error("The careers administration service returned an unexpected response.");
    }
    setApplications((current) => append ? [...current, ...payload.applications!] : payload.applications!);
    setApplicationTotal(payload.total ?? payload.applications.length);
    setHasMoreApplications(payload.hasMore === true);
    return payload;
  };

  const loadAdminData = async (sessionProfile?: HRPortalEnvelope) => {
    const [jobPayload, applicationPayload, profilePayload] = await Promise.all([
      adminRequest<ApiEnvelope<CareerJob[]>>("/api/admin/careers/jobs"),
      loadApplications(0),
      sessionProfile
        ? Promise.resolve(sessionProfile)
        : adminRequest<HRPortalEnvelope>("/api/admin/careers/profile"),
    ]);
    if (!Array.isArray(jobPayload.jobs) || !applicationPayload || !profilePayload.user) {
      throw new Error("The careers administration service returned an unexpected response.");
    }
    setJobs(jobPayload.jobs);
    setProfile(profilePayload.user);
  };

  const handleAdminError = (requestError: unknown, fallback: string) => {
    if (requestError instanceof CareersAdminRequestError && requestError.status === 401) {
      setIsAuthenticated(false);
      setJobs([]);
      setApplications([]);
      setApplicationTotal(0);
      setHasMoreApplications(false);
      setDraft(emptyDraft);
      setEditingJobId(null);
      setProfile(null);
      setDashboardData(null);
      setNotifications([]);
      setUnreadNotifications(0);
      setPassword("");
    }
    setError(requestError instanceof Error ? requestError.message : fallback);
  };

  const loadPortalView = async (view: HRView, offset = 0): Promise<boolean> => {
    if (offset === 0) setError("");
    setPortalLoading(true);
    try {
      if (view === "dashboard") {
        setDashboardData(await adminRequest<HRDashboardData>("/api/admin/careers/dashboard"));
      } else if (view === "leads") {
        const payload = await loadApplications(offset, offset > 0);
        if (!payload) return true;
        setPortalTotal(payload.total ?? payload.applications?.length ?? 0);
        setPortalHasMore(payload.hasMore === true);
      } else if (view === "notifications") {
        const payload = await adminRequest<HRPortalEnvelope>("/api/admin/notifications");
        if (!Array.isArray(payload.notifications)) throw new Error("The notifications service returned an unexpected response.");
        setNotifications(payload.notifications);
        setUnreadNotifications(payload.unreadCount ?? 0);
      } else if (view === "profile") {
        const payload = await adminRequest<HRPortalEnvelope>("/api/admin/careers/profile");
        if (!payload.user) throw new Error("The account service returned an unexpected response.");
        setProfile(payload.user);
      } else {
        await loadAdminData();
      }
      return true;
    } catch (requestError) {
      handleAdminError(requestError, `Unable to load ${hrViewTitles[view].toLowerCase()}.`);
      return !(requestError instanceof CareersAdminRequestError && requestError.status === 401);
    } finally {
      setPortalLoading(false);
    }
  };

  const changeView = (view: HRView) => {
    setActiveView(view);
    sidebar.closeOverlay();
    setProfileMenuOpen(false);
    setNotice("");
    void loadPortalView(view);
  };

  const loadMorePortalItems = async () => {
    if (activeView === "leads") {
      await loadPortalView("leads", applications.length);
    }
  };

  const markNotificationRead = async (notification: HRNotification) => {
    if (notification.readAt) return;
    setError("");
    try {
      const payload = await adminRequest<{ ok: boolean; readAt: string }>(
        `/api/admin/notifications/${notification.id}/read`,
        { method: "PATCH" },
      );
      setNotifications((current) => current.map((item) =>
        item.id === notification.id ? { ...item, readAt: payload.readAt } : item,
      ));
      setUnreadNotifications((count) => Math.max(0, count - 1));
    } catch (requestError) {
      handleAdminError(requestError, "Unable to mark this notification as read.");
    }
  };

  const establishPortalSession = async (
    sessionProfile?: HRPortalEnvelope,
    view: HRView = "dashboard",
  ) => {
    await loadAdminData(sessionProfile);
    const sessionValid = await loadPortalView(view);
    setActiveView(view);
    if (sessionValid) {
      careersSessionActiveRef.current = true;
      setIsAuthenticated(true);
    }
  };

  const signIn = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!loginCaptcha.challengeId || !loginCaptcha.answer.trim()) {
      setError("Complete the CAPTCHA challenge before signing in.");
      return;
    }
    setConnecting(true);
    setError("");
    try {
      await adminRequest<{ ok: boolean }>("/api/admin/careers/login", {
        method: "POST",
        body: JSON.stringify({
          identifier: identifier.trim(),
          password,
          captchaId: loginCaptcha.challengeId,
          captchaAnswer: loginCaptcha.answer.trim(),
        }),
      });
      careersSessionActiveRef.current = true;
      setPassword("");
      setShowPassword(false);
      await establishPortalSession();
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : "Unable to sign in.");
      void loginCaptcha.refresh();
    } finally {
      setConnecting(false);
    }
  };

  const updateApplicationFilters = async (
    status: CareerApplicationStatus | "all",
    jobId: string,
  ) => {
    setApplicationStatusFilter(status);
    setApplicationJobFilter(jobId);
    setFilteringApplications(true);
    setError("");
    try {
      const payload = await loadApplications(0, false, status, jobId);
      if (activeView === "leads" && payload) {
        setPortalTotal(payload.total ?? payload.applications?.length ?? 0);
        setPortalHasMore(payload.hasMore === true);
      }
    } catch (requestError) {
      handleAdminError(requestError, "Unable to filter applications.");
    } finally {
      setFilteringApplications(false);
    }
  };

  const refresh = async () => {
    setError("");
    setNotice("");
    setRefreshing(true);
    try {
      const sessionValid = await loadPortalView(activeView);
      if (sessionValid) setNotice(`${hrViewTitles[activeView]} refreshed.`);
    } catch (requestError) {
      handleAdminError(requestError, "Unable to refresh careers data.");
    } finally {
      setRefreshing(false);
    }
  };

  const loadMoreApplications = async () => {
    setLoadingMoreApplications(true);
    setError("");
    try {
      await loadApplications(applications.length, true);
    } catch (requestError) {
      handleAdminError(requestError, "Unable to load more applications.");
    } finally {
      setLoadingMoreApplications(false);
    }
  };

  const beginNewJob = () => {
    setEditingJobId(null);
    setDraft(emptyDraft);
    setError("");
    setNotice("");
  };

  const editJob = (job: CareerJob) => {
    setEditingJobId(job.id);
    setDraft(editorFromJob(job));
    setError("");
    setNotice("");
    document.getElementById("careers-admin-job-editor")?.scrollIntoView({ behavior: "smooth", block: "start" });
  };

  const saveJob = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setError("");
    setNotice("");
    setSavingJob(true);
    const path = editingJobId
      ? `/api/admin/careers/jobs/${editingJobId}`
      : "/api/admin/careers/jobs";
    try {
      await adminRequest(path, {
        method: editingJobId ? "PATCH" : "POST",
        body: JSON.stringify(editorPayload(draft)),
      });
      const notice = editingJobId ? "Job opening updated." : "Job opening created.";
      beginNewJob();
      await loadAdminData();
      setNotice(notice);
    } catch (requestError) {
      handleAdminError(requestError, "Unable to save the job opening.");
    } finally {
      setSavingJob(false);
    }
  };

  const updateJob = async (job: CareerJob, changes: Partial<CareerJobDraft>) => {
    setError("");
    setNotice("");
    try {
      await adminRequest(`/api/admin/careers/jobs/${job.id}`, {
        method: "PATCH",
        body: JSON.stringify(changes),
      });
      await loadAdminData();
      setNotice("Job opening updated.");
    } catch (requestError) {
      handleAdminError(requestError, "Unable to update the job opening.");
    }
  };

  const deleteJob = async (job: CareerJob) => {
    if (!window.confirm(`Delete "${job.title}"? Existing applications will be retained.`)) return;
    setError("");
    setNotice("");
    try {
      await adminRequest(`/api/admin/careers/jobs/${job.id}`, { method: "DELETE" });
      if (editingJobId === job.id) beginNewJob();
      await loadAdminData();
      setNotice("Job opening deleted.");
    } catch (requestError) {
      handleAdminError(requestError, "Unable to delete the job opening.");
    }
  };

  const updateApplicationStatus = async (application: CareerApplication, status: CareerApplicationStatus) => {
    setError("");
    const rejectionReason = status === "rejected"
      ? window.prompt("Enter the reason for rejecting this application:")
      : null;
    if (status === "rejected" && !rejectionReason?.trim()) {
      setError("A rejection reason is required.");
      return;
    }
    try {
      await adminRequest(`/api/admin/careers/applications/${application.id}`, {
        method: "PATCH",
        body: JSON.stringify({
          status,
          ...(status === "rejected" ? { rejectionReason: rejectionReason?.trim() } : {}),
        }),
      });
      await loadApplications();
    } catch (requestError) {
      handleAdminError(requestError, "Unable to update the application.");
    }
  };

  const downloadResume = async (application: CareerApplication) => {
    setError("");
    try {
      const response = await fetchWithTimeout(`/api/admin/careers/applications/${application.id}/resume`, {
        credentials: "same-origin",
        cache: "no-store",
      });
      if (!response.ok) {
        const payload: unknown = await response.json().catch(() => null);
        throw new CareersAdminRequestError(
          messageFrom(payload, `Unable to download this resume (HTTP ${response.status}).`),
          response.status,
        );
      }
      const downloadUrl = URL.createObjectURL(await response.blob());
      const link = document.createElement("a");
      link.href = downloadUrl;
      link.download = application.resumeOriginalName;
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.setTimeout(() => URL.revokeObjectURL(downloadUrl), 1000);
    } catch (requestError) {
      handleAdminError(requestError, "Unable to download this resume.");
    }
  };

  const disconnect = async () => {
    let logoutError = "";
    try {
      await adminRequest<{ ok: boolean }>("/api/admin/careers/verify", { method: "DELETE" });
    } catch (requestError) {
      logoutError = requestError instanceof Error ? requestError.message : "Unable to sign out of Careers administration.";
    }
    careersSessionActiveRef.current = false;
    setIsAuthenticated(false);
    setJobs([]);
    setApplications([]);
    setApplicationTotal(0);
    setHasMoreApplications(false);
    beginNewJob();
    setProfile(null);
    setDashboardData(null);
    setNotifications([]);
    setUnreadNotifications(0);
    sidebar.closeOverlay();
    setProfileMenuOpen(false);
    setActiveView("dashboard");
    setIdentifier("");
    setPassword("");
    setError(logoutError);
    setNotice("");
  };

  useEffect(() => {
    let pageIsHiding = false;
    const revokeSessionOnExit = async (force = false) => {
      if (!force && !careersSessionActiveRef.current) return;
      careersSessionActiveRef.current = false;
      try {
        const response = await fetch("/api/admin/careers/verify", {
          method: "DELETE",
          headers: { "X-HR-Portal": "1" },
          credentials: "same-origin",
          cache: "no-store",
          keepalive: true,
        });
        if (!response.ok && response.status !== 401) {
          console.warn(`Careers session sign-out on exit failed (HTTP ${response.status}).`);
        }
      } catch (logoutError: unknown) {
        console.warn("Careers session sign-out on exit could not reach the server.", logoutError);
      }
    };
    const clearSession = () => {
      careersSessionActiveRef.current = false;
      setIsAuthenticated(false);
      setSessionLoading(false);
      setConnecting(false);
      setIdentifier("");
      setPassword("");
      setJobs([]);
      setApplications([]);
      setApplicationTotal(0);
      setHasMoreApplications(false);
      setDraft(emptyDraft);
      setEditingJobId(null);
      setProfile(null);
      setDashboardData(null);
      setNotifications([]);
      setUnreadNotifications(0);
      setError("");
      setNotice("");
    };
    const handlePageHide = (event: PageTransitionEvent) => {
      pageIsHiding = true;
      if (event.persisted) void revokeSessionOnExit(true);
      clearSession();
    };
    const handlePageShow = (event: PageTransitionEvent) => {
      pageIsHiding = false;
      if (event.persisted) {
        clearSession();
        void revokeSessionOnExit(true);
      }
    };

    if (isDocumentReload()) {
      void adminRequest<HRPortalEnvelope>("/api/admin/careers/profile")
        .then(async (sessionProfile) => {
          if (!sessionProfile.user) {
            throw new Error("The careers administration service returned an unexpected response.");
          }
          careersSessionActiveRef.current = true;
          await establishPortalSession(sessionProfile, activeView);
        })
        .catch((restoreError: unknown) => {
          clearSession();
          if (!(restoreError instanceof CareersAdminRequestError && restoreError.status === 401)) {
            setError(restoreError instanceof Error ? restoreError.message : "Unable to restore the HR session.");
          }
        })
        .finally(() => setSessionLoading(false));
    } else {
      void revokeSessionOnExit(true).finally(() => setSessionLoading(false));
    }

    window.addEventListener("pagehide", handlePageHide);
    window.addEventListener("pageshow", handlePageShow);
    return () => {
      window.removeEventListener("pagehide", handlePageHide);
      window.removeEventListener("pageshow", handlePageShow);
      if (!pageIsHiding) void revokeSessionOnExit();
    };
  }, []);

  const initials = profile?.name.split(/\s+/).filter(Boolean).map((part) => part[0]).slice(0, 2).join("").toUpperCase() ?? "HR";
  const displayDate = (value: string | null | undefined) => value ? new Date(value).toLocaleString() : "—";
  const stats = dashboardData?.stats ?? {};

  useEffect(() => {
    const url = new URL(window.location.href);
    if (activeView === "dashboard") url.searchParams.delete("view");
    else url.searchParams.set("view", activeView);
    window.history.replaceState(window.history.state, "", `${url.pathname}${url.search}${url.hash}`);
  }, [activeView]);

  if (!isAuthenticated) {
    return (
      <div className="careers-admin-page">
        <AdminPortalHeaderBar
          backHref="/login"
          backLabel="Back to user types"
          pageName="HR workspace"
          pageType="hr"
        />
        {error && <AdminToastStack>
          <div className="admin-error" role="alert">
            <CircleAlert size={16} aria-hidden="true" />
            <span>{error}</span>
            <button type="button" onClick={() => setError("")} aria-label="Dismiss error"><X size={16} /></button>
          </div>
        </AdminToastStack>}
        <div className="container careers-admin-content">
          {sessionLoading || connecting ? <CareersAdminSkeleton /> : (
            <section className="careers-admin-login admin-portal-login-card">
              <img
                className="careers-admin-login-logo"
                src={`${import.meta.env.BASE_URL}images/AGI%20PNG%20Black.png`}
                alt="Atlant Global India"
              />
              <span className="admin-portal-login-role">HR workspace</span>
              {!showManagedTokenRedemption && <>
                <h1>Sign in to your HR workspace</h1>
                <p>Sign in with your work account. First time here? Use an activation token from your Super Admin.</p>
              </>}
              {showManagedTokenRedemption ? (
                <ManagedTokenRedemption
                  portalKind="hr"
                  onBack={() => setShowManagedTokenRedemption(false)}
                  onSessionCreated={async () => {
                    careersSessionActiveRef.current = true;
                    await establishPortalSession();
                  }}
                />
              ) : (
                <form onSubmit={signIn}>
                  <label htmlFor="careers-admin-identifier">User ID or email
                    <input
                      id="careers-admin-identifier"
                      type="text"
                      autoComplete="username"
                      value={identifier}
                      onChange={(event) => { setIdentifier(event.target.value); setError(""); }}
                      required
                    />
                  </label>
                  <label htmlFor="careers-admin-password">Password
                    <span className="admin-password-field">
                      <input
                        id="careers-admin-password"
                        type={showPassword ? "text" : "password"}
                        autoComplete="current-password"
                        value={password}
                        onChange={(event) => { setPassword(event.target.value); setError(""); }}
                        required
                      />
                      <button
                        type="button"
                        className="admin-password-toggle"
                        onClick={() => setShowPassword((visible) => !visible)}
                        aria-label={showPassword ? "Hide password" : "Show password"}
                        aria-pressed={showPassword}
                      >
                        {showPassword ? <EyeOff size={17} /> : <Eye size={17} />}
                      </button>
                    </span>
                  </label>
                  <section className="admin-login-captcha" aria-label="CAPTCHA verification">
                    <div className="admin-login-captcha-prompt" aria-live="polite">
                      {loginCaptcha.loading ? "Loading CAPTCHA challenge…" : loginCaptcha.prompt || "CAPTCHA challenge unavailable."}
                    </div>
                    <label htmlFor="careers-admin-captcha-answer">CAPTCHA answer</label>
                    <div className="admin-login-captcha-controls">
                      <input
                        id="careers-admin-captcha-answer"
                        type="text"
                        inputMode="numeric"
                        autoComplete="off"
                        pattern="[0-9]{1,2}"
                        maxLength={2}
                        value={loginCaptcha.answer}
                        onChange={(event) => { loginCaptcha.setAnswer(event.target.value); setError(""); }}
                        required
                        disabled={loginCaptcha.loading || !loginCaptcha.challengeId}
                      />
                      <button
                        type="button"
                        className="admin-login-captcha-refresh"
                        onClick={() => { setError(""); void loginCaptcha.refresh(); }}
                        disabled={loginCaptcha.loading}
                        aria-label="Get a new CAPTCHA challenge"
                      >
                        <RefreshCw size={16} aria-hidden="true" />
                        Refresh
                      </button>
                    </div>
                    {loginCaptcha.loadError && <p className="admin-login-captcha-error" role="alert">{loginCaptcha.loadError}</p>}
                  </section>
                  <button
                    type="submit"
                    className="btn btn-primary"
                    disabled={connecting || !identifier.trim() || !password || !loginCaptcha.challengeId || !loginCaptcha.answer.trim() || loginCaptcha.loading}
                  >
                    {connecting ? "Signing in…" : "Login"}
                  </button>
                </form>
              )}
              {!showManagedTokenRedemption && <button
                type="button"
                className="careers-admin-login-link"
                onClick={() => { setError(""); setShowManagedTokenRedemption(true); }}
              >Activate or restore access with a one-time token</button>}
            </section>
          )}
        </div>
      </div>
    );
  }

  return (
    <div className={`admin-portal hr-portal${sidebar.isCollapsed && !sidebar.isMobile ? " is-sidebar-collapsed" : ""}${sidebar.isMobileOpen ? " is-mobile-nav-open" : ""}`}>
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
            <small>HR workspace</small>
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
        <nav id="admin-sidebar-nav" aria-label="HR workspace navigation">
          <div className="admin-nav-group">
            <span className="admin-nav-group-label" aria-hidden={sidebar.isCollapsed && !sidebar.isMobile || undefined}>Workspace</span>
            {hrNavigation.map(({ id, label, icon: Icon }) => (
              <button
                className={`admin-nav-link${activeView === id ? " is-active" : ""}`}
                type="button"
                key={id}
                aria-label={label}
                aria-describedby={sidebar.tooltip?.label === label ? "admin-sidebar-tooltip" : undefined}
                onMouseEnter={(event) => sidebar.showTooltip(label, event.currentTarget)}
                onMouseLeave={sidebar.hideTooltip}
                onFocus={(event) => sidebar.showTooltip(label, event.currentTarget)}
                onBlur={sidebar.hideTooltip}
                onClick={() => changeView(id)}
                aria-current={activeView === id ? "page" : undefined}
              >
                <Icon size={16} aria-hidden="true" /><span className="admin-nav-link-label">{label}</span>
                {id === "notifications" && unreadNotifications > 0 && <span className="admin-notification-count">{unreadNotifications}</span>}
              </button>
            ))}
          </div>
        </nav>
        <div className="admin-sidebar-user">
          <span className="admin-avatar" aria-hidden="true">{initials}</span>
          <span><strong>{profile?.name ?? "HR account"}</strong><small>{profile?.designation ?? "HR staff"}</small></span>
        </div>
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
            <span className="admin-eyebrow">HR workspace</span>
            <h1>{hrViewTitles[activeView]}</h1>
          </div>
          <div className="admin-topbar-actions">
            <a className="admin-type-back-link" href="/login" aria-label="Back to user type selection" title="Back to user type selection"><ArrowLeft size={15} aria-hidden="true" />Back</a>
            <button className="admin-icon-button" type="button" onClick={() => changeView("notifications")} aria-label={`Notifications${unreadNotifications ? `, ${unreadNotifications} unread` : ""}`}>
              <Bell size={17} />{unreadNotifications > 0 && <span className="admin-notification-dot" />}
            </button>
            <button className="admin-icon-button" type="button" onClick={() => void refresh()} aria-label="Refresh current view" title="Refresh current view" disabled={refreshing || portalLoading}>
              {refreshing || portalLoading ? <LoaderCircle className="admin-api-spinner" size={17} /> : <RefreshCw size={17} />}
            </button>
            <div className="admin-profile-menu" ref={profileMenuRef}>
              <button className="admin-profile-trigger" type="button" onClick={() => setProfileMenuOpen((open) => !open)} aria-haspopup="menu" aria-expanded={profileMenuOpen}>
                <span className="admin-avatar" aria-hidden="true">{initials}</span><span>{profile?.name ?? "HR account"}</span><ChevronDown size={15} />
              </button>
              {profileMenuOpen && <div className="admin-profile-dropdown" role="menu">
                <button type="button" role="menuitem" onClick={() => changeView("profile")}><UserRound size={15} /> View account</button>
                <button type="button" role="menuitem" onClick={() => void disconnect()}><LogOut size={15} /> Sign out</button>
              </div>}
            </div>
          </div>
        </header>
        {(error || notice) && <AdminToastStack>
          {error && <div className={`admin-error${errorFading ? " is-fading" : ""}`} role="alert"><CircleAlert size={16} aria-hidden="true" /><span>{error}</span><button type="button" onClick={() => setError("")} aria-label="Dismiss error"><X size={16} /></button></div>}
          {notice && <div className={`admin-notice${noticeFading ? " is-fading" : ""}`} role="status"><Check size={16} aria-hidden="true" /><span>{notice}</span><button type="button" onClick={() => setNotice("")} aria-label="Dismiss notice"><X size={16} /></button></div>}
        </AdminToastStack>}
        <section className="admin-content" aria-busy={portalLoading || refreshing}>
          {portalLoading && <div className="admin-loading-line" role="status" aria-live="polite"><LoaderCircle className="admin-api-spinner" size={14} />Loading…</div>}
          <div className="admin-view-transition" key={activeView}>
            {activeView === "dashboard" && (
              <>
                <div className="admin-stat-grid">
                  {[
                    ["Applications", "totalJobApplications"],
                    ["New applications", "newApplications"],
                    ["Under review", "reviewingApplications"],
                    ["Shortlisted", "shortlistedApplications"],
                    ["Open positions", "activeJobOpenings"],
                  ].map(([label, key]) => {
                    const count = Number(stats[key] ?? 0);
                    const formattedCount = count.toLocaleString();
                    const counterStyle = {
                      "--target-count": count,
                    } as CSSProperties & { "--target-count": number };
                    return <article className="admin-stat-card" key={key}>
                      <span>{label}</span>
                      <strong
                        className={dashboardData ? "admin-stat-number" : undefined}
                        role="group"
                        aria-label={dashboardData ? `${formattedCount} ${label}` : `${label} loading`}
                        style={dashboardData ? counterStyle : undefined}
                      >
                        {dashboardData ? <span aria-hidden="true">{formattedCount}</span> : "—"}
                      </strong>
                    </article>;
                  })}
                </div>
                <div className="admin-dashboard-grid">
                  <section className="admin-panel">
                    <div className="admin-panel-heading"><div><span className="admin-eyebrow">Latest applications</span><h2>Recent applicants</h2></div><button className="admin-secondary-button" type="button" onClick={() => changeView("leads")}>All applicants</button></div>
                    <div className="admin-table-wrap">
                      <table className="admin-table">
                        <thead><tr><th>Candidate</th><th>Position</th><th>Status</th><th>Received</th></tr></thead>
                        <tbody>{(dashboardData?.recentApplications ?? []).map((application) => (
                          <tr key={application.id}><td>{application.fullName}<small>{application.email}</small></td><td>{application.jobTitle}</td><td>{application.status}</td><td>{displayDate(application.createdAt)}</td></tr>
                        ))}</tbody>
                      </table>
                      {!dashboardData?.recentApplications?.length && <p className="admin-muted-note">No applications have been received yet.</p>}
                    </div>
                  </section>
                </div>
              </>
            )}
            {activeView === "leads" && (
              <section className="admin-panel">
                <div className="admin-panel-heading"><div><span className="admin-eyebrow">Job applicants</span><h2>All Leads <span className="careers-admin-count">{portalTotal}</span></h2></div></div>
                <div className="admin-table-wrap">
                  <table className="admin-table">
                    <thead><tr><th>Candidate</th><th>Position</th><th>Email / phone</th><th>Status</th><th>Received</th></tr></thead>
                    <tbody>{applications.map((application) => (
                      <tr key={application.id}>
                        <td>{application.fullName}<small>{application.referenceNumber}</small></td>
                        <td>{application.jobTitle}</td>
                        <td><a href={`mailto:${application.email}`}>{application.email}</a><small>{application.phone}</small></td>
                        <td>{application.status}</td><td>{displayDate(application.createdAt)}</td>
                      </tr>
                    ))}</tbody>
                  </table>
                  {!applications.length && !portalLoading && <p className="admin-muted-note">No job applications found.</p>}
                </div>
                {portalHasMore && <button className="admin-secondary-button hr-load-more" type="button" onClick={() => void loadMorePortalItems()} disabled={portalLoading}>Load more applicants</button>}
              </section>
            )}
            {activeView === "notifications" && (
              <section className="admin-panel">
                <div className="admin-panel-heading"><div><span className="admin-eyebrow">Updates for your account</span><h2>Notifications</h2></div><span className="admin-muted-note">{unreadNotifications} unread</span></div>
                <div className="hr-notification-list">
                  {notifications.map((item) => (
                    <article className={`hr-notification${item.readAt ? "" : " is-unread"}`} key={item.id}>
                      <div><h3>{item.title}</h3>{item.body && <p>{item.body}</p>}<small>{displayDate(item.createdAt)}</small></div>
                      {!item.readAt && <button className="admin-secondary-button" type="button" onClick={() => void markNotificationRead(item)}>Mark as read</button>}
                    </article>
                  ))}
                  {!notifications.length && !portalLoading && <p className="admin-muted-note">No notifications.</p>}
                </div>
              </section>
            )}
            {activeView === "profile" && (
              <section className="admin-panel hr-profile-panel">
                <div className="admin-panel-heading"><div><span className="admin-eyebrow">Read-only account details</span><h2>My account</h2></div></div>
                <dl>
                  <div><dt>Name</dt><dd>{profile?.name ?? "—"}</dd></div>
                  <div><dt>Email</dt><dd>{profile?.email ?? "—"}</dd></div>
                  <div><dt>Role</dt><dd>{profile?.adminRoleKey.replaceAll("_", " ") ?? "HR staff"}</dd></div>
                  <div><dt>Department</dt><dd>{profile?.department ?? "—"}</dd></div>
                  <div><dt>Designation</dt><dd>{profile?.designation ?? "—"}</dd></div>
                  <div><dt>Employee ID</dt><dd>{profile?.employeeId ?? "—"}</dd></div>
                  <div><dt>Mobile</dt><dd>{profile?.mobile ?? "—"}</dd></div>
                  <div><dt>Account created</dt><dd>{displayDate(profile?.createdAt)}</dd></div>
                </dl>
              </section>
            )}
            {activeView === "careers" && (
              <div className="hr-careers-workspace">
                <div className="careers-admin-title-row">
                  <div>
                    <span className="careers-kicker">Recruitment dashboard</span>
                    <h1>Manage careers</h1>
                    <p>Create and publish job openings, update application status, and securely download resumes.</p>
                  </div>
                </div>
                <section className="careers-admin-section" id="careers-admin-job-editor">
                  <div className="careers-admin-section-heading">
                    <div>
                      <span className="careers-kicker">{editingJobId ? "Edit vacancy" : "Vacancy management"}</span>
                      <h2>{editingJobId ? "Update job opening" : "Add a job opening"}</h2>
                    </div>
                    {editingJobId && <button type="button" className="btn btn-outline" onClick={beginNewJob}><Plus size={15} /> New opening</button>}
                  </div>
                  <form className="careers-admin-job-form" onSubmit={saveJob}>
                    <label>Job title<input value={draft.title} onChange={(event) => setDraft({ ...draft, title: event.target.value })} required maxLength={120} /></label>
                    <label>Department<input value={draft.department} onChange={(event) => setDraft({ ...draft, department: event.target.value })} required maxLength={100} placeholder="e.g. IT & Technical" /></label>
                    <label>Location<input value={draft.location} onChange={(event) => setDraft({ ...draft, location: event.target.value })} required maxLength={120} /></label>
                    <label>Employment type
                      <select value={draft.employmentType} onChange={(event) => setDraft({ ...draft, employmentType: event.target.value as CareerJobDraft["employmentType"] })}>
                        <option value="Full-Time">Full-Time</option><option value="Part-Time">Part-Time</option><option value="Internship">Internship</option>
                      </select>
                    </label>
                    <label>Experience required<input value={draft.experienceRequired} onChange={(event) => setDraft({ ...draft, experienceRequired: event.target.value })} required maxLength={80} placeholder="e.g. 2–4 years" /></label>
                    <label className="careers-admin-field-wide">Short description<textarea value={draft.summary} onChange={(event) => setDraft({ ...draft, summary: event.target.value })} required minLength={10} maxLength={500} rows={3} /></label>
                    <label className="careers-admin-field-wide">Role description<textarea value={draft.description} onChange={(event) => setDraft({ ...draft, description: event.target.value })} required minLength={10} maxLength={6000} rows={5} /></label>
                    <label className="careers-admin-field-wide">Required skills <span>Separate skills with commas</span><input value={draft.requiredSkillsText} onChange={(event) => setDraft({ ...draft, requiredSkillsText: event.target.value })} placeholder="Customer service, CRM, communication" /></label>
                    <div className="careers-admin-job-flags">
                      <label><input type="checkbox" checked={draft.published} onChange={(event) => setDraft({ ...draft, published: event.target.checked })} /> Published</label>
                      <label><input type="checkbox" checked={draft.filled} onChange={(event) => setDraft({ ...draft, filled: event.target.checked })} /> Position filled</label>
                    </div>
                    <div className="careers-admin-form-actions">
                      <button type="submit" className="btn btn-primary" disabled={savingJob}><Save size={15} /> {savingJob ? "Saving…" : editingJobId ? "Save changes" : "Create opening"}</button>
                      {editingJobId && <button type="button" className="btn btn-outline" onClick={beginNewJob}>Cancel edit</button>}
                    </div>
                  </form>
                </section>
                <section className="careers-admin-section">
                  <div className="careers-admin-section-heading"><div><span className="careers-kicker">Vacancies</span><h2>Job openings <span className="careers-admin-count">{jobs.length}</span></h2></div></div>
                  {jobs.length === 0 ? <p className="careers-admin-empty">No job openings yet. Use the form above to add the first vacancy.</p> : (
                    <div className="careers-admin-job-list">{jobs.map((job) => (
                      <article className="careers-admin-job" key={job.id}>
                        <div className="careers-admin-job-copy">
                          <div className="careers-admin-job-status"><span className={job.published && !job.filled ? "is-published" : job.filled ? "is-filled" : ""}>{job.filled ? "Filled" : job.published ? "Published" : "Draft"}</span><span>{job.department}</span></div>
                          <h3>{job.title}</h3><p>{job.location} · {job.employmentType} · {job.experienceRequired}</p>
                        </div>
                        <div className="careers-admin-job-actions">
                          <button type="button" className="btn btn-outline" onClick={() => void updateJob(job, { published: !job.published })}>{job.published ? "Unpublish" : "Publish"}</button>
                          <button type="button" className="btn btn-outline" onClick={() => void updateJob(job, { filled: !job.filled })}>{job.filled ? "Reopen" : "Mark filled"}</button>
                          <button type="button" className="btn btn-outline" onClick={() => editJob(job)}>Edit</button>
                          <button type="button" className="careers-admin-delete" aria-label={`Delete ${job.title}`} onClick={() => void deleteJob(job)}><Trash2 size={16} /></button>
                        </div>
                      </article>
                    ))}</div>
                  )}
                </section>
                <section className="careers-admin-section">
                  <div className="careers-admin-section-heading">
                    <div><span className="careers-kicker">Applicant tracking</span><h2>Applications <span className="careers-admin-count">{applicationTotal}</span></h2></div>
                    <div className="careers-admin-application-filters">
                      <label>Status
                        <select
                          value={applicationStatusFilter}
                          onChange={(event) => void updateApplicationFilters(event.target.value as CareerApplicationStatus | "all", applicationJobFilter)}
                        >
                          <option value="all">All statuses</option>
                          {applicationStatuses.map((status) => <option value={status} key={status}>{status}</option>)}
                        </select>
                      </label>
                      <label>Job opening
                        <select
                          value={applicationJobFilter}
                          onChange={(event) => void updateApplicationFilters(applicationStatusFilter, event.target.value)}
                        >
                          <option value="all">All positions</option>
                          {jobs.map((job) => <option value={job.id} key={job.id}>{job.title}</option>)}
                        </select>
                      </label>
                    </div>
                  </div>
                  {filteringApplications && <p className="admin-muted-note" role="status">Updating applications…</p>}
                  {applications.length === 0 ? <p className="careers-admin-empty">{applicationStatusFilter !== "all" || applicationJobFilter !== "all" ? "No applications match these filters." : "New applications will appear here."}</p> : (
                    <div className="careers-admin-applications">{applications.map((application) => (
                      <article className="careers-admin-application" key={application.id}>
                        <div className="careers-admin-application-heading">
                          <div><span className="careers-admin-application-role">{application.jobTitle}</span><h3>{application.fullName}</h3><p><a href={`mailto:${application.email}`}>{application.email}</a> · <a href={`tel:${application.phone}`}>{application.phone}</a></p></div>
                          <label className="careers-admin-status">Application status
                            <select value={application.status} onChange={(event) => void updateApplicationStatus(application, event.target.value as CareerApplicationStatus)}>
                              {applicationStatuses.map((status) => <option value={status} key={status}>{status}</option>)}
                            </select>
                          </label>
                        </div>
                        <div className="careers-admin-application-meta"><span>Experience: {application.experience}</span><span>Received: {new Date(application.createdAt).toLocaleDateString()}</span><button type="button" className="careers-admin-download" onClick={() => void downloadResume(application)}><ArrowDownToLine size={15} /> Resume</button></div>
                        {application.coverLetter && <details className="careers-admin-cover-letter"><summary>Read cover letter</summary><p>{application.coverLetter}</p></details>}
                      </article>
                    ))}</div>
                  )}
                  {hasMoreApplications && <button type="button" className="btn btn-outline" onClick={() => void loadMoreApplications()} disabled={loadingMoreApplications}>{loadingMoreApplications ? "Loading…" : "Load more applications"}</button>}
                </section>
              </div>
            )}
          </div>
        </section>
      </main>
    </div>
  );
}

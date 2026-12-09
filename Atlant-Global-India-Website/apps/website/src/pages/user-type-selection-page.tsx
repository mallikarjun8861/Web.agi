import {
  ArrowRight,
  BriefcaseBusiness,
  ShieldCheck,
  UsersRound,
} from "lucide-react";
import { Link } from "wouter";
import { AdminPortalHeaderBar } from "../components/admin-portal-header-bar";
import "./user-type-selection-page.css";

const userTypes = [
  {
    name: "Super Admin",
    description: "Restricted system administration",
    destination: "/super-admin/login",
    icon: ShieldCheck,
  },
  {
    name: "Business Portal",
    description: "Administrator, Sales Manager, Employee, and other business accounts",
    destination: "/user",
    icon: UsersRound,
  },
  {
    name: "HR Workspace",
    description: "HR Manager and HR Executive accounts",
    destination: "/hr/careers",
    icon: BriefcaseBusiness,
  },
] as const;

export function UserTypeSelectionPage() {
  return (
    <main className="user-type-page">
      <AdminPortalHeaderBar
        backHref="/"
        backLabel="Back to website"
        pageName="User type selection"
        pageType="selection"
      />
      <section className="user-type-shell" aria-labelledby="user-type-heading">
        <div className="user-type-brand">
          <img
            src={`${import.meta.env.BASE_URL}images/AGI%20PNG%20Black.png`}
            alt="Atlant Global India"
          />
          <span>Secure workspace access</span>
        </div>
        <header className="user-type-intro">
          <span className="user-type-eyebrow">AGI-WEB</span>
          <h1 id="user-type-heading">Select Your User Type</h1>
          <p>Choose your account type to continue to its existing sign-in page.</p>
        </header>
        <nav className="user-type-grid" aria-label="Available user types">
          {userTypes.map(({ name, description, destination, icon: Icon }) => (
            <Link className="user-type-card" href={destination} key={name}>
              <span className="user-type-card-icon" aria-hidden="true"><Icon size={24} /></span>
              <span className="user-type-card-copy">
                <strong>{name}</strong>
                <small>{description}</small>
              </span>
              <span className="user-type-card-action">
                <span>Continue</span>
                <span className="user-type-card-action-icon" aria-hidden="true">
                  <ArrowRight className="user-type-card-arrow" size={17} />
                </span>
              </span>
            </Link>
          ))}
        </nav>
        <p className="user-type-note">
          <ShieldCheck className="user-type-note-icon" size={16} aria-hidden="true" />
          <span>Existing sign-in verifies your account type and permissions. Custom business roles use the Business Portal.</span>
        </p>
      </section>
    </main>
  );
}

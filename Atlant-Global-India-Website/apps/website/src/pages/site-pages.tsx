import { useEffect, useMemo, useRef, useState, type ChangeEvent, type FormEvent } from 'react';
import { Link, useLocation } from 'wouter';
import {
  ArrowRight,
  ArrowUpRight,
  Building2,
  Check,
  CheckCircle2,
  ChevronDown,
  Clock3,
  Circle,
  FileText,
  Globe2,
  Headset,
  MapPin,
  PackageCheck,
  Phone,
  Plane,
  RotateCcw,
  Search,
  Truck,
  Warehouse,
} from 'lucide-react';
import { fetchWithTimeout } from '../lib/fetch-with-timeout';
import { newSubmissionIdempotencyKey } from '../lib/submission-idempotency';
import { ApplicationSuccessCard } from '../components/application-success-card';
import officesData from '../data/offices.json';
export { CareersPage } from "./careers-page";

const EMAIL = 'connect@atlantglobalindia.com';
const PHONE = '+917411708958';
const HOME_STATISTICS: ReadonlyArray<{ value: number; label: string; unit?: string; showPlus?: boolean }> = [
  { value: 65, label: 'Branches', showPlus: false },
  { value: 4000, label: 'Shipments Handled' },
  { value: 750, unit: 'Tonnes', label: 'Consignments Transported Across India and Internationally' },
  { value: 10536, label: 'Serviceable Areas' },
];
const HOME_STATISTICS_FORMATTER = new Intl.NumberFormat('en-IN');
type TrackingTransaction = Record<string, unknown>;

const demoAwbPrefix = 'AGI-DEMO-';
const demoAwbNumbers = Array.from({ length: 10 }, (_, index) => `${demoAwbPrefix}${String(index + 1).padStart(3, '0')}`);
const demoRoutes = [
  [['Bengaluru', 'Booking Completed'], ['Hosur', 'In Transit'], ['Chennai', 'Delivered']],
  [['Bengaluru', 'Booking Completed'], ['Hosur', 'In Transit']],
  [['Chennai', 'Booking Completed'], ['Bengaluru', 'In Transit'], ['Bengaluru', 'Out for Delivery']],
  [['Bengaluru', 'Booking Completed']],
  [['Mysuru', 'Booking Completed'], ['Bengaluru', 'In Transit'], ['Hyderabad', 'Delivered']],
  [['Bengaluru', 'Booking Completed'], ['Mumbai', 'In Transit']],
  [['Hyderabad', 'Booking Completed'], ['Chennai', 'In Transit'], ['Chennai', 'Out for Delivery']],
  [['Bengaluru', 'Booking Completed'], ['Mysuru', 'In Transit'], ['Mysuru', 'Delivered']],
  [['Chennai', 'Booking Completed'], ['Bengaluru', 'In Transit']],
  [['Bengaluru', 'Booking Completed']],
] as const;

function demoDate(daysAgo: number): string {
  return new Intl.DateTimeFormat('en-IN', { day: '2-digit', month: 'short', year: 'numeric' })
    .format(new Date(Date.now() - daysAgo * 24 * 60 * 60 * 1000));
}

const demoTrackingData: Record<string, TrackingTransaction[]> = Object.fromEntries(
  demoRoutes.map((route, routeIndex) => {
    const awb = demoAwbNumbers[routeIndex];
    const transactions = route.map(([city, activity], eventIndex) => ({
      Date: demoDate(route.length - eventIndex - 1),
      Time: `${String(9 + eventIndex * 3).padStart(2, '0')}:30`,
      City: city,
      Activity: activity,
      Forwardingno: awb,
      Pod_no: awb,
      Remarks: 'Illustrative demo tracking update',
      Pieces: '1',
      Weight: '1.0 kg',
      Receiver: activity === 'Delivered' ? 'Demo Recipient' : '',
      Type: 'Demo',
    }));
    return [awb, transactions];
  }),
);

const trackingStages = [
  { label: 'Booking Completed', icon: PackageCheck, matches: (activity: string) => /booking|booked/i.test(activity) },
  { label: 'In Transit', icon: Truck, matches: (activity: string) => /transit|despatch|dispatch|outbound|arriv|received|hub/i.test(activity) },
  { label: 'Out for Delivery', icon: MapPin, matches: (activity: string) => /out\s*for\s*delivery/i.test(activity) },
  { label: 'Delivered', icon: CheckCircle2, matches: (activity: string) => /delivered/i.test(activity) },
];

const trackingHistoryFields = [
  'Date',
  'Time',
  'City',
  'Activity',
  'Forwardingno',
  'Pod_no',
  'Remarks',
  'Pieces',
  'Weight',
  'Receiver',
  'Receiver Phno',
  'Stamp',
  'Refno',
  'Idproof',
  'Type',
];

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function submissionReference(payload: unknown): string | null {
  if (!isRecord(payload) || typeof payload.referenceNumber !== 'string') return null;
  const reference = payload.referenceNumber.trim();
  return /^AGI-QT-\d{4}-\d{5}$/.test(reference) ? reference : null;
}

function trackingTransactionsFrom(value: unknown): TrackingTransaction[] {
  if (Array.isArray(value)) {
    return value.filter(isRecord);
  }

  if (!isRecord(value)) {
    return [];
  }

  if (Array.isArray(value.transactions)) {
    return value.transactions.filter(isRecord);
  }

  if (Array.isArray(value.data)) {
    return value.data.filter(isRecord);
  }

  return typeof value.Activity === 'string' ? [value] : [];
}

function trackingField(transaction: TrackingTransaction | undefined, field: string): string {
  const value = transaction?.[field];
  return typeof value === 'string' || typeof value === 'number' ? String(value).trim() : '';
}

function mostRecentField(transactions: TrackingTransaction[], field: string): string {
  for (let index = transactions.length - 1; index >= 0; index -= 1) {
    const value = trackingField(transactions[index], field);
    if (value) return value;
  }
  return '';
}

function trackingErrorForStatus(status: number): string {
  switch (status) {
    case 400:
      return 'That consignment number doesn’t look valid. Please check it and try again.';
    case 404:
      return 'We couldn’t find tracking information for that consignment number.';
    case 429:
      return 'You’ve reached the tracking request limit. Please wait up to one minute, then try again.';
    case 500:
      return 'We’re experiencing a technical issue. Please try again shortly.';
    case 502:
      return 'Our service is temporarily unavailable. Please try again in a few moments.';
    case 503:
      return 'Our server is currently busy or temporarily unavailable. We’re working to restore the service.';
    case 504:
      return 'The request took too long to complete. Please try again.';
    default:
      return 'We couldn’t retrieve tracking information right now. Please try again shortly.';
  }
}

const services = [
  {
    title: 'Domestic',
    image: 'Domestic.png',
    optimizedImage: 'Domestic.avif',
    optimizedImageType: 'image/avif',
    text: 'Courier and cargo services for shipments moving across India.',
    icon: PackageCheck,
    features: ['Courier', 'Cargo', 'Domestic destinations'],
  },
  {
    title: 'Pro Premium',
    image: 'ProPremium.png',
    optimizedImage: 'ProPremium.avif',
    optimizedImageType: 'image/avif',
    text: 'A time-sensitive service option for important documents and consignments.',
    icon: FileText,
    features: ['AM–PM delivery', 'Visa applications', 'Legal and important documents'],
  },
  {
    title: 'Priority Class',
    image: 'Priorityclass.png',
    optimizedImage: 'Priorityclass.avif',
    optimizedImageType: 'image/avif',
    text: 'Express courier and cargo services for business requirements.',
    icon: Truck,
    features: ['Business shipments', 'Express delivery', 'Cargo'],
  },
  {
    title: 'International',
    image: 'Internation.png',
    optimizedImage: 'Internation.avif',
    optimizedImageType: 'image/avif',
    text: 'International courier and cargo connectivity through The Professional Couriers network and applicable partners.',
    icon: Globe2,
    features: ['Courier', 'Cargo', 'International destinations'],
  },
  {
    title: 'Warehousing',
    image: 'Wharehousing.png',
    optimizedImage: 'Wharehousing.webp',
    optimizedImageType: 'image/webp',
    text: 'Storage, handling and distribution support at the Kudlu Gate facility.',
    icon: Warehouse,
    features: ['Kudlu Gate hub', 'Storage', 'Handling and distribution'],
  },
];

const faqs = [
  {
    q: 'Which areas does Atlant Global India serve?',
    a: 'Atlant Global India serves Bengaluru South and East through its local branch network.',
  },
  {
    q: 'How can I schedule a pickup for heavy or bulk shipments?',
    a: 'For heavy, large or bulk consignments, contact your nearest branch to confirm pickup arrangements, service availability and applicable charges.',
  },
  {
    q: 'Can the pickup agent refuse to collect my shipment?',
    a: 'Yes. The pickup agent may refuse a shipment if it contains prohibited or restricted items or does not meet applicable shipping requirements.',
  },
  {
    q: 'Can I change my pickup address?',
    a: 'To change your pickup address, cancel the existing pickup request and place a new request with the updated address.',
  },
  {
    q: 'How should I pack my shipment?',
    a: 'Customers are responsible for packing their shipments, as packing services are not provided. Fragile items must be packed securely to reduce the risk of damage during transit.',
  },
  {
    q: 'What should I do if my shipment is damaged or items are missing?',
    a: 'Please report any damage or shortage to the booking branch within 24 hours of delivery. The branch will guide you through the next steps as per the applicable process.',
  },
  {
    q: 'Why might my shipment not be delivered?',
    a: (
      <>
        <p>A shipment may not be delivered for reasons such as:</p>
        <ul>
          <li>Incorrect or incomplete delivery address</li>
          <li>Incorrect contact number</li>
          <li>The recipient refusing to accept the shipment</li>
        </ul>
      </>
    ),
  },
  {
    q: 'Will I receive delivery updates?',
    a: (
      <p>
        For Pro Premium bookings, delivery updates are provided through SMS, subject to the service terms.
        For regular bookings, check your shipment status through our{' '}
        <Link href="/tracking">Shipment Tracking Portal</Link>.
      </p>
    ),
  },
  {
    q: 'Which items cannot be shipped?',
    a: (
      <>
        <p>Items prohibited by law or restricted by applicable courier, airline or transport regulations cannot be accepted. These may include:</p>
        <ul>
          <li>Currency and bearer negotiable instruments</li>
          <li>Precious stones, jewellery and similar valuables, where restricted</li>
          <li>Explosives, firearms and ammunition</li>
          <li>Flammable, toxic, infectious or corrosive substances</li>
          <li>Radioactive materials and certain magnetic materials</li>
          <li>Illegal drugs and prohibited substances</li>
          <li>Pornographic material prohibited by law</li>
          <li>Certain chemicals, powders, gases and dangerous goods</li>
          <li>Machinery or equipment containing oil, fuel, grease or batteries, where restricted</li>
          <li>Items prohibited under applicable Indian law or airline regulations</li>
        </ul>
        <p>Please contact your nearest branch before booking any item that may be restricted. Acceptance depends on the item, destination and applicable shipping regulations.</p>
      </>
    ),
  },
  {
    q: 'Can I send a TV, painting or other fragile item?',
    a: 'Certain fragile items may be accepted if they meet the applicable packaging requirements. Suitable transit insurance may also be required. Contact your nearest branch before booking to confirm acceptance, packaging and insurance requirements.',
  },
  {
    q: 'What services are available?',
    a: 'The listed service range includes Domestic, Pro Premium, Priority Class, International and Warehousing.',
  },
];

function PageHeading({
  eyebrow,
  title,
  intro,
  image,
}: {
  eyebrow: string;
  title: string;
  intro: string;
  image?: {
    src: string;
    alt: string;
    hotspots?: Array<{ id: 'south' | 'east'; label: string }>;
  };
}) {
  return (
    <section className={`page-heading section${image ? ' page-heading-with-image' : ''}`}>
      <div className="container">
        <div className="page-heading-copy">
          <div className="section-label">{eyebrow}</div>
          <h1>{title}</h1>
          <p>{intro}</p>
        </div>
        {image && <div className="page-heading-image">
          {image.hotspots?.length ? <div className="service-area-map">
            <img src={image.src} alt={image.alt} />
            {image.hotspots.map((area) => <div className={`service-area-map-hotspot-group is-${area.id}`} key={area.id}>
              <span
                className="service-area-map-hotspot"
                data-area={area.id}
                tabIndex={0}
                role="note"
                aria-label={`${area.label} service area`}
                aria-describedby={`service-area-tooltip-${area.id}`}
              />
              <span className="service-area-map-tooltip" id={`service-area-tooltip-${area.id}`} role="tooltip">
                <strong>{area.label}</strong>
                <small>Atlant Global India Inc</small>
              </span>
            </div>)}
          </div> : <img src={image.src} alt={image.alt} />}
        </div>}
      </div>
    </section>
  );
}

function QuoteForm() {
  const [submitting, setSubmitting] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  const [reference, setReference] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState('');
  const submissionInProgress = useRef(false);
  const idempotencyKey = useRef<string | null>(null);

  const submitQuote = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (submissionInProgress.current || submitted) return;
    submissionInProgress.current = true;
    setErrorMessage('');
    setSubmitting(true);
    const data = new FormData(event.currentTarget);
    const company = String(data.get('company') ?? '').trim();
    const address = String(data.get('address') ?? '').trim();
    const gstin = String(data.get('gstin') ?? '').trim();
    const message = String(data.get('message') ?? '').trim();
    const payload = {
      customerName: company,
      company,
      gstin,
      email: String(data.get('email') ?? '').trim(),
      phone: String(data.get('mobile') ?? '').trim(),
      service: 'Shipping Quote',
      requirements: message,
      location: address,
      source: 'website-quote-form',
    };

    try {
      const requestKey = idempotencyKey.current ?? (idempotencyKey.current = newSubmissionIdempotencyKey());
      const response = await fetchWithTimeout('/api/quotes', {
        method: 'POST',
        body: JSON.stringify(payload),
        headers: {
          'Content-Type': 'application/json',
          'Idempotency-Key': requestKey,
        },
      });
      const result: unknown = await response.json().catch(() => null);
      if (!response.ok) {
        setErrorMessage(isRecord(result) && typeof result.message === 'string'
          ? result.message
          : `We couldn't submit your quote request (HTTP ${response.status}). Please try again.`);
        return;
      }
      if (!isRecord(result) || result.ok !== true) {
        setErrorMessage('The quote service returned an unexpected response. Please try again.');
        return;
      }
      const requestReference = submissionReference(result);
      setReference(requestReference);
      setSubmitted(true);
      idempotencyKey.current = null;
    } catch (error) {
      console.warn('Quote request submission failed', error);
      setErrorMessage(error instanceof Error
        ? error.message
        : "We couldn't connect to the quote service. Please try again.");
    } finally {
      setSubmitting(false);
      submissionInProgress.current = false;
    }
  };

  if (submitted) {
    return (
      <div className="quote-submission-success">
        <ApplicationSuccessCard
          applicationType="Quote request"
          heading="Quote Request Received"
          referenceNumber={reference}
          message="Thank you. Our sales team has received your request and will contact you."
        />
        <div className="submission-success-actions">
          <button
            className="btn btn-outline"
            type="button"
            onClick={() => {
              setSubmitted(false);
              setReference(null);
              setErrorMessage('');
              idempotencyKey.current = null;
            }}
          >
            Send another request
          </button>
        </div>
      </div>
    );
  }

  return (
    <form className="quote-form" onSubmit={submitQuote} aria-busy={submitting}>
      <div className="quote-form-grid">
        <label className="quote-field">
          <span>Company Name <span className="form-required" aria-hidden="true">*</span></span>
          <input aria-label="Company Name" name="company" placeholder="Company Name" required autoComplete="organization" />
        </label>
        <label className="quote-field">
          <span>GSTIN <span className="form-optional">(optional)</span></span>
          <input aria-label="Your GSTIN" name="gstin" placeholder="Your GSTIN" autoComplete="off" />
        </label>
        <label className="quote-field">
          <span>Email <span className="form-required" aria-hidden="true">*</span></span>
          <input aria-label="Your email" name="email" type="email" placeholder="Your email" required autoComplete="email" />
        </label>
        <label className="quote-field">
          <span>Phone Number <span className="form-required" aria-hidden="true">*</span></span>
          <input aria-label="Phone Number" name="mobile" type="tel" placeholder="Phone Number" required autoComplete="tel" />
        </label>
        <label className="quote-field quote-form-wide">
          <span>Address <span className="form-optional">(optional)</span></span>
          <input aria-label="Address" name="address" placeholder="Address" autoComplete="street-address" />
        </label>
        <label className="quote-field quote-form-wide">
          <span>Your message <span className="form-optional">(optional)</span></span>
          <textarea aria-label="Your message" name="message" placeholder="Your message" rows={4} />
        </label>
      </div>
      <button className="btn btn-primary quote-submit" type="submit" disabled={submitting} data-testid="button-request-quote">
        {submitting
          ? <><span className="tracking-spinner" aria-hidden="true" />Submitting Request...</>
          : errorMessage ? 'Retry Quote Request' : 'Get My Quote'}
      </button>
      {errorMessage && (
        <div className="error-message" role="alert">
          <strong>Request Not Submitted</strong>
          <p>{errorMessage} Your entered information is preserved. Please try again.</p>
        </div>
      )}
    </form>
  );
}

export function HomePage() {
  const [, navigate] = useLocation();
  const [trackingNumber, setTrackingNumber] = useState('');
  const [trackingError, setTrackingError] = useState('');

  const submitHeroTracking = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const cleaned = trackingNumber.trim();
    if (!cleaned) {
      setTrackingError('Enter your consignment number to start tracking.');
      return;
    }

    setTrackingError('');
    navigate(`/tracking?consignment=${encodeURIComponent(cleaned)}`);
  };

  return (
    <>
      <section className="hero">
        <picture className="hero-photo-picture">
          <source srcSet={`${import.meta.env.BASE_URL}images/Wharehousing.webp`} type="image/webp" />
          <img
            className="hero-photo"
            src={`${import.meta.env.BASE_URL}images/Operation_Hub.png`}
            alt=""
            aria-hidden="true"
            fetchPriority="high"
            decoding="async"
            loading="eager"
          />
        </picture>
        <div className="container hero-layout">
          <div className="hero-content">
            <div className="eyebrow">Local knowledge. Wider reach.</div>
            <h1>Courier and cargo<br />that move you forward.</h1>
            <p>Courier, cargo and warehousing for personal and business shipments, connecting deliveries across India and beyond.</p>
            <div className="hero-actions">
              <Link className="btn btn-primary" href="/services#quote">Get a quote <ArrowRight size={15} /></Link>
              <Link className="btn btn-outline" href="/services">Explore services</Link>
            </div>
          </div>
          <div className="hero-tracking-wrap">
            <h2>Track Your Shipment</h2>
            <form className="hero-tracking" onSubmit={submitHeroTracking}>
              <label htmlFor="hero-track-number">AWB / Consignment Number</label>
              <input
                id="hero-track-number"
                aria-label="Tracking number"
                aria-describedby={trackingError ? 'hero-tracking-error' : undefined}
                aria-invalid={Boolean(trackingError)}
                autoComplete="off"
                onChange={(event) => {
                  setTrackingNumber(event.target.value);
                  if (trackingError) setTrackingError('');
                }}
                placeholder="Enter your AWB number"
                value={trackingNumber}
              />
              <button className="btn btn-primary" type="submit">Track</button>
            </form>
            {trackingError && <div className="hero-tracking-error" id="hero-tracking-error" role="alert">{trackingError}</div>}
          </div>
        </div>
      </section>
      <HomeStatistics />
      <section className="customer-marquee-section" aria-labelledby="customer-logos-title">
        <div className="container customer-marquee-heading">
          <span>Our customers</span>
          <h2 id="customer-logos-title">Moving business forward together.</h2>
        </div>
        <div className="customer-marquee" aria-label="Customer logos">
          <div className="customer-marquee-track">
            <div className="customer-logo-group">
              <img src={`${import.meta.env.BASE_URL}images/Essl.jpg`} alt="ESSL" loading="lazy" decoding="async" />
              <img src={`${import.meta.env.BASE_URL}images/Pharmed.png`} alt="Pharmed" loading="lazy" decoding="async" />
              <img src={`${import.meta.env.BASE_URL}images/varsity_education_management_logo.jpg`} alt="Varsity Education Management" loading="lazy" decoding="async" />
              <img src={`${import.meta.env.BASE_URL}images/Canon.png`} alt="Canon" loading="lazy" decoding="async" />
              <img src={`${import.meta.env.BASE_URL}images/FIncare.png`} alt="Fincare Small Finance Bank" loading="lazy" decoding="async" />
              <img src={`${import.meta.env.BASE_URL}images/Havells_Logo.svg.webp`} alt="Havells" loading="lazy" decoding="async" />
              <img src={`${import.meta.env.BASE_URL}images/hdfc-bank-ltd-phone-banking--new-delhi-delhi-banks-1a8wyfwsty.avif`} alt="HDFC Bank" loading="lazy" decoding="async" />
            </div>
            <div className="customer-logo-group" aria-hidden="true">
              <img src={`${import.meta.env.BASE_URL}images/Essl.jpg`} alt="" loading="lazy" decoding="async" />
              <img src={`${import.meta.env.BASE_URL}images/Pharmed.png`} alt="" loading="lazy" decoding="async" />
              <img src={`${import.meta.env.BASE_URL}images/varsity_education_management_logo.jpg`} alt="" loading="lazy" decoding="async" />
              <img src={`${import.meta.env.BASE_URL}images/Canon.png`} alt="" loading="lazy" decoding="async" />
              <img src={`${import.meta.env.BASE_URL}images/FIncare.png`} alt="" loading="lazy" decoding="async" />
              <img src={`${import.meta.env.BASE_URL}images/Havells_Logo.svg.webp`} alt="" loading="lazy" decoding="async" />
              <img src={`${import.meta.env.BASE_URL}images/hdfc-bank-ltd-phone-banking--new-delhi-delhi-banks-1a8wyfwsty.avif`} alt="" loading="lazy" decoding="async" />
            </div>
          </div>
        </div>
      </section>
      <section className="actions-band" aria-label="Quick actions">
        <div className="container quick-grid">
          <div className="quick-card"><Truck className="quick-icon" size={21} /><strong>Arrange a pickup</strong><p>Ask a nearby branch about pickup options in your area.</p><Link href="/contact">Find contact details <ArrowRight size={12} /></Link></div>
          <div className="quick-card"><Building2 className="quick-icon" size={21} /><strong>Business shipping</strong><p>Discuss recurring, bulk or time-sensitive shipments.</p><Link href="/business">Explore business options <ArrowRight size={12} /></Link></div>
        </div>
      </section>
      <section className="section">
        <div className="container intro-grid">
          <div className="intro-photo-wrap">
            <img className="intro-photo" src={`${import.meta.env.BASE_URL}images/Operation_Hub1.jpg`} alt="Atlant Global India operations hub at Kudlu Gate, Bengaluru" loading="lazy" decoding="async" />
            <div className="photo-caption">Operations hub · Kudlu Gate, Bengaluru.</div>
          </div>
          <div className="intro-copy">
            <div className="section-label">About Atlant Global India</div>
            <h2>Experience that moves business.</h2>
            <p>Established on July 2, 1990, Atlant Global India (Inc) operates under The Professional Couriers brand.</p>
            <p>Its team supports more than 3,000 clients with dependable shipment handling and connections across India and internationally.</p>
            <Link className="btn btn-navy" href="/about">Discover the company <ArrowRight size={14} /></Link>
          </div>
        </div>
      </section>
      <section className="section section-sm">
        <div className="container">
          <div className="section-label">Service range</div><h2>Services for the way you ship.</h2>
          <p className="section-lead">Explore domestic courier and cargo, time-sensitive options, international services and warehousing.</p>
          <div className="service-grid home-service-grid">
            {services.slice(0, 3).map((service) => <ServiceCard key={service.title} service={service} />)}
          </div>
          <Link className="text-link" href="/services">View all services <ArrowRight size={14} /></Link>
        </div>
      </section>
      <section className="section dark-section">
        <div className="container">
          <div className="section-label">The operating foundation</div>
          <h2>Built on experience.<br />Driven by service.</h2>
          <div className="home-facts">
            <div><strong>Fleet</strong><span>Own containerized vehicles with GPS tracking.</span></div>
            <div><strong>Visibility</strong><span>MIS shipment status updates.</span></div>
            <div><strong>Security</strong><span>CCTV at warehouse and branches.</span></div>
          </div>
        </div>
      </section>
      <section className="section section-sm">
        <div className="container home-route-cta">
          <div><div className="section-label">Here to help</div><h2>Let’s find the right next step.</h2></div>
          <div className="hero-actions"><Link className="btn btn-primary" href="/contact">Contact the team <ArrowRight size={14} /></Link></div>
        </div>
      </section>
    </>
  );
}

function HomeStatistics() {
  const sectionRef = useRef<HTMLElement>(null);
  const [counts, setCounts] = useState<number[]>(() => HOME_STATISTICS.map(() => 0));

  useEffect(() => {
    const section = sectionRef.current;
    if (!section) return;

    const finalCounts = HOME_STATISTICS.map(({ value }) => value);
    if (
      window.matchMedia('(prefers-reduced-motion: reduce)').matches ||
      typeof IntersectionObserver === 'undefined'
    ) {
      setCounts(finalCounts);
      return;
    }

    const duration = 1900;
    const stagger = 140;
    let animationFrame = 0;
    let startTime = 0;
    const observer = new IntersectionObserver((entries) => {
      if (!entries.some((entry) => entry.isIntersecting)) return;
      observer.disconnect();
      startTime = performance.now();

      const animateCounts = (now: number) => {
        let isComplete = true;
        const nextCounts = HOME_STATISTICS.map(({ value }, index) => {
          const progress = Math.max(0, Math.min(1, (now - startTime - index * stagger) / duration));
          if (progress < 1) isComplete = false;
          const easedProgress = 1 - Math.pow(1 - progress, 3);
          return Math.round(value * easedProgress);
        });

        setCounts(nextCounts);
        if (!isComplete) animationFrame = window.requestAnimationFrame(animateCounts);
      };

      animationFrame = window.requestAnimationFrame(animateCounts);
    }, { threshold: 0.25 });

    observer.observe(section);
    return () => {
      observer.disconnect();
      window.cancelAnimationFrame(animationFrame);
    };
  }, []);

  return (
    <section
      className="home-statistics-section section section-sm"
      aria-labelledby="home-statistics-heading"
      ref={sectionRef}
    >
      <div className="container home-statistics-layout">
        <div className="home-statistics-brand">
          <img
            src={`${import.meta.env.BASE_URL}images/The Professional Couriers Logo_Color.png`}
            alt="The Professional Couriers"
            loading="lazy"
            decoding="async"
          />
          <h2 id="home-statistics-heading">The Professional Couriers for Bengaluru South &amp; East</h2>
        </div>
        {HOME_STATISTICS.map((statistic, index) => (
          <div className="home-statistics-item" key={statistic.label}>
            <strong aria-label={`${HOME_STATISTICS_FORMATTER.format(statistic.value)}${statistic.showPlus === false ? '' : '+'}${statistic.unit ? ` ${statistic.unit}` : ''}`}>
              <span aria-hidden="true">
                {HOME_STATISTICS_FORMATTER.format(counts[index])}{statistic.showPlus === false ? '' : '+'}{statistic.unit && (
                  <span className="home-statistics-unit"> {statistic.unit}</span>
                )}
              </span>
            </strong>
            <span>{statistic.label}</span>
          </div>
        ))}
      </div>
    </section>
  );
}

function ServiceCard({ service }: { service: (typeof services)[number] }) {
  const Icon = service.icon;
  return (
    <article className="service-card">
      <div className="service-photo service-visual" aria-hidden="true">
        <picture>
          <source srcSet={`${import.meta.env.BASE_URL}images/${service.optimizedImage}`} type={service.optimizedImageType} />
          <img src={`${import.meta.env.BASE_URL}images/${service.image}`} alt="" loading="lazy" decoding="async" />
        </picture>
      </div>
      <div className="service-body">
        <h3><Icon size={17} aria-hidden="true" /> {service.title}</h3>
        <p>{service.text}</p>
        <p className="service-features">{service.features.join(' · ')}</p>
        <Link href="/services#quote">Enquire about this service <ArrowRight size={13} /></Link>
      </div>
    </article>
  );
}

export function ServicesPage() {
  return (
    <>
      <PageHeading eyebrow="Our services" title="Courier, cargo & warehousing." intro="Compare services for personal and business shipments. Contact our team to confirm availability, rates and delivery options for your route." />
      <section className="section section-sm">
        <div className="container">
          <div className="service-grid">
            {services.map((service) => <ServiceCard key={service.title} service={service} />)}
          </div>
        </div>
      </section>
      <section className="section quote-section" id="quote">
        <div className="container quote-container service-quote-cta">
          <h2>Request a Quote</h2>
          <p>Share your shipment details with our sales team and we’ll help you explore the right service for your needs.</p>
          <Link className="btn btn-primary" href="/quote">Get My Quote <ArrowRight size={14} /></Link>
        </div>
      </section>
      <section className="section dark-section">
        <div className="container service-support">
          <div><div className="section-label">Need help choosing?</div><h2>Tell us where it’s going.</h2><p className="section-lead">Share your pickup, delivery and shipment details. The team can help you discuss the available service options.</p></div>
          <div className="service-callout"><Check size={20} /><p>Pickup is available through nearby branches. Atlant Global India serves Bengaluru South and East.</p><Link className="btn btn-outline" href="/contact">Find contact details <ArrowRight size={14} /></Link></div>
          <div className="service-callout"><PackageCheck size={20} /><p>For a consignment already in transit, use our tracking page to see the latest status without leaving the website.</p><Link className="btn btn-outline" href="/tracking">Track a shipment <ArrowRight size={14} /></Link></div>
        </div>
      </section>
    </>
  );
}

export function QuotePage() {
  return (
    <section className="section quote-section quote-page-section">
      <div className="container quote-container">
        <h1>Request a Quote</h1>
        <p>If you have any sales queries, please take a moment to fill up this form and one of our sales representatives will contact you soon.</p>
        <QuoteForm />
      </div>
    </section>
  );
}

export function TrackingPage() {
  const [consignment, setConsignment] = useState('');
  const [loading, setLoading] = useState(false);
  const [trackingResult, setTrackingResult] = useState<{ trackingNumber: string; transactions: TrackingTransaction[]; isDemo: boolean } | null>(null);
  const trackingStatusRef = useRef<HTMLElement | null>(null);
  const [trackingError, setTrackingError] = useState('');
  const [trackingNotice, setTrackingNotice] = useState('');

  useEffect(() => {
    if (!trackingResult || !window.matchMedia('(max-width: 760px)').matches) return;

    const activeElement = document.activeElement;
    if (activeElement instanceof HTMLInputElement && activeElement.id === 'track-number') activeElement.blur();
    const scrollTimer = window.setTimeout(() => {
      trackingStatusRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }, 120);
    return () => window.clearTimeout(scrollTimer);
  }, [trackingResult]);

  const submit = async (event?: FormEvent<HTMLFormElement>, numberToTrack = consignment) => {
    event?.preventDefault();
    const cleaned = numberToTrack.trim();

    if (!cleaned) {
      setTrackingResult(null);
      setTrackingNotice('');
      setTrackingError('Enter your consignment number to start tracking.');
      return;
    }

    setLoading(true);
    setTrackingResult(null);
    setTrackingError('');
    setTrackingNotice('');

    const normalizedNumber = cleaned.toUpperCase();
    const demoTransactions = demoTrackingData[normalizedNumber];
    if (demoTransactions) {
      setLoading(true);
      await new Promise((resolve) => window.setTimeout(resolve, 350));
      setTrackingResult({ trackingNumber: normalizedNumber, transactions: demoTransactions, isDemo: true });
      setLoading(false);
      return;
    }

    const controller = new AbortController();
    const timeout = window.setTimeout(() => controller.abort(), 15_000);

    try {
      const response = await fetch('/api/tracking', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ trackingNumber: cleaned, source: 'website' }),
        signal: controller.signal,
      });
      const responseText = await response.text();
      if (!response.ok) {
        setTrackingError(trackingErrorForStatus(response.status));
        return;
      }

      let payload: unknown;
      try {
        payload = JSON.parse(responseText);
      } catch {
        setTrackingError('The tracking service returned an unreadable response. Please try again later.');
        return;
      }

      const transactions = trackingTransactionsFrom(payload);
      if (transactions.length === 0) {
        setTrackingNotice(
          `We couldn’t find tracking events for ${cleaned} yet. Please check the number or try again later.`,
        );
        return;
      }

      setTrackingResult({
        trackingNumber: mostRecentField(transactions, 'Pod_no') || cleaned,
        transactions,
        isDemo: false,
      });
    } catch (error) {
      if (error instanceof DOMException && error.name === 'AbortError') {
        setTrackingError(trackingErrorForStatus(504));
      } else {
        setTrackingError('We couldn’t connect to the tracking service. Please check your connection and try again.');
      }
    } finally {
      window.clearTimeout(timeout);
      setLoading(false);
    }
  };

  useEffect(() => {
    const initialNumber = new URLSearchParams(window.location.search).get('consignment')?.trim();
    if (!initialNumber) return;

    setConsignment(initialNumber);
    void submit(undefined, initialNumber);
  }, []);

  const transactions = trackingResult?.transactions ?? [];
  const latestTransaction = transactions[transactions.length - 1];
  const latestActivity = trackingField(latestTransaction, 'Activity') || 'Tracking update';
  const currentStageIndex = (() => {
    for (let index = transactions.length - 1; index >= 0; index -= 1) {
      const stageIndex = trackingStages.findIndex((stage) =>
        stage.matches(trackingField(transactions[index], 'Activity')),
      );
      if (stageIndex >= 0) return stageIndex;
    }
    return -1;
  })();
  const bookingTransaction = transactions.find((transaction) =>
    /booking|booked/i.test(trackingField(transaction, 'Activity')),
  );

  return (
    <div className="tracking-page">
      <section className="tracking-page-hero">
        <div className="container tracking-page-container">
          <div className="tracking-page-heading">
            <span className="tracking-page-eyebrow">Shipment visibility</span>
            <h1>Track Your Shipment</h1>
            <p>Enter the number from your booking receipt to view the latest available shipment updates.</p>
          </div>

          <form className="tracking-search-card" onSubmit={submit}>
            <label htmlFor="track-number">Consignment number</label>
            <div className="tracking-search-controls">
              <div className="tracking-search-input">
                <Search size={20} aria-hidden="true" />
                <input
                  id="track-number"
                  autoComplete="off"
                  value={consignment}
                  onChange={(event) => setConsignment(event.target.value)}
                  placeholder="Enter the AWB Number"
                  aria-describedby={trackingError ? 'tracking-feedback' : undefined}
                  data-testid="input-tracking-number"
                />
              </div>
              <button className="tracking-submit-button" type="submit" disabled={loading} data-testid="button-track">
                {loading ? <><span className="tracking-spinner" aria-hidden="true" />Searching</> : <>Track Now <ArrowRight size={17} aria-hidden="true" /></>}
              </button>
            </div>
            <p>Enter the POD or consignment number from your booking receipt.</p>
            <details className="tracking-demo-list">
              <summary>Try a demo AWB <span>10 sample numbers</span></summary>
              <div className="tracking-demo-numbers">
                {demoAwbNumbers.map((number) => (
                  <button
                    type="button"
                    key={number}
                    onClick={() => {
                      setConsignment(number);
                      setTrackingResult(null);
                      setTrackingError('');
                      setTrackingNotice('');
                    }}
                  >
                    {number}
                  </button>
                ))}
              </div>
            </details>
          </form>

          {loading && (
            <div className="tracking-feedback tracking-loading" role="status" aria-live="polite">
              <span className="tracking-spinner" aria-hidden="true" />
              <span>Finding your latest shipment updates…</span>
            </div>
          )}
          {trackingError && (
            <div className="tracking-feedback tracking-feedback-error" id="tracking-feedback" role="alert">
              <Circle size={18} aria-hidden="true" />
              <span>{trackingError}</span>
            </div>
          )}
          {trackingNotice && (
            <div className="tracking-feedback tracking-feedback-notice" role="status">
              <PackageCheck size={19} aria-hidden="true" />
              <span>{trackingNotice}</span>
            </div>
          )}

          {trackingResult && (
            <section className="tracking-result" aria-label="Shipment tracking result">
              {trackingResult.isDemo && (
                <div className="tracking-demo-banner" role="note">
                  Demo result — sample shipment events for preview only; this is not live carrier tracking.
                </div>
              )}
              <article className="tracking-status-panel" ref={trackingStatusRef}>
                <div className="tracking-status-topline">
                  <div className="tracking-status-icon"><Truck size={22} aria-hidden="true" /></div>
                  <div className="tracking-status-copy">
                    <span>Current shipment status</span>
                    <h2>{latestActivity}</h2>
                  </div>
                  <span className="tracking-status-badge"><span />{latestActivity}</span>
                </div>
                <div className="tracking-latest-event">
                  <MapPin size={17} aria-hidden="true" />
                  <span>{trackingField(latestTransaction, 'City') || 'Location not provided'}</span>
                  {trackingField(latestTransaction, 'Date') && <span>{trackingField(latestTransaction, 'Date')}</span>}
                  {trackingField(latestTransaction, 'Time') && <span>{trackingField(latestTransaction, 'Time')}</span>}
                </div>
              </article>

              <section className="tracking-journey-card" aria-labelledby="tracking-journey-title">
                <div className="tracking-section-heading">
                  <div>
                    <span>Progress</span>
                    <h2 id="tracking-journey-title">Shipment journey</h2>
                  </div>
                  <span>{trackingResult.trackingNumber}</span>
                </div>
                <ol className="tracking-timeline">
                  {trackingStages.map((stage, index) => {
                    const StageIcon = stage.icon;
                    let stageEvent: TrackingTransaction | undefined;
                    for (let eventIndex = transactions.length - 1; eventIndex >= 0; eventIndex -= 1) {
                      if (stage.matches(trackingField(transactions[eventIndex], 'Activity'))) {
                        stageEvent = transactions[eventIndex];
                        break;
                      }
                    }
                    const completed = currentStageIndex >= index;
                    const current = currentStageIndex === index;

                    return (
                      <li className={`tracking-stage${completed ? ' is-complete' : ''}${current ? ' is-current' : ''}`} key={stage.label}>
                        <span className="tracking-stage-icon">
                          <span className={`tracking-stage-icon-inner${current ? ' tracking-stage-active-icon' : ''}`}>
                            <StageIcon size={18} aria-hidden="true" />
                          </span>
                        </span>
                        <div className="tracking-stage-content">
                          <h3>{stage.label}</h3>
                          {stageEvent ? (
                            <p>
                              {(trackingField(stageEvent, 'Date') || trackingField(stageEvent, 'Time')) && (
                                <span className="tracking-stage-datetime">
                                  {trackingField(stageEvent, 'Date') && <span>{trackingField(stageEvent, 'Date')}</span>}
                                  {trackingField(stageEvent, 'Time') && <span>{trackingField(stageEvent, 'Time')}</span>}
                                </span>
                              )}
                              {trackingField(stageEvent, 'City') && (
                                <span className="tracking-stage-location">
                                  <MapPin size={13} aria-hidden="true" />
                                  {trackingField(stageEvent, 'City')}
                                </span>
                              )}
                            </p>
                          ) : <small>{completed ? 'Completed' : 'Awaiting update'}</small>}
                        </div>
                      </li>
                    );
                  })}
                </ol>
              </section>

              <section className="tracking-details-card" aria-label="Shipment details">
                <div className="tracking-detail">
                  <span>POD Number</span>
                  <strong>{mostRecentField(transactions, 'Pod_no') || trackingResult.trackingNumber}</strong>
                </div>
                <div className="tracking-detail">
                  <span>Receiver Name</span>
                  <strong>{mostRecentField(transactions, 'Receiver') || 'Not provided'}</strong>
                </div>
                <div className="tracking-detail">
                  <span>Booking Date</span>
                  <strong>{trackingField(bookingTransaction, 'Date') || trackingField(transactions[0], 'Date') || 'Not provided'}</strong>
                </div>
                <div className="tracking-detail">
                  <span>Pieces</span>
                  <strong>{mostRecentField(transactions, 'Pieces') || 'Not provided'}</strong>
                </div>
              </section>

              <details className="tracking-history">
                <summary><span>View Tracking History</span><ChevronDown size={18} aria-hidden="true" /></summary>
                <div className="tracking-history-list">
                  {transactions.slice().reverse().map((transaction, index) => (
                    <article className="tracking-history-event" key={`${trackingField(transaction, 'Forwardingno')}-${trackingField(transaction, 'Date')}-${index}`}>
                      <div className="tracking-history-event-heading">
                        <h3>{trackingField(transaction, 'Activity') || 'Shipment update'}</h3>
                        <span>{[trackingField(transaction, 'Date'), trackingField(transaction, 'Time')].filter(Boolean).join(' · ') || 'Time not provided'}</span>
                      </div>
                      <p><MapPin size={14} aria-hidden="true" />{trackingField(transaction, 'City') || 'Location not provided'}</p>
                      <dl>
                        {trackingHistoryFields.filter((field) => !['Date', 'Time', 'City', 'Activity'].includes(field) && trackingField(transaction, field)).map((field) => (
                          <div key={field}><dt>{field}</dt><dd>{trackingField(transaction, field)}</dd></div>
                        ))}
                      </dl>
                    </article>
                  ))}
                </div>
              </details>
            </section>
          )}
        </div>
      </section>
    </div>
  );
}

export function OpportunitiesPage() {
  return (
    <>
      <PageHeading
        eyebrow="Opportunities"
        title="Opportunities at Atlant Global India"
        intro="Explore current roles or apply to start a courier and logistics franchise."
      />

      <section className="section section-sm opportunities-page">
        <div className="container opportunities-grid">
          <Link href="/careers" className="opportunity-card opportunity-card-career">
            <div className="opportunity-card-inner">
              <span className="opportunity-tag">Career Opportunities</span>
              <h2>Find your next role.</h2>
              <p>Browse current openings, filter by role and location, and apply for a position that matches your experience.</p>
              <div className="opportunity-cta-row">
                <span>Explore Careers</span>
                <ArrowRight size={15} />
              </div>
              <div className="opportunity-meta-row">
                <span>Jobs</span>
                <span>Career opportunities</span>
                <span>Current openings</span>
              </div>
            </div>
          </Link>

          <Link href="/business" className="opportunity-card opportunity-card-business">
            <div className="opportunity-card-inner">
              <span className="opportunity-tag">Franchise Opportunities</span>
              <h2>Start your courier business.</h2>
              <p>Apply to build your own courier and logistics business with Atlant Global India.</p>
              <div className="opportunity-cta-row">
                <span>Apply for a Franchise</span>
                <ArrowRight size={15} />
              </div>
              <div className="opportunity-meta-row">
                <span>Courier</span>
                <span>Logistics</span>
                <span>Business application</span>
              </div>
            </div>
          </Link>
        </div>
      </section>
    </>
  );
}

export function BusinessPage() {
  const [submitting, setSubmitting] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  const [submissionError, setSubmissionError] = useState('');
  const [reference, setReference] = useState<string | null>(null);
  const submissionInProgress = useRef(false);
  const idempotencyKey = useRef<string | null>(null);

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (submissionInProgress.current) return;
    submissionInProgress.current = true;
    setSubmissionError('');
    setSubmitting(true);
    const formData = new FormData(event.currentTarget);
    const payload = {
      name: String(formData.get('name') ?? '').trim(),
      email: String(formData.get('email') ?? '').trim(),
      phone: String(formData.get('phone') ?? '').trim(),
      postalCode: String(formData.get('postalCode') ?? '').trim(),
      experienceYears: String(formData.get('experienceYears') ?? '').trim(),
      interestedInFranchise: String(formData.get('interestedInFranchise') ?? ''),
      startTimeline: String(formData.get('startTimeline') ?? '').trim(),
      operatingLocation: String(formData.get('operatingLocation') ?? '').trim(),
      gstRegistered: String(formData.get('gstRegistered') ?? ''),
      message: String(formData.get('message') ?? '').trim(),
    };

    try {
      const requestKey = idempotencyKey.current ?? (idempotencyKey.current = newSubmissionIdempotencyKey());
      const response = await fetchWithTimeout('/api/franchise-applications', {
        method: 'POST',
        body: JSON.stringify(payload),
        headers: {
          'Content-Type': 'application/json',
          'Idempotency-Key': requestKey,
        },
      });
      const result: unknown = await response.json().catch(() => null);
      if (!response.ok) {
        setSubmissionError(isRecord(result) && typeof result.message === 'string'
          ? result.message
          : `We couldn't submit your application (HTTP ${response.status}). Please try again.`);
        return;
      }
      if (!isRecord(result) || result.ok !== true) {
        setSubmissionError('The application service returned an unexpected response. Please try again.');
        return;
      }
      setReference(submissionReference(result));
      setSubmitted(true);
      idempotencyKey.current = null;
    } catch (error) {
      console.warn('Franchise application submission failed', error);
      setSubmissionError(error instanceof Error
        ? error.message
        : "We couldn't connect to the application service. Please try again.");
    } finally {
      setSubmitting(false);
      submissionInProgress.current = false;
    }
  };

  return (
    <section className="section section-sm franchise-page">
      <div className="container franchise-container">
        <div className="franchise-intro">
          <div className="franchise-intro-copy">
            <h1>Start Your Courier &amp; Logistics Business with Atlant Global India</h1>
            <p>Looking to start your own courier and logistics business with the backing of an established network and proven operational expertise?</p>
            <p>Start with Atlant Global India Inc. and build a courier and logistics business supported by The Professional Couriers network.</p>
            <p>With decades of experience in the courier and cargo industry, Atlant Global India provides the infrastructure and operational support you need to build your business.</p>
          </div>
        </div>
        <div className="franchise-application-layout">
          {submitted ? (
            <div className="franchise-submission-success">
              <ApplicationSuccessCard
                applicationType="Franchise application"
                referenceNumber={reference}
                message="Thank you. We have received your franchise application and our team will review your details."
                branding="franchise"
              />
              <div className="submission-success-actions">
                <button
                  className="btn btn-outline"
                  type="button"
                  onClick={() => {
                    setSubmitted(false);
                    setReference(null);
                    idempotencyKey.current = null;
                  }}
                >
                  Submit another application
                </button>
                <Link className="btn btn-primary" href="/contact">Contact the team</Link>
              </div>
            </div>
          ) : (
            <form className="franchise-form" onSubmit={handleSubmit} aria-busy={submitting}>
              <div className="franchise-form-heading">
                <div>
                  <span>Franchise application</span>
                  <h2>Tell us about your plans</h2>
                  <p>Share a few details so our team can help you take the next step.</p>
                </div>
                <span className="franchise-required-note"><span aria-hidden="true">*</span> Required fields</span>
              </div>
              <label className="franchise-field">
                <span>Name <span className="form-required" aria-hidden="true">*</span></span>
                <input aria-label="Name" name="name" placeholder="Name" required autoComplete="name" />
              </label>
              <label className="franchise-field">
                <span>Email <span className="form-required" aria-hidden="true">*</span></span>
                <input aria-label="Email" name="email" type="email" placeholder="Email" required autoComplete="email" />
              </label>
              <label className="franchise-field">
                <span>Mobile number <span className="form-required" aria-hidden="true">*</span></span>
                <input aria-label="Mobile number" name="phone" type="tel" placeholder="Mobile no" required autoComplete="tel" />
              </label>
              <label className="franchise-field">
                <span>Post code <span className="form-required" aria-hidden="true">*</span></span>
                <input aria-label="Post code" name="postalCode" placeholder="Post code" required autoComplete="postal-code" />
              </label>
              <label className="franchise-field">
                <span>Years of courier/logistics experience <span className="form-required" aria-hidden="true">*</span></span>
                <input aria-label="Years of courier, logistics, or express cargo experience" name="experienceYears" placeholder="e.g. 3 years" required />
              </label>
              <label className="franchise-field">
                <span>When can you start? <span className="form-required" aria-hidden="true">*</span></span>
                <input aria-label="When can you start?" name="startTimeline" placeholder="e.g. within 1 month" required />
              </label>
              <label className="franchise-field franchise-field-wide">
                <span>Operating location <span className="form-required" aria-hidden="true">*</span></span>
                <input aria-label="Operating location" name="operatingLocation" placeholder="Operating location?" required />
              </label>
              <fieldset className="franchise-choice">
                <legend>Interested to earn as a channel partner with Atlant Global? <span className="form-required" aria-hidden="true">*</span></legend>
                <div className="franchise-choice-options">
                  <label><input type="radio" name="interestedInFranchise" value="Yes" defaultChecked required /><span>Yes</span></label>
                  <label><input type="radio" name="interestedInFranchise" value="No" /><span>No</span></label>
                </div>
              </fieldset>
              <fieldset className="franchise-choice">
                <legend>Are you registered under GST? <span className="form-required" aria-hidden="true">*</span></legend>
                <div className="franchise-choice-options">
                  <label><input type="radio" name="gstRegistered" value="Yes" defaultChecked required /><span>Yes</span></label>
                  <label><input type="radio" name="gstRegistered" value="No" /><span>No</span></label>
                </div>
              </fieldset>
              <label className="franchise-field franchise-field-wide">
                <span>Enter your query <span className="form-optional">(optional)</span></span>
                <textarea aria-label="Enter your query" name="message" placeholder="Enter your query" rows={4} />
              </label>
              {submissionError && <div className="error-message" role="alert"><strong>Application Not Submitted</strong><p>{submissionError} Your entered information is preserved. Please try again.</p></div>}
              <button className="btn btn-primary" type="submit" disabled={submitting}>
                {submitting
                  ? <><span className="tracking-spinner" aria-hidden="true" />Submitting Application...</>
                  : <>{submissionError ? 'Retry Application' : 'Submit Application'}<ArrowRight size={15} aria-hidden="true" /></>}
              </button>
            </form>
          )}
          <aside className="franchise-application-visual">
            <img
              src={`${import.meta.env.BASE_URL}images/franchise-network-holographic.svg`}
              alt="Crimson holographic illustration of franchise hubs connected across a courier network"
            />
            <div className="franchise-application-visual-shade" />
            <div className="franchise-application-visual-caption">
              <strong>Build your local courier business.</strong>
              <span>Grow with an established network and trusted logistics support.</span>
            </div>
          </aside>
        </div>
      </div>
    </section>
  );
}

export function AboutPage() {
  const benefits = [
    {
      icon: MapPin,
      title: 'Reach',
      description: 'Atlant Global India provides parcel and document delivery services to even the most remote locations, including Tier 2 and Tier 3 cities across India.',
    },
    {
      icon: CheckCircle2,
      title: 'Economical Pricing',
      description: 'Thanks to the Hub and Spoke concept by TPC, we provide premium courier services at highly competitive market rates.',
    },
    {
      icon: FileText,
      title: 'MIS',
      description: 'We provide live updates on the status of consignments for our valuable customers.',
    },
    {
      icon: Truck,
      title: 'GPS Enabled Vehicles',
      description: 'Our fleet of containerized vehicles is equipped with GPS tracking systems to ensure secure and efficient transportation.',
    },
    {
      icon: Warehouse,
      title: '24/7 CCTV Footage',
      description: 'Our warehouses and branches are equipped with CCTV surveillance to ensure the secure handling of valuable consignments.',
    },
    {
      icon: PackageCheck,
      title: 'Pickup Services',
      description: 'Customers can avail themselves of our door pickup service without additional pickup charges. To use this facility, customers can contact their nearest branch.',
      branchesLink: true,
    },
  ];

  return (
    <>
      <section className="page-heading section">
        <div className="container">
          <div className="section-label">Our Company</div>
          <h1>Your Trusted Partner for Courier and Cargo Services</h1>
        </div>
      </section>
      <section className="section section-sm" id="infrastructure">
        <div className="container intro-grid">
          <div className="intro-photo-wrap"><picture className="intro-photo-picture"><source srcSet={`${import.meta.env.BASE_URL}images/Wharehousing.webp`} type="image/webp" /><img className="intro-photo" src={`${import.meta.env.BASE_URL}images/Operation_Hub.png`} alt="Atlant Global India operations hub at Kudlu Gate, Bengaluru" loading="lazy" decoding="async" /></picture></div>
          <div className="intro-copy">
            <p>Established on 2 July 1990 by Mr. Suresh Surendranath Nair, Atlant Global India Inc. provides domestic and international courier and cargo solutions under The Professional Couriers brand.</p>
            <p>We serve Bengaluru South and East through a network of 65 branches across key locations. With a focus on reliable service, efficient operations and customer satisfaction, we help businesses manage their shipping and logistics requirements.</p>
            <p>Our distribution hub at Kudlu Gate, Hosur Road, Bengaluru, handles approximately 1.5 lakh documents and 650 tonnes of non-document shipments per month. Our fleet of GPS-tracked, containerized vehicles supports shipment movement between distribution hubs across South India.</p>
            <p>Serving more than 3,000 customers, we continue to strengthen our infrastructure, improve connectivity and expand our operational capabilities to meet changing customer needs.</p>
          </div>
        </div>
      </section>
      <section className="section section-sm about-why" aria-labelledby="about-why-title">
        <div className="container">
          <div className="section-label">Why choose us</div>
          <h2 id="about-why-title">Service built around your needs.</h2>
          <p className="section-lead">Local expertise, connected operations and practical support for your shipments.</p>
          <div className="about-benefit-grid">
            {benefits.map(({ icon: Icon, title, description, branchesLink }) => (
              <article className="about-benefit-card" key={title}>
                <span className="about-benefit-icon"><Icon size={21} aria-hidden="true" /></span>
                <h3>{title}</h3>
                <p>{description}</p>
                {branchesLink && (
                  <Link className="about-benefit-link" href="/contact#branches">
                    View Our Branches <ArrowRight size={14} aria-hidden="true" />
                  </Link>
                )}
              </article>
            ))}
          </div>
        </div>
      </section>
      <section className="section section-sm" id="leadership">
        <div className="container">
          <h2>Meet Our CEO</h2>
          <div className="leadership">
            <img className="portrait-image" src={`${import.meta.env.BASE_URL}images/CEO-compressed-1-e1562394173820-180x220.jpg`} alt="Mr. Suresh Surendranath Nair, Chief Executive Officer" loading="lazy" decoding="async" />
            <div>
              <h3>Suresh Surendranath Nair</h3>
              <div className="role">CEO</div>
              <p>“With over three decades of experience in the courier and cargo industry, Atlant Global India Inc. continues to adapt to changing business needs and industry developments. By modernizing our infrastructure and improving our operational capabilities, we remain committed to providing reliable services and meeting our customers’ evolving expectations.”</p>
            </div>
          </div>
        </div>
      </section>
    </>
  );
}

type ShippingMethod = 'surface' | 'air';

interface ShippingMethodConfig {
  id: ShippingMethod;
  name: string;
  subtitle: string;
  divisor: number;
  formula: string;
}

const SHIPPING_METHODS: Record<ShippingMethod, ShippingMethodConfig> = {
  surface: {
    id: 'surface',
    name: 'Surface Cargo (Road / Sea)',
    subtitle: 'Divisor: 5,000',
    divisor: 5000,
    formula: 'Length (cm) x Width (cm) x Height (cm) / 5000',
  },
  air: {
    id: 'air',
    name: 'Air Cargo',
    subtitle: 'Divisor: 6,000',
    divisor: 6000,
    formula: 'Length (cm) × Width (cm) × Height (cm) ÷ 6000',
  },
};

export function VolumetricCalculator() {
  const [method, setMethod] = useState<ShippingMethod>('surface');
  const [length, setLength] = useState<string>('');
  const [width, setWidth] = useState<string>('');
  const [height, setHeight] = useState<string>('');
  const [calculatedResult, setCalculatedResult] = useState<number | null>(null);
  const [validationError, setValidationError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<{ length?: boolean; width?: boolean; height?: boolean }>({});

  const activeConfig = SHIPPING_METHODS[method];

  const validateAndCalculate = (
    selectedMethod: ShippingMethod,
    lStr: string,
    wStr: string,
    hStr: string,
  ): boolean => {
    const lTrim = lStr.trim();
    const wTrim = wStr.trim();
    const hTrim = hStr.trim();

    if (!lTrim || !wTrim || !hTrim) {
      setValidationError(null);
      setFieldErrors({});
      setCalculatedResult(null);
      return false;
    }

    const lNum = Number(lTrim);
    const wNum = Number(wTrim);
    const hNum = Number(hTrim);

    const errors: { length?: boolean; width?: boolean; height?: boolean } = {};
    if (!Number.isFinite(lNum) || lNum <= 0) errors.length = true;
    if (!Number.isFinite(wNum) || wNum <= 0) errors.width = true;
    if (!Number.isFinite(hNum) || hNum <= 0) errors.height = true;

    if (errors.length || errors.width || errors.height) {
      setValidationError('Dimensions must be valid positive numbers greater than 0.');
      setFieldErrors(errors);
      setCalculatedResult(null);
      return false;
    }

    setFieldErrors({});
    setValidationError(null);
    const divisor = SHIPPING_METHODS[selectedMethod].divisor;
    const volumetricWeight = (lNum * wNum * hNum) / divisor;
    setCalculatedResult(volumetricWeight);
    return true;
  };

  const handleMethodChange = (newMethod: ShippingMethod) => {
    setMethod(newMethod);
    validateAndCalculate(newMethod, length, width, height);
  };

  const handleInputChange = (field: 'length' | 'width' | 'height', value: string) => {
    const nextLength = field === 'length' ? value : length;
    const nextWidth = field === 'width' ? value : width;
    const nextHeight = field === 'height' ? value : height;
    setLength(nextLength);
    setWidth(nextWidth);
    setHeight(nextHeight);
    validateAndCalculate(method, nextLength, nextWidth, nextHeight);
  };

  const handleReset = () => {
    setMethod('surface');
    setLength('');
    setWidth('');
    setHeight('');
    setCalculatedResult(null);
    setValidationError(null);
    setFieldErrors({});
  };

  return (
    <div className="calculator" aria-labelledby="calc-heading">
      <div className="section-label">Shipping reference</div>
      <h3 id="calc-heading">Volumetric weight calculator</h3>
      <p className="calc-intro">
        Estimate volumetric weight for road/sea or air consignments. The chargeable weight will be the greater of actual gross weight and volumetric weight.
      </p>

      {/* Shipping Method Selector */}
      <div className="calc-mode-selector">
        <label className="calc-section-title">Shipping Method</label>
        <div className="calc-mode-group" role="radiogroup" aria-label="Shipping Method">
          <button
            type="button"
            role="radio"
            aria-checked={method === 'surface'}
            className={`calc-mode-btn ${method === 'surface' ? 'active' : ''}`}
            onClick={() => handleMethodChange('surface')}
            data-testid="calc-mode-surface"
          >
            <span className="calc-mode-icon" aria-hidden="true">
              <Truck size={18} />
            </span>
            <span className="calc-mode-content">
              <strong>Surface Cargo (Road / Sea)</strong>
              <small>Divisor: 5,000</small>
            </span>
          </button>

          <button
            type="button"
            role="radio"
            aria-checked={method === 'air'}
            className={`calc-mode-btn ${method === 'air' ? 'active' : ''}`}
            onClick={() => handleMethodChange('air')}
            data-testid="calc-mode-air"
          >
            <span className="calc-mode-icon" aria-hidden="true">
              <Plane size={18} />
            </span>
            <span className="calc-mode-content">
              <strong>Air Cargo</strong>
              <small>Divisor: 6,000</small>
            </span>
          </button>
        </div>
      </div>

      {/* Input Dimensions */}
      <div>
        <div className="calc-row">
          <div className="calc-input-wrap">
            <label htmlFor="calc-length">Length (cm) *</label>
            <input
              className={`calc-input ${fieldErrors.length ? 'input-error' : ''}`}
              id="calc-length"
              type="number"
              min="0.01"
              step="any"
              placeholder="e.g. 100"
              value={length}
              onChange={(e) => handleInputChange('length', e.target.value)}
              aria-invalid={fieldErrors.length ? 'true' : 'false'}
              data-testid="input-calc-length"
            />
          </div>
          <div className="calc-input-wrap">
            <label htmlFor="calc-width">Width (cm) *</label>
            <input
              className={`calc-input ${fieldErrors.width ? 'input-error' : ''}`}
              id="calc-width"
              type="number"
              min="0.01"
              step="any"
              placeholder="e.g. 50"
              value={width}
              onChange={(e) => handleInputChange('width', e.target.value)}
              aria-invalid={fieldErrors.width ? 'true' : 'false'}
              data-testid="input-calc-width"
            />
          </div>
          <div className="calc-input-wrap">
            <label htmlFor="calc-height">Height (cm) *</label>
            <input
              className={`calc-input ${fieldErrors.height ? 'input-error' : ''}`}
              id="calc-height"
              type="number"
              min="0.01"
              step="any"
              placeholder="e.g. 40"
              value={height}
              onChange={(e) => handleInputChange('height', e.target.value)}
              aria-invalid={fieldErrors.height ? 'true' : 'false'}
              data-testid="input-calc-height"
            />
          </div>
        </div>

        {/* Action Buttons */}
        <div className="calc-actions">
          <button
            type="button"
            className="btn btn-outline calc-btn-reset"
            onClick={handleReset}
            data-testid="btn-calc-reset"
          >
            <RotateCcw size={14} aria-hidden="true" />
            Reset
          </button>
        </div>
      </div>

      {/* Friendly Validation Error Message */}
      {validationError && (
        <div className="calc-error-banner" role="alert" data-testid="calc-error-message">
          <Circle size={16} aria-hidden="true" />
          <span>{validationError}</span>
        </div>
      )}

      {/* Result Display */}
      <div className="calc-result-panel" data-testid="calc-result-panel">
        <div className="calc-result-top">
          <div className="calc-result-label">
            <span>Volumetric Weight</span>
            <small className="calc-result-subtext">
              {activeConfig.name} · Divisor: {activeConfig.divisor.toLocaleString()}
            </small>
          </div>
          <div className="calc-result-value">
            <strong>{calculatedResult !== null ? `${calculatedResult.toFixed(2)} kg` : '—'}</strong>
          </div>
        </div>

        <div className="calc-formula-display">
          <span className="calc-formula-tag">Active Formula</span>
          <code>
            {calculatedResult !== null && length && width && height
              ? `${Number(length)} × ${Number(width)} × ${Number(height)} ÷ ${activeConfig.divisor} = ${calculatedResult.toFixed(2)} kg`
              : `${activeConfig.formula} = Volumetric Weight (kg)`}
          </code>
        </div>

        <div className="calc-notes">
          <p>
            <strong>Commercial Freight Rule:</strong> Courier and cargo carriers apply charges on the basis of chargeable weight, which is whichever is higher between actual gross weight and volumetric weight.
          </p>
        </div>

        <div className="calc-footer-cta">
          <Link className="btn btn-primary btn-sm" href="/services#quote">
            Request a Quote for this Consignment <ArrowRight size={13} aria-hidden="true" />
          </Link>
        </div>
      </div>
    </div>
  );
}

export function ResourcesPage() {
  const [activeFaq, setActiveFaq] = useState<number | null>(0);
  return (
    <>
      <PageHeading eyebrow="Resources" title="Helpful answers for shipping." intro="Browse answers to common questions, practical shipment notes and a volumetric weight estimate. Contact the team to confirm service availability and applicable terms." />
      <section className="section section-sm">
        <div className="container resource-grid">
          <div>
            <div className="section-label">Frequently asked questions</div><h2>Plan with confidence.</h2>
            <div className="faq-list">
              {faqs.map((faq, index) => <div className="faq-item" key={faq.q}>
                <button className="faq-question" aria-expanded={activeFaq === index} onClick={() => setActiveFaq(activeFaq === index ? null : index)} data-testid={`button-faq-${index}`}>{faq.q}<ChevronDown size={16} /></button>
                {activeFaq === index && <div className="faq-answer">{faq.a}</div>}
              </div>)}
            </div>
            <a className="faq-link" href={`mailto:${EMAIL}?subject=${encodeURIComponent('Shipping question')}`}>Ask Atlant Global India <ArrowRight size={13} /></a>
          </div>
          <VolumetricCalculator />
        </div>
      </section>
      <section className="section">
        <div className="container">
          <div className="section-label">Shipping notes</div><h2>Know what to ask before you ship.</h2>
          <div className="resources-cards">
            <article className="resource-card"><span className="resource-cat">Shipping basics</span><h3>Preparing a consignment</h3><p>Confirm packaging, service availability and shipment details with a nearby branch.</p><a href={`mailto:${EMAIL}?subject=${encodeURIComponent('Packaging and shipment preparation question')}`}>Ask the team <ArrowRight size={12} /></a></article>
            <article className="resource-card"><span className="resource-cat">Business shipping</span><h3>Planning recurring shipments</h3><p>Share locations, shipment type and expected frequency in a business enquiry.</p><Link href="/business">Start a business enquiry <ArrowRight size={12} /></Link></article>
            <article className="resource-card"><span className="resource-cat">Shipment visibility</span><h3>Need a consignment update?</h3><p>Use the tracking page to review the latest status and contact Atlant Global India if you need further assistance.</p><Link href="/tracking">Go to tracking <ArrowRight size={12} /></Link></article>
          </div>
        </div>
      </section>
    </>
  );
}

type BranchRecord = {
  code: string;
  area: string;
  franchisee: string;
  landline: string | null;
  mobile: string | null;
  address: string;
};

const mainOffices = [
  {
    name: 'Corporate Office',
    address: '#136, 7th Cross, 29th Main Road, Lake Road, BTM 2nd Stage, Bengaluru, Karnataka 560076',
    pincode: '560076',
    mapUrl: 'https://maps.app.goo.gl/t9Ljtz6LNqMoBau69',
  },
  {
    name: 'Operations Office · Kudlu Gate',
    address: 'VJPQ+H74, 51/2, Chikka Begur Gate, Lakshmi Layout Main Rd, Hosur, Bengaluru, Karnataka 560068',
    pincode: '560068',
  },
];

const getMapSearchUrl = (destination: string) =>
  `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(destination)}`;

const normalizeOfficeSearchText = (value: string) =>
  value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();

export function ContactPage() {
  const [query, setQuery] = useState('');
  const [offices, setOffices] = useState<BranchRecord[]>(officesData as BranchRecord[]);
  const [isBranchListOpen, setIsBranchListOpen] = useState(
    () => typeof window !== 'undefined' && window.location.hash === '#branches',
  );
  const branchSearchRef = useRef<HTMLDivElement>(null);
  const branchToggleRef = useRef<HTMLButtonElement>(null);
  const queryTerms = normalizeOfficeSearchText(query).split(/\s+/).filter(Boolean);
  const filteredOffices = offices.filter((office) => {
    const searchableValues = [
      office.code,
      office.area,
      office.franchisee,
      office.landline ?? '',
      office.mobile ?? '',
      office.address,
    ];
    const searchableText = normalizeOfficeSearchText(searchableValues.join(' '));
    const searchableDigits = searchableValues.map((value) => value.replace(/\D/g, '')).join(' ');
    return queryTerms.every((term) => (
      searchableText.includes(term) || (/^\d+$/.test(term) && searchableDigits.includes(term))
    ));
  });

  useEffect(() => {
    let active = true;
    void fetch('/api/offices', { cache: 'no-store' })
      .then(async (response) => {
        const payload: unknown = await response.json().catch(() => null);
        if (!response.ok) throw new Error('Unable to load managed office records.');
        if (
          !payload ||
          typeof payload !== 'object' ||
          !('managed' in payload) ||
          typeof payload.managed !== 'boolean' ||
          !('offices' in payload) ||
          !Array.isArray(payload.offices)
        ) {
          throw new Error('The office directory returned an unexpected response.');
        }
        if (active && payload.managed) {
          setOffices(payload.offices.filter((office): office is BranchRecord =>
            Boolean(office) &&
            typeof office === 'object' &&
            typeof office.code === 'string' &&
            typeof office.area === 'string' &&
            typeof office.franchisee === 'string' &&
            typeof office.address === 'string',
          ));
        }
      })
      .catch((error: unknown) => {
        console.warn('Managed office directory unavailable; using the published website directory.', error);
      });
    return () => { active = false; };
  }, []);

  useEffect(() => {
    if (window.location.hash !== '#branches') return;
    setIsBranchListOpen(true);
    window.requestAnimationFrame(() => {
      document.getElementById('branches')?.scrollIntoView({ block: 'start' });
    });
  }, []);

  useEffect(() => {
    if (!isBranchListOpen) return;

    const handlePointerDown = (event: PointerEvent) => {
      if (event.target instanceof Node && !branchSearchRef.current?.contains(event.target)) {
        setIsBranchListOpen(false);
      }
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setIsBranchListOpen(false);
        branchToggleRef.current?.focus();
      }
    };

    document.addEventListener('pointerdown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('pointerdown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [isBranchListOpen]);

  return (
    <>
      <PageHeading
        eyebrow="Contact & branches"
        title="Find an office or get in touch."
        intro="Contact Atlant Global India for service and pickup enquiries in Bengaluru South and East. Search the listed offices by area or PIN code, or reach the team by phone or email."
        image={{
          src: '/images/BangloreSouth%20East.png',
          alt: 'Map highlighting the Bengaluru South and Bengaluru East service areas.',
          hotspots: [
            { id: 'south', label: 'Bengaluru South' },
            { id: 'east', label: 'Bengaluru East' },
          ],
        }}
      />
      <section className="section section-sm">
        <div className="container">
          <div className="branch-search-heading" id="branches">
            <div className="section-label">Find a listed office</div>
            <h2>Search by area or PIN code.</h2>
          </div>
          <div className="primary-office-grid">
            {mainOffices.map((office) => <article className="contact-card" key={office.name}>
              <h3>{office.name}</h3>
              <p><MapPin size={14} /> {office.address}</p>
              <p><MapPin size={14} /> PIN code: {office.pincode}</p>
              <p><Phone size={14} /> <a href={`tel:${PHONE}`}>+91 7411 708 958</a></p>
              <p><Clock3 size={14} /> Monday–Saturday, 10am–6pm</p>
              <div className="contact-links">
                <a href={office.mapUrl ?? getMapSearchUrl(office.address)} target="_blank" rel="noopener noreferrer">View on map <ArrowUpRight size={12} /></a>
                <a href={`tel:${PHONE}`}>Call +91 7411 708 958</a>
              </div>
            </article>)}
          </div>
          <div className="branch-search" ref={branchSearchRef}>
            <label className="sr-only" htmlFor="branch-search">Search office by area or PIN code</label>
            <input
              id="branch-search"
              value={query}
              onChange={(event) => {
                setQuery(event.target.value);
                if (event.target.value.trim()) setIsBranchListOpen(true);
              }}
              placeholder="Search office by area or PIN code"
              data-testid="input-branch-search"
            />
            <button
              ref={branchToggleRef}
              className="btn btn-outline branch-dropdown-trigger"
              type="button"
              aria-expanded={isBranchListOpen}
              aria-controls="branch-directory-panel"
              onClick={() => setIsBranchListOpen((open) => !open)}
            >
              View Branches <ChevronDown size={16} aria-hidden="true" />
            </button>
            <div
              id="branch-directory-panel"
              className={`branch-dropdown-panel${isBranchListOpen ? ' is-open' : ''}`}
              role="region"
              aria-label="Branch locations"
              aria-hidden={!isBranchListOpen}
              inert={!isBranchListOpen}
            >
              {filteredOffices.length > 0 ? (
                <div className="contact-grid">
                  {filteredOffices.map((office) => <article className="contact-card" key={`${office.address}-${office.mobile ?? 'team'}`}>
                    <h3>Branch Code: {office.code}</h3>
                    <div className="branch-result-details">
                      <p><strong>Area:</strong><span>{office.area}</span></p>
                      <p><strong>Franchisee:</strong><span>{office.franchisee}</span></p>
                      <p><strong>Address:</strong><span>{office.address}</span></p>
                      {office.landline && <p><strong>Landline:</strong><span><a href={`tel:${office.landline}`}>{office.landline}</a></span></p>}
                      {office.mobile && <p><strong>Mobile:</strong><span><a href={`tel:${office.mobile}`}>{office.mobile}</a></span></p>}
                    </div>
                    <div className="contact-links">
                      <a href={getMapSearchUrl(office.address)} target="_blank" rel="noopener noreferrer">View on map <ArrowUpRight size={12} /></a>
                    </div>
                  </article>)}
                </div>
              ) : (
                <div className="branch-result" role="status">No branches found. Please try another search.</div>
              )}
            </div>
          </div>
        </div>
      </section>
      <section className="section network-band">
        <div className="container contact-bottom-grid">
          <div><div className="section-label">Get in touch</div><h2>Speak with the team.</h2><div className="contact-methods"><p><Phone size={15} /><a href={`tel:${PHONE}`}>+91 7411 708 958</a></p><p><Headset size={15} /><a href={`mailto:${EMAIL}`}>{EMAIL}</a></p><p><Clock3 size={15} />Monday–Saturday, 10am–6pm</p></div></div>
          <div className="contact-note"><h3>Pickup through nearby branches</h3><p>Pickup is available through nearby branches. Contact Atlant Global India to confirm options for your area.</p><Link className="btn btn-primary" href="/services">View services <ArrowRight size={14} /></Link></div>
        </div>
      </section>
    </>
  );
}

export function NotFoundPage() {
  return (
    <section className="page-heading section site-error-page">
      <div className="container not-found">
        <div className="section-label">404 · Page not found</div>
        <h1>Oops! The page you're looking for could not be found.</h1>
        <p>The link may be out of date, or the page may have moved.</p>
        <div className="site-error-actions">
          <Link className="btn btn-primary" href="/">Go to Homepage <ArrowRight size={14} /></Link>
          <button className="btn btn-outline" type="button" onClick={() => window.history.back()}>Go Back</button>
        </div>
      </div>
    </section>
  );
}

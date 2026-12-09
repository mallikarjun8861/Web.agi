export const publicPageMeta = {
  "/": {
    title: "Courier & Cargo Services in Bengaluru | Atlant Global India",
    description:
      "Courier, cargo and warehousing services for Bengaluru South and East, with access to domestic and international destinations through The Professional Couriers.",
  },
  "/services": {
    title: "Courier, Cargo & Warehousing Services | Atlant Global India",
    description:
      "Explore Domestic, Pro Premium, Priority Class, International and Warehousing services from Atlant Global India, serving Bengaluru South and East.",
  },
  "/quote": {
    title: "Request a Shipping Quote | Atlant Global India",
    description:
      "Share your route and shipment details to enquire about courier, cargo or warehousing services from Atlant Global India in Bengaluru.",
  },
  "/tracking": {
    title: "Shipment Tracking | Atlant Global India",
    description:
      "Enter your AWB, POD or consignment number to check the latest shipment status on the Atlant Global India website.",
  },
  "/opportunities": {
    title: "Careers & Franchise Opportunities | Atlant Global India",
    description:
      "Explore careers or apply to start a courier and logistics franchise with Atlant Global India.",
  },
  "/business": {
    title: "Start a Courier Franchise | Atlant Global India",
    description:
      "Apply to start a courier and logistics franchise with Atlant Global India. Share your experience, location and availability.",
  },
  "/about": {
    title: "About Atlant Global India | Courier & Cargo since 1990",
    description:
      "Learn about Atlant Global India, established July 2, 1990 by Mr. Suresh Surendranath, serving Bengaluru South and East under The Professional Couriers.",
  },
  "/resources": {
    title: "Shipping FAQs & Resources in Bengaluru | Atlant Global India",
    description:
      "Browse shipping FAQs, practical preparation notes and a volumetric weight estimator. Confirm service details and shipment terms with the team.",
  },
  "/careers": {
    title: "Careers at Atlant Global India | Build Your Future",
    description:
      "Discover our people, culture and current career opportunities at Atlant Global India.",
  },
  "/contact": {
    title: "Contact & Offices in Bengaluru | Atlant Global India",
    description:
      "Contact Atlant Global India in Bengaluru. View verified corporate and operations office addresses, phone, email, hours and directions.",
  },
} as const;

export type PublicPagePath = keyof typeof publicPageMeta;
export type PublicPageMeta = { title: string; description: string };

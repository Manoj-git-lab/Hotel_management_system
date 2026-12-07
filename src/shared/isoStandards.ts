import type { IsoStandardCode } from './types';

export interface IsoStandardDefinition {
  code: IsoStandardCode;
  title: string;
  shortTitle: string;
  domain: string;
  focus: string;
  hospitalityApplication: string;
  accentBg: string;
  accentBorder: string;
  accentText: string;
  iconBg: string;
  checklistItems: string[];
  roleGuidance: {
    admin: string;
    manager: string;
    guest: string;
    housekeeping: string;
  };
}

export const ISO_CERTIFICATION_DISCLAIMER =
  'StayEase supports internationally recognized quality, environmental, information security, occupational health and safety, and food safety practices. Displaying ISO standards does not mean that StayEase or any associated hotel is ISO-certified. Certification status must be supported by valid documentation issued by an authorized certification body.';

export const ISO_STANDARD_CODES: IsoStandardCode[] = [
  'ISO 9001',
  'ISO 14001',
  'ISO/IEC 27001',
  'ISO 45001',
  'ISO 22000',
];

export const ISO_STANDARDS: IsoStandardDefinition[] = [
  {
    code: 'ISO 9001',
    title: 'ISO 9001 – Quality Management System',
    shortTitle: 'Quality Management System',
    domain: 'Service Quality',
    focus: 'Focuses on service quality, customer satisfaction, and continuous improvement.',
    hospitalityApplication: 'Ensures consistent hotel services and guest satisfaction.',
    accentBg: 'bg-blue-50/70',
    accentBorder: 'border-blue-200',
    accentText: 'text-blue-700',
    iconBg: 'bg-blue-600 text-white',
    checklistItems: [
      'Standardized check-in and departure service timings across front desk shifts',
      'Documented room readiness inspection prior to guest arrival',
      'Guest feedback and service recovery escalation log',
      'Periodic internal service quality review and corrective actions',
    ],
    roleGuidance: {
      admin: 'Monitor property-wide service consistency, track complaint resolution trends, and maintain quality SOP records.',
      manager: 'Audit check-in turnaround times, verify pre-arrival room readiness, and close guest service corrective actions.',
      guest: 'Consistent reservation handling, transparent room availability, and structured service quality follow-up throughout your stay.',
      housekeeping: 'Follow room turnover quality checklists so every room meets inspection criteria before returning to Available status.',
    },
  },
  {
    code: 'ISO 14001',
    title: 'ISO 14001 – Environmental Management System',
    shortTitle: 'Environmental Management System',
    domain: 'Sustainability',
    focus: 'Focuses on environmental responsibility and sustainable practices.',
    hospitalityApplication: 'Supports energy conservation, waste reduction, and eco-friendly hotel operations.',
    accentBg: 'bg-emerald-50/70',
    accentBorder: 'border-emerald-200',
    accentText: 'text-emerald-700',
    iconBg: 'bg-emerald-600 text-white',
    checklistItems: [
      'Guest room HVAC and lighting conservation schedules for unoccupied rooms',
      'Segregated waste disposal and recyclable collection logs',
      'Eco-certified housekeeping detergent and water-saving linen program',
      'Monthly utility consumption review and reduction targets',
    ],
    roleGuidance: {
      admin: 'Track sustainability policy adoption across onboarded properties and maintain environmental SOP documentation.',
      manager: 'Coordinate energy-saving room controls, linen-reuse requests, and waste-sorting metrics across hotel floors.',
      guest: 'Stays supported by energy conservation practices, low-waste amenities, and responsible water stewardship.',
      housekeeping: 'Segregate recyclables from general waste, switch off lighting/HVAC in vacant rooms, and measure eco-safe cleaning dilutions.',
    },
  },
  {
    code: 'ISO/IEC 27001',
    title: 'ISO/IEC 27001 – Information Security Management System',
    shortTitle: 'Information Security Management System',
    domain: 'Data Protection',
    focus: 'Focuses on protecting sensitive information and managing security risks.',
    hospitalityApplication: 'Helps protect guest information, booking records, and hotel data.',
    accentBg: 'bg-indigo-50/70',
    accentBorder: 'border-indigo-200',
    accentText: 'text-indigo-700',
    iconBg: 'bg-indigo-600 text-white',
    checklistItems: [
      'Role-based access control isolating Admin, Manager, Guest, and Housekeeping data',
      'Salted scrypt password hashing and HMAC-signed session tokens',
      'Tenant isolation ensuring hotel staff view only their assigned property bookings',
      'Rate limiting on authentication endpoints and periodic access review',
    ],
    roleGuidance: {
      admin: 'Enforce least-privilege role provisioning, suspend inactive staff accounts, and review access security policies.',
      manager: 'Restrict booking and guest directory access strictly to authorized front-desk staff on your assigned property.',
      guest: 'Booking records, contact details, and session tokens are protected using role-based access controls, hashed credentials, and parameterized storage.',
      housekeeping: 'Access only your assigned room turnover tasks—guest personal contact and payment records remain strictly isolated.',
    },
  },
  {
    code: 'ISO 45001',
    title: 'ISO 45001 – Occupational Health and Safety Management System',
    shortTitle: 'Occupational Health & Safety',
    domain: 'Workplace Safety',
    focus: 'Focuses on workplace health and safety.',
    hospitalityApplication: 'Promotes a safer working environment for hotel employees.',
    accentBg: 'bg-amber-50/70',
    accentBorder: 'border-amber-200',
    accentText: 'text-amber-700',
    iconBg: 'bg-amber-600 text-white',
    checklistItems: [
      'Personal protective equipment (PPE) availability and chemical SDS binders',
      'Wet-floor signage, ergonomic cart handling, and electrical hazard checks',
      'Immediate maintenance lock-out workflow for faulty fixtures or room hazards',
      'Quarterly staff safety briefing and incident near-miss reporting log',
    ],
    roleGuidance: {
      admin: 'Maintain platform occupational safety policy templates and review property safety review dates.',
      manager: 'Ensure PPE stock, review maintenance hazard flags raised by housekeeping, and schedule staff safety drills.',
      guest: 'Safety-inspected guestrooms and common areas backed by rapid maintenance hazard escalation.',
      housekeeping: 'Wear gloves/PPE when handling cleaning agents, place wet-floor markers, and flag electrical or structural hazards to Maintenance immediately.',
    },
  },
  {
    code: 'ISO 22000',
    title: 'ISO 22000 – Food Safety Management System',
    shortTitle: 'Food Safety Management System',
    domain: 'Food Hygiene',
    focus: 'Focuses on food safety throughout the food supply chain.',
    hospitalityApplication: 'Supports safe food handling and hygiene in hotel restaurants.',
    accentBg: 'bg-teal-50/70',
    accentBorder: 'border-teal-200',
    accentText: 'text-teal-700',
    iconBg: 'bg-teal-600 text-white',
    checklistItems: [
      'Cold-chain and hot-holding temperature verification logs in hotel kitchens',
      'Approved vendor traceability and allergen labeling on room-service menus',
      'Sanitized food-contact surfaces and hand-hygiene stations',
      'Clearance and sanitization of in-room dining trays and minibar glassware',
    ],
    roleGuidance: {
      admin: 'Review food-hygiene SOP documentation for full-service properties operating restaurants or room dining.',
      manager: 'Oversee kitchen hygiene logs, allergen disclosures, supplier checks, and room-service sanitation schedules.',
      guest: 'Dining and room-service hygiene standards focused on clean food preparation, storage controls, and clear allergen care.',
      housekeeping: 'Promptly clear room-service trays, sanitize dining surfaces and glassware separately, and report minibar seal or spoilage concerns.',
    },
  },
];

export function getIsoStandardDefinition(code: IsoStandardCode): IsoStandardDefinition {
  return ISO_STANDARDS.find((s) => s.code === code) || ISO_STANDARDS[0];
}

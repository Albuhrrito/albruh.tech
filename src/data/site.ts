export const SITE = {
  name: 'Albert Youssef',
  role: 'Applied AI Engineer',
  place: 'Los Angeles, California',
  url: 'https://albruh.tech',
  email: 'albertm.youssef@gmail.com',
  description:
    'Albert Youssef is an applied AI engineer in Los Angeles, building LLM pipelines, multi-agent systems and the tools teams use to put them to work.',
  resume: '/AlbertYoussefResume.pdf',
  photography: 'https://photograbert.com',
};

/** The one aggregate funding sentence. Rendered exactly once, in the experience ledger. */
export const FUNDING_LINE = 'R&D funded by AFRL, DARPA, ONR and the U.S. Army';

/** Exact label strings for the two sensitivity tiers. */
export const LABEL = {
  cui: 'CUI program · public summary only',
  sensitive: 'Sensitive · details generalized',
} as const;
export type Tier = keyof typeof LABEL;

export const SOCIALS = [
  { label: 'GitHub', handle: '@Albuhrrito', href: 'https://github.com/Albuhrrito' },
  { label: 'LinkedIn', handle: 'albert-youssef', href: 'https://www.linkedin.com/in/albert-youssef-5420341ba/' },
  { label: 'Instagram', handle: '@albruh.u', href: 'https://www.instagram.com/albruh.u/' },
  { label: 'X', handle: '@albruh_u', href: 'https://twitter.com/albruh_u' },
  { label: 'Photography', handle: 'photograbert.com', href: 'https://photograbert.com' },
];

/** Fixed catalog of the work entries: order and titles are locked. */
export const WORK_TITLES = [
  'Simulation Model Packaging and Delivery (Federal Research Program)',
  'Automated Model Generation Pipeline (Federal Research Program)',
  'AI-Driven Mission Planning Research (Defense Research)',
  'Cybersecurity Research Testbed (Defense Research)',
  'ISR Simulation Platform (Unreal Engine)',
  'Drone Sensor Demo: Realism Upgrade and Desktop Port',
  'Multi-Camera Detection Demo: Unreal Engine Desktop App',
  'Interactive 3D Naval Systems Design Demo',
  'Naval Defense Simulation (Unreal Engine 5)',
  'AI-Assisted Power Grid Anomaly Analysis Platform',
  'Technical Showcase Films',
] as const;

/** Procedural specimen ids. W01..W11 for work, L1 for Level-1. */
export const SPECIMENS = ['W01', 'W02', 'W03', 'W04', 'W05', 'W06', 'W07', 'W08', 'W09', 'W10', 'W11', 'L1'] as const;
export type SpecimenId = (typeof SPECIMENS)[number];

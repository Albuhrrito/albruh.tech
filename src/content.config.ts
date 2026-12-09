import { defineCollection } from 'astro:content';
import { glob } from 'astro/loaders';
import { z } from 'astro/zod';
import { LABEL, SPECIMENS, WORK_TITLES } from './data/site';

/* Text in work entries may never carry media, links, markup, or names of the employer or agencies. */
const fold = (s: string) =>
  s.normalize('NFKC').replace(/[­​-‍⁠﻿]/g, '').replace(/[‐-―−]/g, '-').replace(/\s+/g, ' ');
const MEDIA = /\.(png|jpe?g|gif|webp|avif|svg|mp4|webm|mov|pdf|glb)\b|https?:|www\.|data:|!\[|\]\(|<\s*\/?[a-z]/i;
const ORG = /ai\s*-?\s*sensation|\b(afrl|darpa|onr|sbir|sttr)\b|u\.?\s?s\.?\s*army|air force research|office of naval research/i;
const text = (max: number) =>
  z
    .string()
    .trim()
    .min(1)
    .max(max)
    .refine((s) => !MEDIA.test(fold(s)), 'no media, links or markup')
    .refine((s) => !ORG.test(fold(s)), 'no employer or agency names');

const workBase = {
  order: z.number().int().min(1).max(11),
  title: z.enum(WORK_TITLES),
  specimen: z.enum(SPECIMENS),
  summary: text(240),
  body: z.array(text(900)).min(1).max(4),
  stack: z.array(text(40)).max(10).default([]),
};

const work = defineCollection({
  loader: glob({ pattern: '*.yaml', base: './src/content/work' }),
  schema: z.discriminatedUnion('tier', [
    z.strictObject({ ...workBase, tier: z.literal('cui'), label: z.literal(LABEL.cui) }),
    z.strictObject({ ...workBase, tier: z.literal('sensitive'), label: z.literal(LABEL.sensitive) }),
  ]),
});

const projects = defineCollection({
  loader: glob({ pattern: '*.md', base: './src/content/projects' }),
  schema: ({ image }) =>
    z.strictObject({
      title: z.string(),
      kicker: z.string(),
      summary: z.string().max(280),
      order: z.number().int(),
      year: z.string(),
      kind: z.enum(['startup', 'personal', 'team']),
      role: z.string(),
      stack: z.array(z.string()).min(1),
      specimen: z.enum(SPECIMENS).optional(),
      cover: z.strictObject({ src: image(), alt: z.string().min(8) }).optional(),
      gallery: z.array(z.strictObject({ src: image(), alt: z.string().min(8), caption: z.string().optional() })).default([]),
      links: z.strictObject({ live: z.url().optional(), repo: z.url().optional() }).default({}),
    }),
});

const experience = defineCollection({
  loader: glob({ pattern: '*.yaml', base: './src/content/experience' }),
  schema: z.strictObject({
    order: z.number().int(),
    org: z.string(),
    axisLabel: z.string().optional(),
    role: z.string(),
    place: z.string(),
    kind: z.enum(['work', 'research', 'education']),
    start: z.string().regex(/^\d{4}-\d{2}$/).nullable(),
    end: z.string().regex(/^\d{4}-\d{2}$/).nullable(),
    summary: z.string().max(320),
    funded: z.boolean().default(false),
  }),
});

export const collections = { work, projects, experience };

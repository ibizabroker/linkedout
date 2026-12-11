import type { Applicants } from '@/lib/hide/applicants';
import type { RepostFacts } from '@/lib/hide/job-postings';
import { relativeAgeMs } from '@/lib/hide/posted-date';

const JOB_DETAILS_SCREEN = 'com.linkedin.sdui.flagshipnav.jobs.JobDetails';
const REPOSTED = /Reposted\s+\d+\s+(?:second|minute|hour|day|week|month|year)s?\s+ago/i;
const COUNT_NOUN = '(?:applicants?|(?:people|person)\\s+clicked\\s+apply)';
const OVER_100 = new RegExp(`Over\\s+100\\s+${COUNT_NOUN}`, 'i');
const EXACT_COUNT = new RegExp(`(\\d[\\d,]*)\\s+${COUNT_NOUN}`, 'i');
const AGE_TEXT = />\s*(\d+\s+(?:second|minute|hour|day|week|month|year)s?\s+ago)\s*</gi;
const JOB_ID = /^\d+$/;
const THROTTLED_STATUSES: ReadonlySet<number> = new Set([403, 429, 999]);

export type JobPageFacts = {
  readonly reposted: boolean;
  readonly applicants?: Applicants;
  readonly postedAgeMs?: number;
};

export type JobPageOutcome =
  | { readonly kind: 'page'; readonly facts: JobPageFacts }
  | { readonly kind: 'throttled' }
  | { readonly kind: 'failed' };

export function readJobPage(html: string): JobPageFacts | undefined {
  if (!html.includes(JOB_DETAILS_SCREEN)) {
    return undefined;
  }
  const reposted = REPOSTED.test(html);
  return {
    reposted,
    applicants: readApplicants(html),
    postedAgeMs: reposted ? undefined : readPostedAge(html),
  };
}

export function postingFactsOf(facts: JobPageFacts, now: number): RepostFacts {
  return {
    reposted: facts.reposted,
    applicants: facts.applicants,
    originalListedAt: facts.postedAgeMs === undefined ? undefined : now - facts.postedAgeMs,
  };
}

function readPostedAge(html: string): number | undefined {
  const ages = new Set<number>();
  for (const match of html.matchAll(AGE_TEXT)) {
    const age = relativeAgeMs(match[1] ?? '');
    if (age !== undefined) {
      ages.add(age);
    }
  }
  const [only] = ages;
  return ages.size === 1 ? only : undefined;
}

function readApplicants(html: string): Applicants | undefined {
  if (OVER_100.test(html)) {
    return 'over-100';
  }
  const exact = EXACT_COUNT.exec(html)?.[1];
  return exact === undefined ? undefined : Number(exact.replace(/,/g, ''));
}

export function jobIdOf(card: Element): string | undefined {
  const occludable = card.getAttribute('data-occludable-job-id');
  const keyed = card.getAttribute('componentkey')?.match(/^job-card-component-ref-(\d+)$/)?.[1];
  const id = occludable ?? keyed;
  return id !== undefined && JOB_ID.test(id) ? id : undefined;
}

export async function fetchJobPage(
  jobId: string,
  fetchPage: typeof fetch = fetch,
): Promise<JobPageOutcome> {
  if (!JOB_ID.test(jobId)) {
    return { kind: 'failed' };
  }

  let response: Response;
  try {
    response = await fetchPage(`/jobs/view/${jobId}/`, { credentials: 'include' });
  } catch {
    return { kind: 'throttled' };
  }

  if (THROTTLED_STATUSES.has(response.status) || response.status >= 500) {
    return { kind: 'throttled' };
  }
  if (!response.ok) {
    return { kind: 'failed' };
  }

  let html: string;
  try {
    html = await response.text();
  } catch {
    return { kind: 'throttled' };
  }
  const facts = readJobPage(html);
  return facts === undefined ? { kind: 'failed' } : { kind: 'page', facts };
}

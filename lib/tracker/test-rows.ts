import { identityKey, type TrackerRow } from './sheet-grid.ts';

export function jobRow(overrides: Partial<TrackerRow> & { jobId?: string } = {}): TrackerRow {
  const { jobId = '1', ...rest } = overrides;
  const identity = rest.identity ?? {
    jobId,
    appliedOn: `${46000 + Number(jobId)}`,
    company: `Company ${jobId}`,
    title: `Title ${jobId}`,
  };
  return {
    key: identityKey(identity),
    identity,
    appliedAt: Date.UTC(2026, 0, 1) + Number(jobId) * 86_400_000,
    location: 'Berlin',
    workplace: 'Remote',
    appliedVia: 'Easy Apply',
    applicants: '10',
    reposted: 'No',
    lastUpdate: '2026-01-02',
    status: 'Applied',
    notes: '',
    link: `https://www.linkedin.com/jobs/view/${jobId}/`,
    editable: true,
    ...rest,
  };
}

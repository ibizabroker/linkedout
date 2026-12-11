import { describe, expect, test } from 'bun:test';
import { parseHTML } from 'linkedom';
import { fetchJobPage, jobIdOf, postingFactsOf, readJobPage } from './job-page.ts';
import { DAY_MS } from './posted-date.ts';

const screen = (body: string): string =>
  `<main data-sdui-screen="com.linkedin.sdui.flagshipnav.jobs.JobDetails"><p>${body}</p></main>`;

describe('readJobPage', () => {
  test('reads Reposted with a unit and age', () => {
    expect(readJobPage(screen('Reposted 1 week ago'))?.reposted).toBe(true);
    expect(readJobPage(screen('Reposted 2 days ago'))?.reposted).toBe(true);
    expect(readJobPage(screen('Reposted 3 months ago'))?.reposted).toBe(true);
  });

  test('a plain posted age is not reposted', () => {
    expect(readJobPage(screen('2 days ago Over 100 people clicked apply'))?.reposted).toBe(false);
  });

  test('a page that is not the job details screen is unknown', () => {
    expect(readJobPage('<main>Reposted 1 week ago</main>')).toBeUndefined();
  });
});

describe('readJobPage applicant count', () => {
  const count = (body: string) => readJobPage(screen(body))?.applicants;

  test('reads exact counts in both wordings', () => {
    expect(count('37 applicants')).toBe(37);
    expect(count('12 people clicked apply')).toBe(12);
    expect(count('1 applicant')).toBe(1);
    expect(count('1 person clicked apply')).toBe(1);
    expect(count('1,204 applicants')).toBe(1204);
  });

  test('reads Over 100 in both wordings', () => {
    expect(count('Over 100 applicants')).toBe('over-100');
    expect(count('Over 100 people clicked apply')).toBe('over-100');
  });

  test('no count text is unknown', () => {
    expect(count('2 days ago')).toBeUndefined();
  });
});

describe('readJobPage posted age', () => {
  const age = (body: string) => readJobPage(screen(body))?.postedAgeMs;
  const span = (text: string) => `<span>${text}</span>`;

  test('reads the age shown on the top card', () => {
    expect(age(span('2 days ago'))).toBe(2 * DAY_MS);
    expect(age(span('3 weeks ago'))).toBe(21 * DAY_MS);
    expect(age(span('1 month ago'))).toBe(30 * DAY_MS);
    expect(age(span('5 hours ago'))).toBe(5 * 60 * 60 * 1000);
  });

  test('the same age shown twice is still that age', () => {
    expect(age(span('3 weeks ago') + span('3 weeks ago'))).toBe(21 * DAY_MS);
  });

  test('a reposted job has only its relisting age, so its posting age is unknown', () => {
    expect(age(span('Reposted 2 days ago') + span('4 months ago'))).toBeUndefined();
  });

  test('two different ages are ambiguous and unknown', () => {
    expect(age(span('2 days ago') + span('3 weeks ago'))).toBeUndefined();
  });

  test('text that is not a bare age is ignored', () => {
    expect(age(span('Applied 2 months ago'))).toBeUndefined();
    expect(age('2 days ago in the text')).toBeUndefined();
    expect(age('')).toBeUndefined();
  });

  test('turns into an absolute listing time at the moment of the download', () => {
    const facts = readJobPage(screen(span('2 days ago')))!;
    expect(postingFactsOf(facts, 1_800_000_000_000).originalListedAt).toBe(
      1_800_000_000_000 - 2 * DAY_MS,
    );
    const reposted = readJobPage(screen(span('Reposted 2 days ago')))!;
    expect(postingFactsOf(reposted, 1_800_000_000_000).originalListedAt).toBeUndefined();
  });
});

describe('jobIdOf', () => {
  const card = (html: string): Element =>
    parseHTML(`<html><body><ul>${html}</ul></body></html>`).document.querySelector('ul')!
      .firstElementChild!;

  test('reads the occludable id', () => {
    expect(jobIdOf(card('<li data-occludable-job-id="123"></li>'))).toBe('123');
  });

  test('reads the component key', () => {
    expect(jobIdOf(card('<div componentkey="job-card-component-ref-456"></div>'))).toBe('456');
  });

  test('rejects anything that is not digits', () => {
    expect(jobIdOf(card('<li data-occludable-job-id="../x"></li>'))).toBeUndefined();
  });
});

describe('fetchJobPage', () => {
  const respond = (status: number, body = ''): typeof fetch =>
    (async () => new Response(body, { status })) as unknown as typeof fetch;

  test('a job details page yields facts', async () => {
    const outcome = await fetchJobPage('1', respond(200, screen('Reposted 1 day ago')));
    expect(outcome).toEqual({ kind: 'page', facts: { reposted: true } });
  });

  test('429, 403, 999, 5xx, and network errors mean throttled', async () => {
    for (const status of [429, 403, 999, 503]) {
      expect(await fetchJobPage('1', respond(status))).toEqual({ kind: 'throttled' });
    }
    const down = (async () => {
      throw new TypeError('offline');
    }) as unknown as typeof fetch;
    expect(await fetchJobPage('1', down)).toEqual({ kind: 'throttled' });
  });

  test('a missing job or an unreadable page fails without limiting', async () => {
    expect(await fetchJobPage('1', respond(404))).toEqual({ kind: 'failed' });
    expect(await fetchJobPage('1', respond(200, '<html>login</html>'))).toEqual({ kind: 'failed' });
  });

  test('a non-numeric id never reaches the network', async () => {
    const never = (async () => {
      throw new Error('fetched');
    }) as unknown as typeof fetch;
    expect(await fetchJobPage('../x', never)).toEqual({ kind: 'failed' });
  });
});

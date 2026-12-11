import { createServer } from 'node:http';

type Cell = string | number;

const HEADER = [
  'Applied on',
  'Company',
  'Job title',
  'Status',
  'Location',
  'Workplace',
  'Applied via',
  'Applicants when applied',
  'Reposted',
  'Last update',
  'Notes',
  'Job link',
  'Job ID',
];

const COMPANIES = ['Northwind', 'Contoso', 'Initech', 'Globex', 'Umbrella', 'Hooli', 'Stark', 'Wayne'];
const TITLES = ['Frontend Engineer', 'Staff Designer', 'Platform Engineer', 'Product Manager'];
const STATUSES = ['Applied', 'Heard back', 'Interviewing', 'Offer', 'Rejected', 'Ghosted', 'Withdrawn'];
const PLACES = ['Berlin', 'London', 'Remote', 'Lisbon', 'New York'];
const WORKPLACES = ['Remote', 'Hybrid', 'On-site', ''];

function serial(daysAgo: number): number {
  return Math.floor(Date.now() / 86_400_000) + 25569 - daysAgo + 0.4;
}

function seedRows(count: number): Cell[][] {
  return Array.from({ length: count }, (_, i) => {
    const id = String(4_000_000_000 + i);
    return [
      serial(count - i),
      COMPANIES[i % COMPANIES.length]!,
      `${TITLES[i % TITLES.length]!}${i >= 8 ? ` ${i}` : ''}`,
      STATUSES[(i * 3) % STATUSES.length]!,
      PLACES[i % PLACES.length]!,
      WORKPLACES[i % WORKPLACES.length]!,
      i % 3 === 0 ? 'Company site' : 'Easy Apply',
      10 + ((i * 17) % 190),
      i % 5 === 0 ? 'Yes' : 'No',
      Math.floor(serial(count - i)),
      i % 4 === 0 ? 'Recruiter replied, call on Monday' : '',
      `https://www.linkedin.com/jobs/view/${id}/`,
      id,
    ];
  });
}

type Fault = {
  readonly status: number | 'network';
  remaining: number;
  readonly writesOnly?: boolean;
};

const sheet: { header: string[]; rows: Cell[][]; fault: Fault | undefined | null; delayMs: number } = {
  header: [...HEADER],
  rows: seedRows(Number(process.env.FAKE_SHEETS_ROWS ?? 12)),
  fault: undefined,
  delayMs: 0,
};
const log: { method: string; path: string; body?: unknown }[] = [];

function values(): Cell[][] {
  return [sheet.header, ...sheet.rows];
}

function applyUpdate(request: Record<string, any>): void {
  const range = request.updateCells.range as Record<string, number>;
  const value = request.updateCells.rows[0].values[0].userEnteredValue as Record<string, any>;
  const row = sheet.rows[range.startRowIndex! - 1];
  if (row === undefined) {
    return;
  }
  const column = range.startColumnIndex!;
  while (row.length <= column) {
    row.push('');
  }
  row[column] = 'stringValue' in value ? value.stringValue : 'numberValue' in value ? value.numberValue : '';
}

const server = createServer((req, res) => {
  const chunks: Buffer[] = [];
  req.on('data', (chunk) => chunks.push(Buffer.from(chunk)));
  req.on('end', () => {
    const url = new URL(req.url ?? '/', 'http://127.0.0.1');
    const body = chunks.length > 0 ? JSON.parse(Buffer.concat(chunks).toString('utf8')) : undefined;
    const reply = (status: number, data: unknown): void => {
      res.writeHead(status, { 'content-type': 'application/json' });
      res.end(JSON.stringify(data));
    };

    if (url.pathname === '/__state') {
      return reply(200, { ...sheet, log });
    }
    if (url.pathname === '/__set') {
      Object.assign(sheet, body);
      if (body?.rowCount !== undefined) {
        sheet.rows = seedRows(body.rowCount);
      }
      log.length = 0;
      return reply(200, { ok: true });
    }
    if (url.pathname === '/__log') {
      return reply(200, log);
    }

    log.push({ method: req.method ?? 'GET', path: url.pathname, body });
    const respond = (): void => {
      if (
        sheet.fault &&
        sheet.fault.remaining > 0 &&
        (sheet.fault.writesOnly !== true || req.method === 'POST')
      ) {
        sheet.fault.remaining -= 1;
        if (sheet.fault.status === 'network') {
          return void req.socket.destroy();
        }
        return reply(sheet.fault.status, { error: { code: sheet.fault.status } });
      }
      if (url.pathname.startsWith('/drive/v3/files/')) {
        return reply(200, { trashed: false, name: 'LinkedOut Job Tracker' });
      }
      if (url.pathname.endsWith(':batchUpdate')) {
        for (const request of body?.requests ?? []) {
          if (request.updateCells !== undefined) {
            applyUpdate(request);
          }
        }
        return reply(200, { replies: [] });
      }
      if (url.pathname.includes('/values/')) {
        return reply(200, { range: 'Applications!A1:ZZ', majorDimension: 'ROWS', values: values() });
      }
      if (url.pathname.startsWith('/v4/spreadsheets/')) {
        return reply(200, { sheets: [{ properties: { sheetId: 0, title: 'Applications' } }] });
      }
      return reply(404, {});
    };
    setTimeout(respond, sheet.delayMs);
  });
});

const port = Number(process.env.FAKE_SHEETS_PORT ?? 4599);
server.listen(port, '127.0.0.1', () => {
  console.log(`fake sheets on ${port}`);
});

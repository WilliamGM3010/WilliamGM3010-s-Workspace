interface ApiRequest {
  method?: string;
  query?: Record<string, string | string[] | undefined>;
}

interface ApiResponse {
  status: (code: number) => ApiResponse;
  setHeader: (name: string, value: string) => void;
  send: (body: string) => void;
  json: (payload: unknown) => void;
}

interface FeedRow {
  id?: string;
  title?: string;
  due_at?: string;
  start_at?: string | null;
  channel?: string | null;
  note?: string | null;
  required_format?: string | null;
  naming_pattern?: string | null;
  pipeline_stage?: string | null;
  space_code?: string | null;
  space_name?: string | null;
  workspace_type?: string | null;
}

const TOKEN_PATTERN = /^[A-Za-z0-9_-]{16,128}$/;

function toIcsUtcStamp(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${date.getUTCFullYear()}${pad(date.getUTCMonth() + 1)}${pad(date.getUTCDate())}T${pad(
    date.getUTCHours()
  )}${pad(date.getUTCMinutes())}${pad(date.getUTCSeconds())}Z`;
}

function escapeIcsText(val: string): string {
  return (val || '')
    .replace(/\r/g, '')
    .replace(/\\/g, '\\\\')
    .replace(/\n/g, '\\n')
    .replace(/,/g, '\\,')
    .replace(/;/g, '\\;');
}

function buildRfc5545Calendar(rows: FeedRow[], scope: 'all' | 'study' | 'work'): string {
  const nowStamp = toIcsUtcStamp(new Date());
  const calName =
    scope === 'study'
      ? 'Academic & Work OS (Study)'
      : scope === 'work'
        ? 'Academic & Work OS (Work)'
        : 'Academic & Work OS';

  const events = rows
    .filter((row) => row && typeof row.due_at === 'string' && row.due_at.trim().length > 0)
    .map((row, idx) => {
      const due = new Date(row.due_at as string);
      const validDue = Number.isNaN(due.getTime()) ? new Date(Date.now() + 86_400_000) : due;
      let start = new Date(validDue.getTime() - 30 * 60 * 1000);
      if (row.start_at) {
        const parsedStart = new Date(row.start_at);
        if (!Number.isNaN(parsedStart.getTime()) && parsedStart.getTime() < validDue.getTime()) {
          start = parsedStart;
        }
      }

      const safeUid = String(row.id || `evt-${idx}`).replace(/[^A-Za-z0-9._-]/g, '');
      const title = String(row.title || 'Đầu việc Academic & Work OS').trim();
      const prefix = row.space_code ? `[${String(row.space_code).trim()}] ` : '';
      const summary = `${prefix}${title}`;
      const descParts = [
        row.space_name ? `Không gian: ${row.space_name}` : '',
        row.channel ? `Kênh nộp: ${row.channel}` : '',
        row.required_format ? `Định dạng: ${row.required_format}` : '',
        row.naming_pattern ? `Tên tệp: ${row.naming_pattern}` : '',
        row.pipeline_stage ? `Trạng thái: ${row.pipeline_stage}` : '',
        row.note ? `Ghi chú: ${row.note}` : '',
      ].filter(Boolean);

      return [
        'BEGIN:VEVENT',
        `UID:${safeUid}@academic-work-os`,
        `DTSTAMP:${nowStamp}`,
        `DTSTART:${toIcsUtcStamp(start)}`,
        `DTEND:${toIcsUtcStamp(validDue)}`,
        `SUMMARY:${escapeIcsText(summary)}`,
        `DESCRIPTION:${escapeIcsText(descParts.join('\n'))}`,
        'BEGIN:VALARM',
        'TRIGGER:-P3D',
        'ACTION:DISPLAY',
        `DESCRIPTION:${escapeIcsText('Nhắc trước 3 ngày: ' + title)}`,
        'END:VALARM',
        'BEGIN:VALARM',
        'TRIGGER:-PT24H',
        'ACTION:DISPLAY',
        `DESCRIPTION:${escapeIcsText('Nhắc trước 24 giờ: ' + title)}`,
        'END:VALARM',
        'BEGIN:VALARM',
        'TRIGGER:-PT2H',
        'ACTION:DISPLAY',
        `DESCRIPTION:${escapeIcsText('Nhắc trước 2 giờ: ' + title)}`,
        'END:VALARM',
        'END:VEVENT',
      ].join('\r\n');
    });

  return [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Academic & Work OS//Calendar Feed//VN',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    `X-WR-CALNAME:${escapeIcsText(calName)}`,
    'X-WR-TIMEZONE:Asia/Ho_Chi_Minh',
    'REFRESH-INTERVAL;VALUE=DURATION:PT15M',
    'X-PUBLISHED-TTL:PT15M',
    ...events,
    'END:VCALENDAR',
    '',
  ].join('\r\n');
}

export default async function handler(req: ApiRequest, res: ApiResponse) {
  if (req.method !== 'GET') {
    res.status(405).json({ error: 'Method not allowed. Use GET.' });
    return;
  }

  const rawToken = Array.isArray(req.query?.token) ? req.query?.token[0] : req.query?.token;
  const rawScope = Array.isArray(req.query?.scope) ? req.query?.scope[0] : req.query?.scope;

  const token = typeof rawToken === 'string' ? rawToken.trim() : '';
  const scope: 'all' | 'study' | 'work' =
    rawScope === 'study' || rawScope === 'work' ? rawScope : 'all';

  if (!TOKEN_PATTERN.test(token)) {
    res.status(400).json({ error: 'Thiếu hoặc sai định dạng mã bí mật (token).' });
    return;
  }

  const supabaseUrl = (process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL || '')
    .trim()
    .replace(/\/+$/, '');
  const supabaseKey = (
    process.env.SUPABASE_ANON_KEY ||
    process.env.VITE_SUPABASE_ANON_KEY ||
    ''
  ).trim();

  if (!supabaseUrl || !supabaseKey) {
    res.status(503).json({
      error: 'Chưa cấu hình SUPABASE_URL hoặc SUPABASE_ANON_KEY trên máy chủ.',
    });
    return;
  }

  const rpcUrl = `${supabaseUrl}/rest/v1/rpc/get_calendar_feed_by_token`;
  const rpcHeaders = {
    apikey: supabaseKey,
    Authorization: `Bearer ${supabaseKey}`,
    'Content-Type': 'application/json',
    Accept: 'application/json',
  };

  // Support common RPC parameter naming variants cleanly
  const candidatePayloads: Array<Record<string, string>> = [
    { p_token: token, p_scope: scope },
    { feed_token: token, feed_scope: scope },
    { sync_token: token, scope },
    { token, scope },
  ];

  let rows: FeedRow[] | null = null;
  let lastStatus = 500;

  for (const body of candidatePayloads) {
    try {
      const rpcRes = await fetch(rpcUrl, {
        method: 'POST',
        headers: rpcHeaders,
        body: JSON.stringify(body),
      });
      lastStatus = rpcRes.status;
      if (rpcRes.ok) {
        const data = (await rpcRes.json()) as unknown;
        rows = Array.isArray(data) ? (data as FeedRow[]) : [];
        break;
      }
      // If unauthorized/forbidden, stop trying parameter variants
      if (rpcRes.status === 401 || rpcRes.status === 403) {
        break;
      }
    } catch {
      lastStatus = 502;
      break;
    }
  }

  if (rows === null) {
    res.status(lastStatus === 401 || lastStatus === 403 ? 401 : 502).json({
      error: 'Không thể tải dữ liệu lịch từ RPC get_calendar_feed_by_token.',
    });
    return;
  }

  const icsBody = buildRfc5545Calendar(rows, scope);
  res.setHeader('Content-Type', 'text/calendar; charset=utf-8');
  res.setHeader('Content-Disposition', 'inline; filename="academic-work-os.ics"');
  res.setHeader('Cache-Control', 'private, max-age=300');
  res.status(200).send(icsBody);
}

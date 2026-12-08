interface ApiRequest {
  method?: string;
  body?: unknown;
}

interface ApiResponse {
  status: (code: number) => ApiResponse;
  setHeader: (name: string, value: string) => void;
  json: (payload: unknown) => void;
}

export default async function handler(req: ApiRequest, res: ApiResponse) {
  res.setHeader('Cache-Control', 'no-store');

  if (req.method !== 'POST') {
    res.status(405).json({ error: 'Method not allowed. Use POST.' });
    return;
  }

  let parsedBody: Record<string, unknown> = {};
  if (typeof req.body === 'string') {
    try {
      parsedBody = JSON.parse(req.body) as Record<string, unknown>;
    } catch {
      res.status(400).json({ error: 'Dữ liệu JSON không hợp lệ.' });
      return;
    }
  } else if (req.body && typeof req.body === 'object') {
    parsedBody = req.body as Record<string, unknown>;
  }

  const refreshToken =
    typeof parsedBody.refresh_token === 'string' ? parsedBody.refresh_token.trim() : '';

  if (refreshToken.length < 10 || refreshToken.length > 2048) {
    res.status(400).json({ error: 'Thiếu hoặc sai định dạng refresh_token.' });
    return;
  }

  const clientId = (process.env.GOOGLE_CLIENT_ID || '').trim();
  const clientSecret = (process.env.GOOGLE_CLIENT_SECRET || '').trim();

  if (!clientId || !clientSecret) {
    res.status(503).json({
      error:
        'Chưa cấu hình GOOGLE_CLIENT_ID hoặc GOOGLE_CLIENT_SECRET trên máy chủ để gia hạn token ngầm.',
      missingServerCredentials: true,
    });
    return;
  }

  try {
    const form = new URLSearchParams({
      client_id: clientId,
      client_secret: clientSecret,
      refresh_token: refreshToken,
      grant_type: 'refresh_token',
    });

    const googleRes = await fetch('https://oauth2.googleapis.com/token', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
      },
      body: form.toString(),
    });

    const data = (await googleRes.json().catch(() => ({}))) as {
      access_token?: string;
      expires_in?: number;
      error?: string;
      error_description?: string;
    };

    if (!googleRes.ok || !data.access_token) {
      const isRevoked = data.error === 'invalid_grant';
      res.status(isRevoked ? 401 : 502).json({
        error: isRevoked
          ? 'Phiên Google Calendar đã hết hạn hoặc bị thu hồi. Vui lòng kết nối lại.'
          : 'Không thể gia hạn phiên Google Calendar lúc này.',
        needsReconnect: isRevoked,
      });
      return;
    }

    res.status(200).json({
      access_token: data.access_token,
      expires_in: Number(data.expires_in) || 3600,
    });
  } catch {
    res.status(502).json({
      error: 'Không thể kết nối máy chủ xác thực Google để gia hạn token.',
    });
  }
}

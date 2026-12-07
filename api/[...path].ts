// Vercel Serverless Function: /api/* 요청을 server.ts의 Express 앱으로 그대로 넘긴다.
// (server.ts는 VERCEL 환경변수가 있으면 포트를 열지 않고 앱만 내보낸다.)
export default async function handler(req: any, res: any) {
  try {
    const mod: any = await import('../server');
    const app = mod?.default || mod;
    if (typeof app !== 'function') {
      res.status(500).json({ ok: false, stage: 'export', message: 'server app export is not callable' });
      return;
    }
    return app(req, res);
  } catch (error: any) {
    res.status(500).json({
      ok: false,
      stage: 'server-import',
      message: String(error?.message || error),
      stack: String(error?.stack || '').slice(0, 3000),
    });
  }
}

// Vercel Serverless Function: /api/* 요청을 server.ts의 Express 앱으로 그대로 넘긴다.
// (server.ts는 VERCEL 환경변수가 있으면 포트를 열지 않고 앱만 내보낸다.)
import app from '../server';

export default app;

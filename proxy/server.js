'use strict';

require('dotenv').config();

const path = require('path');
const express = require('express');

const PORT = Number(process.env.PORT) || 8780;
const UPSTREAM = (process.env.OPENAI_BASE_URL || 'http://8.155.50.59:8070/v1').replace(
  /\/$/,
  ''
);
const API_KEY = process.env.OPENAI_API_KEY || '';

const app = express();
app.disable('x-powered-by');
app.use(express.json({ limit: '2mb' }));

app.post('/api/chat', async function (req, res) {
  if (!API_KEY) {
    return res.status(500).json({
      error: {
        message:
          '服务端未配置 OPENAI_API_KEY。请在 proxy 目录创建 .env（参考 .env.example）后重启。',
      },
    });
  }
  try {
    const upstreamRes = await fetch(UPSTREAM + '/chat/completions', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: 'Bearer ' + API_KEY,
      },
      body: JSON.stringify(req.body || {}),
    });
    const buf = Buffer.from(await upstreamRes.arrayBuffer());
    const ct = upstreamRes.headers.get('content-type') || 'application/json';
    res.status(upstreamRes.status).set('Content-Type', ct).send(buf);
  } catch (err) {
    console.error('[proxy]', err);
    res.status(502).json({
      error: { message: err.message || 'upstream_unreachable' },
    });
  }
});

const staticRoot = path.join(__dirname, '..');
app.use(express.static(staticRoot));

app.listen(PORT, '127.0.0.1', function () {
  console.log('求职看板 + AI 代理: http://127.0.0.1:' + PORT + '/');
  console.log('上游: ' + UPSTREAM + '/chat/completions');
  if (!API_KEY) {
    console.warn('警告: 未读取到 OPENAI_API_KEY，AI 按钮将返回 500');
  }
});

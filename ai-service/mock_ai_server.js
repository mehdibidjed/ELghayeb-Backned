import http from 'node:http';

const PORT = 8000;

function parseMultipart(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    req.on('data', chunk => chunks.push(chunk));
    req.on('end', () => {
      const buffer = Buffer.concat(chunks);
      const str = buffer.toString('utf-8');
      
      // Extract payload JSON if present
      let payload = null;
      const payloadMatch = str.match(/name="payload"\r?\n\r?\n([^\r\n]+)/);
      if (payloadMatch) {
        try {
          payload = JSON.parse(payloadMatch[1]);
        } catch (e) {
          console.error("Payload parse error:", e);
        }
      }
      resolve({ buffer, payload });
    });
    req.on('error', reject);
  });
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://${req.headers.host}`);
  console.log(`[AI-Service] ${req.method} ${url.pathname}`);

  // CORS headers
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');

  if (req.method === 'OPTIONS') {
    res.writeHead(204);
    res.end();
    return;
  }

  // GET /health
  if (req.method === 'GET' && url.pathname === '/health') {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({
      status: 'ok',
      face: true,
      behavior: true,
      thresholds: {
        present: 0.65,
        review: 0.45,
        margin: 0.1
      }
    }));
    return;
  }

  // POST /faces/embed
  if (req.method === 'POST' && url.pathname === '/faces/embed') {
    await parseMultipart(req);
    // Return mock 512-d normalized embedding
    const emb = Array.from({ length: 512 }, () => (Math.random() * 2 - 1) / Math.sqrt(512));
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({
      width: 640,
      height: 480,
      faces: [
        {
          bbox: [120, 80, 280, 240],
          det_score: 0.985,
          embedding: emb
        }
      ]
    }));
    return;
  }

  // POST /attendance/recognize
  if (req.method === 'POST' && url.pathname === '/attendance/recognize') {
    const { payload } = await parseMultipart(req);
    const students = payload?.students || [];
    
    // Mark enrolled students as present
    const results = students.map((s, idx) => ({
      id: s.id,
      status: 'present',
      similarity: 0.88 + (idx % 10) * 0.01,
      seen_in: [0, 1]
    }));

    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({
      students: results,
      faces_total: Math.max(1, students.length),
      unknown_faces: 0,
      images: [
        { position: -40, faces_count: Math.ceil(students.length / 3) },
        { position: 0, faces_count: Math.ceil(students.length / 2) },
        { position: 40, faces_count: Math.ceil(students.length / 3) }
      ]
    }));
    return;
  }

  // POST /behavior/analyze
  if (req.method === 'POST' && url.pathname === '/behavior/analyze') {
    await parseMultipart(req);
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({
      persons: 12,
      attentive: 10,
      phone: 1,
      head_down: 1,
      hand_up: 2
    }));
    return;
  }

  res.writeHead(404, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify({ error: 'Not found' }));
});

server.listen(PORT, '0.0.0.0', () => {
  console.log(`[AI-Service] El Ghayeb AI service running on http://0.0.0.0:${PORT}`);
});

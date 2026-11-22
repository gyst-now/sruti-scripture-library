import { allowed, lookup, publicPassage } from '../server/database.js';

export default async function handler(req, res) {
  if (!allowed(req, res, 'GET')) return;
  const { work, reference, edition = null } = req.query;
  if (typeof work !== 'string' || !/^[a-z0-9-]{1,70}$/.test(work) ||
      typeof reference !== 'string' || !/^(?:[a-z-]+\.)?\d{1,4}(?:\s*[.:]\s*\d{1,4}){0,4}$/i.test(reference.trim()) ||
      (edition !== null && (typeof edition !== 'string' || !/^[a-z0-9-]{1,100}$/.test(edition)))) {
    return res.status(400).json({ error: 'Choose a text and enter a reference such as 2.47 or 10.129.1.' });
  }
  try {
    const rows = await lookup(work, reference.trim(), edition);
    const truncated = rows.length > 100;
    res.setHeader('Cache-Control', 'public, max-age=60, s-maxage=3600');
    return res.json({ rows: rows.slice(0, 100).map(publicPassage), truncated });
  } catch (error) {
    console.error('Verse lookup:', error.code || error.name);
    return res.status(503).json({ error: 'The scripture library is temporarily unavailable. Try again in a moment.' });
  }
}

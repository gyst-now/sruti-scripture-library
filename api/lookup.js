import { allowed, lookup, lookupSources, publicPassage } from '../server/database.js';
import { sourceSelection, sourceWorkIds } from '../server/sources.js';

export default async function handler(req, res) {
  if (!allowed(req, res, 'GET')) return;
  const { work, works, reference, edition = null } = req.query;
  if ((work !== undefined && (typeof work !== 'string' || !/^[a-z0-9-]{1,70}$/.test(work))) ||
      (works !== undefined && (typeof works !== 'string' || works.length > 2000 || work !== undefined)) ||
      typeof reference !== 'string' || !/^(?:[a-z-]+\.)?\d{1,4}(?:\s*[.:]\s*(?:\d{1,4}|(?:decade|hymn)-\d{1,4})){0,5}$/i.test(reference.trim()) ||
      (edition !== null && (typeof edition !== 'string' || !/^[a-z0-9-]{1,100}$/.test(edition)))) {
    return res.status(400).json({ error: 'Enter a reference such as 2.47 or 10.129.1.' });
  }
  let selected = sourceWorkIds;
  if (works !== undefined) {
    try {
      const scope = sourceSelection({ works: works ? works.split(',') : [] });
      selected = [...scope.works, ...scope.upanishads];
    } catch (error) {
      return res.status(400).json({ error: error.message });
    }
  }
  if (!selected.length) return res.json({ rows: [], truncated: false });
  try {
    const rows = work !== undefined
      ? await lookup(work, reference.trim(), edition)
      : await lookupSources(selected, reference.trim(), edition);
    const truncated = rows.length > 100;
    res.setHeader('Cache-Control', 'public, max-age=60, s-maxage=3600');
    return res.json({ rows: rows.slice(0, 100).map(publicPassage), truncated });
  } catch (error) {
    console.error('Verse lookup:', error.code || error.name);
    return res.status(503).json({ error: 'The scripture library is temporarily unavailable. Try again in a moment.' });
  }
}

// Gives the seller a short owner code to write on paper and include in one photo.
// The code is kept for 1 day; the grading checks whether it appears in the photos.
import { randomUUID } from 'node:crypto';
import { hasDb, redis, hit, clientIp, randomCode } from '../lib/store.js';

export default async function handler(req, res) {
  if (req.method !== 'POST') return res.status(405).json({ error: 'Use POST.' });
  if (!hasDb) return res.status(200).json({ db: false, code: null });
  try {
    if (!(await hit('start:' + clientIp(req), 40, 3600)).ok) return res.status(200).json({ db: true, code: null });
    const code = randomCode(4, 'ACDEFHJKMNPRTUVWXY3479'); // no look-alike letters (O/0, I/1, B/8...)
    const session = randomUUID();
    await redis('SET', 'code:' + session, code, 'EX', 86400);
    return res.status(200).json({ db: true, code, session });
  } catch (e) {
    console.error('Owner code failed:', e.message);
    return res.status(200).json({ db: true, code: null });
  }
}

import express from 'express';
import session from 'express-session';
import pgStore from 'connect-pg-simple';
import passport from 'passport';
import { Strategy } from 'passport-google-oauth20';
import pg from 'pg';
import { fileURLToPath } from 'node:url';
import { randomBytes, scrypt, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';

const app = express();
const origin = process.env.RENDER_EXTERNAL_URL || 'http://localhost:10000';
const { DATABASE_URL, GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET, SESSION_SECRET } = process.env;
const ready = Boolean(DATABASE_URL && GOOGLE_CLIENT_ID && GOOGLE_CLIENT_SECRET && SESSION_SECRET?.length >= 32);
const limit = 10 * 1024 * 1024;
app.disable('x-powered-by');
app.set('trust proxy', 1);
for (const file of ['index.html', 'studio-hero.jpg', 'releases.js']) {
  app.get(file === 'index.html' ? ['/', '/index.html'] : '/' + file, (_req, res) =>
    res.sendFile(fileURLToPath(new URL(file, import.meta.url))));
}
app.use('/assets', express.static(fileURLToPath(new URL('./assets/', import.meta.url)), { maxAge: '1d' }));
app.get('/health', (_req, res) => res.sendStatus(200));
app.use('/library-ui', express.static(fileURLToPath(new URL('./dist/library-ui/', import.meta.url))));
app.use('/api', (_req, res, next) => { res.set('Cache-Control', 'no-store'); next(); });

const youtubeChannels = new Map([
  ['UCtOcDBKgyr-f50SgbMErFkQ', 'BINI'],
  ['UC_hHN8w3v5AvhJ-krvylfiQ', 'BINI'],
  ['UCPq0kgKjpNzryoNbRp5eUyQ', 'Cup of Joe'],
  ['UCgz-JXAkpKjIli7OTg_QM5g', 'Cup of Joe'],
  ['UCvZSH_P_BK9oWuku0uVACSw', 'Gloc-9'],
  ['UCJP1ja0mfMvS5y_3V_PIaiw', 'Ben&Ben'],
  ['UCw1TtxB5TZ09_Lnwp2vd11w', 'KASSA'],
  ['UCwnkC6wZCJaQqo8eilq2AWQ', 'Eraserheads']
]);
const youtubeSearches = new Map();
const youtubeVideoId = /^[\w-]{11}$/;

async function youtubeSearch(query, key, pageToken) {
  const signal = AbortSignal.timeout(8000);
  async function get(resource, params) {
    const response = await fetch('https://www.googleapis.com/youtube/v3/' + resource + '?' + new URLSearchParams(params), {
      signal, headers: { 'X-Goog-Api-Key': key }
    });
    if (!response.ok) throw Error('YouTube catalog lookup failed');
    return response.json();
  }
  const { items: results, nextPageToken } = await get('search', {
    part: 'snippet', q: query, type: 'video', videoCategoryId: '10',
    videoEmbeddable: 'true', regionCode: 'PH', maxResults: '50',
    ...(pageToken ? { pageToken } : {})
  });
  const ids = results.filter(item => youtubeChannels.has(item.snippet.channelId) || / - Topic$/.test(item.snippet.channelTitle))
    .map(item => item.id.videoId).filter(id => youtubeVideoId.test(id));
  if (!ids.length) return { tracks: [], nextPageToken };
  const { items: videos } = await get('videos', { part: 'snippet,status,contentDetails', id: ids.join(',') });
  const tracks = videos.filter(video => {
    const { snippet, status, contentDetails } = video;
    const region = contentDetails.regionRestriction;
    const officialSource = youtubeChannels.has(snippet.channelId) ||
      (/ - Topic$/.test(snippet.channelTitle) && /^Provided to YouTube by /m.test(snippet.description));
    return officialSource && status.embeddable && status.privacyStatus === 'public' &&
      snippet.liveBroadcastContent === 'none' && contentDetails.licensedContent &&
      !region?.blocked?.includes('PH') && (!region?.allowed || region.allowed.includes('PH')) &&
      (/provided to youtube by/i.test(snippet.description) || /official (?:music|lyric) video|official audio/i.test(snippet.title)) &&
      !/\b(?:remix(?:es)?|cover(?:ed)? by|karaoke|mashup|sped up|slowed|live performance|live at|instrumental|reaction|teaser)\b/i.test(snippet.title);
  }).map(({ id, snippet }) => ({
    title: snippet.title, artist: youtubeChannels.get(snippet.channelId) || snippet.channelTitle.replace(/ - Topic$/, ''), video: id
  }));
  return { tracks, nextPageToken };
}

app.get('/api/catalog/search', async (req, res) => {
  const query = typeof req.query.q === 'string' ? req.query.q.trim() : '';
  if (!query || query.length > 120) return res.status(400).json({ error: 'Enter a search of up to 120 characters.' });
  const key = process.env.YOUTUBE_API_KEY;
  if (!key) return res.json({ connected: false, tracks: [] });
  const pageToken = req.query.page;
  if (pageToken !== undefined && (typeof pageToken !== 'string' || !/^[\w=-]{1,256}$/.test(pageToken))) {
    return res.status(400).json({ error: 'Invalid catalog page.' });
  }
  const normalized = JSON.stringify([query.toLowerCase().replace(/\s+/g, ' '), pageToken]);
  let search = youtubeSearches.get(normalized);
  if (!search || search.expires < Date.now()) {
    if (youtubeSearches.size >= 100) youtubeSearches.delete(youtubeSearches.keys().next().value);
    search = { expires: Date.now() + 10 * 60 * 1000, result: youtubeSearch(query, key, pageToken) };
    youtubeSearches.set(normalized, search);
  }
  try {
    return res.json({ connected: true, ...await search.result });
  } catch {
    if (youtubeSearches.get(normalized) === search) youtubeSearches.delete(normalized);
    return res.status(503).json({ error: 'Additional official releases are temporarily unavailable.' });
  }
});

if (ready) {
  const pool = new pg.Pool({ connectionString: DATABASE_URL, max: 4, connectionTimeoutMillis: 10000 });
  await pool.query(`CREATE TABLE IF NOT EXISTS original_songs (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(), owner_id text NOT NULL,
    title text NOT NULL CHECK (char_length(title) BETWEEN 1 AND 120),
    artist text NOT NULL CHECK (char_length(artist) BETWEEN 1 AND 100),
    audio bytea NOT NULL CHECK (octet_length(audio) BETWEEN 1 AND 10485760),
    published boolean NOT NULL DEFAULT false, created_at timestamptz NOT NULL DEFAULT now()
  )`);
  const Store = pgStore(session);
  app.use(session({
    name: 'music_session', secret: SESSION_SECRET, store: new Store({ pool, createTableIfMissing: true }),
    resave: false, saveUninitialized: false,
    cookie: { httpOnly: true, secure: origin.startsWith('https:'), sameSite: 'lax', maxAge: 604800000 }
  }));
  passport.serializeUser((user, done) => done(null, user));
  passport.deserializeUser(async (user, done) => {
    if (!user.id.startsWith('local:')) return done(null, user);
    try {
      const { rows: [row] } = await pool.query('SELECT password_version FROM music_accounts WHERE id=$1', [user.id.slice(6)]);
      done(null, row?.password_version === (user.passwordVersion ?? 0) ? user : false);
    } catch (error) { done(error); }
  });
  passport.use(new Strategy({
    clientID: GOOGLE_CLIENT_ID, clientSecret: GOOGLE_CLIENT_SECRET,
    callbackURL: origin + '/auth/google/callback', state: true
  }, (_token, _refresh, profile, done) => done(null, { id: profile.id, name: profile.displayName })));
  app.use(passport.initialize(), passport.session());
  app.get('/auth/google', passport.authenticate('google', { scope: ['openid', 'profile'], prompt: 'select_account' }));
  app.get('/auth/google/callback', passport.authenticate('google', { failureRedirect: '/?signin=failed#sign-in' }),
    (_req, res) => res.redirect('/#profile'));

  const account = (req, res, next) => req.user ? next() : res.sendStatus(401);
  const sameOrigin = (req, res, next) => req.get('origin') === origin ? next() : res.sendStatus(403);
  await pool.query(`CREATE TABLE IF NOT EXISTS music_playlists (
    id uuid PRIMARY KEY, owner_id text NOT NULL, name text NOT NULL,
    tracks jsonb NOT NULL DEFAULT '[]', shared boolean NOT NULL DEFAULT false,
    revision integer NOT NULL DEFAULT 0
  )`);
  await pool.query('CREATE INDEX IF NOT EXISTS music_playlists_owner_idx ON music_playlists(owner_id)');
  await pool.query('ALTER TABLE music_playlists ADD COLUMN IF NOT EXISTS listed boolean NOT NULL DEFAULT false');
  const playlistId = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
  app.get('/api/playlists', account, async (req, res) => {
    res.set('Cache-Control', 'no-store');
    const { rows } = await pool.query('SELECT id,name,tracks,shared,listed,revision FROM music_playlists WHERE owner_id=$1 ORDER BY name,id', [req.user.id]);
    res.json(rows);
  });
  app.get('/api/public-playlists', async (_req, res) => {
    res.set('Cache-Control', 'no-store');
    const { rows } = await pool.query('SELECT id,name FROM music_playlists WHERE shared AND listed ORDER BY name,id');
    res.json(rows);
  });
  app.get('/api/shared-playlists/:id', async (req, res) => {
    res.set('Cache-Control', 'no-store');
    if (!playlistId.test(req.params.id)) return res.sendStatus(404);
    const { rows: [playlist] } = await pool.query(`SELECT name, COALESCE((SELECT jsonb_agg(track ORDER BY position)
      FROM jsonb_array_elements(tracks) WITH ORDINALITY AS items(track, position)
      WHERE track->>'kind' IS DISTINCT FROM 'published' OR EXISTS (
        SELECT 1 FROM original_songs WHERE published AND id::text=track->>'id')), '[]'::jsonb) AS tracks
      FROM music_playlists WHERE id=$1 AND shared`, [req.params.id]);
    if (!playlist) return res.sendStatus(404);
    res.json(playlist);
  });
  app.put('/api/playlists/:id', sameOrigin, account, express.json({ limit: '128kb' }), async (req, res) => {
    const { id } = req.params;
    const { name, tracks, shared, listed, revision } = req.body ?? {};
    const validTrack = track => track && typeof track === 'object' &&
      ['published', 'catalog', 'licensed'].includes(track.kind) && typeof track.id === 'string' && track.id.length <= 500 &&
      typeof track.title === 'string' && track.title.length <= 240 && typeof track.artist === 'string' && track.artist.length <= 200;
    if (!playlistId.test(id) || typeof name !== 'string' || !name.trim() || name.length > 60 ||
      !Array.isArray(tracks) || tracks.length > 200 || !tracks.every(validTrack) || typeof shared !== 'boolean' ||
      (listed !== undefined && typeof listed !== 'boolean') ||
      (revision !== null && (!Number.isInteger(revision) || revision < 0 || revision > 2147483646))) return res.sendStatus(400);
    const args = [id, req.user.id, name.trim(), JSON.stringify(tracks), shared, listed ?? null];
    const { rows: [playlist] } = revision === null
      ? await pool.query(`INSERT INTO music_playlists (id,owner_id,name,tracks,shared,listed)
          VALUES ($1,$2,$3,$4,$5,$5 AND COALESCE($6,false))
          ON CONFLICT DO NOTHING RETURNING id,name,tracks,shared,listed,revision`, args)
      : await pool.query(`UPDATE music_playlists SET name=$3,tracks=$4,shared=$5,listed=$5 AND COALESCE($6,listed),revision=revision+1
          WHERE id=$1 AND owner_id=$2 AND revision=$7 RETURNING id,name,tracks,shared,listed,revision`, [...args, revision]);
    if (!playlist) return res.sendStatus(409);
    res.json(playlist);
  });
  app.delete('/api/playlists/:id', sameOrigin, account, async (req, res) => {
    if (!playlistId.test(req.params.id)) return res.sendStatus(404);
    const result = await pool.query('DELETE FROM music_playlists WHERE id=$1 AND owner_id=$2', [req.params.id, req.user.id]);
    res.sendStatus(result.rowCount ? 204 : 404);
  });
  await pool.query(`CREATE TABLE IF NOT EXISTS music_accounts (
    username text PRIMARY KEY, id uuid UNIQUE NOT NULL DEFAULT gen_random_uuid(),
    salt text NOT NULL, password_hash text NOT NULL
  )`);
  await pool.query('ALTER TABLE music_accounts ADD COLUMN IF NOT EXISTS password_version integer NOT NULL DEFAULT 0');
  await pool.query(`CREATE TABLE IF NOT EXISTS music_profiles (
    owner_id text PRIMARY KEY, display_name text NOT NULL CHECK (char_length(display_name) BETWEEN 1 AND 80),
    bio text NOT NULL DEFAULT '' CHECK (char_length(bio) <= 240)
  )`);
  await pool.query('ALTER TABLE music_profiles ADD COLUMN IF NOT EXISTS photo bytea');
  const derivePassword = promisify(scrypt);
  const attempts = new Map();
  setInterval(() => {
    for (const [ip, entry] of attempts) if (entry.until <= Date.now()) attempts.delete(ip);
  }, 60000).unref();
  function limitAccounts(req, res, next) {
    const username = typeof req.body?.username === 'string' ? req.body.username.trim().toLowerCase() : '';
    if (!/^[a-z0-9_-]{3,32}$/.test(username)) return next();
    limitAttempt(JSON.stringify([req.ip, username]), res, next);
  }
  function limitAttempt(key, res, next) {
    const now = Date.now();
    let entry = attempts.get(key);
    if (!entry || entry.until <= now) {
      if (attempts.size >= 10000 && !attempts.has(key)) return res.sendStatus(429);
      entry = { count: 0, until: now + 600000 };
      attempts.set(key, entry);
    }
    if (++entry.count > 12) return res.status(429).json({ error: 'Too many tries. Wait a few minutes.' });
    next();
  }
  app.post('/api/local-account/:action', sameOrigin, express.json({ limit: '2kb' }),
    express.urlencoded({ extended: false, limit: '2kb' }), limitAccounts, async (req, res, next) => {
    const action = req.params.action;
    if (action !== 'register' && action !== 'login') return res.sendStatus(404);
    const username = typeof req.body?.username === 'string' ? req.body.username.trim().toLowerCase() : '';
    const password = req.body?.password;
    if (!/^[a-z0-9_-]{3,32}$/.test(username) || typeof password !== 'string' || password.length < 12 || password.length > 128) {
      return res.status(400).json({ error: 'Use a 3–32 character username and a password of 12–128 characters.' });
    }
    let row;
    if (action === 'register') {
      const salt = randomBytes(16).toString('hex');
      const hash = await derivePassword(password, salt, 64);
      ({ rows: [row] } = await pool.query('INSERT INTO music_accounts(username,salt,password_hash) VALUES ($1,$2,$3) ON CONFLICT DO NOTHING RETURNING id', [username, salt, hash.toString('hex')]));
      if (!row) return res.status(409).json({ error: 'That username is already taken.' });
      if (req.is('application/x-www-form-urlencoded')) return res.redirect(303, '/?registered=1#sign-in');
      return res.sendStatus(204);
    } else {
      ({ rows: [row] } = await pool.query('SELECT id,salt,password_hash,password_version FROM music_accounts WHERE username=$1', [username]));
      const hash = await derivePassword(password, row?.salt ?? '0'.repeat(32), 64);
      if (!row || !timingSafeEqual(hash, Buffer.from(row.password_hash, 'hex'))) {
        return res.status(401).json({ error: 'Incorrect username or password.' });
      }
    }
    req.login({ id: 'local:' + row.id, name: username, passwordVersion: row.password_version }, error => {
      if (error) return next(error);
      if (req.is('application/x-www-form-urlencoded')) return res.redirect(303, '/#profile');
      res.sendStatus(204);
    });
  });
  const validId = (req, res, next) => /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(req.params.id) ? next() : res.sendStatus(404);
  function profileUser(user, profile) {
    const canChangePassword = user.id.startsWith('local:');
    const photo = profile?.photo ? 'data:image/jpeg;base64,' + profile.photo.toString('base64') : null;
    return { name: profile?.display_name ?? user.name, bio: profile?.bio ?? '', photo, canChangePassword };
  }

  app.get('/api/account', async (req, res) => {
    if (!req.user) return res.json({ enabled: true, user: null });
    const { rows: [profile] } = await pool.query('SELECT display_name,bio,photo FROM music_profiles WHERE owner_id=$1', [req.user.id]);
    res.json({ enabled: true, user: profileUser(req.user, profile) });
  });

  app.patch('/api/account/profile', sameOrigin, account, express.json({ limit: '256kb' }), async (req, res) => {
    const name = typeof req.body?.name === 'string' ? req.body.name.trim() : '';
    const bio = typeof req.body?.bio === 'string' ? req.body.bio.trim() : '';
    if (!name || name.length > 80 || bio.length > 240 || /[\x00-\x1f\x7f]/.test(name) || bio.includes('\0')) {
      return res.status(400).json({ error: 'Enter a display name of up to 80 characters and a bio of up to 240 characters.' });
    }
    const encoding = req.body?.photo;
    let photo = null;
    if (encoding !== undefined) {
      if (typeof encoding !== 'string' || encoding.length > 240000 || !/^[A-Za-z0-9+/]+={0,2}$/.test(encoding)) {
        return res.status(400).json({ error: 'Choose a valid profile photo.' });
      }
      photo = Buffer.from(encoding, 'base64');
      if (photo.length < 4 || photo[0] !== 255 || photo[1] !== 216 || photo[2] !== 255 ||
        photo.at(-2) !== 255 || photo.at(-1) !== 217) {
        return res.status(400).json({ error: 'Choose a valid profile photo.' });
      }
    }
    const { rows: [profile] } = await pool.query(`INSERT INTO music_profiles(owner_id,display_name,bio,photo) VALUES ($1,$2,$3,$4)
      ON CONFLICT (owner_id) DO UPDATE SET display_name=EXCLUDED.display_name,bio=EXCLUDED.bio,
      photo=COALESCE(EXCLUDED.photo,music_profiles.photo)
      RETURNING display_name,bio,photo`, [req.user.id, name, bio, photo]);
    res.json({ user: profileUser(req.user, profile) });
  });

  app.post('/api/account/password', sameOrigin, account, express.json({ limit: '4kb' }), async (req, res, next) => {
    if (!req.user.id.startsWith('local:')) {
      return res.status(403).json({ error: 'Manage your password in your Google Account.' });
    }
    const { currentPassword, newPassword } = req.body ?? {};
    if (typeof currentPassword !== 'string' || currentPassword.length < 12 || currentPassword.length > 128 ||
      typeof newPassword !== 'string' || newPassword.length < 12 || newPassword.length > 128 || currentPassword === newPassword) {
      return res.status(400).json({ error: 'Enter your current password and a different new password of 12–128 characters.' });
    }
    limitAttempt(req.user.id, res, async () => {
      try {
        const id = req.user.id.slice(6);
        const { rows: [row] } = await pool.query('SELECT salt,password_hash,password_version FROM music_accounts WHERE id=$1', [id]);
        if (!row || row.password_version !== (req.user.passwordVersion ?? 0)) return res.sendStatus(401);
        const current = await derivePassword(currentPassword, row.salt, 64);
        if (!timingSafeEqual(current, Buffer.from(row.password_hash, 'hex'))) {
          return res.status(400).json({ field: 'currentPassword', error: 'The current password is incorrect.' });
        }
        const salt = randomBytes(16).toString('hex');
        const hash = await derivePassword(newPassword, salt, 64);
        const { rows: [updated] } = await pool.query(`UPDATE music_accounts
          SET salt=$2,password_hash=$3,password_version=password_version+1
          WHERE id=$1 AND password_version=$4 RETURNING password_version`, [id, salt, hash.toString('hex'), row.password_version]);
        if (!updated) return res.status(409).json({ error: 'Your password changed in another session. Sign in again.' });
        req.login({ ...req.user, passwordVersion: updated.password_version }, error => error ? next(error) : res.sendStatus(204));
      } catch (error) { next(error); }
    });
  });
  app.post('/api/sign-out', sameOrigin, account, (req, res, next) => req.logout(error => {
    if (error) return next(error);
    req.session.destroy(error => error ? next(error) : res.clearCookie('music_session').sendStatus(204));
  }));
  await pool.query('ALTER TABLE original_songs ADD COLUMN IF NOT EXISTS cover bytea, ADD COLUMN IF NOT EXISTS cover_type text');
  const coverLimit = 1024 * 1024;
  function coverType(bytes) {
    if (bytes.subarray(0, 3).equals(Buffer.from([255, 216, 255])) && bytes.subarray(-2).equals(Buffer.from([255, 217]))) return 'image/jpeg';
    if (bytes.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))) return 'image/png';
    if (bytes.toString('ascii', 0, 4) === 'RIFF' && bytes.toString('ascii', 8, 12) === 'WEBP') return 'image/webp';
    return null;
  }
  app.get('/api/songs', async (_req, res) => {
    const result = await pool.query('SELECT id,title,artist,cover IS NOT NULL AS has_cover FROM original_songs WHERE published ORDER BY created_at DESC LIMIT 100');
    res.json(result.rows);
  });
  app.get('/api/my-songs', account, async (req, res) => {
    const result = await pool.query('SELECT id,title,artist,published,cover IS NOT NULL AS has_cover FROM original_songs WHERE owner_id=$1 ORDER BY created_at DESC', [req.user.id]);
    res.json(result.rows);
  });
  app.post('/api/songs', sameOrigin, account, express.raw({ type: ['audio/mpeg', 'application/octet-stream'], limit: limit + coverLimit }), async (req, res) => {
    const title = typeof req.query.title === 'string' ? req.query.title.trim() : '';
    const artist = typeof req.query.artist === 'string' ? req.query.artist.trim() : '';
    const combined = req.is('application/octet-stream');
    const coverSize = combined ? Number(req.query.coverBytes) : 0;
    if (!Buffer.isBuffer(req.body) || !Number.isInteger(coverSize) || coverSize < 0 || coverSize > coverLimit || coverSize > req.body.length || (combined && !coverSize)) {
      return res.status(400).json({ error: 'Choose an MP3 and optional cover art up to 1 MB.' });
    }
    const cover = coverSize ? req.body.subarray(0, coverSize) : null;
    const mime = cover && coverType(cover);
    if (cover && !mime) return res.status(400).json({ error: 'Choose a JPG, PNG or WebP cover image.' });
    const audio = req.body.subarray(coverSize);
    if (!title || title.length > 120 || !artist || artist.length > 100 || !Buffer.isBuffer(audio)
      || audio.length < 4 || audio.length > limit || !(audio.subarray(0, 3).toString() === 'ID3' || (audio[0] === 255 && (audio[1] & 224) === 224))) {
      return res.status(400).json({ error: 'Enter a title and artist and choose an MP3 file.' });
    }
    const db = await pool.connect();
    try {
      await db.query('BEGIN');
      await db.query('SELECT pg_advisory_xact_lock(2005001)');
      const { rows: [usage] } = await db.query(`SELECT coalesce(sum(octet_length(audio) + coalesce(octet_length(cover),0)),0) AS bytes,
        count(*) FILTER (WHERE owner_id=$1) AS songs FROM original_songs`, [req.user.id]);
      if (Number(usage.songs) >= 10 || Number(usage.bytes) + audio.length + coverSize > 200 * 1024 * 1024) {
        await db.query('ROLLBACK');
        return res.status(409).json({ error: 'The free storage limit has been reached.' });
      }
      const { rows: [song] } = await db.query('INSERT INTO original_songs(owner_id,title,artist,audio,cover,cover_type) VALUES ($1,$2,$3,$4,$5,$6) RETURNING id', [req.user.id,title,artist,audio,cover,mime]);
      await db.query('COMMIT');
      res.status(201).json(song);
    } catch (error) {
      await db.query('ROLLBACK');
      throw error;
    } finally { db.release(); }
  });
  app.patch('/api/songs/:id', sameOrigin, account, validId, express.json({ limit: '1400kb' }), async (req, res) => {
    const { published, title, artist, cover } = req.body ?? {};
    let result;
    if (typeof published === 'boolean') {
      result = await pool.query('UPDATE original_songs SET published=$1 WHERE id=$2 AND owner_id=$3',
        [published, req.params.id, req.user.id]);
    } else {
      const name = typeof title === 'string' ? title.trim() : '';
      const credit = typeof artist === 'string' ? artist.trim() : '';
      if (!name || name.length > 120 || !credit || credit.length > 100 || /[\x00-\x1f\x7f]/.test(name + credit)) {
        return res.status(400).json({ error: 'Enter a song title up to 120 characters and an artist name up to 100 characters.' });
      }
      const args = [name, credit, req.params.id, req.user.id];
      if (cover === undefined) {
        result = await pool.query('UPDATE original_songs SET title=$1,artist=$2 WHERE id=$3 AND owner_id=$4', args);
      } else {
        const bytes = typeof cover === 'string' && /^[A-Za-z0-9+/]+={0,2}$/.test(cover) ? Buffer.from(cover, 'base64') : null;
        const mime = bytes && bytes.length <= coverLimit && coverType(bytes);
        if (!mime) return res.status(400).json({ error: 'Choose a valid JPG, PNG or WebP image up to 1 MB.' });
        const db = await pool.connect();
        try {
          await db.query('BEGIN');
          await db.query('SELECT pg_advisory_xact_lock(2005001)');
          const { rows: [usage] } = await db.query(`SELECT coalesce(sum(octet_length(audio) + coalesce(octet_length(cover),0)),0) AS bytes
            FROM original_songs WHERE id <> $1`, [req.params.id]);
          result = await db.query(`UPDATE original_songs SET title=$1,artist=$2,cover=$5,cover_type=$6
            WHERE id=$3 AND owner_id=$4 RETURNING octet_length(audio) AS bytes`, [...args, bytes, mime]);
          if (result.rowCount && Number(usage.bytes) + result.rows[0].bytes + bytes.length > 200 * 1024 * 1024) {
            await db.query('ROLLBACK');
            return res.status(409).json({ error: 'The free storage limit has been reached.' });
          }
          await db.query('COMMIT');
        } catch (error) {
          await db.query('ROLLBACK');
          throw error;
        } finally { db.release(); }
      }
    }
    res.sendStatus(result.rowCount ? 204 : 404);
  });
  app.delete('/api/songs/:id', sameOrigin, account, validId, async (req, res) => {
    const result = await pool.query('DELETE FROM original_songs WHERE id=$1 AND owner_id=$2', [req.params.id, req.user.id]);
    res.sendStatus(result.rowCount ? 204 : 404);
  });
  app.get('/api/songs/:id/audio', validId, async (req, res) => {
    const { rows: [song] } = await pool.query('SELECT audio FROM original_songs WHERE id=$1 AND (published OR owner_id=$2)',
      [req.params.id,req.user?.id ?? null]);
    if (!song) return res.sendStatus(404);
    res.set('X-Content-Type-Options','nosniff').type('audio/mpeg').send(song.audio);
  });
  app.get('/api/songs/:id/cover', validId, async (req, res) => {
    res.set('Cache-Control','private, no-store');
    const { rows: [song] } = await pool.query('SELECT cover,cover_type FROM original_songs WHERE id=$1 AND cover IS NOT NULL AND (published OR owner_id=$2)',
      [req.params.id,req.user?.id ?? null]);
    if (!song) return res.sendStatus(404);
    res.set('X-Content-Type-Options','nosniff').type(song.cover_type).send(song.cover);
  });
} else {
  app.get('/api/account', (_req, res) => res.json({ enabled: false, user: null }));
}
app.use((error, _req, res, _next) => {
  console.error('Request failed', error.code || error.name);
  res.status(error.status === 413 ? 413 : 500).json({ error: error.status === 413 ? 'Choose an MP3 of 10 MB or less.' : 'The request could not be completed.' });
});
app.listen(Number(process.env.PORT || 10000), '0.0.0.0');

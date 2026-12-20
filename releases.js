const element = id => document.getElementById(id);
const form = element('upload-song');
const status = element('upload-status');
const accountStatus = element('sign-in-status');
function connectAccountForm(accountForm, feedback, pending, registering = false) {
  const username = accountForm.elements.username;
  const password = accountForm.elements.password;
  for (const field of [username, password]) {
    field.addEventListener('invalid', () => field.setAttribute('aria-invalid', 'true'));
    field.addEventListener('input', () => field.removeAttribute('aria-invalid'));
  }
  accountForm.onsubmit = async event => {
  event.preventDefault();
  const fields = new FormData(accountForm);
  const buttons = [...accountForm.querySelectorAll('button')];
  buttons.forEach(button => { button.disabled = true; });
  feedback.textContent = pending;
  try {
    await request(accountForm.action, {
      method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify(Object.fromEntries(fields))
    });
    if (registering) {
      element('local-account').elements.username.value = String(fields.get('username')).trim().toLowerCase();
      accountForm.reset();
      accountStatus.textContent = 'Account created. Sign in with your new username and password.';
      history.replaceState(null, '', '/');
      location.hash = 'sign-in';
      return;
    }
    history.replaceState(null, '', '/#profile');
    location.reload();
  } catch (error) {
    feedback.textContent = error.message;
    if (error.status === 409) username.setAttribute('aria-invalid', 'true');
    if (error.status === 401) {
      username.setAttribute('aria-invalid', 'true');
      password.setAttribute('aria-invalid', 'true');
    }
    if (error.status === 400) {
      if (!/^[a-z0-9_-]{3,32}$/i.test(username.value.trim())) username.setAttribute('aria-invalid', 'true');
      if (password.value.length < 12 || password.value.length > 128) password.setAttribute('aria-invalid', 'true');
    }
  }
  finally { buttons.forEach(button => { button.disabled = false; }); }
  };
}
connectAccountForm(element('local-account'), accountStatus, 'Signing in…');
connectAccountForm(element('create-account'), element('create-account-status'), 'Creating your account…', true);
if (new URLSearchParams(location.search).get('registered') === '1') {
  accountStatus.textContent = 'Account created. Sign in with your new username and password.';
}

async function request(path, options) {
  const response = await fetch(path, options);
  if (!response.ok) {
    const data = await response.json().catch(() => null);
    const error = new Error(data?.error || 'The request failed. Try again.');
    error.status = response.status;
    throw error;
  }
  return response.status === 204 ? null : response.json();
}

function songRow(song, editable, feedback, audioSource = '/api/songs/' + song.id + '/audio') {
  const row = document.createElement('li');
  row.className = 'song-row';
  const details = document.createElement('div');
  details.className = 'song-details';
  const title = document.createElement('strong');
  title.className = 'song-title';
  title.textContent = song.title;
  const artist = document.createElement('span');
  artist.className = 'song-artist';
  artist.textContent = song.artist;
  details.append(title, artist);
  const player = document.createElement('audio');
  player.controls = true;
  player.preload = 'none';
  player.setAttribute('aria-label', song.title);
  player.style.maxWidth = '100%';
  player.src = audioSource;
  row.append(details, player);
  if (editable) {
    const action = document.createElement('button');
    action.textContent = song.published ? 'Unpublish' : 'Publish';
    action.onclick = async () => {
      action.disabled = true;
      try {
        await request('/api/songs/' + song.id, {
          method: 'PATCH', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ published: !song.published })
        });
        feedback.textContent = song.published ? 'Moved to private drafts.' : 'Published on 2005 Music.';
        await refresh(true);
      } catch (error) { feedback.textContent = error.message; }
      finally { action.disabled = false; }
    };
    const download = document.createElement('a');
    download.textContent = 'Download';
    download.href = player.src;
    download.download = song.title + '.mp3';
    row.append(action, download);
  }
  return row;
}

const audiusApi = 'https://api.audius.co/v1';
const audiusId = /^[a-z0-9]+$/i;

function originalAudiusTracks(tracks) {
  return tracks.filter(track => track.is_streamable && !track.is_stream_gated &&
    track.user?.is_verified && !track.remix_of?.tracks?.length &&
    !track.cover_original_song_title && !track.cover_original_artist &&
    !/\([^)]*\b(?:remix|cover|stem drop)\b[^)]*\)$/i.test(track.title) &&
    audiusId.test(track.id) && track.title && track.user.name &&
    /^\/[a-z0-9_@.-]+\/[a-z0-9_.-]+$/i.test(track.permalink));
}

function audiusRow(track) {
  const row = songRow({ title: track.title, artist: track.user.name }, false, null, audiusApi + '/tracks/' + track.id + '/stream');
  const source = document.createElement('a');
  source.href = 'https://audius.co' + track.permalink;
  source.target = '_blank';
  source.rel = 'noopener noreferrer';
  source.textContent = 'On Audius';
  source.setAttribute('aria-label', 'Open ' + track.title + ' on Audius');
  row.append(source);
  return row;
}

async function loadAudiusTracks() {
  const list = element('audius-tracks');
  if (!list) return;
  try {
    const { data } = await request(audiusApi + '/tracks/trending?limit=30', { signal: AbortSignal.timeout(10000) });
    const tracks = originalAudiusTracks(data);
    if (!tracks.length) {
      list.firstElementChild.textContent = 'No free-to-stream Audius tracks are available right now.';
      return;
    }
    list.replaceChildren(...tracks.slice(0, 6).map(audiusRow));
  } catch {
    list.firstElementChild.textContent = 'Audius tracks are unavailable right now. Try refreshing.';
  }
}

loadAudiusTracks();

const searchForm = element('music-search');
if (searchForm && element('music-types')) {
  const genres = {
    Trending: '/trending?limit=30',
    Pop: '/trending?limit=30&genre=Pop',
    'Hip-Hop': '/trending?limit=30&genre=Hip-Hop%2FRap',
    Rock: '/trending?limit=30&genre=Rock',
    'R&B': '/trending?limit=30&genre=R%26B%2FSoul',
    Electronic: '/trending?limit=30&genre=Electronic',
    Jazz: '/trending?limit=30&genre=Jazz',
    'New releases': '/latest?limit=30'
  };
  const queryField = element('music-query');
  const genreBar = element('genres');
  const typeBar = element('music-types');
  const feedback = element('music-status');
  const results = element('music-results');
  let activeRequest;
  let resultType = 'songs';
  let searchResults;
  let searchNotice = '';

  function startRequest() {
    activeRequest?.abort();
    const controller = new AbortController();
    activeRequest = controller;
    return { controller, signal: AbortSignal.any([controller.signal, AbortSignal.timeout(10000)]) };
  }

  function collectionRow(title, subtitle, action, open) {
    const row = document.createElement('li');
    row.className = 'song-row';
    const details = document.createElement('div');
    details.className = 'song-details';
    const name = document.createElement('strong');
    name.className = 'song-title';
    name.textContent = title;
    const description = document.createElement('span');
    description.className = 'song-artist';
    description.textContent = subtitle;
    const button = document.createElement('button');
    button.type = 'button';
    button.textContent = action;
    button.setAttribute('aria-label', action + ' · ' + title);
    button.onclick = open;
    details.append(name, description);
    row.append(details, button);
    return row;
  }

  function albumRows(albums, goBack) {
    return albums.filter(album => album.is_album && album.user?.is_verified && audiusId.test(album.id))
      .map(album => collectionRow(album.playlist_name, album.user.name, 'View album', () =>
        openCollection(album.playlist_name, '/playlists/' + album.id + '/tracks', '', goBack)));
  }

  async function openCollection(title, trackPath, albumPath, goBack) {
    const { controller, signal } = startRequest();
    const header = collectionRow(title, '', 'Back to results', () => {
      activeRequest.abort();
      goBack();
    });
    results.replaceChildren(header);
    feedback.textContent = 'Loading ' + title + '…';
    const [tracks, albums] = await Promise.allSettled([
      request(audiusApi + trackPath, { signal }),
      albumPath ? request(audiusApi + albumPath, { signal }) : { data: [] }
    ]);
    if (controller.signal.aborted) return;
    const songs = originalAudiusTracks(tracks.value?.data ?? []).map(audiusRow);
    const collections = albumRows(albums.value?.data ?? [], () => openCollection(title, trackPath, albumPath, goBack));
    results.append(...songs, ...collections);
    feedback.textContent = tracks.status === 'rejected' || albums.status === 'rejected'
      ? 'Some releases could not load. Try again.'
      : songs.length || collections.length ? '' : 'No eligible releases found.';
  }

  function renderSearch() {
    if (!searchResults) return;
    for (const button of typeBar.children) {
      button.setAttribute('aria-pressed', String(button.dataset.type === resultType));
    }
    const rows = searchResults[resultType];
    results.replaceChildren(...rows);
    const noun = resultType === 'songs' ? 'song' : resultType === 'artists' ? 'artist' : 'album';
    feedback.textContent = (rows.length ? rows.length + ' ' + noun + (rows.length === 1 ? '.' : 's.')
      : 'No ' + noun + 's found.') + searchNotice;
  }

  async function browse(query, genre = 'Trending') {
    const { controller, signal } = startRequest();
    searchResults = null;
    typeBar.hidden = !query;
    for (const button of genreBar.children) {
      button.setAttribute('aria-pressed', String(!query && button.textContent === genre));
    }
    results.replaceChildren();
    feedback.textContent = 'Loading music…';
    const path = query ? '/search/full?' + new URLSearchParams({ query, limit: '30' }) : '/tracks' + genres[genre];
    const [audius, community] = await Promise.allSettled([
      request(audiusApi + path, { signal }),
      query ? request('/api/songs', { signal }) : []
    ]);
    if (controller.signal.aborted) return;
    const needle = query.toLowerCase();
    const local = (community.value ?? []).filter(song =>
      song.title.toLowerCase().includes(needle) || song.artist.toLowerCase().includes(needle));
    const data = audius.value?.data;
    const rows = [...local.map(song => songRow(song)), ...originalAudiusTracks((query ? data?.tracks : data) ?? []).map(audiusRow)];
    const unavailable = [audius.status === 'rejected' && 'Audius', community.status === 'rejected' && '2005 Music'].filter(Boolean);
    searchNotice = unavailable.length ? ' ' + unavailable.join(' and ') + ' could not load. Try again.' : '';
    if (!query) {
      results.replaceChildren(...rows);
      feedback.textContent = (rows.length ? '' : 'No eligible tracks found.') + searchNotice;
      return;
    }
    searchResults = {
      songs: rows,
      artists: (data?.users ?? []).filter(artist => artist.is_verified && audiusId.test(artist.id)).map(artist =>
        collectionRow(artist.name, 'Verified on Audius', 'View artist', () =>
          openCollection(artist.name, '/users/' + artist.id + '/tracks?limit=50',
            '/users/' + artist.id + '/albums?limit=50', renderSearch))),
      albums: albumRows(data?.albums ?? [], renderSearch)
    };
    renderSearch();
  }

  function selectGenre(genre) {
    queryField.value = '';
    browse('', genre);
  }

  for (const genre of Object.keys(genres)) {
    const button = document.createElement('button');
    button.type = 'button';
    button.textContent = genre;
    button.setAttribute('aria-pressed', 'false');
    button.onclick = () => selectGenre(genre);
    genreBar.append(button);
  }
  for (const card of document.querySelectorAll('.genre-card')) {
    card.addEventListener('click', () => selectGenre(card.dataset.genre));
  }
  for (const button of typeBar.children) {
    button.onclick = () => {
      resultType = button.dataset.type;
      activeRequest?.abort();
      if (searchResults) renderSearch();
      else browse(queryField.value.trim());
    };
  }
  searchForm.onsubmit = event => {
    event.preventDefault();
    browse(queryField.value.trim());
  };
  function startMusicSearch() {
    if (location.hash === '#search' && !activeRequest) selectGenre('Trending');
  }
  window.addEventListener('hashchange', startMusicSearch);
  startMusicSearch();
}

async function refresh(signedIn) {
  const [publicSongs, privateSongs] = await Promise.all([
    request('/api/songs'), signedIn ? request('/api/my-songs') : []
  ]);
  for (const [target, songs, editable, empty] of [
    ['public-songs', publicSongs, false, 'No published songs yet.'],
    ['home-songs', publicSongs.slice(0, 6), false, 'No community releases yet.'],
    ['my-songs', privateSongs, true, 'No releases yet.'],
    ['profile-released', privateSongs.filter(song => song.published), true, 'You haven’t released any songs yet.'],
    ['profile-drafts', privateSongs.filter(song => !song.published), true, 'No private drafts yet.'],
    ['profile-public', publicSongs, false, 'No published songs yet.']
  ]) {
    const list = element(target);
    const feedback = target.startsWith('profile-') ? element('profile-release-status') : status;
    list.replaceChildren(...songs.map(song => songRow(song, editable, feedback)));
    if (!songs.length) {
      const message = document.createElement('li');
      message.textContent = empty;
      list.append(message);
    }
  }
}

form.onsubmit = async event => {
  event.preventDefault();
  const fields = new FormData(form);
  const audio = fields.get('audio');
  if (!audio.name.toLowerCase().endsWith('.mp3') || !audio.size || audio.size > 10 * 1024 * 1024) {
    status.textContent = 'Choose an MP3 of 10 MB or less.';
    return;
  }
  const button = event.submitter;
  button.disabled = true;
  status.textContent = 'Uploading private draft…';
  const query = new URLSearchParams({ title: fields.get('title'), artist: fields.get('artist') });
  try {
    await request('/api/songs?' + query, { method: 'POST', headers: { 'Content-Type': 'audio/mpeg' }, body: audio });
    form.reset();
    status.textContent = 'Private draft saved.';
    await refresh(true);
  } catch (error) { status.textContent = error.message; }
  finally { button.disabled = false; }
};

try {
  const { enabled, user } = await request('/api/account');
  element('profile-message').textContent = user ? 'This is your space to manage your music.' : 'Sign in to view your profile.';
  element('profile-actions').hidden = !user;
  element('profile-releases').hidden = !user;
  element('profile-sign-in').hidden = Boolean(user);
  if (user) {
    element('profile-title').textContent = 'Welcome, ' + (user.name || 'music lover') + '!';
    const profileLink = document.querySelector('.nav-links a[href="#publish"]');
    profileLink.href = '#profile';
    profileLink.textContent = 'Profile';
    if (location.hash === '#profile') profileLink.setAttribute('aria-current', 'page');
    else profileLink.removeAttribute('aria-current');
  }
  status.textContent = enabled ? (user ? 'Signed in as ' + user.name : 'Sign in with Google to upload your music.') : 'Song uploads are awaiting account setup.';
  if (enabled && new URLSearchParams(location.search).has('signin')) accountStatus.textContent = 'Google sign-in did not complete. Please try again.';
  if (enabled) {
    const header = document.querySelector('.site-nav .sign-in-placeholder');
    const library = document.querySelector('.library-sign-in');
    for (const button of [header, library.querySelector('button')]) {
      button.disabled = false;
      button.removeAttribute('title');
      button.textContent = user ? 'Sign out' : 'Sign in';
      button.onclick = async () => {
        if (!user) { location.hash = 'sign-in'; return; }
        try { await request('/api/sign-out', { method: 'POST' }); location.reload(); }
        catch { button.textContent = 'Retry sign out'; }
      };
    }
    library.querySelector('h3').textContent = 'Artist account';
    library.querySelector('p').textContent = 'Sign in to manage the songs you upload here. Playlists are stored in this browser.';
    if (user) form.hidden = element('my-releases').hidden = false;
    await refresh(Boolean(user));
  } else {
    element('home-songs').firstElementChild.textContent = 'Community releases are unavailable right now.';
  }
} catch {
  if (element('home-songs').textContent.includes('Loading releases')) {
    element('home-songs').firstElementChild.textContent = 'Could not load community releases. Try refreshing.';
  }
  status.textContent = 'Account or release services are unavailable. Try refreshing.';
  if (element('profile-message').textContent === 'Checking your account…') {
    element('profile-message').textContent = 'Could not load your profile. Try refreshing.';
    element('profile-sign-in').hidden = false;
  }
}

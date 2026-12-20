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

async function loadAudiusTracks() {
  const list = element('audius-tracks');
  if (!list) return;
  const api = 'https://api.audius.co/v1/tracks';
  try {
    const { data } = await request(api + '/trending?limit=20', { signal: AbortSignal.timeout(10000) });
    const tracks = data.filter(track => track.is_streamable && !track.is_stream_gated &&
      /^[a-z0-9]+$/i.test(track.id) && track.title && track.user?.name &&
      /^\/[a-z0-9_@.-]+\/[a-z0-9_.-]+$/i.test(track.permalink)).slice(0, 6);
    if (!tracks.length) {
      list.firstElementChild.textContent = 'No free-to-stream Audius tracks are available right now.';
      return;
    }
    list.replaceChildren(...tracks.map(track => {
      const row = songRow({ title: track.title, artist: track.user.name }, false, null, api + '/' + track.id + '/stream');
      const source = document.createElement('a');
      source.href = 'https://audius.co' + track.permalink;
      source.target = '_blank';
      source.rel = 'noopener noreferrer';
      source.textContent = 'On Audius';
      source.setAttribute('aria-label', 'Open ' + track.title + ' on Audius');
      row.append(source);
      return row;
    }));
  } catch {
    list.firstElementChild.textContent = 'Audius tracks are unavailable right now. Try refreshing.';
  }
}

loadAudiusTracks();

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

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
    error.field = data?.field;
    throw error;
  }
  return response.status === 204 ? null : response.json();
}

const miniPlayer = element('mini-player');
const playingMedia = element('playing-media');
let playbackTrigger;
const nextTrack = element('next-track');
const resizeVideo = element('resize-video-player');
let upcoming = [];

function setCompact(compact) {
  miniPlayer.classList.toggle('video-compact', compact);
  const label = compact ? 'Expand video player' : 'Compact video player';
  resizeVideo.setAttribute('aria-pressed', String(compact));
  resizeVideo.setAttribute('aria-label', label);
  resizeVideo.title = label;
  resizeVideo.firstElementChild.textContent = compact ? '↗' : '↘';
}

function placeVideo(x, y) {
  const bounds = miniPlayer.getBoundingClientRect();
  const style = miniPlayer.style;
  style.setProperty('--video-right', 'auto');
  style.setProperty('--video-bottom', 'auto');
  style.setProperty('--video-x', Math.max(0, Math.min(x, innerWidth - bounds.width)) + 'px');
  style.setProperty('--video-y', Math.max(0, Math.min(y, innerHeight - bounds.height)) + 'px');
}

function fitVideo(rect) {
  placeVideo(rect.right - miniPlayer.offsetWidth, rect.bottom - miniPlayer.offsetHeight);
}

resizeVideo.onclick = () => {
  const rect = miniPlayer.getBoundingClientRect();
  setCompact(!miniPlayer.classList.contains('video-compact'));
  fitVideo(rect);
};

function sizeVideo(rect, change) {
  setCompact(false);
  miniPlayer.style.setProperty('--video-width', Math.max(232, Math.min(innerWidth - 16, rect.width + change)) + 'px');
  fitVideo(rect);
}

const grip = element('video-grip');
const dragTitle = miniPlayer.querySelector('.song-details');
dragTitle.title = 'Drag to move video';
for (const handle of [grip, dragTitle]) {
  handle.onpointerdown = event => {
    if (!miniPlayer.classList.contains('has-video') || event.button !== 0 || !event.isPrimary) return;
    const rect = miniPlayer.getBoundingClientRect();
    handle.setPointerCapture(event.pointerId);
    miniPlayer.classList.add('adjusting');
    handle.onpointermove = move => {
      if (move.pointerId !== event.pointerId) return;
      const dx = move.clientX - event.clientX;
      const dy = move.clientY - event.clientY;
      if (handle === grip) sizeVideo(rect, Math.abs(dx) >= Math.abs(dy) ? -dx : -dy * 16 / 9);
      else placeVideo(rect.left + dx, rect.top + dy);
    };
    handle.onlostpointercapture = () => {
      handle.onpointermove = null;
      miniPlayer.classList.remove('adjusting');
    };
  };
}
grip.onkeydown = event => {
  if (!['ArrowUp', 'ArrowLeft', 'ArrowDown', 'ArrowRight'].includes(event.key)) return;
  event.preventDefault();
  sizeVideo(miniPlayer.getBoundingClientRect(), ['ArrowUp', 'ArrowLeft'].includes(event.key) ? 24 : -24);
};
window.addEventListener('resize', () => {
  if (miniPlayer.classList.contains('has-video')) {
    const rect = miniPlayer.getBoundingClientRect();
    placeVideo(rect.left, rect.top);
  }
});

nextTrack.onclick = () => {
  const next = upcoming.shift();
  if (next) {
    const remaining = upcoming;
    next.click();
    upcoming = remaining;
  }
  nextTrack.disabled = upcoming.length === 0;
};

function clearPlayingMedia() {
  playingMedia.querySelector('audio')?.pause();
  playingMedia.replaceChildren();
  miniPlayer.classList.remove('has-video');
}

element('close-player')?.addEventListener('click', () => {
  clearPlayingMedia();
  miniPlayer.hidden = true;
  if (playbackTrigger?.isConnected && !playbackTrigger.closest('[hidden]')) playbackTrigger.focus();
  playbackTrigger = null;
  upcoming = [];
  nextTrack.disabled = true;
});

function trackPlayButton(title, artist, source, videoId) {
  const embed = /^[\w-]{11}$/.test(videoId ?? '') && !source;
  const mediaUrl = embed ? 'https://www.youtube.com/embed/' + videoId + '?autoplay=1&playsinline=1' : source;
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'track-play';
  button.textContent = '▶';
  button.setAttribute('aria-label', 'Play ' + title + ' by ' + artist);
  button.onclick = event => {
    playbackTrigger = event?.currentTarget ?? button;
    const list = playbackTrigger.closest('ul, ol');
    const tracks = Array.from(list?.querySelectorAll('button.track-play') ?? []);
    const position = tracks.indexOf(playbackTrigger);
    if (position >= 0) upcoming = tracks.slice(position + 1);
    else upcoming = [];
    nextTrack.disabled = upcoming.length === 0;
    const current = playingMedia.firstElementChild;
    if (current?.getAttribute('src') === mediaUrl) {
      if (embed) miniPlayer.scrollIntoView({ block: 'nearest' });
      else current.play().catch(() => {});
      return;
    }
    clearPlayingMedia();
    const dock = !embed && !element('home').hidden ? element('hero-actions') : element('floating-player');
    if (miniPlayer.parentElement !== dock) dock.append(miniPlayer);
    element('playing-title').textContent = title;
    element('playing-artist').textContent = artist;
    const player = document.createElement(embed ? 'iframe' : 'audio');
    if (embed) {
      miniPlayer.classList.add('has-video');
      player.title = title + ' by ' + artist + ' on YouTube';
      player.allow = 'autoplay; encrypted-media; fullscreen; picture-in-picture';
      player.referrerPolicy = 'strict-origin-when-cross-origin';
    } else {
      player.controls = true;
      player.setAttribute('aria-label', title);
    }
    player.src = mediaUrl;
    playingMedia.append(player);
    miniPlayer.hidden = false;
    if (embed) miniPlayer.scrollIntoView({ block: 'nearest' });
    else player.play().catch(() => {});
  };
  return button;
}

window.addEventListener('play-library-track', ({ detail: { track, trigger } }) => {
  if (track.kind === 'licensed') {
    const release = officialReleases.find(entry => entry.tracks.some(song => song.audioSrc === track.id));
    const song = release?.tracks.find(song => song.audioSrc === track.id);
    if (song) trackPlayButton(song.title, release.artist, song.audioSrc).onclick({ currentTarget: trigger });
    return;
  }
  if (track.kind === 'catalog' && /^[\w-]{11}$/.test(track.id)) {
    trackPlayButton(track.title, track.artist, null, track.id).onclick({ currentTarget: trigger });
    return;
  }
  if (!/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(track.id)) return;
  trackPlayButton(track.title, track.artist, '/api/songs/' + track.id + '/audio').onclick({ currentTarget: trigger });
});

function addToPlaylistButton(track) {
  const add = document.createElement('button');
  add.type = 'button';
  add.className = 'playlist-add';
  add.textContent = '+';
  add.title = 'Add to playlist';
  add.setAttribute('aria-label', 'Add ' + track.title + ' to playlist');
  add.onclick = () => window.dispatchEvent(new CustomEvent('add-search-track', { detail: track }));
  return add;
}

function publishedSearchRow(song) {
  const row = songRow(song);
  row.append(addToPlaylistButton({ kind: 'published', id: song.id, title: song.title, artist: song.artist }));
  return row;
}

function songRow(song, editable, feedback, manage = false) {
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
  const source = '/api/songs/' + song.id + '/audio';
  if (song.has_cover) {
    const image = document.createElement('img');
    image.className = 'track-artwork';
    image.src = '/api/songs/' + song.id + '/cover';
    image.alt = '';
    image.loading = 'lazy';
    row.append(image);
  }
  row.append(details, trackPlayButton(song.title, song.artist, source));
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
    download.href = source;
    download.download = song.title + '.mp3';
    if (manage) {
      const menu = document.createElement('details');
      menu.className = 'song-menu';
      const summary = document.createElement('summary');
      summary.textContent = '⋯';
      summary.setAttribute('aria-label', 'Manage ' + song.title);
      const actions = document.createElement('div');
      actions.className = 'song-menu-actions';
      const edit = document.createElement('button');
      edit.type = 'button';
      edit.textContent = 'Edit song';
      const remove = document.createElement('button');
      remove.type = 'button';
      remove.className = 'delete-song';
      remove.textContent = 'Delete song';
      actions.append(edit, action, download, remove);
      menu.append(summary, actions);
      row.append(menu);

      const endpoint = '/api/songs/' + song.id;
      edit.onclick = () => {
        menu.open = false;
        const existing = row.querySelector('.song-edit input');
        if (existing) { existing.focus(); return; }
        const editor = document.createElement('form');
        editor.className = 'song-edit auth-form';
        const titleInput = editSongField(editor, 'Song title', song.title, 120);
        const artistInput = editSongField(editor, 'Artist name', song.artist, 100);
        const coverLabel = document.createElement('label');
        coverLabel.textContent = song.has_cover ? 'Replace cover artwork (optional)' : 'Cover artwork (optional)';
        const coverInput = document.createElement('input');
        coverInput.type = 'file';
        coverInput.accept = 'image/jpeg,image/png,image/webp';
        const coverHint = document.createElement('small');
        coverHint.textContent = 'JPG, PNG or WebP, up to 1 MB';
        coverLabel.append(coverInput, coverHint);
        editor.append(coverLabel);
        const controls = document.createElement('div');
        controls.className = 'controls';
        const save = document.createElement('button');
        save.type = 'submit';
        save.textContent = 'Save changes';
        const cancel = document.createElement('button');
        cancel.type = 'button';
        cancel.textContent = 'Cancel';
        cancel.onclick = () => { editor.remove(); summary.focus(); };
        const message = document.createElement('p');
        message.className = 'auth-feedback';
        message.setAttribute('role', 'status');
        controls.append(save, cancel);
        editor.append(controls, message);
        editor.onsubmit = async event => {
          event.preventDefault();
          save.disabled = cancel.disabled = true;
          try {
            const updated = { title: titleInput.value.trim(), artist: artistInput.value.trim() };
            const cover = coverInput.files[0];
            if (cover) {
              if (!cover.size || cover.size > 1024 * 1024 || !['image/jpeg', 'image/png', 'image/webp'].includes(cover.type)) {
                throw new Error('Choose a JPG, PNG or WebP cover image of 1 MB or less.');
              }
              updated.cover = await new Promise((resolve, reject) => {
                const reader = new FileReader();
                reader.onload = () => resolve(reader.result.split(',')[1]);
                reader.onerror = () => reject(new Error('Could not read the cover image.'));
                reader.readAsDataURL(cover);
              });
            }
            await request(endpoint, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(updated) });
            if (playingMedia.firstElementChild?.getAttribute('src') === source) {
              element('playing-title').textContent = updated.title;
              element('playing-artist').textContent = updated.artist;
            }
            feedback.textContent = 'Song details saved.';
            await refresh(true);
          } catch (error) { message.textContent = error.message; }
          finally { save.disabled = cancel.disabled = false; }
        };
        row.append(editor);
        titleInput.focus();
      };
      remove.onclick = async () => {
        if (!window.confirm('Permanently delete “' + song.title + '”?')) return;
        menu.open = false;
        remove.disabled = true;
        try {
          await request(endpoint, { method: 'DELETE' });
          if (playingMedia.firstElementChild?.getAttribute('src') === source) element('close-player').click();
          feedback.textContent = 'Song deleted.';
          await refresh(true);
        } catch (error) { feedback.textContent = error.message; }
        finally { remove.disabled = false; }
      };
    } else {
      row.append(action, download);
    }
  }
  return row;
}

function editSongField(form, text, value, maxLength) {
  const label = document.createElement('label');
  label.textContent = text;
  const input = document.createElement('input');
  input.value = value;
  input.maxLength = maxLength;
  input.required = true;
  label.append(input);
  form.append(label);
  return input;
}

// A track's audioSrc must point to an authorized direct audio stream.
const officialReleases = [
  {
    artist: 'Demolee', title: 'Stars Falling', type: 'Album',
    tracks: [
      ['Never Ending', '01_-_Never_Ending'],
      ['Breeze Chances', '02_-_Breeze_Chances'],
      ['Corona Borealis', '03_-_Corona_Borealis']
    ].map(([title, file]) => ({
      title,
      audioSrc: `https://dn601305.us.archive.org/0/items/qd-4264_demolee/qd-4264_Demolee_${file}.mp3`,
      source: 'https://qedrecords.wordpress.com/2010/09/13/qd-4264-demolee-stars-falling/',
      license: 'https://creativecommons.org/licenses/by-nc-nd/3.0/',
      licenseLabel: 'CC BY-NC-ND 3.0'
    }))
  },
  {
    artist: 'BTS', title: 'BE', type: 'Album',
    tracks: [{ title: 'Dynamite', video: 'gdZLi9oWNZg' }]
  },
  {
    artist: 'Billie Eilish', title: 'HIT ME HARD AND SOFT', type: 'Album',
    tracks: [{ title: 'BIRDS OF A FEATHER', video: 'V9PVRfjEBTI' }]
  },
  {
    artist: 'The Weeknd', title: 'After Hours', type: 'Album',
    tracks: [{ title: 'Blinding Lights', video: '4NRXx6U8ABQ' }]
  },
  {
    artist: 'ROSÉ & Bruno Mars',
    tracks: [{ title: 'APT.', video: 'ekr2nIex040' }]
  },
  {
    artist: 'Dua Lipa', title: 'Future Nostalgia', type: 'Album',
    tracks: [{ title: 'Levitating', video: 'N000qglmmY0' }]
  },
  {
    artist: 'Coldplay', title: 'A Head Full of Dreams', type: 'Album',
    tracks: [{ title: 'Adventure of a Lifetime', video: 'QtXby3twMmI' }]
  },
  {
    artist: 'David Löhstana', title: 'Le Moins Pire (avant la suite)', type: 'Album',
    tracks: [
      {
        title: 'Les heures', audioSrc: 'https://upload.wikimedia.org/wikipedia/commons/d/dd/01_-_Les_heures.ogg',
        source: 'https://commons.wikimedia.org/wiki/File:01_-_Les_heures.ogg',
        license: 'https://creativecommons.org/licenses/by/3.0/'
      },
      {
        title: 'Planète bleue', audioSrc: 'https://upload.wikimedia.org/wikipedia/commons/4/4c/08_-_Planete_bleue.ogg',
        source: 'https://commons.wikimedia.org/wiki/File:08_-_Planete_bleue.ogg',
        license: 'https://creativecommons.org/licenses/by/3.0/'
      }
    ]
  },
  {
    artist: 'Mitchie M feat. Hatsune Miku',
    tracks: [{
      title: 'FREELY TOMORROW', audioSrc: 'https://upload.wikimedia.org/wikipedia/commons/2/24/Freely_Tomorrow.ogg',
      source: 'https://commons.wikimedia.org/wiki/File:Freely_Tomorrow.ogg',
      license: 'https://creativecommons.org/licenses/by/3.0/'
    }]
  },
  {
    artist: 'Broke For Free',
    tracks: [{
      title: 'Night Owl', audioSrc: 'https://upload.wikimedia.org/wikipedia/commons/6/68/Broke_For_Free_-_01_-_Night_Owl.ogg',
      source: 'https://commons.wikimedia.org/wiki/File:Broke_For_Free_-_01_-_Night_Owl.ogg',
      license: 'https://creativecommons.org/licenses/by/3.0/'
    }]
  },
  {
    artist: 'Josh Woodward', title: 'The Simple Life, Part 1', type: 'Album',
    tracks: [{
      title: 'The Bottom', audioSrc: 'https://upload.wikimedia.org/wikipedia/commons/9/92/Josh_Woodward_-_The_Simple_Life%2C_Part_1_-_09_-_The_Bottom.ogg',
      source: 'https://commons.wikimedia.org/wiki/File:Josh_Woodward_-_The_Simple_Life,_Part_1_-_09_-_The_Bottom.ogg',
      license: 'https://creativecommons.org/licenses/by/3.0/us/'
    }]
  },
  {
    artist: 'Gloc-9', title: 'Matrikula', type: 'Album',
    tracks: [{ title: 'Upuan (feat. Jeazell Grutas)', video: 'yvWVfYwpMD0' }]
  },
  {
    artist: 'Ben&Ben', title: 'Pintig Ng Pasko', type: 'Compilation',
    tracks: [{ title: 'Bibingka', video: 'AIRCTJREWKM' }]
  },
  {
    artist: 'KASSA',
    tracks: [{ title: 'Baha II (feat. Flow G)', video: 'wXeMbqEdJ_I' }]
  },
  {
    artist: 'Eraserheads',
    tracks: [{ title: 'Ang Huling El Bimbo', video: 'lajnSJZpI34' }]
  },
  {
    artist: 'BINI', title: 'Talaarawan', type: 'EP',
    tracks: [
      { title: 'Pantropiko', video: 'L4KvD79RwbM' },
      { title: 'Salamin, Salamin', video: 'rFRB5MT44RI' },
      { title: 'Karera', video: 'QNV2DmBxChQ' },
      { title: 'Diyan Ka Lang', video: 'hu8ZEimI6NY' },
      { title: 'Na Na Nandito Lang', video: 'YSaNuFTlDok' },
      { title: 'Ang Huling Cha Cha', video: 'jarkeMgFV5M' }
    ]
  },
  {
    artist: 'Cup of Joe', title: 'Silakbo', type: 'Album',
    tracks: [
      { title: 'Multo', video: '2cL2LkST4a4' },
      { title: 'Pahina', video: 'o4CWUhaXR2k' }
    ]
  },
  {
    artist: 'Cup of Joe',
    tracks: [{ title: 'Misteryoso', video: 'GpQ63UI7mQc' }]
  }
];

function catalogRow(title, subtitle, action, select) {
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
  details.append(name, description);
  row.append(details);
  if (select) {
    const button = document.createElement('button');
    button.type = 'button';
    button.textContent = action;
    button.setAttribute('aria-label', action + ' · ' + title);
    button.onclick = () => select(row);
    row.append(button);
  }
  return row;
}

function officialRows(releases, matchesTrack = () => true) {
  return releases.flatMap(release => release.tracks.filter(track => matchesTrack(track, release)).map(track => {
    const row = catalogRow(track.title, [release.artist, release.title].filter(Boolean).join(' · '));
    if (track.audioSrc || track.video) row.append(trackPlayButton(track.title, release.artist, track.audioSrc, track.video));
    if (track.license) {
      const credit = document.createElement('small');
      credit.className = 'recording-credit';
      const source = document.createElement('a');
      source.href = track.source;
      source.textContent = 'Recording source';
      const license = document.createElement('a');
      license.href = track.license;
      license.textContent = track.licenseLabel ?? 'CC BY 3.0';
      credit.append(source, ' · ', license, ' · Audio unchanged');
      row.querySelector('.song-details').append(credit);
    }
    if (!track.video) {
      if (track.audioSrc) row.append(addToPlaylistButton({ kind: 'licensed', id: track.audioSrc, title: track.title, artist: release.artist }));
      return row;
    }
    row.append(addToPlaylistButton({ kind: 'catalog', id: track.video, title: track.title, artist: release.artist }));
    const artwork = document.createElement('img');
    artwork.className = 'track-artwork';
    artwork.src = 'https://i.ytimg.com/vi/' + track.video + '/default.jpg';
    artwork.alt = '';
    artwork.loading = 'lazy';
    row.prepend(artwork);
    return row;
  }));
}

let publishedSongs = [];
const searchForm = element('music-search');
const typeBar = element('music-types');
if (searchForm && typeBar) {
  const queryField = element('music-query');
  const feedback = element('music-status');
  const results = element('music-results');
  const moreResults = element('more-music-results');
  let nextPage;
  const recentPanel = element('recent-searches');
  const recentList = element('recent-queries');
  const historyKey = '2005-music-recent-searches';
  let recent = [];
  try {
    const saved = JSON.parse(localStorage.getItem(historyKey) || '[]');
    if (Array.isArray(saved)) recent = saved.filter(value => typeof value === 'string' && value.length <= 120).slice(0, 6);
  } catch {}
  let query = '';
  let resultType = 'songs';
  let lookup;
  let additionalReleases = [];
  let lookupPending = false;
  let lookupFailed = false;
  let viewingDetails = false;

  const homeExplore = element('home-explore');
  if (homeExplore) {
    const detail = element('home-explore-detail');
    const heading = element('home-explore-detail-title');
    const list = element('home-explore-results');
    const filterInput = element('home-explore-query');
    const filters = homeExplore.querySelectorAll('[data-explore-filter]');
    let category = 'all';
    let opener;
    function showDetail(title, rows) {
      heading.textContent = title;
      list.replaceChildren(...rows);
      detail.hidden = false;
      heading.focus();
    }
    element('home-explore-close').onclick = () => {
      detail.hidden = true;
      opener?.focus();
    };
    function homeAlbumRow(album, back) {
      return catalogRow(album.title, album.artist, 'View release', () =>
        showDetail(album.title, [catalogRow(album.artist, 'Selected tracks', 'Back', back), ...officialRows([album])]));
    }
    function renderHomeExplore() {
      const catalogSongs = officialReleases.flatMap(release =>
        release.tracks.map(track => ({ ...track, release })));
      const albums = officialReleases.filter(release => release.type);
      const artists = [...new Set([...publishedSongs.map(song => song.artist), ...officialReleases.map(release => release.artist)])];
      function showArtistOnHome(artist, back) {
        const releases = officialReleases.filter(release => release.artist === artist);
        showDetail(artist, [
          catalogRow(artist, '', 'Back', back),
          ...publishedSongs.filter(song => song.artist === artist).map(publishedSearchRow),
          ...releases.filter(release => release.type).map(album => homeAlbumRow(album, () => showArtistOnHome(artist, back))),
          ...officialRows(releases)
        ]);
      }
      const browse = {
        songs: () => showDetail('Songs', [...publishedSongs.map(publishedSearchRow), ...officialRows(officialReleases)]),
        artists: () => showDetail('Artists', artists.map(artist => catalogRow(artist, '', 'View artist', () => showArtistOnHome(artist, browse.artists)))),
        albums: () => showDetail('Albums', albums.map(album => homeAlbumRow(album, browse.albums)))
      };
      const cards = {
        songs: [
          ...publishedSongs.map(song => [song.title, song.artist, null,
            () => showDetail(song.title, [publishedSearchRow(song)]), '/api/songs/' + song.id + '/audio',
            song.has_cover ? '/api/songs/' + song.id + '/cover' : null]),
          ...catalogSongs.map(track => [track.title, track.release.artist, track.video,
            () => showDetail(track.title, officialRows([track.release], candidate => candidate.title === track.title)), track.audioSrc])
        ],
        artists: artists.map(artist => [artist, '', officialReleases.find(release => release.artist === artist)?.tracks[0]?.video,
          () => showArtistOnHome(artist, browse.artists)]),
        albums: albums.map(album => [album.title, album.artist, album.tracks[0]?.video,
          () => showDetail(album.title, officialRows([album]))])
      };
      const words = normalize(filterInput.value).split(' ').filter(Boolean);
      let hasResults = false;
      for (const [type, entries] of Object.entries(cards)) {
        const shelf = element('home-explore-' + type);
        const matches = entries.filter(([name, credit]) => words.every(word => normalize([name, credit].join(' ')).includes(word)));
        const visible = (category === 'all' || category === type) && matches.length > 0;
        shelf.parentElement.hidden = !visible;
        hasResults ||= visible;
        const shown = words.length || category !== 'all' ? matches : matches.slice(0, type === 'songs' ? 16 : 4);
        shelf.replaceChildren(...shown.map(([name, credit, video, open, audioSrc, coverSrc]) => {
          const row = document.createElement('li');
          const card = document.createElement('button');
          card.type = 'button';
          card.className = 'explore-card';
          const art = document.createElement('span');
          art.className = 'explore-art';
          art.setAttribute('aria-hidden', 'true');
          const fallback = document.createElement('span');
          fallback.textContent = type === 'artists'
            ? name.split(/\s+/).slice(0, 2).map(word => Array.from(word)[0]).join('').toUpperCase()
            : '♪';
          art.append(fallback);
          if (coverSrc || video) {
            const image = document.createElement('img');
            image.src = coverSrc || 'https://i.ytimg.com/vi/' + video + '/mqdefault.jpg';
            image.alt = '';
            image.loading = 'lazy';
            image.addEventListener('error', () => image.remove());
            art.append(image);
          }
          const label = document.createElement('span');
          label.textContent = name;
          if (credit) {
            const subtitle = document.createElement('small');
            subtitle.textContent = credit;
            label.append(subtitle);
          }
          card.append(art, label);
          card.onclick = () => { opener = card; open(); };
          row.append(card);
          if (type === 'songs' && (audioSrc || video)) row.append(trackPlayButton(name, credit, audioSrc, video));
          return row;
        }));
      }
      element('home-explore-empty').hidden = hasResults;
      for (const button of homeExplore.querySelectorAll('button[data-browse]')) {
        button.hidden = Boolean(words.length || category !== 'all');
        button.onclick = () => { opener = button; browse[button.dataset.browse](); };
      }
    }
    renderHomeExplore();
    filterInput.addEventListener('input', () => { detail.hidden = true; renderHomeExplore(); });
    for (const button of filters) {
      button.onclick = () => {
        category = button.dataset.exploreFilter;
        for (const item of filters) item.setAttribute('aria-pressed', String(item === button));
        detail.hidden = true;
        renderHomeExplore();
      };
    }
    window.addEventListener('published-songs-updated', renderHomeExplore);
    if ('IntersectionObserver' in window) {
      const observer = new IntersectionObserver(entries => {
        if (!entries.some(entry => entry.isIntersecting)) return;
        homeExplore.classList.add('explore-revealed');
        observer.disconnect();
      }, { threshold: .1 });
      observer.observe(homeExplore);
    }
  }

  function normalize(text) {
    return text.toLowerCase().normalize('NFKD').replace(/\p{M}/gu, '').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
  }

  function matches(...fields) {
    const words = normalize(query).split(' ');
    const text = normalize(fields.filter(Boolean).join(' '));
    return words.every(word => text.includes(word));
  }

  function showRelease(release, goBack) {
    viewingDetails = true;
    results.replaceChildren(
      catalogRow(release.title, release.artist + ' · Selected tracks', 'Back', goBack),
      ...officialRows([release])
    );
    feedback.textContent = '';
  }

  function albumRows(releases, goBack) {
    return releases.filter(release => release.type).map(release =>
      catalogRow(release.title, release.artist + ' · ' + release.type, 'View release', () => showRelease(release, goBack)));
  }

  function showArtist(artist) {
    viewingDetails = true;
    const releases = [...officialReleases, ...additionalReleases].filter(release => release.artist === artist);
    results.replaceChildren(
      catalogRow(artist, 'Releases', 'Back', renderSearch),
      ...publishedSongs.filter(song => song.artist === artist).map(publishedSearchRow),
      ...albumRows(releases, () => showArtist(artist)),
      ...officialRows(releases)
    );
    feedback.textContent = '';
  }

  function renderSearch() {
    viewingDetails = false;
    for (const button of typeBar.children) {
      button.setAttribute('aria-pressed', String(button.dataset.type === resultType));
    }
    let rows;
    if (resultType === 'artists') {
      const artists = [...new Set([...publishedSongs, ...officialReleases, ...additionalReleases]
        .filter(release => matches(release.artist)).map(release => release.artist))];
      rows = artists.map(artist => catalogRow(artist, 'Artist', 'View artist', () => showArtist(artist)));
    } else if (resultType === 'albums') {
      rows = albumRows(officialReleases.filter(release => matches(release.title, release.artist)), renderSearch);
    } else {
      rows = [
        ...publishedSongs.filter(song => matches(song.title, song.artist)).map(publishedSearchRow),
        ...officialRows(officialReleases, (track, release) => matches(track.title, release.artist, release.title)),
        ...officialRows(additionalReleases)
      ];
    }
    results.replaceChildren(...rows);
    moreResults.hidden = resultType !== 'songs' || !nextPage;
    moreResults.disabled = lookupPending;
    feedback.textContent = lookupPending && resultType !== 'albums' ? 'Looking for more official releases…'
      : lookupFailed && resultType !== 'albums' ? 'Additional official releases are temporarily unavailable.'
      : rows.length ? '' : 'No ' + resultType + ' found in the catalog.';
  }

  function renderRecent() {
    if (!recentPanel || !recentList) return;
    recentPanel.hidden = !recent.length;
    recentList.replaceChildren(...recent.map(value => {
      const button = document.createElement('button');
      button.type = 'button';
      button.textContent = value;
      button.onclick = () => {
        queryField.value = value;
        search(value);
      };
      return button;
    }));
    if (!recent.length) return;
    const clear = document.createElement('button');
    clear.type = 'button';
    clear.textContent = 'Clear';
    clear.setAttribute('aria-label', 'Clear recent searches');
    clear.onclick = () => {
      recent = [];
      try { localStorage.removeItem(historyKey); } catch {}
      renderRecent();
      queryField.focus();
    };
    recentList.append(clear);
  }

  async function search(value) {
    lookup?.abort();
    query = value;
    nextPage = undefined;
    additionalReleases = [];
    lookupFailed = false;
    lookupPending = query.length >= 2;
    if (query) {
      recent = [query, ...recent.filter(value => value.toLowerCase() !== query.toLowerCase())].slice(0, 6);
      try { localStorage.setItem(historyKey, JSON.stringify(recent)); } catch {}
      renderRecent();
    }
    renderSearch();
    if (!lookupPending) return;
    await loadCatalogPage();
  }

  async function loadCatalogPage(page) {
    const controller = new AbortController();
    lookup = controller;
    lookupPending = true;
    lookupFailed = false;
    renderSearch();
    try {
      const params = new URLSearchParams({ q: query });
      if (page) params.set('page', page);
      const { tracks, nextPageToken } = await request('/api/catalog/search?' + params, {
        signal: AbortSignal.any([controller.signal, AbortSignal.timeout(10000)])
      });
      if (controller.signal.aborted) return;
      const known = new Set(officialReleases.flatMap(release => release.tracks.map(track => track.video)));
      for (const release of additionalReleases) known.add(release.tracks[0].video);
      for (const track of tracks) {
        if (!/^[\w-]{11}$/.test(track.video) || known.has(track.video)) continue;
        known.add(track.video);
        additionalReleases.push({ artist: track.artist, tracks: [track] });
      }
      nextPage = nextPageToken === page ? undefined : nextPageToken;
    } catch {
      if (controller.signal.aborted) return;
      lookupFailed = true;
    }
    lookupPending = false;
    if (!viewingDetails) renderSearch();
  }

  moreResults.onclick = () => {
    if (nextPage && !lookupPending) loadCatalogPage(nextPage);
  };

  for (const button of typeBar.children) {
    button.onclick = () => {
      resultType = button.dataset.type;
      renderSearch();
    };
  }
  searchForm.onsubmit = event => {
    event.preventDefault();
    search(queryField.value.trim());
  };
  window.addEventListener('published-songs-updated', () => {
    if (!viewingDetails) renderSearch();
  });
  renderRecent();
  renderSearch();
}

async function refresh(signedIn) {
  const [publicSongs, privateSongs] = await Promise.all([
    request('/api/songs'), signedIn ? request('/api/my-songs') : []
  ]);
  publishedSongs = publicSongs;
  window.dispatchEvent(new Event('published-songs-updated'));
  for (const [target, songs, editable, empty] of [
    ['public-songs', publicSongs, false, 'No published songs yet.'],
    ['home-songs', publicSongs.slice(0, 6), false, 'No community releases yet.'],
    ['my-songs', privateSongs, true, 'No releases yet.'],
    ['profile-released', privateSongs.filter(song => song.published), true, 'You haven’t released any songs yet.'],
    ['profile-drafts', privateSongs.filter(song => !song.published), true, 'No private drafts yet.']
  ]) {
    const list = element(target);
    const feedback = target.startsWith('profile-') ? element('profile-release-status') : status;
    list.replaceChildren(...songs.map(song => songRow(song, editable, feedback, target.startsWith('profile-'))));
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
  const cover = fields.get('cover');
  if (!audio.name.toLowerCase().endsWith('.mp3') || !audio.size || audio.size > 10 * 1024 * 1024) {
    status.textContent = 'Choose an MP3 of 10 MB or less.';
    return;
  }
  if (cover.size && (cover.size > 1024 * 1024 || !['image/jpeg', 'image/png', 'image/webp'].includes(cover.type))) {
    status.textContent = 'Choose a JPG, PNG or WebP cover image of 1 MB or less.';
    return;
  }
  const button = event.submitter;
  button.disabled = true;
  status.textContent = 'Uploading private draft…';
  const query = new URLSearchParams({ title: fields.get('title'), artist: fields.get('artist') });
  try {
    if (cover.size) query.set('coverBytes', cover.size);
    await request('/api/songs?' + query, {
      method: 'POST', headers: { 'Content-Type': cover.size ? 'application/octet-stream' : 'audio/mpeg' },
      body: cover.size ? new Blob([cover, audio]) : audio
    });
    form.reset();
    status.textContent = 'Private draft saved.';
    await refresh(true);
  } catch (error) { status.textContent = error.message; }
  finally { button.disabled = false; }
};

function showAvatar(avatar, name, photo) {
  if (!avatar) return;
  if (photo) {
    const image = document.createElement('img');
    image.src = photo;
    image.alt = '';
    avatar.replaceChildren(image);
  } else {
    avatar.textContent = name.split(/\s+/).slice(0, 2).map(word => [...word][0]).join('').toUpperCase();
  }
  avatar.hidden = false;
}

async function prepareProfilePhoto(file) {
  if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type) || file.size > 10 * 1024 * 1024) {
    throw Error('Choose a JPG, PNG or WebP photo up to 10 MB.');
  }
  return createImageBitmap(file);
}

function cropProfilePhoto(bitmap, zoom, x, y) {
  const side = Math.min(bitmap.width, bitmap.height);
  const size = side / zoom;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = Math.min(320, side);
  const ctx = canvas.getContext('2d', { alpha: false });
  ctx.fillStyle = '#151412';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(bitmap, (bitmap.width - size) * x, (bitmap.height - size) * y, size, size, 0, 0, canvas.width, canvas.height);
  return canvas.toDataURL('image/jpeg', .82);
}

function showProfile(user) {
  element('profile-title').textContent = 'Welcome, ' + (user.name || 'music lover') + '!';
  const bio = element('profile-bio');
  if (bio) {
    bio.textContent = user.bio ?? '';
    bio.hidden = !user.bio;
  }
  status.textContent = 'Signed in as ' + user.name;
  showAvatar(element('profile-avatar'), user.name || 'Music Lover', user.photo);
}

function connectProfileSettings(user) {
  const link = element('profile-settings-link');
  if (!link) return;
  const settings = element('profile-settings');
  const profileForm = element('edit-profile');
  const passwordForm = element('change-password');
  const profileStatus = element('edit-profile-status');
  const passwordStatus = element('change-password-status');
  const { displayName, bio, photo } = profileForm.elements;
  const { currentPassword, newPassword, confirmPassword } = passwordForm.elements;
  const previewName = element('profile-preview-name');
  const previewBio = element('profile-preview-bio');
  const previewAvatar = element('profile-preview-avatar');
  const photoTrigger = element('profile-photo-trigger');
  const cropControls = element('profile-photo-crop');
  const zoom = element('photo-zoom');
  const offsetX = element('photo-x');
  const offsetY = element('photo-y');
  if (photoTrigger && photo) photoTrigger.onclick = () => photo.click();
  let savedPhoto = user.photo;
  let draftPhoto = null;
  let pendingPhoto;
  let cropSource;
  function clearCrop() {
    cropSource?.close();
    cropSource = null;
    draftPhoto = null;
    cropControls.hidden = true;
  }
  function updateCrop() {
    if (!cropSource) return;
    const scale = zoom.valueAsNumber;
    offsetX.disabled = scale === 1 && cropSource.width <= cropSource.height;
    offsetY.disabled = scale === 1 && cropSource.height <= cropSource.width;
    draftPhoto = cropProfilePhoto(cropSource, scale, offsetX.valueAsNumber / 100, offsetY.valueAsNumber / 100);
    renderPreview();
  }
  function resetCrop() {
    zoom.value = '1';
    offsetX.value = offsetY.value = '50';
    updateCrop();
  }
  for (const slider of [zoom, offsetX, offsetY]) slider.addEventListener('input', updateCrop);
  element('reset-photo-crop').onclick = resetCrop;
  function renderPreview() {
    const name = displayName.value.trim() || 'Display name';
    const about = bio.value.trim();
    previewName.textContent = name;
    previewBio.textContent = about;
    previewBio.hidden = !about;
    showAvatar(previewAvatar, name, draftPhoto || savedPhoto);
  }
  displayName.value = user.name ?? '';
  bio.value = user.bio ?? '';
  if (previewName && previewBio && previewAvatar) {
    profileForm.addEventListener('input', renderPreview);
    renderPreview();
  }
  photo?.addEventListener('change', () => {
    clearCrop();
    renderPreview();
    profileStatus.textContent = '';
    const file = photo.files[0];
    const selection = file ? prepareProfilePhoto(file) : Promise.resolve(null);
    pendingPhoto = selection.then(prepared => {
      if (photo.files[0] !== file) { prepared?.close(); return; }
      if (!prepared) return;
      cropSource = prepared;
      resetCrop();
      cropControls.hidden = false;
    }).catch(() => {
      if (photo.files[0] !== file) return;
      clearCrop();
      photo.value = '';
      profileStatus.textContent = 'Choose a readable JPG, PNG or WebP photo up to 10 MB.';
      renderPreview();
    });
  });
  const personalTab = element('settings-personal-tab');
  const passwordTab = element('settings-password-tab');
  if (personalTab && passwordTab) {
    const select = isPersonal => {
      personalTab.setAttribute('aria-pressed', String(isPersonal));
      passwordTab.setAttribute('aria-pressed', String(!isPersonal));
      element('settings-personal').hidden = !isPersonal;
      element('settings-password').hidden = isPersonal;
    };
    personalTab.onclick = () => select(true);
    passwordTab.onclick = () => select(false);
  }
  link.hidden = false;
  settings.hidden = false;
  passwordForm.hidden = !user.canChangePassword;
  element('google-password-settings').hidden = user.canChangePassword !== false;

  function submitSettings(path, method, body) {
    return request(path, { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  }

  profileForm.onsubmit = async event => {
    event.preventDefault();
    event.submitter.disabled = true;
    if (photo) photo.disabled = true;
    if (photoTrigger) photoTrigger.disabled = true;
    cropControls.disabled = true;
    profileStatus.textContent = 'Saving…';
    try {
      await pendingPhoto;
      const { user: updated } = await submitSettings('/api/account/profile', 'PATCH', {
        name: displayName.value, bio: bio.value, photo: draftPhoto?.split(',')[1]
      });
      showProfile(updated);
      displayName.value = updated.name;
      bio.value = updated.bio;
      savedPhoto = updated.photo;
      clearCrop();
      if (photo) photo.value = '';
      if (previewName) renderPreview();
      profileStatus.textContent = 'Profile saved.';
    } catch (error) { profileStatus.textContent = error.message; }
    finally {
      event.submitter.disabled = false;
      if (photo) photo.disabled = false;
      if (photoTrigger) photoTrigger.disabled = false;
      cropControls.disabled = false;
    }
  };

  for (const field of [currentPassword, newPassword, confirmPassword]) {
    field.addEventListener('invalid', () => field.setAttribute('aria-invalid', 'true'));
    field.addEventListener('input', () => field.removeAttribute('aria-invalid'));
  }
  passwordForm.onsubmit = async event => {
    event.preventDefault();
    if (newPassword.value !== confirmPassword.value) {
      confirmPassword.setAttribute('aria-invalid', 'true');
      passwordStatus.textContent = 'The new passwords don’t match.';
      confirmPassword.focus();
      return;
    }
    event.submitter.disabled = true;
    passwordStatus.textContent = 'Updating password…';
    try {
      await submitSettings('/api/account/password', 'POST', { currentPassword: currentPassword.value, newPassword: newPassword.value });
      passwordForm.reset();
      passwordStatus.textContent = 'Password changed. Other sessions have been signed out.';
    } catch (error) {
      passwordStatus.textContent = error.message;
      if (error.field === 'currentPassword') currentPassword.setAttribute('aria-invalid', 'true');
    } finally { event.submitter.disabled = false; }
  };
}

try {
  const { enabled, user } = await request('/api/account');
  const settingsStatus = element('settings-account-status');
  if (settingsStatus) {
    settingsStatus.hidden = Boolean(user);
    settingsStatus.textContent = 'Sign in to manage your settings.';
    element('settings-sign-in').hidden = Boolean(user);
  }
  element('profile-message').textContent = user ? 'This is your space to manage your music.' : 'Sign in to view your profile.';
  element('profile-actions').hidden = !user;
  element('profile-releases').hidden = !user;
  element('profile-sign-in').hidden = Boolean(user);
  if (user) {
    showProfile(user);
    connectProfileSettings(user);
    const profileLink = document.querySelector('.nav-links a[href="#publish"]');
    profileLink.href = '#profile';
    profileLink.textContent = 'Profile';
    if (['#profile', '#settings'].includes(location.hash)) profileLink.setAttribute('aria-current', 'page');
    else profileLink.removeAttribute('aria-current');
  }
  status.textContent = enabled ? (user ? 'Signed in as ' + user.name : 'Sign in with Google to upload your music.') : 'Song uploads are awaiting account setup.';
  if (enabled && new URLSearchParams(location.search).has('signin')) accountStatus.textContent = 'Google sign-in did not complete. Please try again.';
  if (enabled) {
    const header = document.querySelector('.site-nav .sign-in-placeholder');
    header.disabled = false;
    header.removeAttribute('title');
    header.textContent = user ? 'Sign out' : 'Sign in';
    header.onclick = async () => {
      if (!user) { location.hash = 'sign-in'; return; }
      try { await request('/api/sign-out', { method: 'POST' }); location.reload(); }
      catch { header.textContent = 'Retry sign out'; }
    };
    const libraryCTA = element('library-cta');
    if (libraryCTA && !user) {
      libraryCTA.hidden = false;
      const load = () => import('/library-ui/library-cta.js')
        .then(({ mountLibraryCTA }) => mountLibraryCTA(libraryCTA))
        .catch(() => {});
      if ('IntersectionObserver' in window) {
        const observer = new IntersectionObserver(entries => {
          if (!entries.some(entry => entry.isIntersecting)) return;
          observer.disconnect();
          load();
        });
        observer.observe(libraryCTA);
      } else load();
    }
    if (user) form.hidden = element('my-releases').hidden = false;
    await refresh(Boolean(user));
  } else {
    element('home-songs').firstElementChild.textContent = 'Community releases are unavailable right now.';
  }
} catch {
  const settingsStatus = element('settings-account-status');
  if (settingsStatus && !settingsStatus.hidden) settingsStatus.textContent = 'Could not load your account. Try refreshing.';
  if (element('home-songs').textContent.includes('Loading releases')) {
    element('home-songs').firstElementChild.textContent = 'Could not load community releases. Try refreshing.';
  }
  status.textContent = 'Account or release services are unavailable. Try refreshing.';
  if (element('profile-message').textContent === 'Checking your account…') {
    element('profile-message').textContent = 'Could not load your profile. Try refreshing.';
    element('profile-sign-in').hidden = false;
  }
}

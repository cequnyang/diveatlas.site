(() => {
  const status = document.getElementById('authMenuStatus');
  const signInLink = document.getElementById('googleSignInLink');
  const signOutButton = document.getElementById('authSignOutButton');
  const toast = document.getElementById('toast');
  if (!status || !signInLink || !signOutButton) return;
  let noticeTimer = null;

  function showNotice(message) {
    if (!toast) return;
    toast.textContent = message;
    toast.classList.add('show');
    clearTimeout(noticeTimer);
    noticeTimer = setTimeout(() => toast.classList.remove('show'), 2800);
  }

  const currentUrl = new URL(window.location.href);
  const loginSucceeded = currentUrl.searchParams.get('auth_notice') === 'signed-in';
  if (currentUrl.searchParams.has('auth_notice')) {
    currentUrl.searchParams.delete('auth_notice');
    history.replaceState(history.state, '', `${currentUrl.pathname}${currentUrl.search}${currentUrl.hash}`);
  }

  // "My contributions" sits with the account so a signed-in diver can follow their reviews.
  const contributionsLabels = {
    en:'My contributions', zh:'我的贡献', 'zh-TW':'我的貢獻', ja:'自分の投稿', ko:'내 기여',
    fr:'Mes contributions', de:'Meine Beiträge', nl:'Mijn bijdragen', it:'I miei contributi',
    ru:'Мой вклад', pt:'Minhas contribuições', es:'Mis contribuciones', sv:'Mina bidrag',
    no:'Mine bidrag', id:'Kontribusi saya'
  };
  const contributionsLabel = () => {
    const lang = document.documentElement.lang || 'en';
    return contributionsLabels[lang] || contributionsLabels[lang.split('-')[0]] || contributionsLabels.en;
  };
  window.DiveAtlasContributionsLabel = contributionsLabel;
  let contributionsLink = document.getElementById('authContributionsLink');
  if (!contributionsLink) {
    contributionsLink = document.createElement('a');
    contributionsLink.className = 'top-menu-dropdown-item';
    contributionsLink.id = 'authContributionsLink';
    contributionsLink.href = '/contributions/';
    contributionsLink.hidden = true;
    signOutButton.before(contributionsLink);
  }
  contributionsLink.textContent = contributionsLabel();

  // Pages that send people to sign in can ask to be reopened afterwards; sign-in itself returns home.
  const RETURN_KEY = 'diveatlas-return-after-sign-in';
  function returnAfterSignIn() {
    let saved = null;
    try {
      saved = JSON.parse(sessionStorage.getItem(RETURN_KEY) || 'null');
      sessionStorage.removeItem(RETURN_KEY);
    } catch (_) {}
    const path = typeof saved?.path === 'string' ? saved.path : '';
    if (!path.startsWith('/') || path.startsWith('//') || !(Date.now() - saved.at < 30 * 60 * 1000)) return false;
    if (path === location.pathname) return false;
    location.replace(path);
    return true;
  }

  function showSignedOut() {
    delete status.dataset.authState;
    window.DiveAtlasCurrentUser = null;
    window.dispatchEvent(new CustomEvent('diveatlas:auth-change', { detail: { user: null } }));
    status.textContent = 'Not signed in';
    signInLink.href = '/api/auth/google';
    signInLink.hidden = false;
    signOutButton.hidden = true;
    contributionsLink.hidden = true;
  }

  function showSignedIn(user) {
    delete status.dataset.authState;
    const name = typeof user.name === 'string' ? user.name.trim() : '';
    const email = typeof user.email === 'string' ? user.email.trim() : '';
    // The account id lets saved trips tell which account they were synced with.
    const id = typeof user.id === 'string' ? user.id : '';
    window.DiveAtlasCurrentUser = { id, name, email };
    const contactName = document.getElementById('contactName');
    const contactEmail = document.getElementById('contactEmail');
    if (contactName && !contactName.value.trim()) contactName.value = name;
    if (contactEmail && !contactEmail.value.trim()) contactEmail.value = email;
    window.dispatchEvent(new CustomEvent('diveatlas:auth-change', {
      detail: { user: window.DiveAtlasCurrentUser }
    }));
    status.replaceChildren();

    const nameLine = document.createElement('div');
    nameLine.className = 'auth-menu-identity-name';
    nameLine.textContent = name || email || 'Signed in';
    status.append(nameLine);

    if (email && email !== name) {
      const emailLine = document.createElement('div');
      emailLine.className = 'auth-menu-identity-email';
      emailLine.textContent = email;
      status.append(emailLine);
    }
    signInLink.hidden = true;
    signOutButton.hidden = false;
    contributionsLink.hidden = false;
  }

  async function refreshSession() {
    try {
      const response = await fetch('/api/auth/me', {
        credentials: 'same-origin',
        cache: 'no-store',
        headers: { Accept: 'application/json' }
      });
      if (!response.ok) throw new Error('Session lookup failed');
      const payload = await response.json();
      if (payload?.user && typeof payload.user === 'object') {
        if (loginSucceeded && returnAfterSignIn()) return;
        showSignedIn(payload.user);
        if (loginSucceeded) showNotice('Signed in with Google successfully.');
      } else {
        showSignedOut();
      }
    } catch {
      status.dataset.authState = 'unavailable';
      status.textContent = window.DiveAtlasTranslate
        ? window.DiveAtlasTranslate('accountUnavailable')
        : 'Account sign-in is unavailable';
      signInLink.removeAttribute('href');
      signInLink.hidden = true;
      signOutButton.hidden = true;
      contributionsLink.hidden = true;
    }
  }

  window.addEventListener('diveatlas:language-change', () => {
    contributionsLink.textContent = contributionsLabel();
    if (status.dataset.authState === 'unavailable' && window.DiveAtlasTranslate) {
      status.textContent = window.DiveAtlasTranslate('accountUnavailable');
    }
  });

  signOutButton.addEventListener('click', async () => {
    signOutButton.disabled = true;
    status.textContent = 'Signing out…';
    try {
      const response = await fetch('/api/auth/logout', {
        method: 'POST',
        credentials: 'same-origin',
        cache: 'no-store',
        headers: { Accept: 'application/json' }
      });
      if (!response.ok) throw new Error('Sign-out failed');
      showSignedOut();
      showNotice('You have signed out.');
    } catch {
      status.textContent = 'Could not sign out. Please try again.';
    } finally {
      signOutButton.disabled = false;
    }
  });

  refreshSession();
})();

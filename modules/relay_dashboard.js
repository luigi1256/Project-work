// modules/relay_dashboard.js (adatta i path in base alla cartella della dashboard)
import {
  relayUrls,
  fetchKind10002,
  parseRelayList,
  setRelayUrls
} from './shared.js';
import { NostrSignerManager } from '../nostr-signer_manager.js';
import { setActiveRelays } from '../theme/config_status.js';

const executeCheck = async (relays = null) => {
  if (!checkBtn || typeof checkFunctions !== 'function') return;
  checkBtn.disabled = true;
  try {
    const list = relays && relays.length > 0 ? relays : getDashboardRelaySource().relays;
    setActiveRelays(list);
    await checkFunctions(list);
  } finally {
    checkBtn.disabled = false;
  }
};

const DEFAULT_BOOTSTRAP_RELAY = 'wss://indexer.coracle.social/';
const DEFAULT_FALLBACK_RELAYS = [
  'wss://relay.damus.io',
  'wss://nostr.mom',
  'wss://nos.lol',
  'wss://relay.snort.social'
];

const signerManager = new NostrSignerManager();

export function getCurrentUserPubkey() {
  return (
    signerManager.userPubkey ||
    localStorage.getItem('nostr_user_pubkey') ||
    localStorage.getItem('nostr_pubkey') ||
    localStorage.getItem('userPubkey') ||
    localStorage.getItem('user_pubkey') ||
    sessionStorage.getItem('nostr_pubkey') ||
    sessionStorage.getItem('nostr_user_pubkey') ||
    null
  );
}

function normalizeRelayUrl(url) {
  if (!url || typeof url !== 'string') return null;
  const trimmed = url.trim().replace(/\/+$/, '');
  if (!trimmed) return null;
  if (/^wss?:\/\//i.test(trimmed)) return trimmed;
  return `wss://${trimmed}`;
}

function extractRelayList(rawRelays) {
  if (!Array.isArray(rawRelays)) return [];
  const normalized = rawRelays
    .map((entry) => (typeof entry === 'string' ? entry : entry?.url))
    .map(normalizeRelayUrl)
    .filter(Boolean);
  return [...new Set(normalized)];
}

export function getDashboardRelaySource() {
  const pubkey = getCurrentUserPubkey();
  const sharedRelays = extractRelayList(relayUrls);

  if (pubkey && sharedRelays.length > 0) {
    return { pubkey, relays: sharedRelays, source: 'nip65' };
  }
  if (sharedRelays.length > 0) {
    return { pubkey, relays: sharedRelays, source: 'shared' };
  }
  return { pubkey, relays: DEFAULT_FALLBACK_RELAYS, source: 'fallback' };
}

export function buildDashboardRows(relays, source) {
  const category =
    source === 'nip65'
      ? 'Author Relay (NIP-65)'
      : source === 'shared'
        ? 'Shared Relay'
        : 'Public Relay';

  return relays.map((url) => ({
    name: url.replace(/^wss?:\/\//i, ''),
    url,
    category,
    status: '-',
    time: '-',
    message: 'Pending verification'
  }));
}

export function renderAuthStatus(elementId = 'dashboard-user-status') {
  const el = document.getElementById(elementId);
  if (!el) return null;

  const pubkey = getCurrentUserPubkey();
  if (pubkey) {
    const shortKey = `${pubkey.slice(0, 8)}...${pubkey.slice(-4)}`;
    el.textContent = `🟢 ${shortKey}`;
    el.title = pubkey;
  } else {
    el.textContent = '🔐 Not Connected';
    el.removeAttribute('title');
  }
  return pubkey;
}

export async function importAuthorNip65Relays({
  bootstrapRelay = DEFAULT_BOOTSTRAP_RELAY,
  buttonId = 'fetch-nip65-btn'
} = {}) {
  const pubkey = getCurrentUserPubkey();
  if (!pubkey) {
    alert('Connect before importing NIP-65 user!');
    return null;
  }

  const btn = buttonId ? document.getElementById(buttonId) : null;
  const originalText = btn ? btn.innerText : '';

  if (btn) {
    btn.disabled = true;
    btn.innerText = '⏳ Loading...';
  }

  try {
    const event10002 = await fetchKind10002(pubkey, bootstrapRelay);
    if (!event10002) {
      alert('No Kind 10002 events found for this pubkey on the bootstrap relay.');
      return null;
    }

    const parsed = extractRelayList(parseRelayList(event10002));
    if (parsed.length === 0) {
      alert('Kind 10002 found, but no valid relay URLs were parsed.');
      return null;
    }

    setRelayUrls(parsed);
    window.dispatchEvent(new CustomEvent('nostr:relays-updated', { detail: parsed }));

    if (btn) {
      btn.innerText = `✅ ${parsed.length} Imported relays!`;
      setTimeout(() => {
        btn.innerText = originalText || '🔄 NIP-65';
      }, 4000);
    }

    return parsed;
  } catch (err) {
    console.error('Error importing NIP-65 relays:', err);
    alert('Error connecting to bootstrap relay.');
    return null;
  } finally {
    if (btn) {
      btn.disabled = false;
      if (btn.innerText === '⏳ Loading...') {
        btn.innerText = originalText || '🔄 NIP-65';
      }
    }
  }
}

export function initRelayDashboard({
  renderTable,
  checkFunctions,
  autoCheckOnNip65 = true
} = {}) {
  const hintEl = document.getElementById('relay-source-hint');
  const checkBtn = document.getElementById('check-btn');
  const nip65Btn = document.getElementById('fetch-nip65-btn');

  const sync = async ({ runCheck = false } = {}) => {
    renderAuthStatus();
    const { relays, source } = getDashboardRelaySource();
    setActiveRelays(relays);
    if (hintEl) {
      hintEl.textContent =
        source === 'nip65'
          ? `Source: Author relays NIP-65 (${relays.length})`
          : source === 'shared'
            ? `Source: Shared relay list (${relays.length})`
            : 'Source: Default public relays';
    }

    const rows = buildDashboardRows(relays, source);
    if (typeof renderTable === 'function') {
      renderTable(rows);
    }

    if (runCheck && typeof checkFunctions === 'function') {
      await executeCheck(relays);
    }
  };

  const executeCheck = async (rows = null) => {
    if (!checkBtn || typeof checkFunctions !== 'function') return;
    checkBtn.disabled = true;
    try {
      await checkFunctions(rows);
    } finally {
      checkBtn.disabled = false;
    }
  };

  sync({ runCheck: false });

  checkBtn?.addEventListener('click', () => {
    const { relays, source } = getDashboardRelaySource();
    executeCheck(buildDashboardRows(relays, source));
  });

  nip65Btn?.addEventListener('click', async () => {
    const bootstrap =
      document.getElementById('bootstrap-relay')?.value || DEFAULT_BOOTSTRAP_RELAY;
    const imported = await importAuthorNip65Relays({ bootstrapRelay: bootstrap });
    if (imported) {
      await sync({ runCheck: autoCheckOnNip65 });
    }
  });

  window.addEventListener('storage', () => sync({ runCheck: false }));
  window.addEventListener('nostr:relays-updated', () => sync({ runCheck: autoCheckOnNip65 }));
  window.addEventListener('nostr:login', () => sync({ runCheck: false }));

  return { sync, importAuthorNip65Relays };
}

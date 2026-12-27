export const INITIAL_RELAYS = [
    "wss://offchain.pub",
    "wss://nostr.mom",
    "wss://nos.lol",
    "wss://relay.snort.social"
];

export const DEFAULT_FILTER = {
    kinds: [0],
    limit: 3
};

let activeRelays = null;

export function setActiveRelays(relays) {
    if (Array.isArray(relays) && relays.length > 0) {
        activeRelays = relays.map((r) => (typeof r === 'string' ? r : r?.url)).filter(Boolean);
    } else {
        activeRelays = null;
    }
}

export async function checkFunctions(relaysToCheck = null) {
    const tbody = document.getElementById('functions-table-body');
    if (tbody) {
        tbody.innerHTML = `<tr><td colspan="5" style="text-align: center; padding: 20px; color: var(--text-muted);">Relay verification in progress...</td></tr>`;
    }

    const normalizedInput = Array.isArray(relaysToCheck) && relaysToCheck.length > 0
        ? relaysToCheck.map((r) => (typeof r === 'string' ? r : r?.url)).filter(Boolean)
        : null;

    const targetRelays = normalizedInput || activeRelays || INITIAL_RELAYS;

    const { diagnostics } = await queryRelaysWithDiagnostics(targetRelays, DEFAULT_FILTER);

    const functionsData = diagnostics.map((d) => ({
        name: cleanRelayUrl(d.url),
        category: "Nostr Relay",
        status: d.status === 'ok' ? 'ok' : 'error',
        rawLatency: d.latencyMs,
        time: `${d.latencyMs}ms`,
        message: d.error ? d.error : `Eventi ricevuti: ${d.eventsCount}`
    }));

    functionsData.sort((a, b) => {
        if (a.status === 'ok' && b.status !== 'ok') return -1;
        if (a.status !== 'ok' && b.status === 'ok') return 1;
        return a.rawLatency - b.rawLatency;
    });

    renderTable(functionsData);
}

export function cleanRelayUrl(url) {
    return url.replace(/^wss?:\/\//, '');
}

function escapeHtml(value = '') {
    return String(value)
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
}

export async function queryRelaysWithDiagnostics(relays, filter, { timeoutMs = 2500 } = {}) {
    const eventsMap = new Map();
    const validRelays = (Array.isArray(relays) ? relays : [relays]).filter(Boolean);
    if (validRelays.length === 0) {
        return { events: [], diagnostics: [] };
    }

    const fetchFromRelay = (url) => {
        return new Promise((resolve) => {
            let ws;
            let timer;
            let settled = false;
            const subId = `sub_${Math.random().toString(36).substring(2, 9)}`;
            const startTime = Date.now();

            const relayStat = {
                url,
                status: 'pending',
                latencyMs: 0,
                eventsCount: 0,
                error: null
            };

            const finish = (status, error = null) => {
                if (settled) return;
                settled = true;

                if (timer) clearTimeout(timer);
                relayStat.status = status;
                relayStat.latencyMs = Date.now() - startTime;
                if (error) relayStat.error = error;

                if (ws) {
                    try {
                        if (ws.readyState === WebSocket.OPEN) {
                            ws.send(JSON.stringify(["CLOSE", subId]));
                        }
                        if (ws.readyState === WebSocket.OPEN || ws.readyState === WebSocket.CONNECTING) {
                            ws.close();
                        }
                    } catch (_) {}
                }

                resolve(relayStat);
            };

            try {
                ws = new WebSocket(url);

                timer = setTimeout(() => {
                    finish('timeout', 'Timeout raggiunto');
                }, timeoutMs);

                ws.onopen = () => {
                    try {
                        ws.send(JSON.stringify(["REQ", subId, filter]));
                    } catch (err) {
                        finish('error', err.message || 'Errore invio REQ');
                    }
                };

                ws.onmessage = (event) => {
                    try {
                        const data = JSON.parse(event.data);
                        if (!Array.isArray(data)) return;

                        const [type, second, third] = data;

                        if (type === "NOTICE") {
                            relayStat.error = typeof second === 'string' ? second : 'NOTICE dal relay';
                            return;
                        }

                        if (second !== subId) return;

                        if (type === "EVENT" && third && typeof third === 'object') {
                            eventsMap.set(third.id, third);
                            relayStat.eventsCount++;
                        } else if (type === "EOSE") {
                            finish('ok', relayStat.error);
                        }
                    } catch (_) {}
                };

                ws.onerror = () => {
                    finish('error', 'Errore di connessione WebSocket');
                };

                ws.onclose = (event) => {
                    if (settled) return;
                    if (relayStat.status === 'pending') {
                        if (event.wasClean && relayStat.eventsCount > 0) {
                            finish('ok', relayStat.error);
                        } else {
                            finish('error', event.reason || `Chiusura anomala (code: ${event.code})`);
                        }
                    }
                };
            } catch (e) {
                finish('error', e.message || 'Errore inizializzazione WebSocket');
            }
        });
    };

    const settledResults = await Promise.allSettled(validRelays.map(fetchFromRelay));
    const diagnostics = settledResults
        .filter((res) => res.status === 'fulfilled')
        .map((res) => res.value);

    return {
        events: Array.from(eventsMap.values()),
        diagnostics
    };
}

export function renderTable(dataToRender) {
    const tbody = document.getElementById('functions-table-body');
    if (!tbody) return;

    let okCount = 0;
    let errorCount = 0;
    let pendingCount = 0;

    const rowsHtml = dataToRender.map((item) => {
        const isOk = item.status === 'ok' || item.status === 'OK';
        const isPending = item.status === 'pending' || item.status === '-';

        let badgeHtml;
        if (isOk) {
            okCount++;
            badgeHtml = `<span class="badge-ok">OK (${escapeHtml(item.time)})</span>`;
        } else if (isPending) {
            pendingCount++;
            badgeHtml = `<span class="badge-pending">In attesa</span>`;
        } else {
            errorCount++;
            badgeHtml = `<span class="badge-error">Critico</span>`;
        }

        const msg = item.message ?? item.details ?? '';

        return `
            <tr>
                <td style="font-weight: bold; color: var(--text-main);">${escapeHtml(item.name)}</td>
                <td style="color: var(--text-muted);">${escapeHtml(item.category)}</td>
                <td>${badgeHtml}</td>
                <td style="color: var(--text-muted);">${escapeHtml(item.time)}</td>
                <td style="color: var(--text-main);">${escapeHtml(msg)}</td>
            </tr>
        `;
    }).join('');

    tbody.innerHTML = rowsHtml;

    const totalEl = document.getElementById('total-count');
    const okEl = document.getElementById('ok-count');
    const errorEl = document.getElementById('error-count');

    if (totalEl) totalEl.innerText = String(dataToRender.length);
    if (okEl) okEl.innerText = String(okCount);
    if (errorEl) errorEl.innerText = String(errorCount);
    void pendingCount;
}

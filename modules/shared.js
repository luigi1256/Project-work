// shared.js

export let userPubkey = sessionStorage.getItem('nostr_pubkey') || null;

// Recupera relay personalizzati salvati 
export let relayUrls = (() => {
  const saved = sessionStorage.getItem('custom_relays');
  if (saved) {
    try {
      const parsed = JSON.parse(saved);
      if (Array.isArray(parsed) && parsed.length > 0) return parsed;
    } catch (e) {}
  }
  return [""];
})();

function getRelays() {
  return relayUrls;
}

// Gestione Connessione (NIP-07 Extension)
export async function connectNip07() {
  if (window.nostr) {
    try {
      userPubkey = await window.nostr.getPublicKey();
      sessionStorage.setItem('nostr_pubkey', userPubkey);
      updateUserUI(userPubkey);
      return userPubkey;
    } catch (e) {
      console.error("Errore di connessione:", e);
    }
  } else {
    alert("Estensione Nostr (tipo Alby o nos2x) non trovata!");
  }
}

export function logout() {
  userPubkey = null;
  sessionStorage.removeItem('nostr_pubkey');
  window.location.reload();
}

function updateUserUI(pubkey) {
  const statusEl = document.getElementById('user-status');
  const btnConnect = document.getElementById('btn-connect');

  if (statusEl) {
    statusEl.innerText = `🔓 ${pubkey.substring(0, 8)}...`;
    statusEl.style.color = '#00ff66';
  }

  if (btnConnect) {
    btnConnect.innerText = "Disconnetti";
    btnConnect.style.background = "#e53e3e"; // Rosso per il logout
    btnConnect.style.color = "#fff";
    btnConnect.onclick = logout;
  }
}

export async function publishEventToRelays(signedEvent, relays = getRelays()) {
  const validRelays = (Array.isArray(relays) ? relays : [relays])
    .filter(Boolean)
    .map(normalize);

  if (validRelays.length === 0) {
    throw new Error("Nessun relay attivo disponibile per la pubblicazione.");
  }

  const sendToRelay = (url) => {
    return new Promise((resolve) => {
      let ws;
      let timer;
      let done = false;

      const finish = (result) => {
        if (done) return;
        done = true;
        if (timer) clearTimeout(timer);
        if (ws) {
          ws.onopen = null;
          ws.onmessage = null;
          ws.onerror = null;
          ws.onclose = null;
          if (ws.readyState === WebSocket.OPEN || ws.readyState === WebSocket.CONNECTING) {
            try { ws.close(); } catch (e) {}
          }
        }
        resolve(result);
      };

      try {
        ws = new WebSocket(url);
        timer = setTimeout(() => {
          finish({ relay: url, success: false, message: 'Timeout' });
        }, 4000);

        ws.onopen = () => {
          try {
            ws.send(JSON.stringify(["EVENT", signedEvent]));
          } catch (err) {
            finish({ relay: url, success: false, message: err.message });
          }
        };

        ws.onmessage = (msg) => {
          try {
            const data = JSON.parse(msg.data);
            if (data[0] === "OK" && data[1] === signedEvent.id) {
              finish({ relay: url, success: data[2], message: data[3] || (data[2] ? 'OK' : 'Rifiutato') });
            }
          } catch (e) {}
        };

        ws.onerror = () => {
          finish({ relay: url, success: false, message: 'Errore Connessione' });
        };

        ws.onclose = () => {
          finish({ relay: url, success: false, message: 'Connessione Chiusa' });
        };

      } catch (err) {
        finish({ relay: url, success: false, message: err.message });
      }
    });
  };

  return await Promise.allSettled(validRelays.map(sendToRelay))
    .then(results => results.map(r => r.value || { relay: 'unknown', success: false, message: 'Errore' }));
}

// Firma e Pubblicazione Generica aggiornata
export async function signAndPublishEvent(eventDraft) {
  if (!userPubkey) {
    alert("Connettiti prima di firmare!");
    return;
  }

  eventDraft.pubkey = userPubkey;
  eventDraft.created_at = Math.floor(Date.now() / 1000);

  try {
    const signedEvent = await window.nostr.signEvent(eventDraft);
    const outputEl = document.getElementById('output');
    if (outputEl) outputEl.innerText = JSON.stringify(signedEvent, null, 2);
    
    const pubBtn = document.getElementById('btn-publish') || document.getElementById('btn-create-hl');
    if (pubBtn) {
      const results = await publishEventToRelays(signedEvent);
      const successCount = results.filter(r => r.success).length;
      alert(`Evento firmato e pubblicato con successo su ${successCount} relay!`);
    }
  } catch (e) {
    console.error("Errore nella firma:", e);
    alert("Errore durante la firma dell'evento.");
  }
}

document.addEventListener('DOMContentLoaded', () => {
  const btnConnect = document.getElementById('btn-connect');
  
  if (userPubkey) {
    updateUserUI(userPubkey);
  } else if (btnConnect) {
    btnConnect.addEventListener('click', connectNip07);
  }
});

export function fetchKind10002(pubkey, bootstrapRelayUrl = "wss://purplepag.es") {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(bootstrapRelayUrl);
    let found = false;

    ws.onopen = () => {
      const subId = "req_10002_" + Math.random().toString(36).substring(2, 7);
      const req = ["REQ", subId, { kinds: [10002], authors: [pubkey], limit: 1 }];
      ws.send(JSON.stringify(req));
    };

    ws.onmessage = (event) => {
      try {
        const data = JSON.parse(event.data);
        if (data[0] === "EVENT" && data[2]) {
          found = true;
          ws.close();
          resolve(data[2]);
        } else if (data[0] === "EOSE") {
          ws.close();
          if (!found) resolve(null);
        }
      } catch (e) {
        console.error("Errore parsing messaggio websocket:", e);
      }
    };

    ws.onerror = (err) => {
      ws.close();
      reject(err);
    };

    setTimeout(() => {
      if (!found) {
        ws.close();
        resolve(null);
      }
    }, 5000);
  });
}

export function parseRelayList(event10002, mode = 'all') {
  if (!event10002 || !event10002.tags) return [];
  
  const relays = [];
  for (const tag of event10002.tags) {
    if (tag[0] === 'r' && tag[1]) {
      const marker = tag[2]; 
      if (mode === 'all' || !marker || marker === mode) {
        relays.push(tag[1]);
      }
    }
  }
  return relays;
}

export function setRelayUrls(newUrls) {
  relayUrls = newUrls;
  sessionStorage.setItem('custom_relays', JSON.stringify(relayUrls));
}

const relayCache = new Map();

export async function discoverRelaysFromRelay(relays, seedRelay) {
  const seed = normalize(seedRelay);
  if (!seed) return [];
  
  const cacheKey = `discovery:${seed}`;
  if (relayCache.has(cacheKey)) {
    return relayCache.get(cacheKey);
  }

  const filter = { kinds: [10002], "#r": [seed], limit: 20 };
  let events = [];

  try {
    events = await queryRelays(relays, filter, { timeoutMs: 2500 });
    
    if (!events || events.length === 0) {
      const fallbackEvents = await queryRelays(relays, { kinds: [10002], limit: 50 }, { timeoutMs: 3000 });
      events = fallbackEvents.filter(ev =>
        Array.isArray(ev.tags) && ev.tags.some(t => t[0] === "r" && t[1] && normalize(t[1]) === seed)
      );
    }
  } catch (e) {
    console.error("Errore durante il discovery:", e);
    return [];
  }
  const result = await mapRelayActive(events, seed, 20, 10);
  
  if (result && result.length > 0) {            
    relayCache.set(cacheKey, result);
  }
  
  return result || [];
}

export function normalize(url) {                
  if (!url || typeof url !== 'string') return '';                 
  try {                                 
    let clean = url.trim().toLowerCase();           
    if (!clean.startsWith('wss://') && !clean.startsWith('ws://')) {
      clean = 'wss://' + clean;                             
    }                                 
    return clean.replace(/\/+$|\s+/g, '');          
  } catch (e) {                   
    return url;                   
  }                                                       
}                                         

const activeSockets = new Map();

function getOrCreateSocket(url) {
  const normalizedUrl = normalize(url);
  if (!normalizedUrl) return null;

  const existing = activeSockets.get(normalizedUrl);
  if (existing && (existing.readyState === WebSocket.OPEN || existing.readyState === WebSocket.CONNECTING)) {
    return existing;
  }

  const ws = new WebSocket(normalizedUrl);
  ws._subscribers = new Map(); 

  ws.onmessage = (msg) => {
    let data;
    try {
      data = JSON.parse(msg.data);
    } catch (_) {
      return;
    }

    if (!Array.isArray(data) || data.length < 2) return;

    const [type, subId, payload] = data;
    if (typeof subId !== 'string') return;

    const handler = ws._subscribers.get(subId);
    if (typeof handler === 'function') {
      handler(type, payload, data);
    }
  };

  const cleanupSocket = () => {
    if (activeSockets.get(normalizedUrl) === ws) {
      activeSockets.delete(normalizedUrl);
    }
    if (ws._subscribers) {
      for (const [, handler] of ws._subscribers.entries()) {
        try {
          handler('CLOSED', 'Socket closed', dataOrClosed());
        } catch (_) {}
      }
      ws._subscribers.clear();
    }

    function dataOrClosed() {
      return ['CLOSED', '', 'Socket closed'];
    }
  };

  ws.onclose = cleanupSocket;
  ws.onerror = cleanupSocket;

  activeSockets.set(normalizedUrl, ws);
  return ws;
}


export async function isRelayActive(url, timeoutMs = 2000) {
  return new Promise((resolve) => {
    try {
      const ws = new WebSocket(normalize(url));
      const timer = setTimeout(() => {
        try { ws.close(); } catch (e) {}
        resolve(false);
      }, timeoutMs);

      ws.onopen = () => {
        clearTimeout(timer);
        try { ws.close(); } catch (e) {}
        resolve(true);
      };

      ws.onerror = () => {
        clearTimeout(timer);
        resolve(false);
      };
    } catch (e) {
      resolve(false);
    }
  });
}

export async function queryRelays(relays, filter, { timeoutMs = 3000 } = {}) {
  const eventsMap = new Map();             
  const validRelays = (Array.isArray(relays) ? relays : [relays])
    .filter(Boolean)             
    .map(normalize);             
             
  if (validRelays.length === 0) return [];             
           
  const fetchFromRelay = (url) => {           
    return new Promise((resolve) => {         
      let timer;             
      let done = false;             
      const subId = `sub_${Math.random().toString(36).substring(2, 9)}`;
      const ws = getOrCreateSocket(url);             
      if (!ws) { cleanup(); return; }
      const cleanup = () => {             
        if (done) return;             
        done = true;             
        if (timer) clearTimeout(timer);           
        if (ws._subscribers) {           
          ws._subscribers.delete(subId);           
        }             
             
        if (ws.readyState === WebSocket.OPEN) {             
          try {             
            ws.send(JSON.stringify(["CLOSE", subId]));           
          } catch (e) {}           
        }             
             
        resolve();             
      };             
        
      const messageHandler = (type, payload) => {
        if (type === "EVENT" && payload && payload.id) {
          eventsMap.set(payload.id, payload);
        } else if (type === "EOSE" || type === "CLOSED") {
          cleanup();
        }
      };
 
      timer = setTimeout(cleanup, timeoutMs);                          
      const sendReq = () => {             
        if (!ws._subscribers) {
          ws._subscribers = new Map();
        }
        ws._subscribers.set(subId, messageHandler);             
        try {             
          const reqMessage = Array.isArray(filter)             
            ? ["REQ", subId, ...filter]             
            : ["REQ", subId, filter];             
          ws.send(JSON.stringify(reqMessage));             
        } catch (err) {             
          cleanup();             
        }             
      };             
      if (ws.readyState === WebSocket.OPEN) {             
        sendReq();             
      } else if (ws.readyState === WebSocket.CONNECTING) {      
        const onOpen = () => {           
          ws.removeEventListener('open', onOpen);             
          sendReq();             
        };             
        ws.addEventListener('open', onOpen);             
      } else {             
        cleanup();             
      }             
    });             
  };             

  await Promise.allSettled(validRelays.map(fetchFromRelay));    
  return Array.from(eventsMap.values());                     
} 

export function renderDiscoveryResults(container, topRelays, onAddCallback) {                                                                                                                                                                                                                                                                                                                                                                                          
  if (!container) return;                                                                                                                                                                                                                                                                                                                                                                                                                          
  container.innerHTML = topRelays.map(relayUrl => {                                                                                                                                                                                                                                                                                                                                                                                          
    const safeUrl = escapeHtml(relayUrl);                                                                                                                                                                                                                                                                                                                                                                                          
    return `
      <div class="discovery-item" style="display: flex; justify-content: space-between; align-items: center; padding: 6px 8px; border-bottom: 1px solid #222; gap: 8px;">
        <span class="discovery-url" style="font-size: 13px; font-family: monospace; color: #aaa; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; max-width: 240px;" title="${safeUrl}">${safeUrl}</span>
        <button type="button" class="add-discovery-btn" data-url="${safeUrl}" style="width: 28px; height: 28px; padding: 0; font-size: 14px; line-height: 1; cursor: pointer; flex-shrink: 0; display: flex; align-items: center; justify-content: center;" title="Aggiungi Relay">➕</button>
      </div>
    `;                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            
  }).join('');                                                                                                                                                                                                                                                                                                                                                                                                                     
                                                                                                                                                                                                                                                                                                                                                                                                                                 
  container.querySelectorAll('.add-discovery-btn').forEach(btn => {                                                                                                                                                                                                                                                                                                                                                          
    btn.addEventListener('click', () => {                                                                                                                                                                                                                                                                                                                                                                                          
      if (onAddCallback) onAddCallback(btn.dataset.url);                                                                                                                                                                                                                                                                                                                                                           
    });                                                                                                                                                                                                                                                                                                                                                                                                                     
  });                                                                                                                                                                                                                                                                                                                                                                                                                         
}

function escapeHtml(str) {                   
  if (!str) return '';                       
  return String(str).replace(/&/g, "&amp;")  
                    .replace(/</g, "&lt;")   
                    .replace(/>/g, "&gt;")   
                    .replace(/"/g, "&quot;") 
                    .replace(/'/g, "&#039;");
}                                            


export async function mapRelayActive(events, seed, maxCandidates = 20, maxResults = 10) {
  if (!Array.isArray(events) || events.length === 0) {                           
    return [];                                                             
  }                                                                                                                                                                        
  
  const scoreMap = new Map();                                                       
  for (const ev of events) {                                                       
    if (!Array.isArray(ev.tags)) continue;                                           
    const relayTags = ev.tags.filter(t => t[0] === "r");                             
    if (relayTags.length > 10) continue;                                             
                                                                                 
    for (const t of relayTags) {                                                     
      if (t[1] && typeof t[1] === 'string') {                                       
        try {                                                                        
          const r = normalize(t[1]);                                                 
          if (r && r !== seed) {                                                     
            scoreMap.set(r, (scoreMap.get(r) || 0) + 1);                             
          }                                                                          
        } catch (e) {}                                                       
      }                                                                              
    }                                                                                
  }                                                                                  
                                                                                 
  const candidateRelays = [...scoreMap.entries()]                                    
    .sort((a, b) => b[1] - a[1])                                                     
    .slice(0, maxCandidates)                                                         
    .map(([relay]) => relay);                                                        
                                                                                 
  if (candidateRelays.length === 0) return [];                                     
                                                                                 
  const checks = await Promise.all(                                                  
    candidateRelays.map(async (relayUrl) => {                                        
      const active = await isRelayActive(relayUrl, 2000);                            
      return { relayUrl, active };                                                   
    })                                                                               
  );                                                                                 
                                                                                 
  const result = checks                                                             
    .filter(item => item.active)                                                     
    .map(item => item.relayUrl)                                                      
    .slice(0, maxResults);                                                           
                                                                                 
  return result;                                                                     
}
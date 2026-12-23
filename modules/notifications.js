// modules/notification.js
import { relayUrls, queryRelays, publishEventToRelays, fetchKind10002, parseRelayList, setRelayUrls, discoverRelaysFromRelay, renderDiscoveryResults } from './shared.js';
import { NostrSignerManager } from '../nostr-signer_manager.js';

const signerManager = new NostrSignerManager(); 

function getCurrentUserPubkey() {
  return (
    signerManager.userPubkey ||
    localStorage.getItem('nostr_user_pubkey') ||
    localStorage.getItem('userPubkey') ||
    sessionStorage.getItem('nostr_pubkey') ||
    null
  );
}

const PUBLISH_TIMEOUT_MS = 10000;
const RELAY_TIMEOUT_CODE = 'RELAY_PUBLISH_TIMEOUT';

async function publishWithTimeout(signedEvent, relays, timeoutMs = PUBLISH_TIMEOUT_MS) {
  let timerId;
  const timeoutPromise = new Promise((_, reject) => {
    timerId = setTimeout(() => {
      const err = new Error('Relay publication timeout');
      err.code = RELAY_TIMEOUT_CODE;
      reject(err);
    }, timeoutMs);
  });

  try {
    return await Promise.race([
      publishEventToRelays(signedEvent, relays),
      timeoutPromise
    ]);
  } finally {
    clearTimeout(timerId);
  }
}

let unreadCount = 0;

export function initNotificationUI() {
  const btnNotif = document.getElementById('btn-notifications');
  const dropdown = document.getElementById('notif-dropdown');
  const badge = document.getElementById('notif-badge');

  if (!btnNotif || !dropdown) return;

  btnNotif.addEventListener('click', (e) => {
    e.stopPropagation();
    
    const isVisible = window.getComputedStyle(dropdown).display === 'block';
    dropdown.style.display = isVisible ? 'none' : 'block';
    
    if (!isVisible) {
      const pubkey = getCurrentUserPubkey();
      if (pubkey) {
        startNotifications(pubkey);
      } else {
        const list = document.getElementById('notif-list');
        if (list) {
          list.innerHTML = '<div style="text-align: center; color: var(--text-muted); padding: 10px;">🔐 Connect to see notifications</div>';
        }
      }

      unreadCount = 0;
      if (badge) {
        badge.style.display = 'none';
        badge.textContent = '0';
      }
    }
  });

  document.addEventListener('click', () => {
    dropdown.style.display = 'none';
  });

  dropdown.addEventListener('click', (e) => {
    e.stopPropagation();
  });
}

function isValidKind1111(event, currentPubkey) {
  if (event.pubkey === currentPubkey) return false;

  const eTags = event.tags.filter(tag => tag[0] === 'e');
  const ETags = event.tags.filter(tag => tag[0] === 'E');
  const pTags = event.tags.filter(tag => tag[0] === 'p');

  const hasSingleRootE = ETags.length === 1;
  const hasLowercaseE = eTags.length > 0;

  if (hasSingleRootE && !hasLowercaseE) {
    return true;
  } else if (hasLowercaseE) {
    return pTags.some(tag => tag[1] === currentPubkey);
  }

  return false;
}

export async function startNotifications(pubkey) {
  if (!pubkey) return;

  const list = document.getElementById('notif-list');
  if (list) {
    list.innerHTML = 'Loading notifications...';
  }

  const relays = relayUrls;

  if (!relays || relays.length === 0) {
    if (list) {
      list.innerHTML = '⚠️ No relays configured';
    }
    return;
  }

  const now = Math.floor(Date.now() / 1000);
  const oneWeekAgo = now - (7 * 24 * 60 * 60);
  let sinceTime = oneWeekAgo;

  try {
    const filterNotifs = {
      kinds: [1, 6, 7, 1111],
      '#p': [pubkey],
      since: sinceTime,
      limit: 60
    };

    const events = await queryRelays(relays, filterNotifs, { timeoutMs: 4000 });
    
    if (list) list.innerHTML = '';

    const validEvents = events.filter(event => {
      if (event.pubkey === pubkey) return false;

      if (event.kind === 6) {
        return true;
      } else if (event.kind === 7) {
        return true;
      } else if (event.kind === 1) {
        return event.tags.some(tag => tag[0] === 'p' && tag[1] === pubkey);
      } else if (event.kind === 1111) {
        return isValidKind1111(event, pubkey);
      }
      return false;
    }).sort((a, b) => b.created_at - a.created_at);

    if (validEvents.length === 0) {
      if (list) {
        list.innerHTML = '<div style="text-align: center; color: var(--text-muted); padding: 10px;">No new notifications</div>';
      }
      return;
    }

    validEvents.forEach(event => {
      appendNotification(event, pubkey);
    });

  } catch (err) {
    console.error("Error loading notifications:", err);
    if (list) {
      list.innerHTML = '<div style="text-align: center; color: #ea4335; padding: 10px;">Error loading from relays</div>';
    }
  }
}

function appendNotification(event, currentPubkey) {
  const list = document.getElementById('notif-list');
  if (!list) return;

  const item = document.createElement('div');
  item.className = 'notification-item';

  const shortPubkey = `${event.pubkey.slice(0, 6)}...${event.pubkey.slice(-4)}`;
  const dateStr = new Date(event.created_at * 1000).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });

  let actionTitle = '';
  let contentSnippet = '';
  const rawContent = event.content || '';

  if (event.kind === 1) {
    actionTitle = 'he replied to you in a note:';
    let text = rawContent.trim();
    if (text.length > 140) text = text.slice(0, 137) + '...';
    contentSnippet = `<div class="notification-snippet">"${escapeHtml(text)}"</div>`;
    
  } else if (event.kind === 6) {
    actionTitle = 'has reshared (repost) your content.';
    
  } else if (event.kind === 7) {
    const reactionContent = rawContent.trim();
    const emoji = (reactionContent === '' || reactionContent === '+') ? '❤️' : reactionContent;
    actionTitle = `reacted with ${emoji} to your content.`;
    
  } else if (event.kind === 1111) {
    actionTitle = 'left a comment:';
    let text = rawContent.trim();
    if (text.length > 140) text = text.slice(0, 137) + '...';
    contentSnippet = `<div class="notification-snippet">"${escapeHtml(text)}"</div>`;
    
  } else {
    console.warn(`⚠️ [appendNotification] Unmanaged Kind ignored: ${event.kind}`);
    return; 
  }

  item.innerHTML = `
    <div class="notification-item-top">
      <b class="notification-pubkey">${shortPubkey}</b>
      <span class="notification-time">${dateStr}</span>
    </div>
    <div class="notification-text">${actionTitle}</div>
    ${contentSnippet}
    <div class="notification-footer">
      <a href="note_view.html" class="notification-link" data-eventid="${event.id}">Open here &rarr;</a>
    </div>
  `;

  const linkEl = item.querySelector('.notification-link');
  if (linkEl) {
    linkEl.addEventListener('click', (e) => {
      e.preventDefault();
      const hintRelay = (typeof relayUrls !== 'undefined' && relayUrls.length > 0) ? relayUrls[0] : '';
      openNotificationBoard(event, hintRelay);
    });
  }

  list.appendChild(item);
}

export function escapeHtml(str) {                 
  if (!str) return '';                      
  return String(str).replace(/&/g, "&amp;")  
                    .replace(/</g, "&lt;")   
                    .replace(/>/g, "&gt;")   
                    .replace(/"/g, "&quot;") 
                    .replace(/'/g, "&#039;");
}

export function set_relay_nip65(){
  const fetchNip65Btn = document.getElementById('fetch-nip65-btn');                            
  if (fetchNip65Btn) {                            
    fetchNip65Btn.addEventListener('click', async () => {                            
      const pubkey = getCurrentUserPubkey();
      if (!pubkey) {                            
        alert("Connect before importing NIP-65 user!");                            
        return;                            
      }                            
      const bootstrap = document.getElementById('bootstrap-relay')?.value || "wss://indexer.coracle.social/";
      fetchNip65Btn.innerText = "⏳ Loading...";                            
      try {                            
        const event10002 = await fetchKind10002(pubkey, bootstrap);                            
        if (event10002) {                            
          const userRelays = parseRelayList(event10002);                            
          if (userRelays.length > 0) {                            
            setRelayUrls(userRelays);                            
            fetchNip65Btn.innerText = `✅ ${userRelays.length} Imported relays!`;
            setTimeout(() => {
              fetchNip65Btn.innerText = "🔄 User NIP-65";
              updateRelayUI(userRelays);
            }, 5000);
            return;                            
          }                            
        } else {                            
          alert("No Kind 10002 events found for this pubkey on the bootstrap relay.");                            
        }                            
      } catch (e) {                            
        console.error(e);                            
        alert("Error connecting to bootstrap relay.");                            
      } finally {                            
        if (fetchNip65Btn.innerText === "⏳ Loading...") {
          fetchNip65Btn.innerText = "🔄 User NIP-65";                            
        }
      }                            
    });                            
  }                        
}

export function updateRelayUI(relays) {                            
  const container = document.getElementById('relay-container');                            
  if (!container) return;                            
  container.innerHTML = relays.map(url => `                            
    <div style="padding: 2px 0; display: flex; justify-content: space-between; align-items: center;">
      <span style="font-family: monospace; font-size: 0.8em;">${url}</span>          
    </div>                            
  `).join('');                            
}

export function discovery_relay(){
  const discoverRelayBtn = document.getElementById('discover-relays-btn');                                                                    
  if (discoverRelayBtn) {                                                                                                                    
    discoverRelayBtn.addEventListener('click', async () => {                                                                                    
      const bootstrapInput = document.getElementById('bootstrap-relay');                                                                        
      const seed = bootstrapInput?.value.trim() || relayUrls[0] || 'wss://indexer.coracle.social/';                                                 
      const targetRelay = relayUrls[0] || "wss://offchain.pub";                                                                                
      const resultsContainer = document.getElementById('discovery-results');                                                                    
      if (resultsContainer) {                                                                                                                    
        resultsContainer.innerHTML = '<div style="font-size: 0.75em; color: var(--text-muted); text-align: center; padding: 6px;">🔍 Scan  user NIP-65 in progress...</div>';
      }                                                                                                                                          
      discoverRelayBtn.innerText = "⏳ Scan...";                                                                                            
      discoverRelayBtn.disabled = true;                                                                                                          
      try {                                                                                                                                      
        const discoveredRelays = await discoverRelaysFromRelay(targetRelay, seed);                                                                
        if (!discoveredRelays || discoveredRelays.length === 0) {                                                                                
          if (resultsContainer) {                                                                                                                
            resultsContainer.innerHTML = '<div style="font-size: 0.75em; color: var(--text-muted); text-align: center; padding: 6px;">No relays found.</div>';      
          }                                                                                                                                      
          alert("No relays found via discovery.");                                                                                        
          return;                                                                                                                                
        }                                                                                                                                        
        if (resultsContainer && typeof renderDiscoveryResults === 'function') {                                                                  
          renderDiscoveryResults(resultsContainer, discoveredRelays, (selectedUrl) => {                                                          
            if (typeof relayUrls !== 'undefined' && !relayUrls.includes(selectedUrl)) {                                                          
              relayUrls.push(selectedUrl);                                                                                                       
              if (typeof updateRelayUI === 'function') {                                                                                         
                updateRelayUI(relayUrls);                                                                                                        
              }                                                                                                                                
              alert(`Relay ${selectedUrl} added successfully!`);                                                                             
            } else {                                                                                                                           
              alert("This relay is already on the list.");                                                                               
            }                                                                                                                                  
          });                                                                                                                                  
        }                                                                                                                                      
        alert(`Trovati ${discoveredRelays.length} successfully relays!`);                                                                        
      } catch (error) {                                                                                                                        
        console.error("Error discovering relays:", error);                                                                          
        if (resultsContainer) {                                                                                                                  
          resultsContainer.innerHTML = '<div style="font-size: 0.75em; color: #ef4444; text-align: center; padding: 6px;">Errore durante la ricerca.</div>';
        }                                                                                                                                        
        alert("Error while searching for relays.");                                                                                          
      } finally {                                                                                                                                
        discoverRelayBtn.innerText = "Scan";                                                                                                
        discoverRelayBtn.disabled = false;                                                                                                       
      }                                                                                                                                        
    });                                                                                                                                        
  }                                                                                                                                            
}

export function openNotificationBoard(event, hintRelay) {
  const board = document.getElementById('notification-detail-board');
  const boardTitle = document.getElementById('board-title');
  const boardContent = document.getElementById('board-content');

  if (!board || !boardTitle || !boardContent) {
    console.error("Notification board elements missing from the DOM.");
    return;
  }

  board.style.display = 'block';
  const kind = event.kind;
  const safeContent = escapeHtml(event.content) || "";
  const eventId = encodeURIComponent(event.id);

  if (kind === 6) {
    boardTitle.textContent = "🔄 Repost (Kind 6)";
    boardContent.innerHTML = `
      <p style="color: var(--text-muted); font-size: 0.9em;">L'utente <code style="color: var(--text-heading);">${event.pubkey.slice(0, 8)}...</code> reposted your content:</p>
      <div style="background: var(--bg-input); padding: 12px; border-radius: 6px; border: 1px solid var(--border-color); margin-top: 10px;">
        <p style="margin: 0; color: var(--text-main);">${safeContent || "Multimedia or indirect content"}</p>
      </div>
      <small style="color: var(--text-muted); display: block; margin-top: 10px;">Relay: ${escapeHtml(hintRelay || "N/A")}</small>
    `;
  
  } else if (kind === 7) {
    boardTitle.textContent = "❤️ Reaction (Kind 7)";  
    const targetETag = event.tags.find(t => t[0] === 'e');
    const targetNoteId = targetETag ? targetETag[1] : '';
    let targetActionHtml = '';
    if (targetNoteId) {
    const safeId = encodeURIComponent(targetNoteId);
      targetActionHtml = `
        <div style="margin-top: 15px;">safeId
          <a href="note_view.html?id=${safeId}" style="text-decoration: none;">
            <button class="primary" style="width: 100%; padding: 10px; cursor: pointer; text-align: center; border-radius: 4px; border: none; font-weight: bold;">
              🔗 Open the note concerned &rarr;
            </button>
          </a>
        </div>
      `;
    } else {
      targetActionHtml = `
        <small style="color: var(--text-muted); display: block; margin-top: 10px;">Reference note ID not found in tags.</small>
      `;
    }

    boardContent.innerHTML = `
      <p style="color: var(--text-muted); font-size: 0.9em;">Reaction received:</p>
      <div style="font-size: 2.5em; text-align: center; padding: 20px; background: var(--bg-input); border-radius: 6px; border: 1px solid var(--border-color); margin-bottom: 15px; color: var(--text-main);">
        ${safeContent || "❤️"}
      </div>
      ${targetActionHtml}
    `;
        
  } else if (kind === 1) {
    const isNip10Reply = event.tags.some(t => t[0] === 'e');

    if (isNip10Reply) {
      boardTitle.textContent = "💬 Reply to Note (NIP-10)";    
      const existingETags = event.tags.filter(t => t[0] === 'e');
      const rootTag = existingETags.find(t => t[3] === 'root') || existingETags[0] || ['e', event.id, '', 'root'];
      boardContent.innerHTML = `
        <p style="color: var(--text-muted); font-size: 0.9em;">Note received from <code style="color: var(--text-heading);">${event.pubkey.slice(0, 8)}...</code>:</p>
        <div style="background: var(--bg-input); padding: 12px; border-radius: 6px; border: 1px solid var(--border-color); margin-top: 6px; margin-bottom: 15px;">
          <div style="margin: 0; font-size: 0.9em; line-height: 1.4; word-wrap: break-word; color: var(--text-main);">${safeContent}</div>
        </div>
        
        <div style="display: flex; flex-direction: column; gap: 8px;">
          <label style="font-size: 0.8em; color: var(--text-heading); font-weight: bold;">Reply with NIP-10 (Kind 1):</label>
          <textarea id="quick-nip10-text" placeholder="Scrivi la tua risposta..." style="width: 100%; height: 90px; background: var(--bg-input); color: var(--text-main); border: 1px solid var(--border-input); padding: 8px; border-radius: 4px; resize: none; font-size: 0.9em; box-sizing: border-box;"></textarea>
          <button id="send-nip10-reply" class="primary" style="padding: 8px 12px; cursor: pointer; border-radius: 4px; border: none; font-weight: bold;">
            🚀 Send Response NIP-10
          </button>
        </div>
      `;

      const sendBtn = boardContent.querySelector('#send-nip10-reply');
      const textarea = boardContent.querySelector('#quick-nip10-text');

      if (sendBtn && textarea) {
        sendBtn.addEventListener('click', async () => {
          const replyText = textarea.value.trim();
          if (!replyText) {
            alert("Write a text for the answer!");
            return;
          }

          if (!window.nostr) {
            alert("NIP-07 extension not found! Connect first.");
            return;
          }

          sendBtn.disabled = true;
          sendBtn.textContent = "⏳ Sending in progress...";

          try {

            const normalizeRelay = (url) => {
                if (typeof url !== 'string') return '';
                const trimmed = url.trim();
                return /^wss?:\/\//i.test(trimmed) ? trimmed : '';
              };

            const fallbackRelays =
              typeof relayUrls !== 'undefined' && Array.isArray(relayUrls) && relayUrls.length > 0
                ? relayUrls
                : ['wss://offchain.pub', 'wss://nos.lol'];

            const defaultRelay = normalizeRelay(fallbackRelays[0]) || 'wss://offchain.pub';
            const resolvedHintRelay = normalizeRelay(hintRelay) || defaultRelay;
            const rootRelay = normalizeRelay(rootTag[2]) || resolvedHintRelay;
            const replyRelay = resolvedHintRelay;

            const tags =
              rootTag[1] === event.id
                ? [['e', event.id, rootRelay, 'root']]
                : [
                    ['e', rootTag[1], rootRelay, 'root'],
                    ['e', event.id, replyRelay, 'reply'],
                  ];
                
            tags.push(['p', event.pubkey]);
                
            const rootPTag = event.tags.find((t) => t[0] === 'p' && t[1] !== event.pubkey);
            if (rootPTag && rootPTag[1] !== event.pubkey) {
              tags.push(['p', rootPTag[1]]);
            }

            const unsignedNote = {
              kind: 1,
              content: replyText,
              tags: tags,
              created_at: Math.floor(Date.now() / 1000)
            };
            let signedEvent;
            try {
              signedEvent = await signerManager.signEvent(unsignedNote);
            } catch (signErr) {
              console.error('NIP-10 Signing Error:', signErr);
              alert('Error signing the response.');
              return;
            }
            if (!signedEvent) return; 
            try {
            const relays = relayUrls && relayUrls.length > 0 ? relayUrls : ['wss://offchain.pub', 'wss://nos.lol'];
            const results = await publishWithTimeout(signedEvent, relays);
            const successCount = results.filter(r => r.success).length;
                      
            if (successCount > 0) {
              alert(`NIP-10 response successfully posted to ${successCount} relay!`);
              textarea.value = '';
              board.style.display = 'none';
            } else {
              alert('No relay accepted the note.');
            }
          } catch (pubErr) {
            console.error('NIP-10 Publishing Error:', pubErr);
            if (pubErr && pubErr.code === RELAY_TIMEOUT_CODE) {
              alert('Timeout: relays did not confirm publication in time. Check relay status.');
            } else {
              alert('Network error while publishing to relays.');
            }
          }

          } catch (err) {
            console.error("NIP-10 Sending Error:", err);
            alert("Error signing or sending.");
          } finally {
            sendBtn.disabled = false;
            sendBtn.textContent = "🚀 Send Response NIP-10";
          }
        });
      }

    } else {
      boardTitle.textContent = "💬 Root Note";
      boardContent.innerHTML = `
        <p style="color: var(--text-muted); font-size: 0.9em;">Note received from <code style="color: var(--text-heading);">${event.pubkey.slice(0, 8)}...</code>:</p>
        <div style="background: var(--bg-input); padding: 12px; border-radius: 6px; border: 1px solid var(--border-color); margin-top: 6px; margin-bottom: 15px;">
          <div style="margin: 0; font-size: 0.9em; line-height: 1.4; word-wrap: break-word; color: var(--text-main);">${safeContent}</div>
        </div>
        <div style="margin-top: 20px;">
          <a href="comment.html?id=${eventId}" style="text-decoration: none;">
            <button class="primary" style="width: 100%; padding: 10px; cursor: pointer; text-align: center; border-radius: 4px; border: none; font-weight: bold;">
              🚀 Open in Comment Studio (NIP-22)
            </button>
          </a>
        </div>
      `;
    }

  } else if (kind === 1111) {
    boardTitle.textContent = "💬 Comment Thread (NIP-22)";
    boardContent.innerHTML = `
      <p style="color: var(--text-muted); font-size: 0.9em;">Comment received from <code style="color: var(--text-heading);">${event.pubkey.slice(0, 8)}...</code>:</p>
      <div style="background: var(--bg-input); padding: 12px; border-radius: 6px; border: 1px solid var(--border-color); margin-top: 6px; margin-bottom: 15px;">
        <p style="margin: 0; font-size: 0.9em; color: var(--text-main);">${safeContent}</p>
      </div>
      
      <div style="margin-top: 20px;">
        <a href="comment.html?id=${eventId}" style="text-decoration: none;">
          <button class="primary" style="width: 100%; padding: 10px; cursor: pointer; text-align: center; border-radius: 4px; border: none; font-weight: bold;">
            🚀 Open in Comment Studio (NIP-22)
          </button>
        </a>
      </div>
    `;
  }
}
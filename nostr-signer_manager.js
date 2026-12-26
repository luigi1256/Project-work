import QRCode from 'https://esm.sh/qrcode';
import { 
    generateSecretKey, 
    getPublicKey, 
    SimplePool, 
    nip44,
    finalizeEvent
} from 'https://esm.sh/nostr-tools@2.10.3';

const NostrConnectKind = 24133;
function hexToBytes(hex) {
    const bytes = new Uint8Array(hex.length / 2);
    for (let i = 0; i < bytes.length; i++) {
        bytes[i] = parseInt(hex.substr(i * 2, 2), 16);
    }
    return bytes;
}


export class NostrSignerManager {
    constructor(options = {}) {
        this.defaultRelays = options.relays || ["wss://offchain.pub","wss://nos.lol"];
        this.activeSession = JSON.parse(localStorage.getItem('nostr_active_session') || 'null');
        this.activeMethod = localStorage.getItem('nostr_active_method') || null;
        this.userPubkey = localStorage.getItem('nostr_user_pubkey') || null;
    }
    _buildNip55Callback(kind, extraQuery = '') {
    const baseUrl = `${window.location.origin}${window.location.pathname}`;
    const sep = extraQuery ? `&${extraQuery}` : '';
    return encodeURIComponent(`${baseUrl}?nostr_callback=${kind}${sep}&result=`);
    }
    

    // --- 1. NIP-07 (Estensione Browser) ---
    async connectNip07() {
        if (!window.nostr) {
            throw new Error("Estensione NIP-07 non trovata.");
        }
        const pubkey = await window.nostr.getPublicKey();
        this.userPubkey = pubkey;
        this.activeMethod = 'NIP-07';
        localStorage.setItem('nostr_user_pubkey', pubkey);
        localStorage.setItem('nostr_active_method', 'NIP-07');
        return pubkey;
    }

    // --- 2. NIP-55 (Amber Android) ---
    connectNip55() {
    this.activeMethod = 'NIP-55';
    localStorage.setItem('nostr_active_method', 'NIP-55');

    const callbackUrl = this._buildNip55Callback('nip55_login');
    const intentUrl = `nostrsigner:?type=get_public_key&callbackUrl=${callbackUrl}`;
    window.location.href = intentUrl;
    }

    // --- 3. NIP-46 (NostrConnect / QR) ---
    async connectNip46(qrContainerElement, onConnected) {
    this.activeMethod = 'NostrConnect';
    localStorage.setItem('nostr_active_method', 'NostrConnect');
    
    if (qrContainerElement) {
        qrContainerElement.innerHTML = '';
        const canvas = document.createElement('canvas');
        qrContainerElement.appendChild(canvas);

        const clientSecretKey = generateSecretKey();
        const clientPubkey = getPublicKey(clientSecretKey);
        const primaryRelay = this.defaultRelays[0];
        const secret = Math.random().toString(36).substring(2, 10);
        
        const nostrConnectUri = `nostrconnect://${clientPubkey}?relay=${encodeURIComponent(primaryRelay)}&secret=${secret}&name=${encodeURIComponent("Publisher Studio")}`;

        QRCode.toCanvas(canvas, nostrConnectUri, {
            width: 200,
            margin: 2,
            color: { dark: '#000000', light: '#ffffff' }
        }, (error) => {
            if (error) console.error("Errore generazione QR:", error);
        });

        const pool = new SimplePool();

        return new Promise((resolve, reject) => {
            let sub = null;
            let rpcSub = null;
            let connected = false;

            // Timeout di sicurezza (es. 60 secondi per permettere all'utente di inquadrare il QR)
            const timeout = setTimeout(() => {
                if (sub) sub.close();
                if (rpcSub) rpcSub.close();
                pool.close(this.defaultRelays);
                reject(new Error("Timeout: tempo scaduto per la connessione NostrConnect. Riprova."));
            }, 60000);

            try {
                sub = pool.subscribeMany(
                    this.defaultRelays,
                    [{ kinds: [NostrConnectKind], '#p': [clientPubkey] }],
                    {
                        onevent: async (event) => {
                            try {
                                const conversationKey = nip44.getConversationKey(clientSecretKey, event.pubkey);
                                const decrypted = nip44.decrypt(event.content, conversationKey);
                                const response = JSON.parse(decrypted);

                                // Se la connessione è accettata (ack o secret)
                                if (response.result === secret || response.result === 'ack') {
                                    if (connected) return; // Evita doppi trigger
                                    connected = true;
                                    sub.close();
                                    
                                    const remotePubkey = event.pubkey; // Il Bunker

                                    // Inviamo la richiesta RPC per avere la REALE userPubkey
                                    const rpcId = 'pubkey-' + Math.random().toString(36).substring(7);
                                    const payload = JSON.stringify({ id: rpcId, method: 'get_public_key', params: [] });
                                    const encryptedPayload = nip44.encrypt(payload, conversationKey);

                                    const ev = finalizeEvent({
                                        kind: NostrConnectKind,
                                        tags: [['p', remotePubkey]],
                                        content: encryptedPayload,
                                        created_at: Math.floor(Date.now() / 1000)
                                    }, clientSecretKey);

                                    // Sottoscriviamo la risposta al comando get_public_key
                                    rpcSub = pool.subscribeMany(
                                        this.defaultRelays,
                                        [{ kinds: [NostrConnectKind], authors: [remotePubkey], '#p': [clientPubkey] }],
                                        {
                                            onevent: async (pubkeyEvent) => {
                                                try {
                                                    const decPubkeyResp = nip44.decrypt(pubkeyEvent.content, conversationKey);
                                                    const rpcResp = JSON.parse(decPubkeyResp);

                                                    if (rpcResp.id === rpcId) {
                                                        clearTimeout(timeout);
                                                        rpcSub.close();
                                                        pool.close(this.defaultRelays);

                                                        if (rpcResp.error) {
                                                            reject(new Error(rpcResp.error));
                                                            return;
                                                        }

                                                        if (rpcResp.result) {
                                                            this.userPubkey = rpcResp.result; 
                                                            
                                                            localStorage.setItem('nostr_user_pubkey', this.userPubkey);
                                                            localStorage.setItem('nostr_active_session', JSON.stringify({
                                                                relays: this.defaultRelays,
                                                                clientSecretKeyHex: Array.from(clientSecretKey),
                                                                remotePubkey: remotePubkey
                                                            }));

                                                            if (onConnected) onConnected(this.userPubkey);
                                                            resolve(this.userPubkey);
                                                        }
                                                    }
                                                } catch (e) {
                                                    console.warn("Errore parsing get_public_key:", e);
                                                }
                                            }
                                        }
                                    );

                                    // Pubblica la richiesta di get_public_key gestendo eventuali errori di rete
                                    Promise.any(pool.publish(this.defaultRelays, ev)).catch(err => {
                                        clearTimeout(timeout);
                                        if (rpcSub) rpcSub.close();
                                        pool.close(this.defaultRelays);
                                        reject(new Error("Impossibile inviare la richiesta get_public_key ai relay: " + err.message));
                                    });
                                }
                            } catch (err) {
                                console.warn("Errore elaborazione evento NIP-46:", err);
                            }
                        },
                        onclose: () => {
                            if (!connected) {
                                clearTimeout(timeout);
                                reject(new Error("La connessione NostrConnect è stata chiusa dai relay."));
                            }
                        }
                    }
                );
            } catch (err) {
                clearTimeout(timeout);
                pool.close(this.defaultRelays);
                reject(err);
            }
        });
    }
}
 // --- 4. FIRMA EVENTO UNIFICATA (NIP-07, NIP-55, NIP-46) ---
    async signEvent(unsignedEvent) {
        if (!this.activeMethod) {
            throw new Error("No active signing method. Please connect first.");
        }

        // Metodo 1: NIP-07 (Estensione)
        if (this.activeMethod === 'NIP-07') {
            if (!window.nostr) throw new Error("NIP-07 extension not found.");
            if (!unsignedEvent.pubkey && this.userPubkey) {
                unsignedEvent.pubkey = this.userPubkey;
            }
            return await window.nostr.signEvent(unsignedEvent);
        }

        // Metodo 2: NIP-55 (Amber Android - Richiede redirect)
        if (this.activeMethod === 'NIP-55') {
            const unsigned = {
                ...unsignedEvent,
                pubkey: unsignedEvent.pubkey || this.userPubkey
            };
            const eventJson = JSON.stringify(unsigned);
            const reqId = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
        
            sessionStorage.setItem('nostr_pending_event', eventJson);
            sessionStorage.setItem('nostr_pending_sign_req', reqId);
        
            const callbackUrl = this._buildNip55Callback('nip55_sign', `req=${encodeURIComponent(reqId)}`);
            const params = new URLSearchParams({
                type: 'sign_event',
                compressionType: 'none',
                returnType: 'event',
                callbackUrl: decodeURIComponent(callbackUrl)
            });
            if (this.userPubkey) {
                params.set('current_user', this.userPubkey);
            }
        
            const intentUrl = `nostrsigner:${encodeURIComponent(eventJson)}?${params.toString()}`;
            window.location.href = intentUrl;
            return new Promise(() => {});
        }

        // Metodo 3: NIP-46 (NostrConnect / Bunker)
     if (this.activeMethod === 'NostrConnect') {
    
    if (!this.activeSession || !this.activeSession.clientSecretKey) {
        const savedStr = localStorage.getItem('nostr_active_session');
        const saved = JSON.parse(savedStr || 'null');
        
        if (!saved) {
            throw new Error("NostrConnect session not found in localStorage.");
        }
        
        let rawKey = saved.clientSecretKeyHex || saved.clientSessionKey || saved.clientSecretKey;
        
        if (!rawKey) {
            throw new Error("The client key is missing, it was not found in the saved session.");
        }

        let secretKeyBytes;
        if (Array.isArray(rawKey)) {
            secretKeyBytes = new Uint8Array(rawKey);
        } else if (typeof rawKey === 'string') {
            secretKeyBytes = hexToBytes(rawKey); 
        } else if (rawKey instanceof Uint8Array) {
            secretKeyBytes = rawKey;
        } else {
            secretKeyBytes = new Uint8Array(Object.values(rawKey));
        }

        this.activeSession = {
            relays: saved.relays || this.defaultRelays,
            clientSecretKey: secretKeyBytes,
            remotePubkey: saved.remotePubkey
        };
    }

    const pool = new SimplePool();
    const clientSecretKey = this.activeSession.clientSecretKey;
    const remotePubkey = this.activeSession.remotePubkey;

    if (!clientSecretKey || clientSecretKey.length !== 32) {
        throw new Error(`Client Secret Key is invalid or of the wrong length (${clientSecretKey ? clientSecretKey.length : 'undefined'}). Esegui il reset della sessione.`);
    }

    const conversationKey = nip44.getConversationKey(clientSecretKey, remotePubkey);
    
    if (!unsignedEvent.pubkey && this.userPubkey) {
        unsignedEvent.pubkey = this.userPubkey;
    }

    const id = 'sign-' + Math.random().toString(36).substring(7);
    const payload = JSON.stringify({ id, method: 'sign_event', params: [JSON.stringify(unsignedEvent)] });
    const encrypted = nip44.encrypt(payload, conversationKey);

    const ev = finalizeEvent({
        kind: NostrConnectKind,
        tags: [['p', remotePubkey]],
        content: encrypted,
        created_at: Math.floor(Date.now() / 1000)
    }, clientSecretKey);

    return new Promise((resolve, reject) => {
        let sub = null;

        const timeout = setTimeout(() => {
            if (sub) sub.close();
            pool.close(this.activeSession.relays);
            reject(new Error("Timeout: the Bunker did not respond to the signature request in time."));
        }, 30000);

        try {
            sub = pool.subscribeMany(
                this.activeSession.relays,
                [{ 
                    kinds: [NostrConnectKind], 
                    authors: [remotePubkey], 
                    '#p': [getPublicKey(clientSecretKey)], 
                    limit: 1 
                }],
                {
                    onevent: (event) => {
                        try {
                            const decryptedResp = nip44.decrypt(event.content, conversationKey);
                            const response = JSON.parse(decryptedResp);
                            if (response.id === id) {
                                clearTimeout(timeout);
                                sub.close();
                                pool.close(this.activeSession.relays);
                                
                                if (response.error) {
                                    reject(new Error(response.error));
                                } else {
                                    resolve(JSON.parse(response.result));
                                }
                            }
                        } catch (e) {
                            console.warn("Error parsing NIP-46 signature response:", e);
                        }
                    }
                }
            );

            Promise.any(pool.publish(this.activeSession.relays, ev)).catch(err => {
                clearTimeout(timeout);
                if (sub) sub.close();
                pool.close(this.activeSession.relays);
                reject(new Error("Unable to publish the signature request to the relays: " + err.message));
            });

        } catch (err) {
            clearTimeout(timeout);
            if (sub) sub.close();
            pool.close(this.activeSession.relays);
            reject(err);
        }
    });
}
    }


    handleCallback(onLoginSuccess, onSignSuccess) {
    const search = window.location.search || '';
    const urlParams = new URLSearchParams(search);
    let callbackType = urlParams.get('nostr_callback') || urlParams.get('nostr-callback');
    let pubkey = urlParams.get('pubkey') || urlParams.get('result');
    const error = urlParams.get('error');

    if (callbackType && callbackType.startsWith('nip55_login') && callbackType !== 'nip55_login') {
        pubkey = callbackType.slice('nip55_login'.length);
        callbackType = 'nip55_login';
    }

    if (!callbackType) {
        const match = search.match(/[?&]nostr[_-]callback=nip55_login([0-9a-fA-F]{64})/);
        if (match) {
            callbackType = 'nip55_login';
            pubkey = match[1];
        }
    }

    if (callbackType === 'nip55_login') {
        window.history.replaceState({}, '', window.location.pathname);

        if (pubkey) {
            this.userPubkey = pubkey;
            this.activeMethod = 'NIP-55';
            localStorage.setItem('nostr_user_pubkey', pubkey);
            localStorage.setItem('nostr_active_method', 'NIP-55');
            if (onLoginSuccess) onLoginSuccess('NIP-55', pubkey);
        } else if (error && onLoginSuccess) {
            onLoginSuccess('NIP-55', null, new Error(error));
        }
        return;
    }

    if (callbackType === 'nip55_sign') {
    const rawEvent = urlParams.get('event');
    const rawResult = urlParams.get('result') || urlParams.get('signature');
    const reqId = urlParams.get('req');
    const expectedReq = sessionStorage.getItem('nostr_pending_sign_req');
    const pendingJson = sessionStorage.getItem('nostr_pending_event');

    sessionStorage.removeItem('nostr_pending_event');
    sessionStorage.removeItem('nostr_pending_sign_req');
    window.history.replaceState({}, '', window.location.pathname);

    if (expectedReq && reqId && reqId !== expectedReq) {
        if (onSignSuccess) onSignSuccess(null, new Error('Callback NIP-55 non corrispondente alla richiesta.'));
        return;
    }

    if (rawResult && rawResult.startsWith('Signer1')) {
        if (onSignSuccess) onSignSuccess(null, new Error('Risposta NIP-55 compressa (gzip) non supportata dal client.'));
        return;
    }

    try {
        if (rawEvent) {
            const signedEvent = JSON.parse(rawEvent.startsWith('{') ? rawEvent : decodeURIComponent(rawEvent));
            if (onSignSuccess) onSignSuccess(signedEvent);
            return;
        }
        if (rawResult && rawResult.trim().startsWith('{')) {
            const signedEvent = JSON.parse(rawResult);
            if (onSignSuccess) onSignSuccess(signedEvent);
            return;
        }
        if (rawResult && pendingJson) {
            const unsigned = JSON.parse(pendingJson);
            const signedEvent = {
                ...unsigned,
                pubkey: unsigned.pubkey || this.userPubkey,
                sig: rawResult.trim()
            };
            if (onSignSuccess) onSignSuccess(signedEvent);
            return;
        }
    } catch (e) {
        if (onSignSuccess) onSignSuccess(null, e);
        return;
    }

    if (error && onSignSuccess) {
        onSignSuccess(null, new Error(error));
    }
}

}

    // --- Logout ---
    logout() {
        localStorage.removeItem('nostr_active_session');
        localStorage.removeItem('nostr_active_method');
        localStorage.removeItem('nostr_user_pubkey');
        this.activeSession = null;
        this.activeMethod = null;
        this.userPubkey = null;
    }
}
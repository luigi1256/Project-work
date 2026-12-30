import {
    generateSecretKey,
    getPublicKey,
    SimplePool,
    nip44,
    finalizeEvent
} from 'https://esm.sh/nostr-tools@2.10.3';

const NOSTR_CONNECT_KIND = 24133;

function hexToBytes(hex) {
    const bytes = new Uint8Array(hex.length / 2);
    for (let i = 0; i < bytes.length; i++) {
        bytes[i] = parseInt(hex.substr(i * 2, 2), 16);
    }
    return bytes;
}

function getNip46Session(signer) {
    let session = signer.activeSession;
    if (!session || !session.clientSecretKey) {
        const saved = JSON.parse(localStorage.getItem('nostr_active_session') || 'null');
        if (!saved) throw new Error('Sessione NostrConnect non trovata.');

        const rawKey = saved.clientSecretKeyHex || saved.clientSessionKey || saved.clientSecretKey;
        if (!rawKey) throw new Error('Chiave client NostrConnect mancante.');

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

        session = {
            relays: saved.relays || signer.defaultRelays,
            clientSecretKey: secretKeyBytes,
            remotePubkey: saved.remotePubkey
        };
        signer.activeSession = session;
    }

    if (!session.clientSecretKey || session.clientSecretKey.length !== 32) {
        throw new Error('Client Secret Key NostrConnect non valida.');
    }
    return session;
}

async function nip46Rpc(signer, method, params, timeoutMs = 30000) {
    const session = getNip46Session(signer);
    const pool = new SimplePool();
    const clientSecretKey = session.clientSecretKey;
    const clientPubkey = getPublicKey(clientSecretKey);
    const remotePubkey = session.remotePubkey;
    const relays = session.relays || signer.defaultRelays;

    const conversationKey = nip44.getConversationKey(clientSecretKey, remotePubkey);
    const rpcId = `enc-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    const encryptedPayload = nip44.encrypt(
        JSON.stringify({ id: rpcId, method, params }),
        conversationKey
    );

    const requestEvent = finalizeEvent({
        kind: NOSTR_CONNECT_KIND,
        tags: [['p', remotePubkey]],
        content: encryptedPayload,
        created_at: Math.floor(Date.now() / 1000)
    }, clientSecretKey);

    return new Promise((resolve, reject) => {
        let sub = null;
        const timer = setTimeout(() => {
            if (sub) sub.close();
            pool.close(relays);
            reject(new Error(`Timeout RPC NIP-46 (${method}).`));
        }, timeoutMs);

        try {
            sub = pool.subscribeMany(
                relays,
                [{ kinds: [NOSTR_CONNECT_KIND], authors: [remotePubkey], '#p': [clientPubkey], limit: 1 }],
                {
                    onevent: (event) => {
                        try {
                            const decrypted = nip44.decrypt(event.content, conversationKey);
                            const resp = JSON.parse(decrypted);
                            if (resp.id !== rpcId) return;

                            clearTimeout(timer);
                            sub.close();
                            pool.close(relays);

                            if (resp.error) reject(new Error(resp.error));
                            else resolve(resp.result);
                        } catch (err) {
                            console.warn('Errore parsing risposta NIP-46:', err);
                        }
                    }
                }
            );

            Promise.any(pool.publish(relays, requestEvent)).catch((err) => {
                clearTimeout(timer);
                if (sub) sub.close();
                pool.close(relays);
                reject(new Error(`Invio RPC NIP-46 fallito: ${err.message}`));
            });
        } catch (err) {
            clearTimeout(timer);
            pool.close(relays);
            reject(err);
        }
    });
}

function startNip55Crypt(signer, type, value, extraMeta = {}) {
    if (!signer.userPubkey) throw new Error('Pubkey mancante per NIP-55.');
    const reqId = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    sessionStorage.setItem('nostr_pending_crypt_req', JSON.stringify({ reqId, type, ...extraMeta }));

    const callbackUrl = `${window.location.origin}${window.location.pathname}?nostr_callback=nip55_crypt&req=${encodeURIComponent(reqId)}&result=`;
    const params = new URLSearchParams({
        type,
        pubKey: signer.userPubkey,
        current_user: signer.userPubkey,
        callbackUrl
    });

    const intentUrl = `nostrsigner:${encodeURIComponent(value)}?${params.toString()}`;
    window.location.href = intentUrl;
    return new Promise(() => {});
}

export class NostrEncryption {
    constructor(signer) {
        this.signer = signer;
    }

    async encryptSelf(plaintext) {
        const s = this.signer;
        if (!s.activeMethod || !s.userPubkey) {
            throw new Error('Signer non connesso.');
        }

        if (s.activeMethod === 'NIP-07') {
            if (!window.nostr?.nip44?.encrypt) {
                throw new Error('Estensione NIP-07 senza supporto nip44.encrypt.');
            }
            return await window.nostr.nip44.encrypt(s.userPubkey, plaintext);
        }

        if (s.activeMethod === 'NostrConnect') {
            return await nip46Rpc(s, 'nip44_encrypt', [s.userPubkey, plaintext]);
        }

        if (s.activeMethod === 'NIP-55') {
            return await startNip55Crypt(s, 'nip44_encrypt', plaintext);
        }

        throw new Error(`Metodo di cifratura non supportato: ${s.activeMethod}`);
    }

    async decryptSelf(ciphertext) {
        const s = this.signer;
        if (!s.activeMethod || !s.userPubkey) {
            throw new Error('Signer non connesso.');
        }

        if (s.activeMethod === 'NIP-07') {
            if (!window.nostr?.nip44?.decrypt) {
                throw new Error('Estensione NIP-07 senza supporto nip44.decrypt.');
            }
            return await window.nostr.nip44.decrypt(s.userPubkey, ciphertext);
        }

        if (s.activeMethod === 'NostrConnect') {
            return await nip46Rpc(s, 'nip44_decrypt', [s.userPubkey, ciphertext]);
        }

        if (s.activeMethod === 'NIP-55') {
            return await startNip55Crypt(s, 'nip44_decrypt', ciphertext);
        }

        throw new Error(`Metodo di decifratura non supportato: ${s.activeMethod}`);
    }

    // Helper per script/test con chiave privata locale (non per uso con signer remoto)
    static encryptWithSecretKey(secretKeyHexOrBytes, targetPubkey, plaintext) {
        const sk = typeof secretKeyHexOrBytes === 'string'
            ? hexToBytes(secretKeyHexOrBytes)
            : secretKeyHexOrBytes;
        const key = nip44.getConversationKey(sk, targetPubkey);
        return nip44.encrypt(plaintext, key);
    }

    static decryptWithSecretKey(secretKeyHexOrBytes, targetPubkey, ciphertext) {
        const sk = typeof secretKeyHexOrBytes === 'string'
            ? hexToBytes(secretKeyHexOrBytes)
            : secretKeyHexOrBytes;
        const key = nip44.getConversationKey(sk, targetPubkey);
        return nip44.decrypt(ciphertext, key);
    }

    static handleNip55CryptCallback(onResult) {
        const urlParams = new URLSearchParams(window.location.search || '');
        if (urlParams.get('nostr_callback') !== 'nip55_crypt') return false;

        const reqId = urlParams.get('req');
        const result = urlParams.get('result') || urlParams.get('ciphertext') || '';
        const error = urlParams.get('error');
        const pendingRaw = sessionStorage.getItem('nostr_pending_crypt_req');
        sessionStorage.removeItem('nostr_pending_crypt_req');
        window.history.replaceState({}, '', window.location.pathname);

        const pending = pendingRaw ? JSON.parse(pendingRaw) : null;
        if (pending && reqId && pending.reqId !== reqId) {
            onResult?.(null, new Error('Callback NIP-55 cifratura non corrispondente.'));
            return true;
        }
        if (error) {
            onResult?.(null, new Error(error));
            return true;
        }
        onResult?.(result, null, pending);
        return true;
    }
}
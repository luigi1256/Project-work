import { NostrSignerManager } from './nostr-signer_manager.js';


export class HeaderUI {
    constructor() {
        this.signerManager = new NostrSignerManager();
        
        // Elementi DOM dell'Header
        this.menuBtn = document.getElementById('btn-connect-menu');
        this.menuBox = document.getElementById('signer-menu-box');
        this.statusEl = document.getElementById('user-status');
        this.btnLogout = document.getElementById('btn-logout');
        this.qrBox = document.getElementById('qr-box');
        this.qrDiv = document.getElementById('qrcode');
        this.btnCloseQr = document.getElementById('btn-close-qr');

        this.initEvents();
        this.checkSession();
    }

    initEvents() {
        // Toggle menu a tendina "Connetti ▼"
        if (this.menuBtn && this.menuBox) {
            this.menuBtn.addEventListener('click', (e) => {
                e.stopPropagation();
                this.menuBox.style.display = this.menuBox.style.display === 'block' ? 'none' : 'block';
            });
            window.addEventListener('click', () => {
                if (this.menuBox) this.menuBox.style.display = 'none';
            });
        }

        // Chiusura QR box
        if (this.btnCloseQr && this.qrBox) {
            this.btnCloseQr.addEventListener('click', () => {
                this.qrBox.style.display = 'none';
                if (this.statusEl) this.statusEl.textContent = "🔐 Non Connesso";
            });
        }

        // Logout
        if (this.btnLogout) {
            this.btnLogout.addEventListener('click', () => {
                this.signerManager.logout();
                this.updateUIState(null, null);
                window.location.reload();
            });
        }

        // Bottoni di connessione nel menu
        const btnNip07 = document.getElementById('btn-nip07');
        if (btnNip07) {
            btnNip07.addEventListener('click', async () => {
                if (this.menuBox) this.menuBox.style.display = 'none';
                try {
                    const pubkey = await this.signerManager.connectNip07();
                    this.updateUIState('NIP-07', pubkey);
                } catch (err) {
                    alert("Estensione NIP-07 non trovata o rifiutata.");
                }
            });
        }

        const btnNip55 = document.getElementById('btn-nip55');
        if (btnNip55) {
            btnNip55.addEventListener('click', () => {
                if (this.menuBox) this.menuBox.style.display = 'none';
                try {
                    this.signerManager.connectNip55();
                } catch (err) {
                    alert("Errore avvio Amber: " + err.message);
                }
            });
        }

        const btnNip46 = document.getElementById('btn-nip46');
        if (btnNip46) {
            btnNip46.addEventListener('click', async () => {
                if (this.menuBox) this.menuBox.style.display = 'none';
                if (this.qrBox) {
                    this.qrBox.style.display = 'block';
                    if (this.statusEl) this.statusEl.textContent = "In attesa di NostrConnect...";
                    try {
                        await this.signerManager.connectNip46(this.qrDiv, (pubkey) => {
                            this.updateUIState('NostrConnect', pubkey);
                            this.qrBox.style.display = 'none';
                        });
                    } catch (err) {
                        alert("Errore NostrConnect: " + err.message);
                        this.qrBox.style.display = 'none';
                    }
                }
            });
        }
    }

    checkSession() {
        // Callback per Amber (NIP-55)
        this.signerManager.handleCallback(
            (method, pubkey, err) => {
                if (pubkey) this.updateUIState(method, pubkey);
                else if (err) alert("Errore login NIP-55: " + err.message);
            }
        );

        // Controllo sessione esistente
        if (this.signerManager.userPubkey && this.signerManager.activeMethod) {
            this.updateUIState(this.signerManager.activeMethod, this.signerManager.userPubkey);
        }
    }

    updateUIState(method, pubkey) {
        if (pubkey) {
            if (this.statusEl) this.statusEl.textContent = `🟢 Connesso (${method}: ${pubkey.substring(0, 6)}...)`;
            if (this.menuBtn) this.menuBtn.textContent = "🔓 Connesso";
            if (this.btnLogout) this.btnLogout.style.display = 'block';
        } else {
            if (this.statusEl) this.statusEl.textContent = "🔐 Non Connesso";
            if (this.menuBtn) this.menuBtn.textContent = "Connetti ▼";
            if (this.btnLogout) this.btnLogout.style.display = 'none';
        }
    }
}
import { NostrSignerManager } from '../nostr-signer_manager.js';
import { userPubkey } from './shared.js';

export function initHeader() {
    const signerManager = new NostrSignerManager();   
    const qrBox = document.getElementById('qr-box');                                    
    const qrDiv = document.getElementById('qrcode');                                    
    const menuBtn = document.getElementById('btn-connect-menu');                        
    const menuBox = document.getElementById('signer-menu-box');                         
    const statusEl = document.getElementById('user-status');                            
    const btnLogout = document.getElementById('btn-logout');                            
    const { onSignSuccess } = options;
    
    if (!menuBtn) return;

    menuBtn.addEventListener('click', (e) => {                                     
      e.stopPropagation();                                                         
      menuBox.style.display = menuBox.style.display === 'block' ? 'none' : 'block';    
    });                                                                            

    window.addEventListener('click', () => {                                            
      if (menuBox) menuBox.style.display = 'none';                                     
    });                                                                            

    // Funzione aggiornamento UI
    function updateUIState(method, pubkey) {                                            
      if (pubkey) {                
        signerManager.userPubkey=pubkey                                                   
        statusEl.textContent = `🟢 Connected (${method}: ${pubkey.substring(0, 6)}...)`;
        menuBtn.textContent = "🔓 Connected";                                        
        btnLogout.style.display = 'block';                                            
      } else {                                                                    
        statusEl.textContent = "🔐 Not Connected";                                      
        menuBtn.textContent = "Connect ▼";                                        
        btnLogout.style.display = 'none';                                            
        if (qrBox) qrBox.style.display = 'none';                                       
      }                                                                             
    }                                                                       

    signerManager.handleCallback(
        (method, pubkey, err) => {
            if (pubkey) updateUIState(method, pubkey);
            else if (err) alert("Errore login NIP-55: " + err.message);
        },
        (signedEvent, err) => {
            if (err) {
                alert("Errore firma NIP-55: " + err.message);
                return;
            }
            if (signedEvent) {
                try {
                    localStorage.setItem('nostr_pending_signed_event', JSON.stringify(signedEvent));
                } catch (_) {}
                if (typeof onSignSuccess === 'function') {
                    onSignSuccess(signedEvent);
                }
                window.dispatchEvent(new CustomEvent('nostr:nip55-signed', { detail: signedEvent }));
            }
        }
    );                      

    if (signerManager.userPubkey && signerManager.activeMethod) {                    
        updateUIState(signerManager.activeMethod, signerManager.userPubkey);        
    }                                                                            

    // Bottoni di login
    document.getElementById('btn-nip07')?.addEventListener('click', async () => {         
      menuBox.style.display = 'none';                                                  
      try {                                                                             
        const pubkey = await signerManager.connectNip07();                              
        updateUIState('NIP-07', pubkey);                                                
      } catch (err) {                                                                   
        alert("Estensione NIP-07 non trovata o rifiutata.");                          
      }                                                                                 
    });                                                                                 

    document.getElementById('btn-nip55')?.addEventListener('click', () => {              
      menuBox.style.display = 'none';                                                  
      try {                                                                             
        signerManager.connectNip55();                                                   
      } catch (err) {                                                                   
        alert("Errore avvio Amber: " + err.message);                                    
      }                                                                                 
    });                                                                                 

    document.getElementById('btn-nip46')?.addEventListener('click', async () => {         
      menuBox.style.display = 'none';                                                  
      if (qrBox) {                                                                     
        qrBox.style.display = 'block';                                                 
        statusEl.textContent = "In attesa di NostrConnect...";                         
        try {                                                                           
          await signerManager.connectNip46(qrDiv, (pubkey) => {
            updateUIState('NostrConnect', pubkey);                                      
            if (qrBox) qrBox.style.display = 'none';                                    
          });                                                                           
        } catch (err) {                                                                 
          alert("Errore NostrConnect: " + err.message);                                 
          if (qrBox) qrBox.style.display = 'none';                                      
        }                                                                               
      }                                                                                 
    });                                                                                 

    document.getElementById('btn-logout')?.addEventListener('click', () => {
      signerManager.logout();                                                           
      updateUIState(null, null);                                                        
    });                                                                                

    document.getElementById('btn-close-qr')?.addEventListener('click', () => {   
      if (qrBox) qrBox.style.display = 'none';                                         
      statusEl.textContent = "🔐 Non Connesso";                                        
    });
}
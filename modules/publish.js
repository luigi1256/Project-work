import { NostrSignerManager } from '../nostr-signer_manager.js';

export function pubeditor(){
  const signerManager = new NostrSignerManager();
  const btnsign= document.getElementById('btn-sign');                   
  const btnPublish = document.getElementById('btn-publish');
}      

  function parseContentAndBuildTags(content) {                          
    const tags = [];                                                    
                                                                        
                                                                        
    const hashtagRegex = /#([a-zA-Z0-9_]+)/g;                           
    let match;                                                          
    while ((match = hashtagRegex.exec(content)) !== null) {             
      const hashtag = match[1];                                         
      if (!tags.some(t => t[0] === 't' && t[1] === hashtag)) {          
        tags.push(['t', hashtag]);                                      
      }                                                                 
    }                                                                   
                                                                        
                                                                        
    const urlRegex = /(https?:\/\/[^\s]+)/g;                            
    while ((match = urlRegex.exec(content)) !== null) {                 
      const url = match[1];                                             
      if (!tags.some(t => t[0] === 'r' && t[1] === url)) {              
        tags.push(['r', url]);                                          
      }                                                                 
    }                                                                   
                                                                        
                                                                        
    const noteIdRegex = /\b([0-9a-f]{64}|note1[ac-hj-np-z0-9]{38,})\b/g;
    while ((match = noteIdRegex.exec(content)) !== null) {              
      const eventId = match[1];                                         
      if (!tags.some(t => t[0] === 'q' && t[1] === eventId)) {          
        tags.push(['q', eventId, relayUrls[0] || '']);                  
      }                                                                 
    }                                                                   
                                                                        
                                                                        
    return tags;                                                        
  }                                                                     

function createnotetemplate() {                                                        
    const contentField = document.getElementById('note-content');              
    const content = contentField.value.trim();                                 
    if (!content) {                                                            
      alert("Scrivi qualcosa nella nota!");                                    
      return;                                                                  
    }                                                                          
    const extractedTags = parseContentAndBuildTags(content);                   
    const noteEvent = {                                                        
      kind: 1,                                                                 
      content: content,                                                        
      tags: extractedTags,                                                     
      created_at: Math.floor(Date.now() / 1000)                                
    };                                                                         
    const outputElement = document.getElementById('output');                   
    if (outputElement) {                                                       
      outputElement.textContent = JSON.stringify(noteEvent, null, 2);          
    }                                                                          
contentField.value = '';                                                       
return noteEvent;                                                              
};                                                                             


document.getElementById('btn-sign').addEventListener('click', async () => {                    
  try {                                                                                          
    const unsignedEvent = createnotetemplate();                                                          
    if (!unsignedEvent) return;                                                                  
                                                                                                 
    signedEvent = await signerManager.signEvent(unsignedEvent);                                  
    if (signedEvent) {                                                                           
        document.getElementById('output').textContent = JSON.stringify(signedEvent, null, 2);    
        document.getElementById('btn-sign').classList.remove('active');                          
        document.getElementById('btn-publish').disabled = false;                                 
        alert("Nota firmata localmente con successo!");                                          
    }                                                                                            
  } catch (e) {                                                                                  
    console.error(e);                                                                            
    alert("Errore nella firma");                                                                 
  }                                                                                              
});                                                                                              



document.getElementById('btn-sign').addEventListener('click', async () => {                
  try {                                                                                      
    const unsignedEvent = createnotetemplate();                                                      
    if (!unsignedEvent) return;                                                              
                                                                                             
    signedEvent = await signerManager.signEvent(unsignedEvent);                              
    if (signedEvent) {                                                                       
        document.getElementById('output').textContent = JSON.stringify(signedEvent, null, 2);
        document.getElementById('btn-sign').classList.remove('active');                      
        document.getElementById('btn-publish').disabled = false;                             
        alert("Nota firmata localmente con successo!");                                      
    }                                                                                        
  } catch (e) {                                                                              
    console.error(e);                                                                        
    alert("Errore nella firma");                                                             
  }                                                                                          
});                                                                                          
                                                                                             
  document.getElementById('btn-publish').addEventListener('click', async () => {             
                                                                                             
    try {                                                                                    
      if (!signedEvent){                                                                     
         alert("Nessun evento firmato da inviare.");                                         
         return;                                                                             
      }                                                                                      
        const results= await publishEventToRelays(signedEvent)                               
        const successCount = results.filter(r => r.success).length;                          
        if (successCount > 0) {                                                              
          alert(`Nota pubblicata con successo su ${successCount} relay!`);                   
        } else {                                                                             
          alert("Nessun relay ha accettato. Controlla la console.");                         
        }                                                                                    
      } catch (err) {                                                                        
        console.error("Errore durante la pubblicazione:", err);                              
        alert("Errore di connessione ai relay.");                                            
      } finally {                                                                            
        btnPublish.disabled = false;                                                         
        clearInput();                                                                        
        btnPublish.textContent = "3️⃣ Invia ai Relay";                                         
      }                                                                                      
    });                                                                                      
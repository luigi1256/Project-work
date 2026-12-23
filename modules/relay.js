
export async function handleFetchNip65(event, { getUserPubkey, fetchKind10002, parseRelayList, setRelayUrls, onRelayUpdated }) {
  const btn = event.currentTarget;
  const userPubkey = typeof getUserPubkey === 'function' ? getUserPubkey() : getUserPubkey;
  
  if (!userPubkey) {
    alert("Connettiti prima di importare il tuo NIP-65!");
    return;
  }

  const bootstrap = document.getElementById('bootstrap-relay')?.value || "wss://purplepag.es";    
  btn.innerText = "⏳ Caricamento...";

  try {
    const event10002 = await fetchKind10002(userPubkey, bootstrap);
    if (event10002) {
      const userRelays = parseRelayList(event10002);
      if (userRelays.length > 0) {
        setRelayUrls(userRelays);
        
        if (typeof onRelayUpdated === 'function') onRelayUpdated(userRelays);  
        
        const relayTextArea = document.getElementById('relay-urls');
        if (relayTextArea) relayTextArea.value = userRelays.join('\n');

        alert(`Trovati ${userRelays.length} relay dal tuo NIP-65!`);
      } else {
        alert("L'evento Kind 10002 non contiene relay validi.");
      }
    } else {
      alert("Nessun evento Kind 10002 trovato per questa pubkey sul relay di bootstrap.");
    }
  } catch (e) {
    console.error(e);
    alert("Errore durante la connessione al relay di bootstrap.");
  } finally {
    btn.innerText = "🔄 Mio NIP-65";
  }
}

export async function handleDiscoverRelays(event, { getRelayUrls, setRelayUrls, discoverRelaysFromRelay, renderDiscoveryResults, onRelayUpdated }) {
  const btn = event.currentTarget;
  const currentRelays = typeof getRelayUrls === 'function' ? getRelayUrls() : [];
  const activeRelays = currentRelays.length > 0 ? currentRelays : ["wss://purplepag.es"];    
  const seed = activeRelays[0] || 'wss://purplepag.es';
  
  const resultsContainer = document.getElementById('discovery-results');
  if (resultsContainer) {
    resultsContainer.innerHTML = '<div style="font-size: 0.75em; color: #888; text-align: center; padding: 6px;">🔍 Scansione NIP-65 in corso...</div>';
  }
  
  btn.innerText = "⏳ Scansione...";
  btn.disabled = true;
  
  try {
    const discoveredRelays = await discoverRelaysFromRelay(activeRelays, seed);
    
    if (!discoveredRelays || discoveredRelays.length === 0) {
      if (resultsContainer) {
        resultsContainer.innerHTML = '<div style="font-size: 0.75em; color: #aaa; text-align: center; padding: 6px;">Nessun relay trovato.</div>';
      }
      alert("Nessun relay trovato tramite discovery.");
      return;
    }

    if (resultsContainer && typeof renderDiscoveryResults === 'function') {
      renderDiscoveryResults(resultsContainer, discoveredRelays, (selectedUrl) => {
        let relays = getRelayUrls();
        if (!relays.includes(selectedUrl)) {
          relays.push(selectedUrl);
          setRelayUrls(relays);
          if (typeof onRelayUpdated === 'function') onRelayUpdated(relays);
          alert(`Relay ${selectedUrl} aggiunto con successo!`);
        } else {
          alert("Questo relay è già presente nella lista.");
        }
      });
    }

    alert(`Trovati ${discoveredRelays.length} relay con successo!`);
  } catch (error) {
    console.error("Errore durante il discovery dei relay:", error);
    if (resultsContainer) {
      resultsContainer.innerHTML = '<div style="font-size: 0.75em; color: #ef4444; text-align: center; padding: 6px;">Errore durante la ricerca.</div>';
    }
    alert("Errore durante la ricerca dei relay.");
  } finally {
    btn.innerText = "🔍 Cerca Relay";
    btn.disabled = false;
  }
}
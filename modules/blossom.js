import {queryRelays } from './shared.js';


export async function fetchKind10063(pubkey, relays) {
    console.log(relays)
    const filter = { kinds: [10063], authors: [pubkey], limit: 1 };
    try {
        const events = await queryRelays(relays, filter, { timeoutMs: 3000 });
        if (events && events.length > 0) {
            events.sort((a, b) => b.created_at - a.created_at);
            return events[0];
        }
    } catch (e) {
        console.warn("Impossibile recuperare il Kind 10063:", e);
    }
    return null;
}

export function parseBlossomServers(event10063) {
    if (!event10063 || !event10063.tags) return [];
    const servers = [];
    for (const tag of event10063.tags) {
        if ((tag[0] === 'server') && tag[1]) {
            servers.push(tag[1].replace(/\/$/, ""));
        }
    }
    return servers;
}
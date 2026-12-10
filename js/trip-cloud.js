// Server side of saved trips: account sync and read-only share links.
// Network calls and the merge rule live here so the trip UI stays about UI.
(() => {
  'use strict';
  const SHARE_ID = /^[A-Za-z0-9_-]{11}$/;

  async function request(path, { method = 'GET', body, headers = {}, keepalive = false } = {}) {
    const response = await fetch(path, {
      method,
      credentials: 'same-origin',
      cache: 'no-store',
      keepalive,
      headers: {
        Accept: 'application/json',
        ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
        ...headers
      },
      body: body === undefined ? undefined : JSON.stringify(body)
    });
    let payload = null;
    try { payload = await response.json(); } catch (_) { /* Error pages are not JSON. */ }
    if (!response.ok) {
      const error = new Error(payload?.error || `http_${response.status}`);
      error.status = response.status;
      error.code = payload?.error || null;
      throw error;
    }
    return payload;
  }

  // Per trip, the newer edit wins. Equal versions keep the local copy, which
  // is the same content. A newer deletion on the server removes the trip.
  function merge(localTrips, serverTrips) {
    const server = new Map(serverTrips.map(trip => [trip.id, trip]));
    const merged = [];
    for (const trip of localTrips) {
      const remote = server.get(trip.id);
      server.delete(trip.id);
      if (!remote || remote.updatedAt <= (trip.updatedAt || 0)) merged.push(trip);
      else if (!remote.deleted) merged.push(fromServer(remote));
    }
    for (const remote of server.values()) if (!remote.deleted) merged.push(fromServer(remote));
    return merged;
  }

  function fromServer(trip) {
    return { id: trip.id, name: trip.name, month: trip.month ?? null, sites: trip.sites || [], context: trip.context ?? null, updatedAt: trip.updatedAt };
  }

  const forUpload = trip => ({ id: trip.id, updatedAt: trip.updatedAt || 1, name: trip.name, month: trip.month, sites: trip.sites, context: trip.context, reminder: trip.reminder ?? null });

  window.DiveAtlasTripCloud = {
    merge,
    forUpload,
    isShareId: value => typeof value === 'string' && SHARE_ID.test(value),
    sync: (trips, options = {}) => request('/api/trips/sync', { method: 'POST', body: { trips }, ...options }),
    createShare: body => request('/api/shared-trips', { method: 'POST', body }),
    listShares: () => request('/api/shared-trips'),
    readShare: id => request(`/api/shared-trips/${encodeURIComponent(id)}`),
    deleteShare: (id, deleteToken) => request(`/api/shared-trips/${encodeURIComponent(id)}`, {
      method: 'DELETE',
      headers: deleteToken ? { 'X-Share-Delete-Token': deleteToken } : {}
    })
  };
})();

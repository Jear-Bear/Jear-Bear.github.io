
// Staging only: “Pretend the connection is gone” on the sample desk (desk-sample.js). While it's on, nothing here
// reaches the network, so what opens is what was kept
{
  const net = self.fetch.bind(self); const gone = () => caches.open('desk-pretend').then((c) => c.match('/gone'));
  self.fetch = async (...a) => { if (await gone()) throw new TypeError('No connection (pretend)'); return net(...a); };
  self.addEventListener('message', (e) => { if (e.data && 'gone' in e.data) e.waitUntil(caches.open('desk-pretend').then((c) => (e.data.gone ? c.put('/gone', new Response('yes')) : c.delete('/gone')))); });
}

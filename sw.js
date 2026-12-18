const CACHE='daily-duel-v3.4';
const ASSETS=['./','./index.html','./app.js?v=3.2','./manifest.json','./icon.png','./icon512.png'];
self.addEventListener('install',event=>event.waitUntil((async()=>{const cache=await caches.open(CACHE);await cache.addAll(ASSETS.map(url=>new Request(url,{cache:'reload'})));await self.skipWaiting()})()));
self.addEventListener('activate',event=>event.waitUntil((async()=>{for(const key of await caches.keys()){if(key.startsWith('daily-duel-')&&key!==CACHE)await caches.delete(key)}await self.clients.claim()})()));
self.addEventListener('fetch',event=>{
 const request=event.request,url=new URL(request.url);
 if(request.method!=='GET'||url.origin!==self.location.origin||!url.href.startsWith(self.registration.scope))return;
 event.respondWith((async()=>{try{const response=await fetch(request,{cache:'no-cache'});if(response.ok){const cache=await caches.open(CACHE);await cache.put(request,response.clone())}return response}catch{const cached=await caches.match(request);if(cached)return cached;if(request.mode==='navigate'){const page=await caches.match('./index.html');if(page)return page}return Response.error()}})());
});

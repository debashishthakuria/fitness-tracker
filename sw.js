var PREFIX="byam-";
var CACHE="byam-v7";
var CORE=["./","index.html","day.html","food.html","habits.html","progress.html","rides.html","routine.html","user.html","archive.html","app.js","sync.js","rides.js","style.css","rides.css","manifest.webmanifest","icon-192.png","icon-512.png"];
self.addEventListener("install",function(e){
  e.waitUntil(caches.open(CACHE).then(function(c){return Promise.all(CORE.map(function(u){return c.add(u).catch(function(){});}));}).then(function(){return self.skipWaiting();}));
});
self.addEventListener("activate",function(e){
  e.waitUntil(caches.keys().then(function(ks){return Promise.all(ks.filter(function(k){return k.indexOf(PREFIX)===0&&k!==CACHE;}).map(function(k){return caches.delete(k);}));}).then(function(){return self.clients.claim();}));
});
self.addEventListener("fetch",function(e){
  var r=e.request;
  if(r.method!=="GET"||new URL(r.url).origin!==location.origin)return;
  /* Pages: go to the network, but never make the phone wait more than 1.5s for it. */
  if(r.mode==="navigate"){
    e.respondWith(new Promise(function(resolve){
      var settled=false;
      function settle(v){ if(!settled){ settled=true; resolve(v); } }
      var timer=setTimeout(function(){ caches.match(r).then(function(m){ if(m) settle(m); }); },1500);
      fetch(r).then(function(res){
        clearTimeout(timer);
        if(res&&res.ok){ var cp=res.clone(); caches.open(CACHE).then(function(c){c.put(r,cp);}); }
        settle(res);
      }).catch(function(){
        clearTimeout(timer);
        caches.match(r).then(function(m){ settle(m||caches.match("index.html")); });
      });
    }));
    return;
  }
  /* Everything else: serve from the cache and refresh it in the background. */
  e.respondWith(caches.match(r).then(function(cached){
    var net=fetch(r).then(function(res){
      if(res&&res.ok){ var cp=res.clone(); caches.open(CACHE).then(function(c){c.put(r,cp);}); }
      return res;
    }).catch(function(){ return cached; });
    return cached||net;
  }));
});

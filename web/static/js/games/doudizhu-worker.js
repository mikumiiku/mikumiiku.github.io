'use strict';
importScripts('doudizhu-engine.js' + self.location.search);
self.onmessage = function (event) {
  const {id, view} = event.data;
  try { self.postMessage({id, cards: self.DDZ.choose(view), options: view.player === 0 ? self.DDZ.moves(view.hand, view.target).sort((a,b)=>a.high-b.high) : null}); }
  catch (_) { self.postMessage({id, error: true}); }
};

'use strict';
var version = new URL(self.location.href).search;
importScripts('connect6-engine.js' + version, 'connect6-weights.js' + version, 'connect6-ai.js' + version);
self.onmessage = function (event) {
  var request = event.data;
  try {
    var result = self.Connect6AI.choose(request.moves, request.level);
    self.postMessage({
      game: request.game,
      request: request.request,
      moves: result.moves,
      neural: !!result.neural,
      depth: result.depth
    });
  } catch (e) {
    self.postMessage({ game: request.game, request: request.request, error: '搜索失败' });
  }
};

'use strict';
importScripts('mahjong-engine.js'+self.location.search,'mahjong-ai.js'+self.location.search);
self.onmessage=function(event){try{self.postMessage({id:event.data.id,action:SCMahjongAI.choose(event.data.view)});}catch(error){self.postMessage({id:event.data.id,error:String(error.message||error)});}};

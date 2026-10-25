"""Human wins first; real Workers continue until three winners, including reload."""
import os,json,subprocess,re
from pathlib import Path
from playwright.sync_api import sync_playwright,expect
BASE=os.environ.get('MAHJONG_BASE','http://127.0.0.1:8056')
script="""const E=require('./web/static/js/games/mahjong-engine.js'),A=require('./web/static/js/games/mahjong-ai.js');let s=E.create({},14,0);while(s.phase!=='ended'){let i=E.actor(s),a=A.choose(E.view(s,i));if(!s.winners.length&&i===0&&a.type==='hu'){console.log(JSON.stringify(E.snapshot(s)));process.exit(0);}E.act(s,a);}throw Error('fixture missing');"""
record=json.loads(subprocess.check_output(['node','-e',script],text=True))
with sync_playwright() as p:
 browser=p.chromium.launch(headless=True,args=['--no-sandbox'])
 ctx=browser.new_context(viewport={'width':1440,'height':960},reduced_motion='reduce')
 page=ctx.new_page();errors=[];page.on('pageerror',lambda e:errors.append(str(e)))
 page.goto(BASE+'/game/mahjong')
 page.evaluate('s=>{const d=App.store.load("mahjong","main").data;d.session=s;App.store.save("mahjong","main",d)}',record);page.reload()
 page.evaluate('''()=>{window.observed=[];new MutationObserver(()=>{const d=App.store.load('mahjong','main').data,s=SCMahjong.restore(d.session);observed.push({wins:s.winners.length,wall:s.wall.length,phase:s.phase,result:!document.querySelector('#mj-result').hidden,games:d.stats.games})}).observe(document.querySelector('#mj-game'),{childList:true,subtree:true});}''')
 page.locator('#mj-actions button').filter(has_text=re.compile('自摸|胡牌')).click()
 expect(page.locator('#mj-hu-count')).to_have_text('已胡 1 / 3 家');expect(page.locator('#mj-result')).not_to_be_visible()
 expect(page.locator('#mj-waits')).to_contain_text('继续观战')
 assert page.evaluate('App.store.load("mahjong","main").data.stats.games')==0
 page.locator('#mj-settings').click()
 first=page.evaluate('App.store.load("mahjong","main").data.session');assert first['settled']==False
 page.reload();expect(page.locator('#mj-result')).not_to_be_visible()
 page.evaluate('''()=>{window.observed=[];new MutationObserver(()=>{const d=App.store.load('mahjong','main').data,s=SCMahjong.restore(d.session);observed.push({wins:s.winners.length,wall:s.wall.length,phase:s.phase,result:!document.querySelector('#mj-result').hidden,games:d.stats.games})}).observe(document.querySelector('#mj-game'),{childList:true,subtree:true});}''')
 expect(page.locator('#mj-result')).to_be_visible(timeout=60000)
 observed=page.evaluate('observed');assert any(x['wins']==1 for x in observed);assert any(x['wins']==2 for x in observed)
 assert all(not x['result'] and x['games']==0 for x in observed if x['wins']<3 and x['wall']>0),observed
 final=page.evaluate('SCMahjong.restore(App.store.load("mahjong","main").data.session)')
 assert final['winners']==[0,1,2] and final['ended']=='three'
 expect(page.locator('#mj-result h2')).to_have_text('三家已胡，本局结束')
 assert page.evaluate('App.store.load("mahjong","main").data.stats.games')==1
 page.reload();assert page.evaluate('App.store.load("mahjong","main").data.stats.games')==1
 page.screenshot(path='/tmp/mahjong-immersive/three-winners.png')
 for w,h in [(1866,756),(1280,720),(390,844),(320,640),(844,390),(768,1024)]:
  page.set_viewport_size({'width':w,'height':h})
  assert page.evaluate('''()=>{const p=document.querySelector('.page');return p.scrollHeight<=p.clientHeight+1&&p.scrollWidth<=p.clientWidth+1}'''),(w,h,'result scroll')
  for sel in ['#mj-result','#mj-next','#mj-detail']:
   box=page.locator(sel).bounding_box();assert box['y']>=0 and box['y']+box['height']<=h,(w,h,sel,box)

 assert not errors,errors
 browser.close()
print('PASS human first hu keeps table open; reload resumes; first/second winners do not settle; real Workers reach third hu; settlement counted once')

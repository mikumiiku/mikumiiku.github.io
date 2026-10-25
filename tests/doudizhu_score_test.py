"""Bankroll, opening choices, settlement and failure through the browser."""
import os
from playwright.sync_api import sync_playwright, expect
BASE=os.environ.get('DDZ_BASE','http://127.0.0.1:8056')
KEY='homepage:e1:doudizhu:main'
with sync_playwright() as p:
 browser=p.chromium.launch(args=['--no-sandbox']);page=browser.new_page();errors=[]
 page.on('pageerror',lambda e:errors.append(str(e)))
 page.goto(BASE+'/game/doudizhu')
 def saved():return page.evaluate('(k)=>JSON.parse(localStorage.getItem(k)).d',KEY)
 page.locator('#dd-open-deal').click()
 page.locator('#dd-bid').click();expect(page.locator('#dd-ready')).to_be_visible()
 assert saved()['session']['balance']==3000
 assert saved()['session']['round']['reveals'][0]==5
 page.wait_for_timeout(900);assert saved()['session']['round']['history']==[]
 page.locator('#dd-double').click();page.reload()
 expect(page.locator('#dd-double')).to_have_attribute('aria-pressed','true')
 expect(page.locator('#dd-reveal')).to_be_disabled()
 for width,height in [(320,640),(390,844),(844,390),(1440,900)]:
  page.set_viewport_size({'width':width,'height':height})
  for theme in ['light','dark']:
   page.evaluate('(t)=>App.theme.set(t)',theme)
   expect(page.locator('#dd-ready')).to_be_in_viewport()
   assert page.evaluate('document.documentElement.scrollWidth<=innerWidth')
   page.screenshot(path=f'/tmp/dd-score-{width}-{theme}.png')
 page.locator('#dd-ready').click();assert saved()['session']['round']['phase']=='playing'
 # Seed a legitimately replayable terminal round with a one-point wallet.
 page.evaluate('''k=>{const d=JSON.parse(localStorage.getItem(k));let run;
 do{run=DDZMatch.fresh();DDZMatch.prepare(run,DDZ,'easy');while(run.round.phase==='bidding')DDZMatch.bid(run,DDZ,true);const s=run.round;s.phase='playing';
 while(s.winner===null){const p=s.turn;DDZ.play(s,DDZ.choose({level:'easy',hand:s.hands[p],player:p,landlord:s.landlord,last:s.last,target:s.target,counts:s.hands.map(h=>h.length)}));}
 }while((run.round.winner===run.round.landlord)===(run.round.landlord===0));
 run.balance=1;DDZMatch.settle(run);d.d.session=run;localStorage.setItem(k,JSON.stringify(d));}''',KEY)
 page.reload();expect(page.locator('#dd-dialog-title')).to_have_text('积分耗尽 · 游戏失败')
 assert saved()['session']['balance']==0
 assert saved()['session']['round']['settlement']['delta']==-1
 before=saved();page.reload();assert saved()==before
 page.locator('#dd-close').click();page.locator('#dd-settings').click();page.locator('#dd-new').click()
 expect(page.locator('#dd-dialog-title')).to_have_text('积分耗尽 · 游戏失败')
 page.locator('#dd-again').click();assert saved()['session']['balance']==3000
 assert saved()['session']['round']['phase']=='bidding'
 assert not errors,errors
 browser.close()
print('PASS: opening choices, paused preparation, reload, both themes, four viewports, capped loss, persistent failure, restart.')

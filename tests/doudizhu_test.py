"""Browser regression for the local three-seat card game."""
import json, os
from pathlib import Path
from playwright.sync_api import sync_playwright, expect
BASE=os.environ.get('DDZ_BASE','http://127.0.0.1:8048')
KEY='homepage:e1:doudizhu:main'
OUT=Path('/tmp/doudizhu-verification'); OUT.mkdir(exist_ok=True)
errors=[]; external=[]
with sync_playwright() as p:
 browser=p.chromium.launch(headless=True,args=['--no-sandbox'])
 context=browser.new_context(viewport={'width':1440,'height':900},reduced_motion='reduce')
 context.add_init_script('const nativeTimeout=window.setTimeout;window.setTimeout=(fn,ms,...args)=>nativeTimeout(fn,ms===650?50:ms,...args)')
 page=context.new_page(); page.set_default_timeout(12000)
 page.on('pageerror',lambda e:errors.append(str(e)))
 page.on('request',lambda r:external.append(r.url) if not r.url.startswith(BASE) and not r.url.startswith('data:') else None)
 def saved():
  d=page.evaluate('(key)=>JSON.parse(localStorage.getItem(key)).d',KEY)
  if d.get('session') and 'round' in d['session']:d['session']=d['session']['round']
  return d
 def seed(landlord=0,level='normal',end=False):
  value=page.evaluate('''([landlord,level,end])=>{let s;do{s=DDZ.deal()}while(s.landlord!==landlord);s.level=level;
   if(end){while(s.winner===null){const p=s.turn;DDZ.play(s,DDZ.choose({level:'normal',hand:s.hands[p],player:p,landlord:s.landlord,last:s.last,target:s.target,counts:s.hands.map(h=>h.length)}))}}
   return {v:1,t:1,d:{best:{streak:0},stats:{games:0,wins:0,streak:0,points:0},settings:{level},session:s}}}''',[landlord,level,end])
  page.evaluate('([k,v])=>localStorage.setItem(k,JSON.stringify(v))',[KEY,value]);page.reload();return value
 page.goto(BASE+'/games/');expect(page.locator('a[href="/game/doudizhu"]')).to_be_visible()
 page.goto(BASE+'/game/doudizhu');page.screenshot(path=str(OUT/'start.png'))
 page.locator('#dd-start-levels [data-level="hard"]').click();assert saved()['settings']['level']=='hard'
 page.locator('#dd-deal').click(no_wait_after=True);expect(page.locator('#dd-start')).to_be_hidden()
 page.locator('#dd-bid').click();expect(page.locator('#dd-ready')).to_be_visible()
 page.locator('#dd-ready').click()
 page.wait_for_function('document.querySelector("#dd-hint").disabled===false');assert saved()['session']['level']=='hard'
 seed();expect(page.locator('#dd-hand button')).to_have_count(20)
 page.screenshot(path=str(OUT/'desktop.png'))
 before=saved()['session'];page.reload();assert saved()['session']==before
 # Keyboard selection and deselection; invalid hand cannot be submitted.
 first=page.locator('#dd-hand button').first;first.focus();page.keyboard.press('Space');expect(first).to_have_attribute('aria-pressed','true');page.keyboard.press('Space');expect(first).to_have_attribute('aria-pressed','false')
 page.locator('#dd-hint').click();expect(page.locator('#dd-play')).to_be_enabled();page.locator('#dd-play').click();page.wait_for_function('document.querySelector("#dd-hint").disabled===false || document.querySelector("dialog[open]")')
 assert len(saved()['session']['history'])>=3
 # Playing a full game through real Worker AI and UI controls.
 for turn in range(100):
  if page.locator('#dd-dialog').is_visible():break
  page.wait_for_function('document.querySelector("#dd-hint").disabled===false || document.querySelector("dialog[open]")')
  if page.locator('#dd-dialog').is_visible():break
  page.locator('#dd-hint').click();page.wait_for_function('document.querySelector("#dd-hint").disabled===false || document.querySelector("dialog[open]")')
  if page.locator('#dd-play').is_enabled():page.locator('#dd-play').click()
  else:page.locator('#dd-pass').click()
 else:raise AssertionError('game did not finish')
 expect(page.locator('#dd-again')).to_be_visible();assert saved()['stats']['games']==1
 final=saved();page.reload();assert saved()['stats']==final['stats'];page.screenshot(path=str(OUT/'result.png'))
 page.locator('#dd-again').click();expect(page.locator('#dd-dialog')).to_be_hidden()
 seed();page.locator('#dd-settings').click();page.locator('#dd-setting-levels [data-level="easy"]').click();assert saved()['session']['level']=='normal';assert saved()['settings']['level']=='easy'
 page.locator('#dd-new').click();page.locator('#dd-cancel').click();assert saved()['session']['level']=='normal'
 page.locator('#dd-settings').click();page.locator('#dd-new').click();page.locator('#dd-confirm').click();page.locator('#dd-deal').click();assert saved()['session']['level']=='easy'
 # Narrow layouts, both themes, every visible card corner remains hit-testable.
 for width,height in [(390,844),(320,640),(844,390)]:
  page.set_viewport_size({'width':width,'height':height});seed()
  for theme in ['light','dark']:
   page.evaluate('(t)=>App.theme.set(t)',theme);page.screenshot(path=str(OUT/f'{width}-{theme}.png'))
   assert page.evaluate('document.documentElement.scrollWidth<=innerWidth+1')
   for card in page.locator('#dd-hand button').all():
    box=card.bounding_box();assert box['x']>=0 and box['x']+box['width']<=width+1
    assert page.evaluate('''el=>{const r=el.getBoundingClientRect();return el.contains(document.elementFromPoint(r.x+10,r.y+20))}''',card.element_handle())
   expect(page.locator('#dd-play')).to_be_in_viewport()
   assert page.evaluate('''()=>{const a=document.querySelector('#dd-settings').getBoundingClientRect(),b=document.querySelector('.dd-bottom').getBoundingClientRect();return a.left>=b.right||a.right<=b.left||a.top>=b.bottom||a.bottom<=b.top}''')
 # No network is needed after assets have loaded.
 context.set_offline(True);page.locator('#dd-hint').click();expect(page.locator('#dd-play')).to_be_enabled();context.set_offline(False)
 # Conflict freezes this tab rather than overwriting newer progress.
 other=context.new_page();other.goto(BASE+'/game/doudizhu');other.evaluate('(k)=>{const d=JSON.parse(localStorage.getItem(k));d.t++;localStorage.setItem(k,JSON.stringify(d))}',KEY)
 expect(page.locator('#dd-notice')).to_contain_text('另一页面');expect(page.locator('#dd-hint')).to_be_disabled();other.close()
 # Corrupt save is retained and downloadable.
 page.evaluate('(k)=>localStorage.setItem(k,"broken")',KEY);page.reload();expect(page.locator('#dd-notice')).to_be_visible();assert page.evaluate('(k)=>localStorage.getItem(k)',KEY)=='broken'
 page.locator('#dd-settings').click();expect(page.locator('#dd-backup')).to_be_visible()
 page.locator('#dd-close').click()
 # Worker load failure has an explicit recovery action.
 page.route('**/doudizhu-worker.js*',lambda route:route.abort())
 seed(landlord=1)
 expect(page.locator('#dd-retry')).to_be_visible()
 page.unroute('**/doudizhu-worker.js*');page.locator('#dd-retry').click()
 page.wait_for_function('document.querySelector("#dd-hint").disabled===false')
 expect(page.locator('#dd-notice')).to_be_hidden()
 assert not errors,errors;assert not external,external
 browser.close()
print('PASS: complete game, Worker, 3 levels, keyboard, reload, scoring once, new game confirmation, 3 viewports, 2 themes, offline, storage conflict and corruption; no console errors or external requests.')

"""Four-seat layout, preserved sessions, sound and fullscreen regression."""
import os,json,subprocess
from pathlib import Path
from playwright.sync_api import sync_playwright,expect
BASE=os.environ.get('MAHJONG_BASE','http://127.0.0.1:8056')
OUT=Path('/tmp/mahjong-immersive');OUT.mkdir(exist_ok=True)
script="""const E=require('./web/static/js/games/mahjong-engine.js'),A=require('./web/static/js/games/mahjong-ai.js');for(let seed=5;seed<25;seed++){let s=E.create({},seed,0);while(s.phase!=='ended'&&s.actions.length<75){if(s.actions.length>42&&E.actor(s)===0&&s.phase==='play'){console.log(JSON.stringify(E.snapshot(s)));process.exit(0)}E.act(s,A.choose(E.view(s,E.actor(s))))}}throw Error('fixture missing');"""
record=json.loads(subprocess.check_output(['node','-e',script],text=True))
with sync_playwright() as p:
 browser=p.chromium.launch(headless=True,args=['--no-sandbox'])
 ctx=browser.new_context(viewport={'width':1440,'height':960},reduced_motion='reduce');page=ctx.new_page();errors=[];failed=[]
 page.on('pageerror',lambda e:errors.append(str(e)));page.on('response',lambda r:failed.append(r.url) if r.status>=400 else None)
 page.goto(BASE+'/game/mahjong');page.screenshot(path=str(OUT/'welcome.png'))
 for w,h in [(1920,1080),(1866,756),(1280,720),(390,844),(320,640),(844,390),(768,1024)]:
  page.set_viewport_size({'width':w,'height':h})
  assert page.evaluate('''()=>{const p=document.querySelector('.page');return p.scrollHeight<=p.clientHeight+1}'''),(w,h,'welcome scroll')
  for selector in ['#mj-start','#mj-start-settings']:
   box=page.locator(selector).bounding_box();assert box['y']>=0 and box['y']+box['height']<=h,(w,h,selector,box)
 page.set_viewport_size({'width':1440,'height':960})
 page.evaluate('s=>{const d=App.store.load("mahjong","main").data;d.session=s;App.store.save("mahjong","main",d)}',record);page.reload()
 assert page.evaluate('App.store.load("mahjong","main").data.session')==record
 assert page.locator('.mj-seat').count()==3
 assert page.locator('.mj-wall-side,.mj-wall-stack').count()==0
 assert page.locator('.mj-away .mj-opponent-hand img').count()==0
 assert page.locator('.mj-away .mj-tile-back').count()>0
 assert page.evaluate('''async()=>{const img=new Image();img.src='/static/img/mahjong/portraits.png';await img.decode();return img.naturalWidth>1000}''')
 for width,height in [(1920,1080),(1866,756),(1440,960),(1280,720),(390,844),(320,640),(844,390),(768,1024)]:
  page.set_viewport_size({'width':width,'height':height});page.wait_for_timeout(100)
  assert page.evaluate('document.documentElement.scrollWidth<=innerWidth'),width
  assert page.evaluate('document.documentElement.scrollHeight<=innerHeight'),(width,height,'document scroll')
  assert page.evaluate('''()=>{const p=document.querySelector('.page');return p.scrollHeight<=p.clientHeight+1&&p.scrollWidth<=p.clientWidth+1}'''),(width,height,'page scroll')
  outside=page.evaluate('''()=>[...document.querySelectorAll('#mj-hand button,#mj-actions button,.mj-seat,.mj-center')].filter(e=>{const r=e.getBoundingClientRect();return r.top<0||r.bottom>innerHeight+1||r.left<0||r.right>innerWidth+1}).map(e=>e.id||e.className)''')
  assert not outside,(width,height,outside)
  assert page.locator('#mj-hand button').first.bounding_box()['width']>=44
  info=page.evaluate('''()=>{const box=s=>{const b=document.querySelector(s).getBoundingClientRect();return {x:b.x+b.width/2,y:b.y+b.height/2,w:b.width,h:b.height}};return {center:box('.mj-center'),left:box('.mj-river-3'),right:box('.mj-river-1'),top:box('.mj-river-2'),bottom:box('.mj-river-0')}}''')
  header=page.locator('body > .site-header').bounding_box()
  assert abs(header['x'])<1 and abs(header['width']-width)<1,(width,header)
  if width>1100:
   assert info['center']['w']>=150,(width,info)
   assert page.locator('.mj-river-0 .mj-tile').first.bounding_box()['width']>=24
   assert page.locator('.mj-away-2 .mj-tile-back').first.bounding_box()['width']>=35
   left=page.locator('#mj-away-3').bounding_box();right=page.locator('#mj-away-1').bounding_box()
   assert right['x']-left['x']>width*.5,(width,left,right)
  assert info['left']['x']<info['center']['x']<info['right']['x'],info
  assert info['top']['y']<info['center']['y']<info['bottom']['y'],info
  overlaps=page.evaluate('''()=>{const seats=[...document.querySelectorAll('.mj-seat')],tiles=[...document.querySelectorAll('.mj-away,.mj-river')];const hit=(a,b)=>a.left<b.right&&a.right>b.left&&a.top<b.bottom&&a.bottom>b.top;return seats.flatMap(s=>tiles.filter(t=>hit(s.getBoundingClientRect(),t.getBoundingClientRect())).map(t=>[s.id,t.id||t.className]))}''')
  assert not overlaps,(width,overlaps)
  clipped=page.evaluate('''()=>{const a=document.querySelector('#mj-arena').getBoundingClientRect();return [...document.querySelectorAll('.mj-river-tile,.mj-away .mj-tile-back')].filter(e=>{const r=e.getBoundingClientRect();return r.top<a.top-1||r.bottom>a.bottom+1||r.left<a.left-1||r.right>a.right+1}).map(e=>e.className)}''')
  assert not clipped,(width,height,'table tiles outside arena',clipped)
  if width>600:
   arena=page.locator('#mj-arena').bounding_box();play=page.locator('.mj-play-area').bounding_box();stage=page.locator('.mj-stage').bounding_box()
   assert play['y']>=arena['y']+arena['height']-1,(width,'hand covers arena')
   assert play['y']+play['height']<=stage['y']+stage['height']+1,(width,'hand clipped')
  assert page.locator('#mj-river-0 .mj-river-tile').count()>0
  page.screenshot(path=str(OUT/f'table-{width}.png'))
  page.locator('#mj-hand button:not([disabled])').first.click();expect(page.locator('#mj-discard')).to_be_enabled();page.locator('#mj-hand button:not([disabled])').first.click()
 page.set_viewport_size({'width':1440,'height':960})
 page.locator('#mj-sound').click();expect(page.locator('#mj-sound')).to_have_attribute('aria-pressed','false');page.locator('#mj-sound').click();expect(page.locator('#mj-sound')).to_have_attribute('aria-pressed','true')
 page.locator('#mj-fullscreen').click();page.wait_for_function('!!document.fullscreenElement');page.locator('#mj-fullscreen').click();page.wait_for_function('!document.fullscreenElement')
 page.evaluate('App.theme.set("dark")');page.screenshot(path=str(OUT/'dark.png'));assert page.evaluate('getComputedStyle(document.documentElement).getPropertyValue("--mj-felt").trim()')=='#173f49'
 page.locator('#mj-settings').click();page.locator('#mj-cap').click();page.keyboard.press('Escape');page.screenshot(path=str(OUT/'settings.png'));page.keyboard.press('Escape');expect(page.locator('#mj-dialog')).not_to_be_visible()
 page.locator('#mj-hand button:not([disabled])').first.click();page.locator('#mj-discard').click();page.wait_for_timeout(1200);assert len(page.evaluate('App.store.load("mahjong","main").data.session.actions'))>len(record['actions'])
 assert not errors,errors;assert not failed,failed
 browser.close()
print('PASS four-sided rivers, 8 viewports, full-width header, readable center and tiles, spread seats, 44px hand targets, v1 session restore, sound toggle, fullscreen, dark theme, settings and live play')

"""Audio lifecycle, v1 migration and table decoration regression."""
import os
from pathlib import Path
from playwright.sync_api import sync_playwright, expect
BASE=os.environ.get('DDZ_BASE','http://127.0.0.1:8053')
KEY='homepage:e1:doudizhu:main'
OUT=Path('/tmp/doudizhu-audio');OUT.mkdir(exist_ok=True)
with sync_playwright() as p:
    browser=p.chromium.launch(args=['--no-sandbox'])
    context=browser.new_context(viewport={'width':1440,'height':900})
    context.add_init_script('''(()=>{const Native=window.AudioContext;window.audioProbe={contexts:[],starts:0};window.AudioContext=class extends Native{constructor(...args){super(...args);this.buses=[];audioProbe.contexts.push(this)}createGain(){const g=super.createGain();this.buses.push(g);return g}createOscillator(){const o=super.createOscillator(),start=o.start.bind(o);o.start=(...args)=>{audioProbe.starts++;return start(...args)};return o}}})()''')
    page=context.new_page();errors=[]
    page.on('pageerror',lambda e:errors.append(str(e)))
    page.goto(BASE+'/game/doudizhu')
    assert page.evaluate('audioProbe.contexts.length')==0
    page.screenshot(path=str(OUT/'start.png'))
    page.locator('#dd-deal').click()
    page.locator('#dd-bid').click();expect(page.locator('#dd-ready')).to_be_visible()
    page.wait_for_function('audioProbe.starts>10')
    assert page.evaluate('audioProbe.contexts[0].state')=='running'
    assert page.evaluate('audioProbe.contexts[0].buses[0].gain.value')>0
    page.wait_for_timeout(500)
    page.screenshot(path=str(OUT/'table.png'))
    page.locator('#dd-settings').click()
    assert page.evaluate('audioProbe.contexts[0].buses[0].gain.value')==0
    page.locator('#dd-music').click();page.locator('#dd-sound').click()
    expect(page.locator('#dd-music')).to_have_attribute('aria-pressed','false')
    expect(page.locator('#dd-sound')).to_have_attribute('aria-pressed','false')
    assert page.evaluate('(k)=>JSON.parse(localStorage.getItem(k)).v',KEY)==4
    page.wait_for_function('audioProbe.contexts[0].buses[1].gain.value===0')
    page.reload();assert page.evaluate('audioProbe.contexts.length')==0
    page.locator('#dd-settings').click();assert page.evaluate('audioProbe.contexts.length')==0
    page.locator('#dd-sound').click();page.wait_for_function('audioProbe.starts>0')
    assert page.evaluate('audioProbe.contexts[0].buses[0].gain.value')==0
    page.locator('#dd-music').click();page.locator('#dd-close').click()
    page.wait_for_function('audioProbe.contexts[0].buses[0].gain.value>0')
    # Visibility events stop scheduled notes and suspend the audio device.
    page.evaluate('Object.defineProperty(document,"hidden",{configurable:true,get:()=>true});document.dispatchEvent(new Event("visibilitychange"))')
    page.wait_for_function('audioProbe.contexts[0].state==="suspended"')
    count=page.evaluate('audioProbe.starts');page.wait_for_timeout(400);assert page.evaluate('audioProbe.starts')==count
    page.evaluate('delete document.hidden;document.dispatchEvent(new Event("visibilitychange"))')
    page.wait_for_function('audioProbe.contexts[0].state==="running"')
    # Real output is non-silent and remains below clipping.
    page.evaluate('''()=>{const c=audioProbe.contexts[0],a=c.createAnalyser();a.fftSize=2048;c.buses[0].connect(a);window.probeAnalyser=a;}''')
    peak=0
    for _ in range(8):
        page.wait_for_timeout(100)
        peak=max(peak,page.evaluate('()=>{const a=new Float32Array(2048);probeAnalyser.getFloatTimeDomainData(a);return Math.max(...a.map(Math.abs))}'))
    assert .0001<peak<.8,peak
    print('Audio peak:',round(peak,4),flush=True)
    # Preserve the old match and add preferences through the schema migration.
    page.evaluate('''k=>{const d=JSON.parse(localStorage.getItem(k));d.d.session=d.d.session.round;d.v=1;delete d.d.settings.music;delete d.d.settings.sound;localStorage.setItem(k,JSON.stringify(d));}''',KEY)
    page.reload();page.locator('#dd-settings').click()
    expect(page.locator('#dd-music')).to_have_attribute('aria-pressed','true')
    expect(page.locator('#dd-sound')).to_have_attribute('aria-pressed','true')
    page.locator('#dd-close').click()
    for width,height in [(390,844),(320,640),(844,390)]:
        page.set_viewport_size({'width':width,'height':height})
        for theme in ['light','dark']:
            page.evaluate('(t)=>App.theme.set(t)',theme)
            page.screenshot(path=str(OUT/f'{width}-{theme}.png'))
            assert page.evaluate('document.documentElement.scrollWidth<=innerWidth')
            expect(page.locator('.brand')).to_be_visible()
            expect(page.locator('#dd-play')).to_be_in_viewport()
            assert page.evaluate('''()=>{const a=document.querySelector('#dd-settings').getBoundingClientRect(),b=document.querySelector('.dd-bottom').getBoundingClientRect();return a.left>=b.right||a.right<=b.left||a.top>=b.bottom||a.bottom<=b.top}''')
    page.emulate_media(reduced_motion='reduce')
    assert page.locator('#dd-hand .dd-card').first.evaluate('el=>getComputedStyle(el).animationName')=='none'
    assert not errors,errors
    # Audio unavailable must not prevent dealing.
    noaudio=browser.new_context();noaudio.add_init_script('window.AudioContext=undefined;window.webkitAudioContext=undefined')
    other=noaudio.new_page();other.goto(BASE+'/game/doudizhu');other.locator('#dd-deal').click();expect(other.locator('#dd-start')).to_be_hidden()
    browser.close()
print('PASS: autoplay gating, music/effects independent switches, output waveform, reload, v1 migration, background suspension, unsupported audio, 3 viewports, 2 themes, reduced motion.')

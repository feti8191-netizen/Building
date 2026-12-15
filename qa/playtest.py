import os, threading
from http.server import HTTPServer, SimpleHTTPRequestHandler
from functools import partial
APP=os.path.expanduser("~/workspace/projects/vela-farm-game")
class Q(SimpleHTTPRequestHandler):
    def log_message(self,*a): pass
srv=HTTPServer(("127.0.0.1",8917),partial(Q,directory=APP))
threading.Thread(target=srv.serve_forever,daemon=True).start()
os.environ["PLAYWRIGHT_BROWSERS_PATH"]=os.path.expanduser("~/workspace/tools/petal-shot/browsers")
from playwright.sync_api import sync_playwright
errors=[]
with sync_playwright() as p:
    b=p.chromium.launch(args=["--use-gl=swiftshader"])
    page=b.new_page(viewport={"width":1100,"height":720})
    page.on("console",lambda m: errors.append(m.text) if m.type=="error" else None)
    page.on("pageerror",lambda e: errors.append(str(e)))
    page.goto("http://127.0.0.1:8917/index.html",wait_until="networkidle")
    page.wait_for_timeout(3500)
    print("title",page.title())
    # close intro
    page.evaluate("document.getElementById('modal').classList.add('hidden')")
    page.screenshot(path=os.path.join(APP,"qa/desktop.png"))
    # speed max, run lesson1 starter (main.vel)
    page.evaluate("document.getElementById('speed').value=10;document.getElementById('speed').dispatchEvent(new Event('input'))")
    page.click("#btn-run")
    page.wait_for_timeout(16000)
    state=page.evaluate("({res:window.__velaHarvest.S.res, console:document.getElementById('console').innerText})")
    print("after L1",state)
    assert state["res"]["wheat"]>=3, state
    page.screenshot(path=os.path.join(APP,"qa/desktop-farm.png"))
    # error handling
    page.evaluate("""(()=>{const e=document.getElementById('editor');e.value='x := 1\\nx <- 2\\n';e.dispatchEvent(new Event('input'))})()""")
    page.click("#btn-run"); page.wait_for_timeout(800)
    print("error console",page.evaluate("document.getElementById('console').innerText")[-300:])
    # lesson2 via UI
    page.click("#panel-tabs button[data-pane='learn']")
    page.wait_for_timeout(400)
    page.screenshot(path=os.path.join(APP,"qa/desktop-lessons.png"))
    # tech pane
    page.click("#panel-tabs button[data-pane='tech']")
    page.wait_for_timeout(300)
    print("tech text",page.inner_text("#pane-tech")[:300].replace("\n"," | "))
    # save/load
    page.reload(wait_until="networkidle"); page.wait_for_timeout(2500)
    print("after reload wheat",page.evaluate("window.__velaHarvest.S.res.wheat"))
    # mobile
    mp=b.new_page(viewport={"width":390,"height":844})
    mp.on("pageerror",lambda e: errors.append("mobile:"+str(e)))
    mp.goto("http://127.0.0.1:8917/index.html",wait_until="networkidle")
    mp.wait_for_timeout(3000)
    mp.evaluate("document.getElementById('modal').classList.add('hidden')")
    mp.screenshot(path=os.path.join(APP,"qa/mobile.png"))
    mp.click("#mobile-tabs button[data-tab='code']")
    mp.wait_for_timeout(500)
    mp.screenshot(path=os.path.join(APP,"qa/mobile-code.png"))
    b.close()
print("console errors:",errors)
assert not errors, errors
print("PLAYTEST OK")

"""Run after npm run build with Python Playwright and Google Chrome installed."""
from pathlib import Path
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from threading import Thread
from playwright.sync_api import sync_playwright

Path("output").mkdir(exist_ok=True)
with ThreadingHTTPServer(("127.0.0.1", 0), partial(SimpleHTTPRequestHandler, directory="dist")) as server, sync_playwright() as pw:
    Thread(target=server.serve_forever, daemon=True).start()
    browser = pw.chromium.launch(channel="chrome")
    page = browser.new_page(viewport={"width": 1440, "height": 1000})
    page.goto(f"http://127.0.0.1:{server.server_port}")
    page.wait_for_function("() => !!window.render_game_to_text")
    page.click("#pause")
    page.evaluate("advanceTime(0)")
    # Scene loading clears cells but keeps the random stream. Fix its starting position.
    start = page.evaluate("JSON.parse(render_game_to_text()).ticks")
    assert start <= 30, "Pause arrived too late to reproduce the 30-tick landscape"
    page.evaluate("n => { for(let i=0;i<n;i++) document.querySelector('#step').click() }", 30 - start)
    page.wait_for_function("() => JSON.parse(render_game_to_text()).ticks === 30")
    page.click('[data-scene="boiler"]')
    page.wait_for_function("() => JSON.parse(render_game_to_text()).counts.Water === 2928")
    box = page.locator("#game canvas").bounding_box()
    page.mouse.move(box["x"] + box["width"] / 2, box["y"] + box["height"] * 446.5 / 576)
    page.evaluate("advanceTime(0)")
    y = page.evaluate("JSON.parse(render_game_to_text()).cursor.y")
    page.focus("#game")
    while y > 446:
        page.keyboard.press("ArrowUp")
        y -= 3
    assert 441 <= y <= 446
    inspected = False
    # Keep the worker paused. Drain each batch well below its queue limit.
    for tick in range(18, 613, 18):
        page.evaluate("() => { for(let i=0;i<18;i++) document.querySelector('#step').click() }")
        page.wait_for_function("n => JSON.parse(render_game_to_text()).ticks === n", arg=tick)
        if tick in (180, 360, 612):
            state = page.evaluate("JSON.parse(render_game_to_text())")
            label = page.inner_text("#piece-info")
            if state["phase"]:
                assert state["phase"]["target"] in label and "% of latent heat" in label
                inspected = True
            print(tick, state["cursor"], state["counts"], state["reactions"], ascii(label), flush=True)
            page.screenshot(path=f"output/boiler-{tick}.png")
    assert inspected
    counts = state["counts"]
    assert state["reactions"]["boiling"] == 2928 and state["reactions"]["condensation"] == 2613
    assert counts["Glass"] == 40616 and counts["Steam"] + counts["Water"] == 2928
    assert state["reactions"]["boiling"] - state["reactions"]["condensation"] == counts["Steam"]
    browser.close()
    server.shutdown()

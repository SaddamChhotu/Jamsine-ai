"""Test-only target checks in an offline Chromium document. No host input or AI."""
from dataclasses import dataclass
import json

from playwright.sync_api import sync_playwright

PAGE = """<!doctype html><meta charset=utf-8>
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'">
<style>
* {box-sizing:border-box} body {margin:12px}
input,button {display:block; height:36px; width:100%; margin:0}
#rows {height:144px; overflow:auto; margin-top:18px}
</style>
<section aria-label="Sample form">
<input id="name" aria-label="Name" value="Test">
<input id="city" aria-label="City">
<input id="note" aria-label="Note">
</section>
<section aria-label="Records" id="rows">""" + ''.join(
    f'<button id="r{i}"><span>Record {i}</span></button>' for i in range(1, 13)
) + '</section><output id="result"></output>'

# The event journal and business result use stable fixture IDs. The policy
# below gets only a role, an exact accessible name and a region.
INIT = """() => {
    window.events = [];
    window.nodes = new WeakMap();
    window.lastNode = 0;
    for (const type of ['input','pointerdown','click','keydown']) {
        document.addEventListener(type, e => {
            const owner = e.target.closest('input,button') || e.target;
            events.push([type, owner.id, e.key || '']);
            if (type === 'click' && owner.tagName === 'BUTTON')
                document.querySelector('output').value = owner.id;
        }, true);
    }
    document.querySelector('#name').focus();
}"""


@dataclass(frozen=True)
class Goal:
    region: str
    role: str
    label: str


CITY = Goal('Sample form', 'textbox', 'City')


def row(n):
    return Goal('Records', 'button', f'Record {n}')


def locate(page, goal):
    group = page.get_by_role('region', name=goal.region, exact=True)
    target = group.get_by_role(goal.role, name=goal.label, exact=True)
    if group.count() != 1 or target.count() != 1:
        return None
    return target


def observe(page, goal):
    """Do not auto-scroll, guess among duplicates, or click through an overlay."""
    node = locate(page, goal)
    if node is None or not node.is_visible() or not node.is_enabled():
        return None
    if goal == CITY and (not node.is_editable() or node.input_value()):
        return None
    return node.evaluate("""el => {
        const r = el.getBoundingClientRect(), box = el.parentElement.getBoundingClientRect();
        if (r.left < 0 || r.top < Math.max(0, box.top) || r.bottom > Math.min(innerHeight, box.bottom)
                || r.right > innerWidth || !r.width || !r.height) return null;
        const x = Math.floor(r.left+r.width/2), y = Math.floor(r.top+r.height/2);
        if (!el.contains(document.elementFromPoint(x,y))) return null;
        if (!window.nodes.has(el)) window.nodes.set(el, ++window.lastNode);
        return {x, y, node:window.nodes.get(el), record:el.dataset.record,
                scroll:el.parentElement.scrollTop, width:innerWidth, height:innerHeight,
                dpr:devicePixelRatio, focus:el===document.activeElement};
    }""")


def act(page, goal, *, tab=False, suggested=None, after_plan=lambda: None, stopped=lambda: False):
    """One controlled attempt. Reacquire before input, never retry a committed operation."""
    if stopped():
        return 'stopped'
    first = observe(page, goal)
    if first is None:
        return 'blocked'
    after_plan()
    if stopped():
        return 'stopped'
    now = observe(page, goal)
    if now != first:
        return 'changed'
    route = 'fresh'
    if tab:
        # A shortcut may only navigate focus. Check focus before any text or activation.
        page.keyboard.press('Tab')
        if stopped():
            return 'stopped'
        now = observe(page, goal)
        if not now or now != dict(first, focus=True):
            return 'focus_lost'
        route = 'tab'
    elif suggested is not None:
        if suggested == now:
            route = 'matched'
        else:
            # Reject the old coordinates. Only a fresh, unique target is eligible.
            route = 'fallback'
    if not tab and not now['focus']:
        if stopped() or observe(page, goal) != now:
            return 'blocked'
        page.mouse.click(now['x'], now['y'])
    if stopped():
        return 'stopped'
    if goal == CITY:
        check = observe(page, goal)
        if not check or check != dict(first, focus=True):
            return 'focus_lost'
        page.keyboard.insert_text('Agra')
        ok = page.evaluate("""() => [...document.querySelectorAll('input')].map(e => e.value)""")
        if ok != ['Test', 'Agra', '']:
            return 'unverified'
    else:
        if now['focus']:
            if observe(page, goal) != now or stopped():
                return 'blocked'
            page.keyboard.press('Enter')
        # Independently read the visible result, not the model's verdict.
        if page.locator('output').text_content() != 'r' + goal.label.split()[-1]:
            return 'unverified'
    return route


def run(page, size):
    results = []

    def reset():
        page.set_content(PAGE)
        page.evaluate(INIT)

    def check(name, outcome, expected, effects=(), pointers=0, keys=()):
        journal = page.evaluate('window.events')
        actual = (outcome,
                  tuple((kind, owner) for kind, owner, _ in journal if kind in ('input', 'click')),
                  sum(kind == 'pointerdown' for kind, _, _ in journal),
                  tuple(key for kind, _, key in journal if kind == 'keydown'))
        assert actual == (expected, effects, pointers, keys), (name, actual, journal)
        results.append(dict(name=name, status=outcome, pointers=pointers, keys=keys, effects=effects))
        reset()

    def scroll():
        page.locator('#rows').hover()
        page.mouse.wheel(0, 72)
        page.evaluate('''() => new Promise((resolve, reject) => {
            let frames = 0;
            function poll() {
                if (document.querySelector('#rows').scrollTop === 72) return resolve();
                if (++frames > 120) return reject(new Error("Scroll did not settle"));
                requestAnimationFrame(poll);
            }
            poll();
        })''')

    def change_tab():
        page.evaluate("document.querySelector('#note').tabIndex = 2; document.querySelector('#name').tabIndex = 1")

    reset()
    # Controls confined to this throwaway document, including intentional mistakes.
    change_tab()
    page.keyboard.press('Tab')
    page.keyboard.insert_text('Agra')
    assert page.locator('#note').input_value() == 'Agra'
    check('control_tab', 'wrong_field', 'wrong_field', (('input', 'note'),), keys=('Tab',))
    old = observe(page, row(3))
    scroll()
    page.mouse.click(old['x'], old['y'])
    check('control_scroll', 'wrong_row', 'wrong_row', (('click', 'r5'),), 1)

    check('form_pointer', act(page, CITY), 'fresh', (('click', 'city'), ('input', 'city')), 1)
    check('form_tab', act(page, CITY, tab=True), 'tab', (('input', 'city'),), keys=('Tab',))
    change_tab()
    check('changed_tab', act(page, CITY, tab=True), 'focus_lost', keys=('Tab',))
    page.locator('#city').evaluate('e => e.disabled=true')
    check('disabled', act(page, CITY, tab=True), 'blocked')
    page.locator('#city').evaluate('e => e.readOnly=true')
    check('read_only', act(page, CITY), 'blocked')
    page.locator('#city').evaluate("e => e.value='Existing'")
    check('nonempty', act(page, CITY), 'blocked')
    page.locator('#city').evaluate("e => e.addEventListener('focus',()=>document.querySelector('#note').focus())")
    check('focus_redirect', act(page, CITY, tab=True), 'focus_lost', keys=('Tab',))
    page.locator('#city').evaluate("e => e.addEventListener('input',()=>e.value='changed')")
    check('wrong_result', act(page, CITY, tab=True), 'unverified', (('input', 'city'),), keys=('Tab',))

    check('row_pointer', act(page, row(3)), 'fresh', (('click', 'r3'),), 1)
    page.locator('#r2').focus()
    check('row_tab', act(page, row(3), tab=True), 'tab', (('click', 'r3'),), 0, ('Tab','Enter'))
    page.locator('#r2').focus()
    page.locator('#r3').evaluate('e => e.tabIndex=-1')
    check('skip_row', act(page, row(3), tab=True), 'focus_lost', keys=('Tab',))
    check('adjacent', act(page, row(3), suggested=observe(page, row(2))), 'fallback', (('click','r3'),), 1)
    scroll()
    check('after_scroll', act(page, row(3), suggested=old), 'fallback', (('click','r3'),), 1)
    check('scroll_during_plan', act(page, row(3), after_plan=scroll), 'changed')
    check('outside_view', act(page, row(9)), 'blocked')
    page.locator('#r2').evaluate("e => e.textContent='Record 3'")
    check('duplicate', act(page, row(3)), 'blocked')
    page.locator('#r3').evaluate("e => e.insertAdjacentHTML('beforebegin', "
                                 "'<div style=\"position:absolute;background:black;width:95%;height:36px\"></div>')")
    check('covered', act(page, row(3)), 'blocked')
    check('removed', act(page, row(3), after_plan=lambda: page.locator('#r3').evaluate('e => e.remove()')), 'changed')
    page.locator('#r3').evaluate("e=>e.addEventListener('click',()=>document.querySelector('output').value='r4')")
    check('false_success', act(page, row(3)), 'unverified', (('click','r3'),), 1)
    check('replaced_node', act(page, row(3), after_plan=lambda:
          page.locator('#r3').evaluate('e => e.replaceWith(e.cloneNode(true))')), 'changed')
    page.locator('#r3').evaluate("e => e.dataset.record='A'")
    check('changed_record', act(page, row(3), after_plan=lambda:
          page.locator('#r3').evaluate("e => e.dataset.record='B'")), 'changed')
    check('stop_after_pointer', act(page, CITY,
          stopped=lambda: page.evaluate("document.activeElement.id === 'city'")),
          'stopped', (('click','city'),), 1)
    check('stop_before', act(page, row(3), stopped=lambda: True), 'stopped')
    check('stop_after_tab', act(page, CITY, tab=True,
          stopped=lambda: page.evaluate("document.activeElement.id === 'city'")), 'stopped', keys=('Tab',))
    stop = []
    check('stop_during_plan', act(page, row(3), suggested=old, after_plan=lambda: stop.append(True),
                                  stopped=lambda: bool(stop)), 'stopped')
    assert len(results) == len({r['name'] for r in results}) == 27
    print('TARGETS', json.dumps(dict(view=size, cases=results)))


if __name__ == '__main__':
    with sync_playwright() as pw:
        browser = pw.chromium.launch(headless=True, args=['--disable-background-networking','--disable-extensions'])
        try:
            for width, height, scale in [(900, 620, 1), (390, 520, 1.5), (680, 460, 2)]:
                ctx = browser.new_context(viewport={'width':width, 'height':height},
                                          device_scale_factor=scale, offline=True, service_workers='block')
                requests = []
                ctx.on('request', lambda req: requests.append(req.url))
                ctx.route('**/*', lambda route: route.abort())
                page = ctx.new_page()
                page.set_default_timeout(4000)
                run(page, [width, height, scale])
                assert not requests, 'Unexpected request from offline fixture'
                ctx.close()
        finally:
            browser.close()

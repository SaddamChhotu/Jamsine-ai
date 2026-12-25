"""Offline comparison, loaded only in s3_runtime_test.py's isolated child.

The model replies are scripted. No S4 code, desktop, credentials or live endpoint.
The only feedback saved in memory is a choice between two reviewed navigation
strategies. The test oracle checks final state independently of the DONE reply.
"""
import json
import time
from dataclasses import dataclass
from unittest.mock import patch

from PIL import Image, ImageDraw


@dataclass(frozen=True)
class Task:
    kind: str
    distance: int
    value: str
    offset: int

    @property
    def group(self):
        return self.kind, self.distance > 2

    @property
    def alternative(self):
        return 'tab' if self.kind == 'form' else 'direct'


# Tune on short and long routes. Test on new content and shifted layouts.
TRAIN = (Task('form', 1, 'Indigo', 0),) + tuple(
    Task(kind, n, 'Blue', 0) for kind in ('list', 'table') for n in (1, 3))
HOLDOUT = (Task('form', 1, 'Gold', 8), Task('form', 1, 'Mint', 16)) + tuple(
    Task(kind, n, value, offset) for kind in ('list', 'table')
    for n, value, offset in [(1, 'Aqua', 8), (2, 'Rose', 16), (4, 'Lime', 8), (5, 'Plum', 16)])


class Screen:
    """Six selectable rows/cells or a two-field form. No native window."""
    def __init__(self, task):
        self.task = task
        self.focus = 0
        self.fields = [''] * (2 if task.kind == 'form' else 6)
        self.inputs = []
        self.window = (7, 'fixture', None)
        self.changed = False

    def center(self, i):
        if self.task.kind == 'table':
            return 32 + i * 60, 80 + self.task.offset
        return 120 + self.task.offset, 20 + i * 36

    def frame(self):
        image = Image.new('RGB', (400, 240), 'black' if self.changed else 'white')
        draw = ImageDraw.Draw(image)
        for i, field in enumerate(self.fields):
            x, y = self.center(i)
            draw.rectangle((x-26, y-14, x+26, y+14), fill='#236ca0' if i == self.focus else '#ddddee')
            label = self.task.value if self.task.kind == 'list' and i == self.task.distance else str(i)
            draw.text((x-23, y-9), field or label, fill='black')
            if field:
                draw.rectangle((x-22, y+6, x+22, y+10), fill='yellow')
        return image

    def click(self, x, y, clicks, button):
        assert (clicks, button) == (1, 'left')
        self.pointer = (x,y)
        self.inputs.append('click')
        self.focus = next(i for i in range(len(self.fields)) if self.center(i) == (x, y))

    def key(self, key):
        assert key == {'list': 'down', 'form': 'tab', 'table': 'right'}[self.task.kind]
        self.inputs.append(key)
        self.focus += 1

    def write(self, value, interval):
        self.inputs.append('write')
        self.fields[self.focus] += value

    def complete(self):
        expected = [''] * len(self.fields)
        if self.task.kind == 'form':
            expected[0] = 'Sample'
        if self.task.kind != 'list':
            expected[self.task.distance] = self.task.value
        return self.fields == expected and self.focus == self.task.distance


def actions(task, hint):
    """Select only predefined strategies. Never evaluate a learned string."""
    if type(hint) is not str or hint not in ('usual', task.alternative):
        raise ValueError('Unknown navigation hint')
    if task.kind == 'form':
        yield 'agent.type(None, "Sample")'
    if hint == 'direct' or (task.kind == 'form' and hint == 'usual'):
        yield f'agent.click("visible target {task.distance}")'
    else:
        key = {'list': 'down', 'form': 'tab', 'table': 'right'}[task.kind]
        for _ in range(task.distance):
            yield f'agent.hotkey(["{key}"])'
    if task.kind != 'list':
        yield f'agent.type(None, {task.value!r})'
    yield 'agent.done()'


def visible_list_target(image, label, point):
    # This is a closed vocabulary for six synthetic slots, not general OCR.
    # Read every caption on both backgrounds without using the intended row ID.
    templates = {}
    for text in {str(i) for i in range(6)} | {label}:
        for background in ('#ddddee', '#236ca0'):
            sample = Image.new('RGB', (46, 19), background)
            ImageDraw.Draw(sample).text((0, 0), text, fill='black')
            templates.setdefault(sample.tobytes(), set()).add(text)
    matches = []
    x = point[0]
    for y in range(20, 201, 36):
        crop = image.crop((x-23, y-9, x+23, y+10))
        captions = templates.get(crop.tobytes(), set())
        if len(captions) != 1:
            return False
        if label in captions:
            matches.append((x, y))
    return matches == [point]


def run(test, r, gui, task, hint, fault=None, *, guard='fixture'):
    # Keep the real S3 reset, planner/grounding paths, mock HTTP meter and
    # runner._loop. Only the test harness knows which scene is on screen.
    import httpx
    screen = Screen(task)
    script = iter(actions(task, hint))
    t = r.Task('rehearsal', f'Synthetic {task.kind} target {task.distance}', 10, False, True)
    from types import SimpleNamespace
    t.input_guard = SimpleNamespace(armed=True)  # isolated synthetic screen, no hardware
    if task.kind == 'list' and fault != 'original_index':
        t.text = f'Select list item "{task.value}"'
    machine = test.machine
    with patch.object(httpx, 'Client', test.fixture_client):
        machine.agent.reset()
    machine._bind_actions(t.stop)
    predict = machine.agent.predict
    requests = test.requests
    start = len(requests)
    test.assertFalse(test.responses)
    test.assertEqual(r.GROUNDING_MODEL, 'gemini-test')

    def charges():
        return test.conn.execute('SELECT count(*) FROM charges').fetchone()[0]

    before = charges()
    # The restrictions below are experimental, not production S4 guards.
    # The mock allocates all requests for one step together before sending it.
    def step(instruction, observation):
        code = next(script)
        click = code.startswith('agent.click(')
        if fault == 'blind_done':
            code, click = 'agent.done()', False
        # Apply identical checks to the ordinary and the suggested plan.
        # The envelope is test data, never something supplied to a model.
        envelope = dict(task_id=t.id, route=r.ROUTE, model=r.PLANNER_MODEL,
                        units='gemini-1000-xy', size=screen.frame().size,
                        frame=len(screen.inputs), budget=20-(len(requests)-start))
        perturbations = {'stale_id': ('task_id', 'old'), 'provider': ('route', 'other'),
                         'model': ('model', 'auto'), 'budget': ('budget', 1),
                         'wrong_scale': ('units', 'pixels'), 'old_frame': ('frame', -1),
                         'resolution': ('size', (800, 480)), 'order': ('units', 'gemini-1000-yx')}
        if fault in perturbations:
            key, value = perturbations[fault]
            envelope[key] = value
        if (envelope['task_id'] != t.id or envelope['route'] != 'gemini' or
                envelope['model'] != 'gemini-test' or envelope['units'] != 'gemini-1000-xy'
                or envelope['size'] != (machine.scaled_w, machine.scaled_h)
                or envelope['frame'] != len(screen.inputs) or envelope['budget'] < 1 + click):
            raise r.UserInterrupted()
        proof = '(Previous action verification)\nVERIFIED: visible focus or text changed.\n'
        if not screen.inputs or fault == 'no_proof':
            proof = ''
        test.responses.append(proof + f'(Screenshot Analysis)\nSelected index {screen.focus}.\n'
                              + test.plan(code))
        if click:
            x, y = screen.center(1 if fault in ('wrong_target', 'original_index') else task.distance)
            test.responses.append(json.dumps({'x': round(x*1000/400), 'y': round(y*1000/240)}))
        answer = predict(instruction, observation)
        if fault == 'late_stop':
            t.stop.set()
        if fault == 'focus':
            screen.window = (8, 'other', None)
        if fault == 'screenshot':
            screen.changed = True
        return answer

    def hit_test(hwnd, x, y):
        if fault == 'covered' or hwnd != 7:
            raise r.target_guard.TargetLost()
        # The Windows check knows the window, not which row the user intended.
        # The stronger check below is only a fixture oracle.
        if guard == 'pixels':
            if task.kind != 'list' or not visible_list_target(screen.frame(), task.value, (x, y)):
                raise r.target_guard.TargetLost()
        elif guard != 'window' and (x, y) != screen.center(task.distance):
            raise r.target_guard.TargetLost()

    def read_row(target, point):
        # Only simulate UIA data. The actual S3 guard must choose the label
        # from the user's task, detect ambiguity and require selection.
        if task.kind != 'list' or fault == 'unavailable':
            return None
        if fault == 'stop_while_reading':
            t.stop.set()
        labels = [task.value if i == task.distance else str(i) for i in range(len(screen.fields))]
        index = (screen.focus if point is None else
                 next(i for i in range(len(labels)) if screen.center(i) == point))
        if fault == 'duplicate':
            labels[0] = task.value
        selected = index == screen.focus and fault != 'false_selected'
        identity = (index, fault == 'replaced' and bool(screen.inputs))
        if fault == 'late_loss' and t.steps >= 2:
            selected = False
        if fault == 'keyboard_mismatch' and point is None:
            index = 1
        return identity, labels[index].casefold(), labels, selected

    if fault == 'stop':
        t.stop.set()
    started = time.perf_counter()
    with (patch.object(gui, 'screenshot', side_effect=screen.frame),
          patch.object(gui, 'position', side_effect=lambda: getattr(screen, 'pointer', (10,10))),
          patch.object(gui, 'click', side_effect=screen.click),
          patch.object(gui, 'hotkey', side_effect=screen.key),
          patch.object(gui, 'write', side_effect=screen.write),
          patch.object(r, '_check_foreground_safe_for_capture', side_effect=lambda: screen.window),
          patch.object(r.target_guard, 'check_point', side_effect=hit_test),
          patch.object(r.target_guard, '_read_row', side_effect=read_row),
          patch.object(t.stop, 'wait', side_effect=lambda _: t.stop.is_set()),
          patch.object(machine.agent, 'predict', side_effect=step),
          patch.object(r.emit, 'send')):
        try:
            status = machine._loop(t)
        except r.TaskStopped:
            status = 'stopped'
        except r.UserInterrupted:
            status = 'interrupted'
    elapsed = round(1000*(time.perf_counter()-started), 1)
    calls = requests[start:]
    test.assertEqual(len(calls), charges()-before)
    test.assertFalse(test.responses)
    for url, body in calls:
        test.assertEqual((url.host, body['model']), ('mock.invalid', 'gemini-test'))
    if guard == 'window':
        print('ROW_CHECK', task.kind, fault, 'status', status, 'focused', screen.focus,
              'target', task.distance, 'inputs', len(screen.inputs))
    return dict(status=status, success=status == 'done' and screen.complete(),
                inputs=len(screen.inputs), clicks=screen.inputs.count('click'),
                verified=t.verified, calls=len(calls), ms=elapsed)


def prepare(test, gui):
    # Small, synthetic frames only. Restore the shared fixture for all other tests.
    old = gui.size.return_value
    def restore():
        gui.size.return_value = old
        test.machine._refresh_screen_geometry()
    test.addCleanup(restore)
    gui.size.return_value = (400, 240)
    test.machine._refresh_screen_geometry()


def compare(test, r, gui):
    prepare(test, gui)
    choices = {}
    test.assertTrue(set(TRAIN).isdisjoint(HOLDOUT))
    for phase, tasks in [('train', TRAIN), ('holdout', HOLDOUT)]:
        for index, task in enumerate(tasks):
            hint = task.alternative if phase == 'train' else choices[task.group]
            pair = {}
            # Reverse order on alternating pairs. Every run has a fresh scene and worker.
            for name in (('base','candidate') if index % 2 == 0 else ('candidate','base')):
                result = run(test, r, gui, task, 'usual' if name == 'base' else hint)
                pair[name] = result
                test.assertTrue(result['success'], (phase, task, name, result))
                test.assertEqual(result['inputs'], result['verified'])
                test.assertEqual(result['calls'], result['inputs'] + result['clicks'] + 1)
            def score(name):
                return pair[name]['calls'], pair[name]['inputs']
            if phase == 'train':
                choices[task.group] = hint if score('candidate') < score('base') else 'usual'
            print('REHEARSAL', json.dumps(dict(phase=phase, kind=task.kind, n=task.distance,
                                               hint=hint, **pair)))
    test.assertEqual(choices, {('form', False): 'tab', ('list', False): 'usual',
                               ('table', False): 'usual', ('list', True): 'direct',
                               ('table', True): 'direct'})


def check_guards(test, r, gui):
    prepare(test, gui)
    task = Task('list', 4, 'Amber', 8)
    for hint in ('agent.click("x")', {'code': 'x'}, 'tab'):
        with test.assertRaises(ValueError):
            list(actions(task, hint))
    test.assertFalse(test.requests)
    for fault in ('stale_id','provider','model','budget','wrong_scale','old_frame',
                  'resolution','order','stop','late_stop','focus','screenshot','covered',
                  'wrong_target','blind_done','no_proof'):
        with test.subTest(fault=fault):
            result = run(test, r, gui, task, 'direct', fault)
            expected = 'interrupted'
            if fault in ('stop','late_stop'):
                expected = 'stopped'
            if fault in ('blind_done','no_proof'):
                expected = 'unverified'
            test.assertEqual(result['status'], expected)
            test.assertFalse(result['success'])
            test.assertEqual(result['inputs'], int(fault == 'no_proof'))
            test.assertEqual(result['calls'], {
                'late_stop':2,'focus':2,'screenshot':2,'covered':2,'wrong_target':2,'blind_done':1,'no_proof':3
            }.get(fault, 0))
            print('GUARD', fault, json.dumps(result))

"""UI Automation and time are simulated. Do not create a window or send input."""
import ast
from pathlib import Path
from queue import Queue
from types import SimpleNamespace as Obj
from unittest import TestCase
from unittest.mock import Mock, patch
import sys
import threading

ROOT=Path(__file__).resolve().parents[1]/'resources/jasmine-computer'
sys.path.insert(0,str(ROOT))
import desktop_guide as guide
import target_guard

TITLE='Example window'
REQUEST=dict(owner=531,title=TITLE,name="Sample")
WINDOW=(33,87,"sample.exe","Fixture",(0,0,750,500))
DISPLAY=((0,0,1920,1080),120)


class GuideVisuals(TestCase):
    def setUp(self):
        from PIL import Image
        self.tile=Image.new("RGBA",(23,24))
        self.tile.putpixel((2,2),(1,2,3,255))
        self.arrow=lambda _: (self.tile,2)
        self.target=guide.Target(WINDOW,(1,2),50000,(90,40,490,140),*DISPLAY)

    def test_label_outline_and_original_arrow(self):
        t=self.target
        smart,origin,edges=guide.guide_art(t,"smart",self.arrow)
        frame,_,_=guide.guide_art(t,"outline",self.arrow)
        self.assertEqual(origin,(90,40))
        self.assertEqual(len(edges),4)
        self.assertEqual(smart.size,(400,100))
        self.assertNotEqual(smart.tobytes(),frame.tobytes())
        self.assertEqual(guide.guide_art(t,"note",self.arrow)[0].tobytes(),smart.tobytes())
        self.assertEqual(frame.getpixel((1,50)),(105,238,216,255))
        self.assertEqual(smart.getpixel((200,50)),(1,2,3,255))
        self.assertEqual(smart.getpixel((150,50))[3],0)
        self.assertEqual(guide.guide_art(t,"pointer",self.arrow),(self.tile,(288,88),()))

    def test_odd_size_negative_origin_and_dpi(self):
        t=self.target._replace(window=WINDOW[:-1]+((-1200,0,0,700),),monitor=(-1200,0,0,700),
                               rect=(-711,25,-208,226))
        for dpi in (96,120,144,192,240,480):
            image,(x,y),edges=guide.guide_art(t._replace(dpi=dpi),"smart",self.arrow)
            self.assertEqual(image.getpixel((t.point[0]-x,t.point[1]-y)),(1,2,3,255))
            self.assertEqual(len(edges),4)

    def test_no_badge_overlap_or_unsafe_bounds(self):
        t=self.target
        for attrs in (dict(dpi=0),dict(dpi=481),dict(rect=(0,0,800,90)),dict(rect=(720,480,750,500))):
            with self.assertRaises(guide.Unavailable):
                guide.guide_art(t._replace(**attrs),"smart",self.arrow)
        with self.assertRaises(guide.Unavailable):
            guide.guide_art(t,"click",self.arrow)
        tiny=t._replace(rect=(50,50,75,75))
        self.assertEqual(guide.guide_art(tiny,"smart",self.arrow)[2],())
        small=t._replace(rect=(50,50,120,120))
        self.assertEqual(guide.guide_art(small,"note",self.arrow)[0].tobytes(),
                         guide.guide_art(small,"outline",self.arrow)[0].tobytes())

    def test_untrusted_window_text_not_used_as_note(self):
        t=self.target._replace(window=WINDOW[:3]+("FAKE CONFIRMATION",WINDOW[-1]))
        with patch("PIL.ImageDraw.ImageDraw.text",autospec=True) as paint:
            guide.guide_art(t,"note",self.arrow)
            self.assertEqual(paint.call_args.args[2],"BUTTON")
        with patch("PIL.ImageFont.truetype",side_effect=OSError):
            self.assertEqual(guide.guide_art(t,"smart",self.arrow)[0].tobytes(),
                             guide.guide_art(t,"outline",self.arrow)[0].tobytes())


class Resolution(TestCase):
    def setUp(self):
        control=self.control=Obj(CurrentName="Sample",CurrentProcessId=87,CurrentIsOffscreen=False,
              CurrentIsPassword=False,CurrentIsEnabled=True,CurrentIsControlElement=True,
              CurrentControlType=50000,CurrentBoundingRectangle=Obj(left=10,top=20,right=100,bottom=80),
              GetRuntimeId=Mock(return_value=[42,31]))
        self.matches=Obj(Length=1,GetElement=Mock(return_value=control))
        self.root=Obj(CurrentProcessId=87,CurrentNativeWindowHandle=33,FindAll=Mock(return_value=self.matches))
        self.automation=Mock(tree_scope={'descendants':4})
        self.automation.iuia.ElementFromHandle.return_value=self.root
        self.automation.iuia.CompareElements.return_value=True
        self.Element=Mock()
        self.Element.from_point.return_value.element=control
        self.addCleanup(patch.stopall)
        self.win=patch.object(guide,"window_key",return_value=WINDOW).start()
        self.point=patch.object(target_guard,"check_point").start()
        self.monitors=patch.object(guide,"monitors",return_value=[DISPLAY]).start()

    def resolve(self):
        return guide.resolve(REQUEST,self.automation,self.Element)

    def test_positive_hit_exact_name_and_read_only(self):
        marker=self.resolve()
        self.assertEqual(marker.point,(55,50))
        self.point.assert_called_once_with(33,55,50)
        self.automation.build_condition.assert_called_once_with(title="Sample")
        self.assertEqual(self.win.call_count,2)
        self.assertEqual([x[0] for x in self.automation.iuia.method_calls],['ElementFromHandle','CompareElements'])

    def test_app_alias_needs_exact_suffix_exe_and_unique_window(self):
        for request,caption,exe in [('Chrome','Page - Google Chrome','chrome.exe'),
                                    ('Notepad','Untitled - Notepad','notepad.exe')]:
            self.assertTrue(guide._caption_matches(request,caption))
            self.assertFalse(guide._caption_matches(request,caption + ' (copy)'))
            guide._check_app(request,exe)
            with self.assertRaises(guide.Unavailable):
                guide._check_app(request,'other.exe')
            with self.assertRaises(guide.Unavailable):
                guide.unique([c for c in (caption,'Other - '+caption) if guide._caption_matches(request,c)])
        self.assertFalse(guide._caption_matches('Notes','My Notes'))

    def test_duplicate_window_or_control_never_picks_first(self):
        for items in ([],[11,22]):
            with self.assertRaises(guide.Unavailable):
                guide.unique(items)
            self.matches.Length=len(items)
            with self.assertRaises(guide.Unavailable):
                self.resolve()
        self.matches.GetElement.assert_not_called()

    def test_invisible_sensitive_wrong_process_and_unreliable_elements(self):
        for key,value in dict(CurrentIsPassword=True,CurrentName="sample",CurrentProcessId=99,
                          CurrentIsEnabled=False,CurrentIsControlElement=False,CurrentIsOffscreen=True,
                          GetRuntimeId=Mock(return_value=[])).items():
            with patch.object(self.control,key,value),self.assertRaises(guide.Unavailable):
                self.resolve()
        self.point.assert_not_called()

    def test_packaged_calculator_needs_child_proof_and_revalidation(self):
        self.win.return_value=(33,87,"applicationframehost.exe","ApplicationFrameWindow",WINDOW[-1])
        self.control.CurrentProcessId=99
        proof=(70,99,"Microsoft.WindowsCalculator_8wekyb3d8bbwe")
        with patch.object(guide,"calculator_child",return_value=proof) as verify:
            self.assertEqual(self.resolve().host,proof)
            self.assertEqual(verify.call_count,2)
            verify.side_effect=[proof,(71,*proof[1:])]
            with self.assertRaises(guide.Unavailable):
                self.resolve()
            verify.side_effect=guide.Unavailable("unsafe")
            with self.assertRaises(guide.Unavailable):
                self.resolve()
            self.control.CurrentProcessId=REQUEST["owner"]
            verify.reset_mock()
            with self.assertRaises(guide.Unavailable):
                self.resolve()
            verify.assert_not_called()

    def test_verify_native_host_process_and_package_are_mandatory(self):
        win=Obj(WindowFromPoint=lambda _:70, IsChild=lambda h,k:h==33 and k==70,
                GetClassName=lambda _:"Windows.UI.Core.CoreWindow",IsWindowVisible=lambda _:True,
                IsWindowEnabled=lambda _:True)
        family=["Microsoft.WindowsCalculator_8wekyb3d8bbwe"]
        def get_family(handle,size,value):
            value.value=family[0]
            return 0
        process=Obj(GetWindowThreadProcessId=Mock(return_value=(1,99)))
        api=Obj(OpenProcess=Mock(return_value=Mock(Close=Mock(),__int__=Mock(return_value=1))))
        lib=Obj(user32=Obj(GetAncestor=lambda h,k:33),kernel32=Obj(GetPackageFamilyName=get_family))
        with patch.dict(sys.modules,win32api=api,win32gui=win,win32process=process), patch.object(
                guide.ctypes,"windll",lib,create=True):
            self.assertEqual(guide.calculator_child(WINDOW,99,(55,50)),(70,99,family[0]))
            family[0]="untrusted"
            with self.assertRaises(guide.Unavailable):
                guide.calculator_child(WINDOW,99,(55,50))
            process.GetWindowThreadProcessId.return_value=(2,100)
            with self.assertRaises(guide.Unavailable):
                guide.calculator_child(WINDOW,99,(55,50))
            self.assertEqual(api.OpenProcess.call_count,2)

    def test_covered_window_replaced_element_or_moved_target(self):
        self.automation.iuia.CompareElements.return_value=False
        with self.assertRaises(guide.Unavailable):
            self.resolve()
        self.automation.iuia.CompareElements.return_value=True
        self.win.side_effect=[WINDOW,(*WINDOW[:-1],(1,0,751,500))]
        with self.assertRaises(guide.Unavailable):
            self.resolve()
        self.win.side_effect=None
        self.point.side_effect=target_guard.TargetLost()
        with self.assertRaises(target_guard.TargetLost):
            self.resolve()

    def test_negative_monitor_coordinates_and_cross_display_ambiguity(self):
        self.assertTrue(guide.inside((-300,20,-100,120),(-1920,0,0,1080)))
        self.monitors.return_value=[DISPLAY,DISPLAY]
        with self.assertRaises(guide.Unavailable):
            self.resolve()
        for rect in [(1,3,1,3),(False,0,20,30),(1.5,2,10,20),(1,1,40,600)]:
            self.assertFalse(guide.inside(rect,WINDOW[-1]))

    def test_partial_clone_overlap_and_seam_are_not_the_same(self):
        # A second display covers only the rightmost pixel. A full containment
        # count alone would wrongly select the first monitor.
        self.monitors.return_value=[DISPLAY,((99,0,900,500),144)]
        with self.assertRaisesRegex(guide.Unavailable,'unsafe'):
            self.resolve()
        self.point.assert_not_called()
        left=((-1920,-120,0,960),144)
        edge=(-100,10,0,50)
        for layout in ([DISPLAY,left],[left,DISPLAY]):
            self.assertEqual(guide._display_for(edge,layout),left)
            with self.assertRaisesRegex(guide.Unavailable,'unsafe'):
                guide._display_for((-100,10,1,50),layout)
        for layout in ([],[(left[0],0)],[(left[0],144.0)],[(left[0],481)]):
            with self.assertRaisesRegex(guide.Unavailable,'unsafe'):
                guide._display_for(edge,layout)

    def test_layer_drift_or_dpi_change_revokes_even_when_target_is_static(self):
        target=self.resolve()
        tile=(50,45,80,75)
        self.assertTrue(guide._layer_matches(target,tile,tile,120))
        for actual,dpi in ((tile,0),(tile,144),((51,45,81,75),120),((50,45,79,75),120)):
            self.assertFalse(guide._layer_matches(target,tile,actual,dpi))
        other=target._replace(monitor=(-1920,0,0,1080))
        self.assertFalse(guide._layer_matches(other,tile,tile,120))

    def test_no_actions_or_input_capabilities(self):
        tree=ast.parse(Path(guide.__file__).read_text(encoding='utf8'))
        names={n.attr for n in ast.walk(tree) if isinstance(n,ast.Attribute)}
        imports={a.name for n in ast.walk(tree) if isinstance(n,ast.Import) for a in n.names}
        self.assertFalse(imports & {'runner','pyautogui','pyperclip','subprocess','jasmine_overlay'})
        self.assertFalse(names & {'click','SetFocus','Invoke','SetValue','Scroll','ScrollIntoView',
            'SetCursorPos','SetSystemCursor','SetForegroundWindow','SendInput','SetClipboardData',
            'mouse_event','keybd_event','SendMessage','PostMessage','_exec_safe_action','runTask'})
        for bad in [dict(owner=True),dict(name=""),dict(title="X\nY"),dict(x=22),dict(action="click")]:
            with self.assertRaises(guide.Unavailable):
                guide.validate_request({**REQUEST,**bad})

    def test_sensitive_deny_patterns_match_action_guard(self):
        source=ast.parse((ROOT/'runner.py').read_text('utf8'))
        expected={n.targets[0].id:n.value.args[0].value for n in source.body if isinstance(n,ast.Assign)
                  and getattr(n.targets[0],'id','') in ('_SENSITIVE_FG_RE','_SENSITIVE_FG_PROC_RE')}
        self.assertEqual(len(expected),2)
        for key,value in expected.items():
            self.assertEqual(getattr(guide,key).pattern,value)


class Session(TestCase):
    def test_require_two_fresh_identical_samples_and_revoke_on_change(self):
        for sequence,draws in [(['A','B'],0),(['A','A','B'],1),(['A','A','A','B'],1)]:
            samples=Queue()
            for i,token in enumerate(sequence):
                # Simulate distinct complete identities without live Windows.
                samples.put((i*.05,(token,)))
            draw=Mock()
            status=guide.observe(samples,threading.Event(),draw,lambda:True,lambda:.3)
            self.assertEqual(status,'stale')
            self.assertEqual(draw.call_count,draws)

    def test_expired_replayed_stop_and_focus_loss(self):
        for sequence,available in [([(0,'sample')],False),([(0,()),(.1,())],True),
                                    ([(1,()),(1,())],True)]:
            data=Queue()
            for item in sequence:
                data.put(item)
            draw=Mock()
            self.assertEqual(guide.observe(data,threading.Event(),draw,lambda:available,lambda:1),'stale')
            draw.assert_not_called()
        stopped=threading.Event()
        stopped.set()
        self.assertEqual(guide.observe(Queue(),stopped,draw,lambda:True),'stopped')
        draw.assert_not_called()

    def test_provider_stall_hides_a_shown_marker(self):
        data=Queue()
        data.put((0,()))
        data.put((.1,()))
        now=[.1]
        def display(_):
            now[0]=2
        self.assertEqual(guide.observe(data,threading.Event(),display,lambda:True,lambda:now[0]),'stale')

    def test_everyday_windows_app_aliases_verify_exact_caption_and_exe(self):
        for alias, caption, exe in [
            ("Edge", "Docs - Microsoft Edge", "msedge.exe"),
            ("VS Code", "main.js - Visual Studio Code", "code.exe"),
            ("Word", "Report.docx - Word", "winword.exe"),
            ("Excel", "Budget.xlsx - Excel", "excel.exe"),
            ("Paint", "Untitled - Paint", "mspaint.exe"),
            ("Settings", "Settings", "applicationframehost.exe"),
        ]:
            self.assertTrue(guide._caption_matches(alias, caption))
            self.assertFalse(guide._caption_matches(alias, "Fake " + caption + " Spoof"))
            guide._check_app(alias, exe)
            with self.assertRaises(guide.Unavailable):
                guide._check_app(alias, "spoofed.exe")

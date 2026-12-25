"""Offline task evidence. Synthetic files in a temporary workspace only."""
import sys
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest import TestCase, IsolatedAsyncioTestCase
from unittest.mock import patch
sys.path.insert(0,str(Path(__file__).resolve().parents[1]/'resources/jasmine-voice'))
from jasmine_voice.task_plan import Review, planning_note, steps
from jasmine_voice import work


class Evidence(TestCase):
    def setUp(self):
        self.folder=TemporaryDirectory()
        self.addCleanup(self.folder.cleanup)
        self.root=Path(self.folder.name)
        self.r=Review('१० फ़ाइलें बनाओ',self.root)

    def output(self, name, content=b'x', ok=True):
        self.r.record('tool_start',{'id':name,'tool':'Write','args':{'file_path':name}})
        (self.root/name).write_bytes(content)
        self.r.record('tool_end',{'id':name,'ok':ok})

    def test_nine_of_ten(self):
        for n in range(9):
            self.output(str(n))
        status,report=self.r.finish('completed','Everything was created')
        self.assertEqual(status,'failed')
        self.assertIn('9 पूरी, 1 बाकी',report)
        self.assertNotIn('Everything',report)
        self.output('9')
        self.assertEqual(self.r.finish('completed','')[0],'completed')

    def test_ignore_failed_empty_old_duplicate_and_outside(self):
        (self.root/'old').write_text('old')
        self.output('old')
        self.output('zero',b'')
        self.output('failed',ok=False)
        self.output('one')
        self.output('one')
        for path in ['../outside','//invalid/share','x:stream','c:\\other\\sample']:
            self.r.record('tool_start',{'id':'a','tool':'Write','args':{'file_path':path}})
            self.assertNotIn('a',self.r.pending)
        self.assertEqual(self.r.verified(),1)

    def test_ambiguous_and_unmatched_names_cannot_complete(self):
        self.r=Review('create 1 file named answer.txt',self.root)
        self.output('other.txt')
        self.assertEqual(self.r.verified(),0)
        self.output('answer.txt')
        self.assertEqual(self.r.verified(),1)
        self.r.ambiguous=True
        self.assertEqual(self.r.finish('completed','done')[0],'failed')

    def test_tool_finish_without_current_start_is_not_evidence(self):
        self.r=Review('create 1 file',self.root)
        (self.root/'sample.txt').write_text('test')
        self.r.record('tool_end',{'id':'old','ok':True,'output':'sample.txt'})
        self.assertEqual(self.r.verified(),0)
        self.assertEqual(self.r.finish('completed','done')[0],'failed')

    def test_recheck_and_stop(self):
        self.r=Review('make 1 file',self.root)
        self.output('first')
        (self.root/'first').write_bytes(b'')
        self.assertEqual(self.r.verified(),0)
        self.assertEqual(self.r.finish('stopped','done')[0],'stopped')

    def test_plan_is_not_a_tool_result(self):
        self.assertEqual(steps('एक लिखें फिर जाँचें'),['एक लिखें','जाँचें'])
        self.assertEqual(planning_note('hello'),'')
        self.assertIn('confirmed and remaining counts',planning_note('create 10 files'))
        self.assertEqual(self.r.finish('completed','10 files ready')[0],'failed')
        self.assertIn('अपुष्ट',Review('एक सवाल',self.root).finish('completed','शायद सही है')[1])


class WorkIntegration(IsolatedAsyncioTestCase):
    async def test_desk_uses_current_tool_evidence_and_discards_state(self):
        with TemporaryDirectory() as root:
            desk=work.Desk('sample')
            desk._begin('job','task')
            desk._review=Review('create 2 files',root)
            with patch.object(desk,'_emit') as emit, patch.object(desk,'_watch_idle'):
                await desk._on_event('tool_start',dict(id='1',tool='Write',args={'file_path':'one.txt'}))
                Path(root,'one.txt').write_text('test')
                await desk._on_event('tool_end',dict(id='1',ok=True))
                await desk._on_event('text',dict(text='Both created'))
                await desk._on_event('turn_end',dict(aborted=False))
                payload=emit.call_args.kwargs
                self.assertEqual(payload['status'],'failed')
                self.assertIn('1 पूरी, 1 बाकी',payload['report'])
                self.assertIsNone(desk._review)

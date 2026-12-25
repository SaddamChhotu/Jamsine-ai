from pathlib import Path
import sys,json,tempfile
from unittest import TestCase
from unittest.mock import patch
sys.path.insert(0,str(Path(__file__).resolve().parents[1]/'resources'/'jasmine-voice'))
from jasmine_voice import win_tools as w
class Files(TestCase):
    def setUp(self):
        tmp=tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.file=Path(tmp.name)/'reminders.json'
        m=patch.object(w,'_reminders_file',return_value=self.file)
        m.start()
        self.addCleanup(m.stop)
    def test_pending_reminders_above_200(self):
        self.file.write_text(json.dumps([dict(id=str(n),title='demo',dueAt=1900000000000,status='pending') for n in range(203)]))
        self.assertTrue(w._run_reminders('add',title='new')['ok'])
        self.assertEqual(len(w._run_reminders('list')['reminders']),204)
    def test_explicit_past_reminder_is_not_rescheduled(self):
        self.assertFalse(w._run_reminders('add',title='late',due_at=1)['ok'])
        self.assertFalse(self.file.exists())
    def test_broken_file_unchanged(self):
        self.file.write_text('{')
        self.assertFalse(w._run_reminders('add',title='new')['ok'])
        self.assertEqual(self.file.read_text(),'{')
    def test_pdf_continuation(self):
        with patch.object(w,'_control_request',return_value={'ok':True}) as request:
            w.read_pdf_text('sample.pdf',3000,3000,'v1')
            body=json.loads(request.call_args.kwargs['body'])
            self.assertEqual((body['offset'],body['documentId']),(3000,'v1'))
